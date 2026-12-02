-- 257 (2 Des 2026): form konsultan pajak (konsultan.html).
-- Peran baru 'konsultan_pajak': hanya melihat & mengunduh, dan hanya bulan yang sudah ditandai FINAL oleh manajemen.
-- Isi: laporan bulanan (laporan_final), omzet berjalan & batas PKP, payroll untuk PPh 21, dokumen pendukung (bucket 'konsultan').

-- 1) Peran
alter table public.pengguna drop constraint if exists pengguna_peran_check;
alter table public.pengguna add constraint pengguna_peran_check check (peran = any (array['gudang','payroll','toko','produksi','staf','manajemen','kendali_bisnis',
  'purchasing_shopeepay','bahan_baku','accounting','kreatif_manager','kreatif','konsultan_pajak'])) not valid;

-- 2) PPh 22 yang dipotong marketplace (dari laporan penghasilan Seller Centre)
create table if not exists public.pajak_pph22 (bulan text not null, platform text not null, jumlah numeric not null default 0, sumber text,
  primary key (bulan, platform));
alter table public.pajak_pph22 enable row level security;
insert into public.pajak_pph22 (bulan, platform, jumlah, sumber) values
  ('2026-08', 'Shopee', 52317, 'Laporan Penghasilan Shopee Agustus 2026'),
  ('2026-10', 'Shopee', 1413316, 'Laporan Penghasilan Shopee Oktober 2026'),
  ('2026-11', 'Shopee', 1921786, 'Laporan Penghasilan Shopee November 2026'),
  ('2026-10', 'Lazada', 3294, 'Income Overview Lazada Oktober 2026')
on conflict (bulan, platform) do update set jumlah = excluded.jumlah, sumber = excluded.sumber;

-- 3) Dokumen pendukung
create table if not exists public.konsultan_dokumen (id bigserial primary key, bulan text, judul text not null, path text not null unique,
  ukuran bigint, jenis text, oleh text, waktu timestamptz not null default now());
alter table public.konsultan_dokumen enable row level security;
insert into storage.buckets (id, name, public, file_size_limit) values ('konsultan', 'konsultan', false, 26214400) on conflict (id) do nothing;
drop policy if exists konsultan_lihat on storage.objects;
create policy konsultan_lihat on storage.objects for select to authenticated
  using (bucket_id = 'konsultan' and (select public.peran_saya()) = any (array['manajemen', 'konsultan_pajak']));
drop policy if exists konsultan_unggah on storage.objects;
create policy konsultan_unggah on storage.objects for insert to authenticated
  with check (bucket_id = 'konsultan' and (select public.peran_saya()) = 'manajemen');
drop policy if exists konsultan_hapus on storage.objects;
create policy konsultan_hapus on storage.objects for delete to authenticated
  using (bucket_id = 'konsultan' and (select public.peran_saya()) = 'manajemen');

-- 4) Akses
create or replace function public._konsultan_boleh() returns boolean language sql stable security definer set search_path to 'public' as
$$ select public._boleh_peran(array['manajemen', 'konsultan_pajak']) $$;

-- Bulan FINAL yang boleh dilihat
create or replace function public.konsultan_bulan() returns jsonb language plpgsql stable security definer set search_path to 'public' as $f$
begin
  if not public._konsultan_boleh() then return jsonb_build_object('ok', false, 'pesan', 'Akses ditolak.'); end if;
  return jsonb_build_object('ok', true, 'peran', public.peran_saya(), 'bulan',
    (select coalesce(jsonb_agg(bulan order by bulan desc), '[]'::jsonb) from public.laporan_final where aktif));
end $f$;

-- Laporan bulanan lengkap (hanya FINAL)
create or replace function public.konsultan_laporan(p_bulan text) returns jsonb language plpgsql stable security definer set search_path to 'public' as $f$
declare b text; r record;
begin
  if not public._konsultan_boleh() then return jsonb_build_object('ok', false, 'pesan', 'Akses ditolak.'); end if;
  b := coalesce(nullif(p_bulan, ''), (select max(bulan) from public.laporan_final where aktif));
  select * into r from public.laporan_final where bulan = b and aktif;
  if not found then return jsonb_build_object('ok', false, 'pesan', 'Laporan bulan ini belum final.'); end if;
  return jsonb_build_object('ok', true, 'bulan', b, 'waktu', to_char(r.waktu at time zone 'Asia/Makassar', 'DD/MM/YYYY HH24:MI'), 'data', r.data,
    'bulanAda', (select jsonb_agg(bulan order by bulan desc) from public.laporan_final where aktif));
end $f$;

-- Omzet per bulan per saluran tahun berjalan: Jan–Sep 2026 dari kajian rekening koran, bulan FINAL dari laporan final.
create or replace function public.konsultan_omzet(p_tahun int) returns jsonb language plpgsql stable security definer set search_path to 'public' as $f$
declare hasil jsonb;
begin
  if not public._konsultan_boleh() then return jsonb_build_object('ok', false, 'pesan', 'Akses ditolak.'); end if;
  with kaj as (
    select x->>'b' bulan,
      sum(case when e->>0 = 'Shopee' then (e->>1)::numeric else 0 end) shopee,
      sum(case when e->>0 ilike 'Tokopedia%' then (e->>1)::numeric else 0 end) tokped,
      sum(case when e->>0 = 'Lazada' then (e->>1)::numeric else 0 end) lazada,
      sum(case when e->>0 ilike 'Consignment%' then (e->>1)::numeric else 0 end) consignment,
      sum(case when e->>0 ilike 'Toko offline%' then (e->>1)::numeric else 0 end) toko,
      sum(case when e->>0 ilike 'Reseller%' then (e->>1)::numeric else 0 end) reseller
    from public.laporan_laba, jsonb_array_elements(isi->'bulan') x, jsonb_array_elements(x->'pend') e
    where x->>'b' < '2026-10' and left(x->>'b', 4) = p_tahun::text group by 1),
  fin as (
    select f.bulan,
      (select coalesce(sum((o->>'v')::numeric), 0) from jsonb_array_elements(f.data->'omzet'->'official') o where o->>'pf' = 'Shopee') shopee,
      (select coalesce(sum((o->>'v')::numeric), 0) from jsonb_array_elements(f.data->'omzet'->'official') o where o->>'pf' = 'Tokopedia') tokped,
      (select coalesce(sum((o->>'v')::numeric), 0) from jsonb_array_elements(f.data->'omzet'->'official') o where o->>'pf' = 'Lazada') lazada,
      (select coalesce(sum((o->>'bersih')::numeric), 0) from jsonb_array_elements(f.data->'omzet'->'toko') o where o->>'toko' ilike 'Consignment%') consignment,
      (select coalesce(sum((o->>'bersih')::numeric), 0) from jsonb_array_elements(f.data->'omzet'->'toko') o where o->>'toko' = 'Toko Offline') toko,
      (select coalesce(sum((o->>'v')::numeric), 0) from jsonb_array_elements(f.data->'omzet'->'reseller') o) reseller
    from public.laporan_final f where f.aktif and left(f.bulan, 4) = p_tahun::text),
  semua as (select bulan, 'kajian' sumber, shopee, tokped, lazada, consignment, toko, reseller from kaj
            union all select bulan, 'final', shopee, tokped, lazada, consignment, toko, reseller from fin)
  select coalesce(jsonb_agg(jsonb_build_object('bulan', s.bulan, 'sumber', s.sumber, 'shopee', s.shopee, 'tokped', s.tokped, 'lazada', s.lazada,
      'consignment', s.consignment, 'toko', s.toko, 'reseller', s.reseller,
      'pph22', (select coalesce(sum(p.jumlah), 0) from public.pajak_pph22 p where p.bulan = s.bulan)) order by s.bulan), '[]'::jsonb)
  into hasil from semua s;
  return jsonb_build_object('ok', true, 'tahun', p_tahun, 'batas', 4800000000, 'rows', hasil);
end $f$;

-- Payroll untuk PPh 21 (dari laporan FINAL, angka sama dengan yang dibekukan)
create or replace function public.konsultan_gaji(p_bulan text) returns jsonb language plpgsql stable security definer set search_path to 'public' as $f$
declare r record;
begin
  if not public._konsultan_boleh() then return jsonb_build_object('ok', false, 'pesan', 'Akses ditolak.'); end if;
  select * into r from public.laporan_final where bulan = p_bulan and aktif;
  if not found then return jsonb_build_object('ok', false, 'pesan', 'Laporan bulan ini belum final.'); end if;
  return jsonb_build_object('ok', true, 'bulan', p_bulan, 'rows', coalesce(r.data->'gaji', '[]'::jsonb));
end $f$;

-- Dokumen
create or replace function public.konsultan_dokumen_daftar() returns jsonb language plpgsql stable security definer set search_path to 'public' as $f$
begin
  if not public._konsultan_boleh() then return jsonb_build_object('ok', false, 'pesan', 'Akses ditolak.'); end if;
  return jsonb_build_object('ok', true, 'rows', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'bulan', bulan, 'judul', judul, 'path', path,
    'ukuran', ukuran, 'jenis', jenis, 'waktu', to_char(waktu at time zone 'Asia/Makassar', 'DD/MM/YYYY HH24:MI')) order by bulan desc nulls last, waktu desc), '[]'::jsonb)
    from public.konsultan_dokumen));
end $f$;
create or replace function public.konsultan_dokumen_catat(p_bulan text, p_judul text, p_path text, p_ukuran bigint, p_jenis text) returns jsonb
language plpgsql security definer set search_path to 'public' as $f$
begin
  if public.peran_saya() is distinct from 'manajemen' then return jsonb_build_object('ok', false, 'pesan', 'Hanya manajemen yang bisa mengunggah.'); end if;
  if coalesce(btrim(p_judul), '') = '' or coalesce(p_path, '') = '' then return jsonb_build_object('ok', false, 'pesan', 'Judul dokumen wajib diisi.'); end if;
  insert into public.konsultan_dokumen (bulan, judul, path, ukuran, jenis, oleh) values (nullif(p_bulan, ''), btrim(p_judul), p_path, p_ukuran, p_jenis, 'manajemen Moscow Supplies')
  on conflict (path) do nothing;
  return jsonb_build_object('ok', true);
end $f$;
create or replace function public.konsultan_dokumen_hapus(p_id bigint) returns jsonb language plpgsql security definer set search_path to 'public' as $f$
declare v_path text;
begin
  if public.peran_saya() is distinct from 'manajemen' then return jsonb_build_object('ok', false, 'pesan', 'Hanya manajemen yang bisa menghapus.'); end if;
  delete from public.konsultan_dokumen where id = p_id returning path into v_path;
  return jsonb_build_object('ok', true, 'path', v_path);
end $f$;

revoke all on function public.konsultan_bulan(), public.konsultan_laporan(text), public.konsultan_omzet(int), public.konsultan_gaji(text),
  public.konsultan_dokumen_daftar(), public.konsultan_dokumen_catat(text, text, text, bigint, text), public.konsultan_dokumen_hapus(bigint) from public, anon;
grant execute on function public.konsultan_bulan(), public.konsultan_laporan(text), public.konsultan_omzet(int), public.konsultan_gaji(text),
  public.konsultan_dokumen_daftar(), public.konsultan_dokumen_catat(text, text, text, bigint, text), public.konsultan_dokumen_hapus(bigint) to authenticated;
