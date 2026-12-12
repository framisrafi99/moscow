// shopee-callback: menerima izin toko Shopee untuk aplikasi "Moscow Supplies Master Data"
// dan menyimpan token aksesnya.
//
// Jalur (semua GET):
//   ?mulai=<kunci>                 -> membuat state sekali pakai lalu mengalihkan ke halaman izin Shopee
//   /shopee-callback/<state>?code=..&shop_id=..
//                                  -> dipanggil Shopee setelah toko menekan izinkan; menukar kode jadi token
//   ?segarkan=<kunci>              -> memperpanjang token (dipanggil terjadwal)
//
// State ditaruh di jalur alamat (bukan parameter), supaya tidak bentrok dengan parameter
// yang ditambahkan Shopee. Parameter ?state= tetap diterima sebagai cadangan.
//
// Fungsi ini hanya urusan izin. Satu-satunya panggilan ke data toko adalah get_shop_info
// (baca nama toko) setelah token didapat. Tidak ada yang mengubah produk, harga, stok, atau pesanan.
// Partner key dibaca dari rahasia fungsi SHOPEE_PARTNER_KEY dan tidak pernah dicatat.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

const db = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  { auth: { persistSession: false } },
);

const PLATFORM = "shopee";
const HOST_LIVE = "https://partner.shopeemobile.com";
const UMUR_STATE_MENIT = 30;
const ALAMAT_FUNGSI = "https://ufhuvwfudblbyrwzugaa.supabase.co/functions/v1/shopee-callback";

function teks(isi: string, status = 200): Response {
  return new Response(isi, {
    status,
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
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
  } catch (_) { /* catatan gagal tidak boleh menggagalkan alur utama */ }
}

function samaAman(a: string, b: string): boolean {
  const x = new TextEncoder().encode(a);
  const y = new TextEncoder().encode(b);
  if (x.length !== y.length) return false;
  let beda = 0;
  for (let i = 0; i < x.length; i++) beda |= x[i] ^ y[i];
  return beda === 0;
}

function acak(): string {
  return crypto.randomUUID().replaceAll("-", "") + crypto.randomUUID().replaceAll("-", "");
}

async function hmacHex(kunci: string, pesan: string): Promise<string> {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(kunci), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const t = await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(pesan));
  return [...new Uint8Array(t)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

type Setelan = { partnerId: string; kunci: string; host: string };

async function setelan(): Promise<Setelan | null> {
  const partnerId = await atur("shopee_partner_id");
  // .trim(): spasi atau baris kosong yang ikut tersalin saat rahasia ditempel tidak boleh merusak tanda tangan.
  const kunci = Deno.env.get("SHOPEE_PARTNER_KEY")?.trim();
  if (!partnerId || !/^\d+$/.test(partnerId) || !kunci) return null;
  const host = (await atur("shopee_host")) || HOST_LIVE;
  return { partnerId, kunci, host };
}

type Hasil = { ok: true; data: Record<string, unknown> } | { ok: false; alasan: string };

// Panggilan umum (bukan atas nama toko). Tanda tangan: partner_id + path + timestamp.
async function panggilUmum(s: Setelan, path: string, badan: Record<string, unknown>): Promise<Hasil> {
  const ts = String(Math.floor(Date.now() / 1000));
  const sign = await hmacHex(s.kunci, s.partnerId + path + ts);
  const u = new URL(s.host + path);
  u.searchParams.set("partner_id", s.partnerId);
  u.searchParams.set("timestamp", ts);
  u.searchParams.set("sign", sign);
  let j: Record<string, unknown>;
  try {
    const r = await fetch(u, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(badan) });
    j = await r.json();
  } catch (_) {
    return { ok: false, alasan: "tidak bisa menghubungi Shopee" };
  }
  if (j?.error) return { ok: false, alasan: `galat=${j.error} pesan=${j.message} permintaan=${j.request_id}` };
  if (!j?.access_token) return { ok: false, alasan: `jawaban tanpa token; permintaan=${j?.request_id}` };
  return { ok: true, data: j };
}

// Panggilan atas nama toko. Tanda tangan: partner_id + path + timestamp + access_token + shop_id.
async function panggilToko(s: Setelan, path: string, accessToken: string, shopId: string): Promise<Hasil> {
  const ts = String(Math.floor(Date.now() / 1000));
  const sign = await hmacHex(s.kunci, s.partnerId + path + ts + accessToken + shopId);
  const u = new URL(s.host + path);
  u.searchParams.set("partner_id", s.partnerId);
  u.searchParams.set("timestamp", ts);
  u.searchParams.set("sign", sign);
  u.searchParams.set("access_token", accessToken);
  u.searchParams.set("shop_id", shopId);
  let j: Record<string, unknown>;
  try {
    const r = await fetch(u, { method: "GET" });
    j = await r.json();
  } catch (_) {
    return { ok: false, alasan: "tidak bisa menghubungi Shopee" };
  }
  if (j?.error) return { ok: false, alasan: `galat=${j.error} pesan=${j.message} permintaan=${j.request_id}` };
  return { ok: true, data: j };
}

const detikKeWaktu = (detik: unknown): string | null => {
  const n = Number(detik);
  return Number.isFinite(n) && n > 0 ? new Date(Date.now() + n * 1000).toISOString() : null;
};

async function simpanToken(shopId: string, d: Record<string, unknown>, namaToko: string | null, wilayah: string | null) {
  const baris: Record<string, unknown> = {
    platform: PLATFORM,
    open_id: shopId,
    access_token: String(d.access_token),
    access_habis: detikKeWaktu(d.expire_in),
    refresh_token: d.refresh_token ? String(d.refresh_token) : null,
    // Shopee tidak mengirim masa berlaku refresh token; menurut panduan pihak ketiga 30 hari.
    refresh_habis: new Date(Date.now() + 30 * 24 * 3600 * 1000).toISOString(),
    aktif: true,
    diperbarui: new Date().toISOString(),
  };
  if (namaToko) baris.nama_toko = namaToko;
  if (wilayah) baris.wilayah = wilayah;
  const { error } = await db.from("mp_api_token").upsert(baris, { onConflict: "platform,open_id" });
  if (error) throw new Error("simpan token: " + error.message);
}

async function kunciBenar(diberi: string | null): Promise<boolean> {
  const kunci = await atur("shopee_mulai_kunci");
  return !!kunci && !!diberi && samaAman(diberi, kunci);
}

Deno.serve(async (req: Request) => {
  if (req.method !== "GET") return teks("Metode tidak didukung.", 405);
  const url = new URL(req.url);
  const q = url.searchParams;

  try {
    // 1) Mulai menghubungkan toko.
    if (q.has("mulai")) {
      if (!(await kunciBenar(q.get("mulai")))) {
        await catat("mulai", false, "kunci tidak cocok");
        return teks("Tautan tidak berlaku.", 403);
      }
      const s = await setelan();
      if (!s) return teks("Aplikasi Shopee belum siap: partner ID atau partner key untuk toko asli belum dipasang (menunggu Go Live).", 503);

      const kemarin = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
      await db.from("mp_api_state").delete().eq("platform", PLATFORM).lt("dibuat", kemarin);

      const state = acak();
      const { error } = await db.from("mp_api_state").insert({ state, platform: PLATFORM });
      if (error) throw new Error("buat state: " + error.message);

      const path = "/api/v2/shop/auth_partner";
      const ts = String(Math.floor(Date.now() / 1000));
      const sign = await hmacHex(s.kunci, s.partnerId + path + ts);
      const tujuan = new URL(s.host + path);
      tujuan.searchParams.set("partner_id", s.partnerId);
      tujuan.searchParams.set("timestamp", ts);
      tujuan.searchParams.set("sign", sign);
      tujuan.searchParams.set("redirect", `${ALAMAT_FUNGSI}/${state}`);
      await catat("mulai", true, null);
      return new Response(null, { status: 302, headers: { Location: tujuan.toString(), "Cache-Control": "no-store" } });
    }

    // 2) Memperpanjang token yang sudah ada.
    if (q.has("segarkan")) {
      if (!(await kunciBenar(q.get("segarkan")))) {
        await catat("segarkan", false, "kunci tidak cocok");
        return teks("Tautan tidak berlaku.", 403);
      }
      const { data: toko, error } = await db
        .from("mp_api_token").select("open_id, nama_toko, refresh_token")
        .eq("platform", PLATFORM).eq("aktif", true);
      if (error) throw new Error("baca token: " + error.message);
      // Belum ada toko: diam saja, supaya jadwal tidak memenuhi catatan.
      if (!toko || toko.length === 0) return teks("Belum ada toko Shopee yang terhubung.");

      const s = await setelan();
      if (!s) {
        await catat("segarkan", false, "partner ID atau partner key belum dipasang");
        return teks("Setelan aplikasi Shopee belum lengkap.", 503);
      }

      let berhasil = 0;
      let gagal = 0;
      for (const t of toko) {
        const nama = t.nama_toko ?? t.open_id;
        if (!t.refresh_token) {
          gagal++;
          await catat("segarkan", false, `${nama}: tidak ada refresh token`);
          continue;
        }
        const h = await panggilUmum(s, "/api/v2/auth/access_token/get", {
          refresh_token: t.refresh_token,
          partner_id: Number(s.partnerId),
          shop_id: Number(t.open_id),
        });
        if (!h.ok) {
          gagal++;
          await catat("segarkan", false, `${nama}: ${h.alasan}`);
          continue;
        }
        // Shopee mengirim refresh token baru setiap kali diperpanjang; yang baru wajib disimpan.
        await simpanToken(String(t.open_id), h.data, null, null);
        berhasil++;
        await catat("segarkan", true, nama);
      }
      return teks(`Selesai. Berhasil: ${berhasil}. Gagal: ${gagal}.`, gagal > 0 ? 207 : 200);
    }

    // 3) Kembali dari halaman izin Shopee.
    const bagian = url.pathname.split("/").filter(Boolean);
    const dariJalur = bagian[bagian.length - 1];
    const state = (dariJalur && dariJalur !== "shopee-callback" ? dariJalur : q.get("state")) ?? "";
    if (!state) return teks("Halaman ini hanya dipakai untuk menerima izin toko dari Shopee.");
    if (!/^[a-f0-9]{64}$/.test(state)) {
      await catat("izin", false, "bentuk state tidak dikenal");
      return teks("Tautan izin tidak berlaku. Ulangi dari tautan hubungkan toko.", 400);
    }

    // State diklaim sekali saja. Klik ganda atau muat ulang tidak diproses dua kali.
    const batas = new Date(Date.now() - UMUR_STATE_MENIT * 60 * 1000).toISOString();
    const { data: klaim, error: galatKlaim } = await db
      .from("mp_api_state")
      .update({ dipakai: new Date().toISOString() })
      .eq("state", state).eq("platform", PLATFORM).is("dipakai", null).gte("dibuat", batas)
      .select("state");
    if (galatKlaim) throw new Error("klaim state: " + galatKlaim.message);
    if (!klaim || klaim.length !== 1) {
      await catat("izin", false, "state tidak dikenal, kedaluwarsa, atau sudah dipakai");
      return teks("Tautan izin sudah kedaluwarsa atau sudah dipakai. Ulangi dari tautan hubungkan toko.", 400);
    }

    const code = q.get("code");
    const shopId = q.get("shop_id");
    if (!code || !shopId || !/^\d+$/.test(shopId)) {
      // Akun utama (main_account_id) tidak dipakai: aplikasi ini hanya untuk satu toko.
      await catat("izin", false, q.get("main_account_id") ? "yang memberi izin akun utama, bukan toko" : "tanpa kode atau shop_id");
      return teks("Izin tidak lengkap. Toko belum terhubung. Pastikan masuk dengan akun toko, bukan akun utama.", 400);
    }

    const s = await setelan();
    if (!s) return teks("Setelan aplikasi Shopee belum lengkap. Toko belum terhubung.", 503);

    const h = await panggilUmum(s, "/api/v2/auth/token/get", { code, shop_id: Number(shopId), partner_id: Number(s.partnerId) });
    if (!h.ok) {
      await catat("tukar_kode", false, h.alasan);
      return teks("Izin diterima, tetapi token belum bisa diambil. Hubungi pengelola sistem. Toko belum terhubung.", 502);
    }

    // Baca nama toko (hanya baca). Kalau gagal, token tetap disimpan.
    let namaToko: string | null = null;
    let wilayah: string | null = null;
    const info = await panggilToko(s, "/api/v2/shop/get_shop_info", String(h.data.access_token), shopId);
    if (info.ok) {
      namaToko = info.data.shop_name ? String(info.data.shop_name) : null;
      wilayah = info.data.region ? String(info.data.region) : null;
    } else {
      await catat("info_toko", false, info.alasan);
    }

    await simpanToken(shopId, h.data, namaToko, wilayah);
    await catat("terhubung", true, `${namaToko ?? "shop " + shopId} (${wilayah ?? "-"})`);
    return teks(`Toko berhasil terhubung: ${namaToko ?? "Shopee"}.\nHalaman ini boleh ditutup.`);
  } catch (e) {
    await catat("galat", false, e instanceof Error ? e.message : "tidak diketahui");
    return teks("Terjadi gangguan. Coba lagi beberapa saat.", 500);
  }
});
