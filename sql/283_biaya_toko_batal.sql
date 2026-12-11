-- 283 (11 Des 2026): staf toko bisa membatalkan biaya yang salah catat / dobel (3 hari terakhir), dengan alasan wajib.
-- Baris tidak dihapus: nominal dijadikan 0 dan keterangan diberi tanda [DIBATALKAN: alasan], supaya semua hitungan (kas, profit, bagi hasil)
-- otomatis tidak menghitungnya dan jejaknya tetap ada. Catatan Kas Toko Offline di Accounting ikut dibatalkan. Grup Telegram dikabari.

create or replace function public.toko_biaya_terbaru(p_toko text)
returns json language plpgsql stable security definer set search_path = public as $$
begin
  if not public._boleh_tulis_toko(p_toko) then return json_build_object('ok', false, 'pesan', 'Akses ditolak.'); end if;
  return json_build_object('ok', true, 'items', coalesce((
    select json_agg(json_build_object('id', b.id, 't', to_char(b.tanggal, 'YYYY-MM-DD'), 'ket', b.keterangan, 'nom', b.nominal,
             'batal', b.nominal = 0 and b.keterangan like '[DIBATALKAN%',
             'oleh', regexp_replace(coalesce(b.pengisi, ''), '^form:\s*', '')) order by b.tanggal desc, b.id desc)
      from toko_biaya_log b
     where b.toko = p_toko and b.tanggal >= (now() at time zone 'Asia/Makassar')::date - 2), '[]'::json));
end $$;

create or replace function public.toko_biaya_batal(p_toko text, p_id bigint, p_alasan text, p_nama text)
returns json language plpgsql security definer set search_path = public as $$
declare b record; a record; v_tr text; al text; nama text; salah text; jam text := to_char(now() at time zone 'Asia/Makassar', 'DD/MM HH24:MI');
begin
  if not public._boleh_tulis_toko(p_toko) then return json_build_object('ok', false, 'pesan', 'Akses ditolak.'); end if;
  al := left(trim(regexp_replace(coalesce(p_alasan, ''), '[\r\n\[\]]+', ' ', 'g')), 80);
  if length(al) < 5 then return json_build_object('ok', false, 'pesan', 'Tulis alasan dibatalkan (minimal 5 huruf).'); end if;
  nama := left(trim(regexp_replace(coalesce(p_nama, ''), '[\r\n]+', ' ', 'g')), 40);
  if length(nama) < 2 then return json_build_object('ok', false, 'pesan', 'Isi nama kamu dulu.'); end if;
  perform pg_advisory_xact_lock(hashtext('toko_biaya|' || p_toko));
  select id, baris_sheet, tanggal, keterangan, nominal into b from toko_biaya_log where id = p_id and toko = p_toko;
  if b.id is null then return json_build_object('ok', false, 'pesan', 'Biaya tidak ditemukan. Muat ulang.'); end if;
  if b.nominal = 0 and b.keterangan like '[DIBATALKAN%' then return json_build_object('ok', true, 'pesan', 'Biaya ini sudah dibatalkan sebelumnya.'); end if;
  if b.tanggal < (now() at time zone 'Asia/Makassar')::date - 2 then
    return json_build_object('ok', false, 'pesan', 'Biaya ini sudah lebih dari 3 hari, tidak bisa dibatalkan dari sini. Hubungi manajemen Moscow Supplies.');
  end if;
  salah := public._tb_tolak(to_char(b.tanggal, 'YYYY-MM-DD'));
  if salah <> '' then return json_build_object('ok', false, 'pesan', salah); end if;
  if exists (select 1 from bh_kunci k where k.toko = p_toko and k.bulan = to_char(b.tanggal, 'YYYY-MM') and k.aktif) then
    return json_build_object('ok', false, 'pesan', 'Bagi hasil bulan ini sudah dikunci, biaya tidak bisa dibatalkan. Hubungi manajemen Moscow Supplies.');
  end if;
  if p_toko = 'Toko Offline' then
    select l.id, l.baris_sheet, l.no into a from acc_log l
     where l.status = 'Aktif' and l.jenis = 'Keluar' and l.akun = 'Kas Toko Offline' and l.tanggal = b.tanggal and l.nominal = b.nominal
       and l.keterangan like 'Biaya Toko Offline: ' || replace(replace(replace(b.keterangan, '\', '\\'), '%', '\%'), '_', '\_') || ' (dicatat kasir di menu Biaya)%'
     order by l.id desc limit 1;
    if a.id is null then
      return json_build_object('ok', false, 'pesan', 'Catatan kas untuk biaya ini tidak ditemukan, jadi tidak bisa dibatalkan dari sini. Hubungi manajemen Moscow Supplies.');
    end if;
    if a.baris_sheet is not null then perform public._ubah_catat('acc_log', a.id, array['status', 'waktu_batal', 'keterangan']); end if;
    update acc_log set status = 'Batal', waktu_batal = now(),
           keterangan = left('[dibatalkan ' || nama || ' ' || jam || ': ' || al || '] ' || keterangan, 250) where id = a.id;
    v_tr := a.no;
  end if;
  if b.baris_sheet is not null then perform public._ubah_catat('toko_biaya_log', b.id, array['keterangan', 'nominal']); end if;
  update toko_biaya_log set nominal = 0,
         keterangan = left('[DIBATALKAN: ' || al || '] ' || b.keterangan || ' (Rp ' || public._gd_fmt(b.nominal) || ')', 200) where id = b.id;
  insert into efek_antre (jenis, data) values ('tg', jsonb_build_object(
    'asal', jsonb_build_object('e', '🗑️', 'n', p_toko, 'nama', nama),
    'teks', '🗑️ <b>BIAYA TOKO DIBATALKAN</b>' || E'\n' || public._tg_esc(p_toko) || ' · ' || to_char(b.tanggal, 'DD/MM/YYYY')
            || E'\n' || public._tg_esc(b.keterangan) || ' · Rp ' || public._gd_fmt(b.nominal)
            || E'\nAlasan: ' || public._tg_esc(al)
            || case when v_tr is not null then E'\nCatatan kas ' || public._tg_esc(v_tr) || ' ikut dibatalkan.' else '' end
            || E'\n\n<i>' || to_char(now() at time zone 'Asia/Makassar', 'DD/MM/YYYY HH24:MI') || '</i>'));
  return json_build_object('ok', true, 'pesan', 'Biaya dibatalkan: ' || b.keterangan || ', Rp ' || public._gd_fmt(b.nominal) || '.');
end $$;

-- Biaya yang sudah dibatalkan tidak bisa diubah lagi.
do $$ declare d text; n text; begin
  d := pg_get_functiondef('public.toko_biaya_ubah(text,bigint,text,text,text)'::regprocedure);
  if position('sudah dibatalkan' in d) = 0 then
    n := replace(d, $q$  if b.keterangan = ket and b.nominal = nom then$q$,
      $q$  if b.nominal = 0 and b.keterangan like '[DIBATALKAN%' then return json_build_object('ok', false, 'pesan', 'Biaya ini sudah dibatalkan, tidak bisa diubah.'); end if;
  if b.keterangan = ket and b.nominal = nom then$q$);
    if n = d then raise exception 'toko_biaya_ubah: tambalan gagal'; end if;
    execute n;
  end if;
end $$;

revoke all on function public.toko_biaya_batal(text, bigint, text, text) from public, anon;
grant execute on function public.toko_biaya_batal(text, bigint, text, text) to authenticated;
