-- 382 (24 Des 2026): hasil iklan diperbarui saat Mike / manajemen membuka aplikasi.
-- iklan_segarkan: minta tarikan baru ke Shopee. Dibatasi 3 menit (hasil per hari) dan 20 menit (per produk) untuk semua orang bersama-sama, supaya tidak kena batas Shopee walau dibuka berkali-kali.
insert into public.mp_api_atur (kunci, nilai) values ('iklan_minta_hari', '2026-01-01T00:00:00Z'), ('iklan_minta_gms', '2026-01-01T00:00:00Z') on conflict (kunci) do nothing;
create or replace function public.iklan_segarkan() returns json language plpgsql security definer set search_path = public as $f$
declare h boolean := false; g boolean := false;
begin
  if not public._boleh_peran(array['kendali_bisnis']) then return json_build_object('ok', false, 'pesan', 'Akses ditolak.'); end if;
  update mp_api_atur set nilai = now()::text where kunci = 'iklan_minta_hari' and nilai::timestamptz < now() - interval '3 minutes'; h := found;
  if h then perform public.mp_api_tarik_iklan('hari'); end if;
  update mp_api_atur set nilai = now()::text where kunci = 'iklan_minta_gms' and nilai::timestamptz < now() - interval '20 minutes'; g := found;
  if g then perform public.mp_api_tarik_iklan('gms'); end if;
  return json_build_object('ok', true, 'hari', h, 'produk', g);
end $f$;
revoke all on function public.iklan_segarkan() from public, anon;
grant execute on function public.iklan_segarkan() to authenticated;

-- iklan_kini: angka hari ini. Penjualan toko dari pesanan API (masuk tiap menit), tidak termasuk yang batal dan belum bayar.
create or replace function public.iklan_kini() returns json language plpgsql stable security definer set search_path = public as $f$
declare t date := (now() at time zone 'Asia/Makassar')::date; ti date := (now() at time zone 'Asia/Jakarta')::date; ppn numeric := (select nilai::numeric from mp_api_atur where kunci = 'iklan_ppn'); a timestamptz := t::timestamp at time zone 'Asia/Makassar';
begin
  if not public._boleh_peran(array['kendali_bisnis']) then return json_build_object('ok', false, 'pesan', 'Akses ditolak.'); end if;
  return json_build_object('ok', true, 'tgl', t, 'jam', now(),
    'ditarik', (select max(ditarik) from mp_iklan_hari where platform = 'shopee' and id_iklan = 'TOTAL'),
    'ditarik_produk', (select max(ditarik) from mp_iklan_produk where platform = 'shopee'),
    'iklan', (select json_build_object('b', round(biaya * ppn), 'j', jual, 'k', klik) from mp_iklan_hari where platform = 'shopee' and id_iklan = 'TOTAL' and tanggal = ti),
    'rata', (select round(avg(biaya) * ppn) from mp_iklan_hari where platform = 'shopee' and id_iklan = 'TOTAL' and tanggal between ti - 7 and ti - 1),
    'toko', (select coalesce(sum(subtotal), 0) from mp_api_pesanan where platform = 'shopee' and waktu_dibuat >= a and status not in ('CANCELLED', 'IN_CANCEL', 'UNPAID')),
    'toko_kemarin', (select coalesce(sum(subtotal), 0) from mp_api_pesanan where platform = 'shopee' and waktu_dibuat >= a - interval '1 day' and waktu_dibuat < now() - interval '1 day' and status not in ('CANCELLED', 'IN_CANCEL', 'UNPAID')));
end $f$;
revoke all on function public.iklan_kini() from public, anon;
grant execute on function public.iklan_kini() to authenticated;

-- Tiap jam 06.11-23.11 WITA juga ditarik, jadi angkanya sudah baru sejak layar pertama muncul.
select cron.schedule('mp-api-tarik-iklan-jam', '11 0-15,22,23 * * *', $c$select public.mp_api_tarik_iklan('hari')$c$);
