-- 350 (24 Des 2026): pesan Penjaga sistem di grup Telegram hanya saat ada masalah, ditambah satu laporan harian.
-- Permintaan Iqbal: "kalau aman dan berjalan normal cukup laporan sehari sekali", supaya pesan yang masuk jelas artinya:
--   * pesan masalah (langsung): status 'mendesak' kapan saja; 'diperbaiki' / 'perlu_keputusan' pada jam 08.00–22.59 WITA.
--   * laporan harian 08.35 WITA: "sistem sehat" bila 24 jam terakhir normal, atau rangkuman yang diperbaiki / masih perlu keputusan
--     (termasuk kejadian malam yang tidak dikirim langsung).
--   * masalah yang sama tidak dikirim berulang: baris yang ringkasnya "masih sama ..." tidak dikirim, dan perlu_keputusan dengan
--     ringkas yang sama dalam 8 jam terakhir tidak dikirim lagi.
alter table public.penjaga_log add column if not exists tg_kirim boolean;

create or replace function public._tg_penjaga_sistem()
returns trigger language plpgsql security definer set search_path to 'public' as $function$
declare
  jam int := extract(hour from now() at time zone 'Asia/Makassar')::int;
  malam boolean := jam >= 23 or jam < 8;
  ada boolean := coalesce(new.status, '') <> 'sehat' or nullif(btrim(coalesce(new.diperbaiki, '')), '') is not null or nullif(btrim(coalesce(new.perlu_keputusan, '')), '') is not null;
  kirim boolean;
begin
  if not ada then new.tg_kirim := false; return new; end if;
  if coalesce(new.status, '') = 'mendesak' then
    kirim := not exists (select 1 from penjaga_log p where p.tg_kirim and p.status = 'mendesak' and p.waktu > now() - interval '2 hours'
                          and lower(btrim(coalesce(p.ringkas, ''))) = lower(btrim(coalesce(new.ringkas, ''))));
  elsif malam or coalesce(new.ringkas, '') ~* 'masih sama' then
    kirim := false;
  elsif nullif(btrim(coalesce(new.diperbaiki, '')), '') is null
        and exists (select 1 from penjaga_log p where p.tg_kirim and p.waktu > now() - interval '8 hours'
                     and lower(btrim(coalesce(p.ringkas, ''))) = lower(btrim(coalesce(new.ringkas, '')))) then
    kirim := false;
  else
    kirim := true;
  end if;
  new.tg_kirim := kirim;
  if kirim then
    perform public._gm_pribadi(case when new.status = 'mendesak' then '⚠️ ' else '' end || '🛡️ <b>PENJAGA SISTEM</b> · ' ||
      case new.status when 'mendesak' then 'MENDESAK' when 'diperbaiki' then 'SUDAH DIPERBAIKI' when 'perlu_keputusan' then 'PERLU KEPUTUSAN' else public._tg_esc(upper(coalesce(new.status, '-'))) end ||
      E'\n\n<b>' || public._tg_esc(coalesce(new.ringkas, '')) || '</b>' ||
      case when nullif(btrim(coalesce(new.diperbaiki, '')), '') is not null then E'\n\n🔧 Sudah diperbaiki:\n' || public._tg_esc(left(new.diperbaiki, 1200)) else '' end ||
      case when nullif(btrim(coalesce(new.perlu_keputusan, '')), '') is not null then E'\n\n❓ Perlu keputusanmu:\n' || public._tg_esc(left(new.perlu_keputusan, 1200)) else '' end ||
      case when new.status = 'mendesak' and nullif(btrim(coalesce(new.rinci, '')), '') is not null then E'\n\n' || public._tg_esc(left(new.rinci, 1000)) else '' end ||
      E'\n\n<i>Master Data › Pusat agen › Penjaga sistem</i>');
  end if;
  return new;
end $function$;

drop trigger if exists penjaga_log_tg on public.penjaga_log;
create trigger penjaga_log_tg before insert on public.penjaga_log for each row execute function public._tg_penjaga_sistem();

-- Laporan harian 08.35 WITA: satu pesan, "sehat" atau rangkuman 24 jam terakhir.
create or replace function public.penjaga_tg_harian()
returns text language plpgsql security definer set search_path to 'public' as $function$
declare n int; n_sehat int; n_baik int; n_kep int; n_desak int; baik text; kep text; teks text;
begin
  select count(*), count(*) filter (where status = 'sehat' and nullif(btrim(coalesce(diperbaiki, '')), '') is null and nullif(btrim(coalesce(perlu_keputusan, '')), '') is null),
         count(*) filter (where nullif(btrim(coalesce(diperbaiki, '')), '') is not null),
         count(*) filter (where nullif(btrim(coalesce(perlu_keputusan, '')), '') is not null),
         count(*) filter (where status = 'mendesak')
    into n, n_sehat, n_baik, n_kep, n_desak
    from penjaga_log where waktu > now() - interval '24 hours';
  if n = 0 then
    perform public._gm_pribadi(E'⚠️ 🛡️ <b>PENJAGA SISTEM</b> · TIDAK ADA LAPORAN\n\n<b>Tidak ada pemeriksaan sistem dalam 24 jam terakhir.</b>\nKemungkinan tugas terjadwal Penjaga sistem berhenti. Cek di Claude: tugas terjadwal "Penjaga sistem Moscow".');
    return 'terkirim: tidak ada pemeriksaan';
  end if;
  if n_sehat = n then
    perform public._gm_pribadi(E'✅ 🛡️ <b>PENJAGA SISTEM</b> · SEHAT\n\n<b>Sistem berjalan normal 24 jam terakhir.</b>\n' || n || ' pemeriksaan, tidak ada masalah.');
    return 'terkirim: sehat';
  end if;
  select string_agg('• ' || to_char(waktu at time zone 'Asia/Makassar', 'HH24:MI') || ' ' || public._tg_esc(left(coalesce(diperbaiki, ''), 220)), E'\n' order by waktu)
    into baik from (select * from penjaga_log where waktu > now() - interval '24 hours' and nullif(btrim(coalesce(diperbaiki, '')), '') is not null order by waktu desc limit 6) x;
  select public._tg_esc(left(perlu_keputusan, 700)) into kep from penjaga_log
   where waktu > now() - interval '24 hours' and nullif(btrim(coalesce(perlu_keputusan, '')), '') is not null order by waktu desc limit 1;
  teks := '🛡️ <b>PENJAGA SISTEM</b> · LAPORAN HARIAN' || E'\n\n<b>' || n || ' pemeriksaan dalam 24 jam: ' || n_sehat || ' sehat' ||
    case when n_baik > 0 then ', ' || n_baik || ' diperbaiki otomatis' else '' end ||
    case when n_kep > 0 then ', ' || n_kep || ' perlu keputusan' else '' end ||
    case when n_desak > 0 then ', ' || n_desak || ' mendesak' else '' end || '.</b>' ||
    case when baik is not null then E'\n\n🔧 Sudah diperbaiki:\n' || baik else '' end ||
    case when kep is not null then E'\n\n❓ Masih perlu keputusanmu (terakhir):\n' || kep else '' end ||
    E'\n\n<i>Master Data › Pusat agen › Penjaga sistem</i>';
  perform public._gm_pribadi(teks);
  return 'terkirim: rangkuman';
end $function$;
revoke all on function public.penjaga_tg_harian() from public, anon, authenticated;

select cron.unschedule(jobid) from cron.job where jobname = 'penjaga-tg-harian';
select cron.schedule('penjaga-tg-harian', '35 0 * * *', $$ select public.penjaga_tg_harian() $$);
