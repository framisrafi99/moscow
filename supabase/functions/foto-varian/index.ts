// foto-varian: HANYA MEMBACA foto tiap warna/ukuran produk aktif di Shopee / Tokopedia (TikTok Shop) / Lazada ke mp_foto_varian (sql/394).
//   GET ?tarik=<kunci>&p=<toko>. Tidak ada perintah tulis ke toko di fungsi ini.
// Produk tanpa variasi memakai foto utamanya (utama = true). Variasi yang tidak punya foto sendiri TIDAK diisi foto utama.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

const URL_DB = Deno.env.get("SUPABASE_URL")!;
const db = createClient(URL_DB, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "GET" };
const json = (isi: unknown, status = 200) => new Response(JSON.stringify(isi), { status, headers: { ...CORS, "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });
type Obj = Record<string, unknown>;
const NAMA: Record<string, string> = { shopee: "Shopee", tiktok: "Tokopedia", lazada: "Lazada" };
const larik = (v: unknown) => (Array.isArray(v) ? v : []) as Obj[];
const teks = (v: unknown) => (Array.isArray(v) ? v.map(String) : []);
const obj = (v: unknown) => ((v && typeof v === "object" ? v : {}) as Obj);

async function atur(k: string): Promise<string | null> {
  const { data, error } = await db.from("mp_api_atur").select("nilai").eq("kunci", k).maybeSingle();
  if (error) throw new Error("baca setelan: " + error.message);
  return data?.nilai ?? null;
}
async function catat(platform: string, kejadian: string, berhasil: boolean, rincian: string) {
  try { await db.from("mp_api_log").insert({ platform, kejadian, berhasil, rincian: rincian.slice(0, 500) }); } catch (_) { /* abaikan */ }
}
function samaAman(a: string, b: string) { const x = new TextEncoder().encode(a), y = new TextEncoder().encode(b); if (x.length !== y.length) return false; let d = 0; for (let i = 0; i < x.length; i++) d |= x[i] ^ y[i]; return d === 0; }
async function hmac(kunci: string, pesan: string): Promise<string> {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(kunci), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return [...new Uint8Array(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(pesan)))].map((b) => b.toString(16).padStart(2, "0")).join("");
}
async function izin(p: string) {
  const { data } = await db.from("mp_api_token").select("access_token, open_id, sandi_toko").eq("platform", p).eq("aktif", true).order("diperbarui", { ascending: false }).limit(1).maybeSingle();
  if (!data?.access_token) throw new Error("toko " + NAMA[p] + " belum terhubung");
  return data as { access_token: string; open_id: string; sandi_toko: string };
}
async function ambil(u: string | URL, o: RequestInit): Promise<Obj> {
  let r: Response; try { r = await fetch(u, o); } catch (_) { throw new Error("jawaban toko terputus"); }
  try { return await r.json(); } catch (_) { throw new Error("jawaban toko tidak terbaca (" + r.status + ")"); }
}
type Baris = { id_sku: string; id_produk: string; url: string; utama: boolean };
type Sku = Map<string, string[]>;   // id_produk -> id_sku

async function shopee(P: Sku): Promise<Baris[]> {
  const pid = await atur("shopee_partner_id"), pk = Deno.env.get("SHOPEE_PARTNER_KEY")?.trim(), host = (await atur("shopee_host")) || "https://partner.shopeemobile.com", tk = await izin("shopee");
  if (!pid || !pk) throw new Error("aplikasi Shopee belum siap");
  const api = async (jalur: string, param: Record<string, string>): Promise<Obj> => {
    const ts = String(Math.floor(Date.now() / 1000)), u = new URL(host + jalur);
    const p: Record<string, string> = { ...param, partner_id: pid, timestamp: ts, sign: await hmac(pk, pid + jalur + ts + tk.access_token + tk.open_id), access_token: tk.access_token, shop_id: String(tk.open_id) };
    for (const k of Object.keys(p)) u.searchParams.set(k, p[k]);
    const j = await ambil(u, {}); if (j.error) throw new Error(`${j.error}: ${j.message}`); return obj(j.response);
  };
  const B: Baris[] = [], ids = [...P.keys()], polos = ids.filter((i) => P.get(i)!.length === 1 && P.get(i)![0] === i), ber = ids.filter((i) => !polos.includes(i));
  for (let i = 0; i < polos.length; i += 50) for (const it of larik((await api("/api/v2/product/get_item_base_info", { item_id_list: polos.slice(i, i + 50).join(",") })).item_list)) { const u = teks(obj(it.image).image_url_list)[0]; if (u) B.push({ id_sku: String(it.item_id), id_produk: String(it.item_id), url: u, utama: true }); }
  await bertahap(ber, 5, async (id) => {
    const d = await api("/api/v2/product/get_model_list", { item_id: id }), t = larik(d.tier_variation);
    for (const m of larik(d.model)) {
      const ix = (Array.isArray(m.tier_index) ? m.tier_index : []) as number[];
      const u = ix.map((v, k) => String(obj(larik(obj(t[k]).option_list)[v]?.image).image_url ?? "")).filter(Boolean)[0];
      if (u) B.push({ id_sku: String(m.model_id), id_produk: id, url: u, utama: false });
    }
  });
  return B;
}

async function tiktok(P: Sku): Promise<Baris[]> {
  const ak = await atur("tiktok_app_key"), rahasia = Deno.env.get("TIKTOK_APP_SECRET")?.trim(), tk = await izin("tiktok");
  if (!ak || !rahasia) throw new Error("aplikasi TikTok belum siap");
  const B: Baris[] = [], g = (x: Obj) => teks(x.thumb_urls)[0] ?? teks(x.urls)[0] ?? "";
  await bertahap([...P.keys()], 6, async (id) => {
    const jalur = `/product/202309/products/${id}`, p: Record<string, string> = { shop_cipher: String(tk.sandi_toko), app_key: ak, timestamp: String(Math.floor(Date.now() / 1000)) }, u = new URL("https://open-api.tiktokglobalshop.com" + jalur);
    for (const k of Object.keys(p)) u.searchParams.set(k, p[k]);
    u.searchParams.set("sign", await hmac(rahasia, rahasia + jalur + Object.keys(p).sort().map((k) => k + p[k]).join("") + rahasia));
    const j = await ambil(u, { headers: { "x-tts-access-token": tk.access_token, "content-type": "application/json" } }); if (j.code !== 0) throw new Error(`${j.code}: ${j.message}`);
    const d = obj(j.data), S = larik(d.skus);
    for (const s of S) {
      const v = larik(s.sales_attributes).map((a) => g(obj(a.sku_img))).filter(Boolean)[0] ?? "", ut = !v && S.length === 1, url = v || (ut ? g(obj(larik(d.main_images)[0])) : "");
      if (url) B.push({ id_sku: String(s.id), id_produk: id, url, utama: ut });
    }
  });
  return B;
}

async function lazada(P: Sku): Promise<Baris[]> {
  const ak = await atur("lazada_app_key"), rahasia = Deno.env.get("LAZADA_APP_SECRET")?.trim(), tk = await izin("lazada");
  if (!ak || !rahasia) throw new Error("aplikasi Lazada belum siap");
  const B: Baris[] = [];
  for (let off = 0; off < 5000; off += 50) {
    const jalur = "/products/get", p: Record<string, string> = { filter: "all", limit: "50", offset: String(off), app_key: ak, access_token: tk.access_token, timestamp: String(Date.now()), sign_method: "sha256" };
    p.sign = (await hmac(rahasia, jalur + Object.keys(p).sort().map((k) => k + p[k]).join(""))).toUpperCase();
    const j = await ambil("https://api.lazada.co.id/rest" + jalur + "?" + new URLSearchParams(p), {}); if (String(j.code) !== "0") throw new Error(`${j.code}: ${j.message}`);
    const L = larik(obj(j.data).products);
    for (const x of L) { const id = String(x.item_id), S = larik(x.skus); if (!P.has(id)) continue;
      for (const s of S) { const v = teks(s.Images).filter(Boolean)[0] ?? "", ut = !v && S.length === 1, url = v || (ut ? teks(x.images).filter(Boolean)[0] ?? "" : ""); if (url) B.push({ id_sku: String(s.SkuId), id_produk: id, url, utama: ut }); } }
    if (L.length < 50) break;
  }
  return B;
}

// Menjalankan pekerjaan beberapa sekaligus; satu produk gagal tidak menggagalkan yang lain, tapi separuh lebih gagal = berhenti.
async function bertahap(ids: string[], n: number, f: (id: string) => Promise<void>) {
  let gagal = 0, akhir = "";
  for (let i = 0; i < ids.length; i += n) await Promise.all(ids.slice(i, i + n).map((id) => f(id).catch((e) => { gagal++; akhir = (e as Error).message; })));
  if (gagal > ids.length / 2) throw new Error(`${gagal} produk tidak terbaca; ${akhir}`);
}
async function sidik(url: string, p: string): Promise<string | null> {
  try {
    const r = await fetch(p === "shopee" ? url + "_tn" : url, { signal: AbortSignal.timeout(8000) }); if (!r.ok) { await r.body?.cancel(); return null; }
    return [...new Uint8Array(await crypto.subtle.digest("SHA-256", await r.arrayBuffer()))].map((b) => b.toString(16).padStart(2, "0")).join("");
  } catch (_) { return null; }
}

async function tarik(p: string) {
  const P: Sku = new Map(); let sku = 0;
  for (let i = 0; ; i += 1000) {
    const { data, error } = await db.from("mp_api_produk").select("id_produk, id_sku").eq("platform", p).in("status_produk", ["NORMAL", "ACTIVATE", "ACTIVE"]).order("id_sku").range(i, i + 999); if (error) throw new Error(error.message);
    for (const x of data ?? []) { const k = String(x.id_produk); P.set(k, [...(P.get(k) ?? []), String(x.id_sku)]); sku++; }
    if ((data ?? []).length < 1000) break;
  }
  const B = await (p === "shopee" ? shopee(P) : p === "tiktok" ? tiktok(P) : lazada(P)), U = [...new Set(B.map((b) => b.url))], H = new Map<string, string | null>();
  for (let i = 0; i < U.length; i += 12) await Promise.all(U.slice(i, i + 12).map(async (u) => { H.set(u, await sidik(u, p)); }));
  const waktu = new Date().toISOString(), S = [...new Map(B.map((b) => [b.id_sku, { platform: p, ...b, sidik: H.get(b.url) ?? null, waktu }])).values()];
  for (let i = 0; i < S.length; i += 500) { const { error } = await db.from("mp_foto_varian").upsert(S.slice(i, i + 500)); if (error) throw new Error("simpan: " + error.message); }
  if (S.length) await db.from("mp_foto_varian").delete().eq("platform", p).lt("waktu", new Date(Date.now() - 10 * 864e5).toISOString());
  const h = { berhasil: true, sku, berfoto: S.length, utama: S.filter((x) => x.utama).length, tanpa_sidik: S.filter((x) => !x.sidik).length };
  await catat(p, "baca_foto_varian", true, JSON.stringify(h)); return h;
}

Deno.serve(async (req: Request) => {
  if (req.method !== "GET") return json({ pesan: "Metode tidak didukung." }, 405);
  let p = "";
  try {
    const s = new URL(req.url).searchParams, k = await atur("shopee_mulai_kunci"); p = s.get("p") ?? "";
    if (!k || !samaAman(s.get("tarik") ?? "", k) || !NAMA[p]) return json({ pesan: "Tautan tidak berlaku." }, 403);
    return json(await tarik(p));
  } catch (e) { const m = e instanceof Error ? e.message : "tidak diketahui"; if (NAMA[p]) await catat(p, "baca_foto_varian", false, m); return json({ berhasil: false, pesan: m }); }
});
