// lazada-callback: menerima izin toko Lazada untuk aplikasi "Moscow Supplies Master Data"
// dan menyimpan token aksesnya.
//
// Jalur (semua GET):
//   ?mulai=<kunci>      -> membuat state sekali pakai lalu mengalihkan ke halaman izin Lazada
//   ?code=..&state=..   -> dipanggil Lazada setelah toko menekan izinkan; menukar kode jadi token
//   ?segarkan=<kunci>   -> memperpanjang token (dipanggil terjadwal)
//
// Fungsi ini hanya urusan izin. Satu-satunya panggilan ke data toko adalah /seller/get
// (baca nama toko) setelah token didapat. Tidak ada yang mengubah produk, harga, stok, atau pesanan.
// App secret dibaca dari rahasia fungsi LAZADA_APP_SECRET dan tidak pernah dicatat.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

const db = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  { auth: { persistSession: false } },
);

const PLATFORM = "lazada";
const HOST_IZIN = "https://auth.lazada.com";
const HOST_TOKO = "https://api.lazada.co.id/rest";
const UMUR_STATE_MENIT = 30;
const ALAMAT_FUNGSI = "https://ufhuvwfudblbyrwzugaa.supabase.co/functions/v1/lazada-callback";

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

async function hmacHexBesar(kunci: string, pesan: string): Promise<string> {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(kunci), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const t = await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(pesan));
  return [...new Uint8Array(t)].map((b) => b.toString(16).padStart(2, "0")).join("").toUpperCase();
}

type Setelan = { appKey: string; rahasia: string };

async function setelan(): Promise<Setelan | null> {
  const appKey = await atur("lazada_app_key");
  const rahasia = Deno.env.get("LAZADA_APP_SECRET")?.trim();
  if (!appKey || !/^\d+$/.test(appKey) || !rahasia) return null;
  return { appKey, rahasia };
}

type Hasil = { ok: true; data: Record<string, unknown> } | { ok: false; alasan: string };

// Tanda tangan Lazada: HMAC-SHA256 (huruf besar) atas jalur API + semua parameter urut nama, nama lalu nilai.
async function panggil(s: Setelan, host: string, jalur: string, param: Record<string, string>): Promise<Hasil> {
  const p: Record<string, string> = { ...param, app_key: s.appKey, timestamp: String(Date.now()), sign_method: "sha256" };
  const dasar = jalur + Object.keys(p).sort().map((k) => k + p[k]).join("");
  p.sign = await hmacHexBesar(s.rahasia, dasar);
  const u = new URL(host + jalur);
  for (const k of Object.keys(p)) u.searchParams.set(k, p[k]);
  let j: Record<string, unknown>;
  try {
    const r = await fetch(u, { method: "GET" });
    j = await r.json();
  } catch (_) {
    return { ok: false, alasan: "tidak bisa menghubungi Lazada" };
  }
  if (j?.code !== undefined && String(j.code) !== "0") {
    return { ok: false, alasan: `galat=${j.code} pesan=${j.message} permintaan=${j.request_id}` };
  }
  return { ok: true, data: j };
}

const detikKeWaktu = (detik: unknown): string | null => {
  const n = Number(detik);
  return Number.isFinite(n) && n > 0 ? new Date(Date.now() + n * 1000).toISOString() : null;
};

// Lazada memberi satu token untuk akun penjual; toko Indonesia diambil dari country_user_info.
function idToko(d: Record<string, unknown>): { id: string; wilayah: string | null } {
  const daftar = Array.isArray(d.country_user_info) ? d.country_user_info as Record<string, unknown>[] : [];
  const pilih = daftar.find((x) => String(x.country).toLowerCase() === "id") ?? daftar[0];
  if (pilih?.seller_id) return { id: String(pilih.seller_id), wilayah: String(pilih.country ?? "").toUpperCase() || null };
  return { id: String(d.account ?? "lazada"), wilayah: d.country ? String(d.country).toUpperCase() : null };
}

async function simpanToken(openId: string, d: Record<string, unknown>, namaToko: string | null, wilayah: string | null) {
  const baris: Record<string, unknown> = {
    platform: PLATFORM,
    open_id: openId,
    access_token: String(d.access_token),
    access_habis: detikKeWaktu(d.expires_in),
    refresh_token: d.refresh_token ? String(d.refresh_token) : null,
    refresh_habis: detikKeWaktu(d.refresh_expires_in),
    aktif: true,
    diperbarui: new Date().toISOString(),
  };
  if (namaToko) baris.nama_toko = namaToko;
  if (wilayah) baris.wilayah = wilayah;
  const { error } = await db.from("mp_api_token").upsert(baris, { onConflict: "platform,open_id" });
  if (error) throw new Error("simpan token: " + error.message);
}

async function kunciBenar(diberi: string | null): Promise<boolean> {
  const kunci = await atur("lazada_mulai_kunci");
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
      const s = await setelan();
      if (!s) return teks("Aplikasi Lazada belum siap: app key atau app secret belum dipasang.", 503);

      const kemarin = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
      await db.from("mp_api_state").delete().eq("platform", PLATFORM).lt("dibuat", kemarin);

      const state = acak();
      const { error } = await db.from("mp_api_state").insert({ state, platform: PLATFORM });
      if (error) throw new Error("buat state: " + error.message);

      const tujuan = new URL(HOST_IZIN + "/oauth/authorize");
      tujuan.searchParams.set("response_type", "code");
      tujuan.searchParams.set("force_auth", "true");
      tujuan.searchParams.set("redirect_uri", ALAMAT_FUNGSI);
      tujuan.searchParams.set("client_id", s.appKey);
      tujuan.searchParams.set("state", state);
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
      if (!toko || toko.length === 0) return teks("Belum ada toko Lazada yang terhubung.");

      const s = await setelan();
      if (!s) {
        await catat("segarkan", false, "app key atau app secret belum dipasang");
        return teks("Setelan aplikasi Lazada belum lengkap.", 503);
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
        const h = await panggil(s, HOST_IZIN + "/rest", "/auth/token/refresh", { refresh_token: String(t.refresh_token) });
        if (!h.ok || !h.data.access_token) {
          gagal++;
          await catat("segarkan", false, `${nama}: ${h.ok ? "jawaban tanpa token" : h.alasan}`);
          continue;
        }
        await simpanToken(String(t.open_id), h.data, null, null);
        berhasil++;
        await catat("segarkan", true, nama);
      }
      return teks(`Selesai. Berhasil: ${berhasil}. Gagal: ${gagal}.`, gagal > 0 ? 207 : 200);
    }

    // 3) Kembali dari halaman izin Lazada.
    const code = q.get("code");
    if (!code) return teks("Halaman ini hanya dipakai untuk menerima izin toko dari Lazada.");

    const state = q.get("state") ?? "";
    if (!/^[a-f0-9]{64}$/.test(state)) {
      await catat("izin", false, "state tidak ada atau bentuknya tidak dikenal");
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

    const s = await setelan();
    if (!s) return teks("Setelan aplikasi Lazada belum lengkap. Toko belum terhubung.", 503);

    const h = await panggil(s, HOST_IZIN + "/rest", "/auth/token/create", { code });
    if (!h.ok || !h.data.access_token) {
      await catat("tukar_kode", false, h.ok ? "jawaban tanpa token" : h.alasan);
      return teks("Izin diterima, tetapi token belum bisa diambil. Hubungi pengelola sistem. Toko belum terhubung.", 502);
    }

    const toko = idToko(h.data);

    // Baca nama toko (hanya baca). Kalau gagal, token tetap disimpan.
    let namaToko: string | null = null;
    const info = await panggil(s, HOST_TOKO, "/seller/get", { access_token: String(h.data.access_token) });
    if (info.ok) {
      const d = (info.data.data ?? {}) as Record<string, unknown>;
      namaToko = d.name ? String(d.name) : null;
    } else {
      await catat("info_toko", false, info.alasan);
    }

    await simpanToken(toko.id, h.data, namaToko, toko.wilayah);
    await catat("terhubung", true, `${namaToko ?? "toko " + toko.id} (${toko.wilayah ?? "-"})`);
    return teks(`Toko berhasil terhubung: ${namaToko ?? "Lazada"}.\nHalaman ini boleh ditutup.`);
  } catch (e) {
    await catat("galat", false, e instanceof Error ? e.message : "tidak diketahui");
    return teks("Terjadi gangguan. Coba lagi beberapa saat.", 500);
  }
});
