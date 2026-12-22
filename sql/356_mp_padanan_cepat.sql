-- 356 (23 Des 2026): daftar "Belum diatur" di Cetak resi butuh 8,6 detik untuk 113 pesanan, melewati batas server 8 detik, jadi layarnya kosong.
-- Penyebab: _kp_barang mencari padanan dengan membaca seluruh mp_padanan untuk tiap barang. Indeks ini membuat pencariannya langsung.
create index if not exists mp_padanan_kunci_cepat on public.mp_padanan ((upper(public._mp_t(nama_produk, 250) || '|' || public._mp_t(coalesce(variasi, ''), 120))), waktu desc)
  where coalesce(status, '') <> 'Diabaikan' and coalesce(kode, '') <> '';
analyze public.mp_padanan;
