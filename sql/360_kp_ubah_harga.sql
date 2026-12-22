-- 360 (23 Des 2026): Kantor Packing - ubah harga di 3 toko dari satu layar (Edge Function harga-kirim).
-- Keputusan manajemen 23 Des 2026: petugas Kantor Packing boleh melihat HPP dan mengubah harga langsung tanpa persetujuan; Mike yang mengawasi. Semua perubahan tercatat di kp_harga_log.
-- Mode kp_harga_shopee / _tiktok / _lazada: 'uji' = hanya manajemen, 'ya' = semua peran Kantor Packing, lainnya = mati. Tokopedia menunggu izin Product Modify.
create table if not exists public.kp_harga_log (
  id bigint generated always as identity primary key,
  waktu timestamptz not null default now(), token text not null, platform text not null, id_produk text not null, id_sku text not null,
  kode text, warna text, nama text, variasi text, lama numeric, baru numeric not null,
  hasil text not null default 'proses',   -- proses | ok | gagal | belum_terbaca
  pesan text, oleh text,
  unique (token, platform, id_sku)
);
create index if not exists kp_harga_log_waktu on public.kp_harga_log (waktu desc);
alter table public.kp_harga_log enable row level security;
insert into public.mp_api_atur (kunci, nilai) values ('kp_harga_shopee', 'uji'), ('kp_harga_lazada', 'uji'), ('kp_harga_tiktok', 'mati') on conflict (kunci) do nothing;
grant execute on function public._mde_hpp_kini(text) to service_role;

create or replace function public.kp_produk_daftar()
returns json language plpgsql stable security definer set search_path to 'public' as $$
declare hasil json; mgmt boolean := coalesce(public.peran_saya(), '') = 'manajemen';
begin
  if not public._kp_boleh() then raise exception 'Akses ditolak.'; end if;
  with
  pr as materialized (
    select p.*, upper(regexp_replace(btrim(coalesce(p.warna, '')), '\s+', ' ', 'g')) wr from mp_api_produk p where p.status_produk in ('NORMAL', 'ACTIVATE', 'ACTIVE')),
  bar as materialized (select e from hasil_hitung h, jsonb_array_elements(h.data -> 'barang') e where h.kunci = 'stok:semua'),
  wst as (
    select kode, warna, sum(q) q from (
      select upper(e ->> 'k') kode, upper(x.key) warna, x.value::numeric q from bar, jsonb_each_text(e -> 'w' -> 'kp') x
      union all select upper(e ->> 'k'), upper(x.key), x.value::numeric from bar, jsonb_each_text(e -> 'w' -> 'gudang') x) z group by 1, 2),
  tst as (select upper(e ->> 'k') kode, coalesce((e -> 'q' ->> 'kp')::numeric, 0) + coalesce((e -> 'q' ->> 'gudang')::numeric, 0) q from bar),
  bo as materialized (select distinct on (upper(btrim(kode))) upper(btrim(kode)) kode, nama_barang, kategori, harga_jual, id from barang_order where btrim(coalesce(kode, '')) <> '' order by upper(btrim(kode)), id),
  hp as materialized (select bo.kode, coalesce(nullif(public._mde_hpp_kini(bo.kode), 0), (select a.hpp from hpp_acuan a where a.kode = bo.kode)) hpp from bo),
  g as (
    select kode, wr, json_agg(json_build_object('p', platform, 'id', id_sku, 'ip', id_produk, 'n', nama, 'v', variasi, 'h', harga, 's', stok_platform) order by platform, harga) l
      from pr where cara_padan = 'padanan' and kode is not null group by 1, 2),
  km as materialized (select _mp_rapat(nama_produk) n, _mp_varset(variasi) v, upper(kode) || '|' || upper(btrim(coalesce(warna, ''))) kw
                        from mp_padanan where coalesce(status, '') <> 'Diabaikan' and coalesce(kode, '') <> '' group by 1, 2, 3),
  bl as materialized (select id_sku, platform, nama, variasi, harga, stok_platform, sku_penjual, kode, cara_padan, _mp_rapat(nama) n, _mp_varset(variasi) v from pr where cara_padan is distinct from 'padanan'),
  sr as (
    select id_sku, platform, array_agg(distinct kw) kw from (
      select bl.id_sku, bl.platform, km.kw from bl join km on km.v = bl.v and (km.n = bl.n or (length(km.n) >= 12 and length(bl.n) >= 12 and (strpos(bl.n, km.n) > 0 or strpos(km.n, bl.n) > 0)))
      union all select id_sku, platform, kode || '|' from bl where cara_padan = 'sku_penjual' and kode is not null) z group by 1, 2)
  select json_build_object(
    'hpp', true,
    'ubah', (select json_object_agg(x.p, m.nilai) from (values ('shopee'), ('tiktok'), ('lazada')) x(p) join mp_api_atur m on m.kunci = 'kp_harga_' || x.p where m.nilai = 'ya' or (m.nilai = 'uji' and mgmt)),
    'riwayat', (select coalesce(json_agg(json_build_object('w', waktu, 'p', platform, 'k', kode, 'wr', warna, 'n', nama, 'v', variasi, 'lama', lama, 'baru', baru, 'hasil', z.hasil, 'pesan', pesan, 'oleh', oleh) order by waktu desc, id), '[]') from (select * from kp_harga_log order by waktu desc, id limit 200) z),
    'ditarik', (select json_object_agg(platform, t) from (select platform, max(ditarik) t from mp_api_produk group by 1) z),
    'stok', (select data ->> 'diperbarui' from hasil_hitung where kunci = 'stok:semua'),
    'baris', (select coalesce(json_agg(json_build_object('k', g.kode, 'w', g.wr, 'n', bo.nama_barang, 'kat', bo.kategori, 'hpp', round(hp.hpp), 'hj', bo.harga_jual,
                'stok', case when g.wr <> '' then coalesce(wst.q, 0) else tst.q end, 'l', g.l) order by bo.id nulls last, g.wr), '[]')
                from g left join bo on bo.kode = g.kode left join hp on hp.kode = g.kode left join wst on wst.kode = g.kode and wst.warna = g.wr left join tst on tst.kode = g.kode),
    'barang', (select coalesce(json_agg(json_build_object('k', kode, 'n', nama_barang, 'w', (select coalesce(json_agg(distinct c.warna) filter (where c.warna <> ''), '[]') from barang_barcode c where c.kode = bo.kode)) order by id), '[]') from bo),
    'belum', (select coalesce(json_agg(json_build_object('p', bl.platform, 'id', bl.id_sku, 'n', bl.nama, 'v', bl.variasi, 'h', bl.harga, 's', bl.stok_platform, 'sku', bl.sku_penjual,
                'saran', case when array_length(sr.kw, 1) = 1 then json_build_object('k', split_part(sr.kw[1], '|', 1), 'w', split_part(sr.kw[1], '|', 2)) end) order by bl.platform, bl.nama, bl.variasi), '[]')
                from bl left join sr on sr.id_sku = bl.id_sku and sr.platform = bl.platform)
  ) into hasil;
  return hasil;
end $$;
revoke all on function public.kp_produk_daftar() from public, anon;
grant execute on function public.kp_produk_daftar() to authenticated;
