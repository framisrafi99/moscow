// Edge Function "mutasi-baca" (6 Nov 2026): membaca PDF / foto mutasi rekening bank dengan AI lalu mengembalikan baris transaksinya.
// Dipanggil Master Data dan halaman Mutasi rekening (manajemen & kendali_bisnis). Pencocokan dikerjakan RPC mutasi_cocok / bank_mutasi_simpan.
// Body: { file: base64, mime: 'application/pdf' | 'image/jpeg' | 'image/png', akun }
import { createClient } from 'npm:@supabase/supabase-js@2';

const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const MODEL = (Deno.env.get('BB_MODEL') || 'claude-sonnet-5-5').trim();
function json(o: unknown, status = 200) { return new Response(JSON.stringify(o), { status, headers: { ...CORS, 'Content-Type': 'application/json' } }); }

// 1 Des 2026: format baris (bukan JSON). Keterangan bank sering memuat tanda kutip / karakter khusus yang merusak JSON
// ("Expected ',' or ']' after array element"); satu transaksi per baris dibaca per baris, baris yang aneh dilewati saja.
const PERINTAH = 'Ini mutasi / rekening koran bank (biasanya BCA). Salin SEMUA transaksi apa adanya, jangan ada yang terlewat atau digabung. ' +
  'Balas HANYA dengan format teks berikut, tanpa teks lain dan tanpa markdown:\n' +
  'BANK: nama bank\nREK: 4 digit terakhir nomor rekening\nDARI: YYYY-MM-DD\nSAMPAI: YYYY-MM-DD\nSALDO_AWAL: angka atau -\nSALDO_AKHIR: angka atau -\nBARIS:\n' +
  'lalu satu transaksi per baris: YYYY-MM-DD|DB atau CR|nominal|saldo setelah transaksi atau -|keterangan lengkap (jenis transaksi, nama lawan, berita)\n' +
  'DB = uang keluar, CR = uang masuk. Angka tanpa titik, koma, atau Rp. Jangan memakai tanda | di dalam keterangan. ' +
  'Tahun diambil dari periode di dokumen. Biaya admin / biaya transfer yang tertulis sebagai baris sendiri tetap jadi baris sendiri. ' +
  'Baris "SALDO AWAL" bukan transaksi (isi ke SALDO_AWAL). Urutkan sesuai dokumen.';
const angka = (s: string) => { const t = String(s || '').replace(/[^0-9,.-]/g, '').replace(/[.,](?=\d{3}(\D|$))/g, '').replace(',', '.'); const n = Number(t); return t && isFinite(n) ? n : null; };

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ ok: false }, 405);
  const pengguna = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!,
    { global: { headers: { Authorization: req.headers.get('Authorization') || '' } }, auth: { persistSession: false } });
  const pr = await pengguna.rpc('peran_saya');
  if (pr.error || ['manajemen', 'kendali_bisnis'].indexOf(String(pr.data)) < 0) return json({ ok: false, pesan: 'Akses ditolak.' }, 403);
  let b: any = {};
  try { b = await req.json(); } catch (_) { return json({ ok: false, pesan: 'File tidak terbaca.' }); }
  const data = String(b.file || ''), mime = String(b.mime || 'application/pdf');
  if (!data || data.length > 14_000_000) return json({ ok: false, pesan: 'File kosong atau terlalu besar (maks ±10 MB).' });
  const kunci = (Deno.env.get('ANTHROPIC_API_KEY') || '').trim();
  if (!kunci) return json({ ok: false, pesan: 'Kunci AI belum dipasang di server.' });
  const berkas = mime === 'application/pdf'
    ? { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data } }
    : { type: 'image', source: { type: 'base64', media_type: /png/.test(mime) ? 'image/png' : 'image/jpeg', data } };
  try {
    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST', headers: { 'x-api-key': kunci, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      body: JSON.stringify({ model: MODEL, max_tokens: 16000, messages: [{ role: 'user', content: [berkas, { type: 'text', text: PERINTAH }] }] }),
    });
    const j = await r.json();
    if (!r.ok) return json({ ok: false, pesan: 'AI menolak: ' + String(j?.error?.message || r.status).slice(0, 200) });
    const teks = String((j.content || []).map((c: any) => c.text || '').join(''));
    const kepala: Record<string, string> = {}; const baris: any[] = []; let lewat = 0;
    for (const raw of teks.split(/\r?\n/)) {
      const l = raw.trim().replace(/^[-*•]\s*/, ''); if (!l) continue;
      const k = l.match(/^(BANK|REK|DARI|SAMPAI|SALDO_AWAL|SALDO_AKHIR)\s*:\s*(.*)$/i);
      if (k) { kepala[k[1].toUpperCase()] = k[2].trim(); continue; }
      const p = l.split('|');
      if (p.length < 5 || !/^\d{4}-\d{2}-\d{2}$/.test(p[0].trim())) { if (/^\d{4}-\d{2}-\d{2}/.test(l)) lewat++; continue; }
      const v = angka(p[2]);
      if (!v || v <= 0) { lewat++; continue; }
      baris.push({ t: p[0].trim(), ket: p.slice(4).join(' ').trim().slice(0, 200), v: Math.round(v), arah: /CR|K/i.test(p[1]) ? 'CR' : 'DB', saldo: angka(p[3]) });
    }
    if (!baris.length) return json({ ok: false, pesan: 'Mutasi tidak terbaca. Coba file lain (PDF asli dari bank lebih baik).' });
    return json({ ok: true, bank: kepala.BANK || '', rek: kepala.REK || '', dari: kepala.DARI || '', sampai: kepala.SAMPAI || '',
      saldo_awal: angka(kepala.SALDO_AWAL || ''), saldo_akhir: angka(kepala.SALDO_AKHIR || ''), baris, lewat, terpotong: j.stop_reason === 'max_tokens' });
  } catch (e) {
    return json({ ok: false, pesan: 'Gagal membaca mutasi: ' + String((e as Error)?.message || e).slice(0, 200) });
  }
});
