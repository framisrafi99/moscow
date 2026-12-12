-- 307: produk toko Official yang ditarik lewat API (mulai dari Tokopedia/TikTok), per SKU,
-- beserta pemasangan otomatis ke kode barang.
-- Dipasang 12 Des 2026.
--
-- Tabel ini TERPISAH dari mp_padanan. Pemasangan dihitung dari padanan yang sudah ada
-- (nama produk + variasi, sama seperti unggahan manual) dan dari SKU penjual bila SKU itu
-- sama dengan kode barang. mp_padanan, stok, dan data toko tidak diubah.
-- Hanya server (service_role) yang membaca tabel; tampilan lewat rpc mp_api_pantau_md.

create table if not exists public.mp_api_produk (
  platform text not null,
  id_sku text not null,
  id_produk text not null,
  nama text not null,
  variasi text,
  sku_penjual text,
  harga numeric,
  stok_platform numeric,
  status_produk text,
  kode text,
  warna text,             -- warna dari padanan (barang yang stoknya per warna, mis. cat M02)
  cara_padan text,        -- 'padanan' | 'sku_penjual' | 'ganda' (lebih dari satu kode) | null
  kode_lain text[],       -- bila ganda: semua pasangan 'kode|warna' yang cocok
  ditarik timestamptz not null default now(),
  primary key (platform, id_sku)
);
create index if not exists mp_api_produk_kode on public.mp_api_produk (platform, kode);
alter table public.mp_api_produk enable row level security;
revoke all on public.mp_api_produk from anon, authenticated;

-- Pemasangan otomatis. Dipanggil fungsi tarik produk setelah menyimpan; aman diulang.
create or replace function public.mp_api_padankan(p_platform text)
returns json
language plpgsql
security definer
set search_path = public
as $$
declare n_padan int; n_sku int; n_ganda int; n_kosong int;
begin
  -- Padanan dirapikan sekali (nama + variasi, huruf kecil, spasi dirapikan), lalu dicocokkan ke SKU.
  -- Aturannya SAMA dengan perhitungan stok Kantor Packing (kp.js): variasi "Default" BERBEDA dari variasi kosong
  -- (12 Des 2026: Shopee menulis variasi kosong, Tokopedia menulis "Default" untuk produk yang sama).
  -- Satuan stok = kode barang + warna (warna boleh kosong).
  with pd as (
    select lower(public._mp_t(nama_produk, 250)) n, lower(public._mp_t(variasi, 120)) v,
           array_agg(distinct upper(kode) || '|' || upper(btrim(coalesce(warna, ''))) order by upper(kode) || '|' || upper(btrim(coalesce(warna, '')))) kw
      from mp_padanan
     where coalesce(status, '') <> 'Diabaikan' and coalesce(kode, '') <> ''
     group by 1, 2),
  pr as (
    select id_sku, lower(public._mp_t(nama, 250)) n, lower(public._mp_t(variasi, 120)) v,
           upper(btrim(coalesce(sku_penjual, ''))) sk
      from mp_api_produk where platform = p_platform),
  c as (
    select pr.id_sku, pd.kw, b.kode ks
      from pr
      left join pd on pd.n = pr.n and pd.v = pr.v
      left join lateral (select upper(kode) kode from barang_order where pr.sk <> '' and upper(kode) = pr.sk limit 1) b on true)
  update mp_api_produk p set
    kode = case when array_length(c.kw, 1) = 1 then split_part(c.kw[1], '|', 1) when c.kw is null and c.ks is not null then c.ks else null end,
    warna = case when array_length(c.kw, 1) = 1 then nullif(split_part(c.kw[1], '|', 2), '') else null end,
    cara_padan = case when array_length(c.kw, 1) = 1 then 'padanan' when array_length(c.kw, 1) > 1 then 'ganda' when c.ks is not null then 'sku_penjual' else null end,
    kode_lain = case when array_length(c.kw, 1) > 1 then c.kw else null end
  from c where p.platform = p_platform and p.id_sku = c.id_sku;

  select count(*) filter (where cara_padan = 'padanan'), count(*) filter (where cara_padan = 'sku_penjual'),
         count(*) filter (where cara_padan = 'ganda'), count(*) filter (where cara_padan is null)
    into n_padan, n_sku, n_ganda, n_kosong
    from mp_api_produk where platform = p_platform;
  return json_build_object('padanan', n_padan, 'skuPenjual', n_sku, 'ganda', n_ganda, 'belum', n_kosong);
end $$;
revoke all on function public.mp_api_padankan(text) from public, anon, authenticated;
grant execute on function public.mp_api_padankan(text) to service_role;
