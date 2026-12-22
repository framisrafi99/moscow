-- 363: Pekerjaan sekarang di Dasbor Kantor Packing. Hanya baca. Aturan sama dengan menu Pesanan & resi (kp_belum_diatur, kp_cek_daftar, kp_cetak) dan Kemas paket (kp_cek_daftar.belum).
create or replace function public.kp_kerja_kini()
returns json language plpgsql stable security definer set search_path to 'public' as $$
declare v json; hari timestamptz := ((now() at time zone 'Asia/Makassar')::date)::timestamp at time zone 'Asia/Makassar';
begin
  if not public._kp_boleh() then raise exception 'Akses ditolak.'; end if;
  with a as (
    select p.platform, p.no_pesanan, k.resi, coalesce(k.resi_sejak, p.waktu_dibuat) w, public._kp_instan(k.ekspedisi, k.layanan) is not null ins, public._kp_tahap(p.platform, p.status) tahap,
           exists (select 1 from kp_scan s where s.platform = p.platform and s.no_pesanan = p.no_pesanan) scan,
           exists (select 1 from kp_cetak c where c.platform = p.platform and c.no_pesanan = p.no_pesanan and c.terakhir > now() - interval '15 days') cetak
      from mp_api_pesanan p left join mp_api_pesanan_kirim k on k.platform = p.platform and k.no_pesanan = p.no_pesanan
     where p.waktu_dibuat > now() - interval '14 days' and p.platform in ('shopee', 'tiktok', 'lazada') and public._kp_tahap(p.platform, p.status) in ('belum_diatur', 'kemas')),
  b as (select a.*, tahap = 'belum_diatur' and resi is null baru, not scan and (tahap = 'kemas' or resi is not null) belum from a)
  select coalesce(json_agg(z), '[]') into v from (
    select platform p, count(*) filter (where baru and not ins) baru, count(*) filter (where baru and ins) "baruIns",
           count(*) filter (where belum and not cetak and not ins) cetak, count(*) filter (where belum) kemas, count(*) filter (where belum and ins) "kemasIns", count(*) filter (where belum and w < hari) lewat
      from b group by platform) z;
  return v;
end $$;
revoke all on function public.kp_kerja_kini() from public, anon;
grant execute on function public.kp_kerja_kini() to authenticated;
