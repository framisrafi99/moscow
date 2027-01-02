-- 417: biaya iklan produk Kenka per bulan, untuk bagi hasil Kenka (mulai Des 2026 iklan dipotong dulu, lalu sisanya dibagi).
-- Shopee: biaya per halaman produk (mp_iklan_produk + iklan satu produk), termasuk PPN. TikTok/Tokopedia: total iklan bulan itu (dibagi aplikasi menurut porsi penjualan).
create or replace function public.kenka_iklan(p_bulan text, p_kode text[]) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare ppn numeric; sh jsonb; tt numeric; ada boolean;
begin
  if (select public.peran_saya()) is distinct from 'manajemen' then return jsonb_build_object('ok', false, 'pesan', 'Akses ditolak.'); end if;
  if coalesce(p_bulan, '') !~ '^\d{4}-(0[1-9]|1[0-2])$' then return jsonb_build_object('ok', false, 'pesan', 'Bulan tidak valid.'); end if;
  select coalesce((select nilai::numeric from mp_api_atur where kunci = 'iklan_ppn'), 1) into ppn;
  select exists (select 1 from mp_iklan_produk where platform = 'shopee' and bulan = p_bulan and id_produk <> 'TOTAL') into ada;
  with m as (select id_produk, array_agg(distinct upper(btrim(kode))) kode from mp_api_produk where platform = 'shopee' and coalesce(btrim(kode), '') <> '' group by 1),
  g as (select id_produk, sum(biaya) b from (
      select id_produk, biaya from mp_iklan_produk where platform = 'shopee' and bulan = p_bulan and id_produk <> 'TOTAL'
      union all select i.id_produk[1], x.biaya from mp_iklan_hari x join mp_iklan i on i.platform = x.platform and i.id_iklan = x.id_iklan
       where x.platform = 'shopee' and to_char(x.tanggal, 'YYYY-MM') = p_bulan and cardinality(i.id_produk) = 1) z group by 1)
  select coalesce(jsonb_agg(jsonb_build_object('kode', to_jsonb(m.kode), 'b', g.b * ppn) order by g.b desc), '[]') into sh from g join m using (id_produk) where g.b > 0 and m.kode <@ p_kode;
  select sum(nominal) into tt from acc_log where status = 'Aktif' and jenis = 'Keluar' and to_char(tanggal, 'YYYY-MM') = p_bulan and kategori = 'Iklan & promosi' and akun like 'Dana Tokopedia%' and keterangan ~* 'payment for tiktok ads';
  return jsonb_build_object('ok', true, 'shopee', sh, 'tiktok', coalesce(tt, 0), 'lengkap', ada and tt is not null);
end $$;
revoke all on function public.kenka_iklan(text, text[]) from public, anon;
grant execute on function public.kenka_iklan(text, text[]) to authenticated;
