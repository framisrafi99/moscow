-- 361: Mike (kendali_bisnis) melihat riwayat perubahan harga toko online, hanya baca. Varian yang diubah bersamaan digabung satu baris.
create or replace function public.kp_harga_riwayat()
returns json language plpgsql stable security definer set search_path to 'public' as $$
declare v json;
begin
  if coalesce(public.peran_saya(), '') not in ('manajemen', 'kendali_bisnis') then raise exception 'Akses ditolak.'; end if;
  with g as (
    select l.token, l.platform, l.kode, l.lama, l.baru, l.hasil, l.oleh, min(l.waktu) w, count(*) n, min(l.nama) nama, min(l.pesan) pesan,
           string_agg(distinct nullif(coalesce(nullif(l.warna, ''), l.variasi), ''), ', ') v
    from kp_harga_log l group by 1, 2, 3, 4, 5, 6, 7 order by min(l.waktu) desc limit 300),
  hp as (select k.kode, round(public._mde_hpp_kini(k.kode)) hpp from (select distinct kode from g where kode is not null) k)
  select coalesce(json_agg(json_build_object('w', g.w, 'p', g.platform, 'k', g.kode, 'n', coalesce(b.nama_barang, g.nama), 'v', g.v, 'jml', g.n, 'lama', g.lama, 'baru', g.baru,
           'hpp', hp.hpp, 'hasil', g.hasil, 'pesan', g.pesan, 'oleh', coalesce(p.nama, g.oleh)) order by g.w desc), '[]') into v
  from g left join hp on hp.kode = g.kode
  left join lateral (select nama_barang from barang_order o where upper(btrim(o.kode)) = g.kode order by o.id limit 1) b on true
  left join lateral (select nama from pengguna u where lower(u.email) = lower(g.oleh) limit 1) p on true;
  return v;
end $$;
revoke all on function public.kp_harga_riwayat() from public, anon;
grant execute on function public.kp_harga_riwayat() to authenticated;
