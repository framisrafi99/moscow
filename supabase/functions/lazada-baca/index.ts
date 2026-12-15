// lazada-baca: panggilan BACA ke API Lazada memakai token toko yang sudah tersimpan.
//
// Jalur (GET):
//   ?pesanan=<kunci>                                    -> pesanan yang berubah dalam 48 jam terakhir (dipakai jadwal)
//   ?pesanan=<kunci>&dari=YYYY-MM-DD&sampai=YYYY-MM-DD  -> pesanan yang DIBUAT pada rentang itu (WITA, sampai = inklusif)
//
// Hanya memanggil endpoint baca: /orders/get dan /orders/items/get. Tidak ada yang mengubah produk, harga,
// stok, atau pesanan. Pesanan disimpan ke mp_api_pesanan (terpisah dari mp_pesanan), jadi stok dan accounting
// tidak berubah. Data pembeli (nama, alamat, telepon) tidak disimpan. App secret dan token tidak pernah dicatat.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });

const PLATFORM = "lazada";
const HOST = "https://api.lazada.co.id/rest";
const JAM_MUNDUR = 48;
const MAKS_HALAMAN = 60; // 60 x 100 = 6.000 pesanan per panggilan

function json(isi: unknown, status = 200): Response {
  return new Response(JSON.stringify(isi), { status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });
}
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
async function hmacHexBesar(kunci: string, pesan: string): Promise<string> {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(kunci), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const t = await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(pesan));
  return [...new Uint8Array(t)].map((b) => b.toString(16).padStart(2, "0")).join("").toUpperCase();
}

type Setelan = { appKey: string; rahasia: string; token: string };
type Hasil = { ok: true; data: Record<string, unknown> } | { ok: false; alasan: string };

async function panggil(s: Setelan, jalur: string, param: Record<string, string>): Promise<Hasil> {
  const p: Record<string, string> = { ...param, app_key: s.appKey, access_token: s.token, timestamp: String(Date.now()), sign_method: "sha256" };
  p.sign = await hmacHexBesar(s.rahasia, jalur + Object.keys(p).sort().map((k) => k + p[k]).join(""));
  const u = new URL(HOST + jalur);
  for (const k of Object.keys(p)) u.searchParams.set(k, p[k]);
  let j: Record<string, unknown>;
  try { j = await (await fetch(u, { method: "GET" })).json(); } catch (_) { return { ok: false, alasan: "tidak bisa menghubungi Lazada" }; }
  if (String(j?.code) !== "0") return { ok: false, alasan: `galat=${j?.code} pesan=${j?.message} permintaan=${j?.request_id}` };
  return { ok: true, data: j };
}

const angka = (v: unknown): number | null => { const n = Number(v); return v === null || v === undefined || v === "" || !Number.isFinite(n) ? null : n; };
// Lazada menulis waktu "2026-12-01 10:15:00 +0700".
function waktu(v: unknown): string | null {
  if (!v) return null;
  const m = String(v).trim().match(/^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})\s*([+-]\d{2}):?(\d{2})$/);
  const t = Date.parse(m ? `${m[1]}T${m[2]}${m[3]}:${m[4]}` : String(v));
  return Number.isFinite(t) ? new Date(t).toISOString() : null;
}
const isoWita = (ms: number) => new Date(ms + 8 * 3600_000).toISOString().slice(0, 19) + "+08:00";

function keBaris(o: Record<string, unknown>, butir: Record<string, unknown>[]) {
  // Satu butir Lazada = 1 pcs. Digabung per nama + variasi + SKU + status butir.
  const grup = new Map<string, Record<string, unknown>>();
  let subtotal = 0, vPenjual = 0, vPlatform = 0, ongkir = 0;
  for (const it of butir) {
    const st = String(it.status ?? "");
    const k = [it.name, it.variation, it.sku, st].join("|");
    let g = grup.get(k);
    if (!g) {
      g = { nama: String(it.name ?? ""), variasi: String(it.variation ?? ""), sku_penjual: it.sku ?? null, sku_toko: it.shop_sku ?? null,
        status: st, qty: 0, harga_awal: angka(it.item_price), harga_jual: angka(it.paid_price),
        bayar: 0, voucher_penjual: 0, voucher_platform: 0, ongkir: 0 };
      grup.set(k, g);
    }
    g.qty = Number(g.qty) + 1;
    g.bayar = Number(g.bayar) + (angka(it.paid_price) ?? 0);
    g.voucher_penjual = Number(g.voucher_penjual) + (angka(it.voucher_seller) ?? 0);
    g.voucher_platform = Number(g.voucher_platform) + (angka(it.voucher_platform) ?? 0);
    g.ongkir = Number(g.ongkir) + (angka(it.shipping_amount) ?? 0);
    subtotal += angka(it.paid_price) ?? 0; vPenjual += angka(it.voucher_seller) ?? 0; vPlatform += angka(it.voucher_platform) ?? 0;
    ongkir += angka(it.shipping_amount) ?? 0;
  }
  const st = Array.isArray(o.statuses) ? [...new Set((o.statuses as unknown[]).map(String))].sort().join(",") : null;
  return {
    platform: PLATFORM,
    no_pesanan: String(o.order_number ?? o.order_id),
    status: st,
    waktu_dibuat: waktu(o.created_at),
    waktu_ubah: waktu(o.updated_at),
    jumlah_barang: butir.length,
    subtotal,
    total: angka(o.price),
    diskon_penjual: vPenjual,
    diskon_platform: vPlatform,
    ongkir: angka(o.shipping_fee) ?? ongkir,
    mata_uang: "IDR",
    barang: [...grup.values()],
    ditarik: new Date().toISOString(),
  };
}

Deno.serve(async (req: Request) => {
  if (req.method !== "GET") return json({ pesan: "Metode tidak didukung." }, 405);
  const q = new URL(req.url).searchParams;
  try {
    if (!q.has("pesanan")) return json({ pesan: "Halaman ini dipakai sistem Moscow Supplies." });
    const kunci = await atur("lazada_mulai_kunci");
    if (!kunci || !samaAman(q.get("pesanan") ?? "", kunci)) {
      await catat("baca_pesanan", false, "kunci tidak cocok");
      return json({ pesan: "Tautan tidak berlaku." }, 403);
    }
    const appKey = await atur("lazada_app_key");
    const rahasia = Deno.env.get("LAZADA_APP_SECRET")?.trim();
    if (!appKey || !rahasia) return json({ pesan: "Aplikasi Lazada belum siap." }, 503);
    const { data: tk, error: galatTk } = await db.from("mp_api_token").select("access_token, access_habis")
      .eq("platform", PLATFORM).eq("aktif", true).order("diperbarui", { ascending: false }).limit(1).maybeSingle();
    if (galatTk) throw new Error("baca token: " + galatTk.message);
    if (!tk?.access_token) return json({ pesan: "Belum ada toko Lazada yang terhubung." }, 409);
    if (tk.access_habis && Date.parse(tk.access_habis) < Date.now() + 60_000) {
      await catat("baca_pesanan", false, "izin baca sudah habis, menunggu perpanjangan");
      return json({ pesan: "Izin baca sudah habis. Menunggu perpanjangan otomatis." }, 409);
    }
    const s: Setelan = { appKey, rahasia, token: String(tk.access_token) };

    const dasar: Record<string, string> = {};
    let keterangan: string;
    if (q.has("dari") || q.has("sampai")) {
      const d = q.get("dari") ?? "", sp = q.get("sampai") ?? d;
      const a = Date.parse(d + "T00:00:00+08:00"), b = Date.parse(sp + "T00:00:00+08:00");
      if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || !/^\d{4}-\d{2}-\d{2}$/.test(sp) || !Number.isFinite(a) || !Number.isFinite(b) || b < a) return json({ pesan: "Tanggal tidak dikenali. Pakai YYYY-MM-DD." }, 400);
      dasar.created_after = isoWita(a); dasar.created_before = isoWita(b + 86400_000 - 1000);
      dasar.sort_by = "created_at";
      keterangan = `dibuat ${d} s.d. ${sp}`;
    } else {
      dasar.update_after = isoWita(Date.now() - JAM_MUNDUR * 3600_000);
      dasar.sort_by = "updated_at";
      keterangan = `berubah ${JAM_MUNDUR} jam terakhir`;
    }

    const pesanan = new Map<string, Record<string, unknown>>();
    let halaman = 0, terpotong = false;
    for (let offset = 0; ; offset += 100) {
      const h = await panggil(s, "/orders/get", { ...dasar, sort_direction: "ASC", limit: "100", offset: String(offset) });
      if (!h.ok) { await catat("baca_pesanan", false, `${keterangan}; daftar halaman ${halaman + 1}: ${h.alasan}`); return json({ berhasil: false, alasan: h.alasan }, 502); }
      halaman++;
      const d = (h.data.data ?? {}) as Record<string, unknown>;
      const daftar = (Array.isArray(d.orders) ? d.orders : []) as Record<string, unknown>[];
      for (const o of daftar) if (o.order_id) pesanan.set(String(o.order_id), o);
      if (daftar.length < 100) break;
      if (halaman >= MAKS_HALAMAN) { terpotong = true; break; }
    }

    const id = [...pesanan.keys()];
    const perStatus: Record<string, number> = {};
    let diterima = 0;
    let kunciButir: string[] = [];
    for (let i = 0; i < id.length; i += 50) {
      const p = id.slice(i, i + 50);
      const h = await panggil(s, "/orders/items/get", { order_ids: "[" + p.join(",") + "]" });
      if (!h.ok) { await catat("baca_pesanan", false, `${keterangan}; rincian: ${h.alasan}; tersimpan ${diterima} dari ${id.length}`); return json({ berhasil: false, alasan: h.alasan, sudah_disimpan: diterima }, 502); }
      const baris = [];
      for (const r of (Array.isArray(h.data.data) ? h.data.data : []) as Record<string, unknown>[]) {
        const o = pesanan.get(String(r.order_id));
        const butir = (Array.isArray(r.order_items) ? r.order_items : []) as Record<string, unknown>[];
        if (!o || !butir.length) continue;
        if (!kunciButir.length) kunciButir = Object.keys(butir[0]).sort();
        baris.push(keBaris(o, butir));
      }
      if (!baris.length) continue;
      const { error } = await db.from("mp_api_pesanan").upsert(baris, { onConflict: "platform,no_pesanan" });
      if (error) throw new Error("simpan pesanan: " + error.message);
      diterima += baris.length;
      for (const b of baris) perStatus[b.status ?? "-"] = (perStatus[b.status ?? "-"] ?? 0) + 1;
    }

    const lengkap = !terpotong && diterima === id.length;
    await catat("baca_pesanan", lengkap, `${keterangan}; ${diterima} pesanan, ${halaman} halaman${terpotong ? "; TERPOTONG di batas halaman" : ""}${diterima !== id.length ? `; rincian kurang ${id.length - diterima}` : ""}`);
    return json({ berhasil: true, rentang: keterangan, pesanan: diterima, nomor: id.length, halaman, terpotong, per_status: perStatus, kolom_butir: kunciButir });
  } catch (e) {
    await catat("galat", false, e instanceof Error ? e.message : "tidak diketahui");
    return json({ pesan: "Terjadi gangguan. Coba lagi beberapa saat." }, 500);
  }
});
