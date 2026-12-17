-- 341 (18 Des 2026, Penjaga sistem): sejak 02:20 WITA robot hitung sering 546 (CPU Time exceeded). Semua rumus melambat
-- ±20% sehingga rumus berat lewat batas, dan karena jadwal 10 menit memanggil semuanya bersamaan lewat satu panggilan induk,
-- satu yang gagal ikut menghentikan kelompok yang belum sempat dihitung.
-- Perubahan (hanya jadwal; rumus & angka tidak berubah):
--   menit 0: Beranda + penjualan otomatis · menit 1: accounting · menit 2: ringkasan (masing-masing dipanggil sendiri)
--   menit 7: rumus ringan (lewat panggilan induk seperti biasa)
--   menit 9: coba ulang SATU rumus berat yang hasilnya terlambat (tidak memanggil apa-apa bila semua segar)
-- Kembali ke cara lama: cron.unschedule 4 jadwal baru, lalu hitung-potret '*/10 * * * *' dengan body {"simpan": true}.
select cron.schedule('hitung-potret-beranda', '*/10 * * * *', $c$
  select net.http_post(url := 'https://ufhuvwfudblbyrwzugaa.supabase.co/functions/v1/hitung-potret',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-moscow-robot-kunci', (select kunci from public.robot_kunci where id = 1)),
    body := '{"simpan": true, "sub": true, "kunci": ["md:beranda", "acc:oto"]}'::jsonb, timeout_milliseconds := 150000)
$c$);
select cron.schedule('hitung-potret-acc', '1-59/10 * * * *', $c$
  select net.http_post(url := 'https://ufhuvwfudblbyrwzugaa.supabase.co/functions/v1/hitung-potret',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-moscow-robot-kunci', (select kunci from public.robot_kunci where id = 1)),
    body := '{"simpan": true, "sub": true, "kunci": ["md:acc", "md:acc:lalu"]}'::jsonb, timeout_milliseconds := 150000)
$c$);
select cron.schedule('hitung-potret-ringkasan', '2-59/10 * * * *', $c$
  select net.http_post(url := 'https://ufhuvwfudblbyrwzugaa.supabase.co/functions/v1/hitung-potret',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-moscow-robot-kunci', (select kunci from public.robot_kunci where id = 1)),
    body := '{"simpan": true, "sub": true, "kunci": ["md:ringkasan"]}'::jsonb, timeout_milliseconds := 150000)
$c$);
select cron.schedule('hitung-potret', '7-59/10 * * * *', $c$
  select net.http_post(url := 'https://ufhuvwfudblbyrwzugaa.supabase.co/functions/v1/hitung-potret',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-moscow-robot-kunci', (select kunci from public.robot_kunci where id = 1)),
    body := jsonb_build_object('simpan', true, 'kunci', jsonb_build_array('md:setuju', 'md:tanpa', 'md:titip', 'md:request', 'md:pantau',
      'md:hrgnaik', 'md:hbb', 'kb:bbr', 'kb:hrgnaik', 'md:mkt', 'md:mkt:lalu', 'md:botol', 'md:pp:prod', 'md:pp:bahan', 'md:prod',
      'md:bbk', 'md:rbb', 'md:rpd', 'md:barang', 'hpp', 'md:pengadaan', 'md:gudang', 'md:beli:lalu', 'md:bh', 'md:bh:lalu', 'stok:semua', 'thp')),
    timeout_milliseconds := 150000)
$c$);
select cron.schedule('hitung-potret-ulang', '9-59/10 * * * *', $c$
  with d (kunci, minta, batas) as (values
    ('md:beranda', '["md:beranda", "acc:oto"]'::jsonb, interval '13 minutes'),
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
