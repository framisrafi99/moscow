-- 1 Des 2026 (SQL 252): pesan Telegram "AUDIT PERUSAHAAN" dimatikan atas permintaan manajemen Moscow Supplies
-- (terkirim setiap jam, 168 pesan dalam 7 hari dengan isi hampir sama). Audit tetap dihitung tiap jam (cron agen-audit-ringkas)
-- dan tetap bisa dilihat di Master Data › Pusat agen › Audit. Untuk menyalakan lagi:
--   alter table public.hasil_hitung enable trigger hasil_hitung_audit_tg;
alter table public.hasil_hitung disable trigger hasil_hitung_audit_tg;
