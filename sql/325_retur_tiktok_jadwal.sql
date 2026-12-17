-- 325: retur + pembatalan Tokopedia/TikTok Shop ditarik otomatis (hanya baca),
--      dan alasan retur TikTok ditampilkan dalam bahasa Indonesia.

create or replace function public.mp_api_tarik_retur_tiktok()
returns bigint language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare k text;
begin
  select nilai into k from public.mp_api_atur where kunci = 'tiktok_mulai_kunci';
  if k is null then return null; end if;
  return net.http_get(url := 'https://ufhuvwfudblbyrwzugaa.supabase.co/functions/v1/tiktok-retur?retur=' || k, timeout_milliseconds := 140000);
end $$;
revoke all on function public.mp_api_tarik_retur_tiktok() from public, anon, authenticated;

select cron.unschedule('mp-api-tarik-retur-tiktok') where exists (select 1 from cron.job where jobname = 'mp-api-tarik-retur-tiktok');
select cron.schedule('mp-api-tarik-retur-tiktok', '23 */6 * * *', 'select public.mp_api_tarik_retur_tiktok()');

create or replace function public._mp_retur_alasan(p text)
returns text language sql immutable as $$
  select case upper(split_part(coalesce(p, ''), ' | ', 1))
    when 'WRONG_ITEM' then 'Barang salah kirim'
    when 'NOT_RECEIPT' then 'Paket tidak diterima'
    when 'ITEM_MISSING' then 'Barang kurang'
    when 'CHANGE_MIND' then 'Pembeli berubah pikiran'
    when 'DIFFERENT_DESCRIPTION' then 'Tidak sesuai deskripsi'
    when 'SPILLED_CONTENTS' then 'Isi tumpah'
    when 'FUNCTIONAL_DMG' then 'Barang tidak berfungsi'
    when 'PHYSICAL_DMG' then 'Barang rusak'
    when 'BROKEN_PRODUCTS' then 'Barang pecah / rusak'
    when 'ITEM_FAKE' then 'Diduga barang palsu'
    when 'SUSPICIOUS_PARCEL' then 'Paket mencurigakan'
    when 'EXPIRED_PRODUCT' then 'Barang kedaluwarsa'
    when 'DAMAGED_PACKAGE' then 'Kemasan rusak'
    when 'EMPTY_PARCEL' then 'Paket kosong'
    when 'NONE' then 'Tanpa alasan'
    when '' then 'Tanpa alasan'
    -- Tokopedia / TikTok Shop
    when 'CHANGE OF MIND' then 'Pembeli berubah pikiran'
    when 'WRONG PRODUCT SENT' then 'Barang salah kirim'
    when 'RECEIVED PARCEL, BUT SOME ITEMS WERE MISSING' then 'Barang kurang'
    when 'PRODUCT IS DEFECTIVE OR DOESN''T WORK' then 'Barang tidak berfungsi'
    when 'POOR QUALITY' then 'Kualitas kurang'
    when 'PRODUCT DOESN''T MATCH DESCRIPTION' then 'Tidak sesuai deskripsi'
    when 'SUSPECTED COUNTERFEIT' then 'Diduga barang palsu'
    when 'PRODUCT WOULDN''T ARRIVE ON TIME' then 'Paket terlambat'
    when 'PACKAGE DELIVERY FAILED' then 'Pengiriman gagal'
    else initcap(replace(lower(split_part(p, ' | ', 1)), '_', ' ')) end
$$;
