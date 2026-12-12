// tiktok-callback: menerima izin toko dari TikTok Shop (Tokopedia) untuk aplikasi
// "Moscow Supplies Master Data" dan menyimpan token aksesnya.
//
// Tiga jalur (semua GET):
//   ?mulai=<kunci>     -> membuat state sekali pakai lalu mengalihkan ke halaman izin TikTok
//   ?code=..&state=..  -> dipanggil TikTok setelah toko menekan Izinkan; menukar kode jadi token
//   ?segarkan=<kunci>  -> memperpanjang access token (dipanggil terjadwal)
//
// Fungsi ini TIDAK memanggil API toko mana pun (produk, pesanan, stok). Hanya urusan izin.
// App secret dibaca dari rahasia fungsi TIKTOK_APP_SECRET dan tidak pernah dicatat.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

const db = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  { auth: { persistSession: false } },
);

const PLATFORM = "tiktok";
const URL_IZIN = "https://services.tiktokshop.com/open/authorize";
const URL_TOKEN = "https://auth.tiktok-shops.com/api/v2/token";
const UMUR_STATE_MENIT = 30;

function teks(isi: string, status = 200): Response {
  return new Response(isi, {
    status,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}

async function atur(kunci: string): Promise<string | null> {
  const { data, error } = await db
    .from("mp_api_atur")
    .select("nilai")
    .eq("kunci", kunci)
    .maybeSingle();
  if (error) throw new Error("baca setelan: " + error.message);
  return data?.nilai ?? null;
}

async function catat(kejadian: string, berhasil: boolean, rincian: string | null) {
  try {
    await db.from("mp_api_log").insert({
      platform: PLATFORM,
      kejadian,
      berhasil,
      rincian: rincian ? rincian.slice(0, 500) : null,
    });
  } catch (_) {
    // catatan gagal tidak boleh menggagalkan alur utama
  }
}

// Perbandingan tanpa bocor waktu.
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

function keWaktu(detikUnix: unknown): string | null {
  const n = Number(detikUnix);
  if (!Number.isFinite(n) || n <= 0) return null;
  return new Date(n * 1000).toISOString();
}

type HasilToken = { ok: true; data: Record<string, unknown> } | { ok: false; alasan: string };

// Memanggil endpoint token TikTok. Pesan galat sengaja tidak memuat URL, karena URL berisi app secret.
async function panggilToken(jalur: "get" | "refresh", isi: Record<string, string>): Promise<HasilToken> {
  const appKey = await atur("tiktok_app_key");
  // .trim(): spasi atau baris kosong yang ikut tersalin saat rahasia ditempel tidak boleh merusak permintaan.
  const secret = Deno.env.get("TIKTOK_APP_SECRET")?.trim();
  if (!appKey) return { ok: false, alasan: "app key belum diatur" };
  if (!secret) return { ok: false, alasan: "app secret belum dipasang" };

  const u = new URL(`${URL_TOKEN}/${jalur}`);
  u.searchParams.set("app_key", appKey);
  u.searchParams.set("app_secret", secret);
  for (const [k, v] of Object.entries(isi)) u.searchParams.set(k, v);

  let j: Record<string, unknown>;
  try {
    const r = await fetch(u, { method: "GET" });
    j = await r.json();
  } catch (_) {
    return { ok: false, alasan: "tidak bisa menghubungi TikTok" };
  }
  const data = j?.data as Record<string, unknown> | undefined;
  if (j?.code !== 0 || !data?.access_token) {
    return { ok: false, alasan: `kode=${j?.code} pesan=${j?.message} permintaan=${j?.request_id}` };
  }
  return { ok: true, data };
}

async function simpanToken(d: Record<string, unknown>) {
  const izin = Array.isArray(d.granted_scopes) ? (d.granted_scopes as unknown[]).map(String) : [];
  const baris = {
    platform: PLATFORM,
    open_id: String(d.open_id ?? ""),
    nama_toko: d.seller_name ? String(d.seller_name) : null,
    wilayah: d.seller_base_region ? String(d.seller_base_region) : null,
    jenis_pengguna: Number.isFinite(Number(d.user_type)) ? Number(d.user_type) : null,
    access_token: String(d.access_token),
    access_habis: keWaktu(d.access_token_expire_in),
    refresh_token: d.refresh_token ? String(d.refresh_token) : null,
    refresh_habis: keWaktu(d.refresh_token_expire_in),
    izin,
    aktif: true,
    diperbarui: new Date().toISOString(),
  };
  if (!baris.open_id) throw new Error("jawaban TikTok tanpa open_id");
  const { error } = await db.from("mp_api_token").upsert(baris, { onConflict: "platform,open_id" });
  if (error) throw new Error("simpan token: " + error.message);
  return baris;
}

async function kunciBenar(diberi: string | null): Promise<boolean> {
  const kunci = await atur("tiktok_mulai_kunci");
  return !!kunci && !!diberi && samaAman(diberi, kunci);
}

Deno.serve(async (req: Request) => {
  if (req.method !== "GET") return teks("Metode tidak didukung.", 405);
  const q = new URL(req.url).searchParams;

  try {
    // 1) Mulai menghubungkan toko.
    if (q.has("mulai")) {
      if (!(await kunciBenar(q.get("mulai")))) {
        await catat("mulai", false, "kunci tidak cocok");
        return teks("Tautan tidak berlaku.", 403);
      }
      const serviceId = await atur("tiktok_service_id");
      if (!serviceId) return teks("Setelan aplikasi TikTok belum lengkap.", 500);

      // buang state lama supaya tabel tidak menumpuk
      const kemarin = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
      await db.from("mp_api_state").delete().lt("dibuat", kemarin);

      const state = acak();
      const { error } = await db.from("mp_api_state").insert({ state, platform: PLATFORM });
      if (error) throw new Error("buat state: " + error.message);
      await catat("mulai", true, null);

      const tujuan = `${URL_IZIN}?service_id=${encodeURIComponent(serviceId)}&state=${state}`;
      return new Response(null, { status: 302, headers: { Location: tujuan, "Cache-Control": "no-store" } });
    }

    // 2) Memperpanjang token yang sudah ada.
    if (q.has("segarkan")) {
      if (!(await kunciBenar(q.get("segarkan")))) {
        await catat("segarkan", false, "kunci tidak cocok");
        return teks("Tautan tidak berlaku.", 403);
      }
      const { data: toko, error } = await db
        .from("mp_api_token")
        .select("open_id, nama_toko, refresh_token")
        .eq("platform", PLATFORM)
        .eq("aktif", true);
      if (error) throw new Error("baca token: " + error.message);

      let berhasil = 0;
      let gagal = 0;
      for (const t of toko ?? []) {
        if (!t.refresh_token) {
          gagal++;
          await catat("segarkan", false, `${t.nama_toko ?? t.open_id}: tidak ada refresh token`);
          continue;
        }
        const h = await panggilToken("refresh", { refresh_token: t.refresh_token, grant_type: "refresh_token" });
        if (!h.ok) {
          gagal++;
          await catat("segarkan", false, `${t.nama_toko ?? t.open_id}: ${h.alasan}`);
          continue;
        }
        // TikTok tidak selalu mengirim ulang open_id saat refresh; pakai yang tersimpan.
        await simpanToken({ ...h.data, open_id: h.data.open_id ?? t.open_id, seller_name: h.data.seller_name ?? t.nama_toko });
        berhasil++;
        await catat("segarkan", true, `${t.nama_toko ?? t.open_id}`);
      }
      return teks(`Selesai. Berhasil: ${berhasil}. Gagal: ${gagal}.`, gagal > 0 ? 207 : 200);
    }

    // 3) Kembali dari halaman izin TikTok.
    const state = q.get("state") ?? "";
    if (!state) {
      return teks("Halaman ini hanya dipakai untuk menerima izin toko dari TikTok Shop.");
    }

    // State diklaim sekali saja. Klik ganda atau muat ulang tidak akan diproses dua kali.
    const batas = new Date(Date.now() - UMUR_STATE_MENIT * 60 * 1000).toISOString();
    const { data: klaim, error: galatKlaim } = await db
      .from("mp_api_state")
      .update({ dipakai: new Date().toISOString() })
      .eq("state", state)
      .eq("platform", PLATFORM)
      .is("dipakai", null)
      .gte("dibuat", batas)
      .select("state");
    if (galatKlaim) throw new Error("klaim state: " + galatKlaim.message);
    if (!klaim || klaim.length !== 1) {
      await catat("izin", false, "state tidak dikenal, kedaluwarsa, atau sudah dipakai");
      return teks("Tautan izin sudah kedaluwarsa atau sudah dipakai. Ulangi dari tautan hubungkan toko.", 400);
    }

    const code = q.get("code");
    if (!code || code === "null" || q.get("error")) {
      await catat("izin", false, "ditolak: " + (q.get("error") ?? "tanpa kode"));
      return teks("Izin tidak diberikan. Toko belum terhubung.");
    }

    const h = await panggilToken("get", { auth_code: code, grant_type: "authorized_code" });
    if (!h.ok) {
      await catat("tukar_kode", false, h.alasan);
      return teks("Izin diterima, tetapi token belum bisa diambil. Hubungi pengelola sistem. Toko belum terhubung.", 502);
    }

    const baris = await simpanToken(h.data);
    await catat("terhubung", true, `${baris.nama_toko ?? baris.open_id} (${baris.wilayah ?? "-"}) izin: ${baris.izin.join(", ")}`);
    return teks(`Toko berhasil terhubung: ${baris.nama_toko ?? "(tanpa nama)"}.\nHalaman ini boleh ditutup.`);
  } catch (e) {
    await catat("galat", false, e instanceof Error ? e.message : "tidak diketahui");
    return teks("Terjadi gangguan. Coba lagi beberapa saat.", 500);
  }
});
