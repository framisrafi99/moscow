-- 387 (26 Des 2026): halaman Hasil iklan dikelompokkan + sakelar Aktif / Nonaktif tiap produk (permintaan Mike).
-- Tambahan aksi: jeda / lanjut untuk produk yang punya iklan sendiri (di luar iklan otomatis toko). Iklan toko secara keseluruhan, anggaran, dan target ROAS tetap tidak bisa diubah dari sini.
alter table public.iklan_aksi drop constraint if exists iklan_aksi_aksi_check;
alter table public.iklan_aksi add constraint iklan_aksi_aksi_check check (aksi in ('keluar', 'masuk', 'jeda', 'lanjut'));
-- Batas 5 produk dinonaktifkan per 24 jam berlaku untuk keluar + jeda; kabar Telegram mengikuti istilah di layar.
do $do$ declare d text; begin
  d := pg_get_functiondef('public._iklan_aksi_klaim(text,text,text,text,text)'::regprocedure);
  d := replace(d, 'if p_aksi = ''keluar'' and (select count(*) from iklan_aksi where aksi = ''keluar'' and', 'if p_aksi in (''keluar'', ''jeda'') and (select count(*) from iklan_aksi where aksi in (''keluar'', ''jeda'') and');
  d := replace(d, 'Sudah 5 produk dikeluarkan dalam', 'Sudah 5 produk dinonaktifkan dalam');
  if d !~ 'p_aksi in \(''keluar'', ''jeda''\)' then raise exception 'klaim tidak terganti'; end if; execute d;
  d := pg_get_functiondef('public._iklan_aksi_tutup(bigint,text,text)'::regprocedure);
  d := replace(d, 'case when a.aksi = ''keluar'' then ''⏸ <b>PRODUK DIKELUARKAN DARI IKLAN SHOPEE</b>'' else ''▶️ <b>PRODUK DIMASUKKAN LAGI KE IKLAN SHOPEE</b>'' end', 'case when a.aksi in (''keluar'', ''jeda'') then ''⏸ <b>IKLAN PRODUK DINONAKTIFKAN DI SHOPEE</b>'' else ''▶️ <b>IKLAN PRODUK DIAKTIFKAN DI SHOPEE</b>'' end');
  if d !~ 'DINONAKTIFKAN' then raise exception 'tutup tidak terganti'; end if; execute d;
  d := pg_get_functiondef('public.iklan_aksi_daftar()'::regprocedure);
  d := replace(d, '    ''riwayat'', (select', '    ''kat'', public._iklan_kategori(), ''sendiri'', public._iklan_sendiri(),' || E'\n' || '    ''riwayat'', (select');
  if d !~ '_iklan_sendiri' then raise exception 'daftar tidak terganti'; end if;
  -- Jenis barang tiap produk Shopee = kategori terbanyak dari pilihan-pilihannya.
  execute $f$create or replace function public._iklan_kategori() returns json language sql stable security definer set search_path to 'public' as $q$
    with b as (select distinct on (upper(btrim(kode))) upper(btrim(kode)) k, btrim(regexp_replace(coalesce(kategori, ''), '^Produk\s+', '')) kat from barang_order order by upper(btrim(kode)), id)
    select coalesce(json_object_agg(id_produk, kat), '{}') from (select distinct on (p.id_produk) p.id_produk, b.kat from mp_api_produk p join b on b.k = upper(btrim(p.kode)) where p.platform = 'shopee' and b.kat <> '' group by p.id_produk, b.kat order by p.id_produk, count(*) desc, b.kat) z $q$$f$;
  -- Produk dengan iklan sendiri: yang sedang jalan, atau yang dijeda dari aplikasi ini.
  execute $f$create or replace function public._iklan_sendiri() returns json language sql stable security definer set search_path to 'public' as $q$
    select coalesce(json_agg(json_build_object('id', ip, 'iklan', id_iklan, 'aktif', status = 'ongoing', 'nama', nama, 'kode', kode)), '[]') from (
      select distinct on (i.id_produk[1]) i.id_produk[1] ip, i.id_iklan, i.status, p.nama, p.kode from mp_iklan i join lateral (select min(nama) nama, string_agg(distinct kode, ', ') kode from mp_api_produk where platform = 'shopee' and id_produk = i.id_produk[1]) p on true
       where i.platform = 'shopee' and cardinality(i.id_produk) = 1 and (i.status = 'ongoing' or (i.status = 'paused' and exists (select 1 from iklan_aksi a where a.id_iklan = i.id_iklan and a.aksi = 'jeda' and a.hasil in ('ok', 'periksa')))) order by i.id_produk[1], (i.status = 'ongoing') desc, i.mulai desc) z $q$$f$;
  execute d;
end $do$;
revoke all on function public._iklan_kategori(), public._iklan_sendiri() from public, anon, authenticated;
grant execute on function public._iklan_sendiri() to service_role;
