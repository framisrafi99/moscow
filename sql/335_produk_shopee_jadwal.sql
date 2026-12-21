-- 335: tarik produk & stok per variasi Shopee tiap hari (hanya baca) ke mp_api_produk, lalu dipasangkan ke kode barang.
create or replace function public.mp_api_tarik_produk_shopee()
returns bigint language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare k text;
begin
  select nilai into k from public.mp_api_atur where kunci = 'shopee_mulai_kunci';
  if k is null then return null; end if;
  return net.http_get(url := 'https://ufhuvwfudblbyrwzugaa.supabase.co/functions/v1/shopee-produk?produk=' || k, timeout_milliseconds := 150000);
end $$;
revoke all on function public.mp_api_tarik_produk_shopee() from public, anon, authenticated;
select cron.unschedule('mp-api-tarik-produk-shopee') where exists (select 1 from cron.job where jobname = 'mp-api-tarik-produk-shopee');
select cron.schedule('mp-api-tarik-produk-shopee', '17 20 * * *', 'select public.mp_api_tarik_produk_shopee()');
