-- 362: Dasbor pesanan Kantor Packing. Hanya baca. Jumlah pesanan MASUK per hari, toko, dan jam (WITA), sejak 1 Okt 2026.
-- Sumber: API (Tokopedia & Lazada sejak Okt, Shopee sejak 30 Nov) digabung file unggahan Official untuk Shopee Okt-Nov; satu nomor pesanan dihitung sekali.
-- Jam di file unggahan tercatat 1 jam lebih awal dari jam di API (dicek pada 4.304 pesanan Shopee Desember), jadi ditambah 1 jam di sini.
-- batas = waktu data terakhir yang pasti lengkap; s = jumlah sampai jam yang sama dengan batas, supaya hari yang belum selesai dibandingkan adil.
create or replace function public.kp_pesanan_dasbor()
returns json language plpgsql stable security definer set search_path to 'public' as $$
declare v json; bts timestamptz; jm time; awal date := date '2026-10-01';
begin
  if not public._kp_boleh() then raise exception 'Akses ditolak.'; end if;
  select min(m) into bts from (select max(waktu) m from mp_api_log where berhasil and kejadian = 'baca_pesanan' and platform in ('shopee', 'tiktok') and waktu > now() - interval '10 days' group by platform) z;
  bts := coalesce(bts, now()); jm := (bts at time zone 'Asia/Makassar')::time;
  with a as (
    select platform p, no_pesanan no, waktu_dibuat at time zone 'Asia/Makassar' w, public._kp_tahap(platform, status) = 'batal' b
      from mp_api_pesanan where platform in ('shopee', 'tiktok', 'lazada') and waktu_dibuat >= timestamptz '2026-10-01 00:00+08'),
  u as (
    select distinct on (no_pesanan) 'shopee'::text p, no_pesanan no, (waktu_dibuat + interval '1 hour') at time zone 'Asia/Makassar' w, status = 'Batal' b
      from mp_pesanan where toko = 'Official' and platform = 'Shopee' and waktu_dibuat < timestamptz '2026-12-01 00:00+08' order by no_pesanan, id),
  g as (select * from a union all select * from u where w >= awal and not exists (select 1 from mp_api_pesanan x where x.platform = 'shopee' and x.no_pesanan = u.no)),
  j as (select w::date d, p, extract(hour from w)::int h, count(*) n, count(*) filter (where b) b, count(*) filter (where w::time <= jm) s from g group by 1, 2, 3),
  r as (select d, p, sum(n) n, sum(b) b, sum(s) s, json_object_agg(h, n order by h) j from j group by 1, 2)
  select json_build_object('awal', awal, 'batas', bts, 'hari', (bts at time zone 'Asia/Makassar')::date, 'baris', coalesce((select json_agg(json_build_object('d', d, 'p', p, 'n', n, 'b', b, 's', s, 'j', j) order by d, p) from r), '[]')) into v;
  return v;
end $$;
revoke all on function public.kp_pesanan_dasbor() from public, anon;
grant execute on function public.kp_pesanan_dasbor() to authenticated;
