-- 401 (28 Des 2026): staf lembur otomatis memilih "lembur" dan absen pulang jam 19.00 ke atas -> pesan Telegram pribadi ke general manager (pl_gm).
-- Sekali per absen; koreksi manajemen dan pilihan "lupa" tidak mengirim pesan.
create or replace function public._tg_lembur_malam() returns trigger
language plpgsql security definer set search_path to 'public' as $$
declare n text; m int; dr time;
begin
  if old.pulang is not null or new.pulang is null or new.koreksi or new.pulang_pilihan is distinct from 'lembur'
     or (new.pulang at time zone 'Asia/Makassar')::time < time '19:00' then return null; end if;
  select nama into n from absen_staf where id = new.staf_id;
  m := public._lembur_oto_menit(new.staf_id, new.tanggal); dr := public._lembur_oto_dari(new.staf_id, new.tanggal);
  if coalesce(m, 0) <= 0 then return null; end if;
  insert into efek_antre (jenis, data) values ('pl_gm', jsonb_build_object('teks',
    '🌙 <b>Lembur sampai malam</b>' || E'\n' ||
    'Nama: ' || _tg_aman(n) || E'\n' ||
    'Tanggal: ' || _tg_tgl(new.tanggal) || E'\n' ||
    'Absen pulang: ' || absen_jam(new.pulang) || ' (lembur sejak ' || to_char(dr, 'HH24.MI') || ')' || E'\n' ||
    'Dibayar: ' || least(m, public._lembur_maks()) || ' menit' || case when m > public._lembur_maks() then ' dari ' || m || ' menit (batas 2 jam)' else '' end || E'\n\n' ||
    'Kalau ternyata lupa absen pulang, betulkan di Payroll › Absensi staf › Koreksi.'));
  return null;
exception when others then
  return null;
end $$;
revoke execute on function public._tg_lembur_malam() from public, anon, authenticated;
drop trigger if exists absen_hari_lembur_malam on public.absen_hari;
create trigger absen_hari_lembur_malam after update of pulang on public.absen_hari for each row execute function public._tg_lembur_malam();
