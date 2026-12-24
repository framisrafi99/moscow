// kilat-cetak: ambil file resi paket reservasi Pengiriman Kilat Shopee untuk dicetak dari aplikasi Kantor Packing.
//   POST { no: ["nomor reservasi", ...] }  (paling banyak 25)  -> { ok, file: [{ no: [...], pdf: base64 }], gagal: [{ no, alasan }] }   (bentuk sama dengan resi-cetak)
// Hanya peran manajemen, kendali_bisnis, gudang. Hanya reservasi yang pengirimannya SUDAH diatur. Tidak mengatur pengiriman.
// File hanya diteruskan ke browser, tidak disimpan dan tidak dicatat.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
import { encodeBase64 } from "jsr:@std/encoding@1/base64";

const URL_DB = Deno.env.get("SUPABASE_URL")!;
const db = createClient(URL_DB, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (isi: unknown, status = 200) => new Response(JSON.stringify(isi), { status, headers: { ...CORS, "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });
type Obj = Record<string, unknown>;
const larik = (v: unknown) => (Array.isArray(v) ? v : []) as Obj[];
const tunggu = (ms: number) => new Promise((r) => setTimeout(r, ms));
const pdfKah = (b: Uint8Array) => b.length > 100 && b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46;

async function atur(kunci: string): Promise<string | null> {
  const { data, error } = await db.from("mp_api_atur").select("nilai").eq("kunci", kunci).maybeSingle();
  if (error) throw new Error("baca setelan: " + error.message);
  return data?.nilai ?? null;
}
async function catat(berhasil: boolean, rincian: string) {
  try { await db.from("mp_api_log").insert({ platform: "shopee", kejadian: "cetak_kilat", berhasil, rincian: rincian.slice(0, 500) }); } catch (_) { /* abaikan */ }
}
async function hmac(kunci: string, pesan: string): Promise<string> {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(kunci), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const t = await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(pesan));
  return [...new Uint8Array(t)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function ambil(daftar: { no: string; resi: string }[]) {
  const pid = await atur("shopee_partner_id"), pk = Deno.env.get("SHOPEE_PARTNER_KEY")?.trim(), host = (await atur("shopee_host")) || "https://partner.shopeemobile.com";
  const { data: tk } = await db.from("mp_api_token").select("access_token, open_id").eq("platform", "shopee").eq("aktif", true).order("diperbarui", { ascending: false }).limit(1).maybeSingle();
  if (!pid || !pk || !tk?.access_token) throw new Error("toko Shopee belum terhubung");
  const post = async (nama: string, badan: Obj): Promise<{ j?: Obj; pdf?: Uint8Array; galat?: string }> => {
    const jalur = "/api/v2/logistics/" + nama, ts = String(Math.floor(Date.now() / 1000)), u = new URL(host + jalur);
    const p: Record<string, string> = { partner_id: pid, timestamp: ts, sign: await hmac(pk, pid + jalur + ts + tk.access_token + tk.open_id), access_token: String(tk.access_token), shop_id: String(tk.open_id) };
    for (const k of Object.keys(p)) u.searchParams.set(k, p[k]);
    const r = await fetch(u, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(badan) });
    const b = new Uint8Array(await r.arrayBuffer());
    if (pdfKah(b)) return { pdf: b };
    let j: Obj; try { j = JSON.parse(new TextDecoder().decode(b)); } catch (_) { return { galat: "jawaban Shopee tidak dikenali (" + r.status + ", " + b.length + " byte)" }; }
    const isi = (j.response ?? {}) as Obj;
    if (j.error && !larik(isi.result_list).length) return { galat: `${j.error}: ${j.message}` };
    return { j: isi };
  };
  const gagal: { no: string; alasan: string }[] = [], file: { no: string[]; pdf: string }[] = [], jenis: Record<string, string[]> = {}, resi: Record<string, string> = {};
  for (const p of daftar) resi[p.no] = p.resi;
  const pr = await post("get_booking_shipping_document_parameter", { booking_list: daftar.map((p) => ({ booking_sn: p.no })) });
  if (pr.galat) throw new Error(pr.galat);
  for (const x of larik(pr.j!.result_list)) {
    const no = String(x.booking_sn);
    if (x.fail_error) { gagal.push({ no, alasan: String(x.fail_message || x.fail_error) }); continue; }
    const bisa = (Array.isArray(x.selectable_shipping_document_type) ? x.selectable_shipping_document_type : []).map(String);
    const j = bisa.includes("THERMAL_AIR_WAYBILL") ? "THERMAL_AIR_WAYBILL" : String(x.suggest_shipping_document_type || bisa[0] || "THERMAL_AIR_WAYBILL");
    (jenis[j] = jenis[j] || []).push(no);
  }
  for (const j of Object.keys(jenis)) {
    let sisa = jenis[j];
    const c = await post("create_booking_shipping_document", { booking_list: sisa.map((no) => ({ booking_sn: no, tracking_number: resi[no], shipping_document_type: j })) });
    if (c.galat) { sisa.forEach((no) => gagal.push({ no, alasan: c.galat! })); continue; }
    for (const x of larik(c.j!.result_list)) if (x.fail_error) { const no = String(x.booking_sn); gagal.push({ no, alasan: String(x.fail_message || x.fail_error) }); sisa = sisa.filter((n) => n !== no); }
    let siap: string[] = [];
    for (let i = 0; i < 20 && sisa.length; i++) {
      await tunggu(i ? 1200 : 500);
      const h = await post("get_booking_shipping_document_result", { booking_list: sisa.map((no) => ({ booking_sn: no, shipping_document_type: j })) });
      if (h.galat) continue;
      for (const x of larik(h.j!.result_list)) {
        const no = String(x.booking_sn);
        if (x.status === "READY") { siap.push(no); sisa = sisa.filter((n) => n !== no); }
        else if (x.status === "FAILED" || x.fail_error) { gagal.push({ no, alasan: String(x.fail_message || x.fail_error || "gagal dibuat Shopee") }); sisa = sisa.filter((n) => n !== no); }
      }
    }
    sisa.forEach((no) => gagal.push({ no, alasan: "Shopee belum selesai membuat file, coba lagi" }));
    siap = [...new Set(siap)];
    for (let i = 0; i < siap.length; i += 4) {
      const hs = await Promise.all(siap.slice(i, i + 4).map(async (no) => ({ no, d: await post("download_booking_shipping_document", { shipping_document_type: j, booking_list: [{ booking_sn: no }] }) })));
      for (const { no, d } of hs) if (d.pdf) file.push({ no: [no], pdf: encodeBase64(d.pdf) }); else gagal.push({ no, alasan: d.galat || "file kosong" });
    }
  }
  return { file, gagal };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ ok: false, pesan: "Metode tidak didukung." }, 405);
  try {
    const orang = createClient(URL_DB, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: req.headers.get("Authorization") || "" } }, auth: { persistSession: false } });
    const pr = await orang.rpc("peran_saya");
    if (pr.error || !["manajemen", "kendali_bisnis", "gudang"].includes(String(pr.data))) return json({ ok: false, pesan: "Akses ditolak." }, 403);
    const b = await req.json().catch(() => ({})) as Obj;
    const no = [...new Set((Array.isArray(b.no) ? b.no : []).map(String))].filter((x) => /^[A-Za-z0-9]{6,40}$/.test(x)).slice(0, 25);
    if (!no.length) return json({ ok: false, pesan: "Pilih paket dulu." }, 400);
    const { data, error } = await db.from("kp_kilat").select("no_reservasi, status, resi").in("no_reservasi", no);
    if (error) throw new Error("baca reservasi: " + error.message);
    const gagal: { no: string; alasan: string }[] = [], bisa: { no: string; resi: string }[] = [];
    for (const n of no) {
      const p = (data ?? []).find((x) => x.no_reservasi === n);
      if (!p) gagal.push({ no: n, alasan: "pesanan tidak ditemukan" });
      else if (/cancel/i.test(String(p.status))) gagal.push({ no: n, alasan: "pesanan dibatalkan" });
      else if (!p.resi) gagal.push({ no: n, alasan: "belum punya resi, atur pengirimannya dulu" });
      else bisa.push({ no: n, resi: String(p.resi) });
    }
    const h = bisa.length ? await ambil(bisa) : { file: [], gagal: [] };
    gagal.push(...h.gagal);
    await catat(!gagal.length || h.file.length > 0, `diminta ${no.length}; file ${h.file.length}; gagal ${gagal.length}${gagal.length ? " (" + gagal[0].alasan + ")" : ""}`);
    return json({ ok: true, file: h.file, gagal });
  } catch (e) {
    const p = e instanceof Error ? e.message : "tidak diketahui";
    await catat(false, p);
    return json({ ok: false, pesan: "File resi gagal diambil: " + p });
  }
});
