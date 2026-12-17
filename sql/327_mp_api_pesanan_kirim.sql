-- 327: keterangan kirim per pesanan (cara bayar, COD, kota tujuan, ekspedisi) untuk menganalisis gagal kirim.
--      Diisi fungsi tiktok-kirim (hanya baca). Nama, telepon, dan alamat pembeli TIDAK disimpan.
create table if not exists public.mp_api_pesanan_kirim (
  platform text not null,
  no_pesanan text not null,
  cod boolean,
  cara_bayar text,
  provinsi text,
  kota text,
  ekspedisi text,
  layanan text,
  ditarik timestamptz not null default now(),
  primary key (platform, no_pesanan)
);
alter table public.mp_api_pesanan_kirim enable row level security;
drop policy if exists mp_api_pesanan_kirim_baca on public.mp_api_pesanan_kirim;
create policy mp_api_pesanan_kirim_baca on public.mp_api_pesanan_kirim for select to authenticated using (public.peran_saya() in ('manajemen', 'kendali_bisnis'));
