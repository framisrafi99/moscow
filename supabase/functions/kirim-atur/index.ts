// kirim-atur: atur pengiriman pesanan Tokopedia (TikTok Shop) dan Lazada dari aplikasi Kantor Packing. Shopee memakai shopee-kirim.
//   GET  ?cek=<kunci tiktok>        -> hanya MEMBACA: ringkasan kesiapan pesanan yang belum diatur (tanpa data pembeli)
//   POST { aksi: "atur", platform, no } -> MENGUBAH: mengatur SATU pesanan
// Tokopedia: Ship Package tanpa handover_method. Menurut TikTok pilihan itu sudah tidak dipakai; drop-off/pickup mengikuti setelan gudang di Seller Center.
// Lazada: Pack lalu ReadyToShip, kurir dipilih Lazada.
// Mode kp_atur_tiktok / kp_atur_lazada: uji = hanya manajemen, ya = semua peran Kantor Packing, lainnya = mati.
// Tiap pesanan diklaim sekali dan statusnya dibaca langsung dari marketplace dulu, supaya tidak dobel dengan Master Online.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

const URL_DB = Deno.env.get("SUPABASE_URL")!;
const db = createClient(URL_DB, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "GET, POST, OPTIONS" };
const json = (isi: unknown, status = 200) => new Response(JSON.stringify(isi), { status, headers: { ...CORS, "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });
type Obj = Record<string, unknown>;
type Jawab = { d?: Obj; galat?: string; putus?: boolean };
type Hasil = { hasil: "ok" | "sudah" | "gagal"; resi?: string; pesan?: string };
const larik = (v: unknown) => (Array.isArray(v) ? v : []) as Obj[];
const tunggu = (ms: number) => new Promise((r) => setTimeout(r, ms));
const unik = (x: string[]) => [...new Set(x.filter(Boolean))];

async function atur(kunci: string): Promise<string | null> {
  const { data, error } = await db.from("mp_api_atur").select("nilai").eq("kunci", kunci).maybeSingle();
  if (error) throw new Error("baca setelan: " + error.message);
  return data?.nilai ?? null;
}
async function catat(platform: string, berhasil: boolean, rincian: string) {
  try { await db.from("mp_api_log").insert({ platform, kejadian: "atur_kirim", berhasil, rincian: rincian.slice(0, 500) }); } catch (_) { /* abaikan */ }
}
function samaAman(a: string, b: string): boolean {
  const x = new TextEncoder().encode(a), y = new TextEncoder().encode(b);
  if (x.length !== y.length) return false;
  let beda = 0; for (let i = 0; i < x.length; i++) beda |= x[i] ^ y[i];
  return beda === 0;
}
async function hmac(kunci: string, pesan: string): Promise<string> {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(kunci), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return [...new Uint8Array(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(pesan)))].map((b) => b.toString(16).padStart(2, "0")).join("");
}
async function token(platform: string) {
  const { data } = await db.from("mp_api_token").select("access_token, sandi_toko").eq("platform", platform).eq("aktif", true).order("diperbarui", { ascending: false }).limit(1).maybeSingle();
  if (!data?.access_token) throw new Error("toko belum terhubung");
  return data as { access_token: string; sandi_toko: string | null };
}

async function apiTiktok() {
  const ak = await atur("tiktok_app_key"), rahasia = Deno.env.get("TIKTOK_APP_SECRET")?.trim(), tk = await token("tiktok");
  if (!ak || !rahasia) throw new Error("aplikasi TikTok belum siap");
  return async (jalur: string, param: Record<string, string> = {}, badan?: Obj): Promise<Jawab> => {
    const p: Record<string, string> = { ...param, shop_cipher: String(tk.sandi_toko), app_key: ak, timestamp: String(Math.floor(Date.now() / 1000)) }, isi = badan ? JSON.stringify(badan) : "";
    const sign = await hmac(rahasia, rahasia + jalur + Object.keys(p).sort().map((k) => k + p[k]).join("") + isi + rahasia);
    const u = new URL("https://open-api.tiktokglobalshop.com" + jalur);
    for (const k of Object.keys(p)) u.searchParams.set(k, p[k]); u.searchParams.set("sign", sign);
    try {
      const j = await (await fetch(u, { method: badan ? "POST" : "GET", headers: { "x-tts-access-token": tk.access_token, "content-type": "application/json" }, ...(badan ? { body: isi } : {}) })).json();
      return j?.code === 0 ? { d: (j.data ?? {}) as Obj } : { galat: `${j?.code}: ${j?.message}` };
    } catch (_) { return { galat: "tidak bisa menghubungi Tokopedia", putus: true }; }
  };
}
async function apiLazada() {
  const ak = await atur("lazada_app_key"), rahasia = Deno.env.get("LAZADA_APP_SECRET")?.trim(), tk = await token("lazada");
  if (!ak || !rahasia) throw new Error("aplikasi Lazada belum siap");
  return async (jalur: string, param: Record<string, string>, metode = "GET"): Promise<Jawab> => {
    const p: Record<string, string> = { ...param, app_key: ak, access_token: tk.access_token, timestamp: String(Date.now()), sign_method: "sha256" };
    p.sign = (await hmac(rahasia, jalur + Object.keys(p).sort().map((k) => k + p[k]).join(""))).toUpperCase();
    const u = new URL("https://api.lazada.co.id/rest" + jalur), f = new URLSearchParams(p);
    if (metode === "GET") u.search = f.toString();
    try { const j = await (await fetch(u, metode === "GET" ? {} : { method: "POST", body: f })).json(); return String(j?.code) === "0" ? { d: j as Obj } : { galat: `${j?.code}: ${j?.message}` }; }
    catch (_) { return { galat: "tidak bisa menghubungi Lazada", putus: true }; }
  };
}
async function simpanResi(platform: string, no: string, resi: string) {
  if (resi) await db.from("mp_api_pesanan_kirim").upsert({ platform, no_pesanan: no, resi: resi.slice(0, 60), ditarik: new Date().toISOString() }, { onConflict: "platform,no_pesanan" });
  return resi;
}

// ---------- Tokopedia ----------
type ApiT = Awaited<ReturnType<typeof apiTiktok>>;
async function bacaT(api: ApiT, no: string) {
  const h = await api("/order/202309/orders", { ids: no }), o = larik(h.d?.orders).find((x) => String(x.id) === no);
  if (!o) return { galat: h.galat || "pesanan tidak terbaca" };
  const li = larik(o.line_items);
  return {
    status: String(o.status ?? ""), kirim: String(o.shipping_type ?? ""), batal: o.is_buyer_request_cancel === true, tahan: o.is_on_hold_order === true,
    paket: unik([...larik(o.packages).map((x) => String(x.id ?? "")), ...li.map((x) => String(x.package_id ?? ""))]),
    resi: String(o.tracking_number || li.map((x) => x.tracking_number).find(Boolean) || "").trim().toUpperCase(),
  };
}
async function resiT(api: ApiT, no: string, kali: number) {
  for (let i = 0; i < kali; i++) { if (i) await tunggu(1500); const o = await bacaT(api, no); if (o.resi) return await simpanResi("tiktok", no, o.resi); }
  return "";
}
const sudahT = (s?: string) => ["AWAITING_COLLECTION", "PARTIALLY_SHIPPING", "IN_TRANSIT", "DELIVERED", "COMPLETED"].includes(s ?? "");
async function aturT(no: string): Promise<Hasil> {
  const api = await apiTiktok(), o = await bacaT(api, no);
  if (o.galat) return { hasil: "gagal", pesan: o.galat };
  if (sudahT(o.status)) return { hasil: "sudah", resi: await resiT(api, no, 3) };
  if (o.batal) return { hasil: "gagal", pesan: "Pembeli sedang minta batal. Cek dulu di Seller Center." };
  if (o.status !== "AWAITING_SHIPMENT" || o.tahan) return { hasil: "gagal", pesan: "Pesanan belum bisa diatur (status " + o.status + ")." };
  if (o.kirim !== "TIKTOK" || !o.paket!.length) return { hasil: "gagal", pesan: "Paketnya belum siap di Tokopedia. Atur lewat Master Online." };
  // paket gabungan akan ikut memproses pesanan lain: jangan dikerjakan diam-diam
  for (const id of o.paket!) {
    const p = await api(`/fulfillment/202309/packages/${id}`);
    if (p.galat) return { hasil: "gagal", pesan: p.galat };
    const lain = unik(larik(p.d!.orders).map((x) => String(x.id ?? ""))).filter((x) => x !== no);
    if (lain.length) return { hasil: "gagal", pesan: "Paket ini digabung dengan pesanan " + lain[0] + ". Atur lewat Master Online." };
  }
  for (const id of o.paket!) {
    const h = await api(`/fulfillment/202309/packages/${id}/ship`, {}, {});
    if (h.galat) {
      if (h.putus) await tunggu(2500);
      if (!sudahT((await bacaT(api, no)).status)) return { hasil: "gagal", pesan: h.galat };
    }
  }
  return { hasil: "ok", resi: await resiT(api, no, 8) };
}

// ---------- Lazada ----------
type ApiL = Awaited<ReturnType<typeof apiLazada>>;
type ItemL = { id: string; status: string; paket: string; resi: string; batal: boolean };
async function bacaL(api: ApiL, no: string): Promise<{ item: ItemL[]; galat?: string }> {
  const h = await api("/order/items/get", { order_id: no });
  if (h.galat) return { item: [], galat: h.galat };
  return { item: larik(h.d!.data).map((x) => ({ id: String(x.order_item_id), status: String(x.status ?? "").toLowerCase(), paket: String(x.package_id ?? ""), resi: String(x.tracking_code ?? "").trim().toUpperCase(), batal: /^cancel/i.test(String(x.cancel_return_initiator ?? "")) })).filter((x) => !/^cancel/.test(x.status)) };
}
const PACK = ["pending", "repacked"];
async function resiL(api: ApiL, no: string, kali: number) {
  for (let i = 0; i < kali; i++) { if (i) await tunggu(1500); const r = (await bacaL(api, no)).item.map((x) => x.resi).find(Boolean); if (r) return await simpanResi("lazada", no, r); }
  return "";
}
const tolakL = (d: Obj | undefined) => {   // code 0 saja belum berarti berhasil: tiap barang/paket punya kode sendiri
  const r = (d?.result ?? {}) as Obj, dt = (r.data ?? {}) as Obj;
  if (String(r.success) === "false") return String(r.error_msg || r.error_code || "ditolak Lazada");
  const semua = [...larik(dt.packages), ...larik(dt.pack_order_list).flatMap((x) => larik(x.order_item_list))], x = semua.find((y) => y.item_err_code !== undefined && String(y.item_err_code) !== "0");
  return x ? String(x.msg || x.item_err_code) : "";
};
async function aturL(no: string): Promise<Hasil> {
  const api = await apiLazada(); let b = await bacaL(api, no);
  if (b.galat) return { hasil: "gagal", pesan: b.galat };
  if (!b.item.length) return { hasil: "gagal", pesan: "Pesanan sudah dibatalkan." };
  if (b.item.some((x) => x.batal)) return { hasil: "gagal", pesan: "Pembeli sedang minta batal. Cek dulu di Seller Center." };
  if (b.item.every((x) => ![...PACK, "packed"].includes(x.status))) return /unpaid|return|fail|lost/.test(b.item[0].status) ? { hasil: "gagal", pesan: "Pesanan belum bisa diatur (status " + b.item[0].status + ")." } : { hasil: "sudah", resi: await resiL(api, no, 2) };
  const perlu = b.item.filter((x) => PACK.includes(x.status));
  if (perlu.length) {
    const daftar = `"order_id":${no},"order_item_ids":[${perlu.map((x) => x.id).join(",")}]`;
    const s = await api("/order/shipment/providers/get", { getShipmentProvidersReq: `{"orders":[{${daftar}}]}` });
    const jenis = String((((s.d?.result ?? {}) as Obj).data as Obj)?.shipping_allocate_type || "TFS");
    if (jenis !== "TFS") return { hasil: "gagal", pesan: "Pesanan ini perlu pilih kurir. Atur lewat Master Online." };
    const h = await api("/order/fulfill/pack", { packReq: `{"pack_order_list":[{"order_id":${no},"order_item_list":[${perlu.map((x) => x.id).join(",")}]}],"delivery_type":"dropship","shipping_allocate_type":"TFS"}` }, "POST");
    const t = h.galat || tolakL(h.d);
    for (let i = 0; i < 4; i++) { await tunggu(1200); b = await bacaL(api, no); if (!b.galat && !b.item.some((x) => PACK.includes(x.status))) break; }
    if (b.galat || b.item.some((x) => PACK.includes(x.status))) return { hasil: "gagal", pesan: t || "Lazada belum selesai mengemas, coba lagi." };
  }
  const paket = unik(b.item.filter((x) => x.status === "packed").map((x) => x.paket));
  if (paket.length) {
    const h = await api("/order/package/rts", { readyToShipReq: JSON.stringify({ packages: paket.map((x) => ({ package_id: x })) }) }, "POST"), t = h.galat || tolakL(h.d);
    if (t) { await tunggu(2000); b = await bacaL(api, no); if (b.galat || b.item.some((x) => x.status === "packed")) return { hasil: "gagal", pesan: "Sudah dikemas, tapi belum siap kirim: " + t + ". Coba lagi." }; }
  }
  return { hasil: "ok", resi: await resiL(api, no, 6) };
}

async function aturSatu(platform: string, no: string, oleh: string): Promise<Hasil> {
  const { data: ada } = await db.from("mp_api_pesanan").select("no_pesanan").eq("platform", platform).eq("no_pesanan", no).maybeSingle();
  if (!ada) return { hasil: "gagal", pesan: "Pesanan tidak ditemukan." };
  const { data: kl, error } = await db.rpc("_kp_atur_klaim", { p_platform: platform, p_no: no, p_oleh: oleh });
  if (error) throw new Error("klaim: " + error.message);
  if (kl === "sedang") return { hasil: "gagal", pesan: "Pesanan ini sedang diproses. Tunggu sebentar." };
  if (kl === "sudah") return { hasil: "sudah", resi: platform === "tiktok" ? await resiT(await apiTiktok(), no, 2) : await resiL(await apiLazada(), no, 2) };
  let h: Hasil;
  try { h = platform === "tiktok" ? await aturT(no) : await aturL(no); }
  catch (e) { h = { hasil: "gagal", pesan: e instanceof Error ? e.message : "galat" }; }
  const pesan = h.hasil === "sudah" ? "sudah diatur di tempat lain" : h.pesan ?? null;
  await db.from("kp_pickup").update({ keadaan: h.hasil === "gagal" ? "gagal" : "ok", cara: "setelan toko", pesan, waktu: new Date().toISOString() }).eq("platform", platform).eq("no_pesanan", no);
  await catat(platform, h.hasil !== "gagal", `${no}; ${h.hasil}; ${oleh}${pesan ? "; " + pesan : ""}`);
  return h;
}

// Ringkasan kesiapan, hanya membaca. Tidak ada data pembeli.
async function cek(): Promise<Obj> {
  const hit: Record<string, number> = {}, n = (k: string) => { hit[k] = (hit[k] || 0) + 1; };
  const { data: t } = await db.from("mp_api_pesanan").select("no_pesanan").eq("platform", "tiktok").eq("status", "AWAITING_SHIPMENT").order("waktu_dibuat", { ascending: false }).limit(40);
  const at = await apiTiktok(); let kolom: string[] = [];
  for (const { no_pesanan: no } of t ?? []) {
    const o = await bacaT(at, no);
    if (o.galat) { n("tiktok galat " + o.galat); continue; }
    n(`tiktok ${o.status} ${o.kirim} paket=${o.paket!.length}${o.batal ? " minta-batal" : ""}${o.tahan ? " ditahan" : ""}`);
    for (const id of o.paket!) { const p = await at(`/fulfillment/202309/packages/${id}`); if (!kolom.length && p.d) kolom = Object.keys(p.d); n(p.galat ? "paket galat " + p.galat : `paket ${p.d!.package_status} ${p.d!.handover_method ?? "-"} pesanan=${larik(p.d!.orders).length}`); }
  }
  const { data: l } = await db.from("mp_api_pesanan").select("no_pesanan, status").eq("platform", "lazada").order("waktu_dibuat", { ascending: false }).limit(5);
  const al = await apiLazada();
  for (const x of l ?? []) {
    const b = await bacaL(al, x.no_pesanan); n(b.galat ? "lazada galat " + b.galat : "lazada " + unik(b.item.map((y) => y.status)).join("+") + (b.item.some((y) => y.paket) ? " ada-paket" : ""));
    if (b.item.length) { const s = await al("/order/shipment/providers/get", { getShipmentProvidersReq: `{"orders":[{"order_id":${x.no_pesanan},"order_item_ids":[${b.item.map((y) => y.id).join(",")}]}]}` }), r = (s.d?.result ?? {}) as Obj; n("lazada kurir: " + (s.galat || String((r.data as Obj)?.shipping_allocate_type ?? "") + " " + String(r.error_msg ?? r.error_code ?? ""))); }
  }
  return { hit, kolom };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  try {
    if (req.method === "GET") {
      const k = await atur("tiktok_mulai_kunci"), q = new URL(req.url).searchParams.get("cek");
      if (!k || !q || !samaAman(q, k)) return json({ pesan: "Tautan tidak berlaku." }, 403);
      return json(await cek());
    }
    if (req.method !== "POST") return json({ ok: false, pesan: "Metode tidak didukung." }, 405);
    const b = await req.json().catch(() => ({})) as Obj, platform = String(b.platform ?? ""), no = String(b.no ?? "");
    if (b.aksi !== "atur" || !["tiktok", "lazada"].includes(platform) || !/^[0-9]{10,25}$/.test(no)) return json({ ok: false, pesan: "Pilih pesanan dulu." }, 400);
    const auth = req.headers.get("Authorization") || "";
    const orang = createClient(URL_DB, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
    const [pr, us] = await Promise.all([orang.rpc("peran_saya"), db.auth.getUser(auth.replace(/^Bearer\s+/i, ""))]);
    const peran = pr.error || us.error || !us.data.user ? "" : String(pr.data ?? ""), mode = await atur("kp_atur_" + platform);
    if (!((mode === "ya" && ["manajemen", "kendali_bisnis", "gudang"].includes(peran)) || (mode === "uji" && peran === "manajemen"))) return json({ ok: false, pesan: "Atur pengiriman dari aplikasi belum dibuka untuk akun ini." }, 403);
    const email = String(us.data.user?.email ?? "").toLowerCase();
    const { data: o } = await db.from("pengguna").select("nama").eq("email", email).eq("aktif", true).limit(1).maybeSingle();
    return json({ ok: true, no, ...await aturSatu(platform, no, String(o?.nama ?? email)) });
  } catch (e) {
    const p = e instanceof Error ? e.message : "tidak diketahui";
    await catat("tiktok", false, p);
    return json({ ok: false, pesan: "Terjadi gangguan: " + p });
  }
});
