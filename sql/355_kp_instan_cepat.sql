-- 355 (22 Des 2026): Kantor Packing - paket instan cepat terlihat. Pesanan Shopee & Tokopedia yang baru berubah ditarik tiap 1 menit (Edge Function pesanan-cepat, hanya membaca).
create table if not exists public.kp_segar (platform text primary key, waktu timestamptz, pesan text);   -- kapan penarikan cepat terakhir berhasil; pesan = alasan kalau sedang gagal
alter table public.kp_segar enable row level security;

create or replace function public.mp_api_tarik_cepat()
returns bigint language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare k text;
begin
  select nilai into k from public.mp_api_atur where kunci = 'shopee_mulai_kunci';
  if k is null then return null; end if;
  return net.http_get(url := 'https://ufhuvwfudblbyrwzugaa.supabase.co/functions/v1/pesanan-cepat?cepat=' || k, timeout_milliseconds := 55000);
end $$;
revoke all on function public.mp_api_tarik_cepat() from public, anon, authenticated;

-- Paket instan / same-day yang masih harus dikerjakan (belum dicetak dan belum discan). Ringan: dipanggil tiap 20 detik dari aplikasi Kantor Packing.
create or replace function public.kp_instan_baca()
returns json language plpgsql stable security definer set search_path to 'public' as $$
begin
  if not public._kp_boleh() then raise exception 'Akses ditolak.'; end if;
  return json_build_object(
    'segar', (select min(coalesce(waktu, 'epoch')) from kp_segar where platform in ('shopee', 'tiktok')),
    'ada', (select coalesce(json_agg(json_build_object('p', p.platform, 'no', p.no_pesanan, 'ins', public._kp_instan(k.ekspedisi, k.layanan), 'eks', k.ekspedisi, 'resi', k.resi,
              'w', coalesce(p.waktu_bayar, p.waktu_dibuat), 'b', public._kp_barang(p.barang)) order by p.waktu_dibuat), '[]')
       from mp_api_pesanan p join mp_api_pesanan_kirim k on k.platform = p.platform and k.no_pesanan = p.no_pesanan
      where p.waktu_dibuat > now() - interval '7 days' and public._kp_instan(k.ekspedisi, k.layanan) is not null
        and public._kp_tahap(p.platform, p.status) in ('belum_diatur', 'kemas')
        and not exists (select 1 from kp_cetak c where c.platform = p.platform and c.no_pesanan = p.no_pesanan)
        and not exists (select 1 from kp_scan s where s.platform = p.platform and s.no_pesanan = p.no_pesanan)));
end $$;
revoke all on function public.kp_instan_baca() from public, anon;
grant execute on function public.kp_instan_baca() to authenticated;

select cron.schedule('mp-api-tarik-cepat', '* * * * *', 'select public.mp_api_tarik_cepat()');
