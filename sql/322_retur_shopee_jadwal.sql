-- 17 Des 2026: retur Shopee ditarik tiap 6 jam (baca saja).
create or replace function public.mp_api_tarik_retur_shopee()
 returns bigint language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare k text;
begin
  select nilai into k from public.mp_api_atur where kunci = 'shopee_mulai_kunci';
  if k is null then return null; end if;
  return net.http_get(url := 'https://ufhuvwfudblbyrwzugaa.supabase.co/functions/v1/shopee-retur?retur=' || k, timeout_milliseconds := 120000);
end $$;
revoke execute on function public.mp_api_tarik_retur_shopee() from public, anon, authenticated;
select cron.unschedule(jobid) from cron.job where jobname = 'mp-api-tarik-retur-shopee';
select cron.schedule('mp-api-tarik-retur-shopee', '11 */6 * * *', $$select public.mp_api_tarik_retur_shopee()$$);
