-- Jam kerja bertanggal mulai (absen_jadwal), supaya perubahan jam tidak mengubah hitungan bulan yang sudah lewat.
-- Tim produksi mulai 1 Jan 2027: Senin-Jumat 09.00-17.00, Sabtu 09.00-15.00. Lembur otomatis sejak jam pulang hari itu.
-- Aman dijalankan ulang. Kembalikan: delete from absen_jadwal;  (semua hitungan kembali ke absen_staf)

create table if not exists public.absen_jadwal (
  id bigint generated always as identity primary key,
  staf_id bigint not null references public.absen_staf(id) on delete cascade,
  mulai date not null, masuk time not null, pulang time not null, pulang_sabtu time,
  oleh text not null default 'manajemen Moscow Supplies', dibuat timestamptz not null default now(),
  unique (staf_id, mulai), check (pulang > masuk), check (pulang_sabtu is null or pulang_sabtu > masuk)
);
alter table public.absen_jadwal enable row level security;
revoke all on public.absen_jadwal from anon, authenticated;

create or replace function public._absen_jam(p_staf bigint, p_tgl date)
returns table (masuk time, pulang time, khusus boolean) language sql stable security definer set search_path = public as $$
  select coalesce(j.masuk, s.jam_masuk, time '10:00'),
         case when j.id is null then coalesce(s.jam_pulang, time '17:00')
              when extract(dow from p_tgl) = 6 then coalesce(j.pulang_sabtu, j.pulang) else j.pulang end,
         j.id is not null
    from absen_staf s left join lateral (select * from absen_jadwal a where a.staf_id = s.id and a.mulai <= p_tgl order by a.mulai desc limit 1) j on true
   where s.id = p_staf;
$$;
-- Hari kerja biasa (bukan Sabtu/Minggu) pertama sejak tanggal itu: dipakai untuk menampilkan jam Senin-Jumat.
create or replace function public._hari_biasa(p_tgl date) returns date language sql immutable as $$
  select p_tgl + case extract(dow from p_tgl)::int when 6 then 2 when 0 then 1 else 0 end;
$$;
revoke all on function public._absen_jam(bigint, date) from public, anon, authenticated;

do $do$
declare r record; f text; n int;
begin
  for r in select * from (values
    ('_lembur_oto_dari(bigint,date)', $a$greatest(coalesce(s.jam_pulang, time '17:00'), o.dari)$a$,
      $b$coalesce((select j.pulang from public._absen_jam(p_staf, p_tgl) j where j.khusus), greatest(coalesce(s.jam_pulang, time '17:00'), o.dari))$b$),
    ('_gaji_absen_stat(text,text)', $a$      dow := extract(dow from d)::int;$a$,
      $b$      dow := extract(dow from d)::int;
      select extract(hour from j.masuk) * 60 + extract(minute from j.masuk), extract(hour from j.pulang) * 60 + extract(minute from j.pulang) into jm, jp from public._absen_jam(s.id, d) j;$b$),
    ('absen_catat(text,double precision,double precision,real,text,text)', $a$  select * into l from public.absen_lokasi where id = s.lokasi_id and aktif;$a$,
      $b$  select j2.masuk, j2.pulang into s.jam_masuk, s.jam_pulang from public._absen_jam(s.id, tg) j2;
  select * into l from public.absen_lokasi where id = s.lokasi_id and aktif;$b$),
    ('absen_saya()', $a$  select * into l from public.absen_lokasi where id = s.lokasi_id;$a$,
      $b$  select j.masuk, j.pulang into s.jam_masuk, s.jam_pulang from public._absen_jam(s.id, public.absen_hari_ini()) j;
  select * into l from public.absen_lokasi where id = s.lokasi_id;$b$),
    ('absen_riwayat(text)', $a$  a := to_date(p_per || '-01', 'YYYY-MM-DD');$a$,
      $b$  a := to_date(p_per || '-01', 'YYYY-MM-DD');
  select j.masuk, j.pulang into s.jam_masuk, s.jam_pulang from public._absen_jam(s.id, public._hari_biasa(a)) j;$b$),
    ('absen_izin_ajukan(text,date,date,text)', $a$    jm := coalesce(extract(hour from s.jam_masuk)$a$,
      $b$    select j.masuk, j.pulang into s.jam_masuk, s.jam_pulang from public._absen_jam(s.id, p_mulai) j;
    jm := coalesce(extract(hour from s.jam_masuk)$b$),
    ('absen_lembur_ajukan(date,text,text)', $a$  jp := coalesce(s.jam_pulang, time '17:00');$a$,
      $b$  jp := (select j.pulang from public._absen_jam(s.id, p_tanggal) j);$b$),
    ('_tg_lembur_baru()', $a$select nama, jam_pulang into s from absen_staf where id = new.staf_id;$a$,
      $b$select q.nama, j.pulang as jam_pulang into s from absen_staf q cross join lateral public._absen_jam(q.id, new.tanggal) j where q.id = new.staf_id;$b$),
    ('absen_rekap(text)', $a$'hari', to_jsonb(hari_kerja))) from public.absen_staf where aktif)$a$,
      $b$'hari', to_jsonb(hari_kerja))) from (select q.nama, q.hari_kerja, j.masuk jam_masuk, j.pulang jam_pulang from public.absen_staf q cross join lateral public._absen_jam(q.id, public._hari_biasa(a)) j where q.aktif) z)$b$),
    ('absen_kelola_data(date)', $a$'jam_masuk', to_char(s.jam_masuk, 'HH24:MI'), 'jam_pulang', to_char(s.jam_pulang, 'HH24:MI'),$a$,
      $b$'jam_masuk', (select to_char(j.masuk, 'HH24:MI') from public._absen_jam(s.id, p_tanggal) j), 'jam_pulang', (select to_char(j.pulang, 'HH24:MI') from public._absen_jam(s.id, p_tanggal) j),
        'atur_masuk', (select to_char(j.masuk, 'HH24:MI') from public._absen_jam(s.id, public._hari_biasa(public.absen_hari_ini())) j), 'atur_pulang', (select to_char(j.pulang, 'HH24:MI') from public._absen_jam(s.id, public._hari_biasa(public.absen_hari_ini())) j),
        'jadwal', (select jsonb_build_object('mulai', a.mulai, 'masuk', to_char(a.masuk, 'HH24.MI'), 'pulang', to_char(a.pulang, 'HH24.MI'), 'sabtu', to_char(a.pulang_sabtu, 'HH24.MI')) from public.absen_jadwal a where a.staf_id = s.id order by a.mulai desc limit 1),$b$),
    ('absen_pengingat_target(text)', $a$  from public.absen_staf s
$a$, $b$  from public.absen_staf s cross join lateral public._absen_jam(s.id, tg) jk
$b$),
    ('absen_staf_simpan(jsonb)', $a$    insert into public.absen_staf (nama, email, lokasi_id, aktif, jam_masuk, jam_pulang)$a$,
      $b$    -- sudah punya jadwal bertanggal: perubahan jam jadi jadwal baru mulai hari ini, jam lama untuk bulan lalu tidak tersentuh
    if exists (select 1 from public.absen_jadwal a join public.absen_staf q on q.id = a.staf_id where q.nama = trim(it->>'nama') and a.mulai <= public.absen_hari_ini()) then
      insert into public.absen_jadwal (staf_id, mulai, masuk, pulang, pulang_sabtu)
      select q.id, public.absen_hari_ini(), b.m, b.p, case when a.pulang_sabtu < b.p and a.pulang_sabtu > b.m then a.pulang_sabtu end
        from public.absen_staf q
        cross join lateral (select * from public.absen_jadwal x where x.staf_id = q.id and x.mulai <= public.absen_hari_ini() order by x.mulai desc limit 1) a
        cross join lateral (select coalesce(nullif(replace(it->>'jam_masuk', '.', ':'), '')::time, a.masuk) m, coalesce(nullif(replace(it->>'jam_pulang', '.', ':'), '')::time, a.pulang) p) b
       where q.nama = trim(it->>'nama') and (b.m, b.p) is distinct from (a.masuk, a.pulang)
      on conflict (staf_id, mulai) do update set masuk = excluded.masuk, pulang = excluded.pulang, pulang_sabtu = excluded.pulang_sabtu;
      it := it || '{"jam_masuk": "", "jam_pulang": ""}'::jsonb;
    end if;
    insert into public.absen_staf (nama, email, lokasi_id, aktif, jam_masuk, jam_pulang)$b$)
  ) v(fn, a, b) loop
    f := pg_get_functiondef(('public.' || r.fn)::regprocedure);
    if position('_absen_jam' in f) > 0 or position('absen_jadwal' in f) > 0 then continue; end if;
    n := (length(f) - length(replace(f, r.a, ''))) / length(r.a);
    if n <> 1 then raise exception '% tidak pas (%)', r.fn, n; end if;
    f := replace(f, r.a, r.b);
    if r.fn like 'absen_pengingat_target%' then f := replace(replace(f, 's.jam_masuk', 'jk.masuk'), 's.jam_pulang', 'jk.pulang'); end if;
    execute f;
  end loop;
end $do$;

insert into public.absen_jadwal (staf_id, mulai, masuk, pulang, pulang_sabtu)
select id, date '2027-01-01', '09:00', '17:00', '15:00' from public.absen_staf
 where nama in ('Moh. Erwin Saputra', 'Roni Hidayat', 'Doni Tirta Yuda') on conflict (staf_id, mulai) do nothing;

insert into public.sql_terpasang (file, dipasang, cara) values ('405_jadwal_jam_kerja.sql', now(), 'Claude') on conflict (file) do nothing;
