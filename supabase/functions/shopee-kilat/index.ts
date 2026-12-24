// shopee-kilat: BACA paket reservasi Pengiriman Kilat Shopee (advance fulfilment) -> kp_kilat.
//   GET ?tarik=<kunci>   (jadwal tiap 5 menit)
// Reservasi = Shopee meminta barang dikirim dulu ke gudangnya, belum ada pembeli. Tidak muncul di daftar pesanan biasa.
// Hanya membaca (get_booking_list, get_booking_detail, get_booking_tracking_number). Tidak mengatur pengiriman. Alamat penerima tidak disimpan.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const json = (isi: unknown, status = 200) => new Response(JSON.stringify(isi), { status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });
type Obj = Record<string, unknown>;
const larik = (v: unknown) => (Array.isArray(v) ? v : []) as Obj[];
const wkt = (v: unknown) => (Number(v) > 0 ? new Date(Number(v) * 1000).toISOString() : null);

async function atur(kunci: string): Promise<string | null> {
  const { data, error } = await db.from("mp_api_atur").select("nilai").eq("kunci", kunci).maybeSingle();
  if (error) throw new Error("baca setelan: " + error.message);
  return data?.nilai ?? null;
}
async function catat(berhasil: boolean, rincian: string) {
  try { await db.from("mp_api_log").insert({ platform: "shopee", kejadian: "baca_kilat", berhasil, rincian: rincian.slice(0, 500) }); } catch (_) { /* abaikan */ }
}
function samaAman(a: string, b: string): boolean {
  const x = new TextEncoder().encode(a), y = new TextEncoder().encode(b);
  if (x.length !== y.length) return false;
  let beda = 0; for (let i = 0; i < x.length; i++) beda |= x[i] ^ y[i];
  return beda === 0;
}
async function hmac(kunci: string, pesan: string): Promise<string> {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(kunci), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const t = await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(pesan));
  return [...new Uint8Array(t)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
type Api = (jalur: string, param: Record<string, string>) => Promise<{ d?: Obj; galat?: string }>;
async function buatApi(): Promise<Api> {
  const pid = await atur("shopee_partner_id"), pk = Deno.env.get("SHOPEE_PARTNER_KEY")?.trim(), host = (await atur("shopee_host")) || "https://partner.shopeemobile.com";
  const { data: t } = await db.from("mp_api_token").select("open_id, access_token").eq("platform", "shopee").eq("aktif", true).order("diperbarui", { ascending: false }).limit(1).maybeSingle();
  if (!pid || !pk || !t?.access_token) throw new Error("toko Shopee belum terhubung");
  return async (jalur, param) => {
    for (let coba = 0; ; coba++) {
      const ts = String(Math.floor(Date.now() / 1000)), u = new URL(host + jalur);
      const p: Record<string, string> = { ...param, partner_id: pid, timestamp: ts, sign: await hmac(pk, pid + jalur + ts + t.access_token + t.open_id), access_token: String(t.access_token), shop_id: String(t.open_id) };
      for (const k of Object.keys(p)) u.searchParams.set(k, p[k]);
      try {
        const j = await (await fetch(u)).json() as Obj;
        if (j.error && String(j.error).includes("limit") && coba < 2) { await new Promise((r) => setTimeout(r, 2000 * (coba + 1))); continue; }
        return j.error ? { galat: `${j.error}: ${j.message}` } : { d: (j.response ?? {}) as Obj };
      } catch (_) { return { galat: "tidak bisa menghubungi Shopee" }; }
    }
  };
}

async function tarik(): Promise<Obj> {
  const api = await buatApi(), kini = Math.floor(Date.now() / 1000), st: Record<string, string> = {};
  let kursor = "";
  for (let i = 0; i < 30; i++) {
    const h = await api("/api/v2/order/get_booking_list", { time_range_field: "update_time", time_from: String(kini - 14 * 86400), time_to: String(kini), page_size: "100", ...(kursor ? { cursor: kursor } : {}) });
    if (h.galat !== undefined) throw new Error("daftar: " + h.galat);
    for (const b of larik(h.d!.booking_list)) if (b.booking_sn) st[String(b.booking_sn)] = String(b.booking_status ?? "") + "|" + String(b.order_sn ?? "");
    if (!h.d!.more || !h.d!.next_cursor) break;
    kursor = String(h.d!.next_cursor);
  }
  const semua = Object.keys(st), lama: Record<string, Obj> = {};
  for (let i = 0; i < semua.length; i += 200) {
    const { data, error } = await db.from("kp_kilat").select("no_reservasi, status, no_pesanan, resi, cocok").in("no_reservasi", semua.slice(i, i + 200));
    if (error) throw new Error("baca simpanan: " + error.message);
    for (const r of data ?? []) lama[String(r.no_reservasi)] = r;
  }
  // rincian hanya untuk yang baru atau berubah
  const perlu = semua.filter((n) => !lama[n] || st[n] !== String(lama[n].status) + "|" + String(lama[n].no_pesanan ?? ""));
  const status: Record<string, string> = {}; for (const n of semua) status[n] = st[n].split("|")[0];
  let galat = "";
  for (let i = 0; i < perlu.length; i += 50) {
    const h = await api("/api/v2/order/get_booking_detail", { booking_sn_list: perlu.slice(i, i + 50).join(","), response_optional_fields: "item_list,pickup_done_time,fulfillment_flag" });
    if (h.galat !== undefined) { galat = "rincian: " + h.galat; break; }
    const baris = larik(h.d!.booking_list).filter((b) => b.booking_sn).map((b) => {
      const it = larik(b.item_list).map((x) => ({ nama: String(x.item_name ?? ""), variasi: String(x.model_name ?? ""), sku: String(x.model_sku || x.item_sku || ""), qty: Number(x.model_quantity_purchased ?? 1) || 1 }));
      status[String(b.booking_sn)] = String(b.booking_status ?? "");
      return {
        no_reservasi: String(b.booking_sn), no_pesanan: b.order_sn ? String(b.order_sn) : null, status: String(b.booking_status ?? ""), cocok: b.match_status ? String(b.match_status) : null,
        ekspedisi: b.shipping_carrier ? String(b.shipping_carrier).slice(0, 80) : null, waktu_dibuat: wkt(b.create_time) ?? new Date().toISOString(), waktu_siap_kirim: wkt(b.ship_by_date),
        waktu_diambil_kurir: wkt(b.pickup_done_time), waktu_ubah: wkt(b.update_time), jumlah_barang: it.reduce((n, x) => n + x.qty, 0), barang: it, ditarik: new Date().toISOString(),
      };
    });
    if (baris.length) { const { error } = await db.from("kp_kilat").upsert(baris, { onConflict: "no_reservasi" }); if (error) throw new Error("simpan: " + error.message); }
  }
  // nomor resi: yang sudah diatur pengirimannya dan belum punya resi
  const cari = semua.filter((n) => !lama[n]?.resi && !["READY_TO_SHIP", "CANCELLED", ""].includes(status[n])).slice(0, 400);
  let dapat = 0;
  for (let i = 0; i < cari.length; i += 8) {
    await Promise.all(cari.slice(i, i + 8).map(async (n) => {
      const h = await api("/api/v2/logistics/get_booking_tracking_number", { booking_sn: n });
      const r = h.galat !== undefined ? "" : String(h.d!.tracking_number ?? "").trim().toUpperCase();
      if (h.galat !== undefined && !galat) galat = "resi: " + h.galat;
      if (r) { const { error } = await db.from("kp_kilat").update({ resi: r.slice(0, 60), resi_sejak: new Date().toISOString() }).eq("no_reservasi", n); if (!error) dapat++; }
    }));
  }
  await catat(!galat, `reservasi ${semua.length}; diperbarui ${perlu.length}; resi dicari ${cari.length}, dapat ${dapat}${galat ? "; " + galat : ""}`);
  return { berhasil: !galat, reservasi: semua.length, diperbarui: perlu.length, dicari: cari.length, dapat };
}

Deno.serve(async (req: Request) => {
  if (req.method !== "GET") return json({ pesan: "Metode tidak didukung." }, 405);
  try {
    const k = await atur("shopee_mulai_kunci"), q = new URL(req.url).searchParams.get("tarik");
    if (!k || !q || !samaAman(q, k)) return json({ pesan: "Tautan tidak berlaku." }, 403);
    return json(await tarik());
  } catch (e) {
    const p = e instanceof Error ? e.message : "tidak diketahui";
    await catat(false, p);
    return json({ berhasil: false, alasan: p });
  }
});
