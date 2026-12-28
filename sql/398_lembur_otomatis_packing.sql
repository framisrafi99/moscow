-- 398 (28 Des 2026): lembur otomatis untuk staf yang ditandai (tim packing).
-- * Lewat jam pulang dan belum absen pulang = lembur. Menitnya dihitung dari jam pulang sampai absen pulang, tanpa pengajuan / ACC.
-- * Batas tetap 2 jam per hari (_lembur_maks). Hari libur, luar hari kerja, dan WFH tidak dihitung.
-- * Staf lain tetap memakai aturan SQL 250 (pengajuan + ACC). Hari sebelum tanggal mulai tidak berubah.
create table if not exists public.absen_lembur_oto (
  id bigserial primary key, staf_id bigint not null references public.absen_staf(id),
  mulai date not null, selesai date, oleh text, waktu timestamptz not null default now()
);
create unique index if not exists absen_lembur_oto_satu on public.absen_lembur_oto (staf_id) where selesai is null;
alter table public.absen_lembur_oto enable row level security;
revoke all on public.absen_lembur_oto from anon, authenticated;

create or replace function public._lembur_oto(p_staf bigint, p_tgl date) returns boolean
language sql stable security definer set search_path to 'public' as $$
  select exists (select 1 from absen_lembur_oto o where o.staf_id = p_staf and p_tgl >= o.mulai and (o.selesai is null or p_tgl <= o.selesai));
$$;

-- Menit lewat jam pulang di satu hari (belum dibatasi 2 jam); null = bukan staf lembur otomatis / bukan hari kerja / belum absen lengkap.
create or replace function public._lembur_oto_menit(p_staf bigint, p_tgl date) returns int
language sql stable security definer set search_path to 'public' as $$
  select greatest(0, (extract(hour from h.pulang at time zone 'Asia/Makassar') * 60 + extract(minute from h.pulang at time zone 'Asia/Makassar'))::int
                   - (extract(hour from coalesce(s.jam_pulang, time '17:00')) * 60 + extract(minute from coalesce(s.jam_pulang, time '17:00')))::int)
    from absen_staf s join absen_hari h on h.staf_id = s.id and h.tanggal = p_tgl
   where s.id = p_staf and h.masuk is not null and h.pulang is not null
     and public._lembur_oto(p_staf, p_tgl) and not public._absen_wfh(p_staf, p_tgl)
     and extract(dow from p_tgl)::int = any (coalesce(s.hari_kerja, array[1,2,3,4,5,6]))
     and not exists (select 1 from gaji_atur g where g.kunci = 'libur' and g.nilai @> to_jsonb(extract(dow from p_tgl)::int))
     and not exists (select 1 from gaji_atur g where g.kunci = 'merah:' || to_char(p_tgl, 'YYYY-MM') and g.nilai @> to_jsonb(extract(day from p_tgl)::int));
$$;
revoke execute on function public._lembur_oto(bigint, date), public._lembur_oto_menit(bigint, date) from public, anon, authenticated;
grant execute on function public._lembur_oto(bigint, date), public._lembur_oto_menit(bigint, date) to service_role;

create or replace function public.absen_lembur_oto_atur(p_staf bigint, p_aktif boolean) returns jsonb
language plpgsql security definer set search_path to 'public' as $$
declare hi date := public.absen_hari_ini(); n text;
begin
  if public.peran_saya() is distinct from 'manajemen' then return jsonb_build_object('ok', false, 'pesan', 'Lembur otomatis hanya bisa diatur manajemen Moscow Supplies.'); end if;
  select nama into n from absen_staf where id = p_staf;
  if n is null then return jsonb_build_object('ok', false, 'pesan', 'Staf tidak ditemukan.'); end if;
  perform pg_advisory_xact_lock(hashtext('lembur_oto|' || p_staf));
  if p_aktif then
    if not public._lembur_oto(p_staf, hi) then insert into absen_lembur_oto (staf_id, mulai, oleh) values (p_staf, hi, auth.email()); end if;
  else
    delete from absen_lembur_oto where staf_id = p_staf and selesai is null and mulai >= hi;
    update absen_lembur_oto set selesai = hi - 1 where staf_id = p_staf and selesai is null;
  end if;
  perform public._gaji_berjalan_segarkan(to_char(hi, 'YYYY-MM'), n);
  return jsonb_build_object('ok', true);
end $$;
revoke execute on function public.absen_lembur_oto_atur(bigint, boolean) from public, anon;
grant execute on function public.absen_lembur_oto_atur(bigint, boolean) to authenticated;

insert into public.absen_lembur_oto (staf_id, mulai, oleh)
select s.id, date '2026-12-28', 'manajemen Moscow Supplies' from public.absen_staf s
 where s.nama in ('Daffa Arib Al Hakim', 'Ellya Novianti', 'Muhamad Jumawan')
   and not exists (select 1 from public.absen_lembur_oto o where o.staf_id = s.id);

do $p$
declare d text;
begin
  d := pg_get_functiondef('public._gaji_absen_stat'::regproc);
  if position('_lembur_oto' in d) = 0 then
    d := replace(d, $a$      if l > 0 then
        v_lh := v_lh + 1;$a$, $b$      if public._lembur_oto(s.id, d) then   -- SQL 398: otomatis sejak jam pulang, maks 2 jam
        l := least(coalesce(public._lembur_oto_menit(s.id, d), 0), public._lembur_maks());
      end if;
      if l > 0 then
        v_lh := v_lh + 1;$b$);
    if position('_lembur_oto' in d) = 0 then raise exception 'pola _gaji_absen_stat'; end if;
    execute d;
  end if;

  d := pg_get_functiondef('public.absen_catat'::regproc);
  if position('_lembur_oto' in d) = 0 then
    d := replace(d, $a$'uji', public.absen_uji_ket(tg));$a$, $b$'uji', public.absen_uji_ket(tg),
    'lembur', case when p_jenis = 'pulang' then public._lembur_oto_menit(s.id, tg) end, 'lembur_maks', public._lembur_maks(), 'jam_pulang', to_char(s.jam_pulang, 'HH24.MI'));$b$);
    if position('_lembur_oto' in d) = 0 then raise exception 'pola absen_catat'; end if;
    execute d;
  end if;

  d := pg_get_functiondef('public.absen_saya'::regproc);
  if position('_lembur_oto' in d) = 0 then
    d := replace(d, $a$    'masuk', public.absen_jam(h.masuk),$a$, $b$    'lembur_oto', public._lembur_oto(s.id, public.absen_hari_ini()), 'lembur_menit', public._lembur_oto_menit(s.id, public.absen_hari_ini()), 'lembur_maks', public._lembur_maks(),
    'masuk', public.absen_jam(h.masuk),$b$);
    if position('_lembur_oto' in d) = 0 then raise exception 'pola absen_saya'; end if;
    execute d;
  end if;

  d := pg_get_functiondef('public.absen_riwayat'::regproc);
  if position('_lembur_oto' in d) = 0 then
    d := replace(d, $a$'koreksi', koreksi,$a$, $b$'koreksi', koreksi, 'lembur_oto', public._lembur_oto_menit(staf_id, tanggal),$b$);
    if position('_lembur_oto' in d) = 0 then raise exception 'pola absen_riwayat'; end if;
    execute d;
  end if;

  d := pg_get_functiondef('public.absen_kelola_data'::regproc);
  if position('_lembur_oto' in d) = 0 then
    d := replace(d, $a$'boleh_wfh', s.boleh_wfh)$a$, $b$'boleh_wfh', s.boleh_wfh, 'lembur_oto', public._lembur_oto(s.id, public.absen_hari_ini()))$b$);
    d := replace(d, $a$'koreksi', h.koreksi,$a$, $b$'koreksi', h.koreksi, 'lembur_oto', public._lembur_oto_menit(h.staf_id, h.tanggal),$b$);
    if position('_lembur_oto_menit' in d) = 0 or position('''lembur_oto'', public._lembur_oto(' in d) = 0 then raise exception 'pola absen_kelola_data'; end if;
    execute d;
  end if;

  d := pg_get_functiondef('public.absen_pengingat_target'::regproc);
  if position('_lembur_oto' in d) = 0 then
    d := replace(d, $a$'auth', p.auth)$a$, $b$'auth', p.auth, 'oto', public._lembur_oto(p.staf_id, tg))$b$);
    if position('_lembur_oto' in d) = 0 then raise exception 'pola absen_pengingat_target'; end if;
    execute d;
  end if;
end $p$;
