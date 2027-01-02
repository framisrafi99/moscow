-- 416: pigment yang sudah ada di daftar bahan (mis. yang biasanya dibeli jadi) boleh punya resep Mixing pigment.
-- Hasilnya menambah stok pigment yang sama, lalu dipakai bersama oleh semua produk. Sebelumnya ditolak karena namanya sudah ada,
-- sehingga staf harus mencatat di Mixing warna dan memilih satu produk.
do $do$
declare d text; e text;
  lama text := 'lower(btrim(z.nama_bahan)) = lower(v_nm) and z.kelompok <> ''Pigment Campuran'')';
  baru text := 'lower(btrim(z.nama_bahan)) = lower(v_nm) and coalesce(z.kelompok, '''') not in (''Pigment Campuran'', ''Pigment''))';
begin
  select pg_get_functiondef(p.oid) into strict d from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'bbk_resep_ubah';
  if length(d) - length(replace(d, lama, '')) <> length(lama) then raise exception 'bbk_resep_ubah berubah, periksa dulu'; end if;
  e := replace(d, lama, baru);
  execute e;
end $do$;
