-- 19 Des 2026: kategori "Pembelian barang dagang / impor" dipisah supaya impor dan lokal tidak tercampur.
--   Pembelian barang impor        = barang dari luar negeri: transfer ke supplier / forwarder impor, bill kedua IMP, pajak & bea masuk
--                                   (biasanya dibayar Mike dengan invoice lengkap).
--   Pembelian barang dagang lokal = barang jualan yang dibeli di dalam negeri: Shopee / Tokopedia, toko langsung, supplier lokal.
-- Kelompok laba rugi keduanya tetap "Pembelian barang & bahan", jadi total laporan tidak berubah.

-- 1. daftar kategori
update public.acc_kategori set kategori = 'Pembelian barang impor' where kategori = 'Pembelian barang dagang / impor';
insert into public.acc_kategori (jenis, kategori, kelompok)
select 'Keluar', 'Pembelian barang dagang lokal', 'Pembelian barang & bahan'
where not exists (select 1 from public.acc_kategori where kategori = 'Pembelian barang dagang lokal');

-- 2. riwayat: semua jadi impor dulu, lalu yang lokal dipindah.
--    Impor (16 catatan aktif): PO impor 17 Okt [JUR26000093], bill kedua / forwarder, CV Lintas Nusa, proforma China.
update public.acc_log set kategori = 'Pembelian barang impor' where kategori = 'Pembelian barang dagang / impor';
update public.acc_log set kategori = 'Pembelian barang dagang lokal'
 where kategori = 'Pembelian barang impor' and no not in (
   'TR-261102-024', 'TR-261102-025', 'TR-261102-026', 'TR-261102-027', 'TR-261102-028',
   'TR-261210-036', 'TR-261210-037', 'TR-261210-038', 'TR-261210-039', 'TR-261210-040', 'TR-261210-041', 'TR-261210-042',
   'TR-261116-005', 'TR-261116-006', 'TR-261118-004', 'TR-261208-003')
   and (coalesce(status, 'Aktif') = 'Aktif' or coalesce(keterangan, '') !~* 'impor|import|forwarder|lintas nusa|proforma|commercial invoice|\mimp[0-9]');
update public.bb_bukti b set kategori = coalesce((select a.kategori from public.acc_log a where a.no = split_part(b.acc_no, ',', 1)), 'Pembelian barang impor')
 where b.kategori = 'Pembelian barang dagang / impor';

-- 3. fungsi yang menulis kategori ini
do $$
declare r record; d text; lama constant text := 'Pembelian barang dagang / impor'; imp constant text := 'Pembelian barang impor'; lok constant text := 'Pembelian barang dagang lokal';
begin
  for r in select p.oid, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.prokind = 'f' and pg_get_functiondef(p.oid) like '%' || lama || '%' loop
    d := pg_get_functiondef(r.oid);
    if r.proname in ('_po_bayar_inti', '_plx_bayar_inti', '_plx_cari_telegram') then
      d := replace(d, lama, lok);                                   -- PO lokal & belanja Purchasing lokal
    elsif r.proname = 'po_bayar' then
      d := replace(d, '''' || lama || '''', 'case when o.asal ilike ''impor%'' then ''' || imp || ''' else ''' || lok || ''' end');
    elsif r.proname = 'perlu_tindakan_teks' then
      d := replace(d, '''' || lama || ''', ''Pembelian barang & bahan'')', '''' || imp || ''', ''' || lok || ''', ''Pembelian barang & bahan'')');
      d := replace(d, lama, imp);
    elsif r.proname = 'plx_tercatat_daftar' then
      d := replace(d, '''' || lama || '''', '''' || imp || ''', ''' || lok || '''');
    else
      d := replace(d, lama, imp);                                   -- _impor_bayar_inti, kb_bayar_lanjut, po_biaya_*, bukti_asal_pilih
    end if;
    execute d;
  end loop;
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.prokind = 'f' and pg_get_functiondef(p.oid) like '%' || lama || '%') then
    raise exception 'masih ada fungsi yang memakai nama kategori lama';
  end if;
end $$;
