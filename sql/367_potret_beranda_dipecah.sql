-- 367 (23 Des 2026, Penjaga sistem): sejak 04:50 WITA jadwal Beranda (menit 0) dan coba-ulangnya (menit 9) selalu 546
-- (WORKER_RESOURCE_LIMIT): menghitung md:beranda + acc:oto dalam satu panggilan melewati batas tenaga Edge Function,
-- sehingga saldo Beranda & penjualan otomatis tertahan di 05:19 WITA. Dipanggil sendiri-sendiri keduanya berhasil
-- (acc:oto ±3 dtk, md:beranda ±5 dtk).
-- Perubahan (hanya jadwal; rumus & angka tidak berubah):
--   menit 0: md:beranda saja · menit 4 (baru): acc:oto saja
--   coba-ulang menit 9: md:beranda dan acc:oto masing-masing dicoba sendiri
-- Kembali ke cara lama: cron.unschedule('hitung-potret-oto'), lalu jalankan lagi blok beranda & ulang di sql/341.
select cron.schedule('hitung-potret-beranda', '*/10 * * * *', $c$
  select net.http_post(url := 'https://ufhuvwfudblbyrwzugaa.supabase.co/functions/v1/hitung-potret',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-moscow-robot-kunci', (select kunci from public.robot_kunci where id = 1)),
    body := '{"simpan": true, "sub": true, "kunci": ["md:beranda"]}'::jsonb, timeout_milliseconds := 150000)
$c$);
select cron.schedule('hitung-potret-oto', '4-59/10 * * * *', $c$
  select net.http_post(url := 'https://ufhuvwfudblbyrwzugaa.supabase.co/functions/v1/hitung-potret',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-moscow-robot-kunci', (select kunci from public.robot_kunci where id = 1)),
    body := '{"simpan": true, "sub": true, "kunci": ["acc:oto"]}'::jsonb, timeout_milliseconds := 150000)
$c$);
select cron.schedule('hitung-potret-ulang', '9-59/10 * * * *', $c$
  with d (kunci, minta, batas) as (values
    ('md:beranda', '["md:beranda"]'::jsonb, interval '13 minutes'),
    ('acc:oto', '["acc:oto"]'::jsonb, interval '13 minutes'),
    ('md:acc', '["md:acc", "md:acc:lalu"]'::jsonb, interval '13 minutes'),
    ('md:ringkasan', '["md:ringkasan"]'::jsonb, interval '13 minutes'),
    ('md:tpb', '["md:tpb"]'::jsonb, interval '34 minutes'),
    ('laporan:' || to_char(now() at time zone 'Asia/Makassar', 'YYYY-MM'),
     jsonb_build_array('laporan:' || to_char(now() at time zone 'Asia/Makassar', 'YYYY-MM')), interval '34 minutes')),
  t as (select d.minta from d left join public.hasil_hitung h on h.kunci = d.kunci
         where coalesce(h.dibuat, '-infinity'::timestamptz) < now() - d.batas
         order by extract(epoch from now() - coalesce(h.dibuat, now() - interval '30 days')) / extract(epoch from d.batas) desc limit 1)
  select net.http_post(url := 'https://ufhuvwfudblbyrwzugaa.supabase.co/functions/v1/hitung-potret',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-moscow-robot-kunci', (select kunci from public.robot_kunci where id = 1)),
    body := jsonb_build_object('simpan', true, 'sub', true, 'kunci', t.minta), timeout_milliseconds := 150000) from t
$c$);
