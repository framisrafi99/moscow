-- 329: dana cair marketplace dari API (hanya baca). Mulai dari Tokopedia/TikTok Shop.
--  mp_api_dana          : satu baris per statement (pencairan harian / potongan iklan)
--  mp_api_dana_pesanan  : satu baris per transaksi di statement (biasanya per pesanan), dengan rincian biaya yang tidak nol
--  mp_api_penarikan     : penarikan saldo ke rekening (hanya 4 digit akhir rekening)
create table if not exists public.mp_api_dana (
  platform text not null,
  id text not null,
  waktu timestamptz,
  status text,
  cair numeric,
  pendapatan numeric,
  biaya numeric,
  ongkir numeric,
  penyesuaian numeric,
  penjualan_bersih numeric,
  bayar_id text,
  waktu_bayar timestamptz,
  jumlah_transaksi integer,
  transaksi_lengkap boolean not null default false,
  ditarik timestamptz not null default now(),
  primary key (platform, id)
);
create table if not exists public.mp_api_dana_pesanan (
  platform text not null,
  id text not null,
  statement_id text not null,
  no_pesanan text,
  jenis text,
  waktu_pesanan timestamptz,
  cair numeric,
  pendapatan numeric,
  biaya numeric,
  ongkir numeric,
  penyesuaian numeric,
  harga_produk numeric,
  pengembalian numeric,
  diskon_penjual numeric,
  rincian jsonb,
  ditarik timestamptz not null default now(),
  primary key (platform, id)
);
create index if not exists mp_api_dana_pesanan_no on public.mp_api_dana_pesanan (platform, no_pesanan);
create index if not exists mp_api_dana_pesanan_st on public.mp_api_dana_pesanan (platform, statement_id);
create table if not exists public.mp_api_penarikan (
  platform text not null,
  id text not null,
  waktu timestamptz,
  jenis text,
  status text,
  jumlah numeric,
  rek4 text,
  ditarik timestamptz not null default now(),
  primary key (platform, id)
);
alter table public.mp_api_dana enable row level security;
alter table public.mp_api_dana_pesanan enable row level security;
alter table public.mp_api_penarikan enable row level security;
drop policy if exists mp_api_dana_baca on public.mp_api_dana;
create policy mp_api_dana_baca on public.mp_api_dana for select to authenticated using (public.peran_saya() in ('manajemen', 'kendali_bisnis'));
drop policy if exists mp_api_dana_pesanan_baca on public.mp_api_dana_pesanan;
create policy mp_api_dana_pesanan_baca on public.mp_api_dana_pesanan for select to authenticated using (public.peran_saya() in ('manajemen', 'kendali_bisnis'));
drop policy if exists mp_api_penarikan_baca on public.mp_api_penarikan;
create policy mp_api_penarikan_baca on public.mp_api_penarikan for select to authenticated using (public.peran_saya() in ('manajemen', 'kendali_bisnis'));
