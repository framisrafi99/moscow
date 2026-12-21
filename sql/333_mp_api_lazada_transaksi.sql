-- 333: transaksi keuangan Lazada dari API (diganti per rentang tanggal oleh fungsi lazada-dana).
create table if not exists public.mp_api_lazada_transaksi (
  id bigserial primary key,
  tanggal date not null,
  no_pesanan text,
  no_item text,
  jenis text,
  nama_biaya text,
  jumlah numeric,
  status_bayar text,
  status_item text,
  pernyataan text,
  keterangan text,
  ditarik timestamptz not null default now()
);
create index if not exists mp_api_lazada_transaksi_tgl on public.mp_api_lazada_transaksi (tanggal);
create index if not exists mp_api_lazada_transaksi_psn on public.mp_api_lazada_transaksi (no_pesanan);
alter table public.mp_api_lazada_transaksi enable row level security;
drop policy if exists mp_api_lazada_transaksi_baca on public.mp_api_lazada_transaksi;
create policy mp_api_lazada_transaksi_baca on public.mp_api_lazada_transaksi for select to authenticated using (public.peran_saya() in ('manajemen', 'kendali_bisnis'));

create or replace function public._mp_lazada_transaksi_ganti(p_dari date, p_sampai date, p_baris jsonb)
returns integer language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare n integer;
begin
  perform pg_advisory_xact_lock(hashtext('mp|lazada_transaksi'));
  delete from mp_api_lazada_transaksi where tanggal between p_dari and p_sampai;
  insert into mp_api_lazada_transaksi (tanggal, no_pesanan, no_item, jenis, nama_biaya, jumlah, status_bayar, status_item, pernyataan, keterangan)
  select (e ->> 'tanggal')::date, nullif(e ->> 'no_pesanan', ''), nullif(e ->> 'no_item', ''), e ->> 'jenis', e ->> 'nama_biaya', (e ->> 'jumlah')::numeric,
         e ->> 'status_bayar', e ->> 'status_item', e ->> 'pernyataan', left(e ->> 'keterangan', 200)
    from jsonb_array_elements(p_baris) e
   where (e ->> 'tanggal')::date between p_dari and p_sampai;
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public._mp_lazada_transaksi_ganti(date, date, jsonb) from public, anon, authenticated;
grant execute on function public._mp_lazada_transaksi_ganti(date, date, jsonb) to service_role;
