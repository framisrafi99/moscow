-- 407: toleransi absen pulang 15 menit untuk staf lembur otomatis, berlaku 30 Des 2026.
-- Sampai 15 menit lewat: pulang biasa, tanpa pilihan dan tanpa lembur. Lewat dari itu: wajib memilih, lembur dihitung penuh sejak jam pulang.
create or replace function public._lembur_toleransi(p_tgl date) returns integer language sql immutable set search_path to 'public'
as $f$ select case when p_tgl >= date '2026-12-30' then 15 else 0 end $f$;
revoke all on function public._lembur_toleransi(date) from public, anon, authenticated;

create or replace function public._lembur_oto_menit(p_staf bigint, p_tgl date) returns integer language sql stable security definer set search_path to 'public'
as $function$
  select case when m.n > public._lembur_toleransi(p_tgl) then m.n else 0 end from (
  select greatest(0, (extract(hour from h.pulang at time zone 'Asia/Makassar') * 60 + extract(minute from h.pulang at time zone 'Asia/Makassar'))::int
                   - (extract(hour from j.dari) * 60 + extract(minute from j.dari))::int) n
    from absen_staf s join absen_hari h on h.staf_id = s.id and h.tanggal = p_tgl
         cross join lateral (select public._lembur_oto_dari(p_staf, p_tgl) dari) j
   where s.id = p_staf and h.masuk is not null and h.pulang is not null and h.pulang_pilihan is distinct from 'lupa'
     and j.dari is not null and not public._absen_wfh(p_staf, p_tgl)
     and extract(dow from p_tgl)::int = any (coalesce(s.hari_kerja, array[1,2,3,4,5,6]))
     and not exists (select 1 from gaji_atur g where g.kunci = 'libur' and g.nilai @> to_jsonb(extract(dow from p_tgl)::int))
     and not exists (select 1 from gaji_atur g where g.kunci = 'merah:' || to_char(p_tgl, 'YYYY-MM') and g.nilai @> to_jsonb(extract(day from p_tgl)::int))) m;
$function$;

-- absen_catat dan absen_saya: hanya bagian toleransinya yang diganti. Sekali jalan; kalau dijalankan lagi akan berhenti dengan pesan "tidak cocok".
do $do$
declare a text; b text;
begin
  a := pg_get_functiondef('public.absen_catat(text,double precision,double precision,real,text,text)'::regprocedure);
  b := replace(a, 'if v_lewat > 0 then', 'if v_lewat > public._lembur_toleransi(tg) then');
  b := replace(b, 'case when v_lewat > 0 then p_pilihan end', 'case when v_lewat > public._lembur_toleransi(tg) then p_pilihan end');
  if (length(b) - length(a)) <> 2 * (length('public._lembur_toleransi(tg)') - 1) then raise exception 'absen_catat tidak cocok'; end if;
  execute b;
  a := pg_get_functiondef('public.absen_saya()'::regprocedure);
  b := replace(a, $q$'lembur_maks', public._lembur_maks(),$q$, $q$'lembur_maks', public._lembur_maks(), 'lembur_toleransi', public._lembur_toleransi(public.absen_hari_ini()),$q$);
  if a = b then raise exception 'absen_saya tidak cocok'; end if;
  execute b;
end $do$;
