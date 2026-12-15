-- 15 Des 2026: pesanan Lazada (Official) ditarik otomatis tiap jam dan masuk ke penjualan (mp_pesanan).
-- Dicek terhadap file unggahan Okt-9 Des: 121 dari 121 baris cocok (nama, variasi, qty), jam API = jam file + 1 jam.
-- Temuan: kolom paidPrice di file Lazada = yang dibayar pembeli TERMASUK ongkir (dan biaya pembeli lain), jadi omzet
-- Lazada dari file kelebihan. Dari API: omzet = harga barang - voucher penjual (= paid_price + voucher platform),
-- tanpa ongkir. Mulai 1 Des 2026 angka itu yang dipakai, dan baris Desember dari file ikut dibetulkan.
-- Oktober dan November tidak diubah.

create or replace function public.mp_api_tarik_pesanan_lazada()
 returns bigint language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare k text;
begin
  select nilai into k from public.mp_api_atur where kunci = 'lazada_mulai_kunci';
  if k is null then return null; end if;
  return net.http_get(url := 'https://ufhuvwfudblbyrwzugaa.supabase.co/functions/v1/lazada-baca?pesanan=' || k, timeout_milliseconds := 120000);
end $$;
revoke execute on function public.mp_api_tarik_pesanan_lazada() from public, anon, authenticated;

insert into mp_api_atur (kunci, nilai) values ('lazada_otomatis', 'ya'), ('lazada_otomatis_mulai', '2026-12-01')
on conflict (kunci) do update set nilai = excluded.nilai, diperbarui = now();

create or replace function public._mp_api_ke_jual_lazada()
 returns json language plpgsql security definer set search_path to 'public' as $$
declare
  mulai timestamptz; r record; x record; baru int := 0; ubah int := 0; sama int := 0; bentrok int := 0; k text;
  v_st text; v_q numeric; v_sb numeric; v_ret numeric; v_kir timestamptz; v_sel timestamptz;
begin
  if coalesce((select nilai from mp_api_atur where kunci = 'lazada_otomatis'), '') <> 'ya' then
    return json_build_object('ok', true, 'lewat', 'otomatis tidak aktif');
  end if;
  mulai := ((select nilai from mp_api_atur where kunci = 'lazada_otomatis_mulai')::date)::timestamp at time zone 'Asia/Makassar';
  perform pg_advisory_xact_lock(hashtext('mp|mp_pesanan'));
  for r in
    select o.no_pesanan no,
           date_trunc('minute', o.waktu_dibuat - interval '1 hour') dib,
           date_trunc('minute', o.waktu_ubah - interval '1 hour') ubh,
           public._mp_t(i ->> 'nama', 250) nm, public._mp_t(coalesce(i ->> 'variasi', ''), 120) vr,
           max((i ->> 'harga_awal')::numeric) ha,
           coalesce(sum((i ->> 'qty')::numeric) filter (where i ->> 'status' !~* 'cancel'), 0) q_aktif,
           coalesce(sum((i ->> 'qty')::numeric) filter (where i ->> 'status' ~* 'cancel'), 0) q_batal,
           coalesce(sum((i ->> 'qty')::numeric) filter (where i ->> 'status' ~* 'return|shipped_back'), 0) q_ret,
           coalesce(sum((i ->> 'bayar')::numeric + (i ->> 'voucher_platform')::numeric) filter (where i ->> 'status' !~* 'cancel'), 0) sb_aktif,
           coalesce(sum((i ->> 'bayar')::numeric + (i ->> 'voucher_platform')::numeric) filter (where i ->> 'status' ~* 'cancel'), 0) sb_batal,
           max(i ->> 'status') filter (where i ->> 'status' !~* 'cancel') st_aktif,
           max(i ->> 'status') filter (where i ->> 'status' ~* 'cancel') st_batal
      from mp_api_pesanan o, jsonb_array_elements(coalesce(o.barang, '[]')) i
     where o.platform = 'lazada' and i ->> 'status' !~* 'unpaid'
       and o.waktu_dibuat - interval '1 hour' >= mulai
     group by 1, 2, 3, 4, 5
  loop
    if r.nm = '' or r.dib is null or not (r.q_aktif + r.q_batal > 0) then continue; end if;
    if r.q_aktif > 0 then v_st := r.st_aktif; v_q := r.q_aktif; v_sb := r.sb_aktif; v_ret := least(r.q_ret, r.q_aktif);
    else v_st := r.st_batal; v_q := r.q_batal; v_sb := r.sb_batal; v_ret := 0; end if;
    v_kir := case when r.q_aktif > 0 and v_st ~* 'shipped|delivered|confirmed|return|lost|damaged' then r.ubh end;
    v_sel := case when r.q_aktif > 0 and v_st ~* 'delivered|confirmed' then r.ubh end;
    k := upper('Lazada|' || r.no || '|' || r.nm || '|' || r.vr);
    select id, toko t, status s, qty q, qty_return qr, subtotal sb, waktu_kirim wk, waktu_selesai ws into x
      from mp_pesanan where kunci = k order by baris_sheet desc nulls first, id desc limit 1;
    if x.id is null then
      insert into mp_pesanan (kunci, toko, platform, no_pesanan, status, waktu_dibuat, waktu_kirim, waktu_selesai, nama_produk, variasi,
                              qty, qty_return, harga_awal, harga_setelah_diskon, subtotal, upload, waktu_upload)
      values (k, 'Official', 'Lazada', r.no, v_st, r.dib, v_kir, v_sel, r.nm, nullif(r.vr, ''), v_q, v_ret, r.ha,
              round(v_sb / v_q, 2), v_sb, 'API-LAZADA', date_trunc('minute', now()));
      baru := baru + 1; continue;
    end if;
    if public._mp_t(x.t, 40) <> 'Official' then bentrok := bentrok + 1; continue; end if;
    if coalesce(x.s, '') = v_st and x.q = v_q and coalesce(x.qr, 0) >= v_ret and abs(coalesce(x.sb, 0) - v_sb) <= 1
       and coalesce(x.wk, v_kir) is not distinct from x.wk and coalesce(x.ws, v_sel) is not distinct from x.ws then
      sama := sama + 1; continue;
    end if;
    update mp_pesanan set status = v_st, qty = v_q, qty_return = greatest(coalesce(x.qr, 0), v_ret),
           harga_setelah_diskon = round(v_sb / v_q, 2), subtotal = v_sb,
           waktu_kirim = coalesce(x.wk, v_kir), waktu_selesai = coalesce(x.ws, v_sel) where id = x.id;
    ubah := ubah + 1;
  end loop;
  if baru > 0 or ubah > 0 then insert into efek_antre (jenis, data) values ('mp_cache', jsonb_build_object('toko', 'Official')); end if;
  insert into mp_api_log (platform, kejadian, berhasil, rincian)
  values ('lazada', 'ke_penjualan', true, 'penjualan Lazada: ' || baru || ' baris baru, ' || ubah || ' diperbarui, ' || sama || ' sama' || case when bentrok > 0 then ', ' || bentrok || ' bentrok toko' else '' end);
  return json_build_object('ok', true, 'baru', baru, 'ubah', ubah, 'sama', sama, 'bentrok', bentrok);
exception when others then
  insert into mp_api_log (platform, kejadian, berhasil, rincian) values ('lazada', 'galat', false, left('Gagal memasukkan penjualan Lazada otomatis: ' || sqlerrm, 300));
  return json_build_object('ok', false, 'pesan', sqlerrm);
end $$;
revoke execute on function public._mp_api_ke_jual_lazada() from public, anon, authenticated;

-- Unggah file Lazada Official: saat otomatis, file hanya mengisi pesanan yang terlewat dan qty retur.
do $$ declare d text; begin
  d := pg_get_functiondef('public.mp_upload(text,text,text,jsonb)'::regprocedure);
  d := replace(d, $a$v_pf in ('Tokopedia', 'Shopee') and coalesce((select nilai from mp_api_atur where kunci = lower(v_pf) || '_otomatis')$a$,
                  $a$v_pf in ('Tokopedia', 'Shopee', 'Lazada') and coalesce((select nilai from mp_api_atur where kunci = lower(v_pf) || '_otomatis')$a$);
  execute d;
end $$;

-- Beranda: tanda Lazada otomatis.
do $$ declare d text; f regprocedure; begin
  select p.oid::regprocedure into f from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'beranda_kpi';
  d := pg_get_functiondef(f);
  if position('otoLazada' in d) = 0 then
    d := replace(d, $a$'otoShopee', coalesce((select nilai from mp_api_atur where kunci = 'shopee_otomatis'), '') = 'ya',$a$,
      $a$'otoShopee', coalesce((select nilai from mp_api_atur where kunci = 'shopee_otomatis'), '') = 'ya',
    'otoLazada', coalesce((select nilai from mp_api_atur where kunci = 'lazada_otomatis'), '') = 'ya',$a$);
    execute d;
  end if;
end $$;

-- Pantau tarikan macet dan ringkasan pagi: Lazada ikut.
do $$ declare d text; begin
  d := pg_get_functiondef('public.mp_api_pantau()'::regprocedure);
  if position('mp-api-tarik-pesanan-lazada' in d) = 0 then
    execute replace(d, $a$('shopee', 'mp-api-tarik-pesanan-shopee'))$a$, $a$('shopee', 'mp-api-tarik-pesanan-shopee'), ('lazada', 'mp-api-tarik-pesanan-lazada'))$a$);
  end if;
  d := pg_get_functiondef('public.mp_api_ringkas_pagi()'::regprocedure);
  if position('''lazada'', ''Lazada'', 3' in d) = 0 then
    d := replace(d, $a$('shopee', 'Shopee', 2))$a$, $a$('shopee', 'Shopee', 2), ('lazada', 'Lazada', 3))$a$);
    d := replace(d, $a$status not in ('CANCELLED', 'UNPAID', 'IN_CANCEL')$a$, $a$status not in ('CANCELLED', 'UNPAID', 'IN_CANCEL', 'canceled', 'unpaid')$a$);
    d := replace(d, $a$  t := t || '• <b>Lazada</b>: ' || coalesce((select nilai from mp_api_atur where kunci = 'tahap_lazada'), 'belum tersambung') || E'\n';$a$,
$a$  if not exists (select 1 from mp_api_token where platform = 'lazada' and aktif) then
    t := t || '• <b>Lazada</b>: ' || coalesce((select nilai from mp_api_atur where kunci = 'tahap_lazada'), 'belum tersambung') || E'\n';
  end if;$a$);
    execute d;
  end if;
end $$;

select cron.unschedule(jobid) from cron.job where jobname in ('mp-api-tarik-pesanan-lazada', 'mp-api-ke-penjualan-lazada');
select cron.schedule('mp-api-tarik-pesanan-lazada', '43 * * * *', $$select public.mp_api_tarik_pesanan_lazada()$$);
select cron.schedule('mp-api-ke-penjualan-lazada', '53 * * * *', $$select public._mp_api_ke_jual_lazada()$$);
