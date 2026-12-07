-- 7 Des 2026 (SQL 272): resep Finisher Gloss (BJ13) diganti sesuai formula baru dari manajemen Moscow Supplies:
--   PU 470 7 kg, MB PVA 1 kg, air 2 kg, defoamer 30 g, biocide 30 g (total 10,06 kg per produksi).
-- Resep lama (Biovarnish gloss 6 kg + air 4 kg) disalin ke bahan_resep_arsip; Biovarnish gloss dibuat 0 (dilewati app), tidak dihapus.
insert into public.bahan_resep_arsip select r.*, now(), 'sebelum ganti resep Finisher Gloss 7 Des 2026' from public.bahan_resep r where btrim(kode_bahan_jadi) = 'BJ13';
update public.bahan_resep set takaran_per_produksi = 0 where btrim(kode_bahan_jadi) = 'BJ13' and btrim(kode_bahan_mentah) = 'BM40';
update public.bahan_resep set takaran_per_produksi = 2, satuan_takaran = 'kg' where btrim(kode_bahan_jadi) = 'BJ13' and btrim(kode_bahan_mentah) = 'BM01';
insert into public.bahan_resep (baris_sheet, kode_bahan_jadi, nama_bahan_jadi, kode_bahan_mentah, nama_bahan_mentah, takaran_per_produksi, satuan_takaran)
select (select max(baris_sheet) from public.bahan_resep) + row_number() over (order by b.u), 'BJ13', 'Finisher Gloss', b.k, b.n, b.q, b.s
from (values (1, 'BM03', 'PU 470 (Gloss)', 7::numeric, 'kg'), (2, 'BM71', 'MB PVA', 1, 'kg'), (3, 'BM36', 'Defoamer', 30, 'gram'), (4, 'BM34', 'Biocide', 30, 'gram')) b(u, k, n, q, s)
where not exists (select 1 from public.bahan_resep r where btrim(r.kode_bahan_jadi) = 'BJ13' and btrim(r.kode_bahan_mentah) = b.k);
update public.bahan_jadi set berat_per_produksi = 10.06 where btrim(kode) = 'BJ13';
