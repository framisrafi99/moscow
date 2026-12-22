// tiktok-kirim: BACA keterangan kirim pesanan TikTok Shop (Tokopedia): COD atau bukan, cara bayar, provinsi, kota, ekspedisi, nomor resi.
//   ?kirim=<kunci>                                   -> pesanan yang berubah 72 jam terakhir (dipakai jadwal)
//   ?kirim=<kunci>&jam=3                             -> hanya yang berubah 3 jam terakhir (dipakai pencarian resi langsung dari Kantor Packing)
//   ?kirim=<kunci>&dari=YYYY-MM-DD&sampai=YYYY-MM-DD -> pesanan yang dibuat pada rentang itu (WITA)
// Hanya memanggil orders/search (POST karena aturan TikTok, tidak mengubah apa pun).
// Nama, telepon, dan alamat lengkap pembeli tidak disimpan; hanya provinsi dan kota.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const PLATFORM = "tiktok";
const HOST_API = "https://open-api.tiktokglobalshop.com";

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
async function cari(appKey: string, secret: string, tokenToko: string, path: string, param: Record<string, string>, badan: Record<string, unknown>): Promise<Hasil> {
  const p: Record<string, string> = { ...param, app_key: appKey, timestamp: String(Math.floor(Date.now() / 1000)) };
  const isi = JSON.stringify(badan);
  const sign = await hmacHex(secret, secret + path + Object.keys(p).sort().map((k) => k + p[k]).join("") + isi + secret);
  const u = new URL(HOST_API + path);
  for (const [k, v] of Object.entries(p)) u.searchParams.set(k, v);
  u.searchParams.set("sign", sign);
  let j: Record<string, unknown>;
  try { j = await (await fetch(u, { method: "POST", headers: { "x-tts-access-token": tokenToko, "content-type": "application/json" }, body: isi })).json(); }
  catch (_) { return { ok: false, alasan: "tidak bisa menghubungi TikTok" }; }
  if (j?.code !== 0) return { ok: false, alasan: `kode=${j?.code} pesan=${j?.message} permintaan=${j?.request_id}` };
  return { ok: true, data: (j.data ?? {}) as Record<string, unknown> };
}

Deno.serve(async (req: Request) => {
  if (req.method !== "GET") return json({ pesan: "Metode tidak didukung." }, 405);
  const q = new URL(req.url).searchParams;
  try {
    if (!q.has("kirim")) return json({ pesan: "Halaman ini dipakai sistem Moscow Supplies." });
    const kunci = await atur("tiktok_mulai_kunci");
    if (!kunci || !samaAman(q.get("kirim") ?? "", kunci)) { await catat("baca_kirim", false, "kunci tidak cocok"); return json({ pesan: "Tautan tidak berlaku." }, 403); }
    const appKey = await atur("tiktok_app_key");
    const secret = Deno.env.get("TIKTOK_APP_SECRET")?.trim();
    if (!appKey || !secret) return json({ pesan: "Aplikasi belum siap." }, 503);
    const { data: tk } = await db.from("mp_api_token").select("access_token, sandi_toko").eq("platform", PLATFORM).eq("aktif", true).limit(1).maybeSingle();
    if (!tk?.access_token || !tk.sandi_toko) return json({ pesan: "Belum ada toko yang terhubung." }, 409);

    const badan: Record<string, unknown> = {};
    let urut = "update_time", ket: string;
    if (q.has("dari")) {
      const d = q.get("dari") ?? "", sp = q.get("sampai") ?? d;
      const a = Date.parse(d + "T00:00:00+08:00"), b = Date.parse(sp + "T00:00:00+08:00");
      if (!Number.isFinite(a) || !Number.isFinite(b) || b < a) return json({ pesan: "Tanggal tidak dikenali. Pakai YYYY-MM-DD." }, 400);
      badan.create_time_ge = Math.floor(a / 1000); badan.create_time_lt = Math.floor(b / 1000) + 86400;
      urut = "create_time"; ket = `dibuat ${d} s.d. ${sp}`;
    } else {
      const jam = Math.max(1, Math.min(72, Math.floor(Number(q.get("jam"))) || 72));
      badan.update_time_ge = Math.floor(Date.now() / 1000) - jam * 3600; ket = `berubah ${jam} jam terakhir`;
    }

    let token = "", n = 0, halaman = 0, kolom: string[] = [], tingkat: string[] = [];
    const mulai = Date.now();
    for (let i = 0; i < 150; i++) {
      if (Date.now() - mulai > 120000) { await catat("baca_kirim", false, `${ket}; kehabisan waktu setelah ${n} pesanan`); return json({ rentang: ket, berhasil: false, alasan: "kehabisan waktu", sudah_disimpan: n }); }
      const param: Record<string, string> = { shop_cipher: String(tk.sandi_toko), page_size: "100", sort_field: urut, sort_order: "ASC" };
      if (token) param.page_token = token;
      const h = await cari(appKey, secret, String(tk.access_token), "/order/202309/orders/search", param, badan);
      if (!h.ok) { await catat("baca_kirim", false, `${ket}; ${h.alasan}`); return json({ rentang: ket, berhasil: false, alasan: h.alasan, sudah_disimpan: n }); }
      halaman++;
      const daftar = (Array.isArray(h.data.orders) ? h.data.orders : []) as Record<string, unknown>[];
      const baris = daftar.filter((o) => o.id).map((o) => {
        if (!kolom.length) kolom = Object.keys(o).sort();
        const al = (o.recipient_address ?? {}) as Record<string, unknown>;
        const di = (Array.isArray(al.district_info) ? al.district_info : []) as Record<string, unknown>[];
        if (!tingkat.length && di.length) tingkat = di.map((x) => `${x.address_level ?? ""}:${x.address_level_name ?? ""}`);
        const lv = (kode: string) => { const x = di.find((y) => String(y.address_level ?? "") === kode); return x?.address_name ? String(x.address_name).slice(0, 80) : null; };
        return {
          platform: PLATFORM, no_pesanan: String(o.id),
          cod: typeof o.is_cod === "boolean" ? o.is_cod : null,
          cara_bayar: o.payment_method_name ? String(o.payment_method_name).slice(0, 80) : null,
          provinsi: lv("L1"), kota: lv("L2"),
          ekspedisi: o.shipping_provider ? String(o.shipping_provider).slice(0, 80) : null,
          layanan: o.delivery_option_name ? String(o.delivery_option_name).slice(0, 80) : null,
          // 22 Des 2026: nomor resi, untuk scan cek kirim di Kantor Packing.
          resi: o.tracking_number ? String(o.tracking_number).slice(0, 60) : null,
          ditarik: new Date().toISOString(),
        };
      });
      if (baris.length) {
        const { error } = await db.from("mp_api_pesanan_kirim").upsert(baris, { onConflict: "platform,no_pesanan" });
        if (error) throw new Error("simpan: " + error.message);
        n += baris.length;
      }
      token = h.data.next_page_token ? String(h.data.next_page_token) : "";
      if (!token || !daftar.length) break;
    }
    await catat("baca_kirim", true, `${ket}; ${n} pesanan, ${halaman} halaman`);
    return json({ rentang: ket, berhasil: true, jumlah: n, halaman, kolom, tingkat_alamat: tingkat });
  } catch (e) {
    await catat("galat", false, e instanceof Error ? e.message : "tidak diketahui");
    return json({ pesan: "Terjadi gangguan. Coba lagi beberapa saat." }, 500);
  }
});
