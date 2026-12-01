-- 1 Des 2026 (SQL 247): penjaga jatah cuti di pengajuan, catat manajemen, dan persetujuan.
-- Berlaku untuk hari cuti mulai 1 Jan 2027 (tahun < 2027 tidak punya kuota, _cuti_cek melewatinya).
-- Cuti yang melewati pergantian tahun: hanya hari kerja di 2027 yang dihitung ke jatah 2027.

create or replace function public.absen_izin_ajukan(p_jenis text, p_mulai date, p_selesai date, p_alasan text)
 returns jsonb language plpgsql security definer set search_path to 'public' as $function$
declare s public.absen_staf; v_cek text;
begin
  s := public.absen_staf_saya();
  if s.id is null then return jsonb_build_object('ok', false, 'pesan', 'Akun ini belum terdaftar untuk absensi.'); end if;
  if p_jenis not in ('izin', 'cuti', 'sakit') then return jsonb_build_object('ok', false, 'pesan', 'Pilih jenis: izin, cuti, atau sakit.'); end if;
  if p_mulai is null or p_selesai is null or p_selesai < p_mulai then return jsonb_build_object('ok', false, 'pesan', 'Tanggal selesai tidak boleh sebelum tanggal mulai.'); end if;
  if p_selesai - p_mulai > 13 then return jsonb_build_object('ok', false, 'pesan', 'Satu pengajuan paling lama 14 hari.'); end if;
  if p_mulai < public.absen_hari_ini() - 7 then return jsonb_build_object('ok', false, 'pesan', 'Tanggal mulai paling jauh 7 hari ke belakang.'); end if;
  if length(trim(coalesce(p_alasan, ''))) < 3 then return jsonb_build_object('ok', false, 'pesan', 'Tulis alasannya.'); end if;
  if exists (select 1 from public.absen_izin where staf_id = s.id and status in ('menunggu', 'disetujui') and mulai <= p_selesai and selesai >= p_mulai) then
    return jsonb_build_object('ok', false, 'pesan', 'Sudah ada pengajuan di tanggal itu.');
  end if;
  if p_jenis = 'cuti' then
    perform pg_advisory_xact_lock(hashtext('cuti|' || s.id));
    v_cek := public._cuti_cek(s.id, p_mulai, p_selesai);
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
  if p_jenis not in ('sakit', 'izin', 'cuti') then return jsonb_build_object('ok', false, 'pesan', 'Pilih sakit, izin, atau cuti.'); end if;
  select id, nama into s from absen_staf where id = p_staf_id;
  if s.id is null then return jsonb_build_object('ok', false, 'pesan', 'Staf tidak ditemukan.'); end if;
  if a is null or b < a then return jsonb_build_object('ok', false, 'pesan', 'Tanggal tidak valid.'); end if;
  if b - a > 30 then return jsonb_build_object('ok', false, 'pesan', 'Paling lama 31 hari sekali catat.'); end if;
  if exists (select 1 from absen_izin where staf_id = s.id and status in ('menunggu', 'disetujui') and mulai <= b and selesai >= a) then
    update absen_izin set status = 'disetujui', diputus_oleh = auth.email(), diputus = now(), catatan_putus = 'Dikonfirmasi manajemen'
     where staf_id = s.id and status = 'menunggu' and mulai <= b and selesai >= a;
    if found then return jsonb_build_object('ok', true, 'pesan', 'Pengajuan ' || s.nama || ' yang sudah ada disetujui.'); end if;
    return jsonb_build_object('ok', false, 'pesan', s.nama || ' sudah punya izin / sakit / cuti yang disetujui di tanggal itu.');
  end if;
  if p_jenis = 'cuti' then
    perform pg_advisory_xact_lock(hashtext('cuti|' || s.id));
    v_cek := public._cuti_cek(s.id, a, b);
    if v_cek is not null then return jsonb_build_object('ok', false, 'pesan', s.nama || ': ' || v_cek); end if;
  end if;
  insert into absen_izin (staf_id, jenis, mulai, selesai, alasan, status, diajukan, diputus_oleh, diputus, catatan_putus)
  values (s.id, p_jenis, a, b, coalesce(nullif(al, ''), initcap(p_jenis) || ' (konfirmasi ke manajemen)'), 'disetujui', now(), auth.email(), now(), 'Dicatat manajemen');
  return jsonb_build_object('ok', true, 'pesan', initcap(p_jenis) || ' ' || s.nama || ' tercatat.');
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
  if p_status = 'disetujui' and z.jenis = 'cuti' and z.status <> 'disetujui' then
    perform pg_advisory_xact_lock(hashtext('cuti|' || z.staf_id));
    v_cek := public._cuti_cek(z.staf_id, z.mulai, z.selesai, z.id);
    if v_cek is not null then return jsonb_build_object('ok', false, 'pesan', v_cek || ' Tolak pengajuan ini atau tambah jatah cutinya dulu.'); end if;
  end if;
  update public.absen_izin set status = p_status, diputus_oleh = auth.email(), diputus = now(), catatan_putus = nullif(left(trim(coalesce(p_catatan, '')), 300), '')
  where id = p_id and status in ('menunggu', 'disetujui', 'ditolak');
  if not found then return jsonb_build_object('ok', false, 'pesan', 'Pengajuan tidak ditemukan.'); end if;
  return jsonb_build_object('ok', true);
end $function$;
