-- 14 Des 2026: (1) pesanan Shopee ditarik otomatis tiap jam dan masuk ke penjualan (mp_pesanan) dengan format file;
--              (2) grup Telegram "Info Sistem": kabar sambungan marketplace dikirim ke grup (cadangan: pesan pribadi manajemen).
-- Shopee dicek terhadap file unggahan 1-9 Des: 2.750 dari 2.750 baris cocok (nama, variasi, qty, harga, subtotal).
--   waktu  = jam API dikurangi 1 jam (mengikuti jam di file Shopee); kirim = waktu diambil kurir; selesai = waktu ubah saat status COMPLETED
--   status = Belum Bayar / Perlu Dikirim / Sedang Dikirim / Telah Dikirim / Selesai / Pembatalan diajukan / Batal (kata-kata file Shopee)
--   retur  = belum tersedia dari API pesanan; qty retur tetap diisi dari file bila diunggah.

-- ---------- Kirim ke grup info ----------
create or replace function public._tg_info(p_teks text)
 returns void language plpgsql security definer set search_path to 'public' as $$
declare k text;
begin
  if not exists (select 1 from bb_atur where kunci = 'grup_info') then perform public._gm_pribadi(p_teks); return; end if;
  select kunci into k from robot_kunci where id = 1;
  perform net.http_post(
    url := 'https://ufhuvwfudblbyrwzugaa.supabase.co/functions/v1/tg-info',
    body := jsonb_build_object('teks', left(p_teks, 3800) || E'\n\n<i>' || to_char(now() at time zone 'Asia/Makassar', 'DD/MM HH24:MI') || ' WITA</i>'),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-moscow-robot-kunci', k),
    timeout_milliseconds := 15000);
exception when others then
  perform public._gm_pribadi(p_teks);
end $$;
revoke execute on function public._tg_info(text) from public, anon, authenticated;

do $$ declare f text; d text; begin
  foreach f in array array['public._mp_api_masalah(text,text,text,text,text,interval)', 'public._mp_api_pulih(text,text,text)'] loop
    d := pg_get_functiondef(f::regprocedure);
    execute replace(d, 'perform public._gm_pribadi(', 'perform public._tg_info(');
  end loop;
  d := pg_get_functiondef('public._mp_api_log_tg()'::regprocedure);
  if position('Toko tersambung' in d) = 0 then
    d := replace(d, E'    if new.berhasil then\n      perform public._mp_api_pulih(',
      E'    if new.kejadian = ''terhubung'' and new.berhasil then\n      perform public._tg_info(''🔌 <b>SAMBUNGAN MARKETPLACE</b> · '' || public._tg_esc(public._mp_api_nama(new.platform)) || E''\\n\\n🔗 <b>Toko tersambung</b>: '' || public._tg_esc(coalesce(new.rincian, ''-'')));\n    end if;\n    if new.berhasil then\n      perform public._mp_api_pulih(');
    execute d;
  end if;
end $$;

-- Perubahan tahap (tulisan status di halaman Sambungan marketplace) ikut dikabarkan.
create or replace function public._mp_api_tahap_tg() returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
  if new.kunci like 'tahap\_%' and new.nilai is distinct from old.nilai then
    perform public._tg_info('🔌 <b>SAMBUNGAN MARKETPLACE</b> · ' || public._tg_esc(public._mp_api_nama(replace(replace(new.kunci, 'tahap_', ''), 'tokopedia', 'tiktok'))) || E'\n\nℹ️ ' || public._tg_esc(new.nilai));
  end if;
  return new;
exception when others then return new;
end $$;
revoke execute on function public._mp_api_tahap_tg() from public, anon, authenticated;
drop trigger if exists mp_api_tahap_tg on public.mp_api_atur;
create trigger mp_api_tahap_tg after update on public.mp_api_atur for each row execute function public._mp_api_tahap_tg();

-- ---------- Shopee: tarik pesanan tiap jam ----------
create or replace function public.mp_api_tarik_pesanan_shopee()
 returns bigint language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare k text;
begin
  select nilai into k from public.mp_api_atur where kunci = 'shopee_mulai_kunci';
  if k is null then return null; end if;
  return net.http_get(url := 'https://ufhuvwfudblbyrwzugaa.supabase.co/functions/v1/shopee-baca?pesanan=' || k, timeout_milliseconds := 140000);
end $$;
revoke execute on function public.mp_api_tarik_pesanan_shopee() from public, anon, authenticated;

-- ---------- Shopee: pesanan API -> penjualan ----------
insert into mp_api_atur (kunci, nilai) values ('shopee_otomatis', 'ya'), ('shopee_otomatis_mulai', '2026-12-01')
on conflict (kunci) do update set nilai = excluded.nilai, diperbarui = now();

create or replace function public._mp_api_status_file_shopee(p text)
 returns text language sql immutable as $$
  select case upper(coalesce(p, ''))
    when 'UNPAID' then 'Belum Bayar'
    when 'READY_TO_SHIP' then 'Perlu Dikirim' when 'PROCESSED' then 'Perlu Dikirim' when 'RETRY_SHIP' then 'Perlu Dikirim' when 'INVOICE_PENDING' then 'Perlu Dikirim'
    when 'SHIPPED' then 'Sedang Dikirim'
    when 'TO_CONFIRM_RECEIVE' then 'Telah Dikirim' when 'TO_RETURN' then 'Telah Dikirim'
    when 'COMPLETED' then 'Selesai'
    when 'IN_CANCEL' then 'Pembatalan diajukan' when 'CANCELLED' then 'Batal'
    else null end
$$;

create or replace function public._mp_api_ke_jual_shopee()
 returns json language plpgsql security definer set search_path to 'public' as $$
declare
  mulai timestamptz; r record; x record; baru int := 0; ubah int := 0; sama int := 0; bentrok int := 0; k text;
begin
  if coalesce((select nilai from mp_api_atur where kunci = 'shopee_otomatis'), '') <> 'ya' then
    return json_build_object('ok', true, 'lewat', 'otomatis tidak aktif');
  end if;
  mulai := ((select nilai from mp_api_atur where kunci = 'shopee_otomatis_mulai')::date)::timestamp at time zone 'Asia/Makassar';
  perform pg_advisory_xact_lock(hashtext('mp|mp_pesanan'));
  for r in
    select o.no_pesanan no, public._mp_api_status_file_shopee(o.status) st,
           date_trunc('minute', o.waktu_dibuat - interval '1 hour') dib,
           date_trunc('minute', o.waktu_diambil_kurir - interval '1 hour') kir,
           case when o.status = 'COMPLETED' then date_trunc('minute', o.waktu_ubah - interval '1 hour') end sel,
           public._mp_t(i ->> 'nama', 250) nm, public._mp_t(coalesce(i ->> 'variasi', ''), 120) vr,
           sum((i ->> 'qty')::numeric) q, max((i ->> 'harga_awal')::numeric) ha,
           sum(coalesce((i ->> 'harga_jual')::numeric, 0) * (i ->> 'qty')::numeric) sb
      from mp_api_pesanan o, jsonb_array_elements(coalesce(o.barang, '[]')) i
     where o.platform = 'shopee' and public._mp_api_status_file_shopee(o.status) is not null
       and o.waktu_dibuat - interval '1 hour' >= mulai
     group by 1, 2, 3, 4, 5, 6, 7
  loop
    if r.nm = '' or not (r.q > 0) or r.dib is null then continue; end if;
    k := upper('Shopee|' || r.no || '|' || r.nm || '|' || r.vr);
    select id, toko t, status s, waktu_kirim wk, waktu_selesai ws into x
      from mp_pesanan where kunci = k order by baris_sheet desc nulls first, id desc limit 1;
    if x.id is null then
      insert into mp_pesanan (kunci, toko, platform, no_pesanan, status, waktu_dibuat, waktu_kirim, waktu_selesai, nama_produk, variasi,
                              qty, qty_return, harga_awal, harga_setelah_diskon, subtotal, upload, waktu_upload)
      values (k, 'Official', 'Shopee', r.no, r.st, r.dib, r.kir, r.sel, r.nm, nullif(r.vr, ''), r.q, 0, r.ha,
              round(r.sb / r.q, 2), r.sb, 'API-SHOPEE', date_trunc('minute', now()));
      baru := baru + 1; continue;
    end if;
    if public._mp_t(x.t, 40) <> 'Official' then bentrok := bentrok + 1; continue; end if;
    -- Waktu kirim/selesai yang sudah ada (dari file) dipertahankan; API hanya mengisi yang kosong.
    if coalesce(x.s, '') = r.st and coalesce(x.wk, r.kir) is not distinct from x.wk and coalesce(x.ws, r.sel) is not distinct from x.ws then sama := sama + 1; continue; end if;
    update mp_pesanan set status = r.st, waktu_kirim = coalesce(x.wk, r.kir), waktu_selesai = coalesce(x.ws, r.sel) where id = x.id;
    ubah := ubah + 1;
  end loop;
  if baru > 0 or ubah > 0 then insert into efek_antre (jenis, data) values ('mp_cache', jsonb_build_object('toko', 'Official')); end if;
  insert into mp_api_log (platform, kejadian, berhasil, rincian)
  values ('shopee', 'ke_penjualan', true, 'penjualan Shopee: ' || baru || ' baris baru, ' || ubah || ' diperbarui, ' || sama || ' sama' || case when bentrok > 0 then ', ' || bentrok || ' bentrok toko' else '' end);
  return json_build_object('ok', true, 'baru', baru, 'ubah', ubah, 'sama', sama, 'bentrok', bentrok);
exception when others then
  insert into mp_api_log (platform, kejadian, berhasil, rincian) values ('shopee', 'galat', false, left('Gagal memasukkan penjualan Shopee otomatis: ' || sqlerrm, 300));
  return json_build_object('ok', false, 'pesan', sqlerrm);
end $$;
revoke execute on function public._mp_api_ke_jual_shopee() from public, anon, authenticated;
revoke execute on function public._mp_api_status_file_shopee(text) from public, anon, authenticated;

-- Unggah file: aturan "otomatis" yang sama dengan Tokopedia berlaku juga untuk Shopee.
do $$ declare d text; begin
  d := pg_get_functiondef('public.mp_upload(text,text,text,jsonb)'::regprocedure);
  d := replace(d, $a$oto := v_toko = 'Official' and v_pf = 'Tokopedia' and coalesce((select nilai from mp_api_atur where kunci = 'tokopedia_otomatis'), '') = 'ya';$a$,
                  $a$oto := v_toko = 'Official' and v_pf in ('Tokopedia', 'Shopee') and coalesce((select nilai from mp_api_atur where kunci = lower(v_pf) || '_otomatis'), '') = 'ya';$a$);
  d := replace(d, $a$where platform = 'Tokopedia' and toko = 'Official' and no_pesanan = no)$a$, $a$where platform = v_pf and toko = 'Official' and no_pesanan = no)$a$);
  d := replace(d, $a$'Tokopedia Official sudah masuk otomatis dari API. File ini hanya mengisi pesanan yang terlewat dan qty retur.'$a$,
                  $a$v_pf || ' Official sudah masuk otomatis dari API. File ini hanya mengisi pesanan yang terlewat dan qty retur.'$a$);
  execute d;
end $$;

-- Beranda: tanda Shopee otomatis.
do $$ declare d text; f regprocedure; begin
  select p.oid::regprocedure into f from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'beranda_kpi';
  d := pg_get_functiondef(f);
  if position('otoShopee' in d) = 0 then
    d := replace(d, $a$'otoTokopedia', coalesce((select nilai from mp_api_atur where kunci = 'tokopedia_otomatis'), '') = 'ya',$a$,
      $a$'otoTokopedia', coalesce((select nilai from mp_api_atur where kunci = 'tokopedia_otomatis'), '') = 'ya',
    'otoShopee', coalesce((select nilai from mp_api_atur where kunci = 'shopee_otomatis'), '') = 'ya',$a$);
    execute d;
  end if;
end $$;

-- ---------- Pantau: tarikan macet untuk Tokopedia dan Shopee ----------
CREATE OR REPLACE FUNCTION public.mp_api_pantau()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare t record; p record; batas interval; terakhir timestamptz; hasil jsonb := '[]'::jsonb;
begin
  for t in select platform, open_id, nama_toko, access_habis from mp_api_token where aktif loop
    batas := case t.platform when 'shopee' then interval '1 hour' else interval '2 days' end;
    if t.access_habis is not null and t.access_habis < now() + batas then
      perform public._mp_api_masalah(t.platform, 'izin_habis',
        case when t.access_habis < now() then 'Izin toko sudah habis' else 'Izin toko hampir habis' end,
        'Berlaku sampai ' || to_char(t.access_habis at time zone 'Asia/Makassar', 'DD/MM/YYYY HH24:MI') ||
        ' WITA. Artinya perpanjangan otomatis tidak berjalan. Kabari pengelola sistem sebelum waktu itu.',
        coalesce(t.nama_toko, t.open_id), interval '12 hours');
      hasil := hasil || jsonb_build_object('platform', t.platform, 'masalah', 'izin_habis');
    else
      perform public._mp_api_pulih(t.platform, 'izin_habis', 'Masa izin toko kembali aman');
    end if;
  end loop;

  for p in select * from (values ('tiktok', 'mp-api-tarik-pesanan-tiktok'), ('shopee', 'mp-api-tarik-pesanan-shopee')) v(platform, tugas) loop
    if exists (select 1 from mp_api_token where platform = p.platform and aktif)
       and exists (select 1 from cron.job where jobname = p.tugas and active) then
      select max(waktu) into terakhir from mp_api_log where platform = p.platform and kejadian = 'baca_pesanan' and berhasil;
      if terakhir is null or terakhir < now() - interval '3 hours' then
        perform public._mp_api_masalah(p.platform, 'tarik_macet', 'Tarik pesanan tidak berjalan',
          'Terakhir berhasil: ' || coalesce(to_char(terakhir at time zone 'Asia/Makassar', 'DD/MM HH24:MI'), 'belum pernah') ||
          ' WITA. Jadwal tiap jam tidak menghasilkan apa-apa. Kabari pengelola sistem.',
          'tidak ada tarikan berhasil 3 jam terakhir', interval '6 hours');
        hasil := hasil || jsonb_build_object('platform', p.platform, 'masalah', 'tarik_macet');
      else
        perform public._mp_api_pulih(p.platform, 'tarik_macet', 'Tarik pesanan berjalan lagi');
      end if;
    end if;
  end loop;
  return jsonb_build_object('masalah', hasil);
end $function$;

-- ---------- Ringkasan pagi ke grup info ----------
create or replace function public.mp_api_ringkas_pagi()
 returns void language plpgsql security definer set search_path to 'public' as $$
declare kemarin date := (now() at time zone 'Asia/Makassar')::date - 1; t text := ''; p record; n int; v numeric; akhir timestamptz; buka int;
begin
  for p in select * from (values ('tiktok', 'Tokopedia', 1), ('shopee', 'Shopee', 2)) z(kode, nama, urut) order by urut loop
    if not exists (select 1 from mp_api_token where platform = p.kode and aktif) then continue; end if;
    select count(*), coalesce(sum(coalesce(total, subtotal)), 0) into n, v from mp_api_pesanan
     where platform = p.kode and status not in ('CANCELLED', 'UNPAID', 'IN_CANCEL') and (waktu_dibuat at time zone 'Asia/Makassar')::date = kemarin;
    select max(waktu) into akhir from mp_api_log where platform = p.kode and kejadian = 'baca_pesanan' and berhasil;
    t := t || '• <b>' || p.nama || '</b>: ' || n || ' pesanan kemarin (Rp ' || public._gd_fmt(round(v)) || '). Data terakhir masuk ' ||
         coalesce(to_char(akhir at time zone 'Asia/Makassar', 'DD/MM HH24:MI'), '-') || E'.\n';
  end loop;
  if not exists (select 1 from mp_api_token where platform = 'shopee' and aktif) then
    t := t || '• <b>Shopee</b>: ' || coalesce((select nilai from mp_api_atur where kunci = 'tahap_shopee'), 'belum tersambung') || E'\n';
  end if;
  t := t || '• <b>Lazada</b>: ' || coalesce((select nilai from mp_api_atur where kunci = 'tahap_lazada'), 'belum tersambung') || E'\n';
  select count(*) into buka from mp_api_peringatan where gagal_sejak is not null;
  perform public._tg_info('🔌 <b>SAMBUNGAN MARKETPLACE</b> · Ringkasan pagi' || E'\n\n' || t || E'\n' ||
    case when buka > 0 then '⚠️ Ada ' || buka || ' gangguan yang belum selesai.' else '✅ Tidak ada gangguan.' end);
end $$;
revoke execute on function public.mp_api_ringkas_pagi() from public, anon, authenticated;

-- ---------- Jadwal ----------
select cron.unschedule(jobid) from cron.job where jobname in ('mp-api-tarik-pesanan-shopee', 'mp-api-ke-penjualan-shopee', 'mp-api-ringkas-pagi');
select cron.schedule('mp-api-tarik-pesanan-shopee', '37 * * * *', $$select public.mp_api_tarik_pesanan_shopee()$$);
select cron.schedule('mp-api-ke-penjualan-shopee', '47 * * * *', $$select public._mp_api_ke_jual_shopee()$$);
select cron.schedule('mp-api-ringkas-pagi', '7 0 * * *', $$select public.mp_api_ringkas_pagi()$$);
