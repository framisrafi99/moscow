-- 12 Des 2026: penjualan Tokopedia (Official) masuk otomatis dari API TikTok Shop ke mp_pesanan (keputusan manajemen).
-- Format sama persis dengan unggah file (dicek: 1.380 dari 1.380 baris Desember cocok nama, variasi, qty, subtotal):
--   kunci   = TOKOPEDIA|no pesanan|nama produk|variasi  (dirapikan dengan _mp_t, sama dengan mp_upload)
--   waktu   = jam API dikurangi 1 jam (mengikuti jam di file Tokopedia, supaya laporan per tanggal tetap sama)
--   kirim   = waktu diambil kurir; selesai = waktu sampai; subtotal = harga setelah semua diskon x qty
--   status  = To ship / Shipped / Completed / Canceled (seperti di file); pesanan belum dibayar tidak dimasukkan
-- Hanya pesanan mulai 1 Des 2026 (bulan tutup buku tidak disentuh). Baris dari file yang sudah ada hanya diperbarui status/waktunya.
-- Saat otomatis aktif (mp_api_atur.tokopedia_otomatis = 'ya'), unggah file Tokopedia Official hanya mengisi pesanan yang
-- belum ada sama sekali dan menambah qty retur; status & waktu dari API tidak ditimpa, supaya stok tidak berkurang dobel.

insert into mp_api_atur (kunci, nilai) values ('tokopedia_otomatis', 'ya'), ('tokopedia_otomatis_mulai', '2026-12-01')
on conflict (kunci) do update set nilai = excluded.nilai, diperbarui = now();

create or replace function public._mp_api_status_file(p text)
 returns text language sql immutable as $$
  select case upper(coalesce(p, ''))
    when 'AWAITING_SHIPMENT' then 'To ship' when 'AWAITING_COLLECTION' then 'To ship' when 'PARTIALLY_SHIPPING' then 'To ship'
    when 'IN_TRANSIT' then 'Shipped' when 'DELIVERED' then 'Shipped' when 'COMPLETED' then 'Completed' when 'CANCELLED' then 'Canceled'
    else null end
$$;

create or replace function public._mp_api_ke_jual()
 returns json language plpgsql security definer set search_path to 'public' as $$
declare
  mulai timestamptz; r record; x record; baru int := 0; ubah int := 0; sama int := 0; bentrok int := 0; k text;
begin
  if coalesce((select nilai from mp_api_atur where kunci = 'tokopedia_otomatis'), '') <> 'ya' then
    return json_build_object('ok', true, 'lewat', 'otomatis tidak aktif');
  end if;
  mulai := ((select nilai from mp_api_atur where kunci = 'tokopedia_otomatis_mulai')::date)::timestamp at time zone 'Asia/Makassar';
  perform pg_advisory_xact_lock(hashtext('mp|mp_pesanan'));
  for r in
    select o.no_pesanan no, public._mp_api_status_file(o.status) st,
           date_trunc('minute', o.waktu_dibuat - interval '1 hour') dib,
           date_trunc('minute', o.waktu_diambil_kurir - interval '1 hour') kir,
           date_trunc('minute', o.waktu_sampai - interval '1 hour') sel,
           public._mp_t(i ->> 'nama', 250) nm, public._mp_t(coalesce(i ->> 'variasi', ''), 120) vr,
           sum((i ->> 'qty')::numeric) q, max((i ->> 'harga_awal')::numeric) ha,
           sum(coalesce((i ->> 'harga_jual')::numeric, 0) * (i ->> 'qty')::numeric) sb
      from mp_api_pesanan o, jsonb_array_elements(coalesce(o.barang, '[]')) i
     where o.platform = 'tiktok' and public._mp_api_status_file(o.status) is not null
       and o.waktu_dibuat - interval '1 hour' >= mulai
     group by 1, 2, 3, 4, 5, 6, 7
  loop
    if r.nm = '' or not (r.q > 0) or r.dib is null then continue; end if;
    k := upper('Tokopedia|' || r.no || '|' || r.nm || '|' || r.vr);
    select id, baris_sheet bs, toko t, status s, waktu_kirim wk, waktu_selesai ws into x
      from mp_pesanan where kunci = k order by baris_sheet desc nulls first, id desc limit 1;
    if x.id is null then
      insert into mp_pesanan (kunci, toko, platform, no_pesanan, status, waktu_dibuat, waktu_kirim, waktu_selesai, nama_produk, variasi,
                              qty, qty_return, harga_awal, harga_setelah_diskon, subtotal, upload, waktu_upload)
      values (k, 'Official', 'Tokopedia', r.no, r.st, r.dib, r.kir, r.sel, r.nm, nullif(r.vr, ''), r.q, 0, r.ha,
              round(r.sb / r.q, 2), r.sb, 'API-TOKOPEDIA', date_trunc('minute', now()));
      baru := baru + 1; continue;
    end if;
    if public._mp_t(x.t, 40) <> 'Official' then bentrok := bentrok + 1; continue; end if;
    if coalesce(x.s, '') = r.st and x.wk is not distinct from r.kir and x.ws is not distinct from r.sel then sama := sama + 1; continue; end if;
    update mp_pesanan set status = r.st, waktu_kirim = r.kir, waktu_selesai = r.sel where id = x.id;
    ubah := ubah + 1;
  end loop;
  if baru > 0 or ubah > 0 then insert into efek_antre (jenis, data) values ('mp_cache', jsonb_build_object('toko', 'Official')); end if;
  insert into mp_api_log (platform, kejadian, berhasil, rincian)
  values ('tiktok', 'ke_penjualan', true, 'penjualan Tokopedia: ' || baru || ' baris baru, ' || ubah || ' diperbarui, ' || sama || ' sama' || case when bentrok > 0 then ', ' || bentrok || ' bentrok toko' else '' end);
  return json_build_object('ok', true, 'baru', baru, 'ubah', ubah, 'sama', sama, 'bentrok', bentrok);
exception when others then
  insert into mp_api_log (platform, kejadian, berhasil, rincian) values ('tiktok', 'galat', false, left('Gagal memasukkan penjualan Tokopedia otomatis: ' || sqlerrm, 300));
  return json_build_object('ok', false, 'pesan', sqlerrm);
end $$;
revoke execute on function public._mp_api_ke_jual() from public, anon, authenticated;
revoke execute on function public._mp_api_status_file(text) from public, anon, authenticated;
grant execute on function public._mp_api_ke_jual() to service_role;

-- jalan 10 menit sesudah tarik pesanan per jam (:23)
select cron.unschedule(jobid) from cron.job where jobname = 'mp-api-ke-penjualan-tokopedia';
select cron.schedule('mp-api-ke-penjualan-tokopedia', '33 * * * *', $$select public._mp_api_ke_jual()$$);

-- Unggah file: saat Tokopedia Official otomatis, file hanya mengisi pesanan yang belum ada sama sekali dan menambah qty retur.
CREATE OR REPLACE FUNCTION public.mp_upload(p_toko text, p_platform text, p_up text, p_rows jsonb)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
#variable_conflict use_column
declare
  v_toko text := public._mp_t(p_toko, 40);
  v_pf text := public._mp_t(p_platform, 20);
  v_up text := public._mp_t(p_up, 40);
  kini timestamptz := date_trunc('minute', now());
  r record; x record; e jsonb;
  no text; st text; dib timestamptz; kir timestamptz; sel timestamptz; nm text; vr text;
  q numeric; ret numeric; ha numeric; hd numeric; sb numeric; k text;
  dilihat text[] := '{}';
  baru int := 0; ubah int := 0; sama int := 0; bentrok int := 0; lewat int := 0; api int := 0;
  oto boolean := false;
begin
  if (select public.peran_saya()) is distinct from 'manajemen' and not (v_toko in ('Consignment Medan', 'Consignment Sidoarjo') and public._boleh_tulis_toko(v_toko)) then return json_build_object('ok', false, 'pesan', 'Akses ditolak.'); end if;
  if not ((v_toko = 'Consignment Medan' and v_pf in ('Shopee', 'Tokopedia')) or (v_toko = 'Consignment Sidoarjo' and v_pf = 'Shopee')
          or (v_toko = 'Official' and v_pf in ('Shopee', 'Tokopedia', 'Lazada'))) then
    return json_build_object('ok', false, 'pesan', 'Toko / platform tidak dikenal.');
  end if;
  if jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows) = 0 then
    return json_build_object('ok', false, 'pesan', 'Tidak ada baris yang dikirim.');
  end if;
  if jsonb_array_length(p_rows) > 3000 then return json_build_object('ok', false, 'pesan', 'Potongan data terlalu besar.'); end if;
  oto := v_toko = 'Official' and v_pf = 'Tokopedia' and coalesce((select nilai from mp_api_atur where kunci = 'tokopedia_otomatis'), '') = 'ya';
  perform pg_advisory_xact_lock(hashtext('mp|mp_pesanan'));

  for e in select value from jsonb_array_elements(p_rows) loop
    if jsonb_typeof(e) <> 'array' then lewat := lewat + 1; continue; end if;
    no := public._mp_t(e ->> 0, 40); st := public._mp_t(e ->> 1, 160);
    dib := public._mp_waktu(e ->> 2); kir := public._mp_waktu(e ->> 3); sel := public._mp_waktu(e ->> 4);
    nm := public._mp_t(e ->> 5, 250); vr := public._mp_t(e ->> 6, 120);
    q := round(public._mp_n(e ->> 7)); ret := greatest(0, round(public._mp_n(e ->> 8)));
    ha := public._mp_n(e ->> 9); hd := public._mp_n(e ->> 10); sb := public._mp_n(e ->> 11);
    if no = '' or nm = '' or not (q > 0) or dib is null then lewat := lewat + 1; continue; end if;
    k := upper(v_pf || '|' || no || '|' || nm || '|' || vr);
    if k = any(dilihat) then continue; end if;
    dilihat := dilihat || k;
    select id, baris_sheet bs, toko t, status s, waktu_kirim wk, waktu_selesai ws, qty_return qr into x
      from mp_pesanan where kunci = k order by baris_sheet desc nulls first, id desc limit 1;
    if x.id is null then
      -- otomatis: pesanan yang sudah masuk dari API (nama produk bisa sedikit beda) tidak ditambah lagi dari file
      if oto and exists (select 1 from mp_pesanan where platform = 'Tokopedia' and toko = 'Official' and no_pesanan = no) then api := api + 1; continue; end if;
      insert into mp_pesanan (kunci, toko, platform, no_pesanan, status, waktu_dibuat, waktu_kirim, waktu_selesai, nama_produk, variasi,
                              qty, qty_return, harga_awal, harga_setelah_diskon, subtotal, upload, waktu_upload)
      values (k, v_toko, v_pf, no, nullif(st, ''), dib, kir, sel, nm, nullif(vr, ''), q, ret, ha, hd, sb, nullif(v_up, ''), kini);
      baru := baru + 1;
      continue;
    end if;
    if public._mp_t(x.t, 40) <> v_toko then bentrok := bentrok + 1; continue; end if;
    if oto then
      -- status & waktu mengikuti API; dari file hanya qty retur yang boleh bertambah
      if ret > coalesce(x.qr, 0) then update mp_pesanan set qty_return = ret where id = x.id; ubah := ubah + 1; else api := api + 1; end if;
      continue;
    end if;
    if coalesce(public._mp_t(x.s, 160), '') = st and x.wk is not distinct from kir and x.ws is not distinct from sel
       and coalesce(x.qr, 0) = ret then
      sama := sama + 1; continue;
    end if;
    if x.bs is not null then
      perform public._ubah_catat('mp_pesanan', x.id, array['status', 'waktu_kirim', 'waktu_selesai', 'qty_return']);
    end if;
    update mp_pesanan set status = nullif(st, ''), waktu_kirim = kir, waktu_selesai = sel, qty_return = ret where id = x.id;
    ubah := ubah + 1;
  end loop;

  if baru > 0 or ubah > 0 then
    insert into efek_antre (jenis, data) values ('mp_cache', jsonb_build_object('toko', v_toko));
  end if;
  return json_build_object('ok', true, 'baru', baru, 'ubah', ubah, 'sama', sama + api, 'bentrok', bentrok, 'lewat', lewat, 'api', api,
    'catatan', case when oto then 'Tokopedia Official sudah masuk otomatis dari API. File ini hanya mengisi pesanan yang terlewat dan qty retur.' end);
end $function$;
