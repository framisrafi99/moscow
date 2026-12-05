-- 270 (5 Des 2026): Toko Offline - menu "Pengembalian & penyesuaian stok".
--  A. Pengembalian stok ke Gudang Utama (barang salah ambil / tidak laku):
--     kasir kirim -> stok toko langsung berkurang (baris negatif di toko_stok_awal, seperti penyesuaian yang disetujui);
--     Gudang Utama menekan Terima -> gudang_log 'Masuk Retur Toko' (stok gudang bertambah).
--     Kalau dibatalkan kasir / ditolak gudang -> stok toko dikembalikan (baris positif).
--  B. Penyesuaian stok oleh kasir: ajuan masuk toko_sesuai_log (status Menunggu) -> diputus di Master Data > Persetujuan > Penyesuaian stok.
create table if not exists public.toko_kembali (
  id bigint generated always as identity primary key,
  no text not null,
  toko text not null,
  dibuat timestamptz not null default now(),
  kode text not null,
  nama_barang text,
  warna text,
  qty numeric not null check (qty > 0),
  alasan text not null,
  catatan text,
  oleh text,
  token text,
  status text not null default 'Dikirim' check (status in ('Dikirim', 'Diterima', 'Ditolak', 'Dibatalkan')),
  qty_terima numeric,
  diputus timestamptz,
  pemutus text,
  catatan_putus text
);
create index if not exists toko_kembali_no on public.toko_kembali (no);
create index if not exists toko_kembali_status on public.toko_kembali (status);
alter table public.toko_kembali enable row level security;
revoke all on public.toko_kembali from anon, authenticated;

-- Kirim pengembalian (kasir). p: {toko, items:[{k,w,q}], alasan, catatan, oleh, token}
create or replace function public.toko_kembali_kirim(p jsonb)
returns jsonb language plpgsql security definer set search_path to 'public' as $fn$
declare
  v_toko text := public._toko_akun(p->>'toko');
  v_alasan text := left(btrim(coalesce(p->>'alasan', '')), 40);
  v_cat text := left(btrim(regexp_replace(coalesce(p->>'catatan', ''), '\s+', ' ', 'g')), 160);
  v_oleh text := left(btrim(coalesce(p->>'oleh', '')), 40);
  v_token text := left(btrim(coalesce(p->>'token', '')), 60);
  v_hari date := (now() at time zone 'Asia/Makassar')::date;
  it jsonb; k text; w text; q numeric; b record; stok jsonb; v_no text; awalan text; maks int; n int := 0; pcs numeric := 0;
  dilihat text[] := '{}'; daftar text := ''; teks text;
begin
  if v_toko is null or v_toko <> 'Toko Offline' then return jsonb_build_object('ok', false, 'pesan', 'Hanya untuk Toko Offline.'); end if;
  if v_alasan not in ('Salah ambil', 'Tidak laku', 'Lainnya') then return jsonb_build_object('ok', false, 'pesan', 'Pilih alasan pengembalian.'); end if;
  if v_alasan = 'Lainnya' and length(v_cat) < 3 then return jsonb_build_object('ok', false, 'pesan', 'Tulis keterangan alasannya.'); end if;
  if jsonb_typeof(p->'items') is distinct from 'array' or jsonb_array_length(p->'items') = 0 then return jsonb_build_object('ok', false, 'pesan', 'Belum ada barang yang diisi.'); end if;
  if jsonb_array_length(p->'items') > 100 then return jsonb_build_object('ok', false, 'pesan', 'Terlalu banyak barang dalam satu pengembalian.'); end if;

  perform pg_advisory_xact_lock(hashtext('toko_stok|' || v_toko));
  if v_token <> '' then
    select no into v_no from toko_kembali where token = v_token limit 1;
    if v_no is not null then return jsonb_build_object('ok', true, 'dobel', true, 'no', v_no, 'pesan', 'Pengembalian ' || v_no || ' sudah terkirim.'); end if;
  end if;
  select coalesce(jsonb_object_agg(s.kode, s.qty), '{}') into stok from public.toko_stok_hitung(v_toko) s;

  awalan := 'KB-' || to_char(now() at time zone 'Asia/Makassar', 'YYMMDD') || '-';
  select coalesce(max(substring(substr(no, length(awalan) + 1) from '^\d+')::int), 0) into maks from toko_kembali where no like awalan || '%';
  v_no := awalan || right('00' || (maks + 1)::text, 3);

  for it in select value from jsonb_array_elements(p->'items') loop
    k := upper(btrim(coalesce(it->>'k', '')));
    w := upper(btrim(regexp_replace(coalesce(it->>'w', ''), '\s+', ' ', 'g')));
    begin q := (it->>'q')::numeric; exception when others then q := null; end;
    if q is null or q <= 0 or q <> floor(q) or q > 100000 then raise exception 'Jumlah tidak valid untuk %.', k using errcode = 'P0001'; end if;
    select * into b from public._barang_dasar(k);
    if b.kode is null then raise exception 'Kode tidak dikenal: %', k using errcode = 'P0001'; end if;
    if cardinality(b.warna) = 0 then w := ''; end if;
    if (k || '|' || w) = any (dilihat) then raise exception '% muncul dua kali.', b.nama using errcode = 'P0001'; end if;
    dilihat := dilihat || (k || '|' || w);
    -- total semua warna untuk kode ini dalam ajuan ini
    if (select coalesce(sum((z->>'q')::numeric), 0) from jsonb_array_elements(p->'items') z where upper(btrim(coalesce(z->>'k', ''))) = k) > coalesce((stok->>k)::numeric, 0) then
      raise exception 'Stok % di toko hanya % pcs.', b.nama, public._gd_fmt(coalesce((stok->>k)::numeric, 0)) using errcode = 'P0001';
    end if;
    insert into toko_kembali (no, toko, kode, nama_barang, warna, qty, alasan, catatan, oleh, token)
    values (v_no, v_toko, k, b.nama, nullif(w, ''), q, v_alasan, nullif(v_cat, ''), nullif(v_oleh, ''), nullif(v_token, ''));
    insert into toko_stok_awal (tanggal, toko, kode, nama_barang, qty, keterangan)
    values (v_hari, v_toko, case when w <> '' then k || '-' || w else k end, b.nama || case when w <> '' then ' - ' || w else '' end, -q,
            'Pengembalian ' || v_no || ' ke Gudang Utama (' || v_alasan || ')');
    n := n + 1; pcs := pcs + q;
    daftar := daftar || E'\n• ' || public._tg_esc(b.nama) || case when w <> '' then ' (' || public._tg_esc(w) || ')' else '' end || ': ' || public._gd_fmt(q) || ' pcs';
  end loop;

  teks := '↩️ <b>PENGEMBALIAN STOK KE GUDANG UTAMA</b> ' || v_no || E'\nDari: Toko Offline' || E'\nAlasan: ' || v_alasan
    || case when v_cat <> '' then ' - ' || public._tg_esc(v_cat) else '' end || daftar
    || E'\nGudang Utama: tekan Terima di menu "Pengembalian dari toko" setelah barangnya sampai.';
  insert into efek_antre (jenis, data) values ('tg', jsonb_build_object('teks', teks, 'asal', jsonb_build_object('e', '🏪', 'n', 'Toko Offline')));
  return jsonb_build_object('ok', true, 'no', v_no, 'pesan', 'Pengembalian ' || v_no || ' terkirim: ' || n || ' barang, ' || public._gd_fmt(pcs) || ' pcs. Stok toko sudah dikurangi. Stok gudang bertambah setelah Gudang Utama menerima.');
end $fn$;

-- Batal (kasir, selama belum diterima gudang) / Terima / Tolak (Gudang Utama).
-- p: {no, aksi: 'batal'|'terima'|'tolak', toko, terima:[{id,q}], catatan, oleh}
create or replace function public.toko_kembali_putus(p jsonb)
returns jsonb language plpgsql security definer set search_path to 'public' as $fn$
declare
  v_no text := btrim(coalesce(p->>'no', '')); v_aksi text := lower(btrim(coalesce(p->>'aksi', '')));
  v_cat text := left(btrim(regexp_replace(coalesce(p->>'catatan', ''), '\s+', ' ', 'g')), 160);
  v_oleh text := left(btrim(coalesce(p->>'oleh', '')), 40);
  v_hari date := (now() at time zone 'Asia/Makassar')::date;
  peran text := public.peran_saya(); x record; qt numeric; n int := 0; kurang numeric := 0; tot numeric := 0; teks text; v_toko text;
begin
  select toko into v_toko from toko_kembali where no = v_no limit 1;
  if v_toko is null then return jsonb_build_object('ok', false, 'pesan', 'Pengembalian tidak ditemukan.'); end if;
  if v_aksi = 'batal' then
    if public._toko_akun(coalesce(p->>'toko', v_toko)) is distinct from v_toko then return jsonb_build_object('ok', false, 'pesan', 'Akses ditolak.'); end if;
  elsif v_aksi in ('terima', 'tolak') then
    if not public._boleh_peran(array['gudang', 'manajemen']) then return jsonb_build_object('ok', false, 'pesan', 'Hanya Gudang Utama yang bisa menerima pengembalian.'); end if;
    if v_aksi = 'tolak' and length(v_cat) < 3 then return jsonb_build_object('ok', false, 'pesan', 'Tulis alasan penolakan.'); end if;
  else return jsonb_build_object('ok', false, 'pesan', 'Aksi tidak dikenal.'); end if;

  perform pg_advisory_xact_lock(hashtext('toko_stok|' || v_toko));
  for x in select * from toko_kembali where no = v_no and status = 'Dikirim' order by id for update loop
    n := n + 1;
    if v_aksi = 'terima' then
      qt := null;
      select (z->>'q')::numeric into qt from jsonb_array_elements(coalesce(p->'terima', '[]')) z where (z->>'id')::bigint = x.id limit 1;
      qt := coalesce(qt, x.qty);
      if qt < 0 or qt <> floor(qt) or qt > x.qty then raise exception 'Jumlah diterima % tidak valid (maks %).', x.nama_barang, public._gd_fmt(x.qty) using errcode = 'P0001'; end if;
      if qt > 0 then
        insert into gudang_log (tanggal, jenis, kode, nama_barang, warna, qty, sumber_tujuan, waktu_masuk, pengisi, catatan, ref)
        values (v_hari, 'Masuk Retur Toko', x.kode, x.nama_barang, x.warna, qt, x.toko, now(), 'form: ' || coalesce(nullif(v_oleh, ''), 'Gudang Utama'),
                'Pengembalian ' || x.no || ' (' || x.alasan || coalesce(' - ' || x.catatan, '') || ')', x.no || '|' || x.toko);
      end if;
      kurang := kurang + (x.qty - qt); tot := tot + qt;
      update toko_kembali set status = 'Diterima', qty_terima = qt, diputus = now(), pemutus = coalesce(nullif(v_oleh, ''), 'Gudang Utama'), catatan_putus = nullif(v_cat, '') where id = x.id;
    else
      insert into toko_stok_awal (tanggal, toko, kode, nama_barang, qty, keterangan)
      values (v_hari, x.toko, case when coalesce(x.warna, '') <> '' then x.kode || '-' || x.warna else x.kode end,
              x.nama_barang || case when coalesce(x.warna, '') <> '' then ' - ' || x.warna else '' end, x.qty,
              'Pengembalian ' || x.no || case when v_aksi = 'batal' then ' dibatalkan toko' else ' ditolak Gudang Utama: ' || v_cat end || ' (stok kembali ke toko)');
      update toko_kembali set status = case when v_aksi = 'batal' then 'Dibatalkan' else 'Ditolak' end, diputus = now(),
             pemutus = case when v_aksi = 'batal' then 'toko' else coalesce(nullif(v_oleh, ''), 'Gudang Utama') end, catatan_putus = nullif(v_cat, '') where id = x.id;
    end if;
  end loop;
  if n = 0 then return jsonb_build_object('ok', true, 'dobel', true, 'pesan', 'Pengembalian ' || v_no || ' sudah diproses sebelumnya.'); end if;

  teks := case v_aksi
    when 'terima' then '✅ Pengembalian ' || v_no || ' <b>diterima</b> Gudang Utama: ' || public._gd_fmt(tot) || ' pcs masuk stok gudang.'
         || case when kurang > 0 then E'\n⚠️ Kurang ' || public._gd_fmt(kurang) || ' pcs dari yang dikirim toko. Mohon dicek.' else '' end
    when 'tolak' then '❌ Pengembalian ' || v_no || ' <b>ditolak</b> Gudang Utama. Stok kembali ke Toko Offline.' || E'\nAlasan: ' || public._tg_esc(v_cat)
    else '↩️ Pengembalian ' || v_no || ' dibatalkan toko. Stok kembali ke Toko Offline.' end;
  insert into efek_antre (jenis, data) values ('tg', jsonb_build_object('teks', teks, 'asal', jsonb_build_object('e', case when v_aksi = 'batal' then '🏪' else '📦' end, 'n', case when v_aksi = 'batal' then 'Toko Offline' else 'Gudang Utama' end)));
  return jsonb_build_object('ok', true, 'pesan', case v_aksi when 'terima' then 'Diterima: ' || public._gd_fmt(tot) || ' pcs masuk stok Gudang Utama.' || case when kurang > 0 then ' Kurang ' || public._gd_fmt(kurang) || ' pcs, manajemen sudah dikabari.' else '' end
    when 'tolak' then 'Pengembalian ditolak. Stok kembali ke toko.' else 'Pengembalian dibatalkan. Stok kembali ke toko.' end);
end $fn$;

-- Daftar pengembalian: toko (miliknya) atau gudang/manajemen (semua).
create or replace function public.toko_kembali_daftar(p_toko text default null)
returns jsonb language plpgsql stable security definer set search_path to 'public' as $fn$
declare v_toko text; semua boolean := public._boleh_peran(array['gudang', 'manajemen']);
begin
  if semua and coalesce(btrim(p_toko), '') = '' then v_toko := null;
  else v_toko := public._toko_akun(p_toko); if v_toko is null and not semua then return jsonb_build_object('ok', false, 'pesan', 'Akses ditolak.'); end if; v_toko := coalesce(v_toko, nullif(btrim(p_toko), '')); end if;
  return jsonb_build_object('ok', true,
    'menunggu', (select count(distinct no) from toko_kembali where status = 'Dikirim' and (v_toko is null or toko = v_toko)),
    'list', coalesce((select jsonb_agg(g order by (g->>'st') = 'Dikirim' desc, g->>'no' desc) from (
      select jsonb_build_object('no', no, 'toko', min(toko), 't', to_char(min(dibuat) at time zone 'Asia/Makassar', 'DD/MM HH24:MI'), 'alasan', min(alasan), 'catatan', min(catatan),
        'oleh', min(oleh), 'st', min(status), 'putus', to_char(max(diputus) at time zone 'Asia/Makassar', 'DD/MM HH24:MI'), 'cp', min(catatan_putus),
        'items', jsonb_agg(jsonb_build_object('id', id, 'k', kode, 'n', nama_barang, 'w', warna, 'q', qty, 'qt', qty_terima) order by id)) g
      from toko_kembali where (v_toko is null or toko = v_toko) and dibuat > now() - interval '60 days' group by no order by no desc limit 40) z), '[]'::jsonb));
end $fn$;

-- Penyesuaian stok oleh kasir. p: {toko, items:[{k,fisik}], alasan, nama, token}
create or replace function public.toko_sesuai_ajukan_kasir(p jsonb)
returns jsonb language plpgsql security definer set search_path to 'public' as $fn$
declare
  v_toko text := public._toko_akun(p->>'toko');
  v_alasan text := left(btrim(regexp_replace(coalesce(p->>'alasan', ''), '\s+', ' ', 'g')), 140);
  v_nama text := left(btrim(coalesce(p->>'nama', '')), 40);
  v_token text := left(btrim(coalesce(p->>'token', '')), 60);
  it jsonb; k text; f numeric; b record; stok jsonb; sis numeric; awalan text; maks int; n int := 0; dilihat text[] := '{}'; tg text; nos text := '';
begin
  if v_toko is null or v_toko <> 'Toko Offline' then return jsonb_build_object('ok', false, 'pesan', 'Hanya untuk Toko Offline.'); end if;
  if length(v_alasan) < 5 then return jsonb_build_object('ok', false, 'pesan', 'Tulis alasan penyesuaian.'); end if;
  if jsonb_typeof(p->'items') is distinct from 'array' or jsonb_array_length(p->'items') = 0 then return jsonb_build_object('ok', false, 'pesan', 'Belum ada barang yang diisi.'); end if;
  perform pg_advisory_xact_lock(hashtext('toko|toko_sesuai_log'));
  if v_token <> '' then
    if exists (select 1 from toko_token where token = 'sskasir|' || v_token) then return jsonb_build_object('ok', true, 'dobel', true, 'pesan', 'Ajuan ini sudah terkirim.'); end if;
  end if;
  select coalesce(jsonb_object_agg(s.kode, s.qty), '{}') into stok from public.toko_stok_hitung(v_toko) s;
  awalan := 'SH-' || to_char(now() at time zone 'Asia/Makassar', 'YYMMDD') || '-';
  select coalesce(max(substring(substr(trim(no), length(awalan) + 1) from '^\d+')::int), 0) into maks from toko_sesuai_log where left(trim(no), length(awalan)) = awalan;
  for it in select value from jsonb_array_elements(p->'items') loop
    k := upper(btrim(coalesce(it->>'k', '')));
    begin f := (it->>'fisik')::numeric; exception when others then f := null; end;
    if f is null or f < 0 or f <> floor(f) or f > 1000000 then raise exception 'Jumlah fisik tidak valid untuk %.', k using errcode = 'P0001'; end if;
    select * into b from public._barang_dasar(k);
    if b.kode is null then raise exception 'Kode tidak dikenal: %', k using errcode = 'P0001'; end if;
    if k = any (dilihat) then raise exception '% muncul dua kali.', b.nama using errcode = 'P0001'; end if;
    dilihat := dilihat || k;
    select trim(no) into tg from toko_sesuai_log where trim(coalesce(toko, '')) = v_toko and upper(trim(kode)) = k and selisih is not null
      and coalesce(trim(status), '') not in ('Disetujui', 'Ditolak') limit 1;
    if tg is not null then raise exception '% masih punya ajuan yang menunggu (%).', b.nama, tg using errcode = 'P0001'; end if;
    sis := coalesce((stok->>k)::numeric, 0);
    if f = sis then continue; end if;
    maks := maks + 1;
    insert into toko_sesuai_log (no, waktu_ajuan, toko, kode, nama_barang, warna, stok_sistem, hasil_hitung, selisih, alasan, pengaju, status)
    values (awalan || right('00' || maks::text, 3), now(), v_toko, k, b.nama, null, sis, f, f - sis, v_alasan, coalesce(nullif(v_nama, ''), 'kasir Toko Offline'), 'Menunggu');
    nos := nos || case when nos = '' then '' else ', ' end || awalan || right('00' || maks::text, 3);
    n := n + 1;
  end loop;
  if n = 0 then return jsonb_build_object('ok', false, 'pesan', 'Semua jumlah sudah sama dengan stok sistem. Tidak ada yang perlu diajukan.'); end if;
  if v_token <> '' then insert into toko_token (token) values ('sskasir|' || v_token) on conflict do nothing; end if;
  insert into efek_antre (jenis, data) values ('tg', jsonb_build_object('teks', '🧮 <b>AJUAN PENYESUAIAN STOK TOKO OFFLINE</b>' || E'\n' || n || ' barang (' || nos || ')' || E'\nAlasan: ' || public._tg_esc(v_alasan)
    || E'\nMenunggu ACC di Master Data → Persetujuan → Penyesuaian stok.', 'asal', jsonb_build_object('e', '🏪', 'n', 'Toko Offline')));
  insert into md_aksi (fungsi, param, ringkas) values ('segarkan', '{}'::jsonb, 'Hitung ulang sesudah ajuan penyesuaian stok Toko Offline');
  return jsonb_build_object('ok', true, 'pesan', n || ' ajuan penyesuaian terkirim (' || nos || '). Stok berubah setelah di-ACC.');
end $fn$;

-- Daftar ajuan penyesuaian kasir (toko sendiri).
create or replace function public.toko_sesuai_daftar_kasir(p_toko text)
returns jsonb language plpgsql stable security definer set search_path to 'public' as $fn$
declare v_toko text := public._toko_akun(p_toko);
begin
  if v_toko is null then return jsonb_build_object('ok', false, 'pesan', 'Akses ditolak.'); end if;
  return jsonb_build_object('ok', true, 'list', coalesce((select jsonb_agg(jsonb_build_object('no', trim(no), 't', to_char(waktu_ajuan at time zone 'Asia/Makassar', 'DD/MM HH24:MI'),
      'k', kode, 'n', nama_barang, 'sis', stok_sistem, 'fis', hasil_hitung, 'sel', selisih, 'alasan', alasan, 'st', coalesce(nullif(trim(status), ''), 'Menunggu'), 'cm', catatan_manajemen) order by waktu_ajuan desc)
    from (select * from toko_sesuai_log where trim(coalesce(toko, '')) = v_toko and waktu_ajuan > now() - interval '45 days' order by waktu_ajuan desc limit 40) z), '[]'::jsonb));
end $fn$;

revoke all on function public.toko_kembali_kirim(jsonb), public.toko_kembali_putus(jsonb), public.toko_kembali_daftar(text), public.toko_sesuai_ajukan_kasir(jsonb), public.toko_sesuai_daftar_kasir(text) from public, anon;
grant execute on function public.toko_kembali_kirim(jsonb), public.toko_kembali_putus(jsonb), public.toko_kembali_daftar(text), public.toko_sesuai_ajukan_kasir(jsonb), public.toko_sesuai_daftar_kasir(text) to authenticated;
