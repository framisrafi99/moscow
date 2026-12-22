// shopee-kirim: atur pengiriman (minta pickup) pesanan Shopee dari aplikasi Kantor Packing + nama kurir tiap pesanan.
//   GET  ?kurir=<kunci>                          -> BACA nama kurir pesanan yang belum punya (jadwal tiap 5 menit)
//   POST { aksi: "pilihan", no: [...] }           -> BACA pilihan jadwal jemput tiap pesanan (paling banyak 50)
//   POST { aksi: "atur", no, cara, tgl, teks }    -> MENGUBAH: ship_order SATU pesanan (pickup di alamat jemput toko, atau dropoff)
// POST memakai akun yang sudah masuk (peran dicek di sini). Mode kp_pickup_shopee: uji = hanya manajemen, ya = semua peran Kantor Packing, lainnya = mati.
// Tiap pesanan diklaim sekali (_kp_pickup_klaim) dan statusnya dicek langsung ke Shopee sebelum diatur, supaya tidak dobel dengan Master Online.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

const URL_DB = Deno.env.get("SUPABASE_URL")!;
const db = createClient(URL_DB, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "GET, POST, OPTIONS" };
const json = (isi: unknown, status = 200) => new Response(JSON.stringify(isi), { status, headers: { ...CORS, "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });
type Obj = Record<string, unknown>;
const larik = (v: unknown) => (Array.isArray(v) ? v : []) as Obj[];
const tunggu = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function atur(kunci: string): Promise<string | null> {
  const { data, error } = await db.from("mp_api_atur").select("nilai").eq("kunci", kunci).maybeSingle();
  if (error) throw new Error("baca setelan: " + error.message);
  return data?.nilai ?? null;
}
async function catat(kejadian: string, berhasil: boolean, rincian: string) {
  try { await db.from("mp_api_log").insert({ platform: "shopee", kejadian, berhasil, rincian: rincian.slice(0, 500) }); } catch (_) { /* abaikan */ }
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

type Hasil = { d: Obj; galat?: undefined } | { d?: undefined; galat: string; putus?: boolean };
type Api = (jalur: string, param: Record<string, string>, badan?: Obj) => Promise<Hasil>;
async function buatApi(): Promise<Api> {
  const pid = await atur("shopee_partner_id"), pk = Deno.env.get("SHOPEE_PARTNER_KEY")?.trim(), host = (await atur("shopee_host")) || "https://partner.shopeemobile.com";
  const { data: t } = await db.from("mp_api_token").select("open_id, access_token").eq("platform", "shopee").eq("aktif", true).order("diperbarui", { ascending: false }).limit(1).maybeSingle();
  if (!pid || !pk || !t?.access_token) throw new Error("toko Shopee belum terhubung");
  return async (jalur, param, badan) => {
    const ts = String(Math.floor(Date.now() / 1000)), u = new URL(host + jalur);
    const p: Record<string, string> = { ...param, partner_id: pid, timestamp: ts, sign: await hmac(pk, pid + jalur + ts + t.access_token + t.open_id), access_token: String(t.access_token), shop_id: String(t.open_id) };
    for (const k of Object.keys(p)) u.searchParams.set(k, p[k]);
    try {
      const j = await (await fetch(u, badan ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(badan) } : {})).json() as Obj;
      if (j.error) return { galat: `${j.error}: ${j.message}` };
      return { d: (j.response ?? {}) as Obj };
    } catch (_) { return { galat: "tidak bisa menghubungi Shopee", putus: true }; }
  };
}

type Slot = { id: string; tgl: number; teks: string; saran: boolean };
type Pilihan = { pickup: boolean; dropoff: boolean; alamat: number | null; slot: Slot[] };
async function pilihan(api: Api, no: string): Promise<{ p?: Pilihan; galat?: string }> {
  const h = await api("/api/v2/logistics/get_shipping_parameter", { order_sn: no });
  if (h.galat !== undefined) return { galat: h.galat };
  const perlu = (h.d!.info_needed ?? {}) as Obj, al = larik(((h.d!.pickup ?? {}) as Obj).address_list);
  // hanya alamat yang ditandai Shopee sebagai alamat jemput toko; alamat lain tidak pernah dipakai
  const a = al.find((x) => (Array.isArray(x.address_flag) ? x.address_flag : []).map(String).includes("pickup_address"));
  const dr = (h.d!.dropoff ?? {}) as Obj;
  return { p: {
    pickup: "pickup" in perlu && !!a, dropoff: "dropoff" in perlu && !(Array.isArray(perlu.dropoff) && perlu.dropoff.length) && !larik(dr.branch_list).length,
    alamat: a ? Number(a.address_id) : null,
    slot: larik(a?.time_slot_list).map((s) => ({ id: String(s.pickup_time_id), tgl: Number(s.date), teks: String(s.time_text ?? ""), saran: (Array.isArray(s.flags) ? s.flags : []).map(String).includes("recommended") })),
  } };
}

async function kurir(): Promise<Obj> {
  const { data, error } = await db.rpc("_mp_kurir_perlu", { p_batas: 1000 });
  if (error) throw new Error("daftar kurir: " + error.message);
  const no = ((data ?? []) as { no_pesanan: string }[]).map((x) => x.no_pesanan);
  if (!no.length) return { berhasil: true, dicari: 0, dapat: 0 };
  const api = await buatApi(); let dapat = 0;
  for (let i = 0; i < no.length; i += 50) {
    const h = await api("/api/v2/order/get_order_detail", { order_sn_list: no.slice(i, i + 50).join(","), response_optional_fields: "shipping_carrier" });
    if (h.galat !== undefined) { await catat("baca_kurir", false, h.galat); return { berhasil: false, alasan: h.galat, dapat }; }
    const baris = larik(h.d!.order_list).filter((o) => o.order_sn && o.shipping_carrier).map((o) => ({ platform: "shopee", no_pesanan: String(o.order_sn), ekspedisi: String(o.shipping_carrier).slice(0, 80), ditarik: new Date().toISOString() }));
    if (baris.length) { const { error: e } = await db.from("mp_api_pesanan_kirim").upsert(baris, { onConflict: "platform,no_pesanan" }); if (e) throw new Error("simpan kurir: " + e.message); }
    dapat += baris.length;
  }
  await catat("baca_kurir", true, `dicari ${no.length}; dapat ${dapat}`);
  return { berhasil: true, dicari: no.length, dapat };
}

const statusPesanan = async (api: Api, no: string) => {
  const h = await api("/api/v2/order/get_order_detail", { order_sn_list: no });
  return h.galat !== undefined ? "" : String(larik(h.d!.order_list)[0]?.order_status ?? "");
};
async function ambilResi(api: Api, no: string, kali: number): Promise<string> {
  for (let i = 0; i < kali; i++) {
    if (i) await tunggu(1500);
    const h = await api("/api/v2/logistics/get_tracking_number", { order_sn: no });
    const r = h.galat !== undefined ? "" : String(h.d!.tracking_number ?? "").trim().toUpperCase();
    if (r) { await db.from("mp_api_pesanan_kirim").upsert({ platform: "shopee", no_pesanan: no, resi: r.slice(0, 60), ditarik: new Date().toISOString() }, { onConflict: "platform,no_pesanan" }); return r; }
  }
  return "";
}

async function aturSatu(no: string, cara: string, tgl: number, teks: string, oleh: string): Promise<Obj> {
  const { data: ada } = await db.from("mp_api_pesanan").select("no_pesanan").eq("platform", "shopee").eq("no_pesanan", no).maybeSingle();
  if (!ada) return { hasil: "gagal", pesan: "Pesanan tidak ditemukan." };
  const { data: kl, error } = await db.rpc("_kp_pickup_klaim", { p_no: no, p_oleh: oleh });
  if (error) throw new Error("klaim: " + error.message);
  if (kl === "sedang") return { hasil: "gagal", pesan: "Pesanan ini sedang diproses. Tunggu sebentar." };
  const api = await buatApi();
  if (kl === "sudah") return { hasil: "sudah", resi: await ambilResi(api, no, 2) };
  const tutup = async (keadaan: string, pesan: string | null, jadwal: string | null) => {
    await db.from("kp_pickup").update({ keadaan, cara, jadwal, pesan, waktu: new Date().toISOString() }).eq("platform", "shopee").eq("no_pesanan", no);
    await catat("minta_pickup", keadaan === "ok", `${no}; ${cara}; ${jadwal ?? "-"}; ${oleh}${pesan ? "; " + pesan : ""}`);
  };
  try {
    const st = await statusPesanan(api, no);
    if (st === "PROCESSED") { await tutup("ok", "sudah diatur di tempat lain", null); return { hasil: "sudah", resi: await ambilResi(api, no, 3) }; }
    if (st !== "READY_TO_SHIP") { await tutup("gagal", "status " + (st || "tidak terbaca"), null); return { hasil: "gagal", pesan: st ? "Pesanan tidak bisa diatur (status " + st + ")." : "Status pesanan tidak terbaca, coba lagi." }; }
    const q = await pilihan(api, no);
    if (!q.p) { await tutup("gagal", q.galat ?? "", null); return { hasil: "gagal", pesan: q.galat }; }
    const badan: Obj = { order_sn: no }; let jadwal = "antar sendiri";
    if (cara === "pickup") {
      const s = q.p.pickup ? q.p.slot.find((x) => x.tgl === tgl && x.teks === teks) : undefined;
      if (!s || q.p.alamat === null) { await tutup("gagal", "jadwal tidak tersedia", null); return { hasil: "gagal", pesan: "Jadwal jemput itu sudah tidak tersedia. Pilih lagi." }; }
      badan.pickup = { address_id: q.p.alamat, pickup_time_id: s.id };
      jadwal = new Date((s.tgl + 8 * 3600) * 1000).toISOString().slice(0, 10) + (s.teks ? " " + s.teks : "");
    } else {
      if (!q.p.dropoff) { await tutup("gagal", "dropoff tidak tersedia", null); return { hasil: "gagal", pesan: "Kurir ini tidak menyediakan antar sendiri." }; }
      badan.dropoff = {};
    }
    const h = await api("/api/v2/logistics/ship_order", {}, badan);
    if (h.galat !== undefined) {
      // jawaban terputus bisa saja sudah berhasil: pastikan lewat status pesanan
      if (h.putus) await tunggu(2500);
      if (!(h.putus && await statusPesanan(api, no) === "PROCESSED")) { await tutup("gagal", h.galat, jadwal); return { hasil: "gagal", pesan: h.galat }; }
    }
    await tutup("ok", null, jadwal);
    return { hasil: "ok", jadwal, resi: await ambilResi(api, no, 8) };
  } catch (e) { await tutup("gagal", e instanceof Error ? e.message : "galat", null); throw e; }
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  try {
    if (req.method === "GET") {
      const k = await atur("shopee_mulai_kunci"), q = new URL(req.url).searchParams.get("kurir");
      if (!k || !q || !samaAman(q, k)) return json({ pesan: "Tautan tidak berlaku." }, 403);
      return json(await kurir());
    }
    if (req.method !== "POST") return json({ ok: false, pesan: "Metode tidak didukung." }, 405);
    const auth = req.headers.get("Authorization") || "";
    const orang = createClient(URL_DB, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
    const [pr, us] = await Promise.all([orang.rpc("peran_saya"), db.auth.getUser(auth.replace(/^Bearer\s+/i, ""))]);
    const peran = pr.error || us.error || !us.data.user ? "" : String(pr.data ?? ""), mode = await atur("kp_pickup_shopee");
    if (!((mode === "ya" && ["manajemen", "kendali_bisnis", "gudang"].includes(peran)) || (mode === "uji" && peran === "manajemen"))) return json({ ok: false, pesan: "Minta pickup dari aplikasi belum dibuka untuk akun ini." }, 403);
    const email = String(us.data.user?.email ?? "").toLowerCase();
    const b = await req.json().catch(() => ({})) as Obj, cocok = (x: string) => /^[A-Z0-9]{10,20}$/.test(x);
    if (b.aksi === "pilihan") {
      const no = [...new Set((Array.isArray(b.no) ? b.no : []).map(String))].filter(cocok).slice(0, 50);
      if (!no.length) return json({ ok: false, pesan: "Pilih pesanan dulu." }, 400);
      const api = await buatApi(), hasil: Obj[] = [];
      for (let i = 0; i < no.length; i += 5) hasil.push(...await Promise.all(no.slice(i, i + 5).map(async (n) => {
        const q = await pilihan(api, n);
        return q.p ? { no: n, pickup: q.p.pickup, dropoff: q.p.dropoff, slot: q.p.slot.map((s) => ({ tgl: s.tgl, teks: s.teks, saran: s.saran })) } : { no: n, galat: q.galat };
      })));
      return json({ ok: true, hasil });
    }
    if (b.aksi === "atur") {
      const no = String(b.no ?? ""), cara = String(b.cara ?? "");
      if (!cocok(no) || !["pickup", "dropoff"].includes(cara)) return json({ ok: false, pesan: "Pilih pesanan dulu." }, 400);
      const { data: o } = await db.from("pengguna").select("nama").eq("email", email).eq("aktif", true).limit(1).maybeSingle();
      return json({ ok: true, no, ...await aturSatu(no, cara, Number(b.tgl), String(b.teks ?? ""), String(o?.nama ?? email)) });
    }
    return json({ ok: false, pesan: "Perintah tidak dikenal." }, 400);
  } catch (e) {
    const p = e instanceof Error ? e.message : "tidak diketahui";
    await catat("minta_pickup", false, p);
    return json({ ok: false, pesan: "Terjadi gangguan: " + p });
  }
});

