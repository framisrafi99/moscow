// shopee-retur: BACA daftar retur/pengembalian dana Shopee dan simpan ke mp_api_retur.
//   ?retur=<kunci>                                   -> retur yang dibuat 30 hari terakhir (dipakai jadwal)
//   ?retur=<kunci>&dari=YYYY-MM-DD&sampai=YYYY-MM-DD -> retur yang dibuat pada rentang itu (WITA)
// Hanya memanggil /api/v2/returns/get_return_list. Tidak menerima, menolak, atau mengubah retur apa pun.
// Data pembeli tidak disimpan. Partner key dan token tidak pernah dicatat.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const PLATFORM = "shopee";
const JALUR = "/api/v2/returns/get_return_list";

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

Deno.serve(async (req: Request) => {
  if (req.method !== "GET") return json({ pesan: "Metode tidak didukung." }, 405);
  const q = new URL(req.url).searchParams;
  try {
    if (!q.has("retur")) return json({ pesan: "Halaman ini dipakai sistem Moscow Supplies." });
    const kunci = await atur("shopee_mulai_kunci");
    if (!kunci || !samaAman(q.get("retur") ?? "", kunci)) { await catat("baca_retur", false, "kunci tidak cocok"); return json({ pesan: "Tautan tidak berlaku." }, 403); }
    const partnerId = await atur("shopee_partner_id");
    const pk = Deno.env.get("SHOPEE_PARTNER_KEY")?.trim();
    const host = (await atur("shopee_host")) || "https://partner.shopeemobile.com";
    if (!partnerId || !pk) return json({ pesan: "Aplikasi Shopee belum siap." }, 503);
    const { data: tk } = await db.from("mp_api_token").select("open_id, access_token").eq("platform", PLATFORM).eq("aktif", true).order("diperbarui", { ascending: false }).limit(1).maybeSingle();
    if (!tk?.access_token) return json({ pesan: "Belum ada toko Shopee yang terhubung." }, 409);

    let dari: number, sampai: number, ket: string;
    if (q.has("dari")) {
      const d = q.get("dari") ?? "", sp = q.get("sampai") ?? d;
      const a = Date.parse(d + "T00:00:00+08:00"), b = Date.parse(sp + "T00:00:00+08:00");
      if (!Number.isFinite(a) || !Number.isFinite(b) || b < a) return json({ pesan: "Tanggal tidak dikenali. Pakai YYYY-MM-DD." }, 400);
      dari = Math.floor(a / 1000); sampai = Math.min(Math.floor(b / 1000) + 86399, Math.floor(Date.now() / 1000));
      ket = `dibuat ${d} s.d. ${sp}`;
    } else {
      sampai = Math.floor(Date.now() / 1000); dari = sampai - 30 * 86400; ket = "dibuat 30 hari terakhir";
    }

    let diterima = 0, halaman = 0;
    let kolom: string[] = [], kolomBarang: string[] = [];
    const perStatus: Record<string, number> = {};
    for (let a = dari; a <= sampai; a += 14 * 86400) {
      const b = Math.min(a + 14 * 86400 - 1, sampai);
      for (let hal = 0; hal < 50; hal++) {
        const ts = String(Math.floor(Date.now() / 1000));
        const u = new URL(host + JALUR);
        const p: Record<string, string> = { partner_id: partnerId, timestamp: ts, sign: await hmacHex(pk, partnerId + JALUR + ts + tk.access_token + tk.open_id),
          access_token: String(tk.access_token), shop_id: String(tk.open_id), page_no: String(hal), page_size: "50", create_time_from: String(a), create_time_to: String(b) };
        for (const k of Object.keys(p)) u.searchParams.set(k, p[k]);
        let j: Record<string, unknown>;
        try { j = await (await fetch(u)).json(); } catch (_) { await catat("baca_retur", false, ket + "; tidak bisa menghubungi Shopee"); return json({ berhasil: false, alasan: "tidak bisa menghubungi Shopee" }, 502); }
        if (j?.error) {
          const alasan = `galat=${j.error} pesan=${j.message} permintaan=${j.request_id}`;
          await catat("baca_retur", false, `${ket}; ${alasan}`);
          return json({ berhasil: false, alasan, sudah_disimpan: diterima }, 502);
        }
        halaman++;
        const r = (j.response ?? {}) as Record<string, unknown>;
        const daftar = (Array.isArray(r.return) ? r.return : []) as Record<string, unknown>[];
        const baris = daftar.filter((x) => x.return_sn).map((x) => {
          const item = (Array.isArray(x.item) ? x.item : []) as Record<string, unknown>[];
          if (!kolom.length) kolom = Object.keys(x).sort();
          if (!kolomBarang.length && item.length) kolomBarang = Object.keys(item[0]).sort();
          return {
            platform: PLATFORM, no_retur: String(x.return_sn), no_pesanan: x.order_sn ? String(x.order_sn) : null,
            status: x.status ? String(x.status) : null,
            alasan: [x.reason, x.text_reason].filter(Boolean).map(String).join(" | ").slice(0, 500) || null,
            nilai_refund: angka(x.refund_amount), waktu_dibuat: waktu(x.create_time), waktu_ubah: waktu(x.update_time),
            barang: item.map((it) => ({ nama: it.name ?? null, sku_penjual: it.item_sku ?? null, sku_variasi: it.variation_sku ?? null, id_produk: it.item_id ?? null, id_sku: it.model_id ?? null, qty: angka(it.amount), harga: angka(it.item_price), harga_refund: angka(it.refund_amount) })),
            ditarik: new Date().toISOString(),
          };
        });
        if (baris.length) {
          const { error } = await db.from("mp_api_retur").upsert(baris, { onConflict: "platform,no_retur" });
          if (error) throw new Error("simpan retur: " + error.message);
          diterima += baris.length;
          for (const x of baris) perStatus[x.status ?? "-"] = (perStatus[x.status ?? "-"] ?? 0) + 1;
        }
        if (!r.more) break;
      }
    }
    await catat("baca_retur", true, `${ket}; ${diterima} retur, ${halaman} halaman`);
    return json({ berhasil: true, rentang: ket, retur: diterima, halaman, per_status: perStatus, kolom, kolom_barang: kolomBarang });
  } catch (e) {
    await catat("galat", false, e instanceof Error ? e.message : "tidak diketahui");
    return json({ pesan: "Terjadi gangguan. Coba lagi beberapa saat." }, 500);
  }
});
