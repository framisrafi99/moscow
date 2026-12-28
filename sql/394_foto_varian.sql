-- 394 (28 Des 2026): foto tiap warna/ukuran untuk Kemas paket di Kantor Packing. Foto hanya tampil kalau barang yang discan BENAR (permintaan manajemen).
-- mp_foto_varian diisi Edge Function foto-varian (hanya membaca toko). sidik = sha256 isi foto kecilnya, untuk mengenali foto yang sama dipakai banyak barang.
create table if not exists public.mp_foto_varian (platform text not null, id_sku text not null, id_produk text not null, url text not null, sidik text, utama boolean not null default false, waktu timestamptz not null default now(), primary key (platform, id_sku));
alter table public.mp_foto_varian enable row level security;
revoke all on public.mp_foto_varian from anon, authenticated;
grant all on public.mp_foto_varian to service_role;

-- Satu foto per barang (kode|warna). Foto yang juga dipakai warna atau barang lain tidak pernah dipakai; foto yang sama hanya beda ukuran ditandai 'u' supaya ukurannya dicek di label.
create or replace function public._kp_foto_barang() returns table (kode text, warna text, url text, ukuran boolean, platform text) language sql stable security definer set search_path to 'public' as $f$
  with s as materialized (
    select v.platform, v.url, coalesce(v.sidik, v.url) sidik, upper(btrim(p.kode)) kode, _rapi_warna(p.warna) warna
      from mp_foto_varian v join mp_api_produk p on p.platform = v.platform and p.id_sku = v.id_sku
     where coalesce(p.kode, '') <> '' and v.waktu > now() - interval '10 days'),
  g as (select sidik, count(distinct (kode, warna)) n, count(distinct warna) nw, bool_or(warna = '') polos from s group by 1),
  c as (select s.*, g.n > 1 ukuran, row_number() over (partition by s.kode, s.warna order by (g.n > 1), array_position(array['shopee', 'lazada', 'tiktok'], s.platform), s.url) r
          from s join g using (sidik) where g.n = 1 or (g.nw = 1 and not g.polos))
  select kode, warna, url, ukuran, platform from c where r = 1
$f$;
revoke all on function public._kp_foto_barang() from public, anon, authenticated;

create or replace function public.kp_foto_barang() returns json language plpgsql stable security definer set search_path to 'public' as $f$
begin
  if not public._kp_boleh() then raise exception 'Akses ditolak.'; end if;
  return (select coalesce(json_object_agg(kode || '|' || warna, json_build_object('f', url, 'u', ukuran)), '{}') from _kp_foto_barang());
end $f$;
revoke all on function public.kp_foto_barang() from public, anon;
grant execute on function public.kp_foto_barang() to authenticated;

create or replace function public.mp_api_tarik_foto_varian() returns void language sql security definer set search_path to 'public' as $f$
  select net.http_get('https://ufhuvwfudblbyrwzugaa.supabase.co/functions/v1/foto-varian', jsonb_build_object('tarik', a.nilai, 'p', x.p), timeout_milliseconds := 150000)
    from mp_api_atur a, (values ('shopee'), ('tiktok'), ('lazada')) x(p) where a.kunci = 'shopee_mulai_kunci';
$f$;
revoke all on function public.mp_api_tarik_foto_varian() from public, anon, authenticated;
select cron.schedule('mp-api-tarik-foto-varian', '47 20 * * *', 'select public.mp_api_tarik_foto_varian()');
