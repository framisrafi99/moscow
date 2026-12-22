-- 349 (22 Des 2026): pengajuan bagian Gudang yang sudah punya PO tidak bisa ditandai Diterima dari Master Data.
-- Penerimaan barang gudang dicatat Daffa lewat "Terima PO" (gudang_terima_po): stok Gudang Utama bertambah dan pengajuan
-- yang terhubung ke PO itu otomatis berstatus Diterima. Pengajuan Gudang tanpa PO tetap bisa ditandai dari Master Data.
do $do$
declare d text; baru text;
begin
  d := pg_get_functiondef('public.pengadaan_aksi(text,jsonb,jsonb,text,text,text,text)'::regprocedure);
  if position('lewat Terima PO' in d) = 0 then
    baru := replace(d, $a$      lewat := lewat || (x.no || ' (barang ' || (select public._rapi_spasi(z.bagian, 40) from pengadaan_ajuan z where z.id = x.id) || ': penerimaan dicatat staf di aplikasinya supaya stok bertambah)'); continue;
    end if;$a$,
      $a$      lewat := lewat || (x.no || ' (barang ' || (select public._rapi_spasi(z.bagian, 40) from pengadaan_ajuan z where z.id = x.id) || ': penerimaan dicatat staf di aplikasinya supaya stok bertambah)'); continue;
    end if;
    if aksi = 'terima' and exists (select 1 from pengadaan_ajuan z where z.id = x.id and public._rapi_spasi(z.bagian, 40) = 'Gudang' and coalesce(z.ref_po_supplier, '') ~ 'PO-[0-9]{6}-[0-9]{3}') then
      lewat := lewat || (x.no || ' (barang Gudang: diterima Gudang Utama lewat Terima PO supaya stok bertambah)'); continue;
    end if;$a$);
    if baru = d then raise exception 'tambalan pengadaan_aksi (gudang) tidak cocok'; end if;
    execute baru;
  end if;
end $do$;
