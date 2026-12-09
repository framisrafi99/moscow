-- 275: penyimpanan izin API marketplace (mulai dari TikTok Shop / Tokopedia).
-- Dipasang 9 Des 2026 lewat migrasi Supabase (nama migrasi di Supabase: 274_mp_api_token; di repo diberi nomor 275 karena 274 sudah dipakai file lain).
--
-- Semua tabel di sini hanya boleh dibaca server (service_role):
-- RLS aktif tanpa policy, dan hak akses anon/authenticated dicabut.
--
-- Catatan: repo ini publik, jadi isi tabel mp_api_atur (app key, service id,
-- dan kunci pembuka tautan "hubungkan toko") TIDAK ditulis di file ini.
-- Baris-baris itu diisi langsung di database. App secret TikTok disimpan
-- sebagai rahasia Edge Function (TIKTOK_APP_SECRET), bukan di tabel.

create table if not exists public.mp_api_atur (
  kunci text primary key,
  nilai text not null,
  diperbarui timestamptz not null default now()
);

create table if not exists public.mp_api_state (
  state text primary key,
  platform text not null,
  dibuat timestamptz not null default now(),
  dipakai timestamptz
);

create table if not exists public.mp_api_token (
  platform text not null,
  open_id text not null,
  nama_toko text,
  wilayah text,
  jenis_pengguna int,
  access_token text not null,
  access_habis timestamptz,
  refresh_token text,
  refresh_habis timestamptz,
  izin text[] not null default '{}',
  aktif boolean not null default true,
  terhubung timestamptz not null default now(),
  diperbarui timestamptz not null default now(),
  primary key (platform, open_id)
);

create table if not exists public.mp_api_log (
  id bigint generated always as identity primary key,
  waktu timestamptz not null default now(),
  platform text not null,
  kejadian text not null,
  berhasil boolean not null,
  rincian text
);

alter table public.mp_api_atur enable row level security;
alter table public.mp_api_state enable row level security;
alter table public.mp_api_token enable row level security;
alter table public.mp_api_log enable row level security;

revoke all on public.mp_api_atur, public.mp_api_state, public.mp_api_token, public.mp_api_log
  from anon, authenticated;

-- Baris setelan yang harus ada di mp_api_atur (diisi langsung di database):
--   tiktok_app_key       app key aplikasi "Moscow Supplies Master Data"
--   tiktok_service_id    service id aplikasi yang sama
--   tiktok_mulai_kunci   kunci acak 64 karakter untuk tautan "hubungkan toko"
