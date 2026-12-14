// shopee-baca: panggilan BACA ke API Shopee memakai token toko yang sudah tersimpan.
//
// Jalur (GET):
//   ?toko=<kunci>                               -> info toko (uji token dan tanda tangan)
//   ?pesanan=<kunci>                            -> tarik pesanan yang berubah dalam 48 jam terakhir (dipakai jadwal)
//   ?pesanan=<kunci>&dari=YYYY-MM-DD&sampai=YYYY-MM-DD
//                                               -> tarik pesanan yang DIBUAT pada rentang tanggal itu (WITA, sampai = inklusif)
//
// Hanya memanggil endpoint baca Shopee: get_shop_info, get_order_list, get_order_detail.
// Tidak ada panggilan yang mengubah produk, harga, stok, atau pesanan.
// Pesanan disimpan ke mp_api_pesanan (terpisah dari mp_pesanan hasil unggah file), jadi tidak ada stok
// atau catatan accounting yang berubah. Data pembeli (nama, alamat, telepon) tidak diminta dan tidak disimpan.
// Partner key dan token tidak pernah dicatat atau ditampilkan.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

const db = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  { auth: { persistSession: false } },
);

const PLATFORM = "shopee";
const HOST_LIVE = "https://partner.shopeemobile.com";
const JAM_MUNDUR = 48;
const HARI_PER_POTONG = 14;   // Shopee membatasi rentang get_order_list 15 hari
const MAKS_HALAMAN = 120;     // 120 x 100 = 12.000 pesanan per panggilan

function json(isi: unknown, status = 200): Response {
  return new Response(JSON.stringify(isi), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });
}

async function atur(kunci: string): Promise<string | null> {
  const { data, error } = await db.from("mp_api_atur").select("nilai").eq("kunci", kunci).maybeSingle();
  if (error) throw new Error("baca setelan: " + error.message);
  return data?.nilai ?? null;
}

async function catat(kejadian: string, berhasil: boolean, rincian: string | null) {
  try {
    await db.from("mp_api_log").insert({ platform: PLATFORM, kejadian, berhasil, rincian: rincian ? rincian.slice(0, 500) : null });
  } catch (_) { /* catatan gagal tidak menggagalkan alur */ }
}

function samaAman(a: string, b: string): boolean {
  const x = new TextEncoder().encode(a);
  const y = new TextEncoder().encode(b);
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

type Setelan = { partnerId: string; kunci: string; host: string };
type Toko = { open_id: string; nama_toko: string | null; access_token: string };
type Hasil = { ok: true; data: Record<string, unknown> } | { ok: false; alasan: string };

async function setelan(): Promise<Setelan | null> {
  const partnerId = await atur("shopee_partner_id");
  const kunci = Deno.env.get("SHOPEE_PARTNER_KEY")?.trim();
  if (!partnerId || !/^\d+$/.test(partnerId) || !kunci) return null;
  return { partnerId, kunci, host: (await atur("shopee_host")) || HOST_LIVE };
}

// Panggilan GET atas nama toko. Tanda tangan: partner_id + path + timestamp + access_token + shop_id.
async function panggil(s: Setelan, t: Toko, path: string, param: Record<string, string>): Promise<Hasil> {
  const ts = String(Math.floor(Date.now() / 1000));
  const sign = await hmacHex(s.kunci, s.partnerId + path + ts + t.access_token + t.open_id);
  const u = new URL(s.host + path);
  u.searchParams.set("partner_id", s.partnerId);
  u.searchParams.set("timestamp", ts);
  u.searchParams.set("sign", sign);
  u.searchParams.set("access_token", t.access_token);
  u.searchParams.set("shop_id", t.open_id);
  for (const [k, v] of Object.entries(param)) u.searchParams.set(k, v);
  let j: Record<string, unknown>;
  try {
    const r = await fetch(u, { method: "GET" });
    j = await r.json();
  } catch (_) {
    return { ok: false, alasan: "tidak bisa menghubungi Shopee" };
  }
  if (j?.error) return { ok: false, alasan: `galat=${j.error} pesan=${j.message} permintaan=${j.request_id}` };
  return { ok: true, data: (j.response ?? j) as Record<string, unknown> };
}

const waktu = (detik: unknown): string | null => {
  const n = Number(detik);
  return Number.isFinite(n) && n > 0 ? new Date(n * 1000).toISOString() : null;
};
const angka = (v: unknown): number | null => {
  const n = Number(v);
  return v === null || v === undefined || v === "" || !Number.isFinite(n) ? null : n;
};

// Satu pesanan Shopee -> satu baris mp_api_pesanan. Data pembeli tidak diambil.
function keBaris(o: Record<string, unknown>) {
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
    platform: PLATFORM,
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

function awalHariWita(s: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const t = Date.parse(s + "T00:00:00+08:00");
  return Number.isFinite(t) ? Math.floor(t / 1000) : null;
}

Deno.serve(async (req: Request) => {
  if (req.method !== "GET") return json({ pesan: "Metode tidak didukung." }, 405);
  const q = new URL(req.url).searchParams;
  const jalur = q.has("toko") ? "toko" : q.has("pesanan") ? "pesanan" : null;
  try {
    if (!jalur) return json({ pesan: "Halaman ini dipakai sistem Moscow Supplies." });

    const kunci = await atur("shopee_mulai_kunci");
    const diberi = q.get(jalur) ?? "";
    if (!kunci || !samaAman(diberi, kunci)) {
      await catat("baca_" + jalur, false, "kunci tidak cocok");
      return json({ pesan: "Tautan tidak berlaku." }, 403);
    }
    const s = await setelan();
    if (!s) return json({ pesan: "Aplikasi Shopee belum siap." }, 503);
    const { data: tk, error: galatTk } = await db.from("mp_api_token").select("open_id, nama_toko, access_token, access_habis")
      .eq("platform", PLATFORM).eq("aktif", true).order("diperbarui", { ascending: false }).limit(1).maybeSingle();
    if (galatTk) throw new Error("baca token: " + galatTk.message);
    if (!tk?.access_token) return json({ pesan: "Belum ada toko Shopee yang terhubung." }, 409);
    if (tk.access_habis && Date.parse(tk.access_habis) < Date.now() + 60_000) {
      await catat("baca_" + jalur, false, "izin baca sudah habis, menunggu perpanjangan");
      return json({ pesan: "Izin baca sudah habis. Menunggu perpanjangan otomatis." }, 409);
    }
    const toko = tk as Toko;

    if (jalur === "toko") {
      const h = await panggil(s, toko, "/api/v2/shop/get_shop_info", {});
      if (!h.ok) { await catat("baca_toko", false, h.alasan); return json({ berhasil: false, alasan: h.alasan }, 502); }
      await catat("baca_toko", true, String(h.data.shop_name ?? ""));
      return json({ berhasil: true, toko: h.data.shop_name, wilayah: h.data.region, status: h.data.status });
    }

    // Tarik pesanan: daftar nomor pesanan per potongan waktu, lalu rinciannya 50 per panggilan.
    let medan: string, dari: number, sampai: number, keterangan: string;
    if (q.has("dari") || q.has("sampai")) {
      const a = awalHariWita(q.get("dari") ?? "");
      const b = awalHariWita(q.get("sampai") ?? q.get("dari") ?? "");
      if (a === null || b === null || b < a) return json({ pesan: "Tanggal tidak dikenali. Pakai YYYY-MM-DD." }, 400);
      medan = "create_time"; dari = a; sampai = Math.min(b + 86400 - 1, Math.floor(Date.now() / 1000));
      keterangan = `dibuat ${q.get("dari")} s.d. ${q.get("sampai") ?? q.get("dari")}`;
    } else {
      medan = "update_time"; sampai = Math.floor(Date.now() / 1000); dari = sampai - JAM_MUNDUR * 3600;
      keterangan = `berubah ${JAM_MUNDUR} jam terakhir`;
    }

    const nomor: string[] = [];
    let halaman = 0;
    let terpotong = false;
    for (let a = dari; a <= sampai && !terpotong; a += HARI_PER_POTONG * 86400) {
      const b = Math.min(a + HARI_PER_POTONG * 86400 - 1, sampai);
      let kursor = "";
      while (true) {
        const param: Record<string, string> = { time_range_field: medan, time_from: String(a), time_to: String(b), page_size: "100", response_optional_fields: "order_status" };
        if (kursor) param.cursor = kursor;
        const h = await panggil(s, toko, "/api/v2/order/get_order_list", param);
        if (!h.ok) {
          await catat("baca_pesanan", false, `${keterangan}; daftar halaman ${halaman + 1}: ${h.alasan}`);
          return json({ berhasil: false, alasan: h.alasan }, 502);
        }
        halaman++;
        for (const o of (Array.isArray(h.data.order_list) ? h.data.order_list : []) as Record<string, unknown>[]) if (o.order_sn) nomor.push(String(o.order_sn));
        kursor = h.data.more && h.data.next_cursor ? String(h.data.next_cursor) : "";
        if (!kursor) break;
        if (halaman >= MAKS_HALAMAN) { terpotong = true; break; }
      }
    }

    const unik = [...new Set(nomor)];
    const perStatus: Record<string, number> = {};
    let diterima = 0;
    const potong: string[][] = [];
    for (let i = 0; i < unik.length; i += 50) potong.push(unik.slice(i, i + 50));
    for (let i = 0; i < potong.length; i += 4) {
      const hasil = await Promise.all(potong.slice(i, i + 4).map((p) => panggil(s, toko, "/api/v2/order/get_order_detail", {
        order_sn_list: p.join(","),
        response_optional_fields: "item_list,pay_time,pickup_done_time,total_amount,actual_shipping_fee,estimated_shipping_fee",
      })));
      for (const h of hasil) {
        if (!h.ok) {
          await catat("baca_pesanan", false, `${keterangan}; rincian: ${h.alasan}; tersimpan ${diterima} dari ${unik.length}`);
          return json({ berhasil: false, alasan: h.alasan, sudah_disimpan: diterima }, 502);
        }
        const baris = ((Array.isArray(h.data.order_list) ? h.data.order_list : []) as Record<string, unknown>[]).filter((o) => o.order_sn).map(keBaris);
        if (!baris.length) continue;
        // Kunci (platform, no_pesanan): pesanan yang sama hanya diperbarui, tidak pernah dobel.
        const { error } = await db.from("mp_api_pesanan").upsert(baris, { onConflict: "platform,no_pesanan" });
        if (error) throw new Error("simpan pesanan: " + error.message);
        diterima += baris.length;
        for (const b of baris) perStatus[b.status ?? "-"] = (perStatus[b.status ?? "-"] ?? 0) + 1;
      }
    }

    const lengkap = !terpotong && diterima === unik.length;
    await catat("baca_pesanan", lengkap, `${keterangan}; ${diterima} pesanan, ${halaman} halaman${terpotong ? "; TERPOTONG di batas halaman" : ""}${diterima !== unik.length ? `; rincian kurang ${unik.length - diterima}` : ""}`);
    return json({ berhasil: true, rentang: keterangan, pesanan: diterima, nomor: unik.length, halaman, terpotong, per_status: perStatus });
  } catch (e) {
    await catat("galat", false, e instanceof Error ? e.message : "tidak diketahui");
    return json({ pesan: "Terjadi gangguan. Coba lagi beberapa saat." }, 500);
  }
});
