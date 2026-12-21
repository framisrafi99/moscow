// shopee-produk: BACA daftar produk & stok per variasi Shopee -> mp_api_produk, lalu pasangkan ke kode barang.
//   ?produk=<kunci>   (dipakai jadwal harian)
// Hanya membaca (get_item_list, get_item_base_info, get_model_list). Tidak mengubah produk, harga, atau stok.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const PLATFORM = "shopee";

const json = (isi: unknown, status = 200) => new Response(JSON.stringify(isi), { status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });
async function atur(kunci: string): Promise<string | null> {
  const { data, error } = await db.from("mp_api_atur").select("nilai").eq("kunci", kunci).maybeSingle();
  if (error) throw new Error("baca setelan: " + error.message);
  return data?.nilai ?? null;
}
async function catat(kejadian: string, berhasil: boolean, rincian: string | null) {
  try { await db.from("mp_api_log").insert({ platform: PLATFORM, kejadian, berhasil, rincian: rincian ? rincian.slice(0, 500) : null }); } catch (_) { /* abaikan */ }
}
function samaAman(a: string, b: string): boolean {
  const x = new TextEncoder().encode(a), y = new TextEncoder().encode(b);
  if (x.length !== y.length) return false;
  let beda = 0;
  for (let i = 0; i < x.length; i++) beda |= x[i] ^ y[i];
  return beda === 0;
}
async function hmacHex(kunci: string, pesan: string): Promise<string> {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(kunci), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const t = await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(pesan));
  return [...new Uint8Array(t)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
const waktu = (d: unknown) => { const n = Number(d); return Number.isFinite(n) && n > 0 ? new Date(n * 1000).toISOString() : null; };
const angka = (v: unknown) => { const n = Number(v); return v === null || v === undefined || v === "" || !Number.isFinite(n) ? null : n; };

type Hasil = { ok: true; data: Record<string, unknown> } | { ok: false; alasan: string };
async function panggil(host: string, pid: string, pk: string, tk: { access_token: string; open_id: string }, jalur: string, param: Record<string, string>, badan?: unknown): Promise<Hasil> {
  for (let coba = 0; coba < 3; coba++) {
    const ts = String(Math.floor(Date.now() / 1000));
    const u = new URL(host + jalur);
    const p: Record<string, string> = { partner_id: pid, timestamp: ts, sign: await hmacHex(pk, pid + jalur + ts + tk.access_token + tk.open_id), access_token: tk.access_token, shop_id: tk.open_id, ...param };
    for (const k of Object.keys(p)) u.searchParams.set(k, p[k]);
    let j: Record<string, unknown>;
    try {
      const r = badan === undefined ? await fetch(u) : await fetch(u, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(badan) });
      j = await r.json();
    } catch (_) { return { ok: false, alasan: "tidak bisa menghubungi Shopee" }; }
    if (j?.error === "error_busi_rate_limit" || j?.error === "error_rate_limit" || String(j?.error ?? "").includes("limit")) { if (coba < 2) { await new Promise((r) => setTimeout(r, 3000 * (coba + 1))); continue; } }
    if (j?.error) return { ok: false, alasan: `galat=${j.error} pesan=${j.message} permintaan=${j.request_id}` };
    return { ok: true, data: (j.response ?? {}) as Record<string, unknown> };
  }
  return { ok: false, alasan: "terlalu banyak permintaan" };
}

Deno.serve(async (req: Request) => {
  if (req.method !== "GET") return json({ pesan: "Metode tidak didukung." }, 405);
  const q = new URL(req.url).searchParams;
  try {
    if (!q.has("produk")) return json({ pesan: "Halaman ini dipakai sistem Moscow Supplies." });
    const kunci = await atur("shopee_mulai_kunci");
    if (!kunci || !samaAman(q.get("produk") ?? "", kunci)) { await catat("baca_produk", false, "kunci tidak cocok"); return json({ pesan: "Tautan tidak berlaku." }, 403); }
    const pid = await atur("shopee_partner_id");
    const pk = Deno.env.get("SHOPEE_PARTNER_KEY")?.trim();
    const host = (await atur("shopee_host")) || "https://partner.shopeemobile.com";
    if (!pid || !pk) return json({ pesan: "Aplikasi Shopee belum siap." }, 503);
    const { data: t0 } = await db.from("mp_api_token").select("open_id, access_token").eq("platform", PLATFORM).eq("aktif", true).order("diperbarui", { ascending: false }).limit(1).maybeSingle();
    if (!t0?.access_token) return json({ pesan: "Belum ada toko Shopee yang terhubung." }, 409);
    const tk = { access_token: String(t0.access_token), open_id: String(t0.open_id) };
    const gagal = async (alasan: string) => { await catat("baca_produk", false, alasan); return json({ berhasil: false, alasan }); };
    const kini = new Date(Date.now() - 1000).toISOString(); // batas: SKU yang tidak tertarik ulang di putaran ini

    // 1) semua item aktif
    const ids: string[] = [];
    for (let off = 0, i = 0; i < 100; i++) {
      const h = await panggil(host, pid, pk, tk, "/api/v2/product/get_item_list", { offset: String(off), page_size: "100", item_status: "NORMAL" });
      if (!h.ok) return await gagal("daftar item; " + h.alasan);
      const l = (Array.isArray(h.data.item) ? h.data.item : []) as Record<string, unknown>[];
      ids.push(...l.map((x) => String(x.item_id)));
      if (!h.data.has_next_page || !l.length) break;
      off = Number(h.data.next_offset) || off + l.length;
    }
    // 2) info dasar per 50 item
    const info: Record<string, unknown>[] = [];
    for (let i = 0; i < ids.length; i += 50) {
      const h = await panggil(host, pid, pk, tk, "/api/v2/product/get_item_base_info", { item_id_list: ids.slice(i, i + 50).join(",") });
      if (!h.ok) return await gagal("info item; " + h.alasan);
      info.push(...((Array.isArray(h.data.item_list) ? h.data.item_list : []) as Record<string, unknown>[]));
    }
    const stokDari = (o: Record<string, unknown>) => {
      const s = (o.stock_info_v2 ?? {}) as Record<string, unknown>;
      const sm = (s.summary_info ?? {}) as Record<string, unknown>;
      return angka(sm.total_available_stock);
    };
    const hargaDari = (o: Record<string, unknown>) => { const p = Array.isArray(o.price_info) ? (o.price_info[0] as Record<string, unknown>) : null; return p ? angka(p.current_price) : null; };
    // 3) model (variasi) untuk item yang punya variasi
    const baris: Record<string, unknown>[] = [];
    for (const it of info) {
      const nama = String(it.item_name ?? "").slice(0, 250);
      if (!it.has_model) {
        baris.push({ platform: PLATFORM, id_sku: String(it.item_id), id_produk: String(it.item_id), nama, variasi: "", sku_penjual: it.item_sku ? String(it.item_sku) : null,
          harga: hargaDari(it), stok_platform: stokDari(it), status_produk: String(it.item_status ?? ""), ditarik: new Date().toISOString() });
        continue;
      }
      const h = await panggil(host, pid, pk, tk, "/api/v2/product/get_model_list", { item_id: String(it.item_id) });
      if (!h.ok) return await gagal(`variasi item ${it.item_id}; ` + h.alasan);
      const tier = (Array.isArray(h.data.tier_variation) ? h.data.tier_variation : []) as Record<string, unknown>[];
      for (const m of (Array.isArray(h.data.model) ? h.data.model : []) as Record<string, unknown>[]) {
        const idx = (Array.isArray(m.tier_index) ? m.tier_index : []) as number[];
        const nm = idx.map((v, k) => { const ol = ((tier[k] ?? {}).option_list ?? []) as Record<string, unknown>[]; return String((ol[v] ?? {}).option ?? ""); }).join(",");
        baris.push({ platform: PLATFORM, id_sku: String(m.model_id), id_produk: String(it.item_id), nama, variasi: String(m.model_name ?? nm).slice(0, 120) || nm,
          sku_penjual: m.model_sku ? String(m.model_sku) : null, harga: hargaDari(m), stok_platform: stokDari(m), status_produk: String(it.item_status ?? ""), ditarik: new Date().toISOString() });
      }
    }
    for (let i = 0; i < baris.length; i += 500) {
      const { error } = await db.from("mp_api_produk").upsert(baris.slice(i, i + 500), { onConflict: "platform,id_sku" });
      if (error) throw new Error("simpan produk: " + error.message);
    }
    // SKU yang tidak muncul lagi (produk dihapus/dinonaktifkan) ditandai, bukan dihapus.
    await db.from("mp_api_produk").update({ status_produk: "TIDAK_TAMPIL" }).eq("platform", PLATFORM).lt("ditarik", kini);
    const { data: pd, error: ep } = await db.rpc("mp_api_padankan", { p_platform: PLATFORM });
    if (ep) throw new Error("padankan: " + ep.message);
    await catat("baca_produk", true, `${ids.length} produk, ${baris.length} SKU; padanan ${JSON.stringify(pd)}`);
    return json({ berhasil: true, produk: ids.length, sku: baris.length, padanan: pd });
  } catch (e) {
    await catat("galat", false, e instanceof Error ? e.message : "tidak diketahui");
    return json({ pesan: "Terjadi gangguan. Coba lagi beberapa saat." }, 500);
  }
});
