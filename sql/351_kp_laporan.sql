-- 351 (22 Des 2026): Kantor Packing - paket terlewat dari hari sebelumnya + Laporan harian & bulanan. Hanya baca data marketplace.
-- 1) resi_sejak: kapan resi pertama kali diketahui sistem. Belum discan dan resi_sejak sebelum hari ini = terlewat.
alter table public.mp_api_pesanan_kirim add column if not exists resi_sejak timestamptz;

create or replace function public._mp_api_kirim_jaga()
returns trigger language plpgsql as $$
begin
  if tg_op = 'UPDATE' then
    new.provinsi := coalesce(new.provinsi, old.provinsi);
    new.kota := coalesce(new.kota, old.kota);
    new.ekspedisi := coalesce(new.ekspedisi, old.ekspedisi);
    new.layanan := coalesce(new.layanan, old.layanan);
    new.cara_bayar := coalesce(new.cara_bayar, old.cara_bayar);
    new.cod := coalesce(new.cod, old.cod);
    new.resi := coalesce(new.resi, old.resi);
    new.resi_sejak := coalesce(old.resi_sejak, new.resi_sejak);
  end if;
  if new.resi is not null and new.resi_sejak is null then new.resi_sejak := now(); end if;
  return new;
end $$;

-- resi yang sudah ada: Tokopedia memakai waktu pengiriman diatur, lainnya waktu pesanan dibuat
update public.mp_api_pesanan_kirim k
   set resi_sejak = coalesce(case when p.platform = 'tiktok' then p.waktu_siap_kirim end, p.waktu_dibuat)
  from public.mp_api_pesanan p
 where p.platform = k.platform and p.no_pesanan = k.no_pesanan and k.resi is not null and k.resi_sejak is null;

drop trigger if exists mp_api_kirim_jaga on public.mp_api_pesanan_kirim;
create trigger mp_api_kirim_jaga before insert or update on public.mp_api_pesanan_kirim for each row execute function public._mp_api_kirim_jaga();

-- 2) Daftar belum discan: tanggal = resi dibuat (dulu untuk Shopee memakai batas kirim, jadi tanggalnya keliru) + tanda terlewat.
do $do$
declare d text := pg_get_functiondef('public.kp_cek_daftar()'::regprocedure); e text;
begin
  e := replace(d, 'p.ditarik, k.resi, k.ekspedisi,', 'p.ditarik, k.resi, k.resi_sejak, k.ekspedisi,');
  e := replace(e, 'coalesce(b.waktu_siap_kirim, b.waktu_dibuat)', 'coalesce(b.resi_sejak, b.waktu_dibuat)');
  e := replace(e, '''n'', b.jumlah_barang, ''b''', '''lewat'', coalesce(b.resi_sejak, b.waktu_dibuat) < hari, ''n'', b.jumlah_barang, ''b''');
  if position('k.resi_sejak' in e) = 0 or position('''lewat''' in e) = 0 or position('b.waktu_siap_kirim' in e) > 0 then raise exception 'kp_cek_daftar berubah, periksa dulu'; end if;
  execute e;
end $do$;

-- 3) Laporan. Terkirim = diambil kurir pada rentang tanggal itu (WITA). Lazada tidak memberi waktu diambil kurir, jadi memakai tanggal scan / resi.
--    "Tanpa discan" dihitung mulai 23 Des 2026 (hari pertama scan dipakai).
insert into public.mp_api_atur (kunci, nilai) values ('kp_laporan_mulai', '2026-12-23') on conflict (kunci) do nothing;
create index if not exists mp_api_pesanan_ambil on public.mp_api_pesanan (waktu_diambil_kurir);

create or replace function public.kp_laporan(p_dari date, p_sampai date)
returns json language plpgsql stable security definer set search_path to 'public' as $$
declare a timestamptz; b timestamptz; mulai date; hasil json;
begin
  if not public._kp_boleh() then raise exception 'Akses ditolak.'; end if;
  if p_dari is null or p_sampai is null or p_sampai < p_dari or p_sampai - p_dari > 31 then raise exception 'Rentang tanggal tidak sesuai.'; end if;
  a := p_dari::timestamp at time zone 'Asia/Makassar'; b := (p_sampai + 1)::timestamp at time zone 'Asia/Makassar';
  mulai := coalesce((select nilai::date from mp_api_atur where kunci = 'kp_laporan_mulai'), date '2026-12-23');
  with t as materialized (
    select p.platform, p.no_pesanan, p.barang, coalesce(p.jumlah_barang, 0) pcs, k.resi, s.waktu scan, s.oleh, public._kp_tahap(p.platform, p.status) tahap,
           case when p.platform = 'lazada' then coalesce(s.waktu, k.resi_sejak, p.waktu_dibuat) else p.waktu_diambil_kurir end kirim
      from mp_api_pesanan p
      left join mp_api_pesanan_kirim k on k.platform = p.platform and k.no_pesanan = p.no_pesanan
      left join kp_scan s on s.platform = p.platform and s.no_pesanan = p.no_pesanan
     where (p.waktu_diambil_kurir >= a and p.waktu_diambil_kurir < b)
        or (p.platform = 'lazada' and public._kp_tahap(p.platform, p.status) = 'jalan' and p.waktu_dibuat >= a - interval '15 days' and p.waktu_dibuat < b)),
  x as materialized (select *, (kirim at time zone 'Asia/Makassar')::date d from t where kirim >= a and kirim < b),
  rt as (
    select platform, count(distinct no_pesanan) n from mp_api_retur
     where waktu_dibuat >= a and waktu_dibuat < b and coalesce(jenis, '') <> 'pembatalan' and upper(coalesce(status, '')) not in ('CANCELLED', 'RETURN_OR_REFUND_REQUEST_CANCEL') group by 1),
  pr as materialized (
    select upper(public._mp_t(n, 250) || '|' || public._mp_t(v, 120)) kk, n, v, q, pk from (
      select e ->> 'nama' n, coalesce(e ->> 'variasi', '') v, sum(coalesce((e ->> 'qty')::numeric, 1)) q, count(distinct x.platform || x.no_pesanan) pk
        from x cross join lateral jsonb_array_elements(coalesce(x.barang, '[]'::jsonb)) e group by 1, 2) z),
  pd as materialized (
    select distinct on (kk) kk, kode, warna from (
      select upper(public._mp_t(nama_produk, 250) || '|' || public._mp_t(coalesce(variasi, ''), 120)) kk, upper(kode) kode, public._rapi_warna(warna) warna, waktu
        from mp_padanan where coalesce(status, '') <> 'Diabaikan' and coalesce(kode, '') <> '') z order by kk, waktu desc),
  pg as (
    select coalesce(pd.kode, '') k, coalesce(pd.warna, '') w,
           coalesce((select bo.nama_barang from barang_order bo where upper(btrim(bo.kode)) = pd.kode order by bo.id limit 1), min(pr.n)) n, sum(pr.q) q
      from pr left join pd on pd.kk = pr.kk group by pd.kode, coalesce(pd.warna, ''), case when pd.kode is null then pr.kk end, 1, 2),
  sc as (select coalesce(nullif(oleh, ''), '–') oleh, count(*) n from kp_scan where waktu >= a and waktu < b group by 1),
  si as (select coalesce(nullif(oleh, ''), '–') oleh, count(*) filter (where jumlah > 0) n, sum(jumlah) pcs, sum(manual) m from kp_isi where waktu >= a and waktu < b group by 1),
  sl as (select coalesce(nullif(oleh, ''), '–') oleh, count(*) n from kp_isi_salah where waktu >= a and waktu < b group by 1)
  select json_build_object(
    'mulai', mulai,
    'toko', (select json_agg(json_build_object('p', q.p, 'kirim', q.kirim, 'pcs', q.pcs, 'scan', q.scan, 'tanpa', q.tanpa, 'batal', q.batal, 'retur', coalesce(rt.n, 0)))
               from (select v.p, count(x.no_pesanan) kirim, coalesce(sum(x.pcs), 0) pcs, count(x.scan) scan,
                            count(*) filter (where x.no_pesanan is not null and x.scan is null and x.d >= mulai) tanpa, count(*) filter (where x.tahap = 'batal') batal
                       from (values ('shopee', 1), ('tiktok', 2), ('lazada', 3)) v(p, o) left join x on x.platform = v.p group by v.p, v.o order by v.o) q
               left join rt on rt.platform = q.p),
    'hari', (select coalesce(json_agg(z order by z.d), '[]') from (select d, count(*) filter (where platform = 'shopee') s, count(*) filter (where platform = 'tiktok') t, count(*) filter (where platform = 'lazada') l,
                    count(*) n, count(scan) scan, count(*) filter (where scan is null and d >= mulai) tanpa from x group by d) z),
    'tanpa', (select coalesce(json_agg(json_build_object('p', platform, 'no', no_pesanan, 'resi', resi, 'w', kirim, 'n', pcs) order by kirim desc), '[]')
                from (select * from x where scan is null and d >= mulai order by kirim desc limit 500) z),
    'produk', (select coalesce(json_agg(json_build_object('k', k, 'w', w, 'n', n, 'q', q) order by q desc, k, w), '[]') from pg),
    'petugas', (select coalesce(json_agg(json_build_object('oleh', o.oleh, 'scan', coalesce(sc.n, 0), 'isi', coalesce(si.n, 0), 'manual', coalesce(si.m, 0), 'salah', coalesce(sl.n, 0)) order by o.oleh), '[]')
                  from (select oleh from sc union select oleh from si union select oleh from sl) o left join sc using (oleh) left join si using (oleh) left join sl using (oleh)),
    'salah', (select coalesce(json_agg(z), '[]') from (select kode k, warna w, count(*) n from kp_isi_salah where waktu >= a and waktu < b and kode is not null group by 1, 2 order by 3 desc limit 10) z)
  ) into hasil;
  return hasil;
end $$;
revoke all on function public.kp_laporan(date, date) from public, anon;
grant execute on function public.kp_laporan(date, date) to authenticated;
