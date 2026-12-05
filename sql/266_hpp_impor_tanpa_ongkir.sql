-- 5 Des 2026: HPP otomatis saat terima barang PO impor.
-- PO impor dicatat dengan harga supplier di Cina saja; ongkir/biaya impor tidak masuk po_biaya.
-- Akibatnya HPP otomatis jadi terlalu rendah (contoh S02: PO Rp4.000, HPP sebenarnya Rp6.500 menurut manajemen).
-- Mulai sekarang: PO impor yang belum punya biaya PO tidak mengubah HPP otomatis; HPP tetap, dan pesan
-- terima barang menyebutkannya supaya manajemen Moscow Supplies mengisi HPP lewat Master Data.
do $$
declare d text := pg_get_functiondef('public.gudang_terima_po'::regproc); a text; b text;
begin
  if position('impor_lewat' in d) > 0 then return; end if;
  a := 'declare v_brg numeric; v_biaya numeric; r2 record; t2 jsonb; unit numeric; hj numeric; acu numeric; lp jsonb; begin';
  b := 'declare v_brg numeric; v_biaya numeric; r2 record; t2 jsonb; unit numeric; hj numeric; acu numeric; lp jsonb; impor_lewat text := ''''; begin';
  if position(a in d) = 0 then raise exception 'pola 1'; end if; d := replace(d, a, b);

  a := 'if r2.h <= 0 or r2.q <= 0 then continue; end if;';
  b := 'if r2.h <= 0 or r2.q <= 0 then continue; end if;
      if coalesce(o.asal, '''') ilike ''impor%'' and v_biaya = 0 then
        impor_lewat := impor_lewat || case when impor_lewat = '''' then '''' else '', '' end || r2.k;
        continue;
      end if;';
  if position(a in d) = 0 then raise exception 'pola 2'; end if; d := replace(d, a, b);

  a := '    end loop;
  end;
  if total_bonus > 0 then';
  b := '    end loop;
    if impor_lewat <> '''' then
      tambah := tambah || '' HPP '' || impor_lewat || '' tidak diubah otomatis karena PO impor belum mencatat ongkir/biaya impor. Manajemen Moscow Supplies mengisi HPP-nya di Master Data.'';
    end if;
  end;
  if total_bonus > 0 then';
  if position(a in d) = 0 then raise exception 'pola 3'; end if; d := replace(d, a, b);
  execute d;
end $$;
