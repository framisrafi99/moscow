// tg-info: mengirim pesan Admin Accounting ke grup Telegram "info sistem" (sambungan marketplace, dsb).
//
// POST dengan header x-moscow-robot-kunci (sama dengan kirim-telegram):
//   { "teks": "..." }      -> kirim ke grup info. Kalau grup belum diatur atau gagal, pesan dialihkan
//                             ke pesan pribadi manajemen (antrean pl_gm), jadi tidak ada yang hilang.
//   { "daftar": "<id grup atau alamat Telegram Web>" }
//                          -> menetapkan grup info: mengirim pesan uji ke grup itu, lalu menyimpan id-nya.
//
// Id grup disimpan di bb_atur kunci 'grup_info'. Fungsi ini hanya mengirim pesan; tidak membaca isi grup.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const TOKEN = (Deno.env.get("TG_TOKEN") || "").trim();

function json(isi: unknown, status = 200): Response {
  return new Response(JSON.stringify(isi), { status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });
}

async function tg(metode: string, badan: Record<string, unknown>): Promise<{ ok: boolean; ket: string; hasil?: Record<string, unknown> }> {
  try {
    const r = await fetch("https://api.telegram.org/bot" + TOKEN + "/" + metode, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(badan) });
    const j = await r.json().catch(() => ({}));
    if (r.ok && j.ok) return { ok: true, ket: "ok", hasil: j.result };
    // Grup biasa yang berubah jadi supergroup: Telegram memberi tahu id barunya.
    const pindah = j?.parameters?.migrate_to_chat_id;
    return { ok: false, ket: "Telegram " + r.status + ": " + String(j.description || "").slice(0, 120) + (pindah ? " |pindah:" + pindah : "") };
  } catch (_) {
    return { ok: false, ket: "tidak bisa menghubungi Telegram" };
  }
}

const kirim = (chat: string, teks: string) => tg("sendMessage", { chat_id: chat, text: teks.slice(0, 4000), parse_mode: "HTML", disable_web_page_preview: true });

async function simpanGrup(chat: string, nama: string) {
  await sb.from("bb_atur").upsert({ kunci: "grup_info", nilai: { chat, nama }, diubah: new Date().toISOString() });
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return json({ ok: false, pesan: "Tidak diizinkan." }, 405);
  const tanda = req.headers.get("x-moscow-robot-kunci") || "";
  const k = tanda ? await sb.from("robot_kunci").select("kunci").eq("id", 1).maybeSingle() : null;
  if (!(k && k.data && k.data.kunci === tanda)) return json({ ok: false, pesan: "Tidak diizinkan." }, 403);
  if (!TOKEN) return json({ ok: false, pesan: "Rahasia TG_TOKEN belum diisi." }, 503);
  let isi: Record<string, unknown> = {};
  try { isi = await req.json(); } catch (_) { /* kosong */ }

  if (isi.daftar) {
    const m = /-?\d{6,}/.exec(String(isi.daftar));
    if (!m) return json({ ok: false, pesan: "Id grup tidak dikenali." }, 400);
    const angka = m[0].replace(/^-/, "");
    // Alamat Telegram Web menulis grup sebagai -<id> atau -100<id>; coba keduanya.
    const calon = [...new Set(["-" + angka, angka.startsWith("100") ? "-" + angka : "-100" + angka])];
    const galat: string[] = [];
    for (const c of calon) {
      const info = await tg("getChat", { chat_id: c });
      if (!info.ok) { galat.push(c.slice(0, 5) + "…: " + info.ket); continue; }
      const jenis = String(info.hasil?.type || "");
      if (jenis !== "group" && jenis !== "supergroup") { galat.push("bukan grup"); continue; }
      const nama = String(info.hasil?.title || "");
      const u = await kirim(c, "✅ <b>Grup ini sekarang grup Info Sistem Moscow Supplies.</b>\n\nAdmin Accounting akan mengirim kabar sambungan marketplace (Tokopedia, Shopee, Lazada) ke sini: toko tersambung, gangguan, pulih, dan ringkasan tiap pagi.");
      if (!u.ok) { galat.push(u.ket); continue; }
      await simpanGrup(c, nama);
      return json({ ok: true, nama });
    }
    return json({ ok: false, pesan: "Admin Accounting belum bisa mengirim ke grup itu. Pastikan sudah ditambahkan ke grup.", rincian: galat }, 409);
  }

  const teks = String(isi.teks || "").trim();
  if (!teks) return json({ ok: false, pesan: "Tidak ada teks." }, 400);
  const g = await sb.from("bb_atur").select("nilai").eq("kunci", "grup_info").maybeSingle();
  const chat = g.data?.nilai?.chat ? String(g.data.nilai.chat) : "";
  let ket = "grup info belum diatur";
  if (chat) {
    let u = await kirim(chat, teks);
    const pindah = /\|pindah:(-?\d+)/.exec(u.ket);
    if (!u.ok && pindah) { await simpanGrup(pindah[1], String(g.data?.nilai?.nama || "")); u = await kirim(pindah[1], teks); }
    if (u.ok) return json({ ok: true, ke: "grup" });
    ket = u.ket;
  }
  // Cadangan: pesan pribadi ke manajemen lewat antrean yang sudah ada.
  await sb.from("efek_antre").insert({ jenis: "pl_gm", data: { teks } });
  return json({ ok: true, ke: "pribadi", sebab: ket });
});
