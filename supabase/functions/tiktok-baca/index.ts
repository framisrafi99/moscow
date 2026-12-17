// tiktok-baca: panggilan BACA ke API TikTok Shop (Tokopedia) memakai token yang sudah tersimpan.
//
// Jalur (GET):
//   ?toko=<kunci>                               -> daftar toko yang memberi izin (uji token dan tanda tangan)
//   ?pesanan=<kunci>                            -> tarik pesanan yang berubah dalam 48 jam terakhir (dipakai jadwal)
//   ?pesanan=<kunci>&dari=YYYY-MM-DD&sampai=YYYY-MM-DD
//                                               -> tarik pesanan yang DIBUAT pada rentang tanggal itu (WITA, sampai = inklusif)
//   ?produk=<kunci>                             -> tarik semua produk (per SKU) lalu pasangkan ke kode barang (mp_api_produk)
//
// Fungsi ini hanya memanggil endpoint baca TikTok (daftar toko, cari pesanan, cari produk, rincian produk).
// Endpoint cari memakai metode POST karena aturan TikTok, tetapi tidak mengubah apa pun di toko.
// Tidak ada panggilan yang mengubah produk, harga, stok, atau pesanan.
// Pesanan disimpan ke mp_api_pesanan (terpisah dari mp_pesanan hasil unggah manual), jadi
// tidak ada stok atau catatan accounting yang berubah. Data pembeli tidak disimpan.
// App secret dan token tidak pernah dicatat atau ditampilkan.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

const db = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  { auth: { persistSession: false } },
);

const PLATFORM = "tiktok";
const HOST_API = "https://open-api.tiktokglobalshop.com";
const MAKS_HALAMAN = 60; // 60 x 100 = 6.000 pesanan per panggilan
const JAM_MUNDUR = 48;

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

type Hasil = { ok: true; data: Record<string, unknown> } | { ok: false; alasan: string };

// Panggilan bertanda tangan. Tanda tangan: secret + path + (kunci+nilai semua parameter, urut
// abjad, tanpa sign dan access_token) + isi badan (bila ada) + secret, lalu HMAC-SHA256 dengan secret.
async function panggil(
  metode: "GET" | "POST",
  path: string,
  param: Record<string, string>,
  badan: Record<string, unknown> | null,
  accessToken: string,
): Promise<Hasil> {
  const appKey = await atur("tiktok_app_key");
  const secret = Deno.env.get("TIKTOK_APP_SECRET")?.trim();
  if (!appKey || !secret) return { ok: false, alasan: "setelan aplikasi belum lengkap" };

  const p: Record<string, string> = { ...param, app_key: appKey, timestamp: String(Math.floor(Date.now() / 1000)) };
  const dasar = Object.keys(p).sort().map((k) => k + p[k]).join("");
  const isi = badan ? JSON.stringify(badan) : "";
  const sign = await hmacHex(secret, secret + path + dasar + isi + secret);

  const u = new URL(HOST_API + path);
  for (const [k, v] of Object.entries(p)) u.searchParams.set(k, v);
  u.searchParams.set("sign", sign);

  let j: Record<string, unknown>;
  try {
    const r = await fetch(u, {
      method: metode,
      headers: { "x-tts-access-token": accessToken, "content-type": "application/json" },
      body: badan ? isi : undefined,
    });
    j = await r.json();
  } catch (_) {
    return { ok: false, alasan: "tidak bisa menghubungi TikTok" };
  }
  if (j?.code !== 0) return { ok: false, alasan: `kode=${j?.code} pesan=${j?.message} permintaan=${j?.request_id}` };
  return { ok: true, data: (j.data ?? {}) as Record<string, unknown> };
}

type Toko = { open_id: string; access_token: string; sandi_toko: string | null };

async function tokoAktif(): Promise<{ toko?: Toko; galat?: Response }> {
  const { data: t, error } = await db
    .from("mp_api_token").select("open_id, access_token, access_habis, sandi_toko")
    .eq("platform", PLATFORM).eq("aktif", true).limit(1).maybeSingle();
  if (error) throw new Error("baca token: " + error.message);
  if (!t) return { galat: json({ pesan: "Belum ada toko yang terhubung." }, 404) };
  if (t.access_habis && new Date(t.access_habis).getTime() < Date.now()) {
    return { galat: json({ pesan: "Token sudah habis, perlu diperpanjang dulu." }, 409) };
  }
  return { toko: { open_id: t.open_id, access_token: t.access_token, sandi_toko: t.sandi_toko } };
}

async function daftarToko(accessToken: string): Promise<Hasil> {
  return await panggil("GET", "/authorization/202309/shops", {}, null, accessToken);
}

const angka = (v: unknown): number | null => {
  const n = Number(v);
  return v === null || v === undefined || v === "" || !Number.isFinite(n) ? null : n;
};
const waktu = (v: unknown): string | null => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? new Date(n * 1000).toISOString() : null;
};

// Satu pesanan TikTok -> satu baris mp_api_pesanan. Tiap line_items TikTok mewakili satu buah
// barang, jadi barang yang sama digabung dan dihitung jumlahnya. Data pembeli tidak diambil.
function keBaris(o: Record<string, unknown>) {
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
    platform: PLATFORM,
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

// Nama variasi SKU seperti yang tampil di pesanan ("Ivory, 30ml"); SKU tunggal = "Default".
function namaVariasi(sku: Record<string, unknown>): string {
  const sa = Array.isArray(sku.sales_attributes) ? (sku.sales_attributes as Record<string, unknown>[]) : [];
  const nilai = sa.map((x) => String(x.value_name ?? "").trim()).filter(Boolean);
  return nilai.length ? nilai.join(", ") : "Default";
}

function barisProduk(p: Record<string, unknown>, sku: Record<string, unknown>) {
  const harga = (sku.price ?? {}) as Record<string, unknown>;
  const inv = Array.isArray(sku.inventory) ? (sku.inventory as Record<string, unknown>[]) : [];
  return {
    platform: PLATFORM,
    id_sku: String(sku.id),
    id_produk: String(p.id),
    nama: String(p.title ?? ""),
    variasi: namaVariasi(sku),
    sku_penjual: sku.seller_sku ? String(sku.seller_sku) : null,
    harga: angka(harga.sale_price ?? harga.tax_exclusive_price),
    stok_platform: inv.length ? inv.reduce((t, x) => t + (Number(x.quantity) || 0), 0) : null,
    status_produk: p.status ? String(p.status) : null,
    ditarik: new Date().toISOString(),
  };
}

async function sandiToko(toko: Toko): Promise<{ sandi?: string; alasan?: string }> {
  if (toko.sandi_toko) return { sandi: toko.sandi_toko };
  const h = await daftarToko(toko.access_token);
  if (!h.ok) return { alasan: "ambil sandi toko: " + h.alasan };
  const s = (Array.isArray(h.data.shops) ? h.data.shops : [])[0] as Record<string, unknown> | undefined;
  if (!s?.cipher) return { alasan: "sandi toko tidak ditemukan" };
  await db.from("mp_api_token").update({ sandi_toko: String(s.cipher) }).eq("platform", PLATFORM).eq("open_id", toko.open_id);
  return { sandi: String(s.cipher) };
}

// "YYYY-MM-DD" (tanggal WITA) -> detik unix awal hari itu.
function awalHariWita(s: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const t = Date.parse(s + "T00:00:00+08:00");
  return Number.isFinite(t) ? Math.floor(t / 1000) : null;
}

Deno.serve(async (req: Request) => {
  if (req.method !== "GET") return json({ pesan: "Metode tidak didukung." }, 405);
  const q = new URL(req.url).searchParams;
  const jalur = q.has("toko") ? "toko" : q.has("pesanan") ? "pesanan" : q.has("produk") ? "produk" : q.has("rincian") ? "rincian" : null;
  try {
    if (!jalur) return json({ pesan: "Halaman ini dipakai sistem Moscow Supplies." });

    const kunci = await atur("tiktok_mulai_kunci");
    const diberi = q.get(jalur) ?? "";
    if (!kunci || !samaAman(diberi, kunci)) {
      await catat("baca_" + jalur, false, "kunci tidak cocok");
      return json({ pesan: "Tautan tidak berlaku." }, 403);
    }

    const { toko, galat } = await tokoAktif();
    if (!toko) {
      await catat("baca_" + jalur, false, "tidak ada token yang bisa dipakai");
      return galat!;
    }

    // 1) Daftar toko berizin.
    if (jalur === "toko") {
      const h = await daftarToko(toko.access_token);
      if (!h.ok) {
        await catat("baca_toko", false, h.alasan);
        return json({ berhasil: false, alasan: h.alasan }, 502);
      }
      const daftar = Array.isArray(h.data.shops) ? (h.data.shops as Record<string, unknown>[]) : [];
      // Sandi toko (cipher) tidak ditampilkan, hanya ada/tidaknya.
      const ringkas = daftar.map((s) => ({
        nama: s.name ?? null,
        wilayah: s.region ?? null,
        jenis_penjual: s.seller_type ?? null,
        kode_toko: s.code ?? null,
        ada_id: !!s.id,
        ada_cipher: !!s.cipher,
      }));
      await catat("baca_toko", true, `${ringkas.length} toko: ${ringkas.map((r) => r.nama).join(", ")}`);
      return json({ berhasil: true, jumlah: ringkas.length, toko: ringkas });
    }

    const st = await sandiToko(toko);
    if (!st.sandi) {
      await catat("baca_" + jalur, false, st.alasan ?? "sandi toko tidak ada");
      return json({ berhasil: false, alasan: st.alasan }, 502);
    }
    const sandi = st.sandi;

    // 17 Des 2026: rincian beberapa produk (judul, deskripsi singkat, gambar) untuk memastikan padanan kode barang. Baca saja.
    if (jalur === "rincian") {
      const ids = (q.get("id") ?? "").split(",").map((x) => x.trim()).filter((x) => /^\d{6,25}$/.test(x)).slice(0, 12);
      if (!ids.length) return json({ pesan: "Isi id produk." }, 400);
      const hasil: Record<string, unknown>[] = [];
      for (const id of ids) {
        const r = await panggil("GET", `/product/202309/products/${id}`, { shop_cipher: sandi }, null, toko.access_token);
        if (!r.ok) { hasil.push({ id, alasan: r.alasan }); continue; }
        const d = r.data as Record<string, unknown>;
        const gambar = (Array.isArray(d.main_images) ? (d.main_images as Record<string, unknown>[]) : [])
          .map((g) => (Array.isArray(g.urls) ? String((g.urls as unknown[])[0] ?? "") : "")).filter(Boolean).slice(0, 4);
        const sku = (Array.isArray(d.skus) ? (d.skus as Record<string, unknown>[]) : []).map((x) => ({
          id: x.id,
          variasi: (Array.isArray(x.sales_attributes) ? (x.sales_attributes as Record<string, unknown>[]) : []).map((a) => a.value_name).join(", "),
          gambar: (Array.isArray(x.sales_attributes) ? (x.sales_attributes as Record<string, unknown>[]) : [])
            .map((a) => (a.sku_img && Array.isArray((a.sku_img as Record<string, unknown>).urls) ? String(((a.sku_img as Record<string, unknown>).urls as unknown[])[0] ?? "") : "")).filter(Boolean)[0] ?? null,
        }));
        const desk = String(d.description ?? "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 1500);
        hasil.push({ id, judul: d.title ?? null, deskripsi: desk, gambar, sku });
      }
      await catat("baca_rincian", true, `${ids.length} produk`);
      return json({ berhasil: true, hasil });
    }

    // 2) Tarik produk (per SKU), lalu pasangkan ke kode barang.
    if (jalur === "produk") {
      let token = "";
      let halaman = 0;
      const produk: Record<string, unknown>[] = [];
      while (true) {
        const param: Record<string, string> = { shop_cipher: sandi, page_size: "100" };
        if (token) param.page_token = token;
        const h = await panggil("POST", "/product/202309/products/search", param, {}, toko.access_token);
        if (!h.ok) {
          await catat("baca_produk", false, `halaman ${halaman + 1}: ${h.alasan}`);
          return json({ berhasil: false, alasan: h.alasan, halaman }, 502);
        }
        halaman++;
        const daftar = Array.isArray(h.data.products) ? (h.data.products as Record<string, unknown>[]) : [];
        produk.push(...daftar);
        token = h.data.next_page_token ? String(h.data.next_page_token) : "";
        if (!token || daftar.length === 0 || halaman >= 30) break;
      }

      // Daftar hasil pencarian belum tentu memuat nama variasi SKU; kalau tidak ada, ambil rincian produknya.
      const perluRinci = produk.filter((p) => {
        const sk = Array.isArray(p.skus) ? (p.skus as Record<string, unknown>[]) : [];
        return sk.length === 0 || sk.some((x) => !Array.isArray(x.sales_attributes));
      });
      let gagalRinci = 0;
      for (let i = 0; i < perluRinci.length; i += 4) {
        await Promise.all(perluRinci.slice(i, i + 4).map(async (p) => {
          const r = await panggil("GET", `/product/202309/products/${p.id}`, { shop_cipher: sandi }, null, toko.access_token);
          if (r.ok) { p.skus = r.data.skus; if (r.data.title) p.title = r.data.title; } else gagalRinci++;
        }));
      }

      const baris = produk.flatMap((p) => (Array.isArray(p.skus) ? (p.skus as Record<string, unknown>[]) : []).filter((x) => x.id).map((x) => barisProduk(p, x)));
      for (let i = 0; i < baris.length; i += 500) {
        const { error } = await db.from("mp_api_produk").upsert(baris.slice(i, i + 500), { onConflict: "platform,id_sku" });
        if (error) throw new Error("simpan produk: " + error.message);
      }
      const { data: padan, error: galatPadan } = await db.rpc("mp_api_padankan", { p_platform: PLATFORM });
      if (galatPadan) throw new Error("pasangkan: " + galatPadan.message);

      const ket = `${produk.length} produk, ${baris.length} SKU, ${halaman} halaman, rincian ${perluRinci.length}${gagalRinci ? ` (${gagalRinci} gagal)` : ""}; padan ${JSON.stringify(padan)}`;
      await catat("baca_produk", gagalRinci === 0, ket);
      return json({ berhasil: true, produk: produk.length, sku: baris.length, halaman, rinci: perluRinci.length, gagalRinci, padan });
    }

    // 3) Tarik pesanan.

    const badan: Record<string, unknown> = {};
    let keterangan: string;
    let urut = "update_time";
    if (q.has("dari") || q.has("sampai")) {
      const dari = awalHariWita(q.get("dari") ?? "");
      const sampai = awalHariWita(q.get("sampai") ?? q.get("dari") ?? "");
      if (dari === null || sampai === null || sampai < dari) return json({ pesan: "Tanggal tidak dikenali. Pakai YYYY-MM-DD." }, 400);
      badan.create_time_ge = dari;
      badan.create_time_lt = sampai + 86400;
      urut = "create_time";
      keterangan = `dibuat ${q.get("dari")} s.d. ${q.get("sampai") ?? q.get("dari")}`;
    } else {
      badan.update_time_ge = Math.floor(Date.now() / 1000) - JAM_MUNDUR * 3600;
      keterangan = `berubah ${JAM_MUNDUR} jam terakhir`;
    }

    let token = "";
    let halaman = 0;
    let diterima = 0;
    let terpotong = false;
    const perStatus: Record<string, number> = {};
    while (true) {
      const param: Record<string, string> = { shop_cipher: sandi, page_size: "100", sort_field: urut, sort_order: "ASC" };
      if (token) param.page_token = token;
      const h = await panggil("POST", "/order/202309/orders/search", param, badan, toko.access_token);
      if (!h.ok) {
        await catat("baca_pesanan", false, `${keterangan}; halaman ${halaman + 1}: ${h.alasan}`);
        return json({ berhasil: false, alasan: h.alasan, sudah_disimpan: diterima }, 502);
      }
      halaman++;
      const daftar = Array.isArray(h.data.orders) ? (h.data.orders as Record<string, unknown>[]) : [];
      if (daftar.length > 0) {
        const baris = daftar.filter((o) => o.id).map(keBaris);
        // Kunci (platform, no_pesanan): pesanan yang sama hanya diperbarui, tidak pernah dobel.
        const { error } = await db.from("mp_api_pesanan").upsert(baris, { onConflict: "platform,no_pesanan" });
        if (error) throw new Error("simpan pesanan: " + error.message);
        diterima += baris.length;
        for (const b of baris) perStatus[b.status ?? "-"] = (perStatus[b.status ?? "-"] ?? 0) + 1;
      }
      token = h.data.next_page_token ? String(h.data.next_page_token) : "";
      if (!token || daftar.length === 0) break;
      if (halaman >= MAKS_HALAMAN) { terpotong = true; break; }
    }

    await catat("baca_pesanan", !terpotong, `${keterangan}; ${diterima} pesanan, ${halaman} halaman${terpotong ? "; TERPOTONG di batas halaman" : ""}`);
    return json({ berhasil: true, rentang: keterangan, pesanan: diterima, halaman, terpotong, per_status: perStatus });
  } catch (e) {
    await catat("galat", false, e instanceof Error ? e.message : "tidak diketahui");
    return json({ pesan: "Terjadi gangguan. Coba lagi beberapa saat." }, 500);
  }
});
