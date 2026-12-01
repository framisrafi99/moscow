-- 1 Des 2026 (SQL 241): kuota cuti tahunan staf (12 hari per tahun, mulai 2027).
-- Hari cuti dihitung dari hari kerja masing-masing staf (absen_staf.hari_kerja, ISO 1=Senin .. 7=Minggu) di antara tanggal mulai-selesai.
-- Tahun tanpa baris kuota: tahun >= 2027 otomatis 12 hari, tahun sebelumnya tidak dibatasi (tidak tampil).
-- Pengajuan cuti yang melebihi sisa ditolak (ajukan staf, catat manajemen, setujui manajemen).

create table if not exists public.absen_cuti_kuota (
  staf_id bigint not null references public.absen_staf(id), tahun int not null, hari numeric not null default 12,
  oleh text, diubah timestamptz not null default now(), primary key (staf_id, tahun)
);
alter table public.absen_cuti_kuota enable row level security;

create or replace function public._cuti_kuota(p_staf bigint, p_tahun int) returns numeric
language sql stable security definer set search_path to 'public' as $$
  select coalesce((select hari from absen_cuti_kuota where staf_id = p_staf and tahun = p_tahun), case when p_tahun >= 2027 then 12 end);
$$;

create or replace function public._cuti_hari(p_staf bigint, p_mulai date, p_selesai date, p_tahun int) returns int
language sql stable security definer set search_path to 'public' as $$
  select count(*)::int from generate_series(greatest(p_mulai, make_date(p_tahun, 1, 1)), least(p_selesai, make_date(p_tahun, 12, 31)), interval '1 day') d
   where extract(isodow from d)::int = any (coalesce((select hari_kerja from absen_staf where id = p_staf), array[1,2,3,4,5,6]));
$$;

create or replace function public._cuti_ringkas(p_staf bigint, p_tahun int, p_abaikan bigint default null) returns jsonb
language sql stable security definer set search_path to 'public' as $$
  with z as (select status, public._cuti_hari(staf_id, mulai, selesai, p_tahun) h from absen_izin
              where staf_id = p_staf and jenis = 'cuti' and status in ('menunggu', 'disetujui')
                and mulai <= make_date(p_tahun, 12, 31) and selesai >= make_date(p_tahun, 1, 1) and id is distinct from p_abaikan)
  select jsonb_build_object('tahun', p_tahun, 'kuota', public._cuti_kuota(p_staf, p_tahun),
    'terpakai', coalesce((select sum(h) from z where status = 'disetujui'), 0),
    'menunggu', coalesce((select sum(h) from z where status = 'menunggu'), 0),
    'sisa', public._cuti_kuota(p_staf, p_tahun) - coalesce((select sum(h) from z), 0));
$$;

-- Teks penolakan kalau cuti baru melebihi sisa; null kalau boleh.
create or replace function public._cuti_cek(p_staf bigint, p_mulai date, p_selesai date, p_abaikan bigint default null) returns text
language plpgsql stable security definer set search_path to 'public' as $$
declare t int; r jsonb; h int;
begin
  for t in select generate_series(extract(year from p_mulai)::int, extract(year from p_selesai)::int) loop
    r := public._cuti_ringkas(p_staf, t, p_abaikan);
    if r ->> 'kuota' is null then continue; end if;
    h := public._cuti_hari(p_staf, p_mulai, p_selesai, t);
    if h > (r ->> 'sisa')::numeric then
      return 'Sisa cuti ' || t || ' tinggal ' || greatest((r ->> 'sisa')::numeric, 0) || ' hari, sedangkan pengajuan ini ' || h || ' hari kerja'
        || case when (r ->> 'menunggu')::numeric > 0 then ' (termasuk ' || (r ->> 'menunggu') || ' hari yang masih menunggu persetujuan)' else '' end || '.';
    end if;
  end loop;
  return null;
end $$;

create or replace function public.absen_cuti_saya() returns jsonb
language plpgsql stable security definer set search_path to 'public' as $$
declare s public.absen_staf; th int := extract(year from public.absen_hari_ini())::int; out jsonb := '[]'; t int; r jsonb;
begin
  s := public.absen_staf_saya();
  if s.id is null then return jsonb_build_object('ok', false, 'pesan', 'Akun ini belum terdaftar untuk absensi.'); end if;
  foreach t in array array[th, th + 1] loop
    r := public._cuti_ringkas(s.id, t);
    if r ->> 'kuota' is not null then out := out || r; end if;
  end loop;
  return jsonb_build_object('ok', true, 'tahun', out);
end $$;

create or replace function public.absen_cuti_daftar(p_tahun int) returns jsonb
language plpgsql stable security definer set search_path to 'public' as $$
begin
  if not public.absen_kelola() then return jsonb_build_object('ok', false, 'pesan', 'Khusus manajemen Moscow Supplies.'); end if;
  return jsonb_build_object('ok', true, 'tahun', p_tahun, 'rows', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'n', s.nama) || public._cuti_ringkas(s.id, p_tahun) order by s.nama), '[]')
    from absen_staf s where s.aktif));
end $$;

create or replace function public.absen_cuti_kuota_atur(p_staf bigint, p_tahun int, p_hari numeric) returns jsonb
language plpgsql security definer set search_path to 'public' as $$
begin
  if not public.absen_kelola() then return jsonb_build_object('ok', false, 'pesan', 'Khusus manajemen Moscow Supplies.'); end if;
  if p_tahun < 2026 or p_tahun > 2100 or p_hari is null or p_hari < 0 or p_hari > 60 then return jsonb_build_object('ok', false, 'pesan', 'Kuota harus 0 sampai 60 hari.'); end if;
  insert into absen_cuti_kuota (staf_id, tahun, hari, oleh) values (p_staf, p_tahun, p_hari, auth.email())
  on conflict (staf_id, tahun) do update set hari = excluded.hari, oleh = excluded.oleh, diubah = now();
  return jsonb_build_object('ok', true, 'pesan', 'Kuota cuti ' || p_tahun || ' diubah menjadi ' || p_hari || ' hari.');
end $$;

grant execute on function public.absen_cuti_saya() to authenticated;
grant execute on function public.absen_cuti_daftar(int) to authenticated;
grant execute on function public.absen_cuti_kuota_atur(bigint, int, numeric) to authenticated;

-- Kuota 2027 untuk semua staf aktif di Absensi.
insert into public.absen_cuti_kuota (staf_id, tahun, hari, oleh)
select id, 2027, 12, 'manajemen Moscow Supplies' from public.absen_staf where aktif
on conflict (staf_id, tahun) do nothing;
-- Pemeriksaan kuota dipasang di absen_izin_ajukan, absen_izin_catat, absen_izin_putus (ditambal dengan pg_get_functiondef + replace).
