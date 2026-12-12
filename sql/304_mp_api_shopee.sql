-- 304: persiapan izin API Shopee (toko Official).
-- Dipasang 12 Des 2026, sebelum Go Live disetujui Shopee.
--
-- Tabel izin dipakai bersama dengan TikTok (sql/275): mp_api_atur, mp_api_state,
-- mp_api_token (open_id = shop_id Shopee), mp_api_log.
--
-- Catatan: repo ini publik. Nilai kunci pembuka tautan "hubungkan toko" dibuat acak di
-- database dan tidak tertulis di file ini. Partner ID toko asli diisi setelah Go Live
-- disetujui; partner key disimpan sebagai rahasia Edge Function SHOPEE_PARTNER_KEY.

-- Kunci pembuka tautan mulai/segarkan khusus Shopee (acak, tidak menimpa bila sudah ada).
insert into public.mp_api_atur (kunci, nilai)
values ('shopee_mulai_kunci', replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''))
on conflict (kunci) do nothing;

-- Perpanjangan token Shopee. Access token Shopee hanya berlaku sekitar 4 jam, jadi
-- jadwalnya tiap 2 jam. Selama belum ada toko yang terhubung, fungsi tidak melakukan apa-apa.
create or replace function public.mp_api_segarkan_shopee()
returns bigint
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  k text;
begin
  select nilai into k from public.mp_api_atur where kunci = 'shopee_mulai_kunci';
  if k is null then return null; end if;
  return net.http_get(
    url := 'https://ufhuvwfudblbyrwzugaa.supabase.co/functions/v1/shopee-callback?segarkan=' || k,
    timeout_milliseconds := 20000
  );
end;
$$;
revoke all on function public.mp_api_segarkan_shopee() from public, anon, authenticated;

select cron.schedule('mp-api-segarkan-shopee', '41 */2 * * *', $$select public.mp_api_segarkan_shopee()$$);
