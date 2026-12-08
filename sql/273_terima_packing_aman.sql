-- 273 (8 Des 2026): terima barang "Packaging & lainnya" dari pengajuan (form produksi > Pengajuan pembelian).
-- Dulu tombol "Diterima" hanya menandai pengajuan; stok packing (packing_log) harus dicatat manual lagi di menu Packing,
-- sehingga rawan tercatat dua kali atau terlewat. Sekarang:
--  * Barang yang ada di daftar packing langsung masuk stok packing (packing_log Masuk, catatan "[PG-...]") dalam transaksi yang sama.
--  * Kalau dalam 10 hari terakhir sudah ada catatan Masuk manual dengan barang & jumlah sama, tidak ditambah lagi (hanya ditandai diterima).
--  * Catat Masuk manual di menu Packing ditolak kalau barang & jumlah yang sama baru saja masuk dari pengajuan (3 hari).
--  * Pengajuan yang sudah Diterima tidak bisa diterima lagi (sudah ada sebelumnya, dikunci advisory lock).
do $$
declare d text; a text; b text;
begin
  d := pg_get_functiondef('public.ptr_tandai_terima'::regproc);
  if position('packing_log' in d) > 0 then return; end if;
  a := $x$coalesce(a.ref_po_supplier, '') ref, public._rapi_spasi(a.bagian, 40) bg$x$;
  b := $x$coalesce(a.ref_po_supplier, '') ref, public._rapi_spasi(a.bagian, 40) bg, public._rapi_spasi(a.kelompok, 40) kel, a.waktu_pesan wp$x$;
  if position(a in d) = 0 then raise exception 'pola 1'; end if; d := replace(d, a, b);
  a := $x$  if x.baris_sheet is not null then perform public._ubah_catat('pengadaan_ajuan', x.id, array['status', 'ref_po_supplier', 'waktu_terima']); end if;$x$;
  b := $x$  -- 8 Des 2026: barang packing langsung masuk stok packing (sekali saja).
  if p_app = 'produksi' and x.kel = 'Packaging & lainnya' then
    declare pb bigint; dobel bigint; hb numeric; sup text;
    begin
      select id into pb from packing_barang where aktif and lower(btrim(nama)) = lower(btrim(regexp_replace(coalesce(x.n, ''), ' · [A-Z0-9 ]+$', ''))) order by id limit 1;
      if pb is not null then
        select l.id into dobel from packing_log l where l.barang_id = pb and l.jenis = 'Masuk' and not coalesce(l.batal, false) and l.qty = q
           and (coalesce(l.catatan, '') like '[' || x.no || ']%' or (coalesce(l.catatan, '') !~ '^\[PG-' and l.waktu >= greatest(coalesce(x.wp, now() - interval '10 days'), now() - interval '10 days')))
         order by l.id desc limit 1;
        if dobel is null then
          begin hb := nullif(replace(substring(x.ref from 'Rp ([0-9.]+)'), '.', ''), '')::numeric; exception when others then hb := null; end;
          sup := nullif(btrim(split_part(x.ref, ' · ', 4)), '');
          insert into packing_log (tanggal, jenis, barang_id, qty, harga_total, supplier, catatan, oleh)
          values ((now() at time zone 'Asia/Makassar')::date, 'Masuk', pb, q, hb, left(sup, 60), '[' || x.no || '] diterima dari pengajuan (' || v_nama || ')',
                  lower(coalesce(auth.jwt() ->> 'email', '')));
          ket := 'masuk stok packing';
        else
          ket := 'stok packing sudah dicatat manual, tidak ditambah lagi';
        end if;
      end if;
    end;
  end if;
  if x.baris_sheet is not null then perform public._ubah_catat('pengadaan_ajuan', x.id, array['status', 'ref_po_supplier', 'waktu_terima']); end if;$x$;
  if position(a in d) = 0 then raise exception 'pola 2'; end if; d := replace(d, a, b);
  execute d;

  d := pg_get_functiondef('public._packing_catat_inti'::regproc);
  if position('dari pengajuan' in d) > 0 then return; end if;
  a := $x$  v_stok := public.packing_stok(p_barang);$x$;
  b := $x$  -- 8 Des 2026: cegah barang dari pengajuan dicatat masuk dua kali.
  if p_jenis = 'Masuk' then
    declare pg text;
    begin
      select substring(l.catatan from '^\[(PG-[^\]]+)\]') into pg from packing_log l
       where l.barang_id = p_barang and l.jenis = 'Masuk' and not coalesce(l.batal, false) and l.qty = p_qty
         and coalesce(l.catatan, '') ~ '^\[PG-' and l.waktu > now() - interval '3 days' order by l.id desc limit 1;
      if pg is not null and coalesce(p_catatan, '') !~* 'lain|beda|tambahan' then
        return json_build_object('ok', false, 'pesan', 'Barang ini dengan jumlah yang sama sudah masuk stok dari pengajuan ' || pg
          || ' (tombol Diterima). Tidak perlu dicatat lagi. Kalau memang pembelian lain, tulis "pembelian lain" di catatan.');
      end if;
    end;
  end if;
  v_stok := public.packing_stok(p_barang);$x$;
  if position(a in d) = 0 then raise exception 'pola 3'; end if;
  execute replace(d, a, b);
end $$;
