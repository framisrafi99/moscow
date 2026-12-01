-- 1 Des 2026 (SQL 248): WFH (kerja dari rumah) untuk tim konten Gunung Agung.
-- Aturan dari manajemen Moscow Supplies:
--   * staf yang diizinkan (absen_staf.boleh_wfh) mengajukan WFH per hari, paling lambat sebelum jam masuk hari itu;
--   * hanya manajemen (bukan kendali_bisnis) yang menyetujui / menolak / mencatat WFH;
--   * batas WFH per bulan: gaji_atur 'wfh_batas' (awal 2 kali; bisa dinaikkan);
--   * hari WFH: absen tanpa cek radius (lokasi HP + selfie tetap direkam), absen pulang wajib laporan kerja;
--   * hari WFH tidak dapat uang makan dan tidak dihitung lembur; telat tetap dihitung;
--   * WFH disetujui tapi tidak absen = alpa (bukan izin).

alter table public.absen_staf add column if not exists boleh_wfh boolean not null default false;
update public.absen_staf set boleh_wfh = true where lokasi_id = 2 and aktif;
insert into public.gaji_atur (kunci, nilai) select 'wfh_batas', '2'::jsonb where not exists (select 1 from public.gaji_atur where kunci = 'wfh_batas');

create table if not exists public.absen_wfh_laporan (
  staf_id bigint not null references public.absen_staf(id), tanggal date not null, isi text not null, link text,
  waktu timestamptz not null default now(), primary key (staf_id, tanggal)
);
alter table public.absen_wfh_laporan enable row level security;

create or replace function public._wfh_batas() returns int language sql stable security definer set search_path to 'public' as $$
  select coalesce((select (nilai #>> '{}')::int from gaji_atur where kunci = 'wfh_batas'), 2);
$$;
create or replace function public._absen_wfh(p_staf bigint, p_tgl date) returns boolean language sql stable security definer set search_path to 'public' as $$
  select exists (select 1 from absen_izin where staf_id = p_staf and jenis = 'wfh' and status = 'disetujui' and p_tgl between mulai and selesai);
$$;
-- Teks penolakan kalau WFH baru melebihi batas bulan itu; null kalau boleh.
create or replace function public._wfh_cek(p_staf bigint, p_tgl date, p_abaikan bigint default null) returns text
language plpgsql stable security definer set search_path to 'public' as $$
declare n int; bt int := public._wfh_batas();
begin
  select count(*) into n from absen_izin where staf_id = p_staf and jenis = 'wfh' and status in ('menunggu', 'disetujui')
    and date_trunc('month', mulai) = date_trunc('month', p_tgl) and id is distinct from p_abaikan;
  if n >= bt then return 'Jatah WFH bulan ini sudah ' || n || ' dari ' || bt || ' kali.'; end if;
  return null;
end $$;

create or replace function public.absen_izin_ajukan(p_jenis text, p_mulai date, p_selesai date, p_alasan text)
 returns jsonb language plpgsql security definer set search_path to 'public' as $function$
declare s public.absen_staf; v_cek text; jm int;
begin
  s := public.absen_staf_saya();
  if s.id is null then return jsonb_build_object('ok', false, 'pesan', 'Akun ini belum terdaftar untuk absensi.'); end if;
  if p_jenis not in ('izin', 'cuti', 'sakit', 'wfh') then return jsonb_build_object('ok', false, 'pesan', 'Pilih jenis: izin, cuti, sakit, atau WFH.'); end if;
  if p_mulai is null or p_selesai is null or p_selesai < p_mulai then return jsonb_build_object('ok', false, 'pesan', 'Tanggal selesai tidak boleh sebelum tanggal mulai.'); end if;
  if p_selesai - p_mulai > 13 then return jsonb_build_object('ok', false, 'pesan', 'Satu pengajuan paling lama 14 hari.'); end if;
  if p_mulai < public.absen_hari_ini() - 7 then return jsonb_build_object('ok', false, 'pesan', 'Tanggal mulai paling jauh 7 hari ke belakang.'); end if;
  if length(trim(coalesce(p_alasan, ''))) < 3 then return jsonb_build_object('ok', false, 'pesan', 'Tulis alasannya.'); end if;
  if p_jenis = 'wfh' then
    if not s.boleh_wfh then return jsonb_build_object('ok', false, 'pesan', 'WFH tidak berlaku untuk posisimu.'); end if;
    if p_selesai <> p_mulai then return jsonb_build_object('ok', false, 'pesan', 'WFH diajukan per hari. Pilih tanggal yang sama untuk dari dan sampai.'); end if;
    if p_mulai < public.absen_hari_ini() then return jsonb_build_object('ok', false, 'pesan', 'WFH tidak bisa diajukan untuk hari yang sudah lewat.'); end if;
    if not (extract(isodow from p_mulai)::int = any (coalesce(s.hari_kerja, array[1,2,3,4,5,6]))) then return jsonb_build_object('ok', false, 'pesan', 'Tanggal itu bukan hari kerjamu.'); end if;
    jm := coalesce(extract(hour from s.jam_masuk) * 60 + extract(minute from s.jam_masuk), 600);
    if p_mulai = public.absen_hari_ini() and (extract(hour from now() at time zone 'Asia/Makassar') * 60 + extract(minute from now() at time zone 'Asia/Makassar')) >= jm then
      return jsonb_build_object('ok', false, 'pesan', 'WFH hari ini harus diajukan sebelum jam masuk (' || to_char(s.jam_masuk, 'HH24.MI') || '). Ajukan untuk hari lain, atau hubungi manajemen.');
    end if;
  end if;
  if exists (select 1 from public.absen_izin where staf_id = s.id and status in ('menunggu', 'disetujui') and mulai <= p_selesai and selesai >= p_mulai) then
    return jsonb_build_object('ok', false, 'pesan', 'Sudah ada pengajuan di tanggal itu.');
  end if;
  if p_jenis in ('cuti', 'wfh') then
    perform pg_advisory_xact_lock(hashtext('cuti|' || s.id));
    v_cek := case when p_jenis = 'cuti' then public._cuti_cek(s.id, p_mulai, p_selesai) else public._wfh_cek(s.id, p_mulai) end;
    if v_cek is not null then return jsonb_build_object('ok', false, 'pesan', v_cek); end if;
  end if;
  insert into public.absen_izin (staf_id, jenis, mulai, selesai, alasan) values (s.id, p_jenis, p_mulai, p_selesai, left(trim(p_alasan), 300));
  return jsonb_build_object('ok', true);
end $function$;

create or replace function public.absen_izin_catat(p_staf_id bigint, p_jenis text, p_mulai date, p_selesai date, p_alasan text)
 returns jsonb language plpgsql security definer set search_path to 'public' as $function$
declare s record; a date := p_mulai; b date := coalesce(p_selesai, p_mulai); al text := left(btrim(coalesce(p_alasan, '')), 300); v_cek text;
begin
  if not public.absen_kelola() then return jsonb_build_object('ok', false, 'pesan', 'Khusus manajemen Moscow Supplies.'); end if;
  if p_jenis not in ('sakit', 'izin', 'cuti', 'wfh') then return jsonb_build_object('ok', false, 'pesan', 'Pilih sakit, izin, cuti, atau WFH.'); end if;
  if p_jenis = 'wfh' and public.peran_saya() <> 'manajemen' then return jsonb_build_object('ok', false, 'pesan', 'WFH hanya bisa dicatat manajemen Moscow Supplies.'); end if;
  select id, nama, boleh_wfh into s from absen_staf where id = p_staf_id;
  if s.id is null then return jsonb_build_object('ok', false, 'pesan', 'Staf tidak ditemukan.'); end if;
  if a is null or b < a then return jsonb_build_object('ok', false, 'pesan', 'Tanggal tidak valid.'); end if;
  if b - a > 30 then return jsonb_build_object('ok', false, 'pesan', 'Paling lama 31 hari sekali catat.'); end if;
  if p_jenis = 'wfh' and not s.boleh_wfh then return jsonb_build_object('ok', false, 'pesan', s.nama || ' belum diizinkan WFH.'); end if;
  if p_jenis = 'wfh' and b <> a then return jsonb_build_object('ok', false, 'pesan', 'WFH dicatat per hari.'); end if;
  if exists (select 1 from absen_izin where staf_id = s.id and status in ('menunggu', 'disetujui') and mulai <= b and selesai >= a) then
    if p_jenis = 'wfh' then return jsonb_build_object('ok', false, 'pesan', s.nama || ' sudah punya pengajuan di tanggal itu. Setujui dari daftar pengajuan.'); end if;
    update absen_izin set status = 'disetujui', diputus_oleh = auth.email(), diputus = now(), catatan_putus = 'Dikonfirmasi manajemen'
     where staf_id = s.id and status = 'menunggu' and mulai <= b and selesai >= a and jenis <> 'wfh';
    if found then return jsonb_build_object('ok', true, 'pesan', 'Pengajuan ' || s.nama || ' yang sudah ada disetujui.'); end if;
    return jsonb_build_object('ok', false, 'pesan', s.nama || ' sudah punya izin / sakit / cuti / WFH di tanggal itu.');
  end if;
  if p_jenis in ('cuti', 'wfh') then
    perform pg_advisory_xact_lock(hashtext('cuti|' || s.id));
    v_cek := case when p_jenis = 'cuti' then public._cuti_cek(s.id, a, b) else public._wfh_cek(s.id, a) end;
    if v_cek is not null then return jsonb_build_object('ok', false, 'pesan', s.nama || ': ' || v_cek); end if;
  end if;
  insert into absen_izin (staf_id, jenis, mulai, selesai, alasan, status, diajukan, diputus_oleh, diputus, catatan_putus)
  values (s.id, p_jenis, a, b, coalesce(nullif(al, ''), case when p_jenis = 'wfh' then 'WFH' else initcap(p_jenis) end || ' (konfirmasi ke manajemen)'), 'disetujui', now(), auth.email(), now(), 'Dicatat manajemen');
  return jsonb_build_object('ok', true, 'pesan', case when p_jenis = 'wfh' then 'WFH' else initcap(p_jenis) end || ' ' || s.nama || ' tercatat.');
end $function$;

create or replace function public.absen_izin_putus(p_id bigint, p_status text, p_catatan text)
 returns jsonb language plpgsql security definer set search_path to 'public' as $function$
declare z public.absen_izin; v_cek text;
begin
  if not public.absen_kelola() then return jsonb_build_object('ok', false, 'pesan', 'Khusus manajemen Moscow Supplies.'); end if;
  if p_status not in ('disetujui', 'ditolak') then return jsonb_build_object('ok', false, 'pesan', 'Pilih setujui atau tolak.'); end if;
  if p_status = 'ditolak' and length(trim(coalesce(p_catatan, ''))) < 3 then return jsonb_build_object('ok', false, 'pesan', 'Tulis alasan penolakan.'); end if;
  select * into z from public.absen_izin where id = p_id and status in ('menunggu', 'disetujui', 'ditolak');
  if z.id is null then return jsonb_build_object('ok', false, 'pesan', 'Pengajuan tidak ditemukan.'); end if;
  if z.jenis = 'wfh' and public.peran_saya() <> 'manajemen' then return jsonb_build_object('ok', false, 'pesan', 'WFH hanya bisa disetujui atau ditolak manajemen Moscow Supplies.'); end if;
  if p_status = 'disetujui' and z.jenis in ('cuti', 'wfh') and z.status <> 'disetujui' then
    perform pg_advisory_xact_lock(hashtext('cuti|' || z.staf_id));
    v_cek := case when z.jenis = 'cuti' then public._cuti_cek(z.staf_id, z.mulai, z.selesai, z.id) else public._wfh_cek(z.staf_id, z.mulai, z.id) end;
    if v_cek is not null then return jsonb_build_object('ok', false, 'pesan', v_cek || ' Tolak pengajuan ini' || case when z.jenis = 'cuti' then ' atau tambah jatah cutinya dulu.' else '.' end); end if;
  end if;
  update public.absen_izin set status = p_status, diputus_oleh = auth.email(), diputus = now(), catatan_putus = nullif(left(trim(coalesce(p_catatan, '')), 300), '')
  where id = p_id and status in ('menunggu', 'disetujui', 'ditolak');
  if not found then return jsonb_build_object('ok', false, 'pesan', 'Pengajuan tidak ditemukan.'); end if;
  return jsonb_build_object('ok', true);
end $function$;

-- Laporan kerja WFH (wajib sebelum absen pulang di hari WFH).
create or replace function public.absen_wfh_lapor(p_isi text, p_link text) returns jsonb
language plpgsql security definer set search_path to 'public' as $$
declare s public.absen_staf; tg date := public.absen_hari_ini(); v_isi text := left(btrim(coalesce(p_isi, '')), 1000); v_link text := left(btrim(coalesce(p_link, '')), 500);
begin
  s := public.absen_staf_saya();
  if s.id is null then return jsonb_build_object('ok', false, 'pesan', 'Akun ini belum terdaftar untuk absensi.'); end if;
  if not public._absen_wfh(s.id, tg) then return jsonb_build_object('ok', false, 'pesan', 'Hari ini bukan hari WFH-mu.'); end if;
  if length(v_isi) < 10 then return jsonb_build_object('ok', false, 'pesan', 'Tulis apa saja yang kamu kerjakan hari ini (minimal 10 huruf).'); end if;
  insert into absen_wfh_laporan (staf_id, tanggal, isi, link) values (s.id, tg, v_isi, nullif(v_link, ''))
  on conflict (staf_id, tanggal) do update set isi = excluded.isi, link = excluded.link, waktu = now();
  return jsonb_build_object('ok', true, 'pesan', 'Laporan WFH tersimpan.');
end $$;
grant execute on function public.absen_wfh_lapor(text, text) to authenticated;

-- absen_catat: hari WFH tanpa cek radius; pulang wajib laporan.
do $p$
declare d text := pg_get_functiondef('public.absen_catat'::regproc);
begin
  d := replace(d, $a$  j := public.absen_jarak(l.lat, l.lng, p_lat, p_lng);
  batas := l.radius_m + least(coalesce(p_akurasi, 0), 50);
  if coalesce(p_akurasi, 9999) > 200 or j > batas then$a$,
  $b$  j := public.absen_jarak(l.lat, l.lng, p_lat, p_lng);
  batas := l.radius_m + least(coalesce(p_akurasi, 0), 50);
  if public._absen_wfh(s.id, tg) then
    if p_jenis = 'pulang' and not exists (select 1 from public.absen_wfh_laporan where staf_id = s.id and tanggal = tg) then
      return jsonb_build_object('ok', false, 'pesan', 'Hari ini WFH: isi laporan kerja dulu sebelum absen pulang.');
    end if;
    batas := 1e9;   -- WFH disetujui manajemen: lokasi tetap direkam, tidak dibatasi radius
  end if;
  if coalesce(p_akurasi, 9999) > 200 and batas < 1e9 or j > batas then$b$);
  if position('_absen_wfh' in d) = 0 then raise exception 'pola absen_catat tidak ketemu'; end if;
  d := replace(d, $a$'lokasi', l.nama, 'uji'$a$, $b$'lokasi', case when public._absen_wfh(s.id, tg) then 'rumah (WFH)' else l.nama end, 'uji'$b$);
  execute d;
end $p$;

-- _gaji_absen_stat: hari WFH dihitung hadir, tanpa lembur, dihitung 'wfh' (tanpa uang makan); WFH tanpa absen = alpa.
do $p$
declare d text := pg_get_functiondef('public._gaji_absen_stat'::regproc); n int := 0;
begin
  if position('v_wfh' in d) > 0 then return; end if;
  d := replace(d, 'v_lib int; v_hari jsonb;', 'v_lib int; v_hari jsonb; v_wfh int; w boolean;');
  d := replace(d, 'v_dw := 0; v_lib := 0;', 'v_dw := 0; v_lib := 0; v_wfh := 0;');
  d := replace(d, $a$i.status = 'disetujui' and d between i.mulai and i.selesai limit 1$a$, $b$i.status = 'disetujui' and i.jenis <> 'wfh' and d between i.mulai and i.selesai limit 1$b$);
  d := replace(d, $a$      v_hadir := v_hadir + 1;
      t := 0; l := 0;$a$, $b$      v_hadir := v_hadir + 1;
      t := 0; l := 0;
      w := public._absen_wfh(s.id, d);
      if w then v_wfh := v_wfh + 1; baris := baris || jsonb_build_object('ket', ltrim(coalesce(baris ->> 'ket', '') || '; ', '; ') || 'WFH (tanpa uang makan & lembur)'); end if;$b$);
  d := replace(d, 'if pl is not null and ms is not null and pl > greatest(ms, jm) + 480 then', 'if not w and pl is not null and ms is not null and pl > greatest(ms, jm) + 480 then');
  d := replace(d, $a$'masukLibur', v_ml,$a$, $b$'masukLibur', v_ml, 'wfh', v_wfh,$b$);
  if (length(d) - length(replace(d, 'v_wfh', ''))) / 5 < 5 or position('not w and pl' in d) = 0 or position($x$i.jenis <> 'wfh'$x$ in d) = 0 then
    raise exception 'pola _gaji_absen_stat tidak lengkap';
  end if;
  execute d;
end $p$;

-- _gaji_uang: uang makan dikurangi hari WFH.
do $p$
declare d text := pg_get_functiondef('public._gaji_uang'::regproc);
begin
  if position($x$'wfh'$x$ in d) > 0 then return; end if;
  d := replace(d, 'greatest(0, 20000 * (26 - alpa))', $b$greatest(0, 20000 * (26 - alpa - coalesce((st ->> 'wfh')::int, 0)))$b$);
  d := replace(d, $a$|| case when coalesce((st ->> 'masukLibur')::int, 0) > 0 then ', masuk$a$,
    $b$|| case when coalesce((st ->> 'wfh')::int, 0) > 0 then ', WFH ' || (st ->> 'wfh') || ' hr (tanpa uang makan)' else '' end
      || case when coalesce((st ->> 'masukLibur')::int, 0) > 0 then ', masuk$b$);
  if position($x$'wfh'$x$ in d) = 0 or position('WFH' in d) = 0 then raise exception 'pola _gaji_uang tidak ketemu'; end if;
  execute d;
end $p$;

-- absen_saya: info WFH untuk layar staf.
do $p$
declare d text := pg_get_functiondef('public.absen_saya'::regproc);
begin
  if position('wfh' in d) > 0 then return; end if;
  d := replace(d, $a$'masuk', public.absen_jam(h.masuk),$a$, $b$'wfh', public._absen_wfh(s.id, public.absen_hari_ini()), 'boleh_wfh', s.boleh_wfh, 'wfh_batas', public._wfh_batas(),
    'wfh_bulan', (select count(*) from public.absen_izin where staf_id = s.id and jenis = 'wfh' and status in ('menunggu', 'disetujui') and date_trunc('month', mulai) = date_trunc('month', public.absen_hari_ini())),
    'wfh_laporan', (select jsonb_build_object('isi', isi, 'link', link) from public.absen_wfh_laporan where staf_id = s.id and tanggal = public.absen_hari_ini()),
    'masuk', public.absen_jam(h.masuk),$b$);
  if position('wfh_laporan' in d) = 0 then raise exception 'pola absen_saya tidak ketemu'; end if;
  execute d;
end $p$;

-- absen_kelola_data: laporan WFH pada tanggal itu + siapa yang boleh WFH.
do $p$
declare d text := pg_get_functiondef('public.absen_kelola_data'::regproc);
begin
  if position('wfh' in d) > 0 then return; end if;
  d := replace(d, $a$'hari_kerja', to_jsonb(s.hari_kerja)) order by s.nama)$a$, $b$'hari_kerja', to_jsonb(s.hari_kerja), 'boleh_wfh', s.boleh_wfh) order by s.nama)$b$);
  d := replace(d, $a$    'izin_hari', coalesce($a$, $b$    'wfh_lap', coalesce((select jsonb_agg(jsonb_build_object('staf_id', w.staf_id, 'isi', w.isi, 'link', w.link)) from public.absen_wfh_laporan w where w.tanggal = p_tanggal), '[]'::jsonb),
    'izin_hari', coalesce($b$);
  if position('wfh_lap' in d) = 0 or position('boleh_wfh' in d) = 0 then raise exception 'pola absen_kelola_data tidak ketemu'; end if;
  execute d;
end $p$;

-- jenis izin boleh 'wfh'
alter table public.absen_izin drop constraint absen_izin_jenis_check;
alter table public.absen_izin add constraint absen_izin_jenis_check check (jenis = any (array['izin','cuti','sakit','wfh']));

-- pengingat absen tetap dikirim di hari WFH; rekap tidak menganggap WFH sebagai izin
-- (ditambal dengan replace: absen_pengingat_target, absen_rekap -> tambah "and i.jenis <> 'wfh'")
