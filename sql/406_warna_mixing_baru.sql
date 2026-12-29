-- 406 (29 Des 2026): tambah warna mixing / pigment campuran baru dari menu Ubah resep. p_sidik = 'baru', p_id = 'Kelompok|Nama Warna'. Tetap lewat ACC (sql/404).
do $mig$
declare d text; a text; b text;
  procedure_nama text := 'public.bbk_resep_ubah(text, text, jsonb, text, text, text)';
begin
  d := pg_get_functiondef(procedure_nama::regprocedure);
  if d not like '%sql/406%' then
    a := E'  lama := public._bbk_resep_isi(p_jenis, kunci);\n'; if position(a in d) = 0 then raise exception 'pola 1'; end if;
    d := replace(d, a, a || $t$  -- sql/406: warna baru
  if p_jenis = 'warna' and p_sidik = 'baru' then
    v_kel := (select z.kelompok from bahan_warna z where lower(btrim(z.kelompok)) = lower(btrim(split_part(p_id, '|', 1))) limit 1);
    v_nm := public._rapi_spasi(split_part(p_id, '|', 2), 40);
    if v_kel is null then return jsonb_build_object('ok', false, 'pesan', 'Pilih kelompok warnanya.'); end if;
    if length(coalesce(v_nm, '')) < 3 or v_nm !~ '^[A-Za-z0-9][A-Za-z0-9 /&+.-]*$' then return jsonb_build_object('ok', false, 'pesan', 'Tulis nama warna minimal 3 huruf, tanpa tanda baca.'); end if;
    kunci := lower(btrim(v_kel) || '|' || v_nm); pigmen := v_kel ~* 'pigment|pigmen'; lama := coalesce(public._bbk_resep_isi('warna', kunci), '[]');
    if lama = '[]' and pigmen and (exists (select 1 from bahan_jadi z where lower(btrim(z.nama_bahan_jadi)) = lower(v_nm)) or exists (select 1 from bahan_baku z where lower(btrim(z.nama_bahan)) = lower(v_nm) and z.kelompok <> 'Pigment Campuran')) then
      return jsonb_build_object('ok', false, 'pesan', '"' || v_nm || '" sudah dipakai sebagai nama bahan lain. Pakai nama lain.'); end if;
  end if;
$t$);
    a := $t$  if md5(lama::text) is distinct from p_sidik then$t$; if position(a in d) = 0 then raise exception 'pola 2'; end if;
    d := replace(d, a, $t$  if p_sidik = 'baru' and lama <> '[]' then return jsonb_build_object('ok', false, 'pesan', 'Warna ' || v_nm || ' sudah ada di ' || v_kel || '. Ubah resepnya dari daftar.'); end if;
  if p_sidik is distinct from 'baru' and md5(lama::text) is distinct from p_sidik then$t$);
    a := 'PERUBAHAN RESEP MENUNGGU ACC'; if position(a in d) = 0 then raise exception 'pola 3'; end if;
    d := replace(d, 'E''🧪 <b>' || a || '</b>', '''🧪 <b>'' || case when lama = ''[]'' then ''WARNA BARU'' else ''PERUBAHAN RESEP'' end || E'' MENUNGGU ACC</b>');
    a := '''Perubahan resep '' || v_nm || '' terkirim'; if position(a in d) = 0 then raise exception 'pola 4'; end if;
    d := replace(d, a, 'case when lama = ''[]'' then ''Warna baru '' else ''Perubahan resep '' end || v_nm || '' terkirim');
    d := replace(d, 'Sampai disetujui, resep lama tetap dipakai.''', ''' || case when lama = ''[]'' then ''Warna ini bisa dipakai setelah disetujui.'' else ''Sampai disetujui, resep lama tetap dipakai.'' end');
    a := E'  else\n    select array_agg(id order by baris_sheet nulls last, id) into ids from bahan_warna'; if position(a in d) = 0 then raise exception 'pola 5'; end if;
    d := replace(d, a, $t$  else
    -- pigment campuran punya stok sendiri di daftar bahan (satuan gram)
    if lama = '[]' and pigmen and not exists (select 1 from bahan_baku z where lower(btrim(z.nama_bahan)) = lower(v_nm)) then
      insert into bahan_baku (kode, nama_bahan, satuan, stok_awal, stok_minimum, kelompok)
      select 'BM' || lpad((coalesce(max((substring(btrim(kode) from '^BM(\d+)$'))::int), 0) + 1)::text, 2, '0'), v_nm, 'gram', 0, null, 'Pigment Campuran' from bahan_baku where btrim(kode) ~ '^BM\d+$';
    end if;
$t$ || substr(a, 8));
    a := '''Resep '' || v_nm || '' tersimpan dan langsung dipakai'; if position(a in d) = 0 then raise exception 'pola 6'; end if;
    d := replace(d, a, 'case when lama = ''[]'' then ''Warna baru '' else ''Resep '' end || v_nm || '' tersimpan dan langsung dipakai');
    d := replace(d, ' Resep lama ada di riwayat.''', ''' || case when lama = ''[]'' then '''' else '' Resep lama ada di riwayat.'' end');
    execute d;
  end if;

  d := pg_get_functiondef('public.bbk_resep_putus(bigint, text, text, text)'::regprocedure);
  if d not like '%sql/406%' then
    a := 'r := public.bbk_resep_ubah(a.jenis, a.kunci, a.baru, md5(a.lama::text), a.alasan, a.oleh);'; if position(a in d) = 0 then raise exception 'pola putus'; end if;
    d := replace(d, a, $t$-- sql/406: lama kosong = warna baru; nama dengan huruf besarnya diambil dari a.nama ("Nama (Kelompok)")
    r := public.bbk_resep_ubah(a.jenis, case when a.lama = '[]' then split_part(a.kunci, '|', 1) || '|' || regexp_replace(a.nama, ' \([^()]*\)$', '') else a.kunci end, a.baru, case when a.lama = '[]' then 'baru' else md5(a.lama::text) end, a.alasan, a.oleh);$t$);
    d := replace(d, 'Resep lama tetap dipakai.''', ''' || case when a.lama = ''[]'' then ''Warna itu tidak ditambahkan.'' else ''Resep lama tetap dipakai.'' end');
    execute d;
  end if;

  -- warna yang ada di produk tapi belum punya resep: produksinya tidak memotong stok bahan
  d := pg_get_functiondef('public.bbk_resep_data()'::regprocedure);
  if d not like '%''kosong''%' then
    a := E'    ''riwayat'', ('; if position(a in d) = 0 then raise exception 'pola data'; end if;
    d := replace(d, a, $t$    'kosong', (select coalesce(jsonb_agg(jsonb_build_object('kel', kel, 'w', initcap(w), 'k', k) order by kel, w), '[]') from (
        select pb.kelompok_warna kel, public._rapi_warna(v.x) w, string_agg(pb.kode_produk, ', ' order by pb.kode_produk) k
          from produk_berat pb join barang_order b on upper(btrim(b.kode)) = pb.kode_produk, unnest(string_to_array(b.varian_warna, ',')) v(x)
         where coalesce(pb.kelompok_warna, '') <> '' and nullif(pb.bahan_jadi, '') is null and public._rapi_warna(v.x) not in ('', 'LAINNYA')
           and not (public._rapi_warna(v.x) = any (select public._rapi_warna(q) from unnest(string_to_array(coalesce(b.varian_nonaktif, ''), ',')) q))
         group by 1, 2) p
       where not exists (select 1 from bahan_warna z where z.kelompok = p.kel and upper(btrim(z.nama_warna)) = upper(p.w)) and not exists (select 1 from bahan_jadi j where upper(j.nama_bahan_jadi) = upper(p.kel || ' ' || p.w))),
$t$ || a);
    execute d;
  end if;
end $mig$;
