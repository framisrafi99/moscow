-- Formulir produk baru: daftar barang lengkap (termasuk yang belum dijual), kategori dan kode berikutnya, nama pengisi.
create or replace function public.kp_produk_baru_daftar() returns json language plpgsql stable security definer set search_path to 'public' as $f$
declare m text := coalesce((select nilai from mp_api_atur where kunci = 'kp_baru'), '');
begin
  if not public._kp_boleh() then raise exception 'Akses ditolak.'; end if;
  return json_build_object('boleh', m = 'ya' or (m = 'uji' and public.peran_saya() = 'manajemen'), 'mode', m,
    'saya', (select nama from pengguna where aktif and email = lower(coalesce(auth.jwt() ->> 'email', '')) limit 1),
    'daftarkan', public._boleh_peran(array['gudang', 'manajemen']),
    'kat', (select json_agg(json_build_object('kat', k, 'kode', public._produk_kode_berikut(k)) order by o) from unnest(array['Produk Cat Moscow', 'Produk Kenka by Moscow', 'Produk Kuas', 'Produk Sikat', 'Produk Retail', 'Produk Benang', 'Produk Tali Sepatu', 'Produk Electric']) with ordinality z(k, o)),
    'barang', (select coalesce(json_agg(json_build_object('k', b.k, 'n', b.nama_barang, 'kat', b.kategori, 'hj', b.harga_jual,
        'hpp', round(coalesce(nullif(public._mde_hpp_kini(b.k), 0), (select a.hpp from hpp_acuan a where a.kode = b.k))),
        'w', (select coalesce(json_agg(x order by x), '[]') from unnest(public._varian_pecah(b.varian_warna)) x where not x = any (public._varian_pecah(b.varian_nonaktif)))) order by b.id), '[]')
      from (select distinct on (upper(btrim(kode))) upper(btrim(kode)) k, * from barang_order where btrim(coalesce(kode, '')) <> '' and position('-' in kode) = 0 order by upper(btrim(kode)), id) b),
    'daftar', (select coalesce(json_agg(json_build_object('token', b.token, 'nama', b.nama, 'w', b.dibuat, 'oleh', b.oleh, 'isi', b.isi - 'deskripsi',
        'toko', (select coalesce(json_object_agg(t.platform, json_build_object('hasil', t.hasil, 'id', t.id_produk, 'pesan', t.pesan)), '{}') from kp_produk_baru_toko t where t.token = b.token)) order by b.dibuat desc), '[]')
      from (select * from kp_produk_baru order by dibuat desc limit 40) b));
end $f$;
