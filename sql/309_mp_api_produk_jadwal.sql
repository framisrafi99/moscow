-- 309: jadwal tarik produk marketplace (TikTok/Tokopedia) tiap pagi + tombol hitung ulang pemasangan.
-- Dipasang 12 Des 2026.
--
-- - Tiap hari 04:07 WITA (20:07 UTC): tiktok-baca?produk menarik semua produk lalu memasangkan
--   ulang ke kode barang (produk baru, judul berubah, padanan baru ikut terhitung).
-- - mp_api_padankan_sekarang(): untuk manajemen, dipanggil dari Master Data setelah menambah
--   padanan. Hanya menghitung ulang kolom pemasangan di mp_api_produk; ditekan berulang kali
--   hasilnya tetap sama (tidak ada yang bertambah dobel). Tidak menyentuh stok atau data toko.

create or replace function public.mp_api_tarik_produk_tiktok()
returns bigint
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare k text;
begin
  select nilai into k from public.mp_api_atur where kunci = 'tiktok_mulai_kunci';
  if k is null then return null; end if;
  return net.http_get(
    url := 'https://ufhuvwfudblbyrwzugaa.supabase.co/functions/v1/tiktok-baca?produk=' || k,
    timeout_milliseconds := 140000
  );
end;
$$;
revoke all on function public.mp_api_tarik_produk_tiktok() from public, anon, authenticated;

select cron.schedule('mp-api-tarik-produk-tiktok', '7 20 * * *', $$select public.mp_api_tarik_produk_tiktok()$$);

create or replace function public.mp_api_padankan_sekarang(p_platform text)
returns json
language plpgsql
volatile
security definer
set search_path = public
as $$
begin
  if coalesce((select public.peran_saya()), '') <> 'manajemen' then raise exception 'Akses ditolak.'; end if;
  if p_platform not in ('tiktok', 'shopee', 'lazada') then raise exception 'Platform tidak dikenal.'; end if;
  perform pg_advisory_xact_lock(hashtext('mp_api_padankan|' || p_platform));
  return public.mp_api_padankan(p_platform);
end $$;
revoke all on function public.mp_api_padankan_sekarang(text) from public, anon;
grant execute on function public.mp_api_padankan_sekarang(text) to authenticated;
