// pesanan-cepat: BACA pesanan Shopee dan Tokopedia (TikTok Shop) yang berubah beberapa menit terakhir, tiap 1 menit.
// Tujuannya paket instan (diambil ojek online) langsung terlihat di Kantor Packing: status, isi, nama kurir, dan resi sekaligus.
//   GET ?cepat=<kunci shopee>[&menit=10]
// Penarikan lengkap 48 jam (shopee-baca, tiktok-baca) tetap berjalan sebagai pengaman. Tidak mengubah apa pun di marketplace.
// barisShopee / barisTiktok harus SAMA dengan keBaris di shopee-baca / tiktok-baca. Data pembeli tidak disimpan (hanya provinsi dan kota, seperti tiktok-kirim).

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const json = (isi: unknown, status = 200) => new Response(JSON.stringify(isi), { status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });
type Obj = Record<string, unknown>;
const larik = (v: unknown) => (Array.isArray(v) ? v : []) as Obj[];
const waktu = (v: unknown): string | null => { const n = Number(v); return Number.isFinite(n) && n > 0 ? new Date(n * 1000).toISOString() : null; };
const angka = (v: unknown): number | null => { const n = Number(v); return v === null || v === undefined || v === "" || !Number.isFinite(n) ? null : n; };
const teks = (v: unknown, n: number) => (v ? String(v).slice(0, n) : null);

function samaAman(a: string, b: string): boolean {
  const x = new TextEncoder().encode(a), y = new TextEncoder().encode(b);
  if (x.length !== y.length) return false;
  let beda = 0; for (let i = 0; i < x.length; i++) beda |= x[i] ^ y[i];
  return beda === 0;
}
async function hmac(kunci: string, pesan: string): Promise<string> {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(kunci), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return [...new Uint8Array(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(pesan)))].map((b) => b.toString(16).padStart(2, "0")).join("");
}
async function token(platform: string) {
  const { data } = await db.from("mp_api_token").select("access_token, open_id, sandi_toko").eq("platform", platform).eq("aktif", true).order("diperbarui", { ascending: false }).limit(1).maybeSingle();
  if (!data?.access_token) throw new Error("toko belum terhubung");
  return data;
}
async function simpan(tabel: string, baris: Obj[]) {
  if (!baris.length) return;
  const { error } = await db.from(tabel).upsert(baris, { onConflict: "platform,no_pesanan" });
  if (error) throw new Error("simpan " + tabel + ": " + error.message);
}

function barisShopee(o: Record<string, unknown>) {
  let jumlah = 0;
  let subtotal = 0;
  const barang = ((Array.isArray(o.item_list) ? o.item_list : []) as Record<string, unknown>[]).map((it) => {
    const q = Number(it.model_quantity_purchased) > 0 ? Number(it.model_quantity_purchased) : 1;
    const hj = angka(it.model_discounted_price);
    jumlah += q;
    subtotal += (hj ?? 0) * q;
    return {
      nama: it.item_name ?? null,
      variasi: it.model_name ?? null,
      sku_penjual: (it.model_sku || it.item_sku) ?? null,
      id_produk: it.item_id ?? null,
      id_sku: it.model_id ?? null,
      qty: q,
      harga_awal: angka(it.model_original_price),
      harga_jual: hj,
      jenis_promo: it.promotion_type ?? null,
      barang_utama: it.main_item ?? null,
      paket: it.add_on_deal ?? null,
    };
  });
  return {
    platform: "shopee",
    no_pesanan: String(o.order_sn),
    status: o.order_status ? String(o.order_status) : null,
    waktu_dibuat: waktu(o.create_time),
    waktu_bayar: waktu(o.pay_time),
    waktu_siap_kirim: waktu(o.ship_by_date),
    waktu_diambil_kurir: waktu(o.pickup_done_time),
    waktu_sampai: null,
    waktu_batal: null,
    waktu_ubah: waktu(o.update_time),
    jumlah_barang: jumlah,
    subtotal,
    total: angka(o.total_amount),
    diskon_penjual: null,
    diskon_platform: null,
    ongkir: angka(o.actual_shipping_fee ?? o.estimated_shipping_fee),
    mata_uang: o.currency ? String(o.currency) : null,
    barang,
    ditarik: new Date().toISOString(),
  };
}

function barisTiktok(o: Record<string, unknown>) {
  const pay = (o.payment ?? {}) as Record<string, unknown>;
  const gabung = new Map<string, Record<string, unknown>>();
  let jumlah = 0;
  for (const li of (Array.isArray(o.line_items) ? o.line_items : []) as Record<string, unknown>[]) {
    const q = Number.isFinite(Number(li.quantity)) && Number(li.quantity) > 0 ? Number(li.quantity) : 1;
    const kunci = [li.product_id, li.sku_id, li.sale_price, li.display_status].join("|");
    const ada = gabung.get(kunci);
    jumlah += q;
    if (ada) { ada.qty = (ada.qty as number) + q; continue; }
    gabung.set(kunci, {
      nama: li.product_name ?? null,
      variasi: li.sku_name ?? null,
      sku_penjual: li.seller_sku ?? null,
      id_produk: li.product_id ?? null,
      id_sku: li.sku_id ?? null,
      qty: q,
      harga_awal: angka(li.original_price),
      harga_jual: angka(li.sale_price),
      diskon_penjual: angka(li.seller_discount),
      diskon_platform: angka(li.platform_discount),
      status: li.display_status ?? null,
    });
  }
  return {
    platform: "tiktok",
    no_pesanan: String(o.id),
    status: o.status ? String(o.status) : null,
    waktu_dibuat: waktu(o.create_time),
    waktu_bayar: waktu(o.paid_time),
    waktu_siap_kirim: waktu(o.rts_time),
    waktu_diambil_kurir: waktu(o.collection_time),
    waktu_sampai: waktu(o.delivery_time),
    waktu_batal: waktu(o.cancel_time),
    waktu_ubah: waktu(o.update_time),
    jumlah_barang: jumlah,
    subtotal: angka(pay.sub_total),
    total: angka(pay.total_amount),
    diskon_penjual: angka(pay.seller_discount),
    diskon_platform: angka(pay.platform_discount),
    ongkir: angka(pay.shipping_fee),
    mata_uang: pay.currency ? String(pay.currency) : null,
    barang: [...gabung.values()],
    ditarik: new Date().toISOString(),
  };
}

async function shopee(at: Record<string, string>, menit: number): Promise<number> {
  const pid = at.shopee_partner_id, pk = Deno.env.get("SHOPEE_PARTNER_KEY")?.trim(), host = at.shopee_host || "https://partner.shopeemobile.com", tk = await token("shopee");
  if (!pid || !pk) throw new Error("aplikasi Shopee belum siap");
  const api = async (jalur: string, param: Record<string, string>): Promise<Obj> => {
    const ts = String(Math.floor(Date.now() / 1000)), u = new URL(host + jalur);
    const p: Record<string, string> = { ...param, partner_id: pid, timestamp: ts, sign: await hmac(pk, pid + jalur + ts + tk.access_token + tk.open_id), access_token: String(tk.access_token), shop_id: String(tk.open_id) };
    for (const k of Object.keys(p)) u.searchParams.set(k, p[k]);
    const j = await (await fetch(u, { signal: AbortSignal.timeout(20000) })).json();
    if (j?.error) throw new Error(`${j.error}: ${j.message}`);
    return (j.response ?? {}) as Obj;
  };
  const kini = Math.floor(Date.now() / 1000), nomor = new Set<string>(); let kursor = "";
  for (let i = 0; i < 6; i++) {
    const d = await api("/api/v2/order/get_order_list", { time_range_field: "update_time", time_from: String(kini - menit * 60), time_to: String(kini), page_size: "100", ...(kursor ? { cursor: kursor } : {}) });
    for (const o of larik(d.order_list)) if (o.order_sn) nomor.add(String(o.order_sn));
    kursor = d.more && d.next_cursor ? String(d.next_cursor) : ""; if (!kursor) break;
  }
  const no = [...nomor], perlu: { no: string; ins: boolean }[] = [];
  for (let i = 0; i < no.length; i += 50) {
    const d = await api("/api/v2/order/get_order_detail", { order_sn_list: no.slice(i, i + 50).join(","), response_optional_fields: "item_list,pay_time,pickup_done_time,total_amount,actual_shipping_fee,estimated_shipping_fee,shipping_carrier" });
    const L = larik(d.order_list).filter((o) => o.order_sn);
    // kurir dulu, baru pesanan: supaya pesanan instan tidak sempat terlihat sebagai pesanan biasa
    await simpan("mp_api_pesanan_kirim", L.filter((o) => o.shipping_carrier).map((o) => ({ platform: "shopee", no_pesanan: String(o.order_sn), ekspedisi: teks(o.shipping_carrier, 80), ditarik: new Date().toISOString() })));
    await simpan("mp_api_pesanan", L.map(barisShopee));
    for (const o of L) if (o.order_status === "PROCESSED") perlu.push({ no: String(o.order_sn), ins: /instan|same ?-?day/i.test(String(o.shipping_carrier ?? "")) });
  }
  if (perlu.length) {
    const { data } = await db.from("mp_api_pesanan_kirim").select("no_pesanan").eq("platform", "shopee").in("no_pesanan", perlu.map((x) => x.no).slice(0, 200)).not("resi", "is", null);
    const ada = new Set((data ?? []).map((x) => x.no_pesanan)), cari = perlu.filter((x) => !ada.has(x.no)).sort((x, y) => Number(y.ins) - Number(x.ins)).slice(0, 15);
    await Promise.all(cari.map(async (x) => {
      try { const r = String((await api("/api/v2/logistics/get_tracking_number", { order_sn: x.no })).tracking_number ?? "").trim().toUpperCase(); if (r) await simpan("mp_api_pesanan_kirim", [{ platform: "shopee", no_pesanan: x.no, resi: r.slice(0, 60), ditarik: new Date().toISOString() }]); } catch (_) { /* dicoba lagi menit berikutnya */ }
    }));
  }
  return no.length;
}

async function tiktok(at: Record<string, string>, menit: number): Promise<number> {
  const ak = at.tiktok_app_key, rahasia = Deno.env.get("TIKTOK_APP_SECRET")?.trim(), tk = await token("tiktok"), jalur = "/order/202309/orders/search";
  if (!ak || !rahasia || !tk.sandi_toko) throw new Error("aplikasi TikTok belum siap");
  let hal = "", n = 0;
  const isi = JSON.stringify({ update_time_ge: Math.floor(Date.now() / 1000) - menit * 60 });
  for (let i = 0; i < 6; i++) {
    const p: Record<string, string> = { shop_cipher: String(tk.sandi_toko), page_size: "100", sort_field: "update_time", sort_order: "ASC", app_key: ak, timestamp: String(Math.floor(Date.now() / 1000)), ...(hal ? { page_token: hal } : {}) };
    const u = new URL("https://open-api.tiktokglobalshop.com" + jalur);
    for (const k of Object.keys(p)) u.searchParams.set(k, p[k]);
    u.searchParams.set("sign", await hmac(rahasia, rahasia + jalur + Object.keys(p).sort().map((k) => k + p[k]).join("") + isi + rahasia));
    const j = await (await fetch(u, { method: "POST", headers: { "x-tts-access-token": String(tk.access_token), "content-type": "application/json" }, body: isi, signal: AbortSignal.timeout(20000) })).json();
    if (j?.code !== 0) throw new Error(`${j?.code}: ${j?.message}`);
    const L = larik(j.data?.orders).filter((o) => o.id);
    await simpan("mp_api_pesanan_kirim", L.map((o) => {
      const di = larik(((o.recipient_address ?? {}) as Obj).district_info), lv = (kode: string) => teks(di.find((y) => String(y.address_level ?? "") === kode)?.address_name, 80);
      return { platform: "tiktok", no_pesanan: String(o.id), cod: typeof o.is_cod === "boolean" ? o.is_cod : null, cara_bayar: teks(o.payment_method_name, 80), provinsi: lv("L1"), kota: lv("L2"), ekspedisi: teks(o.shipping_provider, 80), layanan: teks(o.delivery_option_name, 80), resi: teks(o.tracking_number, 60), ditarik: new Date().toISOString() };
    }));
    await simpan("mp_api_pesanan", L.map(barisTiktok));
    n += L.length; hal = j.data?.next_page_token ? String(j.data.next_page_token) : ""; if (!hal || !L.length) break;
  }
  return n;
}

Deno.serve(async (req: Request) => {
  if (req.method !== "GET") return json({ pesan: "Metode tidak didukung." }, 405);
  try {
    const { data, error } = await db.from("mp_api_atur").select("kunci, nilai").in("kunci", ["shopee_mulai_kunci", "shopee_partner_id", "shopee_host", "tiktok_app_key"]);
    if (error) throw new Error("baca setelan: " + error.message);
    const at: Record<string, string> = {}; for (const x of data ?? []) at[x.kunci] = x.nilai;
    const q = new URL(req.url).searchParams, k = q.get("cepat");
    if (!k || !at.shopee_mulai_kunci || !samaAman(k, at.shopee_mulai_kunci)) return json({ pesan: "Tautan tidak berlaku." }, 403);
    const menit = Math.max(3, Math.min(180, Math.floor(Number(q.get("menit"))) || 10)), hasil: Obj = {};
    await Promise.all(([["shopee", shopee], ["tiktok", tiktok]] as const).map(async ([p, f]) => {
      let salah = ""; try { hasil[p] = await f(at, menit); } catch (e) { salah = (e instanceof Error ? e.message : "galat").slice(0, 300); hasil[p] = "gagal: " + salah; }
      // yang dicatat hanya perubahan keadaan, supaya log tidak penuh
      const { data: s } = await db.from("kp_segar").select("pesan").eq("platform", p).maybeSingle();
      if (salah && !s?.pesan) await db.from("mp_api_log").insert({ platform: p, kejadian: "baca_cepat", berhasil: false, rincian: salah });
      await db.from("kp_segar").upsert({ platform: p, pesan: salah || null, ...(salah ? {} : { waktu: new Date().toISOString() }) });
    }));
    return json(hasil);
  } catch (e) { return json({ pesan: e instanceof Error ? e.message : "Terjadi gangguan." }, 500); }
});
