// lazada-resi: BACA nomor resi (tracking_code) pesanan Lazada -> mp_api_pesanan_kirim.resi (untuk scan Cek kirim di Kantor Packing).
//   ?resi=<kunci>   (dipakai jadwal tiap 15 menit dan tombol "Tarik data terbaru")
// Hanya membaca (/orders/items/get). Tidak mengubah pesanan.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });

const PLATFORM = "lazada";
const HOST = "https://api.lazada.co.id/rest";

function json(isi: unknown, status = 200): Response {
  return new Response(JSON.stringify(isi), { status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });
}
async function atur(kunci: string): Promise<string | null> {
  const { data, error } = await db.from("mp_api_atur").select("nilai").eq("kunci", kunci).maybeSingle();
  if (error) throw new Error("baca setelan: " + error.message);
  return data?.nilai ?? null;
}
async function catat(kejadian: string, berhasil: boolean, rincian: string | null) {
  try { await db.from("mp_api_log").insert({ platform: PLATFORM, kejadian, berhasil, rincian: rincian ? rincian.slice(0, 500) : null }); } catch (_) { /* abaikan */ }
}
function samaAman(a: string, b: string): boolean {
  const x = new TextEncoder().encode(a), y = new TextEncoder().encode(b);
  if (x.length !== y.length) return false;
  let beda = 0;
  for (let i = 0; i < x.length; i++) beda |= x[i] ^ y[i];
  return beda === 0;
}
async function hmacHexBesar(kunci: string, pesan: string): Promise<string> {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(kunci), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const t = await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(pesan));
  return [...new Uint8Array(t)].map((b) => b.toString(16).padStart(2, "0")).join("").toUpperCase();
}

type Setelan = { appKey: string; rahasia: string; token: string };
type Hasil = { ok: true; data: Record<string, unknown> } | { ok: false; alasan: string };

async function panggil(s: Setelan, jalur: string, param: Record<string, string>): Promise<Hasil> {
  const p: Record<string, string> = { ...param, app_key: s.appKey, access_token: s.token, timestamp: String(Date.now()), sign_method: "sha256" };
  p.sign = await hmacHexBesar(s.rahasia, jalur + Object.keys(p).sort().map((k) => k + p[k]).join(""));
  const u = new URL(HOST + jalur);
  for (const k of Object.keys(p)) u.searchParams.set(k, p[k]);
  let j: Record<string, unknown>;
  try { j = await (await fetch(u, { method: "GET" })).json(); } catch (_) { return { ok: false, alasan: "tidak bisa menghubungi Lazada" }; }
  if (String(j?.code) !== "0") return { ok: false, alasan: `galat=${j?.code} pesan=${j?.message} permintaan=${j?.request_id}` };
  return { ok: true, data: j };
}

Deno.serve(async (req: Request) => {
  if (req.method !== "GET") return json({ pesan: "Metode tidak didukung." }, 405);
  const q = new URL(req.url).searchParams;
  try {
    if (!q.has("resi")) return json({ pesan: "Halaman ini dipakai sistem Moscow Supplies." });
    const kunci = await atur("lazada_mulai_kunci");
    if (!kunci || !samaAman(q.get("resi") ?? "", kunci)) { await catat("baca_resi", false, "kunci tidak cocok"); return json({ pesan: "Tautan tidak berlaku." }, 403); }
    const appKey = await atur("lazada_app_key");
    const rahasia = Deno.env.get("LAZADA_APP_SECRET")?.trim();
    if (!appKey || !rahasia) return json({ pesan: "Aplikasi Lazada belum siap." }, 503);
    const { data: tk } = await db.from("mp_api_token").select("access_token, access_habis").eq("platform", PLATFORM).eq("aktif", true).order("diperbarui", { ascending: false }).limit(1).maybeSingle();
    if (!tk?.access_token) return json({ pesan: "Belum ada toko Lazada yang terhubung." }, 409);
    if (tk.access_habis && Date.parse(tk.access_habis) < Date.now() + 60_000) { await catat("baca_resi", false, "izin baca sudah habis"); return json({ pesan: "Izin baca sudah habis." }, 409); }
    const s: Setelan = { appKey, rahasia, token: String(tk.access_token) };

    const { data: perlu, error: ep } = await db.rpc("_mp_resi_perlu", { p_platform: PLATFORM, p_batas: 200 });
    if (ep) throw new Error("daftar perlu: " + ep.message);
    const id = ((perlu ?? []) as { no_pesanan: string }[]).map((r) => r.no_pesanan).filter((x) => /^\d+$/.test(x));
    const baris: Record<string, unknown>[] = [];
    let kosong = 0;
    for (let i = 0; i < id.length; i += 50) {
      const p = id.slice(i, i + 50);
      const h = await panggil(s, "/orders/items/get", { order_ids: "[" + p.join(",") + "]" });
      if (!h.ok) { await catat("baca_resi", false, `dicari ${id.length}; ${h.alasan}`); return json({ berhasil: false, alasan: h.alasan }); }
      for (const r of (Array.isArray(h.data.data) ? h.data.data : []) as Record<string, unknown>[]) {
        const butir = (Array.isArray(r.order_items) ? r.order_items : []) as Record<string, unknown>[];
        const b = butir.find((x) => String(x.tracking_code ?? "").trim());
        if (!b) { kosong++; continue; }
        baris.push({ platform: PLATFORM, no_pesanan: String(r.order_id), resi: String(b.tracking_code).trim().toUpperCase().slice(0, 60),
          ekspedisi: b.shipment_provider ? String(b.shipment_provider).slice(0, 80) : null, ditarik: new Date().toISOString() });
      }
    }
    if (baris.length) {
      const { error } = await db.from("mp_api_pesanan_kirim").upsert(baris, { onConflict: "platform,no_pesanan" });
      if (error) throw new Error("simpan resi: " + error.message);
    }
    await catat("baca_resi", true, `dicari ${id.length}; dapat ${baris.length}; belum ada ${kosong}`);
    return json({ berhasil: true, dicari: id.length, dapat: baris.length, belum_ada: kosong });
  } catch (e) {
    await catat("galat", false, e instanceof Error ? e.message : "tidak diketahui");
    return json({ pesan: "Terjadi gangguan. Coba lagi beberapa saat." }, 500);
  }
});

