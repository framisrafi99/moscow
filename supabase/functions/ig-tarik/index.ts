// =====================================================================
// Edge Function "ig-tarik" — ambil data Instagram @moscowpaint untuk KPI Media Sosial (sql/369).
//   * Profil: username, followers.
//   * Postingan 90 hari terakhir: shortcode, jenis, waktu tayang, likes, komentar, views (insights).
//   * Token diperpanjang otomatis bila sisa masa berlaku < 15 hari (token Instagram Login berlaku 60 hari).
// Hasil disimpan lewat rpc ig_simpan_hasil (mengisi views konten, followers harian, followers baru bulanan).
// Token dibaca dari tabel ig_sambungan dengan kunci server; tidak pernah dikirim ke aplikasi.
// Dipanggil pg_cron "ig-tarik" / tombol aplikasi dengan header x-moscow-robot-kunci. Verify JWT dimatikan.
// =====================================================================
import { createClient } from 'npm:@supabase/supabase-js@2';

// Dua jenis token: system user portofolio (EAA..., host graph.facebook.com) atau Instagram Login (IG..., host graph.instagram.com).
// Aplikasi Meta baru (Des 2026) hanya mendapat jenis pertama.
const FB = 'https://graph.facebook.com/v25.0', IG_HOST = 'https://graph.instagram.com';
const AKUN = 'moscowpaint';
let IG = FB;
const HARI_MEDIA = 90;
function kunciServer(): string {
  const satu = Deno.env.get('SUPABASE_SECRET_KEY');
  if (satu) return satu;
  try { const b = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') || '{}'); const k = b.default || Object.values(b)[0]; if (k) return String(k); } catch (_) { /* lanjut */ }
  return Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
}
const sb = createClient(Deno.env.get('SUPABASE_URL')!, kunciServer(), { auth: { persistSession: false } });
function json(o: unknown, status = 200) { return new Response(JSON.stringify(o), { status, headers: { 'Content-Type': 'application/json' } }); }

let TOKEN = '';
// Pesan galat tanpa token.
function bersih(s: string) { return TOKEN ? s.split(TOKEN).join('***') : s; }

// deno-lint-ignore no-explicit-any
async function ambil(path: string, q: Record<string, string> = {}): Promise<any> {
  const u = new URL(path.startsWith('http') ? path : IG + path);
  if (!path.startsWith('http')) { for (const k in q) u.searchParams.set(k, q[k]); u.searchParams.set('access_token', TOKEN); }
  const r = await fetch(u, { signal: AbortSignal.timeout(20000) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok || d.error) {
    const e = d.error || {};
    const kode = e.code === 190 ? 'Token kedaluwarsa atau dicabut. Buat token baru lalu simpan ulang.' : '';
    throw new Error(kode || bersih('Instagram ' + r.status + ': ' + (e.message || 'galat tidak dikenal')));
  }
  return d;
}

function shortcodeDari(link: string) { const m = String(link || '').match(/\/(?:reels?|p|tv)\/([A-Za-z0-9_-]+)/); return m ? m[1] : null; }

// deno-lint-ignore no-explicit-any
async function viewsDari(id: string, metrik = 'views'): Promise<number | null> {
  try {
    const d = await ambil('/' + id + '/insights', { metric: metrik });
    // deno-lint-ignore no-explicit-any
    const m = (d.data || []).find((x: any) => x.name === metrik);
    const v = m && (m.values ? m.values[0]?.value : m.total_value?.value);
    return typeof v === 'number' ? v : null;
  } catch (_) { return null; } // sebagian jenis postingan tidak punya insights views
}

// Id akun Instagram @moscowpaint dari aset yang ditugaskan ke system user (langsung, atau lewat Page).
async function cariAkun(): Promise<string> {
  // deno-lint-ignore no-explicit-any
  const ada: any[] = [];
  let galat = '';
  try { ada.push(...((await ambil('/me/assigned_instagram_accounts', { fields: 'id,username', limit: '50' })).data || [])); } catch (e) { galat = String((e as Error)?.message || e); }
  if (!ada.some((x) => x.username === AKUN)) {
    try {
      const d = await ambil('/me/accounts', { fields: 'instagram_business_account{id,username}', limit: '50' });
      // deno-lint-ignore no-explicit-any
      (d.data || []).forEach((x: any) => { if (x.instagram_business_account) ada.push(x.instagram_business_account); });
    } catch (e) { galat = galat || String((e as Error)?.message || e); }
  }
  const x = ada.find((y) => y.username === AKUN);
  if (!x) throw new Error('Akun @' + AKUN + ' belum terbaca oleh token ini. Tugaskan akun Instagram dan Page-nya ke system user.' + (galat ? ' (' + galat + ')' : ''));
  return String(x.id);
}

async function tarik() {
  const s = await sb.from('ig_sambungan').select('token,token_disimpan,token_berlaku_sampai').eq('id', 1).maybeSingle();
  if (s.error) throw new Error(s.error.message);
  if (!s.data || !s.data.token) return { lewat: 'belum ada token' };
  TOKEN = s.data.token;
  const lewatFb = !/^IG/.test(TOKEN);
  IG = lewatFb ? FB : IG_HOST;

  // Perpanjang token (boleh bila token sudah berumur >= 24 jam).
  let tokenBaru = '', berlaku: number | null = null;
  const sisa = s.data.token_berlaku_sampai ? new Date(s.data.token_berlaku_sampai).getTime() - Date.now() : 0;
  const umur = s.data.token_disimpan ? Date.now() - new Date(s.data.token_disimpan).getTime() : 0;
  if (!lewatFb && sisa < 15 * 864e5 && umur > 864e5) {
    try {
      const r = await ambil('/refresh_access_token', { grant_type: 'ig_refresh_token' });
      if (r.access_token) { tokenBaru = r.access_token; berlaku = Number(r.expires_in) || null; TOKEN = tokenBaru; }
    } catch (_) { /* dicoba lagi pada tarik berikutnya */ }
  }

  // Token system user: catat masa berlaku sebenarnya (0 = tidak kedaluwarsa), lalu cari akun Instagram yang ditugaskan.
  let akar = '/me';
  if (lewatFb) {
    try {
      const d = await ambil('/debug_token', { input_token: TOKEN });
      const habis = Number(d.data?.expires_at) || 0;
      await sb.from('ig_sambungan').update({ token_berlaku_sampai: habis ? new Date(habis * 1000).toISOString() : null }).eq('id', 1);
    } catch (_) { /* tidak wajib */ }
    akar = '/' + await cariAkun();
  }
  const me = await ambil(akar, { fields: lewatFb ? 'id,username,followers_count,media_count' : 'user_id,username,followers_count,media_count' });

  // deno-lint-ignore no-explicit-any
  const media: any[] = [];
  const batas = Date.now() - HARI_MEDIA * 864e5;
  let d = await ambil(akar + '/media', { fields: 'id,shortcode,permalink,media_product_type,media_type,timestamp,like_count,comments_count,caption', limit: '50' });
  for (let hal = 0; hal < 8; hal++) {
    let lewat = false;
    for (const m of d.data || []) {
      if (new Date(m.timestamp).getTime() < batas) { lewat = true; break; }
      media.push({
        id: String(m.id), shortcode: m.shortcode || shortcodeDari(m.permalink), permalink: m.permalink || null,
        jenis: m.media_product_type || null, tipe: m.media_type || null, tayang: m.timestamp,
        caption: m.caption ? String(m.caption).slice(0, 500) : null,
        likes: typeof m.like_count === 'number' ? m.like_count : null,
        komentar: typeof m.comments_count === 'number' ? m.comments_count : null, views: null,
      });
    }
    if (lewat || !d.paging || !d.paging.next) break;
    d = await ambil(d.paging.next);
  }

  // Views lewat insights, 5 sekaligus. Foto biasa (IMAGE di feed) dilewati.
  const perlu = media.filter((m) => m.tipe !== 'IMAGE' && m.tipe !== 'CAROUSEL_ALBUM');
  for (let i = 0; i < perlu.length; i += 5) {
    const grup = perlu.slice(i, i + 5);
    const hasil = await Promise.all(grup.map((m) => viewsDari(m.id)));
    grup.forEach((m, j) => { m.views = hasil[j]; });
    // total_views (termasuk iklan dan Facebook) hanya tersedia di graph.facebook.com.
    if (lewatFb) { const tot = await Promise.all(grup.map((m) => viewsDari(m.id, 'total_views'))); grup.forEach((m, j) => { m.views_total = tot[j]; }); }
  }

  return {
    ok: true,
    user: { id: String(me.user_id || me.id || ''), username: me.username || null, followers: typeof me.followers_count === 'number' ? me.followers_count : null },
    media, token_baru: tokenBaru || null, berlaku_detik: berlaku,
  };
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ ok: false }, 405);
  const tanda = req.headers.get('x-moscow-robot-kunci') || '';
  const k = tanda ? await sb.from('robot_kunci').select('kunci').eq('id', 1).maybeSingle() : null;
  if (!(k && k.data && k.data.kunci === tanda)) return json({ ok: false, pesan: 'Tidak diizinkan.' }, 403);
  // deno-lint-ignore no-explicit-any
  let p: any;
  try { p = await tarik(); } catch (e) { p = { ok: false, pesan: bersih(String((e as Error)?.message || e)).slice(0, 280) }; }
  if (p.lewat) return json({ ok: true, lewat: p.lewat });
  const r = await sb.rpc('ig_simpan_hasil', { p });
  if (r.error) return json({ ok: false, pesan: r.error.message }, 500);
  if (p.ok) {
    const t = await sb.rpc('ig_simpan_total', { p: p.media.filter((m: { views_total?: number | null }) => typeof m.views_total === 'number').map((m: { id: string; views_total: number }) => ({ id: m.id, views_total: m.views_total })) });
    if (t.error) p.pesan = 'views_total: ' + t.error.message;
  }
  return json({ ok: !!p.ok, hasil: r.data, pesan: p.pesan || null, media: p.media ? p.media.length : 0 });
});
