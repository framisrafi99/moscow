-- 411: hari libur bersama dengan rentang tanggal dan saklar (Payroll > Absensi staf > Hari libur).
-- Satu daftar dibaca oleh gaji berjalan, aplikasi Absensi, pengingat HP, lembur otomatis, dan jatah cuti.
create table public.absen_libur (
  id bigint generated always as identity primary key,
  mulai date not null, selesai date not null, ket text not null, aktif boolean not null default true,
  oleh text not null default lower(coalesce(auth.jwt() ->> 'email', 'manajemen Moscow Supplies')), dibuat timestamptz not null default now(),
  diubah_oleh text, diubah timestamptz, check (selesai >= mulai));
alter table public.absen_libur enable row level security;
revoke all on table public.absen_libur from public, anon, authenticated;

-- Keterangan libur pada satu tanggal; null = bukan hari libur bersama.
create function public._libur_umum(p_tgl date) returns text language sql stable security definer set search_path to 'public' as $f$
  select coalesce((select ket from absen_libur where aktif and p_tgl between mulai and selesai order by id limit 1),
    (select 'Tanggal merah' from gaji_atur where kunci = 'merah:' || to_char(p_tgl, 'YYYY-MM') and nilai @> to_jsonb(extract(day from p_tgl)::int)));
$f$;
revoke all on function public._libur_umum(date) from public, anon, authenticated;

-- Kalau ada bulan yang bukunya ditutup, perubahan ditolak. Gaji yang sudah diajukan/disetujui tidak ikut berubah.
create function public._libur_terapkan(p_mulai date, p_selesai date) returns text language plpgsql security definer set search_path to 'public' as $f$
declare m date := date_trunc('month', p_mulai)::date; kunci text := ''; st text;
begin
  while m <= p_selesai and m <= public.absen_hari_ini() loop
    select public._gj_status(array_agg(z.st)) into st from public._gj_log() z where z.per = to_char(m, 'YYYY-MM') and z.st <> 'Ditolak';
    if st in ('Menunggu', 'Disetujui') then kunci := kunci || case when kunci = '' then '' else ', ' end || to_char(m, 'MM/YYYY');
    else perform public._gaji_berjalan_segarkan(to_char(m, 'YYYY-MM'), null); end if;
    m := (m + interval '1 month')::date;
  end loop;
  return case when kunci = '' then '' else ' Gaji ' || kunci || ' sudah diajukan atau disetujui, jadi angkanya tidak ikut berubah.' end;
end $f$;
revoke all on function public._libur_terapkan(date, date) from public, anon, authenticated;

create function public._libur_tutup(p_mulai date, p_selesai date) returns text language sql stable security definer set search_path to 'public' as $f$
  select coalesce((select t from (select public._tb_tolak(to_char(d, 'YYYY-MM-DD')) t from generate_series(date_trunc('month', p_mulai), p_selesai, interval '1 month') d) z where t <> '' limit 1), '');
$f$;
revoke all on function public._libur_tutup(date, date) from public, anon, authenticated;

create function public.absen_libur_simpan(p_mulai date, p_selesai date, p_ket text) returns jsonb language plpgsql security definer set search_path to 'public' as $f$
declare t text;
begin
  if not public.absen_kelola() then return jsonb_build_object('ok', false, 'pesan', 'Khusus manajemen Moscow Supplies.'); end if;
  if p_mulai is null or p_selesai is null then return jsonb_build_object('ok', false, 'pesan', 'Isi tanggal mulai dan tanggal selesai.'); end if;
  if p_selesai < p_mulai then return jsonb_build_object('ok', false, 'pesan', 'Tanggal selesai tidak boleh sebelum tanggal mulai.'); end if;
  if p_selesai - p_mulai > 30 then return jsonb_build_object('ok', false, 'pesan', 'Satu libur paling lama 31 hari. Cek lagi tanggalnya.'); end if;
  if p_selesai > public.absen_hari_ini() + 400 then return jsonb_build_object('ok', false, 'pesan', 'Tanggalnya terlalu jauh. Cek lagi tahunnya.'); end if;
  if length(btrim(coalesce(p_ket, ''))) < 3 then return jsonb_build_object('ok', false, 'pesan', 'Tulis nama liburnya, mis. Nyepi.'); end if;
  t := public._libur_tutup(p_mulai, p_selesai); if t <> '' then return jsonb_build_object('ok', false, 'pesan', t); end if;
  perform pg_advisory_xact_lock(hashtext('absen_libur'));
  if exists (select 1 from absen_libur where aktif and mulai <= p_selesai and selesai >= p_mulai) then
    return jsonb_build_object('ok', false, 'pesan', 'Sudah ada libur yang menyala di tanggal itu. Matikan dulu yang lama kalau mau diganti.'); end if;
  insert into absen_libur (mulai, selesai, ket) values (p_mulai, p_selesai, left(btrim(p_ket), 80));
  insert into absen_log (aksi, isi) values ('libur', jsonb_build_object('mulai', p_mulai, 'selesai', p_selesai, 'ket', left(btrim(p_ket), 80), 'aktif', true));
  return jsonb_build_object('ok', true, 'pesan', public._libur_terapkan(p_mulai, p_selesai));
end $f$;

create function public.absen_libur_saklar(p_id bigint, p_aktif boolean) returns jsonb language plpgsql security definer set search_path to 'public' as $f$
declare x public.absen_libur; t text;
begin
  if not public.absen_kelola() then return jsonb_build_object('ok', false, 'pesan', 'Khusus manajemen Moscow Supplies.'); end if;
  perform pg_advisory_xact_lock(hashtext('absen_libur'));
  select * into x from absen_libur where id = p_id for update;
  if x.id is null or p_aktif is null then return jsonb_build_object('ok', false, 'pesan', 'Libur tidak ditemukan. Muat ulang halaman.'); end if;
  if x.aktif = p_aktif then return jsonb_build_object('ok', true, 'pesan', ''); end if;
  t := public._libur_tutup(x.mulai, x.selesai); if t <> '' then return jsonb_build_object('ok', false, 'pesan', t); end if;
  if p_aktif and exists (select 1 from absen_libur where aktif and id <> x.id and mulai <= x.selesai and selesai >= x.mulai) then
    return jsonb_build_object('ok', false, 'pesan', 'Sudah ada libur lain yang menyala di tanggal itu.'); end if;
  update absen_libur set aktif = p_aktif, diubah = now(), diubah_oleh = lower(coalesce(auth.jwt() ->> 'email', '')) where id = x.id;
  insert into absen_log (aksi, isi) values ('libur', jsonb_build_object('mulai', x.mulai, 'selesai', x.selesai, 'ket', x.ket, 'aktif', p_aktif));
  return jsonb_build_object('ok', true, 'pesan', public._libur_terapkan(x.mulai, x.selesai));
end $f$;

create function public.absen_libur_hapus(p_id bigint) returns jsonb language plpgsql security definer set search_path to 'public' as $f$
declare x public.absen_libur;
begin
  if not public.absen_kelola() then return jsonb_build_object('ok', false, 'pesan', 'Khusus manajemen Moscow Supplies.'); end if;
  delete from absen_libur where id = p_id and not aktif returning * into x;
  if x.id is null then return jsonb_build_object('ok', false, 'pesan', 'Matikan dulu saklarnya, baru bisa dihapus.'); end if;
  insert into absen_log (aksi, isi) values ('libur_hapus', jsonb_build_object('mulai', x.mulai, 'selesai', x.selesai, 'ket', x.ket));
  return jsonb_build_object('ok', true, 'pesan', '');
end $f$;
revoke all on function public.absen_libur_simpan(date, date, text), public.absen_libur_saklar(bigint, boolean), public.absen_libur_hapus(bigint) from public, anon;
grant execute on function public.absen_libur_simpan(date, date, text), public.absen_libur_saklar(bigint, boolean), public.absen_libur_hapus(bigint) to authenticated;

-- Fungsi lama: hanya bagian liburnya yang diganti (sekali jalan). Hasil gaji Desember dan Januari harus sama sebelum dan sesudah.
do $do$
declare r record; a text; b text; d1 jsonb; j1 jsonb; d2 jsonb; j2 jsonb;
begin
  select jsonb_agg(s) into d1 from public._gaji_absen_stat('2026-12', null) s; select jsonb_agg(s) into j1 from public._gaji_absen_stat('2027-01', null) s;
  for r in select * from (values
    ('_gaji_absen_stat(text,text)', $q$merah := coalesce(merah, '{}');$q$, $q$merah := coalesce(merah, '{}') || array(select extract(day from g)::int from absen_libur x cross join lateral generate_series(greatest(x.mulai, a), least(x.selesai, b - 1), interval '1 day') g where x.aktif);   -- SQL 411$q$),
    ('_lembur_oto_menit(bigint,date)', $q$and not exists (select 1 from gaji_atur g where g.kunci = 'merah:' || to_char(p_tgl, 'YYYY-MM') and g.nilai @> to_jsonb(extract(day from p_tgl)::int))$q$, $q$and public._libur_umum(p_tgl) is null$q$),
    ('_cuti_hari(bigint,date,date,integer)', $q$array[1,2,3,4,5,6]))$q$, $q$array[1,2,3,4,5,6])) and public._libur_umum(d::date) is null$q$),
    ('absen_pengingat_target(text)', $q$if extract(dow from tg) = 0 then$q$, $q$if extract(dow from tg) = 0 or (p_jenis = 'masuk' and public._libur_umum(tg) is not null) then$q$),
    ('absen_catat(text,double precision,double precision,real,text,text)', $q$if not public._absen_wfh(s.id, tg) and extract(dow$q$, $q$if not public._absen_wfh(s.id, tg) and public._libur_umum(tg) is null and extract(dow$q$),
    ('absen_saya()', $q$'libur', not (extract(dow$q$, $q$'libur_ket', public._libur_umum(public.absen_hari_ini()), 'libur', public._libur_umum(public.absen_hari_ini()) is not null or not (extract(dow$q$),
    ('absen_kelola_data(date)', $q$'uji', public.absen_uji_ket(p_tanggal),$q$, $q$'uji', public.absen_uji_ket(p_tanggal), 'libur_umum', public._libur_umum(p_tanggal),
    'libur_daftar', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'mulai', x.mulai, 'selesai', x.selesai, 'ket', x.ket, 'aktif', x.aktif) order by x.mulai desc, x.id desc) from public.absen_libur x where x.selesai >= public.absen_hari_ini() - 120), '[]'::jsonb),$q$)
  ) v(f, dari, jadi) loop
    a := pg_get_functiondef(('public.' || r.f)::regprocedure);
    if (length(a) - length(replace(a, r.dari, ''))) <> length(r.dari) then raise exception '% tidak cocok', r.f; end if;
    execute replace(a, r.dari, r.jadi);
  end loop;
  -- Tanggal merah yang sudah diisi dipindah ke daftar baru supaya saklarnya benar-benar berlaku.
  insert into absen_libur (mulai, selesai, ket) values ('2026-12-25', '2026-12-25', 'Hari Natal'), ('2027-01-01', '2027-01-01', 'Tahun Baru 2027');
  update gaji_atur set nilai = '[]', diubah = now() where kunci in ('merah:2026-12', 'merah:2027-01') and nilai in ('[25]', '[1]');
  select jsonb_agg(s) into d2 from public._gaji_absen_stat('2026-12', null) s; select jsonb_agg(s) into j2 from public._gaji_absen_stat('2027-01', null) s;
  if d1 is distinct from d2 or j1 is distinct from j2 then raise exception 'Hitungan gaji berubah, dibatalkan'; end if;
  if public._libur_umum('2026-12-25') is distinct from 'Hari Natal' or exists (select 1 from gaji_atur where kunci like 'merah:%' and nilai <> '[]') then raise exception 'Pemindahan tanggal merah tidak lengkap'; end if;
end $do$;
