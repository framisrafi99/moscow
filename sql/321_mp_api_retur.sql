-- 17 Des 2026: retur marketplace Official dibaca langsung dari API (baca saja), lengkap dengan nilai dan alasan.
create table if not exists public.mp_api_retur (
  platform text not null,
  no_retur text not null,
  no_pesanan text,
  status text,
  alasan text,
  nilai_refund numeric,
  waktu_dibuat timestamptz,
  waktu_ubah timestamptz,
  barang jsonb,
  ditarik timestamptz not null default now(),
  primary key (platform, no_retur)
);
alter table public.mp_api_retur enable row level security;
drop policy if exists mp_api_retur_baca on public.mp_api_retur;
create policy mp_api_retur_baca on public.mp_api_retur for select to authenticated using (public.peran_saya() in ('manajemen', 'kendali_bisnis'));
create index if not exists mp_api_retur_pesanan on public.mp_api_retur (no_pesanan);
