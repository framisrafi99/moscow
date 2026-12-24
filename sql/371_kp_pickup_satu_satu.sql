-- 24 Des 2026: tombol atur pengiriman Shopee dibuka untuk semua peran Kantor Packing (uji langsung oleh Daffa bersama manajemen),
-- tetapi layar membatasi 1 pesanan sekali tekan selama <kunci>_satu = '1'. Buka penuh (50 sekali): ubah kp_pickup_shopee_satu jadi '0'. Tutup: kp_pickup_shopee = 'uji' atau 'mati'.
create or replace function public.kp_cetak_baca() returns json language plpgsql stable security definer set search_path to 'public' as $function$
declare a json;
begin
  if not public._kp_boleh() then raise exception 'Akses ditolak.'; end if;
  select json_object_agg(p, case when m = 'ya' and satu = '1' then 'uji' when m = 'ya' then 'ya' when m = 'uji' and public.peran_saya() = 'manajemen' then 'uji' end) into a
    from (select x.p, (select nilai from mp_api_atur where kunci = x.k) m, (select nilai from mp_api_atur where kunci = x.k || '_satu') satu from (values ('shopee', 'kp_pickup_shopee'), ('tiktok', 'kp_atur_tiktok'), ('lazada', 'kp_atur_lazada')) x(p, k)) y;
  return json_build_object(
    'tiktok', coalesce((select nilai from mp_api_atur where kunci = 'kp_cetak_tiktok'), '') = 'ya',
    'pickup', a->>'shopee', 'atur', a,
    'cetak', (select coalesce(json_agg(json_build_object('p', platform, 'no', no_pesanan, 'w', terakhir, 'kali', kali, 'oleh', oleh)), '[]') from kp_cetak where terakhir > now() - interval '15 days'));
end $function$;
insert into public.mp_api_atur (kunci, nilai) values ('kp_pickup_shopee_satu', '1') on conflict (kunci) do update set nilai = '1', diperbarui = now();
update public.mp_api_atur set nilai = 'ya', diperbarui = now() where kunci = 'kp_pickup_shopee';
