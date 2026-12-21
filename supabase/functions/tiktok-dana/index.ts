// tiktok-dana: BACA dana cair TikTok Shop (Tokopedia) dan simpan ke mp_api_dana, mp_api_dana_pesanan, mp_api_penarikan.
//   ?dana=<kunci>                                   -> statement 10 hari terakhir + transaksi statement yang belum lengkap (dipakai jadwal)
//   ?dana=<kunci>&dari=YYYY-MM-DD&sampai=YYYY-MM-DD -> statement pada rentang itu (WITA)
// Hanya memanggil endpoint GET finance (tidak mengubah apa pun). Nomor rekening hanya disimpan 4 digit akhir.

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
async function panggil(appKey: string, secret: string, tokenToko: string, path: string, param: Record<string, string>): Promise<Hasil> {
  const p: Record<string, string> = { ...param, app_key: appKey, timestamp: String(Math.floor(Date.now() / 1000)) };
  const sign = await hmacHex(secret, secret + path + Object.keys(p).sort().map((k) => k + p[k]).join("") + secret);
  const u = new URL(HOST_API + path);
  for (const [k, v] of Object.entries(p)) u.searchParams.set(k, v);
  u.searchParams.set("sign", sign);
  for (let coba = 0; coba < 3; coba++) {
    let j: Record<string, unknown>;
    try { j = await (await fetch(u, { method: "GET", headers: { "x-tts-access-token": tokenToko, "content-type": "application/json" } })).json(); }
    catch (_) { return { ok: false, alasan: "tidak bisa menghubungi TikTok" }; }
    if (j?.code === 36009002 && coba < 2) { await new Promise((r) => setTimeout(r, 3000 * (coba + 1))); continue; }
    if (j?.code !== 0) return { ok: false, alasan: `kode=${j?.code} pesan=${j?.message} permintaan=${j?.request_id}` };
    return { ok: true, data: (j.data ?? {}) as Record<string, unknown> };
  }
  return { ok: false, alasan: "terlalu banyak permintaan" };
}
const BATAS_MS = 110000;
const nol = (v: unknown) => v === null || v === undefined || v === "" || Number(v) === 0;
function bukanNol(o: unknown): Record<string, number> | null {
  if (!o || typeof o !== "object") return null;
  const r: Record<string, number> = {};
  for (const [k, v] of Object.entries(o as Record<string, unknown>)) {
    if (v !== null && typeof v === "object") continue;
    if (!nol(v) && Number.isFinite(Number(v))) r[k] = Number(v);
  }
  return Object.keys(r).length ? r : null;
}
function rincian(t: Record<string, unknown>): Record<string, unknown> | null {
  const ft = (t.fee_tax_breakdown ?? {}) as Record<string, unknown>;
  const sc = (t.shipping_cost_breakdown ?? {}) as Record<string, unknown>;
  const r: Record<string, unknown> = {};
  const isi: [string, unknown][] = [["pendapatan", t.revenue_breakdown], ["biaya", ft.fee], ["pajak", ft.tax], ["ongkir", sc], ["ongkir_lain", sc.supplementary_component], ["pembeli", t.supplementary_component]];
  for (const [k, v] of isi) { const b = bukanNol(v); if (b) r[k] = b; }
  const dikenal = new Set(["id", "type", "order_id", "order_create_time", "settlement_amount", "revenue_amount", "fee_tax_amount", "shipping_cost_amount", "adjustment_amount", "revenue_breakdown", "fee_tax_breakdown", "shipping_cost_breakdown", "supplementary_component"]);
  const lain: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(t)) if (!dikenal.has(k) && !nol(v)) lain[k] = typeof v === "object" ? v : String(v).slice(0, 120);
  if (Object.keys(lain).length) r.lain = lain;
  return Object.keys(r).length ? r : null;
}

Deno.serve(async (req: Request) => {
  if (req.method !== "GET") return json({ pesan: "Metode tidak didukung." }, 405);
  const q = new URL(req.url).searchParams;
  const mulai = Date.now();
  try {
    if (!q.has("dana")) return json({ pesan: "Halaman ini dipakai sistem Moscow Supplies." });
    const kunci = await atur("tiktok_mulai_kunci");
    if (!kunci || !samaAman(q.get("dana") ?? "", kunci)) { await catat("baca_dana", false, "kunci tidak cocok"); return json({ pesan: "Tautan tidak berlaku." }, 403); }
    const appKey = await atur("tiktok_app_key");
    const secret = Deno.env.get("TIKTOK_APP_SECRET")?.trim();
    if (!appKey || !secret) return json({ pesan: "Aplikasi belum siap." }, 503);
    const { data: tk } = await db.from("mp_api_token").select("access_token, sandi_toko").eq("platform", PLATFORM).eq("aktif", true).limit(1).maybeSingle();
    if (!tk?.access_token || !tk.sandi_toko) return json({ pesan: "Belum ada toko yang terhubung." }, 409);
    const sandi = String(tk.sandi_toko), tok = String(tk.access_token);

    let ge: number, lt: number, ket: string;
    if (q.has("dari")) {
      const d = q.get("dari") ?? "", sp = q.get("sampai") ?? d;
      const a = Date.parse(d + "T00:00:00+08:00"), b = Date.parse(sp + "T00:00:00+08:00");
      if (!Number.isFinite(a) || !Number.isFinite(b) || b < a) return json({ pesan: "Tanggal tidak dikenali. Pakai YYYY-MM-DD." }, 400);
      ge = Math.floor(a / 1000); lt = Math.floor(b / 1000) + 86400; ket = `statement ${d} s.d. ${sp}`;
    } else { lt = Math.floor(Date.now() / 1000); ge = lt - 10 * 86400; ket = "statement 10 hari terakhir"; }

    // 1) statement
    let nSt = 0, token = "";
    for (let i = 0; i < 30; i++) {
      const param: Record<string, string> = { shop_cipher: sandi, page_size: "100", sort_field: "statement_time", sort_order: "ASC", statement_time_ge: String(ge), statement_time_lt: String(lt) };
      if (token) param.page_token = token;
      const h = await panggil(appKey, secret, tok, "/finance/202309/statements", param);
      if (!h.ok) { await catat("baca_dana", false, `${ket}; statement; ${h.alasan}`); return json({ rentang: ket, berhasil: false, alasan: h.alasan }); }
      const daftar = (Array.isArray(h.data.statements) ? h.data.statements : []) as Record<string, unknown>[];
      const baris = daftar.filter((s) => s.id).map((s) => ({
        platform: PLATFORM, id: String(s.id), waktu: waktu(s.statement_time), status: s.payment_status ? String(s.payment_status) : null,
        cair: angka(s.settlement_amount), pendapatan: angka(s.revenue_amount), biaya: angka(s.fee_amount), ongkir: angka(s.shipping_cost_amount),
        penyesuaian: angka(s.adjustment_amount), penjualan_bersih: angka(s.net_sales_amount),
        bayar_id: s.payment_id ? String(s.payment_id) : null, waktu_bayar: waktu(s.payment_time), ditarik: new Date().toISOString(),
      }));
      if (baris.length) {
        const { error } = await db.from("mp_api_dana").upsert(baris, { onConflict: "platform,id" });
        if (error) throw new Error("simpan statement: " + error.message);
        nSt += baris.length;
      }
      token = h.data.next_page_token ? String(h.data.next_page_token) : "";
      if (!token || !daftar.length) break;
    }

    // 2) penarikan ke rekening
    const tarik: Record<string, unknown> = {};
    {
      let n = 0; token = "";
      for (let i = 0; i < 10; i++) {
        const param: Record<string, string> = { shop_cipher: sandi, page_size: "100", create_time_ge: String(ge - 5 * 86400), create_time_lt: String(lt), types: "WITHDRAW,SETTLE,TRANSFER,REVERSE" };
        if (token) param.page_token = token;
        const h = await panggil(appKey, secret, tok, "/finance/202309/withdrawals", param);
        if (!h.ok) { tarik.galat = h.alasan; break; }
        const daftar = (Array.isArray(h.data.withdrawals) ? h.data.withdrawals : []) as Record<string, unknown>[];
        if (!tarik.kolom && daftar.length) tarik.kolom = Object.keys(daftar[0]).sort();
        const baris = daftar.filter((w) => w.id).map((w) => ({
          platform: PLATFORM, id: String(w.id), waktu: waktu(w.create_time), jenis: w.type ? String(w.type) : null, status: w.status ? String(w.status) : null,
          jumlah: angka(w.amount), rek4: w.bank_account ? String(w.bank_account).replace(/\D/g, "").slice(-4) || null : null, ditarik: new Date().toISOString(),
        }));
        if (baris.length) {
          const { error } = await db.from("mp_api_penarikan").upsert(baris, { onConflict: "platform,id" });
          if (error) throw new Error("simpan penarikan: " + error.message);
          n += baris.length;
        }
        token = h.data.next_page_token ? String(h.data.next_page_token) : "";
        if (!token || !daftar.length) break;
      }
      tarik.jumlah = n;
    }

    // 3) transaksi per statement yang belum lengkap (paling lama dulu), dalam batas waktu
    const { data: belum, error: eb } = await db.from("mp_api_dana").select("id").eq("platform", PLATFORM).eq("transaksi_lengkap", false).order("waktu", { ascending: true }).limit(400);
    if (eb) throw new Error("baca statement: " + eb.message);
    let nTx = 0, selesai = 0, habisWaktu = false;
    const jenis: Record<string, number> = {};
    for (const s of belum ?? []) {
      if (Date.now() - mulai > BATAS_MS) { habisWaktu = true; break; }
      let tkn = "", total = 0, n = 0, gagal = "";
      for (let i = 0; i < 60; i++) {
        if (Date.now() - mulai > BATAS_MS) { habisWaktu = true; break; }
        const param: Record<string, string> = { shop_cipher: sandi, page_size: "100", sort_field: "order_create_time", sort_order: "ASC" };
        if (tkn) param.page_token = tkn;
        const h = await panggil(appKey, secret, tok, `/finance/202501/statements/${s.id}/statement_transactions`, param);
        if (!h.ok) { gagal = h.alasan; break; }
        total = Number(h.data.total_count ?? 0);
        const tx = (Array.isArray(h.data.transactions) ? h.data.transactions : []) as Record<string, unknown>[];
        const baris = tx.filter((t) => t.id).map((t) => {
          const rv = (t.revenue_breakdown ?? {}) as Record<string, unknown>;
          jenis[String(t.type ?? "-")] = (jenis[String(t.type ?? "-")] ?? 0) + 1;
          return {
            platform: PLATFORM, id: String(t.id), statement_id: String(s.id), no_pesanan: t.order_id ? String(t.order_id) : null,
            jenis: t.type ? String(t.type) : null, waktu_pesanan: waktu(t.order_create_time),
            cair: angka(t.settlement_amount), pendapatan: angka(t.revenue_amount), biaya: angka(t.fee_tax_amount),
            ongkir: angka(t.shipping_cost_amount), penyesuaian: angka(t.adjustment_amount),
            harga_produk: angka(rv.subtotal_before_discount_amount), pengembalian: angka(rv.refund_subtotal_before_discount_amount),
            diskon_penjual: angka(rv.seller_discount_amount), rincian: rincian(t), ditarik: new Date().toISOString(),
          };
        });
        if (baris.length) {
          const { error } = await db.from("mp_api_dana_pesanan").upsert(baris, { onConflict: "platform,id" });
          if (error) throw new Error("simpan transaksi: " + error.message);
          n += baris.length;
        }
        tkn = h.data.next_page_token ? String(h.data.next_page_token) : "";
        if (!tkn || !tx.length) break;
      }
      nTx += n;
      if (gagal) { await catat("baca_dana", false, `${ket}; transaksi statement ${s.id}; ${gagal}`); return json({ rentang: ket, berhasil: false, alasan: gagal, statement: nSt, transaksi: nTx }); }
      if (habisWaktu) break;
      const { count } = await db.from("mp_api_dana_pesanan").select("id", { count: "exact", head: true }).eq("platform", PLATFORM).eq("statement_id", String(s.id));
      await db.from("mp_api_dana").update({ jumlah_transaksi: total, transaksi_lengkap: (count ?? 0) >= total }).eq("platform", PLATFORM).eq("id", String(s.id));
      selesai++;
    }
    const sisa = (belum?.length ?? 0) - selesai;
    await catat("baca_dana", true, `${ket}; ${nSt} statement, ${nTx} transaksi, ${selesai} statement selesai, sisa ${sisa}; penarikan ${tarik.galat ? "gagal" : tarik.jumlah}`);
    return json({ rentang: ket, berhasil: true, statement: nSt, transaksi: nTx, statement_selesai: selesai, sisa, habis_waktu: habisWaktu, jenis, penarikan: tarik });
  } catch (e) {
    await catat("galat", false, e instanceof Error ? e.message : "tidak diketahui");
    return json({ pesan: "Terjadi gangguan. Coba lagi beberapa saat." }, 500);
  }
});
