-- 308: Master Data › Penjualan › Sambungan marketplace › bagian Produk & kode barang.
-- Dipasang 12 Des 2026.
--
-- rpc baca-saja (manajemen & Kendali Bisnis): ringkasan pemasangan SKU marketplace ke kode
-- barang (+ warna), daftar SKU yang belum terpasang (urut paling laku 90 hari), dan SARAN kode barang + warna.
-- Saran tidak dipasang otomatis: padanan resmi tetap diisi manajemen di menu Marketplace
-- Master Data lama (mp_padanan). Tidak mengubah apa pun.
-- "Terpasang" = punya padanan, karena hanya padanan yang dibaca perhitungan stok Kantor Packing.
-- SKU yang hanya cocok lewat SKU penjual tetap dihitung belum terpasang dan tampil sebagai saran (12 Des 2026).
--
-- Aturan saran: padanan yang variasinya sama (huruf & angka saja, tanpa tanda baca/spasi;
-- kosong = default) DAN namanya saling memuat (salah satu nama berisi nama yang lain,
-- minimal 12 huruf). Contoh: judul toko "Sikat Soft Handle Putih / Soft brush" memuat
-- padanan "Sikat Soft Handle Putih".

create or replace function public._mp_rapat(v text)
returns text language sql immutable set search_path = '' as $$
  select regexp_replace(lower(coalesce(v, '')), '[^a-z0-9]+', '', 'g')
$$;

create or replace function public.mp_api_produk_md(p_platform text)
returns json
language plpgsql
stable
security definer
set search_path = public
as $$
declare hasil json;
begin
  if coalesce((select public.peran_saya()), '') not in ('manajemen', 'kendali_bisnis') then raise exception 'Akses ditolak.'; end if;

  with
  jual as (
    select b->>'id_sku' id_sku, sum((b->>'qty')::int) q
      from mp_api_pesanan, jsonb_array_elements(barang) b
     where platform = p_platform and status not in ('CANCELLED', 'UNPAID') and waktu_dibuat > now() - interval '90 days'
     group by 1),
  pr as (
    select p.*, coalesce(j.q, 0) q90 from mp_api_produk p left join jual j on j.id_sku = p.id_sku where p.platform = p_platform),
  pd as (
    select public._mp_rapat(nama_produk) n, case when public._mp_rapat(variasi) = '' then 'default' else public._mp_rapat(variasi) end v,
           upper(kode) || '|' || upper(btrim(coalesce(warna, ''))) kode
      from mp_padanan where coalesce(status, '') <> 'Diabaikan' and coalesce(kode, '') <> ''
     group by 1, 2, 3),
  belum as (
    select pr.*, public._mp_rapat(pr.nama) rn, case when public._mp_rapat(pr.variasi) = '' then 'default' else public._mp_rapat(pr.variasi) end rv
      from pr where pr.cara_padan is distinct from 'padanan'
     order by (pr.status_produk = 'ACTIVATE') desc, pr.q90 desc, pr.nama, pr.variasi
     limit 150),
  saran as (
    select id_sku, array_agg(distinct kode order by kode) kode
      from (select b.id_sku, pd.kode
              from belum b join pd on pd.v = b.rv and length(pd.n) >= 12 and length(b.rn) >= 12
                                  and (strpos(b.rn, pd.n) > 0 or strpos(pd.n, b.rn) > 0)
            union all
            -- SKU penjual yang sama dengan kode barang: hanya saran, karena perhitungan stok membaca padanan saja.
            select b.id_sku, b.kode || '|' || coalesce(b.warna, '') from belum b where b.cara_padan = 'sku_penjual' and b.kode is not null) z
     group by id_sku)
  select json_build_object(
    'ok', true,
    'ditarik', (select max(ditarik) from pr),
    'ringkas', json_build_object(
        'sku', (select count(*) from pr),
        'aktif', (select count(*) from pr where status_produk = 'ACTIVATE'),
        'terpasang', (select count(*) from pr where cara_padan = 'padanan'),
        'terpasangAktif', (select count(*) from pr where status_produk = 'ACTIVATE' and cara_padan = 'padanan'),
        'ganda', (select count(*) from pr where cara_padan = 'ganda'),
        'belum', (select count(*) from pr where cara_padan is null or cara_padan = 'sku_penjual'),
        'belumAktif', (select count(*) from pr where status_produk = 'ACTIVATE' and (cara_padan is null or cara_padan = 'sku_penjual')),
        'adaSaran', (select count(*) from saran),
        'sku90', (select count(*) from pr where q90 > 0),
        'sku90Terpasang', (select count(*) from pr where q90 > 0 and cara_padan = 'padanan'),
        'pcs90', (select coalesce(sum(q90), 0) from pr),
        'pcs90Belum', (select coalesce(sum(q90), 0) from pr where cara_padan is distinct from 'padanan')),
    'belum', (select coalesce(json_agg(json_build_object(
        'nama', b.nama, 'var', b.variasi, 'st', b.status_produk, 'q90', b.q90, 'harga', b.harga, 'sku', b.sku_penjual,
        'ganda', b.kode_lain,
        'saran', (select json_agg(json_build_object('k', split_part(k, '|', 1), 'w', nullif(split_part(k, '|', 2), ''),
                                                     'n', (select nama_barang from barang_order o where upper(o.kode) = split_part(k, '|', 1) limit 1)) order by k)
                    from unnest(s.kode) k)
      ) order by (b.status_produk = 'ACTIVATE') desc, b.q90 desc, b.nama, b.variasi), '[]')
        from belum b left join saran s on s.id_sku = b.id_sku)
  ) into hasil;
  return hasil;
end $$;
revoke all on function public.mp_api_produk_md(text) from public, anon;
grant execute on function public.mp_api_produk_md(text) to authenticated;
