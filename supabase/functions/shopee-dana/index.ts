// shopee-dana: BACA dana cair Shopee dan simpan ke mp_api_dana_pesanan (per pesanan), mp_api_dompet, mp_api_penarikan.
//   ?dana=<kunci>                                   -> dana dilepas & transaksi dompet 10 hari terakhir + rincian yang belum ada (dipakai jadwal)
//   ?dana=<kunci>&dari=YYYY-MM-DD&sampai=YYYY-MM-DD -> rentang itu (WITA)
//   ?dana=<kunci>&rinci=saja                        -> hanya melengkapi rincian potongan yang belum ada
// Hanya membaca (get_escrow_list, get_escrow_detail_batch, get_wallet_transaction_list). Nama/alamat pembeli tidak disimpan.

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
const BATAS_MS = 110000;
const JENDELA = 7 * 86400;
function skalarBukanNol(o: unknown): Record<string, unknown> {
  const r: Record<string, unknown> = {};
  if (!o || typeof o !== "object") return r;
  for (const [k, v] of Object.entries(o as Record<string, unknown>)) {
    if (v === null || typeof v === "object" || /buyer_(user_)?name|address|phone/i.test(k)) continue;
    if (typeof v === "number") { if (v !== 0) r[k] = v; }
    else if (typeof v === "string" && v !== "" && v !== "N/A") r[k] = v.slice(0, 80);
    else if (typeof v === "boolean" && v) r[k] = v;
  }
  return r;
}

Deno.serve(async (req: Request) => {
  if (req.method !== "GET") return json({ pesan: "Metode tidak didukung." }, 405);
  const q = new URL(req.url).searchParams;
  const mulai = Date.now();
  try {
    if (!q.has("dana")) return json({ pesan: "Halaman ini dipakai sistem Moscow Supplies." });
    const kunci = await atur("shopee_mulai_kunci");
    if (!kunci || !samaAman(q.get("dana") ?? "", kunci)) { await catat("baca_dana", false, "kunci tidak cocok"); return json({ pesan: "Tautan tidak berlaku." }, 403); }
    const pid = await atur("shopee_partner_id");
    const pk = Deno.env.get("SHOPEE_PARTNER_KEY")?.trim();
    const host = (await atur("shopee_host")) || "https://partner.shopeemobile.com";
    if (!pid || !pk) return json({ pesan: "Aplikasi Shopee belum siap." }, 503);
    const { data: t0 } = await db.from("mp_api_token").select("open_id, access_token").eq("platform", PLATFORM).eq("aktif", true).order("diperbarui", { ascending: false }).limit(1).maybeSingle();
    if (!t0?.access_token) return json({ pesan: "Belum ada toko Shopee yang terhubung." }, 409);
    const tk = { access_token: String(t0.access_token), open_id: String(t0.open_id) };

    let dari: number, sampai: number, ket: string;
    if (q.has("dari")) {
      const d = q.get("dari") ?? "", sp = q.get("sampai") ?? d;
      const a = Date.parse(d + "T00:00:00+08:00"), b = Date.parse(sp + "T00:00:00+08:00");
      if (!Number.isFinite(a) || !Number.isFinite(b) || b < a) return json({ pesan: "Tanggal tidak dikenali. Pakai YYYY-MM-DD." }, 400);
      dari = Math.floor(a / 1000); sampai = Math.min(Math.floor(b / 1000) + 86399, Math.floor(Date.now() / 1000)); ket = `${d} s.d. ${sp}`;
    } else { sampai = Math.floor(Date.now() / 1000); dari = sampai - 10 * 86400; ket = "10 hari terakhir"; }
    const gagal = async (bagian: string, alasan: string, isi: Record<string, unknown>) => {
      await catat("baca_dana", false, `${ket}; ${bagian}; ${alasan}`);
      return json({ rentang: ket, berhasil: false, bagian, alasan, ...isi });
    };

    const rinciSaja = q.get("rinci") === "saja";
    if (rinciSaja) ket = "rincian saja";
    // 1) dana yang dilepas per pesanan
    let nEsc = 0;
    for (let a = dari; !rinciSaja && a <= sampai; a += JENDELA) {
      const b = Math.min(a + JENDELA - 1, sampai);
      for (let hal = 1; hal <= 200; hal++) {
        const h = await panggil(host, pid, pk, tk, "/api/v2/payment/get_escrow_list", { release_time_from: String(a), release_time_to: String(b), page_size: "100", page_no: String(hal) });
        if (!h.ok) return await gagal("dana dilepas", h.alasan, { dilepas: nEsc });
        const l = (Array.isArray(h.data.escrow_list) ? h.data.escrow_list : []) as Record<string, unknown>[];
        const baris = l.filter((x) => x.order_sn).map((x) => ({
          platform: PLATFORM, id: String(x.order_sn), no_pesanan: String(x.order_sn), jenis: "ORDER",
          waktu_cair: waktu(x.escrow_release_time), cair: angka(x.payout_amount), ditarik: new Date().toISOString(),
        }));
        if (baris.length) {
          const { error } = await db.from("mp_api_dana_pesanan").upsert(baris, { onConflict: "platform,id" });
          if (error) throw new Error("simpan dana dilepas: " + error.message);
          nEsc += baris.length;
        }
        if (!h.data.more || !l.length) break;
      }
    }

    // 2) transaksi dompet (isi saldo iklan, kompensasi, potongan, penarikan)
    let nDom = 0, nTarik = 0;
    for (let a = dari; !rinciSaja && a <= sampai; a += JENDELA) {
      const b = Math.min(a + JENDELA - 1, sampai);
      for (let hal = 0; hal < 200; hal++) {
        const h = await panggil(host, pid, pk, tk, "/api/v2/payment/get_wallet_transaction_list", { page_no: String(hal), page_size: "100", create_time_from: String(a), create_time_to: String(b) });
        if (!h.ok) return await gagal("dompet", h.alasan, { dilepas: nEsc, dompet: nDom });
        const l = (Array.isArray(h.data.transaction_list) ? h.data.transaction_list : []) as Record<string, unknown>[];
        const baris = l.filter((x) => x.transaction_id).map((x) => ({
          platform: PLATFORM, id: String(x.transaction_id), waktu: waktu(x.create_time), jenis: x.transaction_type ? String(x.transaction_type) : null,
          status: x.status ? String(x.status) : null, jumlah: angka(x.amount), saldo: angka(x.current_balance), no_pesanan: x.order_sn ? String(x.order_sn) : null,
          keterangan: String(x.description || x.reason || x.txn_title || "").slice(0, 200) || null, ditarik: new Date().toISOString(),
        }));
        if (baris.length) {
          const { error } = await db.from("mp_api_dompet").upsert(baris, { onConflict: "platform,id" });
          if (error) throw new Error("simpan dompet: " + error.message);
          nDom += baris.length;
        }
        const tarik = l.filter((x) => /WITHDRAW/i.test(String(x.transaction_type ?? "")) && x.transaction_id).map((x) => ({
          platform: PLATFORM, id: String(x.transaction_id), waktu: waktu(x.create_time), jenis: String(x.transaction_type), status: x.status ? String(x.status) : null,
          jumlah: Math.abs(Number(x.amount) || 0), rek4: null, ditarik: new Date().toISOString(),
        }));
        if (tarik.length) {
          const { error } = await db.from("mp_api_penarikan").upsert(tarik, { onConflict: "platform,id" });
          if (error) throw new Error("simpan penarikan: " + error.message);
          nTarik += tarik.length;
        }
        if (!h.data.more || !l.length) break;
      }
    }

    // 3) rincian potongan untuk pesanan yang belum punya rincian (paling lama dulu), dalam batas waktu
    let nRinci = 0, habisWaktu = false, sisa = 0;
    for (;;) {
      if (Date.now() - mulai > BATAS_MS) { habisWaktu = true; break; }
      const { data: belum, error: eb } = await db.from("mp_api_dana_pesanan").select("id").eq("platform", PLATFORM).is("rincian", null).order("waktu_cair", { ascending: true }).limit(500);
      if (eb) throw new Error("baca pesanan: " + eb.message);
      if (!belum?.length) break;
      let maju = 0;
      for (let i = 0; i < belum.length; i += 50) {
        if (Date.now() - mulai > BATAS_MS) { habisWaktu = true; break; }
        const sn = belum.slice(i, i + 50).map((x) => String(x.id));
        const h = await panggil(host, pid, pk, tk, "/api/v2/payment/get_escrow_detail_batch", {}, { order_sn_list: sn });
        if (!h.ok) return await gagal("rincian", h.alasan, { dilepas: nEsc, dompet: nDom, rincian: nRinci });
        const daftar = (Array.isArray(h.data) ? h.data : (Array.isArray((h.data as Record<string, unknown>).escrow_detail_list) ? (h.data as Record<string, unknown>).escrow_detail_list : [])) as Record<string, unknown>[];
        const ada = new Set<string>();
        const baris: Record<string, unknown>[] = [];
        for (const e of daftar) {
          const d = (e.escrow_detail ?? e) as Record<string, unknown>;
          const sn1 = d.order_sn ? String(d.order_sn) : ""; if (!sn1 || !sn.includes(sn1) || ada.has(sn1)) continue;
          const oi = (d.order_income ?? {}) as Record<string, unknown>;
          const items = (Array.isArray(oi.items) ? oi.items : []) as Record<string, unknown>[];
          const r = skalarBukanNol(oi);
          r.n_barang = items.reduce((s, it) => s + (Number(it.quantity_purchased) || 0), 0);
          const ret = Array.isArray(d.return_order_sn_list) ? d.return_order_sn_list : [];
          if (ret.length) r.no_retur = ret;
          baris.push({ platform: PLATFORM, id: sn1,
            harga_produk: angka(oi.original_price), pengembalian: angka(oi.seller_return_refund), diskon_penjual: angka(oi.seller_discount),
            pendapatan: angka(oi.cost_of_goods_sold), rincian: r, ditarik: new Date().toISOString() });
          ada.add(sn1);
        }
        if (baris.length) {
          const { error } = await db.from("mp_api_dana_pesanan").upsert(baris, { onConflict: "platform,id" });
          if (error) throw new Error("simpan rincian: " + error.message);
          nRinci += baris.length; maju += baris.length;
        }
        // pesanan yang tidak dikembalikan Shopee ditandai supaya tidak diulang terus
        const hilang = sn.filter((x) => !ada.has(x));
        if (hilang.length) await db.from("mp_api_dana_pesanan").update({ rincian: { tidak_ada: true } }).eq("platform", PLATFORM).in("id", hilang);
      }
      if (habisWaktu || !maju) break;
    }
    { const { count } = await db.from("mp_api_dana_pesanan").select("id", { count: "exact", head: true }).eq("platform", PLATFORM).is("rincian", null); sisa = count ?? 0; }
    await catat("baca_dana", true, `${ket}; ${nEsc} dana dilepas, ${nDom} transaksi dompet, ${nTarik} penarikan, ${nRinci} rincian, sisa rincian ${sisa}`);
    return json({ rentang: ket, berhasil: true, dilepas: nEsc, dompet: nDom, penarikan: nTarik, rincian: nRinci, sisa_rincian: sisa, habis_waktu: habisWaktu });
  } catch (e) {
    await catat("galat", false, e instanceof Error ? e.message : "tidak diketahui");
    return json({ pesan: "Terjadi gangguan. Coba lagi beberapa saat." }, 500);
  }
});
