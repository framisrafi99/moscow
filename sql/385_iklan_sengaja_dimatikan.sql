-- 385 (25 Des 2026): barang yang sengaja dimatikan di toko online tidak ikut peringatan stok kosong.
insert into public.mp_api_atur (kunci, nilai) values ('iklan_kosong_sengaja', 'M07,M07B,M07C') on conflict (kunci) do update set nilai = excluded.nilai;
create or replace function public._iklan_kosong() returns table (id text, nama text, kode text, varian int, stok_kp numeric, stok_gudang numeric, dibaca timestamptz) language sql stable security definer set search_path to 'public' as $$
  with ik as (select distinct id_produk from mp_iklan_produk where platform = 'shopee' and id_produk <> 'TOTAL' and bulan = to_char((now() at time zone 'Asia/Jakarta')::date - 1, 'YYYY-MM')
                and id_produk not in (select k.id_produk from mp_iklan_keluar k where k.platform = 'shopee')
              union select i.id_produk[1] from mp_iklan i where i.platform = 'shopee' and i.status = 'ongoing' and cardinality(i.id_produk) = 1),
  p as (select x.id_produk, min(x.nama) nama, array_remove(array_agg(distinct upper(x.kode)), null) kd, count(*)::int n, max(x.ditarik) d
          from mp_api_produk x join ik on ik.id_produk = x.id_produk where x.platform = 'shopee' and x.status_produk = 'NORMAL' group by 1 having bool_and(coalesce(x.stok_platform, 0) <= 0)),
  s as (select upper(b ->> 'k') k, coalesce((b -> 'q' ->> 'kp')::numeric, 0) kp, coalesce((b -> 'q' ->> 'gudang')::numeric, 0) g from hasil_hitung h, jsonb_array_elements(h.data -> 'barang') b where h.kunci = 'stok:semua')
  select p.id_produk, p.nama, array_to_string(p.kd, ', '), p.n, greatest(coalesce((select sum(kp) from s where s.k = any (p.kd)), 0), 0), greatest(coalesce((select sum(g) from s where s.k = any (p.kd)), 0), 0), p.d
    from p where p.d > now() - interval '30 hours'
     and not (cardinality(p.kd) > 0 and p.kd <@ string_to_array(coalesce((select nilai from mp_api_atur where kunci = 'iklan_kosong_sengaja'), ''), ',')) $$;

