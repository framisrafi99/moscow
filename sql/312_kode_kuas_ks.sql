-- 12 Des 2026: kode Kuas K01-K19 diganti menjadi KS01-KS19 (keputusan manajemen), supaya tidak tertukar
-- dengan kode Kenka K001-K018 (mis. K012 Kenka Klin 5 liter vs K12 Kuas V-TEC A0107).
-- Diganti di semua kolom "kode" (daftar barang, stok, penjualan, gudang, order, padanan marketplace,
-- HPP, pengadaan) termasuk catatan Oktober-November, supaya stok tetap tersambung. Angka tidak berubah.
-- Tidak diubah: hpp_medan.kode_lama (di Medan K01-K07 dulu kode lama produk Kenka), laporan final/arsip
-- bulan yang sudah ditutup, kunci bagi hasil, antrean efek yang sudah selesai, jejak hapus, dan teks catatan.
-- Pemicu bh_jaga (kunci bagi hasil consignment) dimatikan sebentar hanya di dalam transaksi ini,
-- karena penggantian kode tidak mengubah jumlah/nilai penjualan yang sudah disetor.
do $$
declare r record; n int; total int := 0; rincian text := '';
begin
  if exists (select 1 from barang_order where upper(btrim(kode)) ~ '^KS\d+$') then
    raise exception 'Sudah ada kode KS di daftar barang; penggantian dibatalkan.';
  end if;
  if exists (select 1 from barang_order where upper(btrim(kode)) ~ '^K(0[1-9]|1[0-9])$' and coalesce(kategori, '') <> 'Produk Kuas') then
    raise exception 'Ada kode K01-K19 yang bukan kategori Produk Kuas; penggantian dibatalkan.';
  end if;

  alter table toko_jual_log disable trigger bh_jaga;

  for r in
    select c.table_name t from information_schema.columns c
      join information_schema.tables tb on tb.table_schema = c.table_schema and tb.table_name = c.table_name
     where c.table_schema = 'public' and tb.table_type = 'BASE TABLE' and c.column_name = 'kode' and c.data_type = 'text'
       and c.table_name not in ('laporan_final', 'laporan_arsip', 'bh_kunci', 'efek_antre', 'hapus_jejak')
  loop
    execute format($q$update public.%I set kode = regexp_replace(kode, '^K(0[1-9]|1[0-9])(?![0-9A-Za-z])', 'KS\1')
                      where kode ~ '^K(0[1-9]|1[0-9])([^0-9A-Za-z]|$)'$q$, r.t);
    get diagnostics n = row_count;
    if n > 0 then total := total + n; rincian := rincian || r.t || ' ' || n || ', '; end if;
  end loop;

  -- kode di dalam data JSON (nota kasir, hasil hitung tersimpan)
  update kasir_nota set items = regexp_replace(items::text, '"K(0[1-9]|1[0-9])(?=["|\-])', '"KS\1', 'g')::jsonb
   where items::text ~ '"K(0[1-9]|1[0-9])["|\-]';
  get diagnostics n = row_count; total := total + n; rincian := rincian || 'kasir_nota ' || n || ', ';
  update hasil_hitung set data = regexp_replace(data::text, '"K(0[1-9]|1[0-9])(?=["|\-])', '"KS\1', 'g')::jsonb
   where data::text ~ '"K(0[1-9]|1[0-9])["|\-]' and kunci <> 'agen:audit';
  get diagnostics n = row_count; total := total + n; rincian := rincian || 'hasil_hitung ' || n;

  alter table toko_jual_log enable trigger bh_jaga;

  delete from halaman_cache where kunci is not null;
  raise notice 'kode kuas diganti: % baris (%)', total, rincian;
end $$;

-- kode otomatis untuk produk Kuas baru memakai awalan KS
CREATE OR REPLACE FUNCTION public._produk_awalan(p_kat text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
AS $function$
  -- 27 Nov 2026: pola kode per kategori (dipakai untuk kode otomatis produk baru).
  -- 12 Des 2026: Produk Kuas memakai awalan KS (sebelumnya K, tertukar dengan Kenka K0).
  select case btrim(coalesce(p_kat, ''))
    when 'Produk Kuas' then 'KS' when 'Produk Sikat' then 'S' when 'Produk Retail' then 'R' when 'Produk Cat Moscow' then 'M'
    when 'Produk Kenka by Moscow' then 'K0' when 'Produk Benang' then 'B' when 'Produk Tali Sepatu' then 'T' when 'Produk Electric' then 'E' end
$function$;
