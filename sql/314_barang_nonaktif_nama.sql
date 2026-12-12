-- 12 Des 2026: tab "Dead stok" diganti nama menjadi "Barang nonaktif" (keputusan manajemen).
-- Hanya teks pesan dan jenis di riwayat perubahan; tabel dan fungsi tetap (barang_dead_*).
do $$
declare f text; d text;
begin
  foreach f in array array['public.barang_dead_pindah(text,text,text)', 'public.barang_dead_pulihkan(text,text,text)'] loop
    d := pg_get_functiondef(f::regprocedure);
    d := replace(d, 'dipindah ke dead stok dan tidak muncul lagi di daftar barang. Bisa dipulihkan kapan saja dari tab Dead stok.', 'sekarang nonaktif dan tidak muncul lagi di daftar barang. Bisa dipulihkan kapan saja dari tab Barang nonaktif.');
    d := replace(d, ' sudah ada di dead stok.', ' sudah nonaktif.');
    d := replace(d, ' tidak ada di dead stok.', ' tidak ada di daftar barang nonaktif.');
    d := replace(d, 'Dead stok hanya untuk barang yang stoknya sudah 0', 'Barang nonaktif hanya untuk barang yang stoknya sudah 0');
    d := replace(d, '''Dead stok'', v_k', '''Barang nonaktif'', v_k');
    d := replace(d, '''Aktif'', ''Dead stok''', '''Aktif'', ''Nonaktif''');
    d := replace(d, '''Pulih dari dead stok''', '''Barang aktif lagi''');
    d := replace(d, '''Dead stok'', ''Aktif''', '''Nonaktif'', ''Aktif''');
    execute d;
  end loop;
  update md_ubah_log set jenis = 'Barang nonaktif', baru = 'Nonaktif' where jenis = 'Dead stok';
  update app_pembaruan set judul = 'Tab Barang nonaktif',
    isi = E'- Di Pengaturan ada tab baru "Barang nonaktif" untuk barang yang tidak dijual lagi.\n- Barang tidak dihapus: datanya disimpan dan tidak muncul lagi di daftar barang semua aplikasi.\n- Tombol "Pulihkan" mengembalikan barang ke daftar barang persis seperti semula.\n- Syaratnya: stok semua lokasi sudah 0 dan barang tidak dipasangkan ke produk marketplace.\n- Sudah dinonaktifkan: K009 Kenka Bond 1 liter dan S06 Sikat kawat set 3 pcs kuning.'
   where judul = 'Tab Dead stok';
end $$;
