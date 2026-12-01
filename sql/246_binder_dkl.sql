-- 1 Des 2026 (SQL 246): Metallic Binder (BM02) diganti MB DKL-531 + MB DKL-1519; resep Waterbased Netral,
-- Waterbased Black, dan Gesso diperbarui sesuai formula dari manajemen Moscow Supplies.
-- Resep lama disalin dulu ke bahan_resep_arsip. Baris yang tidak dipakai lagi takarannya dibuat 0 (dilewati app), tidak dihapus.
-- Stok bahan baru diisi lewat stok_awal sesuai hitungan fisik (732 kg / 144 kg) sampai pembelian + harganya dicatat.

create table if not exists public.bahan_resep_arsip as select r.*, now() as diarsip, ''::text as alasan from public.bahan_resep r where false;
alter table public.bahan_resep_arsip enable row level security;
insert into public.bahan_resep_arsip select r.*, now(), 'sebelum ganti binder DKL 1 Des 2026' from public.bahan_resep r where btrim(kode_bahan_jadi) in ('BJ06','BJ09','BJ10');

-- bahan baru
insert into public.bahan_baku (baris_sheet, kode, nama_bahan, satuan, stok_awal, stok_minimum, kelompok)
select (select max(baris_sheet) from bahan_baku) + 1, 'BM69', 'MB DKL-531', 'kg', 732, null, 'Bahan Moscow'
where not exists (select 1 from bahan_baku where btrim(kode) = 'BM69');
insert into public.bahan_baku (baris_sheet, kode, nama_bahan, satuan, stok_awal, stok_minimum, kelompok)
select (select max(baris_sheet) from bahan_baku) + 1, 'BM70', 'MB DKL-1519', 'kg', 144, null, 'Bahan Moscow'
where not exists (select 1 from bahan_baku where btrim(kode) = 'BM70');
insert into public.bahan_baku_tambah (kode, nama, satuan, kelompok, pengganti, catatan, oleh)
values ('BM69', 'MB DKL-531', 'kg', 'Bahan Moscow', 'BM02 Metallic Binder', 'dibeli 750 kg, sisa hitung 1 Des 732 kg', 'manajemen Moscow Supplies'),
       ('BM70', 'MB DKL-1519', 'kg', 'Bahan Moscow', 'BM02 Metallic Binder', 'dibeli 150 kg, sisa hitung 1 Des 144 kg', 'manajemen Moscow Supplies');

-- Waterbased Netral (BJ10) & Black (BJ09): binder 12 kg -> DKL-531 9 kg + DKL-1519 3 kg; PTF 290 -> 350 g
update public.bahan_resep set kode_bahan_mentah = 'BM69', nama_bahan_mentah = 'MB DKL-531', takaran_per_produksi = 9, satuan_takaran = 'kg'
 where btrim(kode_bahan_jadi) in ('BJ09','BJ10') and btrim(kode_bahan_mentah) = 'BM02';
insert into public.bahan_resep (baris_sheet, kode_bahan_jadi, nama_bahan_jadi, kode_bahan_mentah, nama_bahan_mentah, takaran_per_produksi, satuan_takaran)
select (select max(baris_sheet) from bahan_resep) + row_number() over (order by j.k), j.k, j.n, 'BM70', 'MB DKL-1519', 3, 'kg'
from (values ('BJ09','Waterbased Black'), ('BJ10','Waterbased Netral')) j(k, n)
where not exists (select 1 from bahan_resep r where btrim(r.kode_bahan_jadi) = j.k and btrim(r.kode_bahan_mentah) = 'BM70');
update public.bahan_resep set takaran_per_produksi = 350 where btrim(kode_bahan_jadi) in ('BJ09','BJ10') and btrim(kode_bahan_mentah) = 'BM32';

-- Gesso (BJ06): air 1,5 kg + 0,96 kg (larutan HEC) = 2,46 kg; HEC 40 -> 70 g; lem reskol dilepas; DKL-531 3,7 kg
update public.bahan_resep set takaran_per_produksi = 2.46 where btrim(kode_bahan_jadi) = 'BJ06' and btrim(kode_bahan_mentah) = 'BM01';
update public.bahan_resep set takaran_per_produksi = 70 where btrim(kode_bahan_jadi) = 'BJ06' and btrim(kode_bahan_mentah) = 'BM33';
update public.bahan_resep set takaran_per_produksi = 0 where btrim(kode_bahan_jadi) = 'BJ06' and btrim(kode_bahan_mentah) in ('BK15','BK16');
insert into public.bahan_resep (baris_sheet, kode_bahan_jadi, nama_bahan_jadi, kode_bahan_mentah, nama_bahan_mentah, takaran_per_produksi, satuan_takaran)
select (select max(baris_sheet) from bahan_resep) + 1, 'BJ06', 'Gesso', 'BM69', 'MB DKL-531', 3.7, 'kg'
where not exists (select 1 from bahan_resep r where btrim(r.kode_bahan_jadi) = 'BJ06' and btrim(r.kode_bahan_mentah) = 'BM69');

-- berat hasil per produksi = jumlah takaran resep baru
update public.bahan_jadi set berat_per_produksi = 36.74 where btrim(kode) = 'BJ10';
update public.bahan_jadi set berat_per_produksi = 39.14 where btrim(kode) = 'BJ09';
update public.bahan_jadi set berat_per_produksi = 10.52 where btrim(kode) = 'BJ06';
