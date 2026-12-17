-- 17 Des 2026: laporan retur marketplace Official untuk Beranda (Master Data, Kendali Bisnis, aplikasi Mike).
-- Shopee: dari API retur. Lazada: dari status barang di pesanan API (paket kembali / dikembalikan).
-- Tokopedia: menunggu izin "Return and Refund" di aplikasi TikTok Shop.

create or replace function public._mp_retur_alasan(p text)
 returns text language sql immutable as $$
  select case upper(split_part(coalesce(p, ''), ' | ', 1))
    when 'WRONG_ITEM' then 'Barang salah kirim'
    when 'NOT_RECEIPT' then 'Paket tidak diterima'
    when 'ITEM_MISSING' then 'Barang kurang'
    when 'CHANGE_MIND' then 'Pembeli berubah pikiran'
    when 'DIFFERENT_DESCRIPTION' then 'Tidak sesuai deskripsi'
    when 'SPILLED_CONTENTS' then 'Isi tumpah'
    when 'FUNCTIONAL_DMG' then 'Barang tidak berfungsi'
    when 'PHYSICAL_DMG' then 'Barang rusak'
    when 'BROKEN_PRODUCTS' then 'Barang pecah / rusak'
    when 'ITEM_FAKE' then 'Diduga barang palsu'
    when 'SUSPICIOUS_PARCEL' then 'Paket mencurigakan'
    when 'EXPIRED_PRODUCT' then 'Barang kedaluwarsa'
    when 'DAMAGED_PACKAGE' then 'Kemasan rusak'
    when 'EMPTY_PARCEL' then 'Paket kosong'
    when 'NONE' then 'Tanpa alasan'
    when '' then 'Tanpa alasan'
    else initcap(replace(lower(split_part(p, ' | ', 1)), '_', ' ')) end
$$;

-- Lazada: barang berstatus kembali di pesanan API dicatat sebagai retur.
create or replace function public._mp_retur_lazada_sinkron()
 returns int language plpgsql security definer set search_path to 'public' as $$
declare n int;
begin
  insert into mp_api_retur (platform, no_retur, no_pesanan, jenis, status, alasan, nilai_refund, waktu_dibuat, waktu_ubah, barang, ditarik)
  select 'lazada', o.no_pesanan || ':' || (i ->> 'status'), o.no_pesanan, 'retur', i ->> 'status',
         case when i ->> 'status' ~* 'shipped_back|failed' then 'Gagal kirim, paket kembali' when i ->> 'status' ~* 'lost|damaged' then 'Hilang / rusak di kurir' else 'Dikembalikan pembeli' end,
         sum((i ->> 'bayar')::numeric + (i ->> 'voucher_platform')::numeric), max(o.waktu_ubah), max(o.waktu_ubah),
         jsonb_agg(jsonb_build_object('nama', i ->> 'nama', 'variasi', i ->> 'variasi', 'sku_penjual', i ->> 'sku_penjual', 'qty', (i ->> 'qty')::numeric, 'harga_refund', (i ->> 'bayar')::numeric + (i ->> 'voucher_platform')::numeric)),
         now()
    from mp_api_pesanan o, jsonb_array_elements(coalesce(o.barang, '[]')) i
   where o.platform = 'lazada' and i ->> 'status' ~* 'return|shipped_back|lost|damaged'
   group by o.no_pesanan, i ->> 'status'
  on conflict (platform, no_retur) do update set nilai_refund = excluded.nilai_refund, waktu_ubah = excluded.waktu_ubah, barang = excluded.barang, ditarik = excluded.ditarik;
  get diagnostics n = row_count;
  return n;
end $$;
revoke execute on function public._mp_retur_lazada_sinkron() from public, anon, authenticated;

-- Ringkasan satu bulan (menurut tanggal retur dibuat, WITA).
create or replace function public._mp_retur_ringkas(p_bulan text)
 returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
declare
  b date := to_date(coalesce(nullif(p_bulan, ''), to_char(now() at time zone 'Asia/Makassar', 'YYYY-MM')) || '-01', 'YYYY-MM-DD');
  a timestamptz := b::timestamp at time zone 'Asia/Makassar';
  z timestamptz := (b + interval '1 month')::timestamp at time zone 'Asia/Makassar';
  hasil jsonb;
begin
  with r as (
    select case platform when 'tiktok' then 'Tokopedia' else initcap(platform) end pf, no_retur, no_pesanan, alasan, nilai_refund v, waktu_dibuat w, barang,
           case when platform = 'shopee' and status = 'ACCEPTED' then 'setuju'
                when platform = 'shopee' and status in ('REQUESTED', 'PROCESSING', 'JUDGING', 'SELLER_DISPUTE') then 'proses'
                when platform = 'lazada' then 'setuju'
                when platform = 'tiktok' and status ~* 'COMPLETE|REFUND_SUCCESS|RETURN_OR_REFUND_REQUEST_COMPLETE' then 'setuju'
                when platform = 'tiktok' and status !~* 'CANCEL|REJECT|CLOSE' then 'proses'
                else 'lain' end g
      from mp_api_retur where jenis <> 'pembatalan' and waktu_dibuat >= a and waktu_dibuat < z
  )
  select jsonb_build_object(
    'bulan', to_char(b, 'YYYY-MM'),
    'pf', (select coalesce(jsonb_agg(jsonb_build_object('pf', p.pf,
              'n', (select count(*) from r where r.pf = p.pf and g = 'setuju'),
              'v', (select coalesce(round(sum(v)), 0) from r where r.pf = p.pf and g = 'setuju'),
              'pn', (select count(*) from r where r.pf = p.pf and g = 'proses'),
              'pv', (select coalesce(round(sum(v)), 0) from r where r.pf = p.pf and g = 'proses'),
              'siap', p.siap) order by p.urut), '[]'::jsonb)
           from (values ('Shopee', 1, exists (select 1 from mp_api_log where platform = 'shopee' and kejadian = 'baca_retur' and berhasil)),
                        ('Tokopedia', 2, exists (select 1 from mp_api_log where platform = 'tiktok' and kejadian = 'baca_retur' and berhasil)),
                        ('Lazada', 3, exists (select 1 from mp_api_token where platform = 'lazada' and aktif))) p(pf, urut, siap)),
    'alasan', (select coalesce(jsonb_agg(x), '[]'::jsonb) from (select public._mp_retur_alasan(alasan) a, count(*) n, round(sum(v)) v from r where g = 'setuju' group by 1 order by 2 desc, 3 desc limit 4) x),
    'produk', (select coalesce(jsonb_agg(x), '[]'::jsonb) from (select left(i ->> 'nama', 60) nm, sum(coalesce((i ->> 'qty')::numeric, 1)) q from r, jsonb_array_elements(coalesce(r.barang, '[]')) i where g = 'setuju' group by 1 order by 2 desc limit 4) x),
    'daftar', (select coalesce(jsonb_agg(x), '[]'::jsonb) from (select to_char(w at time zone 'Asia/Makassar', 'YYYY-MM-DD') t, pf, no_pesanan no, public._mp_retur_alasan(alasan) a, round(v) v, g,
                 (select string_agg(left(i ->> 'nama', 40) || ' ×' || coalesce(i ->> 'qty', '1'), '; ') from jsonb_array_elements(coalesce(r.barang, '[]')) i) brg
               from r where g in ('setuju', 'proses') order by w desc limit 60) x),
    'sampai', (select to_char(max(ditarik) at time zone 'Asia/Makassar', 'YYYY-MM-DD HH24:MI') from mp_api_retur)
  ) into hasil;
  return hasil;
end $$;
revoke execute on function public._mp_retur_ringkas(text) from public, anon, authenticated;

-- Beranda: bawa ringkasan retur.
do $$ declare d text; f regprocedure; begin
  select p.oid::regprocedure into f from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'beranda_kpi';
  d := pg_get_functiondef(f);
  if position('''retur'', public._mp_retur_ringkas' in d) = 0 then
    d := replace(d, $a$'otoShopee', coalesce($a$, $a$'retur', public._mp_retur_ringkas(p_bulan),
    'otoShopee', coalesce($a$);
    execute d;
  end if;
end $$;

-- Jadwal: Lazada ikut jadwal penjualan Lazada.
select cron.unschedule(jobid) from cron.job where jobname = 'mp-api-retur-lazada';
select cron.schedule('mp-api-retur-lazada', '57 * * * *', $$select public._mp_retur_lazada_sinkron()$$);
select public._mp_retur_lazada_sinkron();
