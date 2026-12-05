-- 268 (5 Des 2026): uang tunai Toko Offline yang diambil Mike dicatat sebagai "Biaya lain-lain" (bukan Pembagian laba).
-- toko_kas mengenali gerak 'mike' dari keterangan "Uang tunai Toko Offline diambil Mike".
do $$
declare d text; a text; b text;
begin
  d := pg_get_functiondef('public.toko_kas_ambil'::regproc);
  a := $x$ket := 'Uang tunai Toko Offline diambil Mike (pribadi)'$x$; b := $x$ket := 'Uang tunai Toko Offline diambil Mike'$x$;
  if position(a in d) = 0 then raise exception 'pola 1'; end if; d := replace(d, a, b);
  a := $x$'Keluar', 'Kas Toko Offline', 'Pembagian laba (dividen)'$x$; b := $x$'Keluar', 'Kas Toko Offline', 'Biaya lain-lain'$x$;
  if position(a in d) = 0 then raise exception 'pola 2'; end if; d := replace(d, a, b);
  execute d;
  d := pg_get_functiondef('public.toko_kas'::regproc);
  a := $x$when a.jenis = 'Keluar' and a.kategori = 'Pembagian laba (dividen)' then 'mike'$x$;
  b := $x$when a.jenis = 'Keluar' and a.keterangan like 'Uang tunai Toko Offline diambil Mike%' then 'mike'$x$;
  if position(a in d) = 0 then raise exception 'pola 3'; end if;
  execute replace(d, a, b);
end $$;
