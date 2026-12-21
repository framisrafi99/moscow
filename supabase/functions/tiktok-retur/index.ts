// tiktok-retur: BACA retur dan pembatalan TikTok Shop (Tokopedia), simpan ke mp_api_retur.
//   ?retur=<kunci>                                   -> yang dibuat 30 hari terakhir (dipakai jadwal)
//   ?retur=<kunci>&dari=YYYY-MM-DD&sampai=YYYY-MM-DD -> yang dibuat pada rentang itu (WITA)
// Hanya memanggil endpoint cari (returns/search, cancellations/search). Metodenya POST karena aturan TikTok,
// tetapi tidak menyetujui, menolak, atau mengubah apa pun. Data pembeli tidak disimpan.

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
const uang = (v: unknown) => { const o = (v ?? {}) as Record<string, unknown>; return angka(o.refund_total ?? o.refund_subtotal); };

type Hasil = { ok: true; data: Record<string, unknown> } | { ok: false; alasan: string };
async function cari(appKey: string, secret: string, tokenToko: string, path: string, param: Record<string, string>, badan: Record<string, unknown>): Promise<Hasil> {
  const p: Record<string, string> = { ...param, app_key: appKey, timestamp: String(Math.floor(Date.now() / 1000)) };
  const isi = JSON.stringify(badan);
  const sign = await hmacHex(secret, secret + path + Object.keys(p).sort().map((k) => k + p[k]).join("") + isi + secret);
  const u = new URL(HOST_API + path);
  for (const [k, v] of Object.entries(p)) u.searchParams.set(k, v);
  u.searchParams.set("sign", sign);
  // 22 Des 2026: API sibuk (36009002 = terlalu banyak permintaan) dicoba ulang 2x dengan jeda 3 & 6 detik, seperti tiktok-dana.
  for (let coba = 0; coba < 3; coba++) {
    let j: Record<string, unknown>;
    try { j = await (await fetch(u, { method: "POST", headers: { "x-tts-access-token": tokenToko, "content-type": "application/json" }, body: isi })).json(); }
    catch (_) { if (coba < 2) { await new Promise((r) => setTimeout(r, 3000 * (coba + 1))); continue; } return { ok: false, alasan: "tidak bisa menghubungi TikTok" }; }
    if (j?.code === 36009002 && coba < 2) { await new Promise((r) => setTimeout(r, 3000 * (coba + 1))); continue; }
    if (j?.code !== 0) return { ok: false, alasan: `kode=${j?.code} pesan=${j?.message} permintaan=${j?.request_id}` };
    return { ok: true, data: (j.data ?? {}) as Record<string, unknown> };
  }
  return { ok: false, alasan: "terlalu banyak permintaan" };
}

Deno.serve(async (req: Request) => {
  if (req.method !== "GET") return json({ pesan: "Metode tidak didukung." }, 405);
  const q = new URL(req.url).searchParams;
  try {
    if (!q.has("retur")) return json({ pesan: "Halaman ini dipakai sistem Moscow Supplies." });
    const kunci = await atur("tiktok_mulai_kunci");
    if (!kunci || !samaAman(q.get("retur") ?? "", kunci)) { await catat("baca_retur", false, "kunci tidak cocok"); return json({ pesan: "Tautan tidak berlaku." }, 403); }
    const appKey = await atur("tiktok_app_key");
    const secret = Deno.env.get("TIKTOK_APP_SECRET")?.trim();
    if (!appKey || !secret) return json({ pesan: "Aplikasi belum siap." }, 503);
    const { data: tk } = await db.from("mp_api_token").select("access_token, sandi_toko").eq("platform", PLATFORM).eq("aktif", true).limit(1).maybeSingle();
    if (!tk?.access_token || !tk.sandi_toko) return json({ pesan: "Belum ada toko yang terhubung." }, 409);

    let dari: number, sampai: number, ket: string;
    if (q.has("dari")) {
      const d = q.get("dari") ?? "", sp = q.get("sampai") ?? d;
      const a = Date.parse(d + "T00:00:00+08:00"), b = Date.parse(sp + "T00:00:00+08:00");
      if (!Number.isFinite(a) || !Number.isFinite(b) || b < a) return json({ pesan: "Tanggal tidak dikenali. Pakai YYYY-MM-DD." }, 400);
      dari = Math.floor(a / 1000); sampai = Math.min(Math.floor(b / 1000) + 86400, Math.floor(Date.now() / 1000));
      ket = `dibuat ${d} s.d. ${sp}`;
    } else { sampai = Math.floor(Date.now() / 1000); dari = sampai - 30 * 86400; ket = "dibuat 30 hari terakhir"; }

    const hasil: Record<string, unknown> = {};
    const sumber = [
      { nama: "retur", path: "/return_refund/202309/returns/search", daftar: "return_orders", id: "return_id", jenis: "return_type", status: "return_status", alasan: "return_reason_text", alasan2: "return_reason", butir: "return_line_items" },
      { nama: "pembatalan", path: "/return_refund/202309/cancellations/search", daftar: "cancellations", id: "cancel_id", jenis: "cancel_type", status: "cancel_status", alasan: "cancel_reason_text", alasan2: "cancel_reason", butir: "cancel_line_items" },
    ];
    for (const s of sumber) {
      let token = "", n = 0, halaman = 0, kolom: string[] = [], kolomButir: string[] = [];
      const perStatus: Record<string, number> = {};
      for (let i = 0; i < 80; i++) {
        const param: Record<string, string> = { shop_cipher: String(tk.sandi_toko), page_size: "50" };
        if (token) param.page_token = token;
        const h = await cari(appKey, secret, String(tk.access_token), s.path, param, { create_time_ge: dari, create_time_lt: sampai });
        if (!h.ok) { await catat("baca_retur", false, `${s.nama}; ${ket}; ${h.alasan}`); hasil[s.nama] = { berhasil: false, alasan: h.alasan, sudah_disimpan: n }; n = -1; break; }
        halaman++;
        const daftar = (Array.isArray(h.data[s.daftar]) ? h.data[s.daftar] : []) as Record<string, unknown>[];
        const baris = daftar.filter((x) => x[s.id]).map((x) => {
          const butir = (Array.isArray(x[s.butir]) ? x[s.butir] : []) as Record<string, unknown>[];
          if (!kolom.length) kolom = Object.keys(x).sort();
          if (!kolomButir.length && butir.length) kolomButir = Object.keys(butir[0]).sort();
          const g = new Map<string, Record<string, unknown>>();
          for (const b of butir) {
            const k = [b.product_name, b.sku_name, b.seller_sku].join("|");
            const a = g.get(k) ?? { nama: b.product_name ?? null, variasi: b.sku_name ?? null, sku_penjual: b.seller_sku ?? null, id_sku: b.sku_id ?? null, qty: 0, harga_refund: 0 };
            a.qty = Number(a.qty) + 1; a.harga_refund = Number(a.harga_refund) + (uang(b.refund_amount) ?? 0);
            g.set(k, a);
          }
          return {
            platform: PLATFORM, no_retur: String(x[s.id]), no_pesanan: x.order_id ? String(x.order_id) : null,
            jenis: s.nama === "pembatalan" ? "pembatalan" : String(x[s.jenis] ?? "retur"),
            status: x[s.status] ? String(x[s.status]) : null,
            alasan: [x[s.alasan], x[s.alasan2]].filter(Boolean).map(String).join(" | ").slice(0, 500) || null,
            nilai_refund: uang(x.refund_amount), waktu_dibuat: waktu(x.create_time), waktu_ubah: waktu(x.update_time),
            barang: [...g.values()], ditarik: new Date().toISOString(),
          };
        });
        if (baris.length) {
          const { error } = await db.from("mp_api_retur").upsert(baris, { onConflict: "platform,no_retur" });
          if (error) throw new Error("simpan: " + error.message);
          n += baris.length;
          for (const x of baris) perStatus[x.status ?? "-"] = (perStatus[x.status ?? "-"] ?? 0) + 1;
        }
        token = h.data.next_page_token ? String(h.data.next_page_token) : "";
        if (!token || !daftar.length) break;
      }
      if (n >= 0) { hasil[s.nama] = { berhasil: true, jumlah: n, halaman, per_status: perStatus, kolom, kolom_butir: kolomButir }; await catat("baca_retur", true, `${s.nama}; ${ket}; ${n} baris, ${halaman} halaman`); }
    }
    return json({ rentang: ket, ...hasil });
  } catch (e) {
    await catat("galat", false, e instanceof Error ? e.message : "tidak diketahui");
    return json({ pesan: "Terjadi gangguan. Coba lagi beberapa saat." }, 500);
  }
});
