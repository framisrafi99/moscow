-- 384 (24 Des 2026): peringatan iklan Shopee.
-- 1. Produk diiklankan tetapi semua pilihannya kosong di toko (diperiksa 09.10 WITA, sesudah tarikan produk dan iklan pagi).
-- 2. Biaya iklan hari ini melonjak: lebih dari 1,5 kali nilai tengah 14 hari biasa (tanggal kembar dan sehari sebelum/sesudahnya: 4 kali), diperiksa tiap jam.
-- Telegram ke manajemen, paling banyak satu pesan per jenis per hari dan hanya kalau ada masalah. Mike melihatnya di halaman Hasil iklan dan Beranda.
create table if not exists public.iklan_potret (tanggal date, id_produk text, biaya numeric not null default 0, kosong boolean not null default false, primary key (tanggal, id_produk));
create table if not exists public.iklan_ingat_log (tanggal date, jenis text, isi jsonb, waktu timestamptz not null default now(), primary key (tanggal, jenis));
alter table public.iklan_potret enable row level security;
alter table public.iklan_ingat_log enable row level security;
revoke all on public.iklan_potret, public.iklan_ingat_log from anon, authenticated;

create or replace function public._iklan_promo(d date) returns boolean language sql immutable set search_path to 'public' as $$
  select exists (select 1 from generate_series(-1, 1) i where extract(day from d + i) = extract(month from d + i)) $$;

create or replace function public._iklan_lonjak(p_tgl date) returns json language sql stable security definer set search_path to 'public' as $$
  with b as (select percentile_cont(0.5) within group (order by biaya) v, count(*) n from (select biaya from mp_iklan_hari where platform = 'shopee' and id_iklan = 'TOTAL' and tanggal < p_tgl and tanggal >= p_tgl - 30 and not _iklan_promo(tanggal) order by tanggal desc limit 14) z),
  h as (select biaya, jual, klik, ditarik from mp_iklan_hari where platform = 'shopee' and id_iklan = 'TOTAL' and tanggal = p_tgl),
  p as (select nilai::numeric v from mp_api_atur where kunci = 'iklan_ppn')
  select json_build_object('tgl', p_tgl, 'biaya', round(h.biaya * p.v), 'biasa', round(b.v::numeric * p.v), 'kali', round(h.biaya / nullif(b.v::numeric, 0), 1), 'jual', h.jual, 'klik', h.klik, 'promo', _iklan_promo(p_tgl),
    'lonjak', b.n >= 7 and h.biaya > b.v * case when _iklan_promo(p_tgl) then 4 else 1.5 end) from h, b, p $$;

-- Produk yang ikut iklan (iklan toko GMV Max yang belum dikeluarkan, atau punya iklan sendiri yang jalan) dan semua pilihannya kosong di Shopee.
create or replace function public._iklan_kosong() returns table (id text, nama text, kode text, varian int, stok_kp numeric, stok_gudang numeric, dibaca timestamptz) language sql stable security definer set search_path to 'public' as $$
  with ik as (select distinct id_produk from mp_iklan_produk where platform = 'shopee' and id_produk <> 'TOTAL' and bulan = to_char((now() at time zone 'Asia/Jakarta')::date - 1, 'YYYY-MM')
                and id_produk not in (select k.id_produk from mp_iklan_keluar k where k.platform = 'shopee')
              union select i.id_produk[1] from mp_iklan i where i.platform = 'shopee' and i.status = 'ongoing' and cardinality(i.id_produk) = 1),
  p as (select x.id_produk, min(x.nama) nama, array_remove(array_agg(distinct upper(x.kode)), null) kd, count(*)::int n, max(x.ditarik) d
          from mp_api_produk x join ik on ik.id_produk = x.id_produk where x.platform = 'shopee' and x.status_produk = 'NORMAL' group by 1 having bool_and(coalesce(x.stok_platform, 0) <= 0)),
  s as (select upper(b ->> 'k') k, coalesce((b -> 'q' ->> 'kp')::numeric, 0) kp, coalesce((b -> 'q' ->> 'gudang')::numeric, 0) g from hasil_hitung h, jsonb_array_elements(h.data -> 'barang') b where h.kunci = 'stok:semua')
  select p.id_produk, p.nama, array_to_string(p.kd, ', '), p.n, greatest(coalesce((select sum(kp) from s where s.k = any (p.kd)), 0), 0), greatest(coalesce((select sum(g) from s where s.k = any (p.kd)), 0), 0), p.d
    from p where p.d > now() - interval '30 hours' $$;

create or replace function public.iklan_peringatan() returns json language plpgsql stable security definer set search_path to 'public' as $$
declare t date := (now() at time zone 'Asia/Jakarta')::date;
begin
  if not public._boleh_peran(array['kendali_bisnis']) then return json_build_object('ok', false, 'pesan', 'Akses ditolak.'); end if;
  return json_build_object('ok', true, 'hari', public._iklan_lonjak(t), 'kemarin', public._iklan_lonjak(t - 1),
    'kosong', coalesce((select json_agg(json_build_object('id', k.id, 'nama', k.nama, 'kode', k.kode, 'varian', k.varian, 'kp', k.stok_kp, 'gudang', k.stok_gudang, 'dibaca', k.dibaca) order by k.stok_kp desc, k.id) from public._iklan_kosong() k), '[]'));
end $$;

create or replace function public._iklan_ingat_kosong() returns text language plpgsql security definer set search_path to 'public' as $$
declare t date := (now() at time zone 'Asia/Makassar')::date; lalu date; baris text; n int; isi jsonb;
begin
  if not exists (select 1 from mp_iklan_hari where platform = 'shopee' and id_iklan = 'TOTAL' and ditarik > now() - interval '30 hours') then return 'lewat: data iklan belum segar'; end if;
  if exists (select 1 from iklan_ingat_log where tanggal = t and jenis = 'kosong') then return 'lewat: sudah dikirim hari ini'; end if;
  insert into iklan_potret (tanggal, id_produk, biaya, kosong)
    select t, coalesce(a.id, k.id), coalesce(a.biaya, 0), k.id is not null from public._iklan_produk(to_char((now() at time zone 'Asia/Jakarta')::date - 1, 'YYYY-MM')) a full join public._iklan_kosong() k on k.id = a.id
    on conflict (tanggal, id_produk) do update set biaya = excluded.biaya, kosong = excluded.kosong;
  delete from iklan_potret where tanggal < t - 60;
  select max(tanggal) into lalu from iklan_potret where tanggal < t;
  -- Dikabari kalau baru kosong, atau biayanya masih bertambah sejak pemeriksaan sebelumnya. Yang sudah dikabari dan tidak memakan biaya tidak diulang.
  with z as (select k.*, l.kosong dulu, case when l.id_produk is null then null when l.biaya > p.biaya then p.biaya else p.biaya - l.biaya end naik
               from public._iklan_kosong() k join iklan_potret p on p.tanggal = t and p.id_produk = k.id left join iklan_potret l on l.tanggal = lalu and l.id_produk = k.id),
  y as (select * from z where dulu is distinct from true or naik >= 5000)
  select count(*), jsonb_agg(y.id), string_agg('• <b>' || _tg_esc(coalesce(nullif(y.kode, ''), 'tanpa kode')) || '</b> ' || _tg_esc(left(y.nama, 50)) || E'\n   ' ||
      case when y.stok_kp > 0 then 'Di Kantor Packing tercatat ' || _gd_fmt(y.stok_kp) || ' pcs: hitung barangnya, lalu isi stok toko.' when y.stok_gudang > 0 then 'Di Gudang Utama tercatat ' || _gd_fmt(y.stok_gudang) || ' pcs: pindahkan dulu ke Kantor Packing.' else 'Barangnya memang habis: isi lagi, atau keluarkan dari iklan.' end ||
      case when y.naik >= 5000 then E'\n   Biaya iklannya masih bertambah Rp ' || _gd_fmt(round(y.naik)) || '.' else '' end, E'\n' order by y.stok_kp desc, y.id) into n, isi, baris from y;
  if n = 0 then return 'lewat: tidak ada yang baru'; end if;
  insert into iklan_ingat_log (tanggal, jenis, isi) values (t, 'kosong', isi) on conflict do nothing; if not found then return 'lewat: sudah dikirim hari ini'; end if;
  perform public._gm_pribadi('📣 <b>IKLAN SHOPEE: ' || n || ' PRODUK STOKNYA KOSONG</b>' || E'\n\nProduk ini ikut diiklankan, tetapi pembeli tidak bisa membelinya:\n' || baris || E'\n\n<i>Stok toko dibaca pagi ini. Rinciannya di Hasil iklan.</i>');
  return 'terkirim: ' || n;
end $$;

create or replace function public._iklan_ingat_lonjak() returns text language plpgsql security definer set search_path to 'public' as $$
declare t date := (now() at time zone 'Asia/Jakarta')::date; j json;
begin
  if not exists (select 1 from mp_iklan_hari where platform = 'shopee' and id_iklan = 'TOTAL' and tanggal = t and ditarik > now() - interval '3 hours') then return 'lewat: data hari ini belum segar'; end if;
  j := public._iklan_lonjak(t);
  if not coalesce((j ->> 'lonjak')::boolean, false) then return 'lewat: biasa'; end if;
  insert into iklan_ingat_log (tanggal, jenis, isi) values (t, 'lonjak', j::jsonb) on conflict do nothing; if not found then return 'lewat: sudah dikirim hari ini'; end if;
  perform public._gm_pribadi('📣 <b>BIAYA IKLAN SHOPEE MELONJAK</b>' || E'\n\nHari ini sudah <b>Rp ' || _gd_fmt((j ->> 'biaya')::numeric) || '</b>, padahal biasanya sehari penuh Rp ' || _gd_fmt((j ->> 'biasa')::numeric) || '.' ||
    E'\nPenjualan yang dicatat dari iklan: Rp ' || _gd_fmt(round((j ->> 'jual')::numeric)) || E'.\n\nCek anggaran iklan di Seller Center. Kalau memang sengaja dinaikkan, abaikan pesan ini.');
  return 'terkirim';
end $$;

revoke all on function public._iklan_promo(date), public._iklan_lonjak(date), public._iklan_kosong(), public._iklan_ingat_kosong(), public._iklan_ingat_lonjak(), public.iklan_peringatan() from public, anon, authenticated;
grant execute on function public.iklan_peringatan() to authenticated;
select cron.schedule('iklan-ingat-kosong', '10 1 * * *', 'select public._iklan_ingat_kosong()');
select cron.schedule('iklan-ingat-lonjak', '20 1-15 * * *', 'select public._iklan_ingat_lonjak()');
