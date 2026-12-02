-- 255 (2 Des 2026): pengingat absen berulang.
-- Masuk : mulai 5 menit sebelum jam masuk, diulang tiap 5 menit (maks. 60 menit setelah jam masuk)
--         sampai staf absen masuk atau punya ajuan izin / sakit / cuti hari itu (menunggu atau disetujui).
-- Pulang: mulai jam pulang (atau jam selesai lembur yang sudah di-ACC), diulang tiap 5 menit selama 60 menit
--         sampai staf absen pulang.
-- Jadwal cron dipercepat ke tiap 5 menit, 08.00–21.59 WITA, Senin–Sabtu.

alter table public.absen_pengingat_kirim add column if not exists kali int not null default 1;

create or replace function public.absen_pengingat_target(p_jenis text)
 returns jsonb language plpgsql security definer set search_path to 'public' as $function$
declare tg date := public.absen_hari_ini(); jam int; hasil jsonb; n int;
begin
  -- catat panggilan + pemutus: normal ±340 panggilan sehari (2 jenis x tiap 5 menit x 14 jam); lebih dari 450 = aneh, berhenti
  insert into public.absen_pengingat_panggil (tanggal, jenis) values (tg, left(coalesce(p_jenis, ''), 20));
  delete from public.absen_pengingat_panggil where tanggal < tg - 30;
  if (select count(*) from public.absen_pengingat_panggil where tanggal = tg) > 450 then
    return jsonb_build_object('ok', false, 'pesan', 'Terlalu banyak panggilan hari ini, pengingat dihentikan sampai besok.');
  end if;
  if p_jenis not in ('masuk', 'pulang') then return jsonb_build_object('ok', false, 'pesan', 'Jenis tidak dikenal.'); end if;
  if extract(dow from tg) = 0 then return jsonb_build_object('ok', false, 'pesan', 'Hari libur.'); end if;
  jam := extract(hour from now() at time zone 'Asia/Makassar') * 60 + extract(minute from now() at time zone 'Asia/Makassar');

  create temp table if not exists _pg_pilih (staf_id bigint, lembur boolean) on commit drop;
  delete from _pg_pilih;
  insert into _pg_pilih
  select s.id, (lb.jam_selesai is not null)
  from public.absen_staf s
  left join public.absen_hari h on h.staf_id = s.id and h.tanggal = tg
  left join lateral (select max(l.jam_selesai) jam_selesai from public.absen_lembur l
                     where l.staf_id = s.id and l.tanggal = tg and l.status = 'disetujui') lb on true
  left join public.absen_pengingat_kirim k on k.tanggal = tg and k.staf_id = s.id and k.jenis = p_jenis
  where s.aktif
    and extract(dow from tg)::int = any (s.hari_kerja)
    and exists (select 1 from public.absen_push p where p.staf_id = s.id)
    and (k.staf_id is null or (k.waktu <= now() - interval '4 minutes' and k.kali < 14))
    and case when p_jenis = 'masuk' then
           jam between (extract(hour from s.jam_masuk) * 60 + extract(minute from s.jam_masuk)) - 5
                   and (extract(hour from s.jam_masuk) * 60 + extract(minute from s.jam_masuk)) + 60
           and h.masuk is null
           and not exists (select 1 from public.absen_izin i where i.staf_id = s.id and i.status in ('menunggu', 'disetujui')
                           and i.jenis <> 'wfh' and tg between i.mulai and i.selesai)
         else
           jam between (extract(hour from coalesce(lb.jam_selesai, s.jam_pulang)) * 60 + extract(minute from coalesce(lb.jam_selesai, s.jam_pulang)))
                   and (extract(hour from coalesce(lb.jam_selesai, s.jam_pulang)) * 60 + extract(minute from coalesce(lb.jam_selesai, s.jam_pulang))) + 60
           and h.masuk is not null and h.pulang is null
         end;
  select count(*) into n from _pg_pilih;
  if n = 0 then return jsonb_build_object('ok', true, 'jenis', p_jenis, 'target', '[]'::jsonb); end if;

  insert into public.absen_pengingat_kirim (tanggal, staf_id, jenis, waktu, kali)
  select tg, staf_id, p_jenis, now(), 1 from _pg_pilih
  on conflict (tanggal, staf_id, jenis) do update set kali = public.absen_pengingat_kirim.kali + 1, waktu = now();

  select coalesce(jsonb_agg(jsonb_build_object('endpoint', p.endpoint, 'p256dh', p.p256dh, 'auth', p.auth, 'ke', k.kali, 'lembur', x.lembur)), '[]'::jsonb) into hasil
  from _pg_pilih x join public.absen_push p on p.staf_id = x.staf_id
  join public.absen_pengingat_kirim k on k.tanggal = tg and k.staf_id = x.staf_id and k.jenis = p_jenis;
  insert into public.absen_pengingat_log (tanggal, jenis, penerima) values (tg, p_jenis, n)
  on conflict (tanggal, jenis) do update set penerima = public.absen_pengingat_log.penerima + excluded.penerima, waktu = now();
  return jsonb_build_object('ok', true, 'jenis', p_jenis, 'uji', public.absen_uji_ket(tg), 'target', hasil);
end $function$;

do $$ declare j record; begin
  for j in select jobid, jobname from cron.job where jobname in ('absen-pengingat-masuk', 'absen-pengingat-pulang') loop
    perform cron.alter_job(j.jobid, schedule := '*/5 0-13 * * 1-6');
  end loop;
end $$;
