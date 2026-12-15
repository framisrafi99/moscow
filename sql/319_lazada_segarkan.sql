-- 15 Des 2026: toko Lazada terhubung. Izin (access token 7 hari) diperpanjang otomatis tiap hari.
create or replace function public.mp_api_segarkan_lazada()
 returns bigint language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare k text;
begin
  select nilai into k from public.mp_api_atur where kunci = 'lazada_mulai_kunci';
  if k is null then return null; end if;
  return net.http_get(url := 'https://ufhuvwfudblbyrwzugaa.supabase.co/functions/v1/lazada-callback?segarkan=' || k, timeout_milliseconds := 30000);
end $$;
revoke execute on function public.mp_api_segarkan_lazada() from public, anon, authenticated;
select cron.unschedule(jobid) from cron.job where jobname = 'mp-api-segarkan-lazada';
select cron.schedule('mp-api-segarkan-lazada', '29 19 * * *', $$select public.mp_api_segarkan_lazada()$$);
