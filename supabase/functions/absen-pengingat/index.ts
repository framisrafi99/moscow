// =====================================================================
// Edge Function "absen-pengingat" — kirim notifikasi HP pengingat absen.
// Dipanggil jadwal pg_cron (sql/absensi-pengingat.sql) dengan body {"jenis":"masuk"|"pulang"}.
// Hanya bisa dipanggil dengan kunci robot. Daftar penerima, jam kirim, dan "sekali sehari" diperiksa di database
// (absen_pengingat_target). Pasang dengan "Verify JWT" dimatikan.
// Kunci pengirim (VAPID) dibuat otomatis saat pertama kali dipanggil, disimpan di absen_push_kunci.
// =====================================================================
import { createClient } from 'npm:@supabase/supabase-js@2';
import webpush from 'npm:web-push@3.6.7';

// Kunci rahasia server: sistem kunci baru (SUPABASE_SECRET_KEYS) atau kunci lama (service_role).
function kunciServer(): string {
  const satu = Deno.env.get('SUPABASE_SECRET_KEY');
  if (satu) return satu;
  try { const banyak = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') || '{}'); const k = banyak.default || Object.values(banyak)[0]; if (k) return String(k); } catch (_) { /* lanjut */ }
  return Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
}
const sb = createClient(Deno.env.get('SUPABASE_URL')!, kunciServer(), { auth: { persistSession: false } });

function pesanAbsen(jenis: string, ke: number, lembur: boolean, oto = false) {
  // SQL 398: tim packing, lewat jam pulang otomatis lembur.
  if (jenis === 'pulang' && oto) return { title: '⏰ Waktunya absen pulang', body: 'Ketuk untuk absen pulang. Kalau masih kerja, lanjutkan: lemburmu dihitung otomatis sampai kamu absen pulang.' };
  if (jenis === 'masuk') return ke <= 1
    ? { title: '⏰ 5 menit lagi jam masuk', body: 'Ketuk untuk absen masuk. Kalau izin, sakit, atau cuti, ajukan di menu Absensi.' }
    : { title: '⏰ Kamu belum absen masuk (' + ke + ')', body: 'Pengingat ini muncul tiap 5 menit sampai kamu absen masuk atau mengajukan izin/sakit/cuti.' };
  return ke <= 1
    ? { title: lembur ? '⏰ Lembur selesai, absen pulang' : '⏰ Waktunya absen pulang', body: lembur ? 'Ketuk untuk absen pulang.' : 'Ketuk untuk absen pulang. Mau lembur? Ajukan lembur dulu dan tunggu ACC.' }
    : { title: '⏰ Kamu belum absen pulang (' + ke + ')', body: 'Pengingat ini muncul tiap 5 menit sampai kamu absen pulang. Lembur tanpa ACC tidak dihitung.' };
}

function json(isi: unknown, status = 200) {
  return new Response(JSON.stringify(isi), { status, headers: { 'Content-Type': 'application/json' } });
}

async function kunci() {
  const { data } = await sb.from('absen_push_kunci').select('publik, privat').eq('id', 1).maybeSingle();
  if (data) return data;
  const v = webpush.generateVAPIDKeys();
  const { error } = await sb.from('absen_push_kunci').insert({ id: 1, publik: v.publicKey, privat: v.privateKey });
  if (error) {
    // Dibuat bersamaan oleh panggilan lain: pakai yang sudah tersimpan.
    const ulang = await sb.from('absen_push_kunci').select('publik, privat').eq('id', 1).single();
    return ulang.data!;
  }
  return { publik: v.publicKey, privat: v.privateKey };
}

Deno.serve(async (req) => {
  // Hanya jadwal dan database kita: harus membawa kunci robot (SQL 397).
  const tanda = req.headers.get('x-moscow-robot-kunci') || '';
  const rk = req.method === 'POST' && tanda ? await sb.from('robot_kunci').select('kunci').eq('id', 1).maybeSingle() : null;
  if (!(rk && rk.data && rk.data.kunci === tanda)) return json({ ok: false, pesan: 'Tidak diizinkan.' }, 403);
  let jenis = '', tokoSatu = '';
  try { const b = await req.json(); jenis = String(b?.jenis || ''); tokoSatu = String(b?.toko || ''); } catch (_) { /* tanpa body */ }
  const k = await kunci();
  // 7 Nov 2026: pengingat isi penjualan harian toko (Consignment Medan / Sidoarjo / Renon, Toko Offline), tiap jam 09–17 WITA.
  // 7 Nov 2026: manajemen menekan "Kirim pengingat sekarang" di Beranda Master Data (toko_ingatkan) -> satu toko, kapan saja.
  if (jenis === 'jual' && tokoSatu) {
    const { data: ts, error: es } = await sb.rpc('toko_pengingat_satu', { p_toko: tokoSatu });
    if (es) return json({ ok: false, pesan: es.message }, 500);
    webpush.setVapidDetails('https://app.moscowsupplies.com', k.publik, k.privat);
    let kirimS = 0;
    await Promise.all(((ts as unknown[]) || []).map(async (x) => {
      const s = x as { endpoint: string; p256dh: string; auth: string; toko: string };
      const isi = { title: 'Laporan penjualan belum diisi', body: 'Manajemen Moscow Supplies mengingatkan: isi atau upload penjualan ' + s.toko + '. Kalau tidak ada penjualan, ketuk lalu pilih "Tidak ada penjualan".',
        url: '/consignment.html?toko=' + encodeURIComponent(s.toko), tag: 'toko-jual' };
      try { await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(isi), { TTL: 3600 * 6, urgency: 'high' }); kirimS++; }
      catch (e) { const kode = (e as { statusCode?: number }).statusCode; if (kode === 404 || kode === 410) await sb.from('toko_push').delete().eq('endpoint', s.endpoint); }
    }));
    return json({ ok: true, jenis, toko: tokoSatu, kirim: kirimS });
  }
  if (jenis === 'jual') {
    const { data: tj, error: ej } = await sb.rpc('toko_pengingat_target');
    if (ej) return json({ ok: false, pesan: ej.message }, 500);
    if (!tj?.ok) return json(tj);
    webpush.setVapidDetails('https://app.moscowsupplies.com', k.publik, k.privat);
    let kirimJ = 0;
    await Promise.all((tj.target || []).map(async (s: { endpoint: string; p256dh: string; auth: string; toko: string }) => {
      const isi = { title: 'Penjualan hari ini belum diisi', body: s.toko + ': isi atau upload penjualan hari ini. Kalau tidak ada penjualan, ketuk lalu pilih "Tidak ada penjualan".',
        url: '/consignment.html?toko=' + encodeURIComponent(s.toko), tag: 'toko-jual' };
      try { await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(isi), { TTL: 3600, urgency: 'high' }); kirimJ++; }
      catch (e) { const kode = (e as { statusCode?: number }).statusCode; if (kode === 404 || kode === 410) await sb.from('toko_push').delete().eq('endpoint', s.endpoint); }
    }));
    await sb.rpc('toko_pengingat_catat', { p_jam: tj.jam, p_kirim: kirimJ });
    return json({ ok: true, jenis, kirim: kirimJ });
  }
  if (jenis !== 'masuk' && jenis !== 'pulang') return json({ ok: true, siap: true });

  const { data: t, error } = await sb.rpc('absen_pengingat_target', { p_jenis: jenis });
  if (error) return json({ ok: false, pesan: error.message }, 500);
  if (!t?.ok) return json(t);

  webpush.setVapidDetails('https://app.moscowsupplies.com', k.publik, k.privat);
  let kirim = 0, gagal = 0;
  // 2 Des 2026 (SQL 255): diulang tiap 5 menit sampai staf absen; "ke" = pengingat ke berapa hari ini.
  await Promise.all((t.target || []).map(async (s: { endpoint: string; p256dh: string; auth: string; ke?: number; lembur?: boolean; oto?: boolean }) => {
    const isi = { ...pesanAbsen(jenis, Number(s.ke) || 1, !!s.lembur, !!s.oto), url: '/absensi.html', tag: 'absen-' + jenis };
    if (t.uji) isi.body += ' (' + t.uji + ')';
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(isi), { TTL: 290, urgency: 'high' });
      kirim++;
    } catch (e) {
      gagal++;
      const kode = (e as { statusCode?: number }).statusCode;
      // Langganan sudah tidak berlaku (aplikasi dihapus / izin dicabut): bersihkan.
      if (kode === 404 || kode === 410) await sb.from('absen_push').delete().eq('endpoint', s.endpoint);
    }
  }));
  return json({ ok: true, jenis, kirim, gagal });
});
