-- 256 (2 Des 2026): gaji yang ditahan manajemen (menunggu keputusan) tidak bisa dicentang "sudah ditransfer"
-- dan tidak ikut tombol "Centang semua" / "Kirim slip ke semua". Diterapkan langsung lewat SQL editor:
--   kolom gaji_staf.gaji_ditahan, gaji_staf_daftar mengirim 'th', gaji_transfer_tandai menolak bila ditahan.
-- Awal: Michael Bogaard dan Francois Junior Bogaard ditahan (gaji Direksi menunggu meeting manajemen).
alter table public.gaji_staf add column if not exists gaji_ditahan boolean not null default false;
