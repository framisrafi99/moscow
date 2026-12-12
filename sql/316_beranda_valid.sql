-- 12 Des 2026: angka Beranda (Master Data, Kendali Bisnis, aplikasi Mike) dibuat valid:
-- 1) Jumlah pesanan bulan lalu dibandingkan per platform sampai tanggal data terakhir platform itu
--    (sebelumnya memakai tanggal terakhir gabungan, sehingga Shopee yang baru di-upload s/d tgl 9 dibandingkan dengan 12 hari bulan lalu).
-- 2) Laba kotor bulan berjalan: omzet dikurangi HPP barang terjual (rumus sama dengan laporan_hpp_jual), plus nilai penjualan yang belum punya HPP.
-- 3) Omzet bulan lalu satu bulan penuh, untuk pembanding proyeksi akhir bulan.
-- 4) dataOff: sampai tanggal berapa data tiap platform Official sudah masuk; otoTokopedia: Tokopedia otomatis dari API.
CREATE OR REPLACE FUNCTION public.beranda_kpi(p_bulan text, p_batas integer DEFAULT 10)
 RETURNS json
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
#variable_conflict use_column
declare
  hari date := (now() at time zone 'Asia/Makassar')::date;
  a date; b date; la date; lb date; berjalan boolean; akhir date;
  off_v int; off_l int; offl_v int; offl_l int; res_v int; res_l int; adaLalu boolean;
  stok jsonb; pf jsonb; h jsonb; lj numeric; lh numeric; lt numeric; lalu_penuh numeric;
begin
  if coalesce((select public.peran_saya()), '') not in ('manajemen', 'kendali_bisnis') then raise exception 'Akses ditolak.'; end if;
  if coalesce(p_bulan, '') ~ '^\d{4}-\d{2}$' then a := to_date(p_bulan || '-01', 'YYYY-MM-DD'); else a := date_trunc('month', hari)::date; end if;
  if a > hari then a := date_trunc('month', hari)::date; end if;
  berjalan := a = date_trunc('month', hari)::date;
  b := case when berjalan then hari else (a + interval '1 month' - interval '1 day')::date end;
  la := (a - interval '1 month')::date;
  lb := least((la + (b - a))::date, (a - 1));

  with m as (
    select platform pf, no_pesanan, (waktu_dibuat at time zone 'Asia/Makassar')::date t from mp_pesanan
     where toko = 'Official' and status !~* 'batal|cancel|belum bayar' and (waktu_dibuat at time zone 'Asia/Makassar')::date between la and b),
  ak as (select pf, max(t) filter (where t between a and b) s from m group by pf)
  select count(distinct m.no_pesanan) filter (where m.t between a and b),
         count(distinct m.no_pesanan) filter (where m.t between la and least(lb, (la + (coalesce(ak.s, b) - a))::date)),
         bool_or(m.t between la and lb), min(ak.s)
    into off_v, off_l, adaLalu, akhir
    from m join ak on ak.pf = m.pf;

  select coalesce(jsonb_agg(jsonb_build_object('pf', k.pf, 'v', coalesce(z.n, 0)) order by k.urut), '[]') into pf
    from (values ('Shopee', 1), ('Tokopedia', 2), ('Lazada', 3)) k(pf, urut)
    left join (select platform, count(distinct no_pesanan) n from mp_pesanan
                where toko = 'Official' and status !~* 'batal|cancel|belum bayar' and (waktu_dibuat at time zone 'Asia/Makassar')::date between a and b group by platform) z on z.platform = k.pf;
  select count(distinct no_nota) filter (where tanggal between a and b), count(distinct no_nota) filter (where tanggal between la and lb)
    into offl_v, offl_l from toko_jual_log where toko = 'Toko Offline' and coalesce(no_nota, '') <> '' and tanggal between la and b;
  select count(distinct no_order) filter (where tanggal between a and b), count(distinct no_order) filter (where tanggal between la and lb)
    into res_v, res_l from order_log where tipe = 'Reseller' and coalesce(status, '') <> 'Batal' and tanggal between la and b;

  with br as (select x from hasil_hitung, jsonb_array_elements(data::jsonb -> 'barang') x where kunci = 'stok:semua'),
  kp as (select x ->> 'k' k, x ->> 'n' n, (x -> 'q' ->> 'kp')::numeric q, coalesce((x -> 'q' ->> 'gudang')::numeric, 0) g from br where x -> 'q' ? 'kp')
  select jsonb_build_object(
      'batas', p_batas,
      'n', (select count(*) from kp where q > 0 and q <= p_batas),
      'minus', (select count(*) from kp where q < 0),
      'list', coalesce((select jsonb_agg(jsonb_build_object('k', k, 'n', n, 'q', q, 'g', g) order by q, n) from kp where q > 0 and q <= p_batas), '[]'),
      'diperbarui', (select data::jsonb ->> 'diperbarui' from hasil_hitung where kunci = 'stok:semua'))
    into stok;

  -- Laba kotor: penjualan a..b dikurangi HPP barang terjual. HPP per kode dari hasil hitung 'hpp' (sama dengan laporan_hpp_jual).
  h := coalesce((select data::jsonb -> 'hpp' from hasil_hitung where kunci = 'hpp'), '{}'::jsonb);
  with jual as (
    select p.kode k, greatest(o.qty - coalesce(o.qty_return, 0), 0) q,
           case when o.qty > 0 then coalesce(o.subtotal, 0) * greatest(o.qty - coalesce(o.qty_return, 0), 0) / o.qty else 0 end v
      from mp_pesanan o
      left join (select distinct on (kunci) kunci, kode, st from (
              select upper(public._mp_t(nama_produk, 250) || '|' || public._mp_t(coalesce(variasi, ''), 120)) kunci, upper(trim(kode)) kode,
                     coalesce(nullif(trim(status), ''), 'Dikonfirmasi') st, baris_sheet, id from mp_padanan) x
            order by kunci, baris_sheet desc nulls first, id desc) p
        on p.kunci = upper(public._mp_t(o.nama_produk, 250) || '|' || public._mp_t(coalesce(o.variasi, ''), 120)) and p.st = 'Dikonfirmasi'
     where o.toko = 'Official' and (o.waktu_dibuat at time zone 'Asia/Makassar')::date between a and b and coalesce(o.status, '') !~* '(batal|cancel|belum bayar|unpaid)'
    union all
    select upper(trim(split_part(t.kode, '-', 1))), t.qty_terjual, coalesce(t.total, 0) from toko_jual_log t
     where t.tanggal between a and b and coalesce(t.toko, '') !~* '\((batal|arsip)'
    union all
    select upper(trim(split_part(r.kode, '-', 1))), r.qty, coalesce(r.total, 0) from order_log r
     where r.tipe = 'Reseller' and coalesce(r.status, '') <> 'Batal' and r.tanggal between a and b),
  nilai as (select q, v, nullif(h ->> k, '')::numeric hp from jual where q <> 0)
  select coalesce(sum(v), 0), coalesce(sum(case when hp > 0 then q * hp else 0 end), 0), coalesce(sum(case when hp > 0 then 0 else v end), 0)
    into lj, lh, lt from nilai;

  -- Omzet bulan lalu satu bulan penuh (pembanding proyeksi akhir bulan).
  select coalesce((select sum(subtotal - coalesce(qty_return, 0) * coalesce(harga_setelah_diskon, 0)) from mp_pesanan
                    where toko = 'Official' and status !~* 'batal|cancel|belum bayar' and (waktu_dibuat at time zone 'Asia/Makassar')::date between la and (a - 1)), 0)
       + coalesce((select sum(coalesce(total, 0)) from toko_jual_log where tanggal between la and (a - 1) and coalesce(toko, '') !~* '\((batal|arsip)'), 0)
       + coalesce((select sum(total) from order_log where tipe = 'Reseller' and coalesce(status, '') <> 'Batal' and tanggal between la and (a - 1)), 0)
    into lalu_penuh;

  return json_build_object('ok', true,
    'psn', json_build_object('v', coalesce(off_v, 0), 'l', case when coalesce(adaLalu, false) then coalesce(off_l, 0) end, 'pf', pf, 'akhirOff', akhir),
    'stok', stok,
    'laba', json_build_object('jual', round(lj), 'hpp', round(lh), 'tanpa', round(lt)),
    'laluPenuh', round(lalu_penuh),
    'hariBulan', extract(day from (a + interval '1 month' - interval '1 day'))::int,
    -- data Official per platform dianggap lengkap sampai tanggal upload/tarik terakhir (bukan tanggal pesanan terakhir)
    'dataOff', (select json_object_agg(platform, least(d, b)) from (select platform, max((waktu_upload at time zone 'Asia/Makassar')::date) d from mp_pesanan
                 where toko = 'Official' and waktu_upload is not null group by platform) u),
    'otoTokopedia', coalesce((select nilai from mp_api_atur where kunci = 'tokopedia_otomatis'), '') = 'ya',
    'upload', (select json_object_agg(toko, pf) from (select toko, json_object_agg(platform, akhir) pf from (
        select toko, platform, max((waktu_dibuat at time zone 'Asia/Makassar')::date) akhir from mp_pesanan
         where toko like 'Consignment%' and (waktu_dibuat at time zone 'Asia/Makassar')::date between a and b group by 1, 2) u group by toko) v));
end $function$;
