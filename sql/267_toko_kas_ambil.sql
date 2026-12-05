-- 267 (5 Des 2026): tab "Ambil / tukar uang" di menu Kas tunai Toko Offline.
--  * Diambil Mike   : uang tunai laci diambil Mike untuk pribadi -> Accounting: Keluar dari Kas Toko Offline,
--                     kategori "Pembagian laba (dividen)" (bukan biaya, tidak mengurangi laba).
--  * Tukar uang     : seseorang mengambil uang tunai lalu menggantinya lewat QRIS/transfer ke Rekening PT
--                     -> Accounting: Pindah Kas Toko Offline -> Rekening PT.
--  Pengaman: nominal tidak boleh melebihi uang tunai tercatat, bulan belum tutup buku, klik ganda tidak dobel (token),
--  manajemen Moscow Supplies dikabari lewat Telegram (Admin Accounting).
create or replace function public.toko_kas_ambil(p jsonb)
returns jsonb language plpgsql security definer set search_path to 'public' as $fn$
declare
  v_toko text := public._toko_akun(p->>'toko');
  v_jenis text := lower(btrim(coalesce(p->>'jenis', '')));
  v_nama text := left(btrim(regexp_replace(coalesce(p->>'nama', ''), '\s+', ' ', 'g')), 60);
  v_cara text := case lower(btrim(coalesce(p->>'cara', ''))) when 'qris' then 'QRIS' when 'transfer' then 'transfer' else '' end;
  v_cat text := left(btrim(regexp_replace(coalesce(p->>'catatan', ''), '\s+', ' ', 'g')), 120);
  v_oleh text := left(btrim(coalesce(p->>'oleh', '')), 40);
  v_token text := left(btrim(coalesce(p->>'token', '')), 60);
  v_hari date := (now() at time zone 'Asia/Makassar')::date;
  v_nom numeric; kas json; v_saldo numeric; v_no text; ket text; teks text; n int;
begin
  if v_toko is null or v_toko <> 'Toko Offline' then return jsonb_build_object('ok', false, 'pesan', 'Hanya untuk kasir Toko Offline.'); end if;
  if v_jenis not in ('mike', 'tukar') then return jsonb_build_object('ok', false, 'pesan', 'Pilih jenis: Diambil Mike atau Tukar uang.'); end if;
  begin v_nom := nullif(btrim(coalesce(p->>'nominal', '')), '')::numeric; exception when others then v_nom := null; end;
  if v_nom is null or v_nom <> floor(v_nom) or v_nom <= 0 or v_nom > 100000000 then
    return jsonb_build_object('ok', false, 'pesan', 'Isi jumlah uang (angka bulat, lebih dari 0).');
  end if;
  if v_jenis = 'tukar' then
    if length(v_nama) < 2 then return jsonb_build_object('ok', false, 'pesan', 'Tulis nama orang yang mengambil uang tunai.'); end if;
    if v_cara = '' then return jsonb_build_object('ok', false, 'pesan', 'Pilih cara penggantian: QRIS atau transfer.'); end if;
  end if;
  if public._tb_tolak(to_char(v_hari, 'YYYY-MM-DD')) <> '' then
    return jsonb_build_object('ok', false, 'pesan', 'Bulan ini sudah tutup buku. Minta manajemen Moscow Supplies mencatatnya.');
  end if;

  perform pg_advisory_xact_lock(hashtext('toko_kas_ambil|' || v_toko));
  if v_token <> '' then
    insert into toko_token (token) values ('kasambil|' || v_token) on conflict do nothing;
    get diagnostics n = row_count;
    if n = 0 then return jsonb_build_object('ok', true, 'dobel', true, 'pesan', 'Sudah tercatat sebelumnya.'); end if;
  end if;

  kas := public.toko_kas(v_toko);
  v_saldo := coalesce((kas->>'saldo')::numeric, 0);
  if v_nom > v_saldo then
    raise exception 'Uang tunai tercatat hanya Rp %. Jumlah yang diambil tidak boleh lebih dari itu. Kalau uang di laci memang lebih, kabari manajemen Moscow Supplies.', public._gd_fmt(v_saldo)
      using errcode = 'P0001';
  end if;

  v_no := public._acc_no_baru();
  if v_jenis = 'mike' then
    ket := 'Uang tunai Toko Offline diambil Mike (pribadi)' || case when v_cat <> '' then ' - ' || v_cat else '' end;
    insert into acc_log (no, tanggal, jenis, akun, kategori, keterangan, nominal, waktu_input, pengisi, status)
    values (v_no, v_hari, 'Keluar', 'Kas Toko Offline', 'Pembagian laba (dividen)', left(ket, 190), v_nom, now(),
            'staf: ' || coalesce(nullif(v_oleh, ''), 'kasir Toko Offline'), 'Aktif');
    teks := '💵 <b>UANG TUNAI TOKO OFFLINE DIAMBIL MIKE</b>' || E'\nJumlah: Rp ' || public._gd_fmt(v_nom);
  else
    ket := 'Tukar uang: ' || v_nama || ' ambil tunai, diganti ' || v_cara || ' ke Rekening PT' || case when v_cat <> '' then ' - ' || v_cat else '' end;
    insert into acc_log (no, tanggal, jenis, akun, akun_tujuan, keterangan, nominal, waktu_input, pengisi, status)
    values (v_no, v_hari, 'Pindah', 'Kas Toko Offline', 'Rekening PT', left(ket, 190), v_nom, now(),
            'staf: ' || coalesce(nullif(v_oleh, ''), 'kasir Toko Offline'), 'Aktif');
    teks := '🔁 <b>TUKAR UANG TOKO OFFLINE</b>' || E'\n' || public._tg_esc(v_nama) || ' ambil tunai Rp ' || public._gd_fmt(v_nom)
      || E'\nDiganti ' || v_cara || ' ke Rekening PT. Cek uangnya masuk di mutasi.';
  end if;
  teks := teks || case when v_cat <> '' then E'\nCatatan: ' || public._tg_esc(v_cat) else '' end
    || E'\nDicatat: ' || public._tg_esc(coalesce(nullif(v_oleh, ''), 'kasir Toko Offline')) || ' (' || v_no || ')'
    || E'\nSisa uang tunai tercatat: Rp ' || public._gd_fmt(v_saldo - v_nom);
  insert into efek_antre (jenis, data) values ('tg', jsonb_build_object('teks', teks, 'asal', jsonb_build_object('e', '🏪', 'n', 'Toko Offline')));
  return jsonb_build_object('ok', true, 'no', v_no, 'sisa', v_saldo - v_nom,
    'pesan', case when v_jenis = 'mike' then 'Tercatat: Mike mengambil Rp ' || public._gd_fmt(v_nom) || '.'
                  else 'Tercatat: ' || v_nama || ' menukar Rp ' || public._gd_fmt(v_nom) || ' (diganti ' || v_cara || ').' end);
end $fn$;
revoke all on function public.toko_kas_ambil(jsonb) from public, anon;
grant execute on function public.toko_kas_ambil(jsonb) to authenticated;

-- toko_kas: gerak uang tunai diberi jenis 'mike' dan 'tukar' supaya ringkasan tidak menyebutnya biaya / setoran.
do $$
declare d text := pg_get_functiondef('public.toko_kas'::regproc); a text; b text;
begin
  if position('''tukar''' in d) > 0 then return; end if;
  a := $x$case when a.jenis = 'Pindah' then 'pindah' when a.jenis = 'Masuk' then 'masuk' else 'keluar' end$x$;
  b := $x$case when a.jenis = 'Pindah' and a.keterangan like 'Tukar uang:%' then 'tukar'
                when a.jenis = 'Keluar' and a.kategori = 'Pembagian laba (dividen)' then 'mike'
                when a.jenis = 'Pindah' then 'pindah' when a.jenis = 'Masuk' then 'masuk' else 'keluar' end$x$;
  if position(a in d) = 0 then raise exception 'toko_kas berubah'; end if;
  execute replace(d, a, b);
end $$;
