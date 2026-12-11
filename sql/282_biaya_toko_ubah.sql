-- 282 (11 Des 2026): kasir / staf toko bisa membetulkan biaya yang salah ketik (keterangan / nominal) lewat menu Biaya.
-- Batas: biaya 3 hari terakhir, bulan belum ditutup, bagi hasil bulan itu belum dikunci. Catatan Accounting (Kas Toko Offline) ikut dibetulkan,
-- jejak perubahannya tertulis di keterangan, dan grup Telegram dikabari.

create or replace function public.toko_biaya_terbaru(p_toko text)
returns json language plpgsql stable security definer set search_path = public as $$
begin
  if not public._boleh_tulis_toko(p_toko) then return json_build_object('ok', false, 'pesan', 'Akses ditolak.'); end if;
  return json_build_object('ok', true, 'items', coalesce((
    select json_agg(json_build_object('id', b.id, 't', to_char(b.tanggal, 'YYYY-MM-DD'), 'ket', b.keterangan, 'nom', b.nominal,
             'oleh', regexp_replace(coalesce(b.pengisi, ''), '^form:\s*', '')) order by b.tanggal desc, b.id desc)
      from toko_biaya_log b
     where b.toko = p_toko and b.tanggal >= (now() at time zone 'Asia/Makassar')::date - 2), '[]'::json));
end $$;

create or replace function public.toko_biaya_ubah(p_toko text, p_id bigint, p_keterangan text, p_nominal text, p_nama text)
returns json language plpgsql security definer set search_path = public as $$
declare b record; a record; v_tr text; ket text; nom numeric; nama text; salah text; jam text := to_char(now() at time zone 'Asia/Makassar', 'DD/MM HH24:MI');
begin
  if not public._boleh_tulis_toko(p_toko) then return json_build_object('ok', false, 'pesan', 'Akses ditolak.'); end if;
  ket := left(trim(regexp_replace(coalesce(p_keterangan, ''), '[\r\n]+', ' ', 'g')), 100);
  if length(ket) < 3 then return json_build_object('ok', false, 'pesan', 'Keterangan biaya belum diisi.'); end if;
  begin nom := nullif(btrim(coalesce(p_nominal, '')), '')::numeric; exception when others then nom := null; end;
  if nom is null or nom < 1 or nom <> floor(nom) or nom > 1000000000 then return json_build_object('ok', false, 'pesan', 'Nominal harus angka bulat lebih dari 0.'); end if;
  nama := left(trim(regexp_replace(coalesce(p_nama, ''), '[\r\n]+', ' ', 'g')), 40);
  if length(nama) < 2 then return json_build_object('ok', false, 'pesan', 'Isi nama kamu dulu.'); end if;
  perform pg_advisory_xact_lock(hashtext('toko_biaya|' || p_toko));
  select id, baris_sheet, tanggal, keterangan, nominal into b from toko_biaya_log where id = p_id and toko = p_toko;
  if b.id is null then return json_build_object('ok', false, 'pesan', 'Biaya tidak ditemukan. Muat ulang.'); end if;
  if b.keterangan = ket and b.nominal = nom then return json_build_object('ok', true, 'pesan', 'Tidak ada yang berubah.'); end if;
  if b.tanggal < (now() at time zone 'Asia/Makassar')::date - 2 then
    return json_build_object('ok', false, 'pesan', 'Biaya ini sudah lebih dari 3 hari, tidak bisa diubah dari sini. Hubungi manajemen Moscow Supplies.');
  end if;
  salah := public._tb_tolak(to_char(b.tanggal, 'YYYY-MM-DD'));
  if salah <> '' then return json_build_object('ok', false, 'pesan', salah); end if;
  if exists (select 1 from bh_kunci k where k.toko = p_toko and k.bulan = to_char(b.tanggal, 'YYYY-MM') and k.aktif) then
    return json_build_object('ok', false, 'pesan', 'Bagi hasil bulan ini sudah dikunci, biaya tidak bisa diubah. Hubungi manajemen Moscow Supplies.');
  end if;
  if p_toko = 'Toko Offline' then
    select l.id, l.baris_sheet, l.no into a from acc_log l
     where l.status = 'Aktif' and l.jenis = 'Keluar' and l.akun = 'Kas Toko Offline' and l.tanggal = b.tanggal and l.nominal = b.nominal
       and l.keterangan like 'Biaya Toko Offline: ' || replace(replace(replace(b.keterangan, '\', '\\'), '%', '\%'), '_', '\_') || ' (dicatat kasir di menu Biaya)%'
     order by l.id desc limit 1;
    if a.id is null then
      return json_build_object('ok', false, 'pesan', 'Catatan kas untuk biaya ini tidak ditemukan, jadi tidak bisa diubah dari sini. Hubungi manajemen Moscow Supplies.');
    end if;
    if a.baris_sheet is not null then perform public._ubah_catat('acc_log', a.id, array['nominal', 'keterangan']); end if;
    update acc_log set nominal = nom,
           keterangan = left('Biaya Toko Offline: ' || ket || ' (dicatat kasir di menu Biaya) [diubah ' || nama || ' ' || jam || ': Rp ' || public._gd_fmt(b.nominal) || ' → Rp ' || public._gd_fmt(nom) || ']', 250)
     where id = a.id;
    v_tr := a.no;
  end if;
  if b.baris_sheet is not null then perform public._ubah_catat('toko_biaya_log', b.id, array['keterangan', 'nominal']); end if;
  update toko_biaya_log set keterangan = ket, nominal = nom where id = b.id;
  insert into efek_antre (jenis, data) values ('tg', jsonb_build_object(
    'asal', jsonb_build_object('e', '✏️', 'n', p_toko, 'nama', nama),
    'teks', '✏️ <b>BIAYA TOKO DIUBAH</b>' || E'\n' || public._tg_esc(p_toko) || ' · ' || to_char(b.tanggal, 'DD/MM/YYYY')
            || E'\nSebelum: ' || public._tg_esc(b.keterangan) || ' · Rp ' || public._gd_fmt(b.nominal)
            || E'\nSesudah: ' || public._tg_esc(ket) || ' · Rp ' || public._gd_fmt(nom)
            || case when v_tr is not null then E'\nCatatan kas ' || public._tg_esc(v_tr) || ' ikut dibetulkan.' else '' end
            || E'\n\n<i>' || to_char(now() at time zone 'Asia/Makassar', 'DD/MM/YYYY HH24:MI') || '</i>'));
  return json_build_object('ok', true, 'pesan', 'Biaya dibetulkan: ' || ket || ', Rp ' || public._gd_fmt(nom) || '.');
end $$;

revoke all on function public.toko_biaya_terbaru(text) from public, anon;
revoke all on function public.toko_biaya_ubah(text, bigint, text, text, text) from public, anon;
grant execute on function public.toko_biaya_terbaru(text) to authenticated;
grant execute on function public.toko_biaya_ubah(text, bigint, text, text, text) to authenticated;
