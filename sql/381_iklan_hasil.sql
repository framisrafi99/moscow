-- 381 (24 Des 2026): laporan iklan marketplace dari API (hanya baca). Edge Function iklan-tarik.
--  mp_iklan        : daftar iklan (nama, status, anggaran, target ROAS, produk)
--  mp_iklan_hari   : hasil per hari. id_iklan 'TOTAL' = semua iklan toko; selain itu per iklan produk
--  mp_iklan_produk : hasil iklan otomatis setingkat toko (GMV Max) per produk per bulan. id_produk 'TOTAL' = seluruh iklan itu
-- jual = penjualan dalam 7 hari sesudah iklan diklik (termasuk produk lain di toko); jual_langsung = hanya produk yang diklik.
create table if not exists public.mp_iklan (platform text not null, id_iklan text not null, nama text, jenis text, status text, tawar text, tempat text, anggaran numeric, target_roas numeric, id_produk text[], mulai timestamptz, selesai timestamptz, ditarik timestamptz not null default now(), primary key (platform, id_iklan));
create table if not exists public.mp_iklan_hari (platform text not null, id_iklan text not null default 'TOTAL', tanggal date not null, tayang numeric, klik numeric, pesanan numeric, barang numeric, jual numeric, jual_langsung numeric, biaya numeric, ditarik timestamptz not null default now(), primary key (platform, id_iklan, tanggal));
create table if not exists public.mp_iklan_produk (platform text not null, bulan text not null, id_iklan text not null, id_produk text not null, tayang numeric, klik numeric, pesanan numeric, barang numeric, jual numeric, jual_langsung numeric, biaya numeric, ditarik timestamptz not null default now(), primary key (platform, bulan, id_iklan, id_produk));
alter table public.mp_iklan enable row level security; alter table public.mp_iklan_hari enable row level security; alter table public.mp_iklan_produk enable row level security;
revoke all on public.mp_iklan, public.mp_iklan_hari, public.mp_iklan_produk from anon, authenticated;
grant all on public.mp_iklan, public.mp_iklan_hari, public.mp_iklan_produk to service_role;

create or replace function public.mp_api_tarik_iklan(p_bagian text default 'hari', p_bulan text default null) returns void language sql security definer set search_path to 'public' as $f$
  select net.http_get('https://ufhuvwfudblbyrwzugaa.supabase.co/functions/v1/iklan-tarik', jsonb_build_object('tarik', nilai, 'bagian', p_bagian, 'bulan', coalesce(p_bulan, to_char(now() at time zone 'Asia/Makassar', 'YYYY-MM'))), timeout_milliseconds := 150000)
    from mp_api_atur where kunci = 'shopee_mulai_kunci';
$f$;
revoke all on function public.mp_api_tarik_iklan(text, text) from public, anon, authenticated;

-- Hasil iklan untuk Kendali Bisnis, aplikasi Mike, dan Master Data (24 Des 2026).
-- Biaya iklan Shopee di laporan belum termasuk PPN 11% (isi saldo Rp1.300.000 dibayar Rp1.443.000), jadi semua biaya di sini x 1,11.
insert into public.mp_api_atur (kunci, nilai) values ('iklan_ppn', '1.11') on conflict (kunci) do nothing;

-- Biaya per rentang: sekarang langsung dari API (laporan iklan, dompet, dan pencairan toko). acc_log hanya untuk iklan lain (Meta, eksternal) dan tanggal yang belum ada data API-nya.
create or replace function public._iklan_hitung(p_dari date, p_sampai date)
returns table (platform text, iklan numeric, affiliate numeric, penjualan numeric)
language sql stable security definer set search_path = public as $$
  with ppn as (select nilai::numeric v from mp_api_atur where kunci = 'iklan_ppn'),
  api as (select exists (select 1 from mp_iklan_hari where platform = 'shopee' and id_iklan = 'TOTAL' and tanggal between p_dari and p_sampai) ada),
  a as (
    select case when akun ilike 'Dana Tokopedia%' then 'TikTok/Tokopedia'
                when akun ilike 'Dana Shopee%' and keterangan !~* 'meta|eksternal' then 'Shopee'
                else 'Iklan lain (Meta, eksternal, rekening)' end p, akun ilike 'Dana Shopee%' sh,
           case when keterangan ~* 'AMS|affiliate' then 0 else nominal end ik, case when keterangan ~* 'AMS|affiliate' then nominal else 0 end af
      from acc_log where kategori = 'Iklan & promosi' and coalesce(status, '') <> 'Batal' and tanggal between p_dari and p_sampai and akun not ilike 'Dana Lazada%'),
  s as (select (select coalesce(sum(biaya), 0) from mp_iklan_hari where platform = 'shopee' and id_iklan = 'TOTAL' and tanggal between p_dari and p_sampai) * (select v from ppn) ik,
               (select coalesce(sum((rincian ->> 'order_ams_commission_fee')::numeric), 0) from mp_api_dana_pesanan where platform = 'shopee' and waktu_cair >= p_dari::timestamp at time zone 'Asia/Makassar' and waktu_cair < (p_sampai + 1)::timestamp at time zone 'Asia/Makassar') af,
               -- isi saldo besar di luar isi otomatis Rp1.443.000 = iklan Meta / iklan eksternal yang dibayar dari saldo Shopee
               (select coalesce(sum(-jumlah), 0) from mp_api_dompet where platform = 'shopee' and jenis = 'SPM_DEDUCT' and jumlah <= -5000000 and waktu >= p_dari::timestamp at time zone 'Asia/Makassar' and waktu < (p_sampai + 1)::timestamp at time zone 'Asia/Makassar') lain),
  t as (select coalesce(sum(-p.cair) filter (where p.jenis = 'GMV_PAYMENT_FOR_ADS'), 0) ik,
               coalesce(-sum(coalesce((p.rincian -> 'biaya' ->> 'affiliate_commission_amount')::numeric, 0) + coalesce((p.rincian -> 'biaya' ->> 'affiliate_ads_commission_amount')::numeric, 0)), 0) af
          from mp_api_dana d join mp_api_dana_pesanan p on p.platform = d.platform and p.statement_id = d.id
         where d.platform = 'tiktok' and d.waktu >= p_dari::timestamp at time zone 'Asia/Makassar' and d.waktu < (p_sampai + 1)::timestamp at time zone 'Asia/Makassar'),
  b as (
    select 'Shopee' p, case when api.ada then s.ik else (select coalesce(sum(ik), 0) from a where p = 'Shopee') end ik, case when api.ada then s.af else (select coalesce(sum(af), 0) from a where p = 'Shopee') end af from s, api
    union all select 'TikTok/Tokopedia', case when api.ada then t.ik else (select coalesce(sum(ik), 0) from a where p = 'TikTok/Tokopedia') end, case when api.ada then t.af else (select coalesce(sum(af), 0) from a where p = 'TikTok/Tokopedia') end from t, api
    union all select 'Iklan lain (Meta, eksternal, rekening)', (select coalesce(sum(ik), 0) from a where p like 'Iklan lain%' and not sh) + greatest(s.lain, (select coalesce(sum(ik), 0) from a where p like 'Iklan lain%' and sh)), (select coalesce(sum(af), 0) from a where p like 'Iklan lain%') from s),
  j as (
    select case when platform = 'Shopee' then 'Shopee' when platform = 'Tokopedia' then 'TikTok/Tokopedia' else platform end p, sum(coalesce(subtotal, harga_setelah_diskon * qty)) v
      from mp_pesanan where toko = 'Official' and coalesce(status, '') !~* 'batal|cancel' and (waktu_dibuat at time zone 'Asia/Makassar')::date between p_dari and p_sampai group by 1)
  select b.p, round(b.ik), round(b.af), coalesce(j.v, 0) from b left join j on j.p = b.p;
$$;
revoke all on function public._iklan_hitung(date, date) from public, anon, authenticated;

-- Untung-rugi iklan per produk untuk satu bulan.
--  mk    = margin kotor (harga - HPP) / harga; pot = potongan Shopee di luar iklan & affiliate, rata-rata dari pesanan yang sudah cair
--  roas  = penjualan dari iklan / biaya (sudah termasuk PPN); impas = roas minimal supaya tidak rugi = 1 / (mk - pot)
create or replace function public._iklan_produk(p_bulan text)
returns table (id text, nama text, kode text, biaya numeric, jual numeric, klik numeric, pesanan numeric, roas numeric, biaya_lalu numeric, roas_lalu numeric, mk numeric, pot numeric, impas numeric, untung numeric, status text)
language sql stable security definer set search_path = public as $$
  with ppn as (select nilai::numeric v from mp_api_atur where kunci = 'iklan_ppn'),
  pt as (select 1 - (sum((rincian ->> 'escrow_amount')::numeric + coalesce((rincian ->> 'order_ams_commission_fee')::numeric, 0) + coalesce((rincian ->> 'ads_escrow_top_up_fee_or_technical_support_fee')::numeric, 0))) / nullif(sum((rincian ->> 'order_discounted_price')::numeric), 0) v
           from mp_api_dana_pesanan where platform = 'shopee' and waktu_cair >= now() - interval '30 days' and rincian ? 'escrow_amount'),
  h as materialized (select k, coalesce(nullif(_mde_hpp_kini(k), 0), (select a.hpp from hpp_acuan a where a.kode = k)) hpp from (select distinct upper(kode) k from mp_api_produk where platform = 'shopee' and kode is not null) z),
  m as (select p.id_produk, min(p.nama) nama, string_agg(distinct p.kode, ', ') kode, 1 - sum(h.hpp) filter (where h.hpp > 0) / nullif(sum(p.harga) filter (where h.hpp > 0), 0) mk
          from mp_api_produk p left join h on h.k = upper(p.kode) where p.platform = 'shopee' group by 1),
  g as (select id_produk, sum(biaya) b, sum(jual) j, sum(klik) k, sum(pesanan) p from (
          select id_produk, biaya, jual, klik, pesanan from mp_iklan_produk where platform = 'shopee' and bulan = p_bulan and id_produk <> 'TOTAL'
          union all select i.id_produk[1], x.biaya, x.jual, x.klik, x.pesanan from mp_iklan_hari x join mp_iklan i on i.platform = x.platform and i.id_iklan = x.id_iklan where x.platform = 'shopee' and to_char(x.tanggal, 'YYYY-MM') = p_bulan and cardinality(i.id_produk) = 1) z group by 1),
  l as (select id_produk, sum(biaya) b, sum(jual) j from (
          select id_produk, biaya, jual from mp_iklan_produk where platform = 'shopee' and bulan = to_char((p_bulan || '-01')::date - 1, 'YYYY-MM') and id_produk <> 'TOTAL'
          union all select i.id_produk[1], x.biaya, x.jual from mp_iklan_hari x join mp_iklan i on i.platform = x.platform and i.id_iklan = x.id_iklan where x.platform = 'shopee' and to_char(x.tanggal, 'YYYY-MM') = to_char((p_bulan || '-01')::date - 1, 'YYYY-MM') and cardinality(i.id_produk) = 1) z group by 1),
  r as (select sum(j) / nullif(sum(b) * (select v from ppn), 0) v from g),
  a as (select g.id_produk, m.nama, m.kode, g.b * ppn.v b, g.j, g.k, g.p, g.j / nullif(g.b * ppn.v, 0) roas, l.b * ppn.v bl, l.j / nullif(l.b * ppn.v, 0) rl, m.mk, pt.v pot, case when m.mk > pt.v then 1 / (m.mk - pt.v) end impas, g.j * (m.mk - pt.v) - g.b * ppn.v untung
          from g cross join ppn cross join pt left join m on m.id_produk = g.id_produk left join l on l.id_produk = g.id_produk where g.b > 0)
  select a.id_produk, coalesce(a.nama, 'Produk ' || a.id_produk), a.kode, round(a.b), round(a.j), a.k, a.p, round(a.roas, 2), round(a.bl), round(a.rl, 2), round(a.mk, 3), round(a.pot, 3), round(a.impas, 2), round(a.untung),
    case when a.k < 100 then 'data' when a.mk is null then 'hpp' when a.impas is null or a.roas < a.impas then 'keluar'
         when a.roas < a.impas * 1.5 or (a.roas < r.v * 0.7 and a.rl > 0 and a.roas < a.rl * 0.7) then 'pantau'
         when a.roas >= r.v * 1.15 and a.p >= 20 then 'dorong' else 'lanjut' end
    from a cross join r order by a.b desc;
$$;
revoke all on function public._iklan_produk(text) from public, anon, authenticated;

create or replace function public.iklan_hasil(p_bulan text default null) returns json language plpgsql stable security definer set search_path = public as $$
declare v_hari date := (now() at time zone 'Asia/Jakarta')::date; b text := coalesce(p_bulan, to_char(v_hari - 1, 'YYYY-MM')); ppn numeric := (select nilai::numeric from mp_api_atur where kunci = 'iklan_ppn'); hasil json;
begin
  if not public._boleh_peran(array['kendali_bisnis']) then return json_build_object('ok', false, 'pesan', 'Akses ditolak.'); end if;
  if b !~ '^\d{4}-\d{2}$' then return json_build_object('ok', false, 'pesan', 'Bulan tidak dikenal.'); end if;
  with s as materialized (select (waktu_dibuat at time zone 'Asia/Makassar')::date t, platform, sum(coalesce(subtotal, harga_setelah_diskon * qty)) v from mp_pesanan
                           where toko = 'Official' and coalesce(status, '') !~* 'batal|cancel' and platform in ('Shopee', 'Tokopedia') and (waktu_dibuat at time zone 'Asia/Makassar')::date >= date '2026-10-01' group by 1, 2)
  select json_build_object('ok', true, 'bulan', b, 'sampai', v_hari - 1, 'ppn', ppn,
    'hari', (select json_agg(json_build_object('t', h.tanggal, 'b', round(h.biaya * ppn), 'j', h.jual, 'k', h.klik, 'v', h.tayang, 'p', h.pesanan, 's', s.v, 'tt', q.v) order by h.tanggal)
               from mp_iklan_hari h left join s on s.t = h.tanggal and s.platform = 'Shopee' left join s q on q.t = h.tanggal and q.platform = 'Tokopedia' where h.platform = 'shopee' and h.id_iklan = 'TOTAL' and h.tanggal < v_hari),
    'daftar_bulan', (select json_agg(x order by x desc) from (select distinct bulan x from mp_iklan_produk where platform = 'shopee') z),
    'tt', (select json_agg(json_build_object('b', to_char(m, 'YYYY-MM'), 'biaya', h.iklan, 'aff', h.affiliate, 'jual', h.penjualan) order by m) from generate_series(date '2026-10-01', date_trunc('month', v_hari - 1)::date, interval '1 month') m,
             lateral (select * from public._iklan_hitung(m::date, least((m + interval '1 month - 1 day')::date, v_hari - 1)) where platform = 'TikTok/Tokopedia') h),
    'aff', (select json_object_agg(to_char(m, 'YYYY-MM'), h.affiliate) from generate_series(date '2026-10-01', date_trunc('month', v_hari - 1)::date, interval '1 month') m,
             lateral (select * from public._iklan_hitung(m::date, least((m + interval '1 month - 1 day')::date, v_hari - 1)) where platform = 'Shopee') h),
    'produk', (select json_agg(p) from public._iklan_produk(b) p),
    'aktif', (select json_agg(json_build_object('n', nama, 'anggaran', anggaran, 'target', target_roas)) from mp_iklan where platform = 'shopee' and status = 'ongoing'),
    'ditarik', (select max(ditarik) from mp_iklan_hari where platform = 'shopee')) into hasil;
  return hasil;
end $$;
revoke all on function public.iklan_hasil(text) from public, anon;
grant execute on function public.iklan_hasil(text) to authenticated;

-- iklan_baca: tanggal data iklan terakhir sekarang dari API
do $do$
declare d text := pg_get_functiondef('public.iklan_baca'::regproc); a text := $a$(select max(tanggal) from acc_log where kategori = 'Iklan & promosi' and coalesce(status, '') <> 'Batal')$a$;
begin
  if position(a in d) = 0 then raise exception 'tempat ganti'; end if;
  execute replace(d, a, 'greatest(' || a || $b$, (select max(tanggal) from mp_iklan_hari where platform = 'shopee' and tanggal < v_hari))$b$);
end $do$;

-- Jadwal: tiap pagi 05.41-05.49 WITA bulan berjalan; tanggal 1-8 bulan lalu ikut dibaca ulang karena penjualan dari iklan masih bertambah sampai 7 hari
select cron.schedule('mp-api-tarik-iklan-hari', '41 21 * * *', $c$select public.mp_api_tarik_iklan('hari'); select public.mp_api_tarik_iklan('hari', to_char(now() at time zone 'Asia/Makassar' - interval '8 days', 'YYYY-MM')) where extract(day from now() at time zone 'Asia/Makassar') <= 8$c$);
select cron.schedule('mp-api-tarik-iklan-produk', '45 21 * * *', $c$select public.mp_api_tarik_iklan('gms'); select public.mp_api_tarik_iklan('gms', to_char(now() at time zone 'Asia/Makassar' - interval '8 days', 'YYYY-MM')) where extract(day from now() at time zone 'Asia/Makassar') <= 8$c$);
select cron.schedule('mp-api-tarik-iklan-kampanye', '49 21 * * *', $c$select public.mp_api_tarik_iklan('kampanye'); select public.mp_api_tarik_iklan('kampanye', to_char(now() at time zone 'Asia/Makassar' - interval '8 days', 'YYYY-MM')) where extract(day from now() at time zone 'Asia/Makassar') <= 8$c$);
