-- 328: keterangan kirim Tokopedia ditarik tiap 6 jam (hanya baca).
--      TikTok menghapus alamat dari pesanan yang sudah batal, jadi provinsi/kota yang sudah tersimpan tidak boleh tertimpa kosong.
create or replace function public._mp_api_kirim_jaga() returns trigger language plpgsql as $$
begin
  new.provinsi := coalesce(new.provinsi, old.provinsi);
  new.kota := coalesce(new.kota, old.kota);
  new.ekspedisi := coalesce(new.ekspedisi, old.ekspedisi);
  new.layanan := coalesce(new.layanan, old.layanan);
  new.cara_bayar := coalesce(new.cara_bayar, old.cara_bayar);
  new.cod := coalesce(new.cod, old.cod);
  return new;
end $$;
drop trigger if exists mp_api_kirim_jaga on public.mp_api_pesanan_kirim;
create trigger mp_api_kirim_jaga before update on public.mp_api_pesanan_kirim for each row execute function public._mp_api_kirim_jaga();

create or replace function public.mp_api_tarik_kirim_tiktok()
returns bigint language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare k text;
begin
  select nilai into k from public.mp_api_atur where kunci = 'tiktok_mulai_kunci';
  if k is null then return null; end if;
  return net.http_get(url := 'https://ufhuvwfudblbyrwzugaa.supabase.co/functions/v1/tiktok-kirim?kirim=' || k, timeout_milliseconds := 140000);
end $$;
revoke all on function public.mp_api_tarik_kirim_tiktok() from public, anon, authenticated;

select cron.unschedule('mp-api-tarik-kirim-tiktok') where exists (select 1 from cron.job where jobname = 'mp-api-tarik-kirim-tiktok');
select cron.schedule('mp-api-tarik-kirim-tiktok', '33 */6 * * *', 'select public.mp_api_tarik_kirim_tiktok()');
