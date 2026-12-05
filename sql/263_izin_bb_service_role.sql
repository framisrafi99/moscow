-- 263 (Penjaga sistem, 5 Des 2026): izin service_role yang kurang untuk fungsi bukti bayar.
-- sql/215 dan sql/220 hanya me-revoke dari public/anon/authenticated, tanpa grant ke service_role,
-- sehingga Admin Accounting (tg-tombol/bukti.ts) ditolak "permission denied" saat memanggil:
--   bb_order_terbuka (calon order untuk bukti uang masuk), bb_order_bayar & bb_catat_masuk (tombol catat uang masuk),
--   bb_pecah (bukti dipecah: harga Purchasing disesuaikan + barang tambahan).
grant execute on function public.bb_order_terbuka(numeric, text) to service_role;
grant execute on function public.bb_order_bayar(bigint, text, text) to service_role;
grant execute on function public.bb_catat_masuk(bigint, text) to service_role;
grant execute on function public.bb_pecah(bigint, jsonb, numeric, text, text) to service_role;

insert into public.sql_terpasang (file, dipasang, cara, catatan)
select '263_izin_bb_service_role.sql', now(), 'Penjaga sistem', 'Grant execute service_role: bb_order_terbuka, bb_order_bayar, bb_catat_masuk, bb_pecah'
where not exists (select 1 from public.sql_terpasang where file = '263_izin_bb_service_role.sql');
