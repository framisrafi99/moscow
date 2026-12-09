-- 9 Des 2026 (SQL 274): resep Waterbased Netral/Plain (BJ10) dan Waterbased Black (BJ09) diperbarui sesuai formula terbaru
-- dari manajemen Moscow Supplies: Biocide 120 -> 300 gram, PTF 350 -> 330 gram (bahan lain tetap).
-- Total per produksi: Netral 36,90 kg; Black 39,30 kg. Resep lama disalin ke bahan_resep_arsip.
insert into public.bahan_resep_arsip select r.*, now(), 'sebelum resep waterbased 9 Des 2026' from public.bahan_resep r where btrim(kode_bahan_jadi) in ('BJ09','BJ10');
update public.bahan_resep set takaran_per_produksi = 300, satuan_takaran = 'gram' where btrim(kode_bahan_jadi) in ('BJ09','BJ10') and btrim(kode_bahan_mentah) = 'BM34';
update public.bahan_resep set takaran_per_produksi = 330, satuan_takaran = 'gram' where btrim(kode_bahan_jadi) in ('BJ09','BJ10') and btrim(kode_bahan_mentah) = 'BM32';
update public.bahan_jadi set berat_per_produksi = 36.9 where btrim(kode) = 'BJ10';
update public.bahan_jadi set berat_per_produksi = 39.3 where btrim(kode) = 'BJ09';
