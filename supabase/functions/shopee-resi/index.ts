// shopee-resi: BACA nomor resi pesanan Shopee -> mp_api_pesanan_kirim.resi (untuk scan Cek kirim di Kantor Packing).
//   ?resi=<kunci>   (dipakai jadwal tiap 10 menit dan tombol "Tarik data terbaru")
// Hanya membaca (get_order_list, logistics/get_tracking_number). Tidak mengatur pengiriman dan tidak mengubah pesanan.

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

type Hasil = { ok: true; data: Record<string, unknown> } | { ok: false; alasan: string };
async function panggil(host: string, pid: string, pk: string, tk: { access_token: string; open_id: string }, jalur: string, param: Record<string, string>): Promise<Hasil> {
  for (let coba = 0; coba < 3; coba++) {
    const ts = String(Math.floor(Date.now() / 1000));
    const u = new URL(host + jalur);
    const p: Record<string, string> = { partner_id: pid, timestamp: ts, sign: await hmacHex(pk, pid + jalur + ts + tk.access_token + tk.open_id), access_token: tk.access_token, shop_id: tk.open_id, ...param };
    for (const k of Object.keys(p)) u.searchParams.set(k, p[k]);
    let j: Record<string, unknown>;
    try { j = await (await fetch(u)).json(); } catch (_) { return { ok: false, alasan: "tidak bisa menghubungi Shopee" }; }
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
    if (!q.has("resi")) return json({ pesan: "Halaman ini dipakai sistem Moscow Supplies." });
    const kunci = await atur("shopee_mulai_kunci");
    if (!kunci || !samaAman(q.get("resi") ?? "", kunci)) { await catat("baca_resi", false, "kunci tidak cocok"); return json({ pesan: "Tautan tidak berlaku." }, 403); }
    const pid = await atur("shopee_partner_id");
    const pk = Deno.env.get("SHOPEE_PARTNER_KEY")?.trim();
    const host = (await atur("shopee_host")) || "https://partner.shopeemobile.com";
    if (!pid || !pk) return json({ pesan: "Aplikasi Shopee belum siap." }, 503);
    const { data: t0 } = await db.from("mp_api_token").select("open_id, access_token").eq("platform", PLATFORM).eq("aktif", true).order("diperbarui", { ascending: false }).limit(1).maybeSingle();
    if (!t0?.access_token) return json({ pesan: "Belum ada toko Shopee yang terhubung." }, 409);
    const tk = { access_token: String(t0.access_token), open_id: String(t0.open_id) };
    const mulai = Date.now();

    // 1) Pesanan yang pengirimannya sudah diatur (PROCESSED) 7 hari terakhir, langsung dari Shopee supaya tidak menunggu tarikan per jam.
    const calon = new Set<string>();
    const kini = Math.floor(Date.now() / 1000);
    let kursor = "", galatDaftar = "";
    for (let i = 0; i < 10; i++) {
      const param: Record<string, string> = { time_range_field: "create_time", time_from: String(kini - 7 * 86400), time_to: String(kini), page_size: "100", order_status: "PROCESSED" };
      if (kursor) param.cursor = kursor;
      const h = await panggil(host, pid, pk, tk, "/api/v2/order/get_order_list", param);
      if (!h.ok) { galatDaftar = h.alasan; break; }
      for (const o of (Array.isArray(h.data.order_list) ? h.data.order_list : []) as Record<string, unknown>[]) if (o.order_sn) calon.add(String(o.order_sn));
      if (!h.data.more || !h.data.next_cursor) break;
      kursor = String(h.data.next_cursor);
    }
    const nProses = calon.size;
    // 2) Ditambah pesanan di data kita yang resinya belum tersimpan.
    const { data: perlu, error: ep } = await db.rpc("_mp_resi_perlu", { p_platform: PLATFORM, p_batas: 300 });
    if (ep) throw new Error("daftar perlu: " + ep.message);
    for (const r of (perlu ?? []) as { no_pesanan: string }[]) calon.add(r.no_pesanan);
    // 3) Buang yang resinya sudah ada.
    const semua = [...calon];
    const sudah = new Set<string>();
    for (let i = 0; i < semua.length; i += 200) {
      const { data, error } = await db.from("mp_api_pesanan_kirim").select("no_pesanan").eq("platform", PLATFORM).in("no_pesanan", semua.slice(i, i + 200)).not("resi", "is", null);
      if (error) throw new Error("baca resi: " + error.message);
      for (const r of data ?? []) sudah.add(String(r.no_pesanan));
    }
    const cari = semua.filter((x) => !sudah.has(x)).slice(0, 250);
    // 4) Nomor resi per pesanan (5 sekaligus).
    const baris: Record<string, unknown>[] = [];
    let kosong = 0, gagal = 0, alasanGagal = "";
    for (let i = 0; i < cari.length; i += 5) {
      if (Date.now() - mulai > 100000) break;
      const hasil = await Promise.all(cari.slice(i, i + 5).map((sn) => panggil(host, pid, pk, tk, "/api/v2/logistics/get_tracking_number", { order_sn: sn }).then((h) => ({ sn, h }))));
      for (const { sn, h } of hasil) {
        if (!h.ok) { gagal++; if (!alasanGagal) alasanGagal = h.alasan; continue; }
        const no = String(h.data.tracking_number ?? "").trim();
        if (!no) { kosong++; continue; }
        baris.push({ platform: PLATFORM, no_pesanan: sn, resi: no.toUpperCase().slice(0, 60), ditarik: new Date().toISOString() });
      }
    }
    if (baris.length) {
      const { error } = await db.from("mp_api_pesanan_kirim").upsert(baris, { onConflict: "platform,no_pesanan" });
      if (error) throw new Error("simpan resi: " + error.message);
    }
    const semuaGagal = cari.length > 0 && gagal === cari.length;
    await catat("baca_resi", !semuaGagal && !galatDaftar, `diproses ${nProses}; dicari ${cari.length}; dapat ${baris.length}; belum ada ${kosong}; gagal ${gagal}${alasanGagal ? " (" + alasanGagal + ")" : ""}${galatDaftar ? "; daftar: " + galatDaftar : ""}`);
    return json({ berhasil: !semuaGagal, diproses: nProses, dicari: cari.length, dapat: baris.length, belum_ada: kosong, gagal, alasan: alasanGagal || galatDaftar || null });
  } catch (e) {
    await catat("galat", false, e instanceof Error ? e.message : "tidak diketahui");
    return json({ pesan: "Terjadi gangguan. Coba lagi beberapa saat." }, 500);
  }
});

