-- 415: layar kas kasir memakai tutup buku TERAKHIR tiap bulan saja.
-- Sebelumnya setiap baris "Ditutup" dijumlah, jadi bulan yang dibuka lalu ditutup lagi membuat penjualan tunainya terhitung berulang.
do $do$
declare d text; e text;
begin
  select pg_get_functiondef(p.oid) into strict d from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'toko_kas';
  e := replace(d, 'with tutup as (select bulan from tutup_buku where status = ''Ditutup'')',
                  'with akhir as (select distinct on (bulan) bulan, status, oto from tutup_buku order by bulan, waktu desc, id desc),
  tutup as (select bulan from akhir where status = ''Ditutup'')');
  e := replace(e, 'from tutup_buku b, jsonb_array_elements(', 'from akhir b, jsonb_array_elements(');
  if position('with akhir as' in e) = 0 or position('from akhir b' in e) = 0 then raise exception 'toko_kas berubah, periksa dulu'; end if;
  execute e;
end $do$;
