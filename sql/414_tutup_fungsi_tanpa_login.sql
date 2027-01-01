-- 414: fungsi yang tidak dipakai halaman tanpa login ditutup dari peran anon (terpasang 2 Jan 2027, nama migrasi 412_tutup_fungsi_tanpa_login).
-- Tetap terbuka: halaman order pelanggan (order_*) dan slip gaji (slip_baca), keduanya memakai kode rahasia di link.
do $do$
declare r record; sisa text;
begin
  for r in select p.oid::regprocedure f from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prosecdef
             and has_function_privilege('anon', p.oid, 'execute')
             and p.proname not in ('order_halaman', 'order_kunci_riwayat', 'order_kunci_simpan', 'order_masuk', 'slip_baca') loop
    execute format('grant execute on function %s to authenticated, service_role', r.f);
    execute format('revoke execute on function %s from public, anon', r.f);
  end loop;
  select string_agg(p.proname, ',' order by p.proname) into sisa from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prosecdef and has_function_privilege('anon', p.oid, 'execute');
  if sisa is distinct from 'order_halaman,order_kunci_riwayat,order_kunci_simpan,order_masuk,slip_baca' then raise exception 'Sisa tidak sesuai: %', sisa; end if;
end $do$;
