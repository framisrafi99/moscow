// produk-batal: sembunyikan atau hapus produk yang DIBUAT dari formulir Produk baru (sql/374, 377). Produk lain di toko tidak bisa disentuh dari sini.
//   POST { aksi: "sembunyi", platform, token } -> produk yang sudah tayang disembunyikan lagi dari pembeli
//   POST { aksi: "hapus", platform, token }    -> produk yang masih tersembunyi dihapus dari toko (tidak bisa dikembalikan)
// Nomor produk diambil dari catatan kita (kp_produk_baru_toko), bukan dari browser. Yang sudah punya pesanan ditolak.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

const URL_DB = Deno.env.get("SUPABASE_URL")!;
const db = createClient(URL_DB, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (isi: unknown, status = 200) => new Response(JSON.stringify(isi), { status, headers: { ...CORS, "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });
type Obj = Record<string, unknown>;
const NAMA: Record<string, string> = { shopee: "Shopee", tiktok: "Tokopedia", lazada: "Lazada" };
const larik = (v: unknown) => (Array.isArray(v) ? v : []) as Obj[];
const obj = (v: unknown) => ((v && typeof v === "object" ? v : {}) as Obj);

async function atur(k: string): Promise<string | null> {
  const { data, error } = await db.from("mp_api_atur").select("nilai").eq("kunci", k).maybeSingle();
  if (error) throw new Error("baca setelan: " + error.message);
  return data?.nilai ?? null;
}
async function catat(platform: string, berhasil: boolean, rincian: string) {
  try { await db.from("mp_api_log").insert({ platform, kejadian: "produk_batal", berhasil, rincian: rincian.slice(0, 500) }); } catch (_) { /* abaikan */ }
}
async function hmac(kunci: string, pesan: string): Promise<string> {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(kunci), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return [...new Uint8Array(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(pesan)))].map((b) => b.toString(16).padStart(2, "0")).join("");
}
async function izin(p: string) {
  const { data } = await db.from("mp_api_token").select("access_token, open_id, sandi_toko").eq("platform", p).eq("aktif", true).order("diperbarui", { ascending: false }).limit(1).maybeSingle();
  if (!data?.access_token) throw new Error("toko " + NAMA[p] + " belum terhubung");
  return data as { access_token: string; open_id: string; sandi_toko: string };
}

async function shopee(aksi: string, id: string) {
  const pid = await atur("shopee_partner_id"), pk = Deno.env.get("SHOPEE_PARTNER_KEY")?.trim(), host = (await atur("shopee_host")) || "https://partner.shopeemobile.com", tk = await izin("shopee");
  if (!pid || !pk) throw new Error("aplikasi Shopee belum siap");
  const jalur = "/api/v2/product/" + (aksi === "hapus" ? "delete_item" : "unlist_item"), ts = String(Math.floor(Date.now() / 1000)), u = new URL(host + jalur);
  const p: Record<string, string> = { partner_id: pid, timestamp: ts, sign: await hmac(pk, pid + jalur + ts + tk.access_token + tk.open_id), access_token: tk.access_token, shop_id: String(tk.open_id) };
  for (const k of Object.keys(p)) u.searchParams.set(k, p[k]);
  const j = await (await fetch(u, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(aksi === "hapus" ? { item_id: Number(id) } : { item_list: [{ item_id: Number(id), unlist: true }] }) })).json() as Obj;
  const g = larik(obj(j.response).failure_list)[0];
  if (j.error || g) throw new Error(g ? String(g.failed_reason ?? "ditolak Shopee") : `${j.error}: ${j.message}`);
}

async function tiktok(aksi: string, id: string) {
  const ak = await atur("tiktok_app_key"), rahasia = Deno.env.get("TIKTOK_APP_SECRET")?.trim(), tk = await izin("tiktok");
  if (!ak || !rahasia) throw new Error("aplikasi TikTok belum siap");
  const jalur = "/product/202309/products" + (aksi === "hapus" ? "" : "/deactivate"), isi = JSON.stringify(aksi === "hapus" ? { product_ids: [id] } : { product_ids: [id], listing_platforms: ["TOKOPEDIA", "TIKTOK_SHOP"] });
  const p: Record<string, string> = { shop_cipher: String(tk.sandi_toko), app_key: ak, timestamp: String(Math.floor(Date.now() / 1000)) }, u = new URL("https://open-api.tiktokglobalshop.com" + jalur);
  for (const k of Object.keys(p)) u.searchParams.set(k, p[k]);
  u.searchParams.set("sign", await hmac(rahasia, rahasia + jalur + Object.keys(p).sort().map((k) => k + p[k]).join("") + isi + rahasia));
  const j = await (await fetch(u, { method: aksi === "hapus" ? "DELETE" : "POST", headers: { "x-tts-access-token": tk.access_token, "content-type": "application/json" }, body: isi })).json() as Obj;
  const g = larik(obj(j.data).errors)[0];
  if (j.code !== 0 || g) throw new Error(g ? String(g.message ?? "ditolak Tokopedia") : `${j.code}: ${j.message}`);
}

async function lazada(aksi: string, id: string) {
  const ak = await atur("lazada_app_key"), rahasia = Deno.env.get("LAZADA_APP_SECRET")?.trim(), tk = await izin("lazada");
  if (!ak || !rahasia) throw new Error("aplikasi Lazada belum siap");
  const api = async (jalur: string, param: Record<string, string>, metode = "GET"): Promise<Obj> => {
    const p: Record<string, string> = { ...param, app_key: ak, access_token: tk.access_token, timestamp: String(Date.now()), sign_method: "sha256" };
    p.sign = (await hmac(rahasia, jalur + Object.keys(p).sort().map((k) => k + p[k]).join(""))).toUpperCase();
    const f = new URLSearchParams(p), u = "https://api.lazada.co.id/rest" + jalur;
    const j = await (await fetch(metode === "GET" ? u + "?" + f : u, metode === "GET" ? {} : { method: "POST", body: f })).json() as Obj;
    if (String(j.code) !== "0") { const d = larik(j.detail)[0]; throw new Error(`${j.code}: ${d?.message ?? j.message}`); }
    return obj(j.data);
  };
  const sku = larik((await api("/product/item/get", { item_id: id })).skus).map((s) => String(s.SkuId));
  if (!sku.length) throw new Error("isi produk tidak terbaca di Lazada");
  if (aksi === "hapus") await api("/product/remove", { sku_id_list: JSON.stringify(sku.map((s) => `SkuId_${id}_${s}`)) }, "POST");
  else await api("/product/update", { payload: JSON.stringify({ Request: { Product: { ItemId: id, Skus: { Sku: sku.map((s) => ({ SkuId: s, Status: "inactive" })) } } } }) }, "POST");
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ ok: false, pesan: "Metode tidak didukung." }, 405);
  let platform = "";
  try {
    const auth = req.headers.get("Authorization") || "";
    const orang = createClient(URL_DB, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
    const [pr, us] = await Promise.all([orang.rpc("peran_saya"), db.auth.getUser(auth.replace(/^Bearer\s+/i, ""))]);
    const peran = pr.error || us.error || !us.data.user ? "" : String(pr.data ?? ""), mode = await atur("kp_baru");
    if (!((mode === "ya" && ["manajemen", "kendali_bisnis", "gudang"].includes(peran)) || peran === "manajemen")) return json({ ok: false, pesan: "Akses ditolak." }, 403);
    const b = await req.json().catch(() => ({})) as Obj, aksi = String(b.aksi ?? ""), token = String(b.token ?? ""), email = String(us.data.user?.email ?? "").toLowerCase(); platform = String(b.platform ?? "");
    if (!NAMA[platform] || !["sembunyi", "hapus"].includes(aksi) || !/^[A-Za-z0-9-]{10,60}$/.test(token)) return json({ ok: false, pesan: "Perintah tidak dikenal." }, 400);
    const { data: x } = await db.from("kp_produk_baru_toko").select("hasil, id_produk").eq("token", token).eq("platform", platform).maybeSingle();
    const { data: pb } = await db.from("kp_produk_baru").select("nama").eq("token", token).maybeSingle();
    if (!x || !pb) return json({ ok: false, pesan: "Produk ini tidak dibuat dari sini." });
    if (x.hasil === "dihapus") return json({ ok: true, hasil: "dihapus" });
    if (!/^\d{3,25}$/.test(String(x.id_produk ?? ""))) return json({ ok: false, pesan: "Nomor produknya tidak tercatat. Hapus dari Seller Center " + NAMA[platform] + "." });
    if (aksi === "sembunyi" && x.hasil !== "tayang") return json({ ok: false, pesan: "Produk ini tidak sedang tayang." });
    if (aksi === "hapus") {
      if (x.hasil !== "sembunyi") return json({ ok: false, pesan: "Produknya masih tayang. Sembunyikan dulu." });
      const { data: ps, error } = await db.from("mp_pesanan").select("id").eq("nama_produk", pb.nama).limit(1);
      if (error) throw new Error("cek pesanan: " + error.message);
      if (ps?.length) return json({ ok: false, pesan: "Sudah ada pesanan untuk produk ini, jadi tidak dihapus. Biarkan tersembunyi." });
    }
    const id = String(x.id_produk), { data: o } = await db.from("pengguna").select("nama").eq("email", email).eq("aktif", true).limit(1).maybeSingle(), oleh = String(o?.nama ?? email);
    await (platform === "shopee" ? shopee(aksi, id) : platform === "tiktok" ? tiktok(aksi, id) : lazada(aksi, id));
    const hasil = aksi === "hapus" ? "dihapus" : "sembunyi";
    await db.from("kp_produk_baru_toko").update({ hasil, pesan: aksi === "hapus" ? "Dihapus oleh " + oleh : null, waktu: new Date().toISOString() }).eq("token", token).eq("platform", platform);
    if (aksi === "hapus") await db.rpc("_kp_baru_bersihkan", { p_token: token });
    await catat(platform, true, `${id}; ${aksi}; ${String(pb.nama).slice(0, 80)}; ${oleh}`);
    return json({ ok: true, hasil });
  } catch (e) {
    const p = e instanceof Error ? e.message : "tidak diketahui";
    if (platform) await catat(platform, false, p);
    return json({ ok: false, pesan: p });
  }
});
