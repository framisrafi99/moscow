// iklan-atur: nyalakan / matikan iklan SATU produk di Shopee. sql/383, sql/387.
//   keluar / masuk = produk di iklan otomatis toko (GMV Max); jeda / lanjut = produk yang punya iklan sendiri.
//   GET  ?tarik=<kunci shopee>                          -> hanya MEMBACA daftar produk yang dikeluarkan dari iklan ke mp_iklan_keluar
//   GET  ?tarik=<kunci>&iklan=<id>&produk=<id>          -> hanya MEMBACA status satu iklan produk
//   POST { aksi: "baca" }                               -> sama, untuk layar Hasil iklan
//   POST { aksi: "keluar" | "masuk" | "jeda" | "lanjut", id_produk, token } -> MENGUBAH iklan satu produk, lalu dibaca ulang
// Tidak bisa mengubah anggaran, target ROAS, jadwal, atau menjeda iklan toko. Hanya manajemen dan kendali_bisnis, dan hanya kalau iklan_atur = ya.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

const URL_DB = Deno.env.get("SUPABASE_URL")!;
const db = createClient(URL_DB, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "GET, POST, OPTIONS" };
const json = (isi: unknown, status = 200) => new Response(JSON.stringify(isi), { status, headers: { ...CORS, "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });
type Obj = Record<string, unknown>;
class Putus extends Error {}
const obj = (v: unknown) => ((v && typeof v === "object" ? v : {}) as Obj);
const tunggu = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function atur(k: string): Promise<string | null> {
  const { data, error } = await db.from("mp_api_atur").select("nilai").eq("kunci", k).maybeSingle();
  if (error) throw new Error("baca setelan: " + error.message);
  return data?.nilai ?? null;
}
async function catat(kejadian: string, berhasil: boolean, rincian: string) { try { await db.from("mp_api_log").insert({ platform: "shopee", kejadian, berhasil, rincian: rincian.slice(0, 500) }); } catch (_) { /* abaikan */ } }
function samaAman(a: string, b: string) { const x = new TextEncoder().encode(a), y = new TextEncoder().encode(b); if (x.length !== y.length) return false; let d = 0; for (let i = 0; i < x.length; i++) d |= x[i] ^ y[i]; return d === 0; }
async function hmac(kunci: string, pesan: string): Promise<string> {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(kunci), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return [...new Uint8Array(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(pesan)))].map((b) => b.toString(16).padStart(2, "0")).join("");
}
async function buka() {
  const pid = await atur("shopee_partner_id"), pk = Deno.env.get("SHOPEE_PARTNER_KEY")?.trim(), host = (await atur("shopee_host")) || "https://partner.shopeemobile.com";
  const { data: tk } = await db.from("mp_api_token").select("access_token, open_id").eq("platform", "shopee").eq("aktif", true).order("diperbarui", { ascending: false }).limit(1).maybeSingle();
  if (!pid || !pk || !tk?.access_token) throw new Error("toko Shopee belum terhubung");
  // Yang kena batas panggilan belum diproses Shopee, jadi aman diulang
  return async (nama: string, badan: Obj, baca = false): Promise<Obj> => {
    const jalur = "/api/v2/ads/" + nama;
    for (let c = 0; ; c++) {
      const ts = String(Math.floor(Date.now() / 1000)), u = new URL(host + jalur);
      const p: Record<string, string> = { partner_id: pid, timestamp: ts, sign: await hmac(pk, pid + jalur + ts + tk.access_token + tk.open_id), access_token: tk.access_token, shop_id: String(tk.open_id) };
      if (baca) for (const k of Object.keys(badan)) p[k] = String(badan[k]);
      for (const k of Object.keys(p)) u.searchParams.set(k, p[k]);
      let j: Obj; try { j = await (await fetch(u, baca ? {} : { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(badan) })).json(); } catch (_) { throw new Putus("jawaban Shopee terputus"); }
      if (!j.error) return obj(j.response);
      if (!/rate_limit/i.test(String(j.error)) || c >= 5) throw new Error(`${j.error}: ${j.message}`);
      await tunggu(2000 + c * 1500);
    }
  };
}
type Api = Awaited<ReturnType<typeof buka>>;
async function daftarKeluar(api: Api): Promise<Set<string>> {
  const s = new Set<string>();
  for (let off = 0; off < 2000; off += 100) { const r = await api("list_gms_user_deleted_item", { offset: off, limit: 100 }); (Array.isArray(r.item_id_list) ? r.item_id_list : []).forEach((x) => s.add(String(x))); if (!r.has_next_page) break; await tunggu(700); }
  return s;
}
// Status satu iklan produk langsung dari Shopee: ongoing, paused, ended, ...
async function statusIklan(api: Api, iklan: string, produk: string): Promise<string> {
  const r = await api("get_product_level_campaign_setting_info", { info_type_list: "1", campaign_id_list: iklan }, true), c = (Array.isArray(r.campaign_list) ? r.campaign_list : []).map(obj).find((x) => String(x.campaign_id) === iklan), m = obj(c?.common_info);
  if (!c || !(Array.isArray(m.item_id_list) ? m.item_id_list : []).map(String).includes(produk)) throw new Error("Iklan produk ini tidak ditemukan di Shopee.");
  return String(m.campaign_status ?? "");
}
async function simpanKeluar(s: Set<string>) {
  const { data: ada, error } = await db.from("mp_iklan_keluar").select("id_produk").eq("platform", "shopee"); if (error) throw new Error(error.message);
  const lama = new Set((ada ?? []).map((x) => String(x.id_produk))), dibaca = new Date().toISOString(), baru = [...s].filter((x) => !lama.has(x)), hilang = [...lama].filter((x) => !s.has(x));
  if (baru.length) await db.from("mp_iklan_keluar").insert(baru.map((x) => ({ platform: "shopee", id_produk: x, dibaca })));
  if (hilang.length) await db.from("mp_iklan_keluar").delete().eq("platform", "shopee").in("id_produk", hilang);
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  let kejadian = "baca_iklan_keluar";
  try {
    if (req.method === "GET") {
      const q = new URL(req.url).searchParams, k = await atur("shopee_mulai_kunci"); if (!k || !samaAman(q.get("tarik") ?? "", k)) return json({ pesan: "Tautan tidak berlaku." }, 403);
      if (q.has("iklan")) return json({ berhasil: true, status: await statusIklan(await buka(), String(q.get("iklan")), String(q.get("produk"))) });
      const s = await daftarKeluar(await buka()); await simpanKeluar(s); await catat(kejadian, true, s.size + " produk di luar iklan toko");
      return json({ berhasil: true, keluar: s.size });
    }
    if (req.method !== "POST") return json({ ok: false, pesan: "Metode tidak didukung." }, 405);
    const auth = req.headers.get("Authorization") || "";
    const orang = createClient(URL_DB, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
    const [pr, us] = await Promise.all([orang.rpc("peran_saya"), db.auth.getUser(auth.replace(/^Bearer\s+/i, ""))]);
    if (pr.error || us.error || !us.data.user || !["manajemen", "kendali_bisnis"].includes(String(pr.data ?? ""))) return json({ ok: false, pesan: "Akses ditolak." }, 403);
    const b = await req.json().catch(() => ({})) as Obj, aksi = String(b.aksi ?? ""), id = String(b.id_produk ?? ""), token = String(b.token ?? "");
    if (aksi === "baca") { const s = await daftarKeluar(await buka()); await simpanKeluar(s); return json({ ok: true, keluar: s.size }); }
    if (!["keluar", "masuk", "jeda", "lanjut"].includes(aksi) || !/^\d{5,20}$/.test(id) || !/^[A-Za-z0-9-]{10,60}$/.test(token)) return json({ ok: false, pesan: "Perintah tidak dikenal." }, 400);
    if ((await atur("iklan_atur")) !== "ya") return json({ ok: false, pesan: "Mengatur iklan sedang dimatikan." });
    kejadian = "atur_iklan";
    const { data: pd } = await db.from("mp_api_produk").select("id_produk").eq("platform", "shopee").eq("id_produk", id).limit(1);
    if (!pd?.length) return json({ ok: false, pesan: "Produk ini tidak ada di daftar toko." });
    const sendiri = aksi === "jeda" || aksi === "lanjut"; let iklan = "";
    if (sendiri) {
      const { data: sd, error: es } = await db.rpc("_iklan_sendiri"); if (es) throw new Error("iklan sendiri: " + es.message);
      iklan = String((Array.isArray(sd) ? sd : []).map(obj).find((x) => String(x.id) === id)?.iklan ?? "");
      if (!/^\d+$/.test(iklan)) return json({ ok: false, pesan: "Produk ini tidak punya iklan sendiri." });
    } else {
      const { data: gm } = await db.from("mp_iklan_produk").select("id_iklan").eq("platform", "shopee").eq("id_produk", "TOTAL").order("bulan", { ascending: false }).limit(1).maybeSingle();
      iklan = String(gm?.id_iklan ?? ""); if (!/^\d+$/.test(iklan)) return json({ ok: false, pesan: "Iklan otomatis toko belum terbaca." });
    }
    const email = String(us.data.user.email ?? "").toLowerCase(), { data: o } = await db.from("pengguna").select("nama").eq("email", email).eq("aktif", true).limit(1).maybeSingle(), oleh = String(o?.nama ?? email);
    const { data: kl, error } = await db.rpc("_iklan_aksi_klaim", { p_token: token, p_iklan: iklan, p_produk: id, p_aksi: aksi, p_oleh: oleh });
    if (error) throw new Error("klaim: " + error.message);
    if (!kl.baru) return json(kl.pesan ? { ok: false, pesan: kl.pesan } : { ok: true, hasil: kl.hasil === "proses" ? "periksa" : kl.hasil, pesan: "Permintaan ini sudah dikirim sebelumnya." });
    const tutup = async (hasil: string, pesan: string | null) => { await db.rpc("_iklan_aksi_tutup", { p_id: kl.id, p_hasil: hasil, p_pesan: pesan }); await catat(kejadian, hasil !== "gagal", `${aksi} ${id}; ${hasil}; ${pesan ?? ""}; ${oleh}`); return json({ ok: true, hasil, pesan }); };
    if (sendiri) {
      const tuju = aksi === "jeda" ? "paused" : "ongoing"; let ap: Api, st = "";
      const simpan = (x: string) => db.from("mp_iklan").update({ status: x }).eq("platform", "shopee").eq("id_iklan", iklan);
      try {   // sampai di sini belum ada yang berubah
        ap = await buka(); st = await statusIklan(ap, iklan, id);
        if (st === tuju) { await simpan(st); return await tutup("gagal", aksi === "jeda" ? "Iklannya memang sudah nonaktif." : "Iklannya memang sudah aktif."); }
        if (!["ongoing", "paused"].includes(st)) { await simpan(st); return await tutup("gagal", "Iklan ini sudah berakhir di Shopee. Buat iklan baru di Seller Center."); }
      } catch (e) { return await tutup("gagal", (e as Error).message.slice(0, 300)); }
      let pt = false;
      try { await ap("edit_manual_product_ads", { reference_id: token.slice(0, 40), campaign_id: Number(iklan), edit_action: aksi === "jeda" ? "pause" : "resume" }); }
      catch (e) { if (!(e instanceof Putus)) return await tutup("gagal", (e as Error).message.slice(0, 300)); pt = true; }
      for (const ms of [1500, 3000, 4000]) { await tunggu(ms); try { if ((await statusIklan(ap, iklan, id)) === tuju) { await simpan(tuju); return await tutup("ok", null); } } catch (_) { /* coba lagi */ } }
      return await tutup("periksa", pt ? "Jawaban Shopee terputus. Cek di Seller Center." : "Shopee menerima perintahnya, tetapi statusnya belum berubah. Cek di Seller Center.");
    }
    const mau = aksi === "keluar"; let api: Api;
    try {   // sampai di sini belum ada yang berubah
      api = await buka(); const s = await daftarKeluar(api);
      if (s.has(id) === mau) { await simpanKeluar(s); return await tutup("gagal", mau ? "Produk ini memang sudah di luar iklan." : "Produk ini memang sudah ada di iklan."); }
    } catch (e) { return await tutup("gagal", (e as Error).message.slice(0, 300)); }
    let putus = false;
    try { await api("edit_gms_item_product_campaign", { campaign_id: Number(iklan), edit_action: mau ? "remove" : "add", item_id_list: [Number(id)] }); }
    catch (e) { if (!(e instanceof Putus)) return await tutup("gagal", (e as Error).message.slice(0, 300)); putus = true; }
    for (const ms of [1500, 3000, 4000]) { await tunggu(ms); try { const s = await daftarKeluar(api); if (s.has(id) === mau) { await simpanKeluar(s); return await tutup("ok", null); } } catch (_) { /* coba lagi */ } }
    return await tutup("periksa", putus ? "Jawaban Shopee terputus. Cek di Seller Center." : "Shopee menerima perintahnya, tetapi daftarnya belum berubah. Cek di Seller Center.");
  } catch (e) {
    const p = e instanceof Error ? e.message : "tidak diketahui"; await catat(kejadian, false, p);
    return json({ ok: false, pesan: "Terjadi gangguan: " + p });
  }
});
