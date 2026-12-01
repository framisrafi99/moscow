-- 1 Des 2026 (SQL 251): pemberitahuan Telegram pribadi ke manajemen (Admin Accounting, jenis efek_antre 'pl_gm')
-- setiap ada pengajuan lembur, cuti, atau WFH baru dari staf (yang perlu di-ACC manajemen).

create or replace function public._tg_tgl(d date) returns text language sql immutable as $$
  select (array['Min','Sen','Sel','Rab','Kam','Jum','Sab'])[extract(dow from d)::int + 1] || ', ' || extract(day from d)::int || ' '
    || (array['Jan','Feb','Mar','Apr','Mei','Jun','Jul','Agu','Sep','Okt','Nov','Des'])[extract(month from d)::int] || ' ' || extract(year from d)::int;
$$;
create or replace function public._tg_aman(t text) returns text language sql immutable as $$
  select replace(replace(replace(coalesce(t, ''), '&', '&amp;'), '<', '&lt;'), '>', '&gt;');
$$;

create or replace function public._tg_lembur_baru() returns trigger language plpgsql security definer set search_path to 'public' as $$
declare s record; mnt int;
begin
  select nama, jam_pulang into s from absen_staf where id = new.staf_id;
  mnt := greatest(0, (extract(epoch from (new.jam_selesai - coalesce(s.jam_pulang, time '17:00'))) / 60)::int);
  insert into efek_antre (jenis, data) values ('pl_gm', jsonb_build_object('teks',
    '🕒 <b>Pengajuan lembur</b>' || E'\n' ||
    'Nama: ' || _tg_aman(s.nama) || E'\n' ||
    'Tanggal: ' || _tg_tgl(new.tanggal) || E'\n' ||
    'Sampai jam: ' || to_char(new.jam_selesai, 'HH24.MI') || ' (±' || case when mnt >= 60 then (mnt / 60) || ' jam ' else '' end || case when mnt % 60 > 0 then (mnt % 60) || ' mnt' else '' end || ')' || E'\n' ||
    'Pekerjaan: ' || _tg_aman(new.pekerjaan) || E'\n\n' ||
    'ACC di Payroll › Absensi staf › Izin.'));
  return new;
exception when others then
  return new;   -- pemberitahuan gagal tidak boleh menggagalkan pengajuan staf
end $$;
drop trigger if exists tg_lembur_baru on public.absen_lembur;
create trigger tg_lembur_baru after insert on public.absen_lembur for each row execute function public._tg_lembur_baru();

create or replace function public._tg_izin_baru() returns trigger language plpgsql security definer set search_path to 'public' as $$
declare s record; r jsonb; hari int; th int;
begin
  if new.status <> 'menunggu' or new.jenis not in ('cuti', 'wfh') then return new; end if;
  select nama, boleh_wfh into s from absen_staf where id = new.staf_id;
  if new.jenis = 'cuti' then
    th := extract(year from new.mulai)::int;
    hari := public._cuti_hari(new.staf_id, new.mulai, new.selesai, th);
    r := public._cuti_ringkas(new.staf_id, th);
  end if;
  insert into efek_antre (jenis, data) values ('pl_gm', jsonb_build_object('teks',
    case when new.jenis = 'cuti' then '🌴 <b>Pengajuan cuti</b>' else '🏠 <b>Pengajuan WFH</b>' end || E'\n' ||
    'Nama: ' || _tg_aman(s.nama) || E'\n' ||
    'Tanggal: ' || _tg_tgl(new.mulai) || case when new.selesai <> new.mulai then ' – ' || _tg_tgl(new.selesai) else '' end || E'\n' ||
    case when new.jenis = 'cuti' and r ->> 'kuota' is not null then 'Lama: ' || hari || ' hari kerja · sisa jatah ' || th || ': ' || (r ->> 'sisa') || ' dari ' || (r ->> 'kuota') || ' hari (sudah termasuk pengajuan ini)' || E'\n'
         when new.jenis = 'cuti' then 'Lama: ' || hari || ' hari kerja' || E'\n'
         when new.jenis = 'wfh' then 'WFH bulan ini: ' || (select count(*) from absen_izin where staf_id = new.staf_id and jenis = 'wfh' and status in ('menunggu','disetujui') and date_trunc('month', mulai) = date_trunc('month', new.mulai)) || ' dari ' || public._wfh_batas() || ' kali' || E'\n'
         else '' end ||
    'Alasan: ' || _tg_aman(new.alasan) || E'\n\n' ||
    'ACC di Payroll › Absensi staf › Izin.'));
  return new;
exception when others then
  return new;   -- pemberitahuan gagal tidak boleh menggagalkan pengajuan staf
end $$;
drop trigger if exists tg_izin_baru on public.absen_izin;
create trigger tg_izin_baru after insert on public.absen_izin for each row execute function public._tg_izin_baru();

-- 1 Des 2026 (lanjutan): pengajuan izin dan sakit juga dikirim (ditambal dengan replace di _tg_izin_baru):
--   jenis: cuti, wfh, izin, sakit; judul 🤒 Pengajuan sakit / 📝 Pengajuan izin; baris "Lama: n hari" untuk izin & sakit.
