-- 331: transaksi dompet marketplace (isi saldo iklan, kompensasi, penyesuaian, penarikan) + waktu dana dilepas per pesanan.
alter table public.mp_api_dana_pesanan add column if not exists waktu_cair timestamptz;
alter table public.mp_api_dana_pesanan alter column statement_id drop not null;
create index if not exists mp_api_dana_pesanan_cair on public.mp_api_dana_pesanan (platform, waktu_cair);
create table if not exists public.mp_api_dompet (
  platform text not null,
  id text not null,
  waktu timestamptz,
  jenis text,
  status text,
  jumlah numeric,
  saldo numeric,
  no_pesanan text,
  keterangan text,
  ditarik timestamptz not null default now(),
  primary key (platform, id)
);
create index if not exists mp_api_dompet_waktu on public.mp_api_dompet (platform, waktu);
alter table public.mp_api_dompet enable row level security;
drop policy if exists mp_api_dompet_baca on public.mp_api_dompet;
create policy mp_api_dompet_baca on public.mp_api_dompet for select to authenticated using (public.peran_saya() in ('manajemen', 'kendali_bisnis'));
