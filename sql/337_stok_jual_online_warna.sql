-- 337 (22 Des 2026): Stok jual online per warna.
-- hasil_hitung 'stok:semua' kini menyimpan rincian per warna (stoksemua.js v2: barang[].w = {kp:{warna:q}, gudang:{warna:q}}).
-- mp_stok_jual_online() menambah daftar warna (x.w) untuk barang yang punya rincian warna (cat), lengkap dengan
-- terjual per hari, target 30 hari, dan stok Shopee/Tokopedia/Lazada per warna. Tanda kode (kurang/minus/lebih) ikut menyala
-- bila salah satu warnanya bermasalah. Hanya baca.
create or replace function public.mp_stok_jual_online()
returns json language plpgsql stable security definer set search_path to 'public' as $$
declare hasil json;
begin
  if coalesce((select public.peran_saya()), '') not in ('manajemen', 'kendali_bisnis') then raise exception 'Akses ditolak.'; end if;
  with
  bar as (select e from hasil_hitung h, jsonb_array_elements(h.data -> 'barang') e where h.kunci = 'stok:semua'),
  st as (
    select upper(e ->> 'k') kode, e ->> 'n' nama, e ->> 'kat' kat,
           coalesce((e -> 'q' ->> 'kp')::numeric, 0) kp, coalesce((e -> 'q' ->> 'gudang')::numeric, 0) gudang
      from bar),
  stw as (
    select kode, warna, sum(kp) kp, sum(gudang) gudang from (
      select upper(e ->> 'k') kode, upper(x.key) warna, x.value::numeric kp, 0::numeric gudang from bar, jsonb_each_text(e -> 'w' -> 'kp') x
      union all
      select upper(e ->> 'k'), upper(x.key), 0, x.value::numeric from bar, jsonb_each_text(e -> 'w' -> 'gudang') x) z
     group by 1, 2),
  pd as (
    select distinct on (k) k, kode, warna from (
      select upper(public._mp_t(nama_produk, 250) || '|' || public._mp_t(coalesce(variasi, ''), 120)) k, upper(kode) kode,
             upper(regexp_replace(trim(coalesce(warna, '')), '\s+', ' ', 'g')) warna, waktu
        from mp_padanan where coalesce(status, '') <> 'Diabaikan' and coalesce(kode, '') <> '') z
     order by k, waktu desc),
  jl as (
    select pd.kode, pd.warna, greatest(coalesce(p.qty, 0) - coalesce(p.qty_return, 0), 0) q
      from mp_pesanan p
      join pd on pd.k = upper(public._mp_t(p.nama_produk, 250) || '|' || public._mp_t(coalesce(p.variasi, ''), 120))
     where p.toko = 'Official' and coalesce(p.status, '') !~* 'batal|cancel|belum bayar'
       and p.waktu_dibuat >= ((now() at time zone 'Asia/Makassar')::date - 60)::timestamp at time zone 'Asia/Makassar'
       and p.waktu_dibuat < ((now() at time zone 'Asia/Makassar')::date)::timestamp at time zone 'Asia/Makassar'),
  jual as (select kode, sum(q) q60 from jl group by 1),
  jualw as (select kode, warna, sum(q) q60 from jl where warna <> '' group by 1, 2),
  pw as (
    select platform, upper(kode) kode, upper(regexp_replace(trim(coalesce(warna, '')), '\s+', ' ', 'g')) warna, max(stok_platform) s
      from mp_api_produk
     where cara_padan = 'padanan' and status_produk in ('NORMAL', 'ACTIVATE', 'live', 'active')
     group by 1, 2, 3),
  mp as (
    select kode,
           sum(s) filter (where platform = 'shopee') shopee, bool_or(s >= 10000) filter (where platform = 'shopee') shopee_tetap,
           sum(s) filter (where platform = 'tiktok') tokopedia, bool_or(s >= 10000) filter (where platform = 'tiktok') tokopedia_tetap,
           sum(s) filter (where platform = 'lazada') lazada, bool_or(s >= 10000) filter (where platform = 'lazada') lazada_tetap
      from pw group by 1),
  mpw as (
    select kode, warna,
           sum(s) filter (where platform = 'shopee') shopee, sum(s) filter (where platform = 'tiktok') tokopedia, sum(s) filter (where platform = 'lazada') lazada
      from pw where warna <> '' group by 1, 2),
  -- Per warna: hanya untuk kode yang punya rincian warna di stok Master Data.
  wk as (select distinct kode from stw),
  ww as (
    select w.kode, w.warna, coalesce(stw.kp, 0) kp, coalesce(stw.gudang, 0) gudang, coalesce(stw.kp, 0) + coalesce(stw.gudang, 0) total,
           round(coalesce(jualw.q60, 0) / 60.0, 1) harian, round(coalesce(jualw.q60, 0) / 60.0 * 30) target, mpw.shopee, mpw.tokopedia, mpw.lazada
      from (select kode, warna from stw union select kode, warna from jualw where kode in (select kode from wk)
            union select kode, warna from mpw where kode in (select kode from wk)) w
      left join stw using (kode, warna) left join jualw using (kode, warna) left join mpw using (kode, warna)),
  ww2 as (
    select ww.*, case when harian > 0 then round(total / harian) end hari,
           (kp < 0 or gudang < 0) minus,
           (coalesce(shopee, 0) between 1 and 9999 and shopee > greatest(total, 0)) or (coalesce(tokopedia, 0) between 1 and 9999 and tokopedia > greatest(total, 0))
             or (coalesce(lazada, 0) between 1 and 9999 and lazada > greatest(total, 0)) lebih,
           (target > 0 and total < target) kurang
      from ww where total <> 0 or target > 0 or coalesce(shopee, 0) + coalesce(tokopedia, 0) + coalesce(lazada, 0) > 0),
  wagg as (
    select kode, count(*) filter (where kurang) w_kurang, count(*) filter (where minus) w_minus, count(*) filter (where lebih) w_lebih,
           json_agg(json_build_object('w', case when warna = '' then '(warna belum jelas)' else warna end, 'kp', kp, 'g', gudang, 't', total, 'h', harian, 'tg', target, 'hr', hari,
                    'sp', shopee, 'tk', tokopedia, 'lz', lazada, 'mn', minus, 'lb', lebih, 'kr', kurang)
                    order by minus desc, kurang desc, coalesce(hari, 99999), lebih desc, warna) daftar
      from ww2 group by 1),
  kd as (select kode from st union select kode from jual union select kode from mp),
  b as (
    select kd.kode, coalesce(st.nama, (select nama_barang from barang_order bo where upper(bo.kode) = kd.kode limit 1), kd.kode) nama,
           coalesce(st.kat, (select kategori from barang_order bo where upper(bo.kode) = kd.kode limit 1), '') kat,
           coalesce(st.kp, 0) kp, coalesce(st.gudang, 0) gudang, coalesce(st.kp, 0) + coalesce(st.gudang, 0) total,
           coalesce(jual.q60, 0) q60, round(coalesce(jual.q60, 0) / 60.0, 1) harian, round(coalesce(jual.q60, 0) / 60.0 * 30) target,
           mp.shopee, coalesce(mp.shopee_tetap, false) shopee_tetap, mp.tokopedia, coalesce(mp.tokopedia_tetap, false) tokopedia_tetap,
           mp.lazada, coalesce(mp.lazada_tetap, false) lazada_tetap, st.kode is not null di_md,
           coalesce(wagg.w_kurang, 0) w_kurang, coalesce(wagg.w_minus, 0) w_minus, coalesce(wagg.w_lebih, 0) w_lebih, wagg.daftar
      from kd left join st using (kode) left join jual using (kode) left join mp using (kode) left join wagg using (kode)),
  b2 as (
    select b.*,
           case when harian > 0 then round(total / harian) end hari,
           (kp < 0 or gudang < 0 or w_minus > 0) minus,
           ((not shopee_tetap and coalesce(shopee, 0) > greatest(total, 0)) or (not tokopedia_tetap and coalesce(tokopedia, 0) > greatest(total, 0))
             or (not lazada_tetap and coalesce(lazada, 0) > greatest(total, 0)) or w_lebih > 0) lebih,
           (shopee_tetap or tokopedia_tetap or lazada_tetap) tetap,
           ((target > 0 and total < target) or w_kurang > 0) kurang
      from b
     where total <> 0 or q60 > 0 or coalesce(shopee, 0) + coalesce(tokopedia, 0) + coalesce(lazada, 0) > 0)
  select json_build_object(
    'ok', true,
    'diperbarui', (select data ->> 'diperbarui' from hasil_hitung where kunci = 'stok:semua'),
    'ditarik', (select json_object_agg(platform, t) from (select platform, max(ditarik) t from mp_api_produk group by 1) z),
    'hari', 60,
    'ringkas', (select json_build_object('kode', count(*), 'kurang', count(*) filter (where kurang), 'minus', count(*) filter (where minus),
                  'lebih', count(*) filter (where lebih), 'tetap', count(*) filter (where tetap), 'tanpaMd', count(*) filter (where not di_md),
                  'warnaKurang', sum(w_kurang), 'warnaMinus', sum(w_minus)) from b2),
    'baris', (select coalesce(json_agg(json_build_object('k', kode, 'n', nama, 'kat', kat, 'kp', kp, 'g', gudang, 't', total, 'h', harian, 'tg', target, 'hr', hari,
                  'sp', shopee, 'spT', shopee_tetap, 'tk', tokopedia, 'tkT', tokopedia_tetap, 'lz', lazada, 'lzT', lazada_tetap,
                  'mn', minus, 'lb', lebih, 'kr', kurang, 'tt', tetap, 'md', di_md,
                  'wKr', w_kurang, 'wMn', w_minus, 'wLb', w_lebih, 'w', daftar)
                order by minus desc, lebih desc, kurang desc, coalesce(hari, 99999), kode), '[]') from b2)
  ) into hasil;
  return hasil;
end $$;
revoke all on function public.mp_stok_jual_online() from public, anon;
grant execute on function public.mp_stok_jual_online() to authenticated;
