-- 354 (22 Des 2026): Kantor Packing - atur pengiriman Tokopedia dan Lazada (Edge Function kirim-atur). Dipasang TERKUNCI.
-- Mode kp_atur_tiktok / kp_atur_lazada: 'mati' = tidak ada tombol; 'uji' = hanya manajemen, 1 pesanan sekali atur; 'ya' = semua peran Kantor Packing.
insert into public.mp_api_atur (kunci, nilai) values ('kp_atur_tiktok', 'mati'), ('kp_atur_lazada', 'mati') on conflict (kunci) do nothing;

create or replace function public._kp_atur_klaim(p_platform text, p_no text, p_oleh text)
returns text language plpgsql security definer set search_path to 'public' as $$
declare r kp_pickup;
begin
  if p_platform not in ('tiktok', 'lazada') then raise exception 'Platform tidak dikenal.'; end if;
  insert into kp_pickup (platform, no_pesanan, oleh) values (p_platform, p_no, p_oleh) on conflict do nothing;
  if found then return 'boleh'; end if;
  select * into r from kp_pickup where platform = p_platform and no_pesanan = p_no for update;
  if r.keadaan = 'ok' then return 'sudah'; end if;
  if r.keadaan = 'proses' and r.waktu > now() - interval '2 minutes' then return 'sedang'; end if;
  update kp_pickup set keadaan = 'proses', waktu = now(), oleh = p_oleh, pesan = null where platform = p_platform and no_pesanan = p_no;
  return 'boleh';
end $$;
revoke all on function public._kp_atur_klaim(text, text, text) from public, anon, authenticated;
grant execute on function public._kp_atur_klaim(text, text, text) to service_role;

create or replace function public.kp_cetak_baca()
returns json language plpgsql stable security definer set search_path to 'public' as $$
declare a json;
begin
  if not public._kp_boleh() then raise exception 'Akses ditolak.'; end if;
  select json_object_agg(p, case when m = 'ya' then 'ya' when m = 'uji' and public.peran_saya() = 'manajemen' then 'uji' end) into a
    from (select x.p, (select nilai from mp_api_atur where kunci = x.k) m from (values ('shopee', 'kp_pickup_shopee'), ('tiktok', 'kp_atur_tiktok'), ('lazada', 'kp_atur_lazada')) x(p, k)) y;
  return json_build_object(
    'tiktok', coalesce((select nilai from mp_api_atur where kunci = 'kp_cetak_tiktok'), '') = 'ya',
    'pickup', a->>'shopee', 'atur', a,
    'cetak', (select coalesce(json_agg(json_build_object('p', platform, 'no', no_pesanan, 'w', terakhir, 'kali', kali, 'oleh', oleh)), '[]') from kp_cetak where terakhir > now() - interval '15 days'));
end $$;
