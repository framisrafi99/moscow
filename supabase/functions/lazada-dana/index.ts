// lazada-dana: BACA transaksi keuangan Lazada (potongan & dana per pesanan) -> mp_api_lazada_transaksi, dan payout -> mp_api_penarikan.
//   ?dana=<kunci>                                   -> transaksi 10 hari terakhir (dipakai jadwal)
//   ?dana=<kunci>&dari=YYYY-MM-DD&sampai=YYYY-MM-DD -> rentang itu (tanggal transaksi Lazada)
// Transaksi pada rentang yang dibaca diganti seluruhnya (hanya bila semua halaman berhasil dibaca).
// Hanya memanggil endpoint baca keuangan. App secret dan token tidak pernah dicatat.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });

const PLATFORM = "lazada";
const HOST = "https://api.lazada.co.id/rest";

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

const BULAN: Record<string, string> = { Jan: "01", Feb: "02", Mar: "03", Apr: "04", May: "05", Jun: "06", Jul: "07", Aug: "08", Sep: "09", Oct: "10", Nov: "11", Dec: "12" };
function tglLazada(v: unknown): string | null {
  const m = String(v ?? "").trim().match(/^(\d{1,2}) ([A-Za-z]{3}) (\d{4})$/);
  if (m && BULAN[m[2]]) return `${m[3]}-${BULAN[m[2]]}-${m[1].padStart(2, "0")}`;
  const t = waktu(v); return t ? new Date(Date.parse(t) + 7 * 3600_000).toISOString().slice(0, 10) : null;
}
const nominal = (v: unknown) => { const n = Number(String(v ?? "").replace(/,/g, "").replace(/[^\d.-]/g, "")); return Number.isFinite(n) ? n : 0; };
const tglJakarta = (ms: number) => new Date(ms + 7 * 3600_000).toISOString().slice(0, 10);

Deno.serve(async (req: Request) => {
  if (req.method !== "GET") return json({ pesan: "Metode tidak didukung." }, 405);
  const q = new URL(req.url).searchParams;
  try {
    if (!q.has("dana")) return json({ pesan: "Halaman ini dipakai sistem Moscow Supplies." });
    const kunci = await atur("lazada_mulai_kunci");
    if (!kunci || !samaAman(q.get("dana") ?? "", kunci)) { await catat("baca_dana", false, "kunci tidak cocok"); return json({ pesan: "Tautan tidak berlaku." }, 403); }
    const appKey = await atur("lazada_app_key");
    const rahasia = Deno.env.get("LAZADA_APP_SECRET")?.trim();
    if (!appKey || !rahasia) return json({ pesan: "Aplikasi Lazada belum siap." }, 503);
    const { data: tk } = await db.from("mp_api_token").select("access_token").eq("platform", PLATFORM).eq("aktif", true).limit(1).maybeSingle();
    if (!tk?.access_token) return json({ pesan: "Belum ada toko Lazada yang terhubung." }, 409);
    const s: Setelan = { appKey, rahasia, token: String(tk.access_token) };
    let dari = q.get("dari") ?? "", sampai = q.get("sampai") ?? dari;
    if (!q.has("dari")) { sampai = tglJakarta(Date.now()); dari = tglJakarta(Date.now() - 10 * 86400_000); }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dari) || !/^\d{4}-\d{2}-\d{2}$/.test(sampai) || sampai < dari) return json({ pesan: "Tanggal tidak dikenali. Pakai YYYY-MM-DD." }, 400);
    const ket = `${dari} s.d. ${sampai}`;

    // 1) transaksi keuangan (semua halaman dulu; baru diganti bila lengkap)
    const baris: Record<string, unknown>[] = [];
    for (let off = 0; ; off += 500) {
      if (off >= 50000) { await catat("baca_dana", false, `${ket}; transaksi terlalu banyak`); return json({ berhasil: false, alasan: "transaksi terlalu banyak" }); }
      const h = await panggil(s, "/finance/transaction/details/get", { start_time: dari, end_time: sampai, limit: "500", offset: String(off) });
      if (!h.ok) { await catat("baca_dana", false, `${ket}; transaksi; ${h.alasan}`); return json({ rentang: ket, berhasil: false, alasan: h.alasan }); }
      const l = (Array.isArray(h.data.data) ? h.data.data : []) as Record<string, unknown>[];
      for (const t of l) {
        const tg = tglLazada(t.transaction_date); if (!tg) continue;
        baris.push({ tanggal: tg, no_pesanan: String(t.order_no ?? ""), no_item: String(t.orderItem_no ?? ""), jenis: String(t.transaction_type ?? ""),
          nama_biaya: String(t.fee_name ?? ""), jumlah: nominal(t.amount), status_bayar: String(t.paid_status ?? ""), status_item: String(t.orderItem_status ?? ""),
          pernyataan: String(t.statement ?? ""), keterangan: String(t.comment || t.details || "").slice(0, 200) });
      }
      if (l.length < 500) break;
    }
    const { data: n, error } = await db.rpc("_mp_lazada_transaksi_ganti", { p_dari: dari, p_sampai: sampai, p_baris: baris });
    if (error) throw new Error("simpan transaksi: " + error.message);

    // 2) payout ke rekening (pernyataan harian)
    let nPay = 0;
    const h2 = await panggil(s, "/finance/payout/status/get", { created_after: dari });
    if (h2.ok) {
      const l = (Array.isArray(h2.data.data) ? h2.data.data : []) as Record<string, unknown>[];
      const py = l.filter((x) => x.statement_number).map((x) => ({
        platform: PLATFORM, id: String(x.statement_number), waktu: waktu(String(x.created_at ?? "") + " +0700") ?? waktu(x.created_at), jenis: "PAYOUT",
        status: String(x.paid) === "1" ? "PAID" : "BELUM", jumlah: nominal(x.payout), rek4: null, ditarik: new Date().toISOString(),
      }));
      if (py.length) {
        const { error: e2 } = await db.from("mp_api_penarikan").upsert(py, { onConflict: "platform,id" });
        if (e2) throw new Error("simpan payout: " + e2.message);
        nPay = py.length;
      }
    }
    await catat("baca_dana", true, `${ket}; ${n} transaksi, ${nPay} payout${h2.ok ? "" : " (payout gagal dibaca)"}`);
    return json({ rentang: ket, berhasil: true, transaksi: n, payout: nPay, payout_galat: h2.ok ? null : h2.alasan });
  } catch (e) {
    await catat("galat", false, e instanceof Error ? e.message : "tidak diketahui");
    return json({ pesan: "Terjadi gangguan. Coba lagi beberapa saat." }, 500);
  }
});
