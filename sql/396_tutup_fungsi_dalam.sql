-- 396: fungsi dalam yang hanya dipakai server tidak boleh dipanggil dari luar (28 Des 2026)
revoke execute on function public.bb_cocok_detail(numeric, date, text, text, text, text, date) from public, anon, authenticated;
grant execute on function public.bb_cocok_detail(numeric, date, text, text, text, text, date) to service_role;
revoke execute on function public._kp_barang(jsonb) from public, anon, authenticated;
grant execute on function public._kp_barang(jsonb) to service_role;
revoke execute on function public.rls_auto_enable() from public, anon, authenticated;
