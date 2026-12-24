-- 24 Des 2026: Pengiriman Kilat Shopee masuk aplikasi Kantor Packing, dan cetak ulang resi dari scan (kp_cetak_cari). Jalankan setelah sql/371.

-- == kp_kilat_tabel ==
create table if not exists public.kp_kilat (
  no_reservasi text primary key,
  no_pesanan text,
  status text not null,
  cocok text,
  resi text,
  resi_sejak timestamptz,
  ekspedisi text,
  waktu_dibuat timestamptz not null default now(),
  waktu_siap_kirim timestamptz,
  waktu_diambil_kurir timestamptz,
  waktu_ubah timestamptz,
  jumlah_barang integer not null default 0,
  barang jsonb not null default '[]'::jsonb,
  ditarik timestamptz not null default now());
create index if not exists kp_kilat_resi on public.kp_kilat (upper(resi));
create index if not exists kp_kilat_dibuat on public.kp_kilat (waktu_dibuat);
create index if not exists kp_kilat_pesanan on public.kp_kilat (no_pesanan);
alter table public.kp_kilat enable row level security;
revoke all on public.kp_kilat from anon, authenticated;
comment on table public.kp_kilat is 'Pengiriman Kilat Shopee (advance fulfilment): paket reservasi yang dikirim ke gudang Shopee sebelum ada pembeli. Tanpa data penerima.';
create or replace function public.mp_api_tarik_kilat() returns bigint language plpgsql security definer set search_path to 'public', 'pg_temp' as $f$
declare k text;
begin
  select nilai into k from public.mp_api_atur where kunci = 'shopee_mulai_kunci';
  if k is null then return null; end if;
  return net.http_get(url := 'https://ufhuvwfudblbyrwzugaa.supabase.co/functions/v1/shopee-kilat?tarik=' || k, timeout_milliseconds := 120000);
end $f$;
revoke all on function public.mp_api_tarik_kilat() from public, anon, authenticated;

-- == kp_kilat_sambung ==
-- Satu paket fisik = satu baris. Reservasi Kilat ikut sebagai platform 'kilat'; pesanan yang diisi dari reservasi tidak dihitung lagi (barangnya sudah dikirim lewat reservasi).
create or replace view public._kp_pesanan as
  select p.platform, p.no_pesanan, p.status, p.barang, p.jumlah_barang, p.waktu_dibuat, p.waktu_bayar, p.waktu_siap_kirim, p.waktu_diambil_kurir, p.ditarik
    from public.mp_api_pesanan p where not (p.platform = 'shopee' and exists (select 1 from public.kp_kilat q where q.no_pesanan = p.no_pesanan))
  union all
  select 'kilat'::text, q.no_reservasi, case when q.status = 'MATCHED' and q.waktu_diambil_kurir is null then 'PROCESSED' when q.status in ('MATCHED', '') then 'SHIPPED' else q.status end,
         q.barang, q.jumlah_barang, q.waktu_dibuat, null::timestamptz, q.waktu_siap_kirim, q.waktu_diambil_kurir, q.ditarik from public.kp_kilat q;
create or replace view public._kp_kirim as
  select k.platform, k.no_pesanan, k.resi, k.resi_sejak, k.ekspedisi, k.layanan from public.mp_api_pesanan_kirim k
  union all
  select 'kilat'::text, q.no_reservasi, q.resi, greatest(q.waktu_dibuat, least(q.resi_sejak, coalesce(q.waktu_ubah, q.resi_sejak))), coalesce(q.ekspedisi, 'SPX (Pengiriman Kilat)'), null::text from public.kp_kilat q;
revoke all on public._kp_pesanan, public._kp_kirim from public, anon, authenticated;

create or replace function public._kp_tahap(p_platform text, p_status text) returns text language sql immutable as $function$
  select case
    when p_platform in ('shopee', 'kilat') then case
      when p_status = 'READY_TO_SHIP' then 'belum_diatur'
      when p_status in ('PROCESSED', 'RETRY_SHIP') then 'kemas'
      when p_status in ('SHIPPED', 'TO_CONFIRM_RECEIVE', 'COMPLETED', 'TO_RETURN') then 'jalan'
      when p_status in ('CANCELLED', 'IN_CANCEL') then 'batal' else 'lain' end
    when p_platform = 'tiktok' then case
      when p_status = 'AWAITING_SHIPMENT' then 'belum_diatur'
      when p_status in ('AWAITING_COLLECTION', 'PARTIALLY_SHIPPING') then 'kemas'
      when p_status in ('IN_TRANSIT', 'DELIVERED', 'COMPLETED') then 'jalan'
      when p_status = 'CANCELLED' then 'batal' else 'lain' end
    when p_platform = 'lazada' then case
      when lower(p_status) = 'pending' then 'belum_diatur'
      when lower(p_status) in ('packed', 'repacked', 'ready_to_ship', 'ready_to_ship_pending', 'topack', 'toship') then 'kemas'
      when lower(p_status) in ('canceled', 'cancelled') then 'batal'
      when lower(p_status) = 'unpaid' then 'lain' else 'jalan' end
    else 'lain' end
$function$;

do $do$
declare f text; d text;
begin
  foreach f in array array['kp_belum_diatur','kp_cek_scan','kp_cek_daftar','_kp_isi_cari','kp_cetak_catat','_kp_cocokkan_tunda','kp_keluar_daftar','kp_isi_ulang','kp_kerja_kini','kp_isi_catat_salah','kp_laporan'] loop
    d := pg_get_functiondef(('public.' || f)::regproc);
    d := replace(d, 'mp_api_pesanan_kirim', '_kp_kirim');
    d := replace(d, 'mp_api_pesanan p', '_kp_pesanan p');
    if f = 'kp_kerja_kini' then d := replace(d, $q$('shopee', 'tiktok', 'lazada')$q$, $q$('shopee', 'kilat', 'tiktok', 'lazada')$q$); end if;
    if f = 'kp_cetak_catat' then d := replace(d, $q$('shopee', 'tiktok', 'lazada')$q$, $q$('shopee', 'kilat', 'tiktok', 'lazada')$q$); end if;
    -- laporan: paket Kilat dihitung sebagai paket Shopee
    if f = 'kp_laporan' then d := replace(d, 'select p.platform, p.no_pesanan, p.barang, coalesce(p.jumlah_barang, 0) pcs', $q$select case when p.platform = 'kilat' then 'shopee' else p.platform end platform, p.no_pesanan, p.barang, coalesce(p.jumlah_barang, 0) pcs$q$); end if;
    if position('mp_api_pesanan' in d) > 0 then raise exception 'sisa di %', f; end if;
    execute d;
  end loop;
  d := pg_get_functiondef('public.kp_resi_cari'::regproc);
  d := replace(d, $q$    perform public.mp_api_tarik_resi('lazada');$q$, $q$    perform public.mp_api_tarik_resi('lazada');
    perform public.mp_api_tarik_kilat();$q$);
  if position('tarik_kilat' in d) = 0 then raise exception 'kp_resi_cari'; end if;
  execute d;
end $do$;

-- Cetak ulang dari scan: cari resi / nomor pesanan / nomor reservasi persis; kalau tidak ada, 5 huruf terakhir atau lebih (30 hari terakhir). Hanya membaca.
create or replace function public.kp_cetak_cari(p_kode text) returns json language plpgsql stable security definer set search_path to 'public' as $function$
declare v text := upper(regexp_replace(coalesce(p_kode, ''), '[^A-Za-z0-9]', '', 'g')); hasil json; persis boolean;
begin
  if not public._kp_boleh() then raise exception 'Akses ditolak.'; end if;
  if length(v) < 5 or length(v) > 60 then return json_build_object('ok', false, 'pesan', 'Scan barcode resi, atau ketik paling sedikit 5 huruf/angka terakhir nomor resi atau pesanan.'); end if;
  with c as materialized (
    select p.platform, p.no_pesanan, p.barang, p.jumlah_barang, p.waktu_dibuat, k.resi, k.ekspedisi, k.resi_sejak, public._kp_tahap(p.platform, p.status) tahap, (upper(p.no_pesanan) = v or upper(k.resi) = v) sama
      from _kp_pesanan p left join _kp_kirim k on k.platform = p.platform and k.no_pesanan = p.no_pesanan
     where p.waktu_dibuat > now() - interval '30 days' and (upper(p.no_pesanan) = v or upper(k.resi) = v or right(upper(k.resi), length(v)) = v or right(upper(p.no_pesanan), length(v)) = v)),
  d as (select * from c where sama or not exists (select 1 from c where sama) order by waktu_dibuat desc limit 10)
  select bool_or(sama), json_agg(json_build_object('p', d.platform, 'no', d.no_pesanan, 'resi', d.resi, 'eks', d.ekspedisi, 'ins', public._kp_instan(d.ekspedisi, null), 'tahap', d.tahap, 'w', coalesce(d.resi_sejak, d.waktu_dibuat),
           'n', d.jumlah_barang, 'b', public._kp_barang(d.barang), 'kali', t.kali, 'cetak', t.terakhir, 'coleh', t.oleh, 'scan', s.waktu) order by d.waktu_dibuat desc)
    into persis, hasil
    from d left join kp_cetak t on t.platform = d.platform and t.no_pesanan = d.no_pesanan left join kp_scan s on s.platform = d.platform and s.no_pesanan = d.no_pesanan;
  return json_build_object('ok', true, 'kode', v, 'persis', coalesce(persis, false), 'hasil', coalesce(hasil, '[]'::json));
end $function$;
revoke all on function public.kp_cetak_cari(text) from public, anon;
grant execute on function public.kp_cetak_cari(text) to authenticated;
select cron.schedule('mp-api-tarik-kilat', '3-59/5 * * * *', 'select public.mp_api_tarik_kilat()');

-- == kp_cocokkan_tunda_cepat ==
-- Sekali baca untuk semua scan yang menunggu (dulu satu per satu; lambat kalau yang menunggu banyak).
create or replace function public._kp_cocokkan_tunda() returns integer language plpgsql security definer set search_path to 'public' as $function$
declare n int := 0;
begin
  if not exists (select 1 from kp_scan_tunda) then return 0; end if;
  with t as materialized (select * from kp_scan_tunda),
  m as materialized (
    select t.kode, t.waktu, t.oleh, k.platform, k.no_pesanan from t join _kp_kirim k on upper(k.resi) = t.kode
    union select t.kode, t.waktu, t.oleh, p.platform, p.no_pesanan from t join _kp_pesanan p on p.no_pesanan = t.kode),
  c as materialized (
    select distinct on (p.platform, p.no_pesanan) m.kode, m.waktu, m.oleh, p.platform, p.no_pesanan, k.resi, public._kp_tahap(p.platform, p.status) tahap
      from m join _kp_pesanan p on p.platform = m.platform and p.no_pesanan = m.no_pesanan left join _kp_kirim k on k.platform = p.platform and k.no_pesanan = p.no_pesanan
     order by p.platform, p.no_pesanan, m.waktu),
  a as (insert into kp_keluar (platform, no_pesanan, resi, waktu, oleh) select platform, no_pesanan, resi, waktu, oleh from c where tahap <> 'batal' on conflict do nothing),
  b as (insert into kp_scan (platform, no_pesanan, resi, waktu, oleh) select platform, no_pesanan, resi, waktu, oleh from c where tahap <> 'batal' on conflict (platform, no_pesanan) do nothing),
  h as (delete from kp_scan_tunda x using (select distinct kode from m join _kp_pesanan p on p.platform = m.platform and p.no_pesanan = m.no_pesanan) y where x.kode = y.kode returning 1)
  select count(*) into n from h;
  return n;
end $function$;

-- == kp_kilat_ambil_kurir ==
-- Reservasi yang terisi pembeli sebelum diambil kurir: waktu ambil dibaca dari pesanan pembelinya.
create or replace view public._kp_pesanan as
  select p.platform, p.no_pesanan, p.status, p.barang, p.jumlah_barang, p.waktu_dibuat, p.waktu_bayar, p.waktu_siap_kirim, p.waktu_diambil_kurir, p.ditarik
    from public.mp_api_pesanan p where not (p.platform = 'shopee' and exists (select 1 from public.kp_kilat q where q.no_pesanan = p.no_pesanan))
  union all
  select 'kilat'::text, q.no_reservasi, case when q.status = 'MATCHED' and q.ambil is null then case when q.sp in ('CANCELLED', 'IN_CANCEL') then 'CANCELLED' else 'PROCESSED' end when q.status in ('MATCHED', '') then 'SHIPPED' else q.status end,
         q.barang, q.jumlah_barang, q.waktu_dibuat, null::timestamptz, q.waktu_siap_kirim, q.ambil, q.ditarik
    from (select k.*, coalesce(k.waktu_diambil_kurir, o.waktu_diambil_kurir) ambil, o.status sp from public.kp_kilat k left join public.mp_api_pesanan o on o.platform = 'shopee' and o.no_pesanan = k.no_pesanan) q;
revoke all on public._kp_pesanan from public, anon, authenticated;
