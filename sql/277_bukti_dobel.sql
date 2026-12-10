-- 277 (10 Des 2026): pengaman bukti dobel di grup Telegram.
-- Kasus: bukti yang sama dikirim 2x lalu sama-sama ditekan ✅ Catat dalam hitungan detik
-- (TR-261206-001/002 webinar 299.000, TR-261207-005/006 KFC 588.000). Pengecekan kandidat di kartu
-- dihitung saat bukti diupload, jadi bukti kedua belum "melihat" catatan pertama.
-- Sekarang bb_catat / bb_catat_masuk / bb_catat_pindah memeriksa lagi tepat sebelum mencatat:
-- kalau 2 jam terakhir sudah ada catatan Aktif dengan jenis, akun, tanggal, dan nominal yang sama,
-- tekan pertama hanya memperingatkan; tekan lagi dalam 2 menit = memang transaksi lain.

create or replace function public._bb_dobel(p_id bigint, p_jenis text, p_akun text, p_nominal numeric, p_tanggal date)
returns text language plpgsql security definer set search_path to 'public' as $$
declare ada text; kk text := 'dobelacc|' || p_id; sdh timestamptz;
begin
  select no into ada from acc_log
   where status = 'Aktif' and jenis = p_jenis and akun = p_akun and tanggal = p_tanggal
     and round(nominal) = round(p_nominal) and waktu_input > now() - interval '2 hours'
   order by waktu_input desc limit 1;
  if ada is null then return ''; end if;
  select kedaluwarsa into sdh from tg_sementara where kunci = kk;
  if sdh is not null and sdh > now() then
    delete from tg_sementara where kunci = kk;
    return '';
  end if;
  insert into tg_sementara (kunci, data, kedaluwarsa) values (kk, jsonb_build_object('tr', ada), now() + interval '2 minutes')
  on conflict (kunci) do update set data = excluded.data, kedaluwarsa = excluded.kedaluwarsa;
  return 'Sama dengan ' || ada || ' yang baru dicatat (nominal, rekening & tanggal sama). Kalau bukti yang sama, abaikan. Kalau transaksi lain, tekan lagi dalam 2 menit.';
end $$;
revoke all on function public._bb_dobel(bigint, text, text, numeric, date) from public, anon, authenticated;

do $$
declare d text; f text; pola text; sisip text;
begin
  for f, pola, sisip in values
    ('bb_catat', '  kat := case when exists',
     '  salah := public._bb_dobel(b.id, ''Keluar'', b.akun, b.nominal, b.tanggal);' || chr(10) ||
     '  if salah <> '''' then return json_build_object(''ok'', false, ''pesan'', salah); end if;' || chr(10)),
    ('bb_catat_masuk', '  urut := public._acc_urut();',
     '  salah := public._bb_dobel(b.id, ''Masuk'', v_akun, b.nominal, b.tanggal);' || chr(10) ||
     '  if salah <> '''' then return json_build_object(''ok'', false, ''pesan'', salah); end if;' || chr(10)),
    ('bb_catat_pindah', '  oleh := left(coalesce(nullif(btrim(p_oleh)',
     '  salah := public._bb_dobel(b.id, ''Pindah'', dari, v, b.tanggal);' || chr(10) ||
     '  if salah <> '''' then return json_build_object(''ok'', false, ''pesan'', salah); end if;' || chr(10))
  loop
    d := pg_get_functiondef(('public.' || f)::regproc);
    if position('_bb_dobel' in d) > 0 then continue; end if;
    if position(pola in d) = 0 then raise exception 'Pola tidak ditemukan di %', f; end if;
    d := replace(d, pola, sisip || pola);
    execute d;
  end loop;
end $$;
