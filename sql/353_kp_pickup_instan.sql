-- 353 (22 Des 2026): Kantor Packing - (1) paket instan / sameday dipisah, (2) minta pickup Shopee dari aplikasi.
-- Minta pickup MENGUBAH pesanan di Shopee (ship_order). Mode kp_pickup_shopee: 'uji' = hanya manajemen; 'ya' = semua peran Kantor Packing; lainnya = mati.

create table if not exists public.kp_pickup (
  platform text not null,
  no_pesanan text not null,
  keadaan text not null default 'proses',   -- proses | ok | gagal
  cara text,                                -- pickup | dropoff
  jadwal text,
  pesan text,
  waktu timestamptz not null default now(),
  oleh text,
  primary key (platform, no_pesanan)
);
alter table public.kp_pickup enable row level security;
insert into public.mp_api_atur (kunci, nilai) values ('kp_pickup_shopee', 'uji') on conflict (kunci) do nothing;

-- Klaim sekali: dua klik atau dua komputer tidak bisa mengatur pesanan yang sama bersamaan. Hanya dipanggil Edge Function shopee-kirim.
create or replace function public._kp_pickup_klaim(p_no text, p_oleh text)
returns text language plpgsql security definer set search_path to 'public' as $$
declare r kp_pickup;
begin
  insert into kp_pickup (platform, no_pesanan, oleh) values ('shopee', p_no, p_oleh) on conflict do nothing;
  if found then return 'boleh'; end if;
  select * into r from kp_pickup where platform = 'shopee' and no_pesanan = p_no for update;
  if r.keadaan = 'ok' then return 'sudah'; end if;
  if r.keadaan = 'proses' and r.waktu > now() - interval '2 minutes' then return 'sedang'; end if;
  update kp_pickup set keadaan = 'proses', waktu = now(), oleh = p_oleh, pesan = null where platform = 'shopee' and no_pesanan = p_no;
  return 'boleh';
end $$;
revoke all on function public._kp_pickup_klaim(text, text) from public, anon, authenticated;
grant execute on function public._kp_pickup_klaim(text, text) to service_role;

-- instan (diambil ojek online dalam hitungan jam) | sameday | null (reguler)
create or replace function public._kp_instan(p_ekspedisi text, p_layanan text)
returns text language sql immutable set search_path to 'public' as $$
  select case when z ~* 'same ?-?day' then 'sameday' when z ~* 'instan' then 'instan' end from (select coalesce(p_ekspedisi, '') || ' ' || coalesce(p_layanan, '') z) x
$$;

do $do$
declare d text := pg_get_functiondef('public.kp_cek_daftar()'::regprocedure); e text;
begin
  e := replace(d, 'k.resi_sejak, k.ekspedisi,', 'k.resi_sejak, k.ekspedisi, public._kp_instan(k.ekspedisi, k.layanan) ins,');
  e := replace(e, '''lewat'', coalesce(b.resi_sejak', '''ins'', b.ins, ''lewat'', coalesce(b.resi_sejak');
  if position('''ins'', b.ins' in e) = 0 or position('_kp_instan' in e) = 0 then raise exception 'kp_cek_daftar berubah, periksa dulu'; end if;
  execute e;
end $do$;

-- Pesanan yang pengirimannya belum diatur (belum punya resi). bayar = kapan pesanan masuk.
create or replace function public.kp_belum_diatur()
returns json language plpgsql stable security definer set search_path to 'public' as $$
declare hasil json;
begin
  if not public._kp_boleh() then raise exception 'Akses ditolak.'; end if;
  select coalesce(json_agg(json_build_object('p', p.platform, 'no', p.no_pesanan, 'eks', k.ekspedisi, 'ins', public._kp_instan(k.ekspedisi, k.layanan),
           'w', coalesce(p.waktu_bayar, p.waktu_dibuat), 'batas', case when p.platform = 'shopee' then p.waktu_siap_kirim end, 'n', p.jumlah_barang, 'b', public._kp_barang(p.barang)) order by p.waktu_dibuat), '[]')
    into hasil
    from mp_api_pesanan p left join mp_api_pesanan_kirim k on k.platform = p.platform and k.no_pesanan = p.no_pesanan
   where p.waktu_dibuat > now() - interval '14 days' and public._kp_tahap(p.platform, p.status) = 'belum_diatur' and k.resi is null;
  return hasil;
end $$;
revoke all on function public.kp_belum_diatur() from public, anon;
grant execute on function public.kp_belum_diatur() to authenticated;

create or replace function public.kp_cetak_baca()
returns json language plpgsql stable security definer set search_path to 'public' as $$
declare m text := coalesce((select nilai from mp_api_atur where kunci = 'kp_pickup_shopee'), '');
begin
  if not public._kp_boleh() then raise exception 'Akses ditolak.'; end if;
  return json_build_object(
    'tiktok', coalesce((select nilai from mp_api_atur where kunci = 'kp_cetak_tiktok'), '') = 'ya',
    'pickup', case when m = 'ya' then 'ya' when m = 'uji' and public.peran_saya() = 'manajemen' then 'uji' end,
    'cetak', (select coalesce(json_agg(json_build_object('p', platform, 'no', no_pesanan, 'w', terakhir, 'kali', kali, 'oleh', oleh)), '[]') from kp_cetak where terakhir > now() - interval '15 days'));
end $$;

-- Nama kurir Shopee (untuk mengenali paket instan) diambil tiap 5 menit; hanya pesanan yang belum punya nama kurir.
create or replace function public.mp_api_tarik_kurir_shopee()
returns bigint language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare k text;
begin
  select nilai into k from public.mp_api_atur where kunci = 'shopee_mulai_kunci';
  if k is null then return null; end if;
  return net.http_get(url := 'https://ufhuvwfudblbyrwzugaa.supabase.co/functions/v1/shopee-kirim?kurir=' || k, timeout_milliseconds := 120000);
end $$;
revoke all on function public.mp_api_tarik_kurir_shopee() from public, anon, authenticated;

create or replace function public._mp_kurir_perlu(p_batas int)
returns table(no_pesanan text) language sql stable security definer set search_path to 'public' as $$
  select p.no_pesanan from mp_api_pesanan p left join mp_api_pesanan_kirim k on k.platform = p.platform and k.no_pesanan = p.no_pesanan
   where p.platform = 'shopee' and p.waktu_dibuat > now() - interval '30 days' and k.ekspedisi is null and public._kp_tahap(p.platform, p.status) in ('belum_diatur', 'kemas', 'jalan')
   order by (public._kp_tahap(p.platform, p.status) = 'jalan'), p.waktu_dibuat desc limit p_batas
$$;
revoke all on function public._mp_kurir_perlu(int) from public, anon, authenticated;
grant execute on function public._mp_kurir_perlu(int) to service_role;

select cron.schedule('mp-api-tarik-kurir-shopee', '4-59/5 * * * *', 'select public.mp_api_tarik_kurir_shopee()');
