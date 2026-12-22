-- 338 (22 Des 2026): persiapan aplikasi Kantor Packing.
-- 1) Nomor resi pesanan marketplace (hanya baca dari API) di mp_api_pesanan_kirim.
-- 2) Barcode internal per kode + warna (barang belum punya barcode di kemasan). Nomor 4 angka mulai 1001 (22 Des: dipendekkan dari 6 angka supaya garisnya cukup tebal di label 20 x 10 mm), tetap, tidak dipakai ulang.
alter table public.mp_api_pesanan_kirim add column if not exists resi text;
create index if not exists mp_api_pesanan_kirim_resi on public.mp_api_pesanan_kirim (resi) where resi is not null;
create or replace function public._mp_api_kirim_jaga() returns trigger language plpgsql as $$
begin
  new.provinsi := coalesce(new.provinsi, old.provinsi);
  new.kota := coalesce(new.kota, old.kota);
  new.ekspedisi := coalesce(new.ekspedisi, old.ekspedisi);
  new.layanan := coalesce(new.layanan, old.layanan);
  new.cara_bayar := coalesce(new.cara_bayar, old.cara_bayar);
  new.cod := coalesce(new.cod, old.cod);
  new.resi := coalesce(new.resi, old.resi);
  return new;
end $$;

create sequence if not exists public.barang_barcode_no start 1001;
create table if not exists public.barang_barcode (
  barcode text primary key default nextval('public.barang_barcode_no')::text,
  kode text not null,
  warna text not null default '',
  dibuat timestamptz not null default now(),
  unique (kode, warna)
);
alter table public.barang_barcode enable row level security;

-- Daftar barcode semua barang (+ warna). Barang / warna baru otomatis mendapat nomor saat daftar ini dibuka.
create or replace function public.barang_barcode_daftar()
returns json language plpgsql security definer set search_path to 'public' as $$
declare hasil json;
begin
  if coalesce((select public.peran_saya()), '') not in ('manajemen', 'kendali_bisnis', 'produksi', 'gudang', 'purchasing_shopeepay') then raise exception 'Akses ditolak.'; end if;
  perform pg_advisory_xact_lock(hashtext('barang_barcode'));
  insert into barang_barcode (kode, warna)
  select kode, warna from (
    select upper(btrim(b.kode)) kode, '' warna, b.id, 0 o from barang_order b
     where btrim(coalesce(b.kode, '')) <> '' and btrim(coalesce(b.varian_warna, '')) = ''
    union all
    select upper(btrim(b.kode)), public._rapi_warna(w.v), b.id, w.o from barang_order b, unnest(string_to_array(b.varian_warna, ',')) with ordinality w(v, o)
     where btrim(coalesce(b.kode, '')) <> '' and public._rapi_warna(w.v) <> '') z
  order by id, o
  on conflict (kode, warna) do nothing;
  select coalesce(json_agg(json_build_object('bc', c.barcode, 'k', c.kode, 'w', c.warna, 'n', b.nama_barang, 'kat', b.kategori,
           'off', (c.warna <> '' and c.warna = any (select public._rapi_warna(x) from unnest(string_to_array(coalesce(b.varian_nonaktif, ''), ',')) x)))
         order by b.id, c.barcode), '[]')
    into hasil
    from barang_barcode c join barang_order b on upper(btrim(b.kode)) = c.kode;
  return hasil;
end $$;
revoke all on function public.barang_barcode_daftar() from public, anon;
grant execute on function public.barang_barcode_daftar() to authenticated;
