-- 413: kabar lembur. Staf lembur otomatis mengabari manajemen lebih dulu supaya bisa dipastikan benar lembur atau tidak.
-- Sampai 2 jam dihitung otomatis seperti biasa. Lebih dari 2 jam (paling lama 4 jam) menunggu ACC; selama belum di-ACC yang dihitung 2 jam.
-- Ditolak = hari itu tidak dihitung lembur. Staf yang wajib mengajukan (tim kreatif, kasir) tetap dengan aturan lama. Berlaku mulai 2 Jan 2027.
alter table public.absen_lembur add column if not exists menit_maks int check (menit_maks between 0 and 240);

-- Batas menit lembur yang dihitung untuk satu staf pada satu tanggal.
create or replace function public._lembur_batas(p_staf bigint, p_tgl date) returns int language sql stable security definer set search_path to 'public' as $f$
  select case when p_tgl < date '2027-01-02' or not public._lembur_oto(p_staf, p_tgl) then public._lembur_maks()
    else coalesce((select case l.status
        when 'ditolak' then 0
        when 'disetujui' then coalesce(l.menit_maks, least(240, greatest(public._lembur_maks(), (extract(epoch from l.jam_selesai - public._lembur_oto_dari(p_staf, p_tgl)) / 60)::int)))
        else public._lembur_maks() end
      from absen_lembur l where l.staf_id = p_staf and l.tanggal = p_tgl and l.status <> 'batal' order by l.id desc limit 1), public._lembur_maks()) end;
$f$;
revoke all on function public._lembur_batas(bigint, date) from public, anon, authenticated;

-- Apakah kabar ini meminta lebih dari 2 jam (hanya staf lembur otomatis).
create or replace function public._lembur_lebih(p_staf bigint, p_tgl date, p_jam time) returns boolean language sql stable security definer set search_path to 'public' as $f$
  select public._lembur_oto(p_staf, p_tgl) and coalesce(extract(epoch from p_jam - public._lembur_oto_dari(p_staf, p_tgl)) / 60 > public._lembur_maks(), false);
$f$;
revoke all on function public._lembur_lebih(bigint, date, time) from public, anon, authenticated;

-- Hitungan gaji dan layar memakai batas per hari, bukan selalu 2 jam.
do $do$
declare d text; e text; r record;
begin
  for r in select * from (values
    ('_gaji_absen_stat', 'least(coalesce(public._lembur_oto_menit(s.id, d), 0), public._lembur_maks())', 'least(coalesce(public._lembur_oto_menit(s.id, d), 0), public._lembur_batas(s.id, d))'),
    ('absen_catat', '''lembur_maks'', public._lembur_maks()', '''lembur_maks'', public._lembur_batas(s.id, tg)'),
    ('absen_saya', '''lembur_maks'', public._lembur_maks()', '''lembur_maks'', public._lembur_batas(s.id, public.absen_hari_ini())'),
    ('absen_saya', '''status'', x.status, ''catatan'', x.catatan_putus) order by x.tanggal desc) from (select * from public.absen_lembur', '''status'', x.status, ''lebih'', public._lembur_lebih(x.staf_id, x.tanggal, x.jam_selesai), ''menit_maks'', x.menit_maks, ''catatan'', x.catatan_putus) order by x.tanggal desc) from (select * from public.absen_lembur'),
    ('absen_riwayat', '''lembur_oto'', public._lembur_oto_menit(staf_id, tanggal)', '''lembur_oto'', public._lembur_oto_menit(staf_id, tanggal), ''lembur_batas'', public._lembur_batas(staf_id, tanggal)'),
    ('absen_kelola_data', '''lembur_oto'', public._lembur_oto_menit(h.staf_id, h.tanggal)', '''lembur_oto'', public._lembur_oto_menit(h.staf_id, h.tanggal), ''lembur_batas'', public._lembur_batas(h.staf_id, h.tanggal)'),
    ('absen_kelola_data', '''tanggal'', x.tanggal, ''jam'', to_char(x.jam_selesai, ''HH24.MI'')', '''tanggal'', x.tanggal, ''lebih'', public._lembur_lebih(x.staf_id, x.tanggal, x.jam_selesai), ''menit_maks'', x.menit_maks, ''jam'', to_char(x.jam_selesai, ''HH24.MI'')')
  ) v(f, lama, baru) loop
    select pg_get_functiondef(p.oid) into strict d from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = r.f;
    e := replace(d, r.lama, r.baru);
    if (length(d) - length(replace(d, r.lama, ''))) <> length(r.lama) then raise exception '% berubah, periksa dulu: %', r.f, r.lama; end if;
    execute e;
  end loop;
end $do$;

-- Kabar / pengajuan lembur dari staf.
create or replace function public.absen_lembur_ajukan(p_tanggal date, p_jam_selesai text, p_pekerjaan text)
returns jsonb language plpgsql security definer set search_path to 'public' as $f$
declare s public.absen_staf; jp time; js time; hi date := public.absen_hari_ini(); kerja text := left(btrim(coalesce(p_pekerjaan, '')), 300); oto boolean; dr time;
begin
  s := public.absen_staf_saya();
  if s.id is null then return jsonb_build_object('ok', false, 'pesan', 'Akun ini belum terdaftar untuk absensi.'); end if;
  if p_tanggal is null or p_tanggal < hi - 1 or p_tanggal > hi + 7 then return jsonb_build_object('ok', false, 'pesan', 'Lembur bisa diajukan untuk hari ini, kemarin, atau sampai 7 hari ke depan.'); end if;
  if p_tanggal < public._lembur_mulai() then return jsonb_build_object('ok', false, 'pesan', 'Pengajuan lembur berlaku mulai 1 Desember 2026.'); end if;
  begin js := p_jam_selesai::time; exception when others then js := null; end;
  if js is null then return jsonb_build_object('ok', false, 'pesan', 'Isi perkiraan jam selesai lembur.'); end if;
  jp := (select j.pulang from public._absen_jam(s.id, p_tanggal) j);
  if js <= jp then return jsonb_build_object('ok', false, 'pesan', 'Jam selesai lembur harus sesudah jam pulangmu (' || to_char(jp, 'HH24.MI') || ').'); end if;
  oto := public._lembur_oto(s.id, p_tanggal);
  if oto then
    dr := public._lembur_oto_dari(s.id, p_tanggal);
    if js > dr + interval '4 hours' then
      return jsonb_build_object('ok', false, 'pesan', 'Lembur paling lama 4 jam per hari: paling lambat sampai jam ' || to_char(dr + interval '4 hours', 'HH24.MI') || '.');
    end if;
  elsif js > jp + make_interval(mins => public._lembur_maks()) then
    return jsonb_build_object('ok', false, 'pesan', 'Lembur paling lama 2 jam per hari: paling lambat sampai jam ' || to_char(jp + make_interval(mins => public._lembur_maks()), 'HH24.MI') || '.');
  end if;
  if length(kerja) < 5 then return jsonb_build_object('ok', false, 'pesan', 'Tulis pekerjaan yang dikerjakan saat lembur.'); end if;
  perform pg_advisory_xact_lock(hashtext('lembur|' || s.id));
  if exists (select 1 from absen_lembur where staf_id = s.id and tanggal = p_tanggal and status in ('menunggu','disetujui')) then
    return jsonb_build_object('ok', false, 'sudah', true, 'pesan', case when oto then 'Kabar lembur tanggal itu sudah terkirim. Mau mengubah jamnya? Batalkan dulu selama masih menunggu.' else 'Sudah ada pengajuan lembur di tanggal itu.' end);
  end if;
  if oto and exists (select 1 from absen_lembur where staf_id = s.id and tanggal = p_tanggal and status = 'ditolak') then
    return jsonb_build_object('ok', false, 'pesan', 'Lembur tanggal itu tidak disetujui manajemen Moscow Supplies. Hubungi manajemen kalau ada yang keliru.');
  end if;
  insert into absen_lembur (staf_id, tanggal, jam_selesai, pekerjaan) values (s.id, p_tanggal, js, kerja);
  return jsonb_build_object('ok', true, 'pesan', case when not oto then 'Pengajuan lembur terkirim. Tunggu ACC manajemen.'
    when public._lembur_lebih(s.id, p_tanggal, js) then 'Kabar lembur terkirim. 2 jam pertama dihitung, sisanya menunggu ACC manajemen.' else 'Kabar lembur terkirim ke manajemen Moscow Supplies.' end);
end $f$;

-- Keputusan manajemen: disetujui, dua_jam (cukup 2 jam), atau ditolak. Gaji berjalan langsung dihitung ulang.
create or replace function public.absen_lembur_putus(p_id bigint, p_status text, p_catatan text)
returns jsonb language plpgsql security definer set search_path to 'public' as $f$
declare x record;
begin
  if public.peran_saya() is distinct from 'manajemen' then return jsonb_build_object('ok', false, 'pesan', 'Lembur hanya bisa di-ACC manajemen Moscow Supplies.'); end if;
  if p_status is null or p_status not in ('disetujui', 'dua_jam', 'ditolak') then return jsonb_build_object('ok', false, 'pesan', 'Pilih setujui atau tolak.'); end if;
  if p_status = 'ditolak' and length(btrim(coalesce(p_catatan, ''))) < 3 then return jsonb_build_object('ok', false, 'pesan', 'Tulis alasan penolakan.'); end if;
  update absen_lembur set status = case when p_status = 'dua_jam' then 'disetujui' else p_status end, menit_maks = case when p_status = 'dua_jam' then public._lembur_maks() end,
         diputus_oleh = auth.email(), diputus = now(), catatan_putus = nullif(left(btrim(coalesce(p_catatan, '')), 300), '')
   where id = p_id and status in ('menunggu', 'disetujui', 'ditolak') returning staf_id, tanggal into x;
  if not found then return jsonb_build_object('ok', false, 'pesan', 'Pengajuan tidak ditemukan.'); end if;
  begin
    perform public._gaji_berjalan_segarkan(to_char(x.tanggal, 'YYYY-MM'), (select nama from absen_staf where id = x.staf_id));
  exception when others then null;   -- hitungan malam tetap memperbarui gaji berjalan
  end;
  return jsonb_build_object('ok', true);
end $f$;

-- Pesan ke manajemen saat ada kabar / pengajuan lembur.
create or replace function public._tg_lembur_baru() returns trigger language plpgsql security definer set search_path to 'public' as $f$
declare s record; mnt int; oto boolean := public._lembur_oto(new.staf_id, new.tanggal);
begin
  select q.nama, j.pulang as jam_pulang into s from absen_staf q cross join lateral public._absen_jam(q.id, new.tanggal) j where q.id = new.staf_id;
  mnt := greatest(0, (extract(epoch from (new.jam_selesai - coalesce(case when oto then public._lembur_oto_dari(new.staf_id, new.tanggal) end, s.jam_pulang, time '17:00'))) / 60)::int);
  insert into efek_antre (jenis, data) values ('pl_gm', jsonb_build_object('teks',
    '🕒 <b>' || case when oto then 'Kabar lembur' else 'Pengajuan lembur' end || '</b>' || E'\n' ||
    'Nama: ' || _tg_aman(s.nama) || E'\n' ||
    'Tanggal: ' || _tg_tgl(new.tanggal) || E'\n' ||
    'Sampai jam: ' || to_char(new.jam_selesai, 'HH24.MI') || ' (±' || case when mnt >= 60 then (mnt / 60) || ' jam ' else '' end || case when mnt % 60 > 0 or mnt < 60 then (mnt % 60) || ' mnt' else '' end || ')' || E'\n' ||
    'Pekerjaan: ' || _tg_aman(new.pekerjaan) || E'\n\n' ||
    case when not oto then 'ACC di Payroll › Absensi staf › Izin.'
         when public._lembur_lebih(new.staf_id, new.tanggal, new.jam_selesai) then 'Lebih dari 2 jam. 2 jam pertama dihitung, sisanya menunggu ACC di Payroll › Absensi staf › Izin.'
         else 'Dihitung otomatis. Kalau ternyata tidak lembur, tekan Tolak di Payroll › Absensi staf › Izin.' end));
  return new;
exception when others then
  return new;
end $f$;

-- Pengaman: absen pulang "lembur" tanpa kabar tetap dicatat sebagai kabar, supaya manajemen selalu tahu. Absen pulang tidak pernah terhalang.
create or replace function public._lembur_kabar_susulan() returns trigger language plpgsql security definer set search_path to 'public' as $f$
declare dr time; jam time;
begin
  if old.pulang is not null or new.pulang is null or new.koreksi or new.pulang_pilihan is distinct from 'lembur' or not public._lembur_oto(new.staf_id, new.tanggal) then return null; end if;
  if exists (select 1 from absen_lembur where staf_id = new.staf_id and tanggal = new.tanggal and status <> 'batal') then return null; end if;
  dr := public._lembur_oto_dari(new.staf_id, new.tanggal); jam := (new.pulang at time zone 'Asia/Makassar')::time;
  insert into absen_lembur (staf_id, tanggal, jam_selesai, pekerjaan) values (new.staf_id, new.tanggal, least(jam, dr + interval '4 hours'), 'Belum mengabari, baru memilih lembur saat absen pulang')
  on conflict do nothing;
  return null;
exception when others then
  return null;
end $f$;
revoke all on function public._lembur_kabar_susulan() from public, anon, authenticated;

create or replace trigger absen_hari_lembur_kabar after update of pulang on public.absen_hari for each row execute function public._lembur_kabar_susulan();

-- Pesan lewat 18.30: angka memakai batas hari itu, dan tidak dikirim lagi bila kabarnya baru saja masuk.
do $do$
declare d text := pg_get_functiondef('public._tg_lembur_malam()'::regprocedure); e text;
begin
  e := replace(d, 'least(m, public._lembur_maks())', 'least(m, public._lembur_batas(new.staf_id, new.tanggal))');
  e := replace(e, 'case when m > public._lembur_maks() then '' dari '' || m || '' menit (batas 2 jam)''', 'case when m > public._lembur_batas(new.staf_id, new.tanggal) then '' dari '' || m || '' menit (sisanya menunggu ACC)''');
  e := replace(e, 'if coalesce(m, 0) <= 0 then return null; end if;', 'if coalesce(m, 0) <= 0 or exists (select 1 from absen_lembur where staf_id = new.staf_id and tanggal = new.tanggal and diajukan > now() - interval ''15 minutes'') then return null; end if;');
  if (length(e) - length(replace(e, '_lembur_batas', ''))) / length('_lembur_batas') <> 2 or position('15 minutes' in e) = 0 then raise exception '_tg_lembur_malam berubah, periksa dulu'; end if;
  execute e;
end $do$;
