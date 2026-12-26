-- 389 (27 Des 2026): atur pengiriman Tokopedia dan Lazada dibuka untuk Kantor Packing (disetujui manajemen; Shopee sudah dibuka di sql/388).
-- <kunci>_satu: '1' = selalu 1 pesanan sekali atur; 'oto' = 1 pesanan dulu, terbuka sendiri jadi 50 setelah ada 1 yang benar-benar berhasil diatur dari aplikasi; lainnya = 50.
-- Menutup lagi: kp_atur_tiktok / kp_atur_lazada = 'mati'.
create or replace function public.kp_cetak_baca() returns json language plpgsql stable security definer set search_path to 'public' as $function$
declare a json;
begin
  if not public._kp_boleh() then raise exception 'Akses ditolak.'; end if;
  select json_object_agg(p, case when m = 'ya' and (satu = '1' or (satu = 'oto' and not exists (select 1 from kp_pickup k where k.platform = y.p and k.keadaan = 'ok' and k.pesan is null))) then 'uji'
                                 when m = 'ya' then 'ya' when m = 'uji' and public.peran_saya() = 'manajemen' then 'uji' end) into a
    from (select x.p, (select nilai from mp_api_atur where kunci = x.k) m, (select nilai from mp_api_atur where kunci = x.k || '_satu') satu from (values ('shopee', 'kp_pickup_shopee'), ('tiktok', 'kp_atur_tiktok'), ('lazada', 'kp_atur_lazada')) x(p, k)) y;
  return json_build_object(
    'tiktok', coalesce((select nilai from mp_api_atur where kunci = 'kp_cetak_tiktok'), '') = 'ya',
    'pickup', a->>'shopee', 'atur', a,
    'cetak', (select coalesce(json_agg(json_build_object('p', platform, 'no', no_pesanan, 'w', terakhir, 'kali', kali, 'oleh', oleh)), '[]') from kp_cetak where terakhir > now() - interval '15 days'));
end $function$;
insert into public.mp_api_atur (kunci, nilai) values ('kp_atur_tiktok_satu', 'oto'), ('kp_atur_lazada_satu', 'oto') on conflict (kunci) do update set nilai = excluded.nilai, diperbarui = now();
update public.mp_api_atur set nilai = 'ya', diperbarui = now() where kunci in ('kp_atur_tiktok', 'kp_atur_lazada');
