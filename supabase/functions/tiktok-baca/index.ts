// tiktok-baca: panggilan BACA ke API TikTok Shop (Tokopedia) memakai token yang sudah tersimpan.
//
// Jalur (GET):
//   ?toko=<kunci>  -> daftar toko yang memberi izin (uji bahwa token dan tanda tangan benar)
//
// Fungsi ini hanya memakai metode GET ke TikTok. Tidak ada panggilan yang mengubah produk,
// harga, stok, atau pesanan. App secret dan token tidak pernah dicatat atau ditampilkan.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

const db = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  { auth: { persistSession: false } },
);

const PLATFORM = "tiktok";
const HOST_API = "https://open-api.tiktokglobalshop.com";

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

// Panggilan GET bertanda tangan. Tanda tangan: secret + path + (kunci+nilai semua parameter,
// urut abjad, tanpa sign dan access_token) + secret, lalu HMAC-SHA256 dengan secret.
async function panggilGet(path: string, param: Record<string, string>, accessToken: string): Promise<Hasil> {
  const appKey = await atur("tiktok_app_key");
  const secret = Deno.env.get("TIKTOK_APP_SECRET")?.trim();
  if (!appKey || !secret) return { ok: false, alasan: "setelan aplikasi belum lengkap" };

  const p: Record<string, string> = { ...param, app_key: appKey, timestamp: String(Math.floor(Date.now() / 1000)) };
  const dasar = Object.keys(p).sort().map((k) => k + p[k]).join("");
  const sign = await hmacHex(secret, secret + path + dasar + secret);

  const u = new URL(HOST_API + path);
  for (const [k, v] of Object.entries(p)) u.searchParams.set(k, v);
  u.searchParams.set("sign", sign);

  let j: Record<string, unknown>;
  try {
    const r = await fetch(u, { method: "GET", headers: { "x-tts-access-token": accessToken, "content-type": "application/json" } });
    j = await r.json();
  } catch (_) {
    return { ok: false, alasan: "tidak bisa menghubungi TikTok" };
  }
  if (j?.code !== 0) return { ok: false, alasan: `kode=${j?.code} pesan=${j?.message} permintaan=${j?.request_id}` };
  return { ok: true, data: (j.data ?? {}) as Record<string, unknown> };
}

Deno.serve(async (req: Request) => {
  if (req.method !== "GET") return json({ pesan: "Metode tidak didukung." }, 405);
  const q = new URL(req.url).searchParams;
  try {
    if (!q.has("toko")) return json({ pesan: "Halaman ini dipakai sistem Moscow Supplies." });

    const kunci = await atur("tiktok_mulai_kunci");
    const diberi = q.get("toko") ?? "";
    if (!kunci || !samaAman(diberi, kunci)) {
      await catat("baca_toko", false, "kunci tidak cocok");
      return json({ pesan: "Tautan tidak berlaku." }, 403);
    }

    const { data: t, error } = await db
      .from("mp_api_token").select("access_token, access_habis, nama_toko")
      .eq("platform", PLATFORM).eq("aktif", true).limit(1).maybeSingle();
    if (error) throw new Error("baca token: " + error.message);
    if (!t) return json({ pesan: "Belum ada toko yang terhubung." }, 404);
    if (t.access_habis && new Date(t.access_habis).getTime() < Date.now()) {
      await catat("baca_toko", false, "access token sudah habis");
      return json({ pesan: "Token sudah habis, perlu diperpanjang dulu." }, 409);
    }

    const h = await panggilGet("/authorization/202309/shops", {}, t.access_token);
    if (!h.ok) {
      await catat("baca_toko", false, h.alasan);
      return json({ berhasil: false, alasan: h.alasan }, 502);
    }
    const daftar = Array.isArray(h.data.shops) ? (h.data.shops as Record<string, unknown>[]) : [];
    // Hanya keterangan umum toko yang ditampilkan. Sandi toko (cipher) tidak ditampilkan, hanya ada/tidaknya.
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
  } catch (e) {
    await catat("galat", false, e instanceof Error ? e.message : "tidak diketahui");
    return json({ pesan: "Terjadi gangguan. Coba lagi beberapa saat." }, 500);
  }
});
