-- 348 (Penjaga sistem, 22 Des 2026): cadangan harian dipecah jadi 3 jadwal.
-- Sebab: 22 Des 02.30 WITA salin semua tabel + buang salinan lama melewati batas 150 detik Edge Function (504).
-- Salinannya lengkap (175 tabel), tetapi pembuangan salinan 21 Nov terpotong dan catatannya tidak tersimpan.
-- Butuh Edge Function cadang-harian yang mengenal {bagian: 1 | 2 | 'buang'}.
select cron.schedule('cadang-harian', '30 18 * * *', $j$
  select net.http_post(url := 'https://ufhuvwfudblbyrwzugaa.supabase.co/functions/v1/cadang-harian',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-moscow-robot-kunci', (select kunci from public.robot_kunci where id = 1)),
    body := '{"bagian":1}'::jsonb, timeout_milliseconds := 300000)
$j$);
select cron.schedule('cadang-harian-2', '35 18 * * *', $j$
  select net.http_post(url := 'https://ufhuvwfudblbyrwzugaa.supabase.co/functions/v1/cadang-harian',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-moscow-robot-kunci', (select kunci from public.robot_kunci where id = 1)),
    body := '{"bagian":2}'::jsonb, timeout_milliseconds := 300000)
$j$);
select cron.schedule('cadang-buang-lama', '45 18 * * *', $j$
  select net.http_post(url := 'https://ufhuvwfudblbyrwzugaa.supabase.co/functions/v1/cadang-harian',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-moscow-robot-kunci', (select kunci from public.robot_kunci where id = 1)),
    body := '{"bagian":"buang"}'::jsonb, timeout_milliseconds := 300000)
$j$);
