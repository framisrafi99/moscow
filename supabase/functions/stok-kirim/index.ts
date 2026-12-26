// stok-kirim: kirim stok produk ke Shopee / Tokopedia (TikTok Shop) / Lazada dari Kantor Packing (sql/390).
//   GET  ?cek=<kunci shopee>  -> hanya MEMBACA: stok yang terbaca di toko untuk beberapa produk
//   POST { aksi: "kirim", platform, id_produk, sku: [{ id, stok }], token, yakin } -> MENGUBAH stok SATU produk di SATU toko
// Hanya stok. Harga tidak pernah dikirim.
// Mode kp_stok_shopee / _tiktok / _lazada: uji = hanya manajemen, ya = semua peran Kantor Packing, lainnya = mati.
// JANGAN dibuka selama Master Online masih mengirim stok ke toko itu.
// Pengaman: hanya barang yang sudah dihitung (_kp_stok_cek); tidak boleh melebihi stok yang bisa dijual; jadi 0 harus yakin; stok lama dibaca langsung dari toko dan dicatat;
// produk dengan lebih dari satu gudang di toko ditolak; permintaan yang sama (token) tidak dikirim dua kali; hasilnya dibaca ulang dari toko.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

const URL_DB = Deno.env.get("SUPABASE_URL")!;
const db = createClient(URL_DB, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "GET, POST, OPTIONS" };
const json = (isi: unknown, status = 200) => new Response(JSON.stringify(isi), { status, headers: { ...CORS, "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });
type Obj = Record<string, unknown>;
type Stok = { ada: number; gudang: string[] };             // ada = stok yang bisa dibeli, gudang = lokasi stok di toko (kosong = tidak memakai gudang)
type Kirim = { id: string; stok: number; gudang?: string };
type Toko = { baca: (idProduk: string) => Promise<Record<string, Stok>>; tulis: (idProduk: string, sku: Kirim[]) => Promise<void> };
const NAMA: Record<string, string> = { shopee: "Shopee", tiktok: "Tokopedia", lazada: "Lazada" };
const larik = (v: unknown) => (Array.isArray(v) ? v : []) as Obj[];
const num = (v: unknown) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
const tunggu = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function atur(kunci: string): Promise<string | null> {
  const { data, error } = await db.from("mp_api_atur").select("nilai").eq("kunci", kunci).maybeSingle();
  if (error) throw new Error("baca setelan: " + error.message);
  return data?.nilai ?? null;
}
async function catat(platform: string, berhasil: boolean, rincian: string) {
  try { await db.from("mp_api_log").insert({ platform, kejadian: "kirim_stok", berhasil, rincian: rincian.slice(0, 500) }); } catch (_) { /* abaikan */ }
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
async function izin(platform: string) {
  const { data } = await db.from("mp_api_token").select("access_token, open_id, sandi_toko").eq("platform", platform).eq("aktif", true).order("diperbarui", { ascending: false }).limit(1).maybeSingle();
  if (!data?.access_token) throw new Error("toko " + NAMA[platform] + " belum terhubung");
  return data as { access_token: string; open_id: string; sandi_toko: string };
}

async function shopee(): Promise<Toko> {
  const pid = await atur("shopee_partner_id"), pk = Deno.env.get("SHOPEE_PARTNER_KEY")?.trim(), host = (await atur("shopee_host")) || "https://partner.shopeemobile.com", tk = await izin("shopee");
  if (!pid || !pk) throw new Error("aplikasi Shopee belum siap");
  const api = async (jalur: string, param: Record<string, string>, badan?: Obj): Promise<Obj> => {
    const ts = String(Math.floor(Date.now() / 1000)), u = new URL(host + jalur);
    const p: Record<string, string> = { ...param, partner_id: pid, timestamp: ts, sign: await hmac(pk, pid + jalur + ts + tk.access_token + tk.open_id), access_token: tk.access_token, shop_id: String(tk.open_id) };
    for (const k of Object.keys(p)) u.searchParams.set(k, p[k]);
    const j = await (await fetch(u, badan ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(badan) } : {})).json();
    if (j?.error) throw new Error(/promotion/i.test(String(j.error)) ? "produk sedang ikut promo di Shopee, stoknya dikunci" : `${j.error}: ${j.message}`);
    return (j.response ?? {}) as Obj;
  };
  const stok = (o: Obj): Stok => { const i = (o.stock_info_v2 ?? {}) as Obj; return { ada: num(((i.summary_info ?? {}) as Obj).total_available_stock), gudang: larik(i.seller_stock).map((x) => String(x.location_id ?? "")).filter(Boolean) }; };
  return {
    baca: async (id) => {
      const it = larik((await api("/api/v2/product/get_item_base_info", { item_id_list: id })).item_list)[0];
      if (!it) throw new Error("produk tidak ditemukan di Shopee");
      if (!it.has_model) return { [id]: stok(it) };
      return Object.fromEntries(larik((await api("/api/v2/product/get_model_list", { item_id: id })).model).map((m) => [String(m.model_id), stok(m)]));
    },
    tulis: async (id, sku) => {
      const r = await api("/api/v2/product/update_stock", {}, { item_id: Number(id), stock_list: sku.map((s) => ({ model_id: s.id === id ? 0 : Number(s.id), seller_stock: [{ ...(s.gudang ? { location_id: s.gudang } : {}), stock: s.stok }] })) });
      const g = larik(r.failure_list); if (g.length) throw new Error(String(g[0].failed_reason ?? "sebagian ditolak Shopee"));
    },
  };
}

async function tiktok(): Promise<Toko> {
  const ak = await atur("tiktok_app_key"), rahasia = Deno.env.get("TIKTOK_APP_SECRET")?.trim(), tk = await izin("tiktok");
  if (!ak || !rahasia) throw new Error("aplikasi TikTok belum siap");
  const api = async (jalur: string, badan?: Obj): Promise<Obj> => {
    const p: Record<string, string> = { shop_cipher: String(tk.sandi_toko), app_key: ak, timestamp: String(Math.floor(Date.now() / 1000)) }, isi = badan ? JSON.stringify(badan) : "";
    const u = new URL("https://open-api.tiktokglobalshop.com" + jalur);
    for (const k of Object.keys(p)) u.searchParams.set(k, p[k]);
    u.searchParams.set("sign", await hmac(rahasia, rahasia + jalur + Object.keys(p).sort().map((k) => k + p[k]).join("") + isi + rahasia));
    const j = await (await fetch(u, { method: badan ? "POST" : "GET", headers: { "x-tts-access-token": tk.access_token, "content-type": "application/json" }, ...(badan ? { body: isi } : {}) })).json();
    if (j?.code !== 0) throw new Error(j?.code === 105005 ? "izin ubah produk Tokopedia belum aktif" : `${j?.code}: ${j?.message}`);
    return (j.data ?? {}) as Obj;
  };
  return {
    baca: async (id) => Object.fromEntries(larik((await api(`/product/202309/products/${id}`)).skus).map((s) => { const v = larik(s.inventory); return [String(s.id), { ada: v.reduce((t, x) => t + num(x.quantity), 0), gudang: v.map((x) => String(x.warehouse_id ?? "")).filter(Boolean) }]; })),
    tulis: async (id, sku) => {
      const r = await api(`/product/202309/products/${id}/inventory/update`, { skus: sku.map((s) => ({ id: s.id, inventory: [{ ...(s.gudang ? { warehouse_id: s.gudang } : {}), quantity: s.stok }] })) });
      const g = larik(r.errors); if (g.length) throw new Error(String(g[0].message ?? "sebagian ditolak Tokopedia"));
    },
  };
}

async function lazada(): Promise<Toko> {
  const ak = await atur("lazada_app_key"), rahasia = Deno.env.get("LAZADA_APP_SECRET")?.trim(), tk = await izin("lazada");
  if (!ak || !rahasia) throw new Error("aplikasi Lazada belum siap");
  const api = async (jalur: string, param: Record<string, string>, metode = "GET"): Promise<Obj> => {
    const p: Record<string, string> = { ...param, app_key: ak, access_token: tk.access_token, timestamp: String(Date.now()), sign_method: "sha256" };
    p.sign = (await hmac(rahasia, jalur + Object.keys(p).sort().map((k) => k + p[k]).join(""))).toUpperCase();
    const f = new URLSearchParams(p), u = "https://api.lazada.co.id/rest" + jalur;
    const j = await (await fetch(metode === "GET" ? u + "?" + f : u, metode === "GET" ? {} : { method: "POST", body: f })).json();
    if (String(j?.code) !== "0") { const d = larik(j?.detail)[0]; throw new Error(`${j?.code}: ${d?.message ?? j?.message}`); }
    return j as Obj;
  };
  return {
    baca: async (id) => Object.fromEntries(larik(((await api("/product/item/get", { item_id: id })).data as Obj)?.skus).map((s) => [String(s.SkuId), { ada: num(s.Available ?? s.quantity), gudang: larik(s.multiWarehouseInventories).map((x) => String(x.warehouseCode ?? "")).filter(Boolean) }])),
    tulis: async (id, sku) => { await api("/product/stock/sellable/update", { payload: JSON.stringify({ Request: { Product: { Skus: { Sku: sku.map((s) => ({ ItemId: id, SkuId: s.id, SellableQuantity: String(s.stok) })) } } } }) }, "POST"); },
  };
}
const buka = (p: string) => (p === "shopee" ? shopee() : p === "tiktok" ? tiktok() : lazada());

async function kirimStok(platform: string, idProduk: string, sku: { id: string; stok: number }[], token: string, yakin: boolean, oleh: string): Promise<Obj> {
  const { data: ada, error } = await db.rpc("_kp_stok_cek", { p_platform: platform, p_produk: idProduk, p_sku: sku.map((s) => s.id) });
  if (error) throw new Error("baca stok sistem: " + error.message);
  const dik = new Map(((ada ?? []) as Obj[]).map((x) => [String(x.id_sku), x])), nama = (x: Obj) => `${x.kode ?? ""} ${x.warna ?? ""}`.trim();
  if (dik.size !== sku.length) return { hasil: "gagal", pesan: "Produk tidak ditemukan atau sedang tidak aktif di " + NAMA[platform] + "." };
  for (const s of sku) {
    const x = dik.get(s.id)!;
    if (x.alasan) return { hasil: "gagal", pesan: `${nama(x)}: ${x.alasan}.` };
    if (x.kirim === null || x.kirim === undefined || s.stok > num(x.kirim)) return { hasil: "gagal", pesan: `${nama(x)}: yang bisa dijual sekarang tinggal ${num(x.kirim)}. Muat ulang lalu kirim lagi.` };
  }
  const toko = await buka(platform), lama = await toko.baca(idProduk);
  if (sku.some((s) => !lama[s.id])) return { hasil: "gagal", pesan: "Varian tidak ditemukan di " + NAMA[platform] + ". Tarik data produk dulu." };
  if (sku.some((s) => lama[s.id].gudang.length > 1)) return { hasil: "gagal", pesan: "Produk ini memakai lebih dari satu gudang di " + NAMA[platform] + ". Ubah di Seller Center." };
  if (sku.some((s) => lama[s.id].ada >= 10000)) return { hasil: "gagal", pesan: "Stok di toko memakai angka tetap yang besar. Tidak diubah dari sini." };
  const kirim = sku.filter((s) => lama[s.id].ada !== s.stok);
  const samakan = async (k: Record<string, Stok>) => { for (const s of sku) if (k[s.id]) await db.from("mp_api_produk").update({ stok_platform: k[s.id].ada }).eq("platform", platform).eq("id_sku", s.id); };
  if (!kirim.length) { await samakan(lama); return { hasil: "sama", pesan: "Stoknya memang sudah segitu." }; }
  if (!yakin && kirim.some((s) => s.stok === 0)) return { hasil: "yakin", pesan: "Stok jadi 0, produknya tidak bisa dibeli." };
  // klaim: token yang sama tidak pernah dikirim dua kali
  const { data: baru, error: e2 } = await db.from("kp_stok_log").upsert(kirim.map((s) => { const x = dik.get(s.id)!; return { token, platform, id_produk: idProduk, id_sku: s.id, kode: x.kode, warna: x.warna, nama: x.nama, variasi: x.variasi, lama: lama[s.id].ada, baru: s.stok, saran: x.kirim, oleh }; }), { onConflict: "token,platform,id_sku", ignoreDuplicates: true }).select("id");
  if (e2) throw new Error("catat: " + e2.message);
  if ((baru ?? []).length !== kirim.length) return { hasil: "gagal", pesan: "Permintaan ini sudah pernah dikirim. Muat ulang untuk melihat hasilnya." };
  let salah = "";
  try { await toko.tulis(idProduk, kirim.map((s) => ({ ...s, gudang: lama[s.id].gudang[0] }))); } catch (e) { salah = e instanceof Error ? e.message : "galat"; }
  // yang dipercaya adalah stok yang terbaca di toko; boleh sedikit di bawah karena bisa langsung ada yang membeli
  let cocok = false, kini: Record<string, Stok> = {};
  for (let i = 0; i < (salah ? 1 : 4) && !cocok; i++) { await tunggu(1200); try { kini = await toko.baca(idProduk); cocok = kirim.every((s) => { const k = kini[s.id]?.ada; return k === s.stok || (!salah && k < s.stok && k >= s.stok - 3 && lama[s.id].ada > s.stok); }); } catch (_) { /* dicoba lagi */ } }
  await samakan(kini);
  const hasil = cocok ? "ok" : salah ? "gagal" : "belum_terbaca", pesan = cocok ? null : salah || "Sudah dikirim, tapi stok barunya belum terbaca di toko.";
  await db.from("kp_stok_log").update({ hasil, pesan }).in("id", baru!.map((x) => x.id));
  await catat(platform, cocok, `${idProduk}; ${kirim.length} varian; ${lama[kirim[0].id].ada} -> ${kirim[0].stok}; ${hasil}; ${oleh}${pesan ? "; " + pesan : ""}`);
  return { hasil, pesan, jumlah: kirim.length };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  let platform = "";
  try {
    if (req.method === "GET") {
      const k = await atur("shopee_mulai_kunci"), q = new URL(req.url).searchParams.get("cek");
      if (!k || !q || !samaAman(q, k)) return json({ pesan: "Tautan tidak berlaku." }, 403);
      const out: Obj = {};
      for (const p of ["shopee", "tiktok", "lazada"]) {
        const { data } = await db.from("mp_api_produk").select("id_produk, id_sku, stok_platform").eq("platform", p).eq("cara_padan", "padanan").in("status_produk", ["NORMAL", "ACTIVATE", "ACTIVE"]).order("id_produk").limit(600);
        const pr = new Map((data ?? []).map((x) => [x.id_sku, x.stok_platform])), id = [...new Set((data ?? []).map((x) => x.id_produk))].filter((_, i) => i % 7 === 0).slice(0, 12), t = await buka(p); let sku = 0, sama = 0, gudang = 0; const beda: Obj[] = [];
        for (const x of id) { try { const h = await t.baca(x); for (const k of Object.keys(h)) if (pr.has(k)) { sku++; gudang = Math.max(gudang, h[k].gudang.length); if (h[k].ada === Number(pr.get(k))) sama++; else if (beda.length < 5) beda.push({ x, catatan: pr.get(k), toko: h[k].ada }); } } catch (e) { beda.push({ x, galat: String((e as Error).message) }); } }
        out[p] = { produk: id.length, sku, sama, gudang_terbanyak: gudang, beda };
      }
      return json(out);
    }
    if (req.method !== "POST") return json({ ok: false, pesan: "Metode tidak didukung." }, 405);
    const b = await req.json().catch(() => ({})) as Obj; platform = String(b.platform ?? "");
    const idProduk = String(b.id_produk ?? ""), token = String(b.token ?? ""), sku = larik(b.sku).map((s) => ({ id: String(s.id ?? ""), stok: s.stok === null || s.stok === "" ? NaN : Number(s.stok) }));
    if (b.aksi !== "kirim" || !NAMA[platform] || !/^\d{5,25}$/.test(idProduk) || !/^[A-Za-z0-9-]{10,60}$/.test(token) || !sku.length || sku.length > 50 || new Set(sku.map((s) => s.id)).size !== sku.length ||
      sku.some((s) => !/^\d{5,25}$/.test(s.id) || !Number.isInteger(s.stok) || s.stok < 0 || s.stok >= 10000)) return json({ ok: false, pesan: "Isian stok tidak benar." }, 400);
    const auth = req.headers.get("Authorization") || "";
    const orang = createClient(URL_DB, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
    const [pr, us] = await Promise.all([orang.rpc("peran_saya"), db.auth.getUser(auth.replace(/^Bearer\s+/i, ""))]);
    const peran = pr.error || us.error || !us.data.user ? "" : String(pr.data ?? ""), mode = await atur("kp_stok_" + platform);
    if (!((mode === "ya" && ["manajemen", "kendali_bisnis", "gudang"].includes(peran)) || (mode === "uji" && peran === "manajemen"))) return json({ ok: false, pesan: "Kirim stok " + NAMA[platform] + " belum dibuka untuk akun ini." }, 403);
    const email = String(us.data.user?.email ?? "").toLowerCase();
    const { data: o } = await db.from("pengguna").select("nama").eq("email", email).eq("aktif", true).limit(1).maybeSingle();
    return json({ ok: true, ...await kirimStok(platform, idProduk, sku, token, b.yakin === true, String(o?.nama ?? email)) });
  } catch (e) {
    const p = e instanceof Error ? e.message : "tidak diketahui";
    if (platform) await catat(platform, false, p);
    return json({ ok: false, pesan: "Terjadi gangguan: " + p });
  }
});
