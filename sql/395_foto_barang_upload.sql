-- 395 (28 Des 2026): upload foto barang sendiri dari Kantor Packing (Produk & harga › Foto barang) untuk barang yang belum punya foto khusus di toko.
-- Foto ini hanya dipakai aplikasi (Kemas paket). TIDAK dikirim ke Shopee, Tokopedia, atau Lazada. Baris tidak pernah ditimpa: yang terbaru dipakai, berkas null = kembali ke foto toko.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values ('foto-barang', 'foto-barang', true, 500000, array['image/jpeg']) on conflict (id) do nothing;
create table if not exists public.kp_foto_sendiri (id bigint generated always as identity primary key, kode text not null, warna text not null default '', berkas text, oleh text, waktu timestamptz not null default now());
create index if not exists kp_foto_sendiri_barang on public.kp_foto_sendiri (kode, warna, id desc);
alter table public.kp_foto_sendiri enable row level security;
revoke all on public.kp_foto_sendiri from anon, authenticated;

create or replace function public.kp_foto_bisa_unggah() returns boolean language sql stable security definer set search_path to 'public' as $f$ select coalesce(public._kp_boleh(), false) $f$;
revoke all on function public.kp_foto_bisa_unggah() from public, anon;
grant execute on function public.kp_foto_bisa_unggah() to authenticated;
drop policy if exists foto_barang_unggah on storage.objects;
create policy foto_barang_unggah on storage.objects for insert to authenticated with check (bucket_id = 'foto-barang' and name ~ '^[a-z0-9-]{8,90}\.jpg$' and (select public.kp_foto_bisa_unggah()));

create or replace function public._kp_foto_punya() returns table (kode text, warna text, url text, oleh text, waktu timestamptz) language sql stable security definer set search_path to 'public' as $f$
  select kode, warna, 'https://ufhuvwfudblbyrwzugaa.supabase.co/storage/v1/object/public/foto-barang/' || berkas, oleh, waktu
    from (select distinct on (kode, warna) * from kp_foto_sendiri order by kode, warna, id desc) x where berkas is not null
$f$;
revoke all on function public._kp_foto_punya() from public, anon, authenticated;

create or replace function public.kp_foto_barang() returns json language plpgsql stable security definer set search_path to 'public' as $f$
begin
  if not public._kp_boleh() then raise exception 'Akses ditolak.'; end if;
  return (select coalesce(json_object_agg(k, j), '{}') from (
    select kode || '|' || warna k, json_build_object('f', url, 'u', false) j from _kp_foto_punya()
    union all
    select f.kode || '|' || f.warna, json_build_object('f', f.url, 'u', f.ukuran) from _kp_foto_barang() f where not exists (select 1 from _kp_foto_punya() s where s.kode = f.kode and s.warna = f.warna)) z);
end $f$;

create or replace function public.kp_foto_kemas() returns json language plpgsql stable security definer set search_path to 'public' as $f$
begin
  if not public._kp_boleh() then raise exception 'Akses ditolak.'; end if;
  return (with pr as (select platform, id_sku, upper(btrim(kode)) k, _rapi_warna(warna) w from mp_api_produk where coalesce(kode, '') <> ''),
    it as (select o.platform, z ->> 'id_sku' s, coalesce((z ->> 'qty')::numeric, 1) q from mp_api_pesanan o cross join lateral jsonb_array_elements(o.barang::jsonb) z where o.waktu_dibuat > now() - interval '30 days' and o.status !~* 'cancel|batal'),
    j as (select k, w, sum(q)::int n from it join pr on pr.id_sku = it.s and pr.platform = it.platform group by 1, 2),
    bo as (select distinct on (upper(btrim(kode))) upper(btrim(kode)) k, nama_barang from barang_order where btrim(coalesce(kode, '')) <> '' order by upper(btrim(kode)), id)
    select coalesce(json_agg(json_build_object('k', b.kode, 'w', b.warna, 'n', bo.nama_barang, 'q', coalesce(j.n, 0), 'f', coalesce(s.url, f.url), 's', s.url is not null, 'o', s.oleh, 't', s.waktu) order by coalesce(j.n, 0) desc, b.kode, b.warna), '[]')
      from barang_barcode b left join bo on bo.k = b.kode left join j on j.k = b.kode and j.w = b.warna
      left join _kp_foto_punya() s on s.kode = b.kode and s.warna = b.warna left join _kp_foto_barang() f on f.kode = b.kode and f.warna = b.warna);
end $f$;

create or replace function public.kp_foto_simpan(p_kode text, p_warna text, p_berkas text) returns json language plpgsql security definer set search_path to 'public' as $f$
declare k text := upper(btrim(coalesce(p_kode, ''))); w text := public._rapi_warna(p_warna); lama text;
begin
  if not public._kp_boleh() then raise exception 'Akses ditolak.'; end if;
  if not exists (select 1 from barang_barcode where kode = k and warna = w) then return json_build_object('ok', false, 'pesan', 'Barang ini tidak ada di daftar label.'); end if;
  if p_berkas is not null and not exists (select 1 from storage.objects where bucket_id = 'foto-barang' and name = p_berkas) then return json_build_object('ok', false, 'pesan', 'Fotonya belum terkirim, coba lagi.'); end if;
  perform pg_advisory_xact_lock(hashtext('kp_foto|' || k || '|' || w));
  select berkas into lama from kp_foto_sendiri where kode = k and warna = w order by id desc limit 1;
  if lama is not distinct from p_berkas then return json_build_object('ok', true); end if;   -- klik ganda tidak mencatat dua kali
  insert into kp_foto_sendiri (kode, warna, berkas, oleh) values (k, w, p_berkas, coalesce((select nama from pengguna where lower(email) = lower(auth.jwt() ->> 'email') and aktif limit 1), auth.jwt() ->> 'email'));
  return json_build_object('ok', true);
end $f$;
revoke all on function public.kp_foto_kemas(), public.kp_foto_simpan(text, text, text) from public, anon;
grant execute on function public.kp_foto_kemas(), public.kp_foto_simpan(text, text, text) to authenticated;
