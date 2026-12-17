-- 17 Des 2026: stok bahan jadi Kenka Klin (BJ08) ikut dihitung di menu "Cat dasar".
-- 1) K010/K011/K012 didaftarkan berat isinya (1 liter = 1 kg), jadi setiap laporan produksi botol
--    memotong Kenka Klin otomatis lewat _warna_potong (jalur produk_berat.bahan_jadi, sama seperti Filler/Gesso).
-- 2) Pembotolan 11 Okt-16 Des (sebelum terdaftar) dicatat sekali sebagai penyesuaian, supaya sisa tidak membengkak.
-- 3) Penjualan curah 30 L ke Zealwash (INV-261216-001) dicatat keluar.
-- hasil_gram = 0 pada baris 2 dan 3 supaya tidak terhitung sebagai hasil campur warna.
-- Sisa ini perkiraan sampai Ronny menimbang sisa sabun; selisih timbang dicatat sebagai penyesuaian berikutnya.

insert into public.produk_berat (kode_produk, gram_per_pcs, kelompok_warna, bahan_jadi, catatan) values
  ('K010', 100, null, 'Kenka Klin / Sabun Cuci Sepatu', 'Kenka Klin 100ml, 1 liter = 1 kg'),
  ('K011', 1000, null, 'Kenka Klin / Sabun Cuci Sepatu', 'Kenka Klin 1 liter, 1 liter = 1 kg'),
  ('K012', 5000, null, 'Kenka Klin / Sabun Cuci Sepatu', 'Kenka Klin 5 liter, 1 liter = 1 kg')
on conflict (kode_produk) do update set gram_per_pcs = excluded.gram_per_pcs, bahan_jadi = excluded.bahan_jadi, catatan = excluded.catatan, diubah = now();

insert into public.bahan_warna_log (tanggal, warna, hasil_gram, dasar, dasar_terpakai_gram, waktu_masuk, pengisi, catatan, kelompok)
select '2026-12-16', 'Pembotolan sebelum 17 Des', 0, 'Kenka Klin / Sabun Cuci Sepatu', 783000, now(), 'manajemen (penyesuaian)',
       'Penyesuaian: pembotolan Kenka Klin 11 Okt-16 Des dari laporan produksi (K010 220 btl, K011 531 btl, K012 46 btl) = 783 kg', 'Penyesuaian'
where not exists (select 1 from public.bahan_warna_log where catatan like 'Penyesuaian: pembotolan Kenka Klin 11 Okt-16 Des%');

insert into public.bahan_warna_log (tanggal, warna, hasil_gram, dasar, dasar_terpakai_gram, waktu_masuk, pengisi, catatan, kelompok)
select '2026-12-16', 'Jual curah Zealwash', 0, 'Kenka Klin / Sabun Cuci Sepatu', 30000, now(), 'manajemen',
       'Dijual curah tanpa label 30 L ke Zealwash, INV-261216-001', 'Jual curah'
where not exists (select 1 from public.bahan_warna_log where catatan like '%INV-261216-001%' and dasar = 'Kenka Klin / Sabun Cuci Sepatu');
