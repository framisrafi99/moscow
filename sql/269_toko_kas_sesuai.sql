-- 269 (5 Des 2026): Kas tunai Toko Offline - tab "Penyesuaian saldo".
-- Kasir menghitung uang di laci; kalau beda dengan uang tunai tercatat, kasir mengajukan penyesuaian beserta alasannya.
-- Penyesuaian baru masuk Accounting setelah di-ACC General Manager (peran manajemen) di Master Data > Persetujuan.
-- Selisih dihitung saat kasir menghitung laci (penjualan sesudahnya tidak mengubah selisih).
create table if not exists public.kas_sesuai (
  id bigint generated always as identity primary key,
  no text unique not null,
  toko text not null,
  dibuat timestamptz not null default now(),
  tanggal date not null,
  tercatat numeric not null,
  dihitung numeric not null,
  selisih numeric not null,
  alasan text not null,
  oleh text,
  token text unique,
  status text not null default 'Menunggu' check (status in ('Menunggu', 'Disetujui', 'Ditolak', 'Dibatalkan')),
  diputus timestamptz,
  pemutus text,
  catatan_putus text,
  acc_no text
);
alter table public.kas_sesuai enable row level security;
revoke all on public.kas_sesuai from anon, authenticated;

create or replace function public.toko_kas_sesuai_ajukan(p jsonb)
returns jsonb language plpgsql security definer set search_path to 'public' as $fn$
declare
  v_toko text := public._toko_akun(p->>'toko');
  v_alasan text := left(btrim(regexp_replace(coalesce(p->>'alasan', ''), '\s+', ' ', 'g')), 200);
  v_oleh text := left(btrim(coalesce(p->>'oleh', '')), 40);
  v_token text := left(btrim(coalesce(p->>'token', '')), 60);
  v_hari date := (now() at time zone 'Asia/Makassar')::date;
  v_hitung numeric; v_saldo numeric; v_sel numeric; v_no text; awalan text; maks int; ada text; teks text;
begin
  if v_toko is null or v_toko <> 'Toko Offline' then return jsonb_build_object('ok', false, 'pesan', 'Hanya untuk kasir Toko Offline.'); end if;
  begin v_hitung := nullif(btrim(coalesce(p->>'dihitung', '')), '')::numeric; exception when others then v_hitung := null; end;
  if v_hitung is null or v_hitung <> floor(v_hitung) or v_hitung < 0 or v_hitung > 1000000000 then
    return jsonb_build_object('ok', false, 'pesan', 'Isi jumlah uang di laci (angka bulat, boleh 0).');
  end if;
  if length(v_alasan) < 5 then return jsonb_build_object('ok', false, 'pesan', 'Tulis alasan selisihnya (misalnya: kembalian salah, biaya belum dicatat).'); end if;

  perform pg_advisory_xact_lock(hashtext('kas_sesuai|' || v_toko));
  if v_token <> '' then
    select no into ada from kas_sesuai where token = v_token;
    if ada is not null then return jsonb_build_object('ok', true, 'dobel', true, 'no', ada, 'pesan', 'Ajuan ' || ada || ' sudah terkirim.'); end if;
  end if;
  select no into ada from kas_sesuai where toko = v_toko and status = 'Menunggu' limit 1;
  if ada is not null then
    return jsonb_build_object('ok', false, 'pesan', 'Masih ada ajuan ' || ada || ' yang menunggu ACC General Manager. Tunggu diputus dulu, atau batalkan ajuan itu.');
  end if;

  v_saldo := coalesce((public.toko_kas(v_toko)::jsonb ->> 'saldo')::numeric, 0);
  v_sel := v_hitung - v_saldo;
  if v_sel = 0 then return jsonb_build_object('ok', false, 'pesan', 'Uang di laci sudah sama dengan catatan. Tidak perlu penyesuaian.'); end if;

  awalan := 'KS-' || to_char(now() at time zone 'Asia/Makassar', 'YYMMDD') || '-';
  select coalesce(max(substr(no, length(awalan) + 1)::int), 0) into maks from kas_sesuai where no like awalan || '%' and substr(no, length(awalan) + 1) ~ '^\d+$';
  v_no := awalan || right('00' || (maks + 1)::text, 3);
  insert into kas_sesuai (no, toko, tanggal, tercatat, dihitung, selisih, alasan, oleh, token)
  values (v_no, v_toko, v_hari, v_saldo, v_hitung, v_sel, v_alasan, nullif(v_oleh, ''), nullif(v_token, ''));

  teks := '⚖️ <b>AJUAN PENYESUAIAN KAS TOKO OFFLINE</b> ' || v_no
    || E'\nTercatat: Rp ' || public._gd_fmt(v_saldo) || E'\nUang di laci: Rp ' || public._gd_fmt(v_hitung)
    || E'\nSelisih: ' || case when v_sel > 0 then 'lebih Rp ' else 'kurang Rp ' end || public._gd_fmt(abs(v_sel))
    || E'\nAlasan: ' || public._tg_esc(v_alasan)
    || E'\nMenunggu ACC General Manager di Master Data → Persetujuan.';
  insert into efek_antre (jenis, data) values ('tg', jsonb_build_object('teks', teks, 'asal', jsonb_build_object('e', '🏪', 'n', 'Toko Offline')));
  return jsonb_build_object('ok', true, 'no', v_no, 'selisih', v_sel,
    'pesan', 'Ajuan ' || v_no || ' terkirim (' || case when v_sel > 0 then 'lebih' else 'kurang' end || ' Rp ' || public._gd_fmt(abs(v_sel)) || '). Menunggu ACC General Manager.');
end $fn$;

create or replace function public.toko_kas_sesuai_batal(p_no text, p_toko text)
returns jsonb language plpgsql security definer set search_path to 'public' as $fn$
declare v_toko text := public._toko_akun(p_toko); n int;
begin
  if v_toko is null then return jsonb_build_object('ok', false, 'pesan', 'Akses ditolak.'); end if;
  update kas_sesuai set status = 'Dibatalkan', diputus = now(), pemutus = 'kasir' where no = btrim(p_no) and toko = v_toko and status = 'Menunggu';
  get diagnostics n = row_count;
  return case when n = 1 then jsonb_build_object('ok', true, 'pesan', 'Ajuan dibatalkan.') else jsonb_build_object('ok', false, 'pesan', 'Ajuan tidak ditemukan atau sudah diputus.') end;
end $fn$;

-- Daftar untuk kasir (tokonya sendiri) dan untuk manajemen (semua toko).
create or replace function public.toko_kas_sesuai_daftar(p_toko text default null)
returns jsonb language plpgsql stable security definer set search_path to 'public' as $fn$
declare v_toko text; mg boolean := public.peran_saya() = 'manajemen';
begin
  if mg then v_toko := nullif(btrim(coalesce(p_toko, '')), ''); else v_toko := public._toko_akun(p_toko); if v_toko is null then return jsonb_build_object('ok', false, 'pesan', 'Akses ditolak.'); end if; end if;
  return jsonb_build_object('ok', true, 'gm', mg,
    'menunggu', (select count(*) from kas_sesuai where status = 'Menunggu' and (v_toko is null or toko = v_toko)),
    'list', coalesce((select jsonb_agg(jsonb_build_object('no', no, 'toko', toko, 't', to_char(dibuat at time zone 'Asia/Makassar', 'DD/MM HH24:MI'),
        'tercatat', tercatat, 'dihitung', dihitung, 'selisih', selisih, 'alasan', alasan, 'oleh', oleh, 'st', status,
        'catatan', catatan_putus, 'putus', to_char(diputus at time zone 'Asia/Makassar', 'DD/MM HH24:MI')) order by (status = 'Menunggu') desc, id desc)
      from (select * from kas_sesuai where (v_toko is null or toko = v_toko) order by (status = 'Menunggu') desc, id desc limit 30) z), '[]'::jsonb));
end $fn$;

create or replace function public.toko_kas_sesuai_putus(p_no text, p_setuju boolean, p_catatan text)
returns jsonb language plpgsql security definer set search_path to 'public' as $fn$
declare r kas_sesuai; v_cat text := left(btrim(coalesce(p_catatan, '')), 160); tgl date; v_acc text; ket text;
begin
  if public.peran_saya() <> 'manajemen' then return jsonb_build_object('ok', false, 'pesan', 'Hanya General Manager yang bisa memutus penyesuaian kas.'); end if;
  perform pg_advisory_xact_lock(hashtext('kas_sesuai_putus|' || btrim(coalesce(p_no, ''))));
  select * into r from kas_sesuai where no = btrim(coalesce(p_no, '')) for update;
  if r.id is null then return jsonb_build_object('ok', false, 'pesan', 'Ajuan tidak ditemukan.'); end if;
  if r.status <> 'Menunggu' then return jsonb_build_object('ok', true, 'dobel', true, 'pesan', 'Ajuan ' || r.no || ' sudah ' || lower(r.status) || '.'); end if;
  if not p_setuju then
    if length(v_cat) < 3 then return jsonb_build_object('ok', false, 'pesan', 'Tulis alasan penolakan.'); end if;
    update kas_sesuai set status = 'Ditolak', diputus = now(), pemutus = 'General Manager', catatan_putus = v_cat where id = r.id;
    insert into efek_antre (jenis, data) values ('tg', jsonb_build_object('teks', '⚖️ Ajuan penyesuaian kas ' || r.no || ' <b>ditolak</b> General Manager.' || E'\nAlasan: ' || public._tg_esc(v_cat),
      'asal', jsonb_build_object('e', '🔑', 'n', public._mgmt_nama())));
    return jsonb_build_object('ok', true, 'pesan', 'Ajuan ' || r.no || ' ditolak.');
  end if;
  tgl := case when public._tb_tolak(to_char(r.tanggal, 'YYYY-MM-DD')) = '' then r.tanggal else (now() at time zone 'Asia/Makassar')::date end;
  if public._tb_tolak(to_char(tgl, 'YYYY-MM-DD')) <> '' then return jsonb_build_object('ok', false, 'pesan', 'Bulan ini sudah tutup buku.'); end if;
  v_acc := public._acc_no_baru();
  ket := 'Penyesuaian kas Toko Offline ' || r.no || ': uang di laci Rp ' || public._gd_fmt(r.dihitung) || ', tercatat Rp ' || public._gd_fmt(r.tercatat)
    || ' (' || r.alasan || ')' || case when v_cat <> '' then ' - ' || v_cat else '' end;
  insert into acc_log (no, tanggal, jenis, akun, kategori, keterangan, nominal, waktu_input, pengisi, status)
  values (v_acc, tgl, case when r.selisih > 0 then 'Masuk' else 'Keluar' end, 'Kas Toko Offline', 'Penyesuaian saldo (cocok bank)',
          left(ket, 190), abs(r.selisih), now(), 'manajemen: ACC General Manager', 'Aktif');
  update kas_sesuai set status = 'Disetujui', diputus = now(), pemutus = 'General Manager', catatan_putus = nullif(v_cat, ''), acc_no = v_acc where id = r.id;
  insert into efek_antre (jenis, data) values ('tg', jsonb_build_object('teks', '⚖️ Ajuan penyesuaian kas ' || r.no || ' <b>disetujui</b> General Manager. Uang tunai tercatat '
      || case when r.selisih > 0 then 'ditambah' else 'dikurangi' end || ' Rp ' || public._gd_fmt(abs(r.selisih)) || '.',
    'asal', jsonb_build_object('e', '🔑', 'n', public._mgmt_nama())));
  return jsonb_build_object('ok', true, 'acc', v_acc, 'pesan', 'Ajuan ' || r.no || ' disetujui. Kas Toko Offline ' || case when r.selisih > 0 then 'ditambah' else 'dikurangi' end || ' Rp ' || public._gd_fmt(abs(r.selisih)) || '.');
end $fn$;

revoke all on function public.toko_kas_sesuai_ajukan(jsonb), public.toko_kas_sesuai_batal(text, text), public.toko_kas_sesuai_daftar(text), public.toko_kas_sesuai_putus(text, boolean, text) from public, anon;
grant execute on function public.toko_kas_sesuai_ajukan(jsonb), public.toko_kas_sesuai_batal(text, text), public.toko_kas_sesuai_daftar(text), public.toko_kas_sesuai_putus(text, boolean, text) to authenticated;

-- toko_kas: penyesuaian kas diberi jenis 'sesuai' (bukan "biaya" / "uang masuk lain").
do $$
declare d text := pg_get_functiondef('public.toko_kas'::regproc); a text; b text;
begin
  if position('''sesuai''' in d) > 0 then return; end if;
  a := $x$when a.jenis = 'Pindah' and a.keterangan like 'Tukar uang:%' then 'tukar'$x$;
  b := $x$when a.jenis in ('Masuk', 'Keluar') and a.keterangan like 'Penyesuaian kas Toko Offline%' then 'sesuai'
                when a.jenis = 'Pindah' and a.keterangan like 'Tukar uang:%' then 'tukar'$x$;
  if position(a in d) = 0 then raise exception 'toko_kas berubah'; end if;
  execute replace(d, a, b);
end $$;
