// resi-cetak: ambil file resi (PDF label pengiriman) dari Shopee / Tokopedia (TikTok Shop) / Lazada untuk dicetak dari aplikasi Kantor Packing.
//   POST { platform, no: ["nomor pesanan", ...] }  (paling banyak 25)  -> { ok, file: [{ no: [...], pdf: base64 }], gagal: [{ no, alasan }] }
// Dipanggil dari browser dengan akun yang sudah masuk; hanya peran manajemen, kendali_bisnis, gudang.
// Hanya untuk pesanan yang pengirimannya SUDAH diatur (sudah punya resi). Tidak mengatur pengiriman, tidak mengubah pesanan.
// Resi memuat data pembeli: file hanya diteruskan ke browser, tidak disimpan dan tidak dicatat.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
import { encodeBase64 } from "jsr:@std/encoding@1/base64";

const URL_DB = Deno.env.get("SUPABASE_URL")!;
const db = createClient(URL_DB, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (isi: unknown, status = 200) => new Response(JSON.stringify(isi), { status, headers: { ...CORS, "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });
type Obj = Record<string, unknown>;
type File = { no: string[]; pdf: string };
type Gagal = { no: string; alasan: string };
type Keluar = { file: File[]; gagal: Gagal[] };
const larik = (v: unknown) => (Array.isArray(v) ? v : []) as Obj[];
const tunggu = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function atur(kunci: string): Promise<string | null> {
  const { data, error } = await db.from("mp_api_atur").select("nilai").eq("kunci", kunci).maybeSingle();
  if (error) throw new Error("baca setelan: " + error.message);
  return data?.nilai ?? null;
}
async function catat(platform: string, berhasil: boolean, rincian: string) {
  try { await db.from("mp_api_log").insert({ platform, kejadian: "cetak_resi", berhasil, rincian: rincian.slice(0, 500) }); } catch (_) { /* abaikan */ }
}
async function hmac(kunci: string, pesan: string): Promise<string> {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(kunci), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const t = await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(pesan));
  return [...new Uint8Array(t)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
async function token(platform: string) {
  const { data } = await db.from("mp_api_token").select("access_token, open_id, sandi_toko").eq("platform", platform).eq("aktif", true).order("diperbarui", { ascending: false }).limit(1).maybeSingle();
  if (!data?.access_token) throw new Error("toko belum terhubung");
  return data as { access_token: string; open_id: string; sandi_toko: string | null };
}
const pdfKah = (b: Uint8Array) => b.length > 100 && b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46;

// ---------- Shopee: buat tugas dokumen -> tunggu READY -> unduh ----------
async function shopee(pesanan: { no: string; resi: string }[]): Promise<Keluar> {
  const pid = await atur("shopee_partner_id"), pk = Deno.env.get("SHOPEE_PARTNER_KEY")?.trim(), host = (await atur("shopee_host")) || "https://partner.shopeemobile.com";
  if (!pid || !pk) throw new Error("aplikasi Shopee belum siap");
  const tk = await token("shopee");
  const post = async (jalur: string, badan: Obj): Promise<{ j?: Obj; pdf?: Uint8Array; galat?: string }> => {
    const ts = String(Math.floor(Date.now() / 1000)), u = new URL(host + jalur);
    const p: Record<string, string> = { partner_id: pid, timestamp: ts, sign: await hmac(pk, pid + jalur + ts + tk.access_token + tk.open_id), access_token: tk.access_token, shop_id: String(tk.open_id) };
    for (const k of Object.keys(p)) u.searchParams.set(k, p[k]);
    const r = await fetch(u, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(badan) });
    const b = new Uint8Array(await r.arrayBuffer());
    if (pdfKah(b)) return { pdf: b };
    let j: Obj; try { j = JSON.parse(new TextDecoder().decode(b)); } catch (_) { return { galat: "jawaban Shopee tidak dikenali (" + r.status + ", " + b.length + " byte)" }; }
    const isi = (j.response ?? {}) as Obj;
    if (j.error && !larik(isi.result_list).length) return { galat: `${j.error}: ${j.message}` };
    return { j: isi };
  };
  const gagal: Gagal[] = [], jenis: Record<string, string[]> = {};
  const resi: Record<string, string> = {}; for (const p of pesanan) resi[p.no] = p.resi;
  const pr = await post("/api/v2/logistics/get_shipping_document_parameter", { order_list: pesanan.map((p) => ({ order_sn: p.no })) });
  if (pr.galat) throw new Error(pr.galat);
  for (const x of larik(pr.j!.result_list)) {
    const no = String(x.order_sn);
    if (x.fail_error) { gagal.push({ no, alasan: String(x.fail_message || x.fail_error) }); continue; }
    const bisa = (Array.isArray(x.selectable_shipping_document_type) ? x.selectable_shipping_document_type : []).map(String);
    const j = bisa.includes("THERMAL_AIR_WAYBILL") ? "THERMAL_AIR_WAYBILL" : String(x.suggest_shipping_document_type || bisa[0] || "NORMAL_AIR_WAYBILL");
    (jenis[j] = jenis[j] || []).push(no);
  }
  const file: File[] = [];
  for (const j of Object.keys(jenis)) {
    let sisa = jenis[j];
    const c = await post("/api/v2/logistics/create_shipping_document", { order_list: sisa.map((no) => ({ order_sn: no, tracking_number: resi[no], shipping_document_type: j })) });
    if (c.galat) { sisa.forEach((no) => gagal.push({ no, alasan: c.galat! })); continue; }
    for (const x of larik(c.j!.result_list)) if (x.fail_error) { gagal.push({ no: String(x.order_sn), alasan: String(x.fail_message || x.fail_error) }); sisa = sisa.filter((n) => n !== String(x.order_sn)); }
    let siap: string[] = [];
    for (let i = 0; i < 20 && sisa.length; i++) {
      await tunggu(i ? 1200 : 500);
      const h = await post("/api/v2/logistics/get_shipping_document_result", { order_list: sisa.map((no) => ({ order_sn: no, shipping_document_type: j })) });
      if (h.galat) continue;
      for (const x of larik(h.j!.result_list)) {
        const no = String(x.order_sn);
        if (x.status === "READY") { siap.push(no); sisa = sisa.filter((n) => n !== no); }
        else if (x.status === "FAILED" || x.fail_error) { gagal.push({ no, alasan: String(x.fail_message || x.fail_error || "gagal dibuat Shopee") }); sisa = sisa.filter((n) => n !== no); }
      }
    }
    sisa.forEach((no) => gagal.push({ no, alasan: "Shopee belum selesai membuat file, coba lagi" }));
    siap = [...new Set(siap)];
    // satu per satu (4 sekaligus) supaya tiap file pasti milik satu pesanan dan urutannya bisa diatur
    for (let i = 0; i < siap.length; i += 4) {
      const hs = await Promise.all(siap.slice(i, i + 4).map(async (no) => ({ no, d: await post("/api/v2/logistics/download_shipping_document", { shipping_document_type: j, order_list: [{ order_sn: no }] }) })));
      for (const { no, d } of hs) if (d.pdf) file.push({ no: [no], pdf: encodeBase64(d.pdf) }); else gagal.push({ no, alasan: d.galat || "file kosong" });
    }
  }
  return { file, gagal };
}

// ---------- Tokopedia (TikTok Shop): pesanan -> paket -> URL dokumen ----------
async function tiktok(pesanan: { no: string }[]): Promise<Keluar> {
  const ak = await atur("tiktok_app_key"), rahasia = Deno.env.get("TIKTOK_APP_SECRET")?.trim();
  if (!ak || !rahasia) throw new Error("aplikasi TikTok belum siap");
  const tk = await token("tiktok");
  const get = async (jalur: string, param: Record<string, string>): Promise<{ d?: Obj; galat?: string }> => {
    const p: Record<string, string> = { ...param, shop_cipher: String(tk.sandi_toko), app_key: ak, timestamp: String(Math.floor(Date.now() / 1000)) };
    const sign = await hmac(rahasia, rahasia + jalur + Object.keys(p).sort().map((k) => k + p[k]).join("") + rahasia);
    const u = new URL("https://open-api.tiktokglobalshop.com" + jalur);
    for (const k of Object.keys(p)) u.searchParams.set(k, p[k]); u.searchParams.set("sign", sign);
    try { const j = await (await fetch(u, { headers: { "x-tts-access-token": tk.access_token, "content-type": "application/json" } })).json(); return j?.code === 0 ? { d: (j.data ?? {}) as Obj } : { galat: `${j?.code}: ${j?.message}` }; }
    catch (_) { return { galat: "tidak bisa menghubungi TikTok" }; }
  };
  const gagal: Gagal[] = [], file: File[] = [], paket: Record<string, string[]> = {};
  const o = await get("/order/202309/orders", { ids: pesanan.map((p) => p.no).join(",") });
  if (o.galat) throw new Error(o.galat);
  for (const p of pesanan) {
    const x = larik(o.d!.orders).find((y) => String(y.id) === p.no), id = new Set<string>();
    for (const y of larik(x?.packages)) if (y.id) id.add(String(y.id));
    for (const y of larik(x?.line_items)) if (y.package_id) id.add(String(y.package_id));
    if (!id.size) gagal.push({ no: p.no, alasan: "paket belum dibuat di Tokopedia" });
    for (const i of id) (paket[i] = paket[i] || []).push(p.no);
  }
  const daftar = Object.keys(paket);
  for (let i = 0; i < daftar.length; i += 5) await Promise.all(daftar.slice(i, i + 5).map(async (id) => {
    const h = await get(`/fulfillment/202309/packages/${id}/shipping_documents`, { document_type: "SHIPPING_LABEL", document_size: "A6" });
    const url = h.d?.doc_url ? String(h.d.doc_url) : "";
    let alasan = h.galat || (url ? "" : "alamat file kosong");
    if (url) { try { const b = new Uint8Array(await (await fetch(url)).arrayBuffer()); if (pdfKah(b)) file.push({ no: paket[id], pdf: encodeBase64(b) }); else alasan = "file bukan PDF"; } catch (_) { alasan = "file gagal diunduh"; } }
    if (alasan) paket[id].forEach((no) => gagal.push({ no, alasan }));
  }));
  return { file, gagal };
}

// ---------- Lazada: item -> package_id -> dokumen ----------
async function lazada(pesanan: { no: string }[]): Promise<Keluar> {
  const ak = await atur("lazada_app_key"), rahasia = Deno.env.get("LAZADA_APP_SECRET")?.trim();
  if (!ak || !rahasia) throw new Error("aplikasi Lazada belum siap");
  const tk = await token("lazada");
  const panggil = async (jalur: string, param: Record<string, string>, metode = "GET"): Promise<{ d?: Obj; galat?: string }> => {
    const p: Record<string, string> = { ...param, app_key: ak, access_token: tk.access_token, timestamp: String(Date.now()), sign_method: "sha256" };
    p.sign = (await hmac(rahasia, jalur + Object.keys(p).sort().map((k) => k + p[k]).join(""))).toUpperCase();
    const u = new URL("https://api.lazada.co.id/rest" + jalur), f = new URLSearchParams(p);
    if (metode === "GET") u.search = f.toString();
    try { const j = await (await fetch(u, metode === "GET" ? {} : { method: "POST", body: f })).json(); return String(j?.code) === "0" ? { d: j as Obj } : { galat: `${j?.code}: ${j?.message}` }; }
    catch (_) { return { galat: "tidak bisa menghubungi Lazada" }; }
  };
  const gagal: Gagal[] = [], file: File[] = [];
  const it = await panggil("/orders/items/get", { order_ids: "[" + pesanan.map((p) => p.no).join(",") + "]" });
  if (it.galat) throw new Error(it.galat);
  for (const p of pesanan) {
    const r = larik(it.d!.data).find((x) => String(x.order_id) === p.no), id = [...new Set(larik(r?.order_items).map((x) => String(x.package_id ?? "")).filter(Boolean))];
    if (!id.length) { gagal.push({ no: p.no, alasan: "paket belum dibuat di Lazada" }); continue; }
    const h = await panggil("/order/package/document/get", { getDocumentReq: JSON.stringify({ doc_type: "PDF", print_item_list: false, packages: id.map((x) => ({ package_id: x })) }) }, "POST");
    const res = (h.d?.result ?? {}) as Obj, dt = (res.data ?? {}) as Obj;
    let alasan = h.galat || (dt.file || dt.pdf_url ? "" : `file kosong (${res.error_code ?? ""} ${res.error_msg ?? ""})`);
    if (!alasan) {
      try {
        const b = dt.pdf_url ? new Uint8Array(await (await fetch(String(dt.pdf_url))).arrayBuffer()) : Uint8Array.from(atob(String(dt.file)), (c) => c.charCodeAt(0));
        if (pdfKah(b)) file.push({ no: [p.no], pdf: encodeBase64(b) }); else alasan = "file bukan PDF";
      } catch (_) { alasan = "file gagal diunduh"; }
    }
    if (alasan) gagal.push({ no: p.no, alasan });
  }
  return { file, gagal };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ ok: false, pesan: "Metode tidak didukung." }, 405);
  let platform = "";
  try {
    const orang = createClient(URL_DB, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: req.headers.get("Authorization") || "" } }, auth: { persistSession: false } });
    const pr = await orang.rpc("peran_saya");
    if (pr.error || !["manajemen", "kendali_bisnis", "gudang"].includes(String(pr.data))) return json({ ok: false, pesan: "Akses ditolak." }, 403);
    const b = await req.json().catch(() => ({})) as Obj;
    platform = String(b.platform ?? "");
    const no = [...new Set((Array.isArray(b.no) ? b.no : []).map(String))].filter((x) => /^[A-Za-z0-9]{6,40}$/.test(x)).slice(0, 25);
    if (!["shopee", "tiktok", "lazada"].includes(platform) || !no.length) return json({ ok: false, pesan: "Pilih pesanan dulu." }, 400);

    // Hanya pesanan toko sendiri yang sudah punya resi dan tidak batal.
    const { data: ps, error: e1 } = await db.from("mp_api_pesanan").select("no_pesanan, status").eq("platform", platform).in("no_pesanan", no);
    const { data: ks, error: e2 } = await db.from("mp_api_pesanan_kirim").select("no_pesanan, resi").eq("platform", platform).in("no_pesanan", no).not("resi", "is", null);
    if (e1 || e2) throw new Error("baca pesanan: " + (e1 || e2)!.message);
    const gagal: Gagal[] = [], bisa: { no: string; resi: string }[] = [];
    for (const n of no) {
      const p = (ps ?? []).find((x) => x.no_pesanan === n), k = (ks ?? []).find((x) => x.no_pesanan === n);
      if (!p) gagal.push({ no: n, alasan: "pesanan tidak ditemukan" });
      else if (/cancel/i.test(String(p.status))) gagal.push({ no: n, alasan: "pesanan dibatalkan" });
      else if (!k) gagal.push({ no: n, alasan: "belum punya resi, atur pengirimannya dulu" });
      else bisa.push({ no: n, resi: String(k.resi) });
    }
    let h: Keluar = { file: [], gagal: [] };
    if (bisa.length) h = platform === "shopee" ? await shopee(bisa) : platform === "tiktok" ? await tiktok(bisa) : await lazada(bisa);
    gagal.push(...h.gagal);
    await catat(platform, !gagal.length || h.file.length > 0, `diminta ${no.length}; file ${h.file.length}; gagal ${gagal.length}${gagal.length ? " (" + gagal[0].alasan + ")" : ""}`);
    return json({ ok: true, file: h.file, gagal });
  } catch (e) {
    const p = e instanceof Error ? e.message : "tidak diketahui";
    if (platform) await catat(platform, false, p);
    return json({ ok: false, pesan: "File resi gagal diambil: " + p });
  }
});
