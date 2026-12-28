-- 393 (28 Des 2026): pengajuan kebutuhan operasional kantor (ATK, kebersihan, dll). Nama barang diisi bebas oleh staf produksi,
-- di-ACC Purchasing. Memakai pengadaan_ajuan (bagian Produksi, kelompok "Operasional kantor") supaya bayar lewat Telegram,
-- status belanja, dan Barang datang tetap satu alur. Tidak menambah stok. Kategori accounting: Perlengkapan & ATK.
create or replace function public.ops_daftar() returns jsonb
language plpgsql stable security definer set search_path to 'public' as $f$
begin
  if not public._boleh_peran(array['produksi', 'purchasing_shopeepay']) then return jsonb_build_object('ok', false, 'pesan', 'Akses ditolak.'); end if;
  return jsonb_build_object('ok', true, 'list', coalesce((select jsonb_agg(to_jsonb(z) - 'id' order by z.id desc) from (
    select a.id, btrim(a.no) no, a.nama n, a.satuan s, a.qty q, a.qty_disetujui qs, a.perkiraan_harga_satuan h, a.alasan al, a.pengaju pg,
           to_char(a.waktu at time zone 'Asia/Makassar', 'DD/MM/YYYY HH24:MI') wk, a.diputus_oleh oleh, a.catatan_putus cp, a.ref_po_supplier ref,
           case when a.status = 'Dipesan' and a.ref_po_supplier like 'Dibayar Viory%' then 'Dibayar' else coalesce(a.status, 'Menunggu') end st
      from pengadaan_ajuan a where a.kelompok = 'Operasional kantor'
       and (a.waktu > now() - interval '120 days' or a.status in ('Menunggu', 'Disetujui', 'Dipesan')) order by a.id desc limit 300) z), '[]'::jsonb));
end $f$;

create or replace function public.ops_ajukan(p_nama text, p_items jsonb, p_yakin boolean, p_token text) returns jsonb
language plpgsql security definer set search_path to 'public' as $f$
declare mgmt boolean := (select public.peran_saya()) = 'manajemen'; v_nama text; it jsonb; n text; s text; al text; q numeric; h numeric; ada text; cek text[] := '{}';
  baris jsonb := '[]'; lihat text[] := '{}'; awalan text; maks int; total numeric := 0; kini timestamptz := now(); tok text := left(btrim(coalesce(p_token, '')), 60);
begin
  if not public._boleh_peran(array['produksi']) then return jsonb_build_object('ok', false, 'pesan', 'Akses ditolak.'); end if;
  v_nama := case when mgmt then public._mgmt_nama() else public._rapi_spasi(p_nama, 40) end;
  if length(coalesce(v_nama, '')) < 2 then return jsonb_build_object('ok', false, 'pesan', 'Isi nama kamu dulu.'); end if;
  if length(tok) < 8 then return jsonb_build_object('ok', false, 'pesan', 'Tanda kirim tidak valid. Muat ulang halaman.'); end if;
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) = 0 then return jsonb_build_object('ok', false, 'pesan', 'Isi minimal satu barang.'); end if;
  if jsonb_array_length(p_items) > 30 then return jsonb_build_object('ok', false, 'pesan', 'Maksimal 30 barang sekali kirim.'); end if;
  perform pg_advisory_xact_lock(hashtext('staf|pengadaan_ajuan'));
  if exists (select 1 from toko_token where token = 'ops|' || tok) then
    return jsonb_build_object('ok', true, 'ulang', true, 'pesan', 'Pengajuan ini sudah tersimpan sebelumnya (tidak dicatat dua kali).');
  end if;
  awalan := 'PG-' || to_char(kini at time zone 'Asia/Makassar', 'YYMMDD') || '-';
  select coalesce(max(substring(substr(btrim(no), length(awalan) + 1) from '^\d+')::int), 0) into maks from pengadaan_ajuan where left(btrim(coalesce(no, '')), length(awalan)) = awalan;
  for it in select value from jsonb_array_elements(p_items) loop
    n := regexp_replace(public._rapi_spasi(it ->> 'n', 120), '^[=+@-]+', ''); s := coalesce(nullif(public._rapi_spasi(it ->> 's', 15), ''), 'pcs'); al := public._rapi_spasi(it ->> 'al', 300);
    if length(coalesce(n, '')) < 3 then return jsonb_build_object('ok', false, 'pesan', 'Tulis nama barang (minimal 3 huruf).'); end if;
    q := public._pgd_num(it -> 'q');
    if q is null or not (q > 0) or q > 100000 then return jsonb_build_object('ok', false, 'pesan', 'Jumlah ' || n || ' harus lebih dari 0.'); end if;
    if coalesce(it ->> 'h', '') = '' then h := 0; else h := public._pgd_num(it -> 'h'); end if;
    if h is null or h < 0 or h > 1000000000 then return jsonb_build_object('ok', false, 'pesan', 'Perkiraan harga ' || n || ' harus angka.'); end if;
    if length(coalesce(al, '')) < 3 then return jsonb_build_object('ok', false, 'pesan', 'Tulis keperluan ' || n || '.'); end if;
    if lower(n) = any (lihat) then return jsonb_build_object('ok', false, 'pesan', n || ' tertulis dua kali. Gabungkan jumlahnya.'); end if;
    lihat := lihat || lower(n);
    select btrim(a.no) into ada from pengadaan_ajuan a where a.kelompok = 'Operasional kantor' and lower(btrim(a.nama)) = lower(n) and a.status in ('Menunggu', 'Disetujui', 'Dipesan') order by a.id desc limit 1;
    if ada is not null then cek := cek || (n || ': sudah ada pengajuan ' || ada || ' yang belum selesai.'); end if;
    ada := null; maks := maks + 1; total := total + q * h;
    baris := baris || jsonb_build_object('no', awalan || lpad(maks::text, 3, '0'), 'n', n, 's', s, 'q', q, 'h', h, 'al', al);
  end loop;
  if cardinality(cek) > 0 and p_yakin is not true then return jsonb_build_object('ok', false, 'tanya', true, 'pesan', array_to_string(cek, E'\n')); end if;
  insert into toko_token (token) values ('ops|' || tok);
  insert into pengadaan_ajuan (no, waktu, bagian, kelompok, nama, satuan, qty, perkiraan_harga_satuan, alasan, pengaju, status_robot, analisa_robot, status, asal_barang)
  select b ->> 'no', kini, 'Produksi', 'Operasional kantor', b ->> 'n', b ->> 's', (b ->> 'q')::numeric, nullif((b ->> 'h')::numeric, 0), b ->> 'al', v_nama,
         'Operasional', 'Kebutuhan operasional kantor, bukan barang stok.', 'Menunggu', 'Lokal' from jsonb_array_elements(baris) with ordinality t(b, o) order by o;
  insert into efek_antre (jenis, data) values ('tg', jsonb_build_object('asal', jsonb_build_object('e', '🏢', 'n', 'Operasional kantor', 'nama', v_nama),
    'teks', E'🟡 <b>PENGAJUAN KEBUTUHAN KANTOR</b>\nDiajukan: <b>' || public._tg_esc(v_nama) || E'</b>\n\n'
      || (select string_agg('• ' || public._tg_esc(b ->> 'n') || ' — ' || public._gd_fmt((b ->> 'q')::numeric) || ' ' || public._tg_esc(b ->> 's')
            || case when (b ->> 'h')::numeric > 0 then ' (± Rp ' || public._gd_fmt(round((b ->> 'h')::numeric * (b ->> 'q')::numeric)) || ')' else '' end
            || E'\n   <i>Untuk: ' || public._tg_esc(b ->> 'al') || '</i>', E'\n' order by o) from jsonb_array_elements(baris) with ordinality t(b, o))
      || E'\n\nMenunggu ACC <b>Purchasing</b>: buka aplikasi Purchasing, menu ACC kebutuhan kantor.'));
  return jsonb_build_object('ok', true, 'pesan', jsonb_array_length(baris) || ' barang diajukan, menunggu ACC Purchasing.' || case when total > 0 then ' Perkiraan Rp ' || public._gd_fmt(round(total)) || '.' else '' end);
end $f$;

create or replace function public.ops_putus(p_no text, p_aksi text, p_qty text, p_catatan text, p_nama text) returns jsonb
language plpgsql security definer set search_path to 'public' as $f$
declare peran text := (select public.peran_saya()); x pengadaan_ajuan; q numeric; cat text := public._rapi_spasi(p_catatan, 300); v_nama text := public._rapi_spasi(p_nama, 40); v_oleh text; st_baru text;
begin
  if peran is null or not (peran = 'manajemen' or (peran = 'purchasing_shopeepay' and p_aksi in ('setuju', 'tolak')) or (peran = 'produksi' and p_aksi = 'batal')) then
    return jsonb_build_object('ok', false, 'pesan', 'Akses ditolak.'); end if;
  st_baru := case p_aksi when 'setuju' then 'Disetujui' when 'tolak' then 'Ditolak' when 'batal' then 'Batal' end;
  if st_baru is null then return jsonb_build_object('ok', false, 'pesan', 'Aksi tidak dikenal.'); end if;
  perform pg_advisory_xact_lock(hashtext('staf|pengadaan_ajuan'));
  select * into x from pengadaan_ajuan where btrim(no) = btrim(coalesce(p_no, '')) and kelompok = 'Operasional kantor' order by id limit 1 for update;
  if x.id is null then return jsonb_build_object('ok', false, 'pesan', 'Pengajuan tidak ditemukan. Muat ulang.'); end if;
  if x.status = st_baru then return jsonb_build_object('ok', true, 'pesan', x.no || ' sudah ' || lower(st_baru) || ' sebelumnya.'); end if;
  if not (x.status = 'Menunggu' or (x.status = 'Disetujui' and p_aksi = 'tolak')) then return jsonb_build_object('ok', false, 'pesan', x.no || ' sudah berstatus ' || x.status || '. Muat ulang.'); end if;
  if p_aksi <> 'setuju' and length(coalesce(cat, '')) < 3 then return jsonb_build_object('ok', false, 'pesan', 'Tulis alasannya.'); end if;
  q := x.qty;
  if p_aksi = 'setuju' and btrim(coalesce(p_qty, '')) <> '' then
    q := public._pgd_num(to_jsonb(btrim(p_qty)));
    if q is null or not (q > 0) or q > 100000 then return jsonb_build_object('ok', false, 'pesan', 'Jumlah harus lebih dari 0.'); end if;
    if q <> x.qty and length(coalesce(cat, '')) < 3 then return jsonb_build_object('ok', false, 'pesan', 'Jumlah diubah. Tulis alasannya di catatan supaya staf tahu.'); end if;
  end if;
  v_oleh := case peran when 'manajemen' then public._mgmt_nama() when 'purchasing_shopeepay' then case when length(coalesce(v_nama, '')) >= 2 and lower(v_nama) <> 'viory' then 'Viory (' || v_nama || ')' else 'Viory' end
                       else coalesce(nullif(v_nama, ''), x.pengaju) end;
  update pengadaan_ajuan set status = st_baru, diputus_oleh = v_oleh, waktu_putus = now(), catatan_putus = nullif(cat, ''), qty_disetujui = case when p_aksi = 'setuju' then q else qty_disetujui end where id = x.id;
  insert into efek_antre (jenis, data) values ('tg', jsonb_build_object('asal', jsonb_build_object('e', '🏢', 'n', 'Operasional kantor', 'nama', v_oleh),
    'teks', case p_aksi when 'setuju' then '✅ <b>KEBUTUHAN KANTOR DISETUJUI</b>' when 'tolak' then '❌ <b>KEBUTUHAN KANTOR DITOLAK</b>' else '⚪ <b>KEBUTUHAN KANTOR DIBATALKAN</b>' end
      || E'\nOleh: <b>' || public._tg_esc(v_oleh) || E'</b>\n\n• ' || public._tg_esc(x.no || ' ' || x.nama) || ' — ' || public._gd_fmt(q) || ' ' || public._tg_esc(coalesce(x.satuan, 'pcs'))
      || case when q <> x.qty then ' (diminta ' || public._gd_fmt(x.qty) || ')' else '' end || ' <i>(' || public._tg_esc(coalesce(x.pengaju, '')) || ')</i>'
      || case when coalesce(cat, '') <> '' then E'\nCatatan: ' || public._tg_esc(cat) else '' end));
  return jsonb_build_object('ok', true, 'pesan', x.no || ' ' || x.nama || ' ' || lower(st_baru) || '.');
end $f$;
revoke all on function public.ops_daftar() from public, anon;
revoke all on function public.ops_ajukan(text, jsonb, boolean, text) from public, anon;
revoke all on function public.ops_putus(text, text, text, text, text) from public, anon;
grant execute on function public.ops_daftar(), public.ops_ajukan(text, jsonb, boolean, text), public.ops_putus(text, text, text, text, text) to authenticated;

-- Kategori accounting saat dibayar, dan siapa yang ditagih kalau ACC menggantung.
do $mig$
declare f text; s text; lama text := $a$else 'Pembelian barang & bahan' end$a$; baru text := $a$when 'Operasional kantor' then 'Perlengkapan & ATK' else 'Pembelian barang & bahan' end$a$; r record;
begin
  for r in select p.oid from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.prosrc like '%' || lama || '%' and p.prosrc not like '%Operasional kantor%' loop
    execute replace(pg_get_functiondef(r.oid), lama, baru);
  end loop;
  select pg_get_functiondef(p.oid) into s from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = '_menunggu_tindakan';
  if s not like '%Operasional kantor%' then
    if position($a$select 'Pengajuan menunggu ACC', 'Manajemen', a.no$a$ in s) = 0 then raise exception 'pola _menunggu_tindakan'; end if;
    execute replace(s, $a$select 'Pengajuan menunggu ACC', 'Manajemen', a.no$a$, $a$select 'Pengajuan menunggu ACC', case when a.kelompok = 'Operasional kantor' then 'Purchasing' else 'Manajemen' end, a.no$a$);
  end if;
end $mig$;
