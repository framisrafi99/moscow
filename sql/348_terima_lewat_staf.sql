-- 348 (22 Des 2026): pengajuan bagian Bahan Baku dan Produksi tidak bisa ditandai Diterima dari Master Data / Purchasing.
-- Alasannya: tombol itu hanya mengubah status, tidak menambah stok (kasus Metallic Binder PG-261219-001, 22 Des).
-- Penerimaan dicatat staf yang memegang barang: Bahan Baku lewat form Pembelian -> Sampai (bbk_beli / bbk_sampai),
-- Produksi lewat aplikasi Produksi (barang masuk / Diterima). Keduanya menambah stok dan menutup pengajuan.
do $do$
declare d text; baru text;
begin
  d := pg_get_functiondef('public.pengadaan_aksi(text,jsonb,jsonb,text,text,text,text)'::regprocedure);
  if position('dicatat staf di aplikasinya' in d) = 0 then
    baru := replace(d, $a$    if boleh is null or not (x.st = any (boleh)) then lewat := lewat || (x.no || ' (' || x.st || ')'); continue; end if;$a$,
      $a$    if boleh is null or not (x.st = any (boleh)) then lewat := lewat || (x.no || ' (' || x.st || ')'); continue; end if;
    if aksi = 'terima' and exists (select 1 from pengadaan_ajuan z where z.id = x.id and public._rapi_spasi(z.bagian, 40) in ('Bahan Baku', 'Produksi')) then
      lewat := lewat || (x.no || ' (barang ' || (select public._rapi_spasi(z.bagian, 40) from pengadaan_ajuan z where z.id = x.id) || ': penerimaan dicatat staf di aplikasinya supaya stok bertambah)'); continue;
    end if;$a$);
    if baru = d then raise exception 'tambalan pengadaan_aksi tidak cocok'; end if;
    execute baru;
  end if;
end $do$;
