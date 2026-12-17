-- 17 Des 2026: request stok Toko Offline di-ACC staf Gudang Utama (Daffa), bukan manajemen.
-- Consignment Medan, Sidoarjo, Renon tetap ACC manajemen. Manajemen tetap boleh ACC Toko Offline (cadangan).
-- Staf gudang hanya boleh setuju/tolak request Toko Offline yang masih Menunggu; status lain tetap manajemen.

create or replace function public.order_status(p_no text, p_status text, p_rp text, p_alasan text)
 returns json
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
#variable_conflict use_column
declare
  v_no text := btrim(coalesce(p_no, '')); v_rp text := coalesce(p_rp, ''); v_st text := coalesce(p_status, '');
  v_alasan text := left(btrim(regexp_replace(coalesce(p_alasan, ''), '[\r\n]+', ' ', 'g')), 200);
  pertama record; x record; n int := 0; kini timestamptz := now();
  v_peran text := (select public.peran_saya()); v_gudang boolean := false; v_nama text; v_asal jsonb;
begin
  if v_peran = 'gudang' then
    v_gudang := true;
    if v_no = '' or not (v_rp = any (array['setuju', 'tolak'])) then return json_build_object('ok', false, 'pesan', 'Akses ditolak.'); end if;
    select btrim(coalesce(pelanggan, '')) pl, btrim(coalesce(tipe, '')) tp into pertama
      from order_log where btrim(coalesce(no_order, '')) = v_no order by baris_sheet nulls last, id limit 1;
    if pertama.pl is distinct from 'Toko Offline' or pertama.tp is distinct from 'Consignment' then
      return json_build_object('ok', false, 'pesan', 'Staf gudang hanya bisa ACC request Toko Offline. Request lain di-ACC manajemen Moscow Supplies.');
    end if;
    select btrim(p.nama) into v_nama from pengguna p
     where p.aktif and p.peran = 'gudang' and p.email = lower(coalesce(auth.jwt() ->> 'email', '')) and btrim(coalesce(p.nama, '')) <> '' limit 1;
    v_nama := coalesce(v_nama, 'Staf gudang');
    v_asal := jsonb_build_object('e', '📦', 'n', 'Gudang Utama', 'nama', v_nama);
  elsif v_peran is distinct from 'manajemen' then
    return json_build_object('ok', false, 'pesan', 'Akses ditolak.');
  else
    v_asal := jsonb_build_object('e', '🔑', 'n', (public._mgmt_nama() || ''));
  end if;
  if v_rp <> '' then
    if v_no = '' or not (v_rp = any (array['setuju', 'tolak'])) then return json_build_object('ok', false, 'pesan', 'Permintaan tidak lengkap.'); end if;
    v_st := case when v_rp = 'setuju' then 'Disetujui' else 'Batal' end;
  else
    if v_no = '' then return json_build_object('ok', false, 'pesan', 'Nomor order kosong.'); end if;
    if not (v_st = any (array['Menunggu', 'Disetujui', 'Dikirim', 'Selesai', 'Batal'])) then return json_build_object('ok', false, 'pesan', 'Status tidak dikenal.'); end if;
  end if;
  perform pg_advisory_xact_lock(hashtext('toko|order_log'));
  select btrim(coalesce(status, '')) st, btrim(coalesce(pelanggan, '')) pl, btrim(coalesce(tipe, '')) tp into pertama
    from order_log where btrim(coalesce(no_order, '')) = v_no order by baris_sheet nulls last, id limit 1;
  if v_rp <> '' then
    if pertama.pl is null then return json_build_object('ok', false, 'pesan', 'Request ' || v_no || ' tidak ditemukan.'); end if;
    if pertama.st <> 'Menunggu' then return json_build_object('ok', false, 'pesan', 'Request ' || v_no || ' sudah berstatus ' || pertama.st || '. Muat ulang.'); end if;
  end if;
  if v_gudang and v_rp = 'tolak' and length(v_alasan) < 3 then
    return json_build_object('ok', false, 'pesan', 'Tulis alasan penolakan supaya staf toko tahu.');
  end if;
  for x in select id, baris_sheet bs, btrim(coalesce(status, '')) st from order_log where btrim(coalesce(no_order, '')) = v_no order by baris_sheet nulls last, id loop
    if x.bs is not null then
      perform public._ubah_catat('order_log', x.id, case when (v_st = 'Selesai') <> (x.st = 'Selesai') then array['status', 'waktu_selesai'] else array['status'] end);
    end if;
    update order_log set status = v_st,
           waktu_selesai = case when v_st = 'Selesai' and x.st <> 'Selesai' then kini when v_st <> 'Selesai' and x.st = 'Selesai' then null else waktu_selesai end
     where id = x.id;
    n := n + 1;
  end loop;
  if n = 0 then return json_build_object('ok', false, 'pesan', 'Order tidak ditemukan: ' || v_no); end if;
  if v_st = 'Disetujui' then insert into order_proses (waktu, no_order, aksi, oleh) values (kini, v_no, 'Disetujui', case when v_gudang then v_nama end); end if;
  if pertama.tp = 'Consignment' and pertama.st <> v_st and v_st = any (array['Disetujui', 'Dikirim', 'Batal']) then
    insert into efek_antre (jenis, data) values ('order_status', jsonb_build_object('no', v_no, 'st', v_st, 'alasan', case when v_rp <> '' then v_alasan else '' end,
      'asal', v_asal));
  end if;
  return json_build_object('ok', true, 'no', v_no, 'status', v_st, 'pesan',
    case when v_rp = 'setuju' then 'Request ' || v_no || ' (' || pertama.pl || ') disetujui. ' || case when v_gudang then 'Siapkan barangnya lalu tekan Kirim di Order masuk.' else 'Staf gudang bisa menyiapkan barangnya.' end
         when v_rp = 'tolak' then 'Request ' || v_no || ' (' || pertama.pl || ') ditolak.'
         else 'Status order ' || v_no || ' menjadi ' || v_st || '.' end);
end $function$;

-- Pesan Telegram request baru: Toko Offline menunggu ACC Gudang Utama.
do $$
declare d text;
begin
  d := pg_get_functiondef('public._rp_tg_masuk(jsonb,jsonb)'::regprocedure);
  if position('Menunggu ACC Gudang Utama' in d) > 0 then return; end if;
  d := replace(d, $a$|| robot || E'\nMenunggu persetujuan manajemen Moscow Supplies.\n\n<i>'$a$,
    $b$|| robot || case when v_toko = 'Toko Offline' then E'\nMenunggu ACC Gudang Utama (aplikasi Gudang > Order masuk).\n\n<i>' else E'\nMenunggu persetujuan manajemen Moscow Supplies.\n\n<i>' end$b$);
  if position('Menunggu ACC Gudang Utama' in d) = 0 then raise exception 'teks _rp_tg_masuk tidak ditemukan'; end if;
  execute d;
end $$;
