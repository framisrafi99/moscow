// harga-kirim: ubah harga jual produk di Shopee / Tokopedia (TikTok Shop) / Lazada dari Kantor Packing atau Master Data.
//   GET  ?cek=<kunci shopee>  -> hanya MEMBACA: contoh harga asli & harga promo tiap toko
//   POST { aksi: "ubah", platform, id_produk, sku: [{ id, harga }], token, yakin } -> MENGUBAH harga SATU produk di SATU toko
// Hanya harga. Stok tidak pernah dikirim (masih dipegang Master Online).
// Mode kp_harga_shopee / _tiktok / _lazada: uji = hanya manajemen, ya = semua peran Kantor Packing, lainnya = mati.
// Pengaman: harga lama dibaca langsung dari toko dan dicatat (kp_harga_log); produk yang sedang promo ditolak; di bawah HPP ditolak;
// berubah lebih dari 30% harus yakin; permintaan yang sama (token) tidak dikirim dua kali; hasilnya dibaca ulang dari toko.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

const URL_DB = Deno.env.get("SUPABASE_URL")!;
const db = createClient(URL_DB, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "GET, POST, OPTIONS" };
const json = (isi: unknown, status = 200) => new Response(JSON.stringify(isi), { status, headers: { ...CORS, "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });
type Obj = Record<string, unknown>;
type Harga = { asli: number; jual: number };               // asli = harga yang bisa diubah, jual = harga yang dibayar pembeli
type Toko = { baca: (idProduk: string) => Promise<Record<string, Harga>>; tulis: (idProduk: string, sku: { id: string; harga: number }[]) => Promise<void> };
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
  try { await db.from("mp_api_log").insert({ platform, kejadian: "ubah_harga", berhasil, rincian: rincian.slice(0, 500) }); } catch (_) { /* abaikan */ }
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
    if (j?.error) throw new Error(/promotion/i.test(String(j.error)) ? "produk sedang ikut promo di Shopee, harganya dikunci" : `${j.error}: ${j.message}`);
    return (j.response ?? {}) as Obj;
  };
  const harga = (o: Obj): Harga => { const p = larik(o.price_info)[0] ?? {}; return { asli: num(p.original_price), jual: num(p.current_price) }; };
  return {
    baca: async (id) => {
      const it = larik((await api("/api/v2/product/get_item_base_info", { item_id_list: id })).item_list)[0];
      if (!it) throw new Error("produk tidak ditemukan di Shopee");
      if (!it.has_model) return { [id]: harga(it) };
      return Object.fromEntries(larik((await api("/api/v2/product/get_model_list", { item_id: id })).model).map((m) => [String(m.model_id), harga(m)]));
    },
    tulis: async (id, sku) => {
      const r = await api("/api/v2/product/update_price", {}, { item_id: Number(id), price_list: sku.map((s) => ({ ...(s.id === id ? {} : { model_id: Number(s.id) }), original_price: s.harga })) });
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
    // TikTok hanya memberi harga sebelum diskon di sini; promo toko tidak ikut berubah.
    baca: async (id) => Object.fromEntries(larik((await api(`/product/202309/products/${id}`)).skus).map((s) => { const h = num(((s.price ?? {}) as Obj).tax_exclusive_price ?? ((s.price ?? {}) as Obj).sale_price); return [String(s.id), { asli: h, jual: h }]; })),
    tulis: async (id, sku) => {
      const r = await api(`/product/202309/products/${id}/prices/update`, { skus: sku.map((s) => ({ id: s.id, price: { amount: String(s.harga), currency: "IDR" } })) });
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
    baca: async (id) => Object.fromEntries(larik(((await api("/product/item/get", { item_id: id })).data as Obj)?.skus).map((s) => [String(s.SkuId), { asli: num(s.price), jual: num(s.special_price) || num(s.price) }])),
    tulis: async (id, sku) => { await api("/product/price_quantity/update", { payload: JSON.stringify({ Request: { Product: { Skus: { Sku: sku.map((s) => ({ ItemId: id, SkuId: s.id, Price: String(s.harga) })) } } } }) }, "POST"); },
  };
}
const buka = (p: string) => (p === "shopee" ? shopee() : p === "tiktok" ? tiktok() : lazada());

async function ubah(platform: string, idProduk: string, sku: { id: string; harga: number }[], token: string, yakin: boolean, oleh: string): Promise<Obj> {
  const { data: ada, error } = await db.from("mp_api_produk").select("id_sku, nama, variasi, kode, warna, cara_padan").eq("platform", platform).eq("id_produk", idProduk).in("id_sku", sku.map((s) => s.id));
  if (error) throw new Error("baca produk: " + error.message);
  const dik = new Map((ada ?? []).map((x) => [x.id_sku, x]));
  if (dik.size !== sku.length || [...dik.values()].some((x) => x.cara_padan !== "padanan" || !x.kode)) return { hasil: "gagal", pesan: "Ada varian yang belum dipasangkan ke kode barang." };
  for (const s of sku) {
    const { data: h, error: eh } = await db.rpc("_mde_hpp_kini", { p_k: dik.get(s.id)!.kode });
    if (eh) throw new Error("HPP tidak terbaca, harga tidak dikirim");
    if (num(h) > 0 && s.harga < num(h)) return { hasil: "gagal", pesan: `${dik.get(s.id)!.kode}: harga di bawah HPP ${num(h).toLocaleString("id-ID")}.` };
  }
  const toko = await buka(platform), lama = await toko.baca(idProduk);
  const kirim = sku.filter((s) => lama[s.id] && lama[s.id].asli !== s.harga);
  if (sku.some((s) => !lama[s.id])) return { hasil: "gagal", pesan: "Varian tidak ditemukan di " + NAMA[platform] + ". Tarik data produk dulu." };
  if (sku.some((s) => lama[s.id].jual !== lama[s.id].asli)) return { hasil: "promo", pesan: "Sedang ada harga promo di " + NAMA[platform] + ". Ubah atau hentikan promonya dulu." };
  if (!kirim.length) return { hasil: "sama", pesan: "Harganya memang sudah segitu." };
  if (!yakin && kirim.some((s) => lama[s.id].asli > 0 && Math.abs(s.harga - lama[s.id].asli) / lama[s.id].asli > 0.3)) return { hasil: "yakin", pesan: "Perubahannya lebih dari 30%." };
  // klaim: token yang sama tidak pernah dikirim dua kali
  const { data: baru, error: e2 } = await db.from("kp_harga_log").upsert(kirim.map((s) => ({ token, platform, id_produk: idProduk, id_sku: s.id, kode: dik.get(s.id)!.kode, warna: dik.get(s.id)!.warna, nama: dik.get(s.id)!.nama, variasi: dik.get(s.id)!.variasi, lama: lama[s.id].asli, baru: s.harga, oleh })), { onConflict: "token,platform,id_sku", ignoreDuplicates: true }).select("id");
  if (e2) throw new Error("catat: " + e2.message);
  if ((baru ?? []).length !== kirim.length) return { hasil: "gagal", pesan: "Permintaan ini sudah pernah dikirim. Muat ulang untuk melihat hasilnya." };
  const tutup = (hasil: string, pesan: string | null) => db.from("kp_harga_log").update({ hasil, pesan }).in("id", baru!.map((x) => x.id));
  let salah = "";
  try { await toko.tulis(idProduk, kirim); } catch (e) { salah = e instanceof Error ? e.message : "galat"; }
  // jawaban toko bisa terputus atau terlambat: yang dipercaya adalah harga yang terbaca di toko
  let cocok = false, kini: Record<string, Harga> = {};
  for (let i = 0; i < (salah ? 1 : 4) && !cocok; i++) { await tunggu(1200); try { kini = await toko.baca(idProduk); cocok = kirim.every((s) => kini[s.id]?.asli === s.harga); } catch (_) { /* dicoba lagi */ } }
  for (const s of kirim) if (kini[s.id]) await db.from("mp_api_produk").update({ harga: kini[s.id].jual }).eq("platform", platform).eq("id_sku", s.id);
  const hasil = cocok ? "ok" : salah ? "gagal" : "belum_terbaca", pesan = cocok ? null : salah || "Sudah dikirim, tapi harga barunya belum terbaca di toko.";
  await tutup(hasil, pesan);
  await catat(platform, cocok, `${idProduk}; ${kirim.length} varian; ${kirim[0] ? lama[kirim[0].id].asli + " -> " + kirim[0].harga : ""}; ${hasil}; ${oleh}${pesan ? "; " + pesan : ""}`);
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
        const { data } = await db.from("mp_api_produk").select("id_produk").eq("platform", p).eq("cara_padan", "padanan").in("status_produk", ["NORMAL", "ACTIVATE", "ACTIVE"]).order("id_produk").limit(400);
        const id = [...new Set((data ?? []).map((x) => x.id_produk))].filter((_, i) => i % 6 === 0).slice(0, 12), t = await buka(p); let sku = 0, promo = 0; const contoh: Obj[] = [];
        for (const x of id) { try { const h = await t.baca(x); for (const s of Object.values(h)) { sku++; if (s.asli !== s.jual) { promo++; if (contoh.length < 3) contoh.push({ x, ...s }); } } } catch (e) { contoh.push({ x, galat: String((e as Error).message) }); } }
        out[p] = { produk: id.length, sku, promo, contoh };
      }
      return json(out);
    }
    if (req.method !== "POST") return json({ ok: false, pesan: "Metode tidak didukung." }, 405);
    const b = await req.json().catch(() => ({})) as Obj; platform = String(b.platform ?? "");
    const idProduk = String(b.id_produk ?? ""), token = String(b.token ?? ""), sku = larik(b.sku).map((s) => ({ id: String(s.id ?? ""), harga: Number(s.harga) }));
    if (b.aksi !== "ubah" || !NAMA[platform] || !/^\d{5,25}$/.test(idProduk) || !/^[A-Za-z0-9-]{10,60}$/.test(token) || !sku.length || sku.length > 50 || new Set(sku.map((s) => s.id)).size !== sku.length ||
      sku.some((s) => !/^\d{5,25}$/.test(s.id) || !Number.isInteger(s.harga) || s.harga < 100 || s.harga > 50_000_000)) return json({ ok: false, pesan: "Isian harga tidak benar." }, 400);
    const auth = req.headers.get("Authorization") || "";
    const orang = createClient(URL_DB, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
    const [pr, us] = await Promise.all([orang.rpc("peran_saya"), db.auth.getUser(auth.replace(/^Bearer\s+/i, ""))]);
    const peran = pr.error || us.error || !us.data.user ? "" : String(pr.data ?? ""), mode = await atur("kp_harga_" + platform);
    if (!((mode === "ya" && ["manajemen", "kendali_bisnis", "gudang"].includes(peran)) || (mode === "uji" && peran === "manajemen"))) return json({ ok: false, pesan: "Ubah harga " + NAMA[platform] + " belum dibuka untuk akun ini." }, 403);
    const email = String(us.data.user?.email ?? "").toLowerCase();
    const { data: o } = await db.from("pengguna").select("nama").eq("email", email).eq("aktif", true).limit(1).maybeSingle();
    return json({ ok: true, ...await ubah(platform, idProduk, sku, token, b.yakin === true, String(o?.nama ?? email)) });
  } catch (e) {
    const p = e instanceof Error ? e.message : "tidak diketahui";
    if (platform) await catat(platform, false, p);
    return json({ ok: false, pesan: "Terjadi gangguan: " + p });
  }
});
