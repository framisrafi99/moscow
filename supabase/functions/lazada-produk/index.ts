// lazada-produk: BACA daftar produk, harga & stok per SKU Lazada -> mp_api_produk, lalu pasangkan ke kode barang.
//   ?produk=<kunci>   (dipakai jadwal harian)
// Hanya memanggil /products/get. Tidak mengubah produk, harga, atau stok.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const PLATFORM = "lazada", HOST = "https://api.lazada.co.id/rest";
type Obj = Record<string, unknown>;
const json = (isi: unknown, status = 200) => new Response(JSON.stringify(isi), { status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });
const larik = (v: unknown) => (Array.isArray(v) ? v : []) as Obj[];
const angka = (v: unknown) => { const n = Number(v); return v === null || v === undefined || v === "" || !Number.isFinite(n) ? null : n; };

async function atur(kunci: string): Promise<string | null> {
  const { data, error } = await db.from("mp_api_atur").select("nilai").eq("kunci", kunci).maybeSingle();
  if (error) throw new Error("baca setelan: " + error.message);
  return data?.nilai ?? null;
}
async function catat(berhasil: boolean, rincian: string) {
  try { await db.from("mp_api_log").insert({ platform: PLATFORM, kejadian: "baca_produk", berhasil, rincian: rincian.slice(0, 500) }); } catch (_) { /* abaikan */ }
}
function samaAman(a: string, b: string): boolean {
  const x = new TextEncoder().encode(a), y = new TextEncoder().encode(b);
  if (x.length !== y.length) return false;
  let beda = 0; for (let i = 0; i < x.length; i++) beda |= x[i] ^ y[i];
  return beda === 0;
}
async function hmac(kunci: string, pesan: string): Promise<string> {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(kunci), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return [...new Uint8Array(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(pesan)))].map((b) => b.toString(16).padStart(2, "0")).join("").toUpperCase();
}

Deno.serve(async (req: Request) => {
  if (req.method !== "GET") return json({ pesan: "Metode tidak didukung." }, 405);
  try {
    const k = await atur("lazada_mulai_kunci"), q = new URL(req.url).searchParams.get("produk");
    if (!k || !q || !samaAman(q, k)) return json({ pesan: "Tautan tidak berlaku." }, 403);
    const ak = await atur("lazada_app_key"), rahasia = Deno.env.get("LAZADA_APP_SECRET")?.trim();
    const { data: tk } = await db.from("mp_api_token").select("access_token").eq("platform", PLATFORM).eq("aktif", true).order("diperbarui", { ascending: false }).limit(1).maybeSingle();
    if (!ak || !rahasia || !tk?.access_token) return json({ pesan: "Toko Lazada belum terhubung." }, 409);
    const jalur = "/products/get", kini = new Date(Date.now() - 1000).toISOString(), produk: Obj[] = [];
    let total = 0;
    for (let off = 0; off < 5000; off += 50) {
      const p: Record<string, string> = { filter: "all", limit: "50", offset: String(off), options: "1", app_key: ak, access_token: String(tk.access_token), timestamp: String(Date.now()), sign_method: "sha256" };
      p.sign = await hmac(rahasia, jalur + Object.keys(p).sort().map((x) => x + p[x]).join(""));
      const j = await (await fetch(HOST + jalur + "?" + new URLSearchParams(p))).json() as Obj;
      if (String(j?.code) !== "0") { const a = `${j?.code}: ${j?.message}`; await catat(false, a); return json({ berhasil: false, alasan: a }); }
      const d = (j.data ?? {}) as Obj, L = larik(d.products);
      total = Number(d.total_products) || total; produk.push(...L);
      if (L.length < 50 || (total && produk.length >= total)) break;
    }
    let kolom: string[] = [];
    const baris = produk.flatMap((p) => larik(p.skus).map((s) => {
      if (!kolom.length) kolom = Object.keys(s).sort();
      const sp = (s.saleProp ?? {}) as Obj, promo = angka(s.special_price);
      return {
        platform: PLATFORM, id_sku: String(s.SkuId), id_produk: String(p.item_id), nama: String(((p.attributes ?? {}) as Obj).name ?? "").slice(0, 250),
        variasi: Object.keys(sp).map((x) => String(sp[x] ?? "")).filter(Boolean).join(", ").slice(0, 120), sku_penjual: s.SellerSku ? String(s.SellerSku) : null,
        harga: promo && promo > 0 ? promo : angka(s.price), stok_platform: angka(s.Available ?? s.quantity), status_produk: String(p.status ?? s.Status ?? "").toUpperCase(),
        ditarik: new Date().toISOString(),
      };
    })).filter((x) => x.id_sku && x.id_sku !== "undefined");
    for (let i = 0; i < baris.length; i += 500) {
      const { error } = await db.from("mp_api_produk").upsert(baris.slice(i, i + 500), { onConflict: "platform,id_sku" });
      if (error) throw new Error("simpan produk: " + error.message);
    }
    // SKU yang tidak muncul lagi ditandai, bukan dihapus.
    if (baris.length) await db.from("mp_api_produk").update({ status_produk: "TIDAK_TAMPIL" }).eq("platform", PLATFORM).lt("ditarik", kini);
    const { data: pd, error: ep } = await db.rpc("mp_api_padankan", { p_platform: PLATFORM });
    if (ep) throw new Error("padankan: " + ep.message);
    await catat(true, `${produk.length} produk, ${baris.length} SKU; padanan ${JSON.stringify(pd)}`);
    return json({ berhasil: true, produk: produk.length, total, sku: baris.length, padanan: pd, kolom });
  } catch (e) {
    const p = e instanceof Error ? e.message : "tidak diketahui"; await catat(false, p);
    return json({ berhasil: false, alasan: p }, 500);
  }
});
