-- 17 Des 2026: jenis baris retur (retur / pembatalan).
alter table public.mp_api_retur add column if not exists jenis text not null default 'retur';
