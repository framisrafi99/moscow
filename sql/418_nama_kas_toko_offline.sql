-- 418: akun "Kas Toko Offline" diganti nama menjadi "Uang cash penjualan Toko Offline" (permintaan manajemen, 2 Jan 2027). Hanya nama, angka tetap.
-- Admin Accounting (tg-tombol) masih mengirim nama lama: dialihkan otomatis lewat _acc_nama_baru di acc_log, bb_bukti, dan _acc_akun_bayar.
do $do$
declare r record; d text; e text; lama text := 'Kas Toko Offline'; baru text := 'Uang cash penjualan Toko Offline'; s0 jsonb; s1 jsonb; k0 jsonb; k1 jsonb; t0 jsonb; t1 jsonb; b text; n int;
begin
  perform pg_advisory_xact_lock(hashtext('tutup_buku')); perform pg_advisory_xact_lock(hashtext('kenka_bh|acc_log')); perform pg_advisory_xact_lock(hashtext('staf|acc_log'));
  lock table acc_log, acc_akun, acc_sumber, tutup_buku in share row exclusive mode;
  if exists (select 1 from acc_akun where nama_akun = baru) then raise exception 'nama baru sudah ada'; end if;
  perform set_config('request.jwt.claims','{"email":"framisrafimy@gmail.com","role":"authenticated","user_metadata":{"email_verified":true}}',true);
  select jsonb_object_agg(m, replace(acc_saldo_bulan(m)::text, lama, baru)) into s0 from unnest(array['2026-10','2026-11','2026-12','2027-01']) m;
  k0 := replace(toko_kas('Toko Offline')::text, lama, baru)::jsonb;
  select jsonb_agg(jsonb_build_array(id, replace(saldo::text, lama, baru), replace(oto::text, lama, baru)) order by id) into t0 from tutup_buku;
  execute $f$create or replace function public._acc_nama_baru(p text) returns text language sql immutable set search_path = public as 'select case when btrim(p) = ''Kas Toko Offline'' then ''Uang cash penjualan Toko Offline'' else p end'$f$;
  execute $f$create or replace function public._acc_log_nama_akun() returns trigger language plpgsql set search_path = public as 'begin new.akun := public._acc_nama_baru(new.akun); new.akun_tujuan := public._acc_nama_baru(new.akun_tujuan); return new; end'$f$;
  execute $f$create or replace function public._bb_bukti_nama_akun() returns trigger language plpgsql set search_path = public as 'begin new.akun := public._acc_nama_baru(new.akun); if new.baca::text like ''%"Kas Toko Offline"%'' then new.baca := replace(new.baca::text, ''"Kas Toko Offline"'', ''"Uang cash penjualan Toko Offline"'')::jsonb; end if; return new; end'$f$;
  execute 'drop trigger if exists acc_log_nama_akun on public.acc_log'; execute 'create trigger acc_log_nama_akun before insert or update of akun, akun_tujuan on public.acc_log for each row execute function public._acc_log_nama_akun()';
  execute 'drop trigger if exists bb_bukti_nama_akun on public.bb_bukti'; execute 'create trigger bb_bukti_nama_akun before insert or update of akun, baca on public.bb_bukti for each row execute function public._bb_bukti_nama_akun()';
  for r in select oid, proname from pg_proc where pronamespace = 'public'::regnamespace and prosrc like '%Kas Toko Offline%' and proname not in ('_acc_nama_baru','_bb_bukti_nama_akun') loop
    d := pg_get_functiondef(r.oid);
    -- fungsi bayar dipanggil juga oleh Admin Accounting: nama lama tetap diterima
    e := replace(d, lama, baru); if r.proname in ('_impor_bayar_inti','_po_bayar_inti','_plx_bayar_inti') then e := replace(d, '''' || lama || '''', '''' || baru || ''', ''' || lama || ''''); end if;
    execute e;
  end loop;
  d := pg_get_functiondef('public._acc_akun_bayar'::regproc); e := replace(d, 'where n = public._rapi_spasi(p_bayar, 60)', 'where n = public._acc_nama_baru(public._rapi_spasi(p_bayar, 60))'); if d = e then raise exception '_acc_akun_bayar berubah'; end if; execute e;
  update acc_akun set nama_akun = baru where nama_akun = lama; get diagnostics n = row_count; if n <> 1 then raise exception 'acc_akun %', n; end if;
  update acc_sumber set akun_penerima = baru where akun_penerima = lama;
  update acc_log set akun = baru where akun = lama; update acc_log set akun_tujuan = baru where akun_tujuan = lama;
  update tutup_buku set saldo = replace(saldo, '"'||lama||'"', '"'||baru||'"'), oto = replace(oto, '"'||lama||'"', '"'||baru||'"') where saldo like '%"'||lama||'"%' or oto like '%"'||lama||'"%';
  update hasil_hitung set data = replace(data::text, '"'||lama||'"', '"'||baru||'"')::jsonb where data::text like '%"'||lama||'"%';
  select jsonb_object_agg(m, acc_saldo_bulan(m)::text) into s1 from unnest(array['2026-10','2026-11','2026-12','2027-01']) m;
  k1 := toko_kas('Toko Offline')::text::jsonb;
  select jsonb_agg(jsonb_build_array(id, saldo::text, oto::text) order by id) into t1 from tutup_buku;
  if s0 is distinct from s1 then raise exception 'saldo bulan berbeda'; end if;
  if k0 is distinct from k1 then raise exception 'kas toko berbeda: % / %', left(k0::text,300), left(k1::text,300); end if;
  if t0 is distinct from t1 then raise exception 'tutup buku berbeda'; end if;
  if public._acc_akun_bayar(lama) is distinct from baru then raise exception 'pengalihan nama gagal'; end if;
end $do$;
