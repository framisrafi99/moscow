-- 12 Des 2026: fungsi pembantu internal (nama berawalan "_") tidak boleh dipanggil langsung dari luar
-- (lewat /rest/v1/rpc dengan kunci aplikasi). Fungsi ini tetap jalan normal bila dipanggil oleh fungsi
-- sistem lain (SECURITY DEFINER), pemicu tabel, jadwal cron, atau Edge Function (service_role).
-- Dikecualikan: fungsi yang dipakai di aturan akses tabel (RLS), view, nilai bawaan/aturan kolom,
-- atau di fungsi biasa (SECURITY INVOKER), karena di situ fungsi dijalankan atas nama pengguna.
-- Aplikasi (file .js/.html) tidak memanggil satu pun fungsi berawalan "_" (dicek 12 Des 2026).
do $$
declare f record; n int := 0;
begin
  for f in
    with src as (
      select coalesce(qual, '') || ' ' || coalesce(with_check, '') s from pg_policies
      union all select definition from pg_views where schemaname = 'public'
      union all select pg_get_expr(adbin, adrelid) from pg_attrdef
      union all select pg_get_constraintdef(oid) from pg_constraint where contype = 'c'
      union all select pg_get_functiondef(p.oid) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and not p.prosecdef and p.prokind = 'f' and p.prolang <> 12)
    select p.oid::regprocedure sig
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.proname like '\_%' and p.prokind = 'f'
       and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))
       and not exists (select 1 from src where src.s ~ ('\m' || p.proname || '\s*\('))
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
    n := n + 1;
  end loop;
  raise notice 'fungsi internal ditutup: %', n;
end $$;
