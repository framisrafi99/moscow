-- 323 (16 Des 2026, Penjaga sistem) mp_ringkas_kelompok sering melewati batas waktu 8 detik (galat 500, robot & aplikasi).
-- Penyebab: menghitung pesanan batal mencocokkan tiap baris batal dengan semua pesanan jadi satu per satu (nested loop),
-- sehingga makin lambat seiring bertambahnya pesanan. Sekarang dikelompokkan sekali per nomor pesanan (ord).
-- Rumus & hasil tidak berubah: diuji sama persis dengan versi lama untuk 6 rentang tanggal (Nov 8,5 dtk -> 3,4 dtk).
CREATE OR REPLACE FUNCTION public.mp_ringkas_kelompok(p_dari date, p_sampai date)
 RETURNS json
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  -- 26 Nov 2026: ringkasan marketplace Official (md:mkt) dijumlah di database untuk rentang tanggal saja,
  -- supaya robot hitung tidak membaca seluruh mp_pesanan (dulu sering kehabisan tenaga). Rumus sama dengan mpRingkasOfficial.
  with off as (
    select m.baris_sheet, m.id, m.waktu_dibuat, btrim(coalesce(m.no_pesanan, '')) no, coalesce(m.nama_produk, '') nm, coalesce(m.variasi, '') vr,
           coalesce(m.harga_awal, 0) ha, coalesce(m.harga_setelah_diskon, 0) hd, left(btrim(regexp_replace(coalesce(m.platform, ''), '\s+', ' ', 'g')), 20) pf,
           coalesce(m.qty, 0) qty, coalesce(m.qty_return, 0) ret, m.waktu_upload,
           left(btrim(regexp_replace(coalesce(m.status, ''), '\s+', ' ', 'g')), 160) st
      from mp_pesanan m
     where btrim(regexp_replace(coalesce(m.toko, ''), '\s+', ' ', 'g')) = 'Official' and btrim(coalesce(m.no_pesanan, '')) <> ''
  ), rng as (
    select *, st ~* 'batal|cancel' batal from off
     where waktu_dibuat >= (p_dari::timestamp at time zone 'Asia/Makassar') and waktu_dibuat < ((p_sampai + 1)::timestamp at time zone 'Asia/Makassar')
       and st !~* 'belum bayar|unpaid'
  ), ord as (select pf, no, bool_or(not batal) jadi from rng group by pf, no), psn as (select pf, no from ord where jadi)
  select case when (select public.peran_saya()) in ('manajemen', 'kendali_bisnis') then json_build_object(
    'g', coalesce((select json_agg(json_build_array(t, nm, vr, ha, hd, pf, q) order by t, nm, vr, ha, hd, pf) from (
           select to_char(waktu_dibuat at time zone 'Asia/Makassar', 'YYYY-MM-DD') t, nm, vr, ha, hd, pf, sum(qty - ret) q
             from rng where not batal and qty - ret > 0 group by 1, 2, 3, 4, 5, 6) x), '[]'::json),
    'st', coalesce((select json_agg(json_build_array(p.pf,
           (select count(*) from psn s where s.pf = p.pf),
           (select count(*) from ord o where o.pf = p.pf and not o.jadi),
           (select coalesce(sum(r.ret), 0) from rng r where r.pf = p.pf and not r.batal),
           (select coalesce(sum((case when r.hd <> 0 then r.hd else r.ha end) * r.ret), 0) from rng r where r.pf = p.pf and not r.batal),
           (select coalesce(to_char(max(o.waktu_upload) at time zone 'Asia/Makassar', 'YYYY-MM-DD HH24:MI'), '') from off o where o.pf = p.pf)))
           from (select distinct pf from off) p), '[]'::json),
    'p', coalesce((select json_agg(json_build_array(nm, vr, ha, baris_sheet) order by baris_sheet nulls last, id) from (
           select distinct on (nm, vr) nm, vr, ha, baris_sheet, id from off
            where st !~* 'batal|cancel|belum bayar|unpaid' and qty - ret > 0 order by nm, vr, baris_sheet nulls last, id) y), '[]'::json))
  else json_build_object('g', '[]'::json, 'st', '[]'::json, 'p', '[]'::json) end
$function$;
