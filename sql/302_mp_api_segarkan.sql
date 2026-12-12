-- 302: perpanjangan otomatis token API TikTok Shop / Tokopedia.
-- Dipasang 12 Des 2026.
--
-- Access token TikTok hanya berlaku 7 hari. Jadwal ini memanggil fungsi
-- tiktok-callback?segarkan=... tiap 3 hari supaya token selalu segar.
-- Kunci pembuka dibaca dari tabel mp_api_atur saat dijalankan, jadi tidak
-- tertulis di file ini maupun di daftar jadwal (repo ini publik).
-- Hasil tiap perpanjangan tercatat di mp_api_log (kejadian "segarkan").

create or replace function public.mp_api_segarkan_tiktok()
returns bigint
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  k text;
begin
  select nilai into k from public.mp_api_atur where kunci = 'tiktok_mulai_kunci';
  if k is null then
    insert into public.mp_api_log(platform, kejadian, berhasil, rincian)
    values ('tiktok', 'segarkan', false, 'kunci pembuka belum diatur');
    return null;
  end if;
  return net.http_get(
    url := 'https://ufhuvwfudblbyrwzugaa.supabase.co/functions/v1/tiktok-callback?segarkan=' || k,
    timeout_milliseconds := 20000
  );
end;
$$;

-- Hanya server yang boleh menjalankan.
revoke all on function public.mp_api_segarkan_tiktok() from public, anon, authenticated;

-- Tiap 3 hari pukul 03:17 WITA (19:17 UTC). Dijadwalkan ulang dengan nama yang
-- sama, jadi menjalankan file ini dua kali tidak membuat jadwal kembar.
select cron.schedule('mp-api-segarkan-tiktok', '17 19 */3 * *', $$select public.mp_api_segarkan_tiktok()$$);
