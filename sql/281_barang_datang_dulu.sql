-- 281 (11 Des 2026): barang boleh dicatat datang sebelum pengajuan di-ACC / sebelum ada bukti bayar.
-- Jalur barang (staf) dan jalur uang (bukti bayar) dipisah:
--   * produksi_simpan_masuk, bbk_beli, ptr_tandai_terima menerima pengajuan Menunggu / Disetujui (bukan hanya yang sudah dibayar).
--     Barang jualan gudang tetap lewat PO (dibuat saat dibayar), jadi tidak ikut.
--   * _plx_bayar_inti boleh menandai dibayar pengajuan yang SUDAH dibeli / diterima lewat form (status & catatan terimanya dipertahankan).
--   * Grup Telegram dikabari supaya ACC susulan / bukti bayar tidak terlewat; laporan pagi ikut mengingatkan setelah 3 hari.
-- Uang keluar tetap HANYA tercatat dari bukti bayar / menu Belanja (satu pintu).

create or replace function public._pgd_kabar_datang_dulu(p_no text)
returns void language plpgsql security definer set search_path = public as $$
declare x record; baris text := '';
begin
  select btrim(a.no) no, public._rapi_spasi(a.nama, 120) n, public._rapi_spasi(a.bagian, 40) bg, public._rapi_spasi(a.pengaju, 60) pg,
         coalesce(a.ref_po_supplier, '') ref
    into x from pengadaan_ajuan a where btrim(coalesce(a.no, '')) = btrim(coalesce(p_no, '')) order by a.baris_sheet nulls last, a.id limit 1;
  if x.no is null or x.ref ~* 'dibayar' and x.ref !~ 'belum di-ACC' then return; end if;
  if x.ref ~ 'belum di-ACC' then baris := baris || E'\n• Pengajuan ini <b>belum di-ACC</b>. Manajemen Moscow Supplies mohon dicek.'; end if;
  if x.ref !~* 'dibayar' then baris := baris || E'\n• <b>Belum ada bukti bayar.</b> Yang membayar mohon kirim bukti bayarnya ke grup ini, lalu pilih pengajuan ' || public._tg_esc(x.no) || '.'; end if;
  insert into efek_antre (jenis, data) values ('tg', jsonb_build_object(
    'asal', jsonb_build_object('e', '📦', 'n', 'Staf ' || x.bg, 'nama', coalesce(x.pg, '')),
    'teks', '📦 <b>BARANG SUDAH DATANG</b>' || E'\n' || public._tg_esc(x.no || ' ' || coalesce(x.n, '')) || E'\nBarangnya sudah dicatat datang, stok sudah bertambah.' || baris
            || E'\n\n<i>' || to_char(now() at time zone 'Asia/Makassar', 'DD/MM/YYYY HH24:MI') || '</i>'));
end $$;
revoke all on function public._pgd_kabar_datang_dulu(text) from public, anon, authenticated;

do $$
declare d text; n text;
begin
  -- 1. Form produksi (botol & stiker)
  d := pg_get_functiondef('public.produksi_simpan_masuk(text,text,text,text,text,text)'::regprocedure);
  if position('_pgd_kabar_datang_dulu' in d) = 0 then
    n := replace(d, $q$if not (pg.st = any (array['Disetujui', 'Dipesan'])) then$q$, $q$if not (pg.st = any (array['Menunggu', 'Disetujui', 'Dipesan'])) then$q$);
    n := replace(n, $q$'Form produksi: masuk ' || public._gd_fmt(q) || ' pcs ' || c.n, 300);$q$,
                    $q$'Form produksi: masuk ' || public._gd_fmt(q) || ' pcs ' || c.n || case when pg.st = 'Menunggu' then ' · belum di-ACC' else '' end, 300);$q$);
    n := replace(n, $q$  return json_build_object('ok', true, 'pesan', 'Stok masuk tersimpan: '$q$,
                    $q$  perform public._pgd_kabar_datang_dulu(nomor);
  return json_build_object('ok', true, 'pesan', 'Stok masuk tersimpan: '$q$);
    if n = d or position('belum di-ACC' in n) = 0 or position($q$array['Menunggu', 'Disetujui', 'Dipesan']$q$ in n) = 0 or position('perform public._pgd_kabar_datang_dulu' in n) = 0 then
      raise exception 'produksi_simpan_masuk: tambalan tidak lengkap'; end if;
    execute n;
  end if;

  -- 2. Form bahan baku: pembelian dari pengajuan
  d := pg_get_functiondef('public.bbk_beli(text,text,text,text,text,text,text,text,jsonb,text)'::regprocedure);
  if position('belum di-ACC' in d) = 0 then
    n := replace(d, $q$if not (pg.st = any (array['Disetujui', 'Dipesan'])) then$q$, $q$if not (pg.st = any (array['Menunggu', 'Disetujui', 'Dipesan'])) then$q$);
    n := replace(n, $q$'Form bahan baku ' || no_beli, 300),$q$, $q$'Form bahan baku ' || no_beli || case when pg.st = 'Menunggu' then ' · belum di-ACC' else '' end, 300),$q$);
    if position('belum di-ACC' in n) = 0 or position($q$array['Menunggu', 'Disetujui', 'Dipesan']$q$ in n) = 0 then raise exception 'bbk_beli: tambalan tidak lengkap'; end if;
    execute n;
  end if;

  -- 3. Form bahan baku: barang sampai
  d := pg_get_functiondef('public.bbk_sampai(text,text,text,text,text)'::regprocedure);
  if position('_pgd_kabar_datang_dulu' in d) = 0 then
    n := replace(d, $q$  return json_build_object('ok', true, 'pesan', 'Barang sampai: '$q$,
                    $q$  if pg.id is not null then perform public._pgd_kabar_datang_dulu(pg.nopg); end if;
  return json_build_object('ok', true, 'pesan', 'Barang sampai: '$q$);
    if position('perform public._pgd_kabar_datang_dulu' in n) = 0 then raise exception 'bbk_sampai: tambalan tidak lengkap'; end if;
    execute n;
  end if;

  -- 4. Tandai diterima (barang tanpa stok sistem / packing)
  d := pg_get_functiondef('public.ptr_tandai_terima(text,text,text,text,text)'::regprocedure);
  if position('_pgd_kabar_datang_dulu' in d) = 0 then
    n := replace(d, $q$if x.st <> 'Dipesan' or x.ref not like 'Dibayar Viory%' or x.ref ~* 'Form (bahan baku|produksi)' then$q$,
                    $q$if x.ref ~* 'Form (bahan baku|produksi)' or not ((x.st = 'Dipesan' and x.ref like 'Dibayar Viory%') or (x.st in ('Menunggu', 'Disetujui') and x.kel <> 'Barang jualan')) then$q$);
    n := replace(n, $q$ref_po_supplier = left(x.ref || ' · diterima '$q$,
                    $q$ref_po_supplier = left(case when x.ref <> '' then x.ref || ' · ' else '' end || case when x.st = 'Menunggu' then 'belum di-ACC · ' else '' end || 'diterima '$q$);
    n := replace(n, $q$  return json_build_object('ok', true, 'pesan', x.no || ' ditandai diterima.');$q$,
                    $q$  perform public._pgd_kabar_datang_dulu(x.no);
  return json_build_object('ok', true, 'pesan', x.no || ' ditandai diterima.');$q$);
    if position($q$x.st in ('Menunggu', 'Disetujui') and x.kel <> 'Barang jualan'$q$ in n) = 0 or position($q$'belum di-ACC · '$q$ in n) = 0
       or position('perform public._pgd_kabar_datang_dulu' in n) = 0 then raise exception 'ptr_tandai_terima: tambalan tidak lengkap'; end if;
    execute n;
  end if;

  -- 5. Tandai dibayar: boleh untuk pengajuan yang sudah dibeli / diterima lewat form tapi belum ada bukti bayar
  d := pg_get_functiondef('public._plx_bayar_inti(text,text,text,text,jsonb,text,text,text)'::regprocedure);
  if position($q$'st0'$q$ in d) = 0 then
    n := replace(d, $q$if x.st not in ('Menunggu', 'Disetujui') then$q$,
                    $q$if x.st not in ('Menunggu', 'Disetujui') and not (x.st in ('Dipesan', 'Diterima') and x.ref !~* 'dibayar' and x.ref ~* '(Form (bahan baku|produksi)|diterima )') then$q$);
    n := replace(n, $q$'sb', case when coalesce(m ->> 'sambung', '')$q$, $q$'st0', x.st, 'ref0', x.ref, 'sb', case when coalesce(m ->> 'sambung', '')$q$);
    n := replace(n, $q$update pengadaan_ajuan set status = 'Dipesan', diputus_oleh = coalesce(nullif(r ->> 'oleh', '')$q$,
                    $q$update pengadaan_ajuan set status = case when (r ->> 'st0') in ('Dipesan', 'Diterima') then r ->> 'st0' else 'Dipesan' end, diputus_oleh = coalesce(nullif(r ->> 'oleh', '')$q$);
    n := replace(n, $q$ref_po_supplier = ref, waktu_pesan = t_bayar$q$,
                    $q$ref_po_supplier = case when (r ->> 'st0') in ('Dipesan', 'Diterima') and coalesce(r ->> 'ref0', '') <> '' then left(ref || ' · ' || (r ->> 'ref0'), 300) else ref end,
           waktu_pesan = case when (r ->> 'st0') in ('Dipesan', 'Diterima') then coalesce(waktu_pesan, t_bayar) else t_bayar end$q$);
    if position($q$x.ref !~* 'dibayar' and x.ref ~* '(Form$q$ in n) = 0 or position($q$'st0', x.st$q$ in n) = 0 or position($q$then r ->> 'st0' else 'Dipesan' end$q$ in n) = 0
       or position($q$left(ref || ' · ' || (r ->> 'ref0'), 300)$q$ in n) = 0 then raise exception '_plx_bayar_inti: tambalan tidak lengkap'; end if;
    execute n;
  end if;

  -- 6. Daftar pilihan saat bukti bayar masuk di Telegram: ikutkan yang sudah datang tapi belum ada bukti bayar
  d := pg_get_functiondef('public.bb_belum_bayar()'::regprocedure);
  if position('diterima )' in d) = 0 then
    n := replace(d, $q$where a.st in ('Menunggu', 'Disetujui') and not a.imp$q$,
                    $q$where (a.st in ('Menunggu', 'Disetujui') or (a.st in ('Dipesan', 'Diterima') and a.ref !~* 'dibayar' and a.ref ~* '(Form (bahan baku|produksi)|diterima )' and a.t >= '2026-12-01')) and not a.imp$q$);
    if n = d then raise exception 'bb_belum_bayar: tambalan tidak lengkap'; end if;
    execute n;
  end if;

  -- 7. Laporan pagi: barang sudah datang, 3 hari belum ada bukti bayar
  d := pg_get_functiondef('public._menunggu_tindakan()'::regprocedure);
  if position('belum ada bukti bayar' in d) = 0 then
    n := replace(d, $q$  union all
  select 'PO diterima sebagian > 7 hari$q$,
                    $q$  union all
  select 'Barang sudah datang, belum ada bukti bayar', 'Yang membayar / Purchasing', a.no, coalesce(a.nama,''), (k.t - coalesce(a.waktu_terima, a.waktu_pesan, a.waktu)::date)::int
    from pengadaan_ajuan a, kini k where a.status in ('Dipesan', 'Diterima') and coalesce(a.ref_po_supplier, '') !~* 'dibayar'
     and coalesce(a.ref_po_supplier, '') ~* '(Form (bahan baku|produksi)|diterima )' and a.waktu >= '2026-12-01'
     and coalesce(a.waktu_terima, a.waktu_pesan, a.waktu)::date <= k.t - 3
  union all
  select 'PO diterima sebagian > 7 hari$q$);
    if n = d then raise exception '_menunggu_tindakan: tambalan tidak lengkap'; end if;
    execute n;
  end if;
end $$;
