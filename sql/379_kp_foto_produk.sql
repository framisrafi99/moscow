-- 379 (24 Des 2026): Kantor Packing › Produk & harga › Ganti foto. Mengganti foto utama produk lama di 3 toko, foto lamanya dicatat supaya bisa dikembalikan.
-- Mode kp_foto: 'uji' = hanya manajemen yang bisa mengganti, 'ya' = semua peran Kantor Packing, lainnya = mati. Foto tiap warna/ukuran tidak ikut diganti.
create table if not exists public.mp_foto (platform text not null, id_produk text not null, foto jsonb not null default '[]', waktu timestamptz not null default now(), primary key (platform, id_produk));
create table if not exists public.kp_foto_log (
  id bigint generated always as identity primary key, waktu timestamptz not null default now(), token text not null, platform text not null, id_produk text not null, nama text,
  cara text not null check (cara in ('depan', 'semua', 'kembali')), lama jsonb, baru jsonb,
  hasil text not null default 'proses',   -- proses | ok | menunggu (toko masih memeriksa) | gagal | periksa
  pesan text, oleh text, unique (token, platform, id_produk));
create index if not exists kp_foto_log_produk on public.kp_foto_log (platform, id_produk, id desc);
alter table public.mp_foto enable row level security;
alter table public.kp_foto_log enable row level security;
revoke all on public.mp_foto, public.kp_foto_log from anon, authenticated;
grant all on public.mp_foto, public.kp_foto_log to service_role;
insert into public.mp_api_atur (kunci, nilai) values ('kp_foto', 'uji') on conflict (kunci) do nothing;

create or replace function public._kp_foto_klaim(p_token text, p_platform text, p_id text, p_nama text, p_cara text, p_oleh text) returns json language plpgsql security definer set search_path to 'public' as $f$
declare i bigint; h text;
begin
  insert into kp_foto_log (token, platform, id_produk, nama, cara, oleh) values (p_token, p_platform, p_id, p_nama, p_cara, p_oleh) on conflict do nothing returning id into i;
  if i is null then update kp_foto_log set hasil = 'proses', pesan = null, waktu = now() where token = p_token and platform = p_platform and id_produk = p_id and hasil = 'gagal' returning id into i; end if;
  if i is not null then return json_build_object('baru', true, 'id', i); end if;
  select id, hasil into i, h from kp_foto_log where token = p_token and platform = p_platform and id_produk = p_id;
  return json_build_object('baru', false, 'id', i, 'hasil', h);
end $f$;
revoke all on function public._kp_foto_klaim(text, text, text, text, text, text) from public, anon, authenticated;
grant execute on function public._kp_foto_klaim(text, text, text, text, text, text) to service_role;

create or replace function public.kp_foto_daftar() returns json language plpgsql stable security definer set search_path to 'public' as $f$
declare m text := (select nilai from mp_api_atur where kunci = 'kp_foto');
begin
  if not public._kp_boleh() then raise exception 'Akses ditolak.'; end if;
  return json_build_object('boleh', m = 'ya' or (m = 'uji' and coalesce(public.peran_saya(), '') = 'manajemen'), 'mode', m,
    'foto', (select coalesce(json_object_agg(platform || '|' || id_produk, (select coalesce(json_agg(f ->> 'url' order by n), '[]') from jsonb_array_elements(foto) with ordinality z(f, n))), '{}') from mp_foto),
    'ditarik', (select json_object_agg(platform, w) from (select platform, max(waktu) w from mp_foto group by 1) z),
    'riwayat', (select coalesce(json_agg(json_build_object('id', id, 'w', waktu, 'p', platform, 'ip', id_produk, 'n', nama, 'cara', cara, 'hasil', hasil, 'pesan', pesan, 'oleh', oleh, 'lama', lama -> 0 ->> 'url', 'baru', baru -> 0 ->> 'url',
        'bisa', hasil in ('ok', 'menunggu', 'periksa') and cara <> 'kembali' and jsonb_array_length(coalesce(lama, '[]')) > 0 and not exists (select 1 from kp_foto_log y where y.platform = z.platform and y.id_produk = z.id_produk and y.id > z.id and y.hasil <> 'gagal')) order by id desc), '[]')
      from (select * from kp_foto_log order by id desc limit 100) z));
end $f$;
revoke all on function public.kp_foto_daftar() from public, anon;
grant execute on function public.kp_foto_daftar() to authenticated;

-- Foto yang sedang tampil dibaca tiap pagi (hanya membaca).
create or replace function public.mp_api_tarik_foto() returns void language sql security definer set search_path to 'public' as $f$
  select net.http_get('https://ufhuvwfudblbyrwzugaa.supabase.co/functions/v1/foto-produk', jsonb_build_object('tarik', a.nilai, 'p', x.p), timeout_milliseconds := 150000)
    from mp_api_atur a, (values ('shopee'), ('tiktok'), ('lazada')) x(p) where a.kunci = 'shopee_mulai_kunci';
$f$;
revoke all on function public.mp_api_tarik_foto() from public, anon, authenticated;
select cron.schedule('mp-api-tarik-foto', '37 20 * * *', 'select public.mp_api_tarik_foto()');
