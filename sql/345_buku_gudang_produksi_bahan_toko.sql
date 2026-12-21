-- 21 Des 2026: Pembukuan per form, tahap 2 = Gudang Utama, Produksi, Bahan Baku, Consignment (Master Data > Pembukuan per form).
-- Semua fungsi hanya membaca. Hasilnya sudah berbentuk tabel siap tampil:
--   kpi  : [{l, v, t, sl, sv, st, rugi}]            t / st = 'n' (jumlah) atau 'r' (rupiah)
--   tabel: [{judul, ket, kol:[[label, tipe]], baris:[[...]], lipat, cari, batas}]
--          tipe kolom: t teks, n angka, r rupiah, N angka dijumlah, R rupiah dijumlah
--   catatan: [teks]

-- Kelompok alasan penyesuaian stok (dipakai semua bagian).
create or replace function public._buku_kat(p_alasan text, p_tgl date)
returns text language sql immutable set search_path to 'public' as $function$
  select case
    when (p_tgl <= date '2026-10-31' and p_alasan ~* '^\s*so\M') or p_alasan ~* '(stock|stok) awa[lk]|september belum terhitung|^\s*october per tgl|stock masuk bulan' then 'Penetapan stok awal'
    when p_alasan ~* 'rusak' then 'Barang rusak'
    when p_alasan ~* 'hilang' then 'Barang hilang'
    when p_alasan ~* 'sampel|promosi' then 'Sampel / promosi'
    when p_alasan ~* 'retur' then 'Retur dari pelanggan'
    when p_alasan ~* 'keluar yang belum tercatat|penjualan yang belum dicatat' then 'Barang keluar yang belum tercatat'
    when p_alasan ~* 'susulan|re-?stock|pembelanjaan|pembelian|barang baru|baru datang|barang order|salah beli|masuk yang belum tercatat' then 'Barang masuk di luar catatan'
    when p_alasan ~* 'salah|miss|err?or' then 'Salah input / salah hitung'
    when p_alasan ~* 'ditemukan|terselip' then 'Barang ditemukan'
    when p_alasan ~* 'hitung|opname|opnime|sisa stock|sisa stok|stock sekarang|stok sekarang|selisih|akhir bulan|kalibrasi' then 'Selisih hitung stok'
    else 'Lainnya' end;
$function$;

-- Penyesuaian yang dihitung sebagai kerugian barang: hanya yang alasannya rusak atau hilang.
create or replace function public._buku_rugi(p_kat text)
returns boolean language sql immutable as $function$
  select p_kat in ('Barang rusak', 'Barang hilang');
$function$;

-- Selisih hitung stok: bukan otomatis kerugian, ditampilkan terpisah untuk ditinjau.
create or replace function public._buku_tinjau(p_kat text)
returns boolean language sql immutable as $function$
  select p_kat in ('Selisih hitung stok', 'Lainnya');
$function$;

create or replace function public._buku_perlakuan(p_kat text)
returns text language sql immutable as $function$
  select case when p_kat in ('Barang rusak', 'Barang hilang') then 'Kerugian'
              when p_kat in ('Selisih hitung stok', 'Lainnya') then 'Selisih hitung, perlu ditinjau' else 'Bukan kerugian' end;
$function$;

create or replace function public._buku_kpi_selisih(p_kurang numeric, p_lebih numeric)
returns json language sql immutable as $function$
  select json_build_object('l', 'Selisih kurang hitung stok (perlu ditinjau)', 'v', round(abs(coalesce(p_kurang, 0))), 't', 'r', 'tinjau', true,
                           'sl', 'Selisih lebih', 'sv', round(coalesce(p_lebih, 0)), 'st', 'r');
$function$;

-- ============================ GUDANG UTAMA ============================
create or replace function public.buku_gudang(p_dari date, p_sampai date)
returns json language plpgsql stable security definer set search_path to 'public' as $function$
declare w1 timestamptz; w2 timestamptz; h jsonb; hw timestamptz;
begin
  if not public._boleh_peran(array['kendali_bisnis']) then return json_build_object('ok', false, 'pesan', 'Akses ditolak.'); end if;
  if p_dari is null or p_sampai is null or p_sampai < p_dari or p_sampai - p_dari > 400 then return json_build_object('ok', false, 'pesan', 'Periode tidak valid (paling lama 13 bulan).'); end if;
  w1 := p_dari::timestamp at time zone 'Asia/Makassar'; w2 := (p_sampai + 1)::timestamp at time zone 'Asia/Makassar';
  select coalesce(data::jsonb -> 'hpp', '{}'::jsonb), dibuat into h, hw from hasil_hitung where kunci = 'hpp';
  h := coalesce(h, '{}'::jsonb);
  return (
    with bo as (
      select distinct on (upper(btrim(kode))) upper(btrim(kode)) k, btrim(nama_barang) n, coalesce(harga_jual, 0) hj from barang_order
       where coalesce(btrim(kode), '') <> '' and position('-' in kode) = 0 order by upper(btrim(kode)), id),
    g as (
      select x.tanggal t, to_char(x.tanggal, 'YYYY-MM') b,
             case when x.jenis ~* '^masuk\s*prod' then 'mp' when x.jenis ~* '^masuk' then 'ms' when x.jenis ~* '^keluar' then 'kl' end j,
             upper(btrim(x.kode)) k, btrim(x.nama_barang) n, upper(btrim(coalesce(x.warna, ''))) w, coalesce(x.qty, 0) q, coalesce(x.qty_rusak, 0) rs,
             btrim(regexp_replace(coalesce(x.sumber_tujuan, ''), '\s+', ' ', 'g')) st, left(btrim(coalesce(x.catatan, '')), 120) cat,
             coalesce(nullif(h ->> upper(btrim(x.kode)), '')::numeric, 0) hp
        from gudang_log x where x.tanggal >= p_dari and x.tanggal <= p_sampai and coalesce(btrim(x.kode), '') <> ''),
    ses as (
      select (s.waktu_ajuan at time zone 'Asia/Makassar')::date t, upper(btrim(s.kode)) k, btrim(s.nama_barang) n, upper(btrim(coalesce(s.warna, ''))) w,
             coalesce(s.selisih, 0) sel, left(btrim(regexp_replace(coalesce(s.alasan, ''), '\s+', ' ', 'g')), 160) al,
             public._buku_kat(s.alasan, (s.waktu_ajuan at time zone 'Asia/Makassar')::date) kat,
             coalesce(nullif(h ->> upper(btrim(s.kode)), '')::numeric, 0) hp
        from produksi_sesuai_log s
       where btrim(s.bagian) = 'Gudang' and btrim(s.status) = 'Disetujui' and s.waktu_keputusan is not null and coalesce(s.selisih, 0) <> 0
         and s.waktu_ajuan >= w1 and s.waktu_ajuan < w2 and coalesce(btrim(s.kode), '') <> ''),
    sx as (select * from ses where kat <> 'Penetapan stok awal'),
    tot as (
      select coalesce(sum(q) filter (where j = 'mp'), 0) mpq, coalesce(sum(q * hp) filter (where j = 'mp'), 0) mph,
             coalesce(sum(q) filter (where j = 'ms'), 0) msq, coalesce(sum(q * hp) filter (where j = 'ms'), 0) msh,
             coalesce(sum(q) filter (where j = 'kl'), 0) klq, coalesce(sum(q * hp) filter (where j = 'kl'), 0) klh,
             coalesce(sum(rs), 0) rsq, coalesce(sum(rs * hp), 0) rsh,
             coalesce(sum(q) filter (where hp = 0 and j is not null), 0) tq from g),
    rg as (select coalesce(sum(sel) filter (where sel < 0 and public._buku_rugi(kat)), 0) q, coalesce(sum(sel * hp) filter (where sel < 0 and public._buku_rugi(kat)), 0) v, coalesce(sum(sel * hp) filter (where sel < 0 and public._buku_tinjau(kat)), 0) tk, coalesce(sum(sel * hp) filter (where sel > 0 and public._buku_tinjau(kat)), 0) tl from sx),
    brg as (
      select u.k, coalesce(bo.n, (select max(n) from g where g.k = u.k), (select max(n) from sx where sx.k = u.k), u.k) n, coalesce(bo.hj, 0) hj,
             coalesce(nullif(h ->> u.k, '')::numeric, 0) hp,
             coalesce((select sum(q) from g where g.k = u.k and j = 'mp'), 0) mp, coalesce((select sum(q) from g where g.k = u.k and j = 'ms'), 0) ms,
             coalesce((select sum(rs) from g where g.k = u.k), 0) rs, coalesce((select sum(q) from g where g.k = u.k and j = 'kl'), 0) kl,
             coalesce((select sum(sel) from sx where sx.k = u.k and sel > 0), 0) sp, coalesce((select sum(sel) from sx where sx.k = u.k and sel < 0), 0) sm
        from (select k from g where j is not null union select k from sx) u left join bo on bo.k = u.k)
    select json_build_object('ok', true, 'dari', p_dari, 'sampai', p_sampai, 'hpp_per', hw, 'data_mulai', (select min(tanggal) from gudang_log),
      'kpi', (select json_build_array(
          json_build_object('l', 'Diterima dari produksi', 'v', mpq, 't', 'n', 'sl', 'Nilai HPP', 'sv', round(mph), 'st', 'r'),
          json_build_object('l', 'Diterima dari supplier', 'v', msq, 't', 'n', 'sl', 'Nilai HPP', 'sv', round(msh), 'st', 'r'),
          json_build_object('l', 'Dikirim keluar', 'v', klq, 't', 'n', 'sl', 'Nilai HPP', 'sv', round(klh), 'st', 'r'),
          json_build_object('l', 'Kerugian tercatat (nilai HPP)', 'v', round(rsh + abs((select v from rg))), 't', 'r', 'rugi', true,
                            'sl', 'Rusak/kurang saat diterima ' || public._gd_fmt(rsq) || ' pcs, penyesuaian rusak/hilang ' || public._gd_fmt(abs((select q from rg))) || ' pcs', 'sv', null, 'st', 't'),
          public._buku_kpi_selisih((select tk from rg), (select tl from rg))) from tot),
      'tabel', json_build_array(
        json_build_object('judul', 'Per bulan', 'ket', 'Jumlah dalam pcs. Nilai memakai HPP master saat ini.',
          'kol', json '[["Bulan","b"],["Dari produksi","N"],["Nilai HPP","R"],["Dari supplier","N"],["Nilai HPP","R"],["Rusak/kurang saat diterima","N"],["Dikirim keluar","N"],["Nilai HPP","R"]]',
          'baris', coalesce((select json_agg(json_build_array(b, mpq, round(mph), msq, round(msh), rsq, klq, round(klh)) order by b) from (
              select b, coalesce(sum(q) filter (where j = 'mp'), 0) mpq, coalesce(sum(q * hp) filter (where j = 'mp'), 0) mph,
                     coalesce(sum(q) filter (where j = 'ms'), 0) msq, coalesce(sum(q * hp) filter (where j = 'ms'), 0) msh, coalesce(sum(rs), 0) rsq,
                     coalesce(sum(q) filter (where j = 'kl'), 0) klq, coalesce(sum(q * hp) filter (where j = 'kl'), 0) klh from g where j is not null group by b) z), '[]'::json)),
        json_build_object('judul', 'Dikirim keluar per tujuan', 'ket', 'Nilai harga jual = jumlah dikali harga jual master, sebagai pembanding. Kiriman ke toko sendiri belum berarti terjual.',
          'kol', json '[["Tujuan","t"],["Pengiriman","N"],["Jumlah (pcs)","N"],["Nilai HPP","R"],["Nilai harga jual","R"]]',
          'baris', coalesce((select json_agg(json_build_array(st, n, q, round(v), round(vj)) order by q desc) from (
              select g.st, count(distinct g.t) n, sum(g.q) q, sum(g.q * g.hp) v, sum(g.q * coalesce(bo.hj, 0)) vj from g left join bo on bo.k = g.k where g.j = 'kl' group by g.st) z), '[]'::json)),
        json_build_object('judul', 'Per barang', 'cari', true, 'batas', 25,
          'kol', json '[["Kode","t"],["Nama barang","t"],["Harga jual","r"],["HPP","r"],["Dari produksi","N"],["Dari supplier","N"],["Rusak/kurang saat diterima","N"],["Dikirim keluar","N"],["Nilai HPP keluar","R"],["Selisih lebih","N"],["Selisih kurang","N"]]',
          'baris', coalesce((select json_agg(json_build_array(k, n, hj, hp, mp, ms, rs, kl, round(kl * hp), sp, sm) order by kl desc, k) from brg), '[]'::json)),
        json_build_object('judul', 'Barang rusak atau kurang saat diterima dari supplier', 'ket', 'Tidak masuk stok. Dinilai dengan HPP.',
          'kol', json '[["Tanggal","d"],["Kode","t"],["Nama barang","t"],["Dari","t"],["Rusak/kurang (pcs)","N"],["Nilai HPP","R"],["Catatan","t"]]',
          'baris', coalesce((select json_agg(json_build_array(t, k, n, st, rs, round(rs * hp), cat) order by t) from g where rs > 0), '[]'::json)),
        json_build_object('judul', 'Penyesuaian stok per alasan', 'ket', 'Penyesuaian yang sudah disetujui. Hanya alasan rusak atau hilang yang dihitung kerugian. Selisih hitung stok ditampilkan terpisah karena bisa berasal dari salah hitung atau stok awal yang kurang tepat.',
          'kol', json '[["Kelompok alasan","t"],["Baris","N"],["Lebih (pcs)","N"],["Nilai lebih","R"],["Kurang (pcs)","N"],["Nilai kurang","R"],["Perlakuan","t"]]',
          'baris', coalesce((select json_agg(json_build_array(kat, n, pq, round(ph), mq, round(mh), public._buku_perlakuan(kat)) order by kat) from (
              select kat, count(*) n, coalesce(sum(sel) filter (where sel > 0), 0) pq, coalesce(sum(sel * hp) filter (where sel > 0), 0) ph,
                     coalesce(sum(sel) filter (where sel < 0), 0) mq, coalesce(sum(sel * hp) filter (where sel < 0), 0) mh from sx group by kat) z), '[]'::json)),
        json_build_object('judul', 'Rincian penyesuaian stok', 'lipat', true,
          'kol', json '[["Tanggal","d"],["Kode","t"],["Nama barang","t"],["Warna","t"],["Kelompok","t"],["Alasan","t"],["Selisih","N"],["Nilai HPP","R"]]',
          'baris', coalesce((select json_agg(json_build_array(t, k, n, w, kat, al, sel, round(sel * hp)) order by t, k, w) from sx), '[]'::json))),
      'catatan', (select json_agg(c) from (
          select 'HPP memakai angka master per ' || to_char(hw at time zone 'Asia/Makassar', 'DD/MM/YYYY') || ', bukan HPP saat barang bergerak.' c
          union all select public._gd_fmt((select tq from tot)) || ' pcs bergerak tanpa HPP di master, jadi nilainya terhitung Rp 0.' where (select tq from tot) > 0
          union all select public._gd_fmt((select count(*) from ses where kat = 'Penetapan stok awal')) || ' baris penetapan stok awal bulan Oktober 2026 tidak dihitung sebagai selisih.' where exists (select 1 from ses where kat = 'Penetapan stok awal')
          union all select 'Selisih hitung stok bukan otomatis kerugian: bisa karena salah hitung, salah catat, atau stok awal yang kurang tepat.' where exists (select 1 from sx where public._buku_tinjau(kat))
          union all select 'Stok awal dan stok akhir per barang ada di aplikasi Gudang Utama, menu Riwayat, tombol unduh rekap.') z)));
end $function$;

-- ============================ PRODUKSI ============================
create or replace function public.buku_produksi(p_dari date, p_sampai date)
returns json language plpgsql stable security definer set search_path to 'public' as $function$
declare w1 timestamptz; w2 timestamptz; h jsonb; hw timestamptz; hb jsonb;
begin
  if not public._boleh_peran(array['kendali_bisnis']) then return json_build_object('ok', false, 'pesan', 'Akses ditolak.'); end if;
  if p_dari is null or p_sampai is null or p_sampai < p_dari or p_sampai - p_dari > 400 then return json_build_object('ok', false, 'pesan', 'Periode tidak valid (paling lama 13 bulan).'); end if;
  w1 := p_dari::timestamp at time zone 'Asia/Makassar'; w2 := (p_sampai + 1)::timestamp at time zone 'Asia/Makassar';
  select coalesce(data::jsonb -> 'hpp', '{}'::jsonb), dibuat into h, hw from hasil_hitung where kunci = 'hpp';
  h := coalesce(h, '{}'::jsonb);
  select coalesce(data::jsonb -> 'harga', '[]'::jsonb) into hb from hasil_hitung where kunci = 'md:hbb';
  hb := coalesce(hb, '[]'::jsonb);
  return (
    with bo as (
      select distinct on (upper(btrim(kode))) upper(btrim(kode)) k, btrim(nama_barang) n, coalesce(harga_jual, 0) hj from barang_order
       where coalesce(btrim(kode), '') <> '' and position('-' in kode) = 0 order by upper(btrim(kode)), id),
    pl as (
      select p.tanggal t, to_char(p.tanggal, 'YYYY-MM') b, upper(btrim(p.kode)) k, btrim(p.nama) n, coalesce(p.qty, 0) q,
             coalesce(nullif(h ->> upper(btrim(p.kode)), '')::numeric, 0) hp
        from produksi_log p where p.tanggal >= p_dari and p.tanggal <= p_sampai and coalesce(btrim(p.kode), '') <> ''),
    -- harga satuan botol & stiker: rata-rata pembelian yang ada harganya; kalau belum ada, harga terakhir di master harga bahan
    hk as (
      select nm, max(v) v from (
        select lower(btrim(nama)) nm, sum(harga_total) / nullif(sum(qty), 0) v from bahan_masuk where coalesce(harga_total, 0) > 0 and coalesce(qty, 0) > 0 group by 1
        union all
        select lower(btrim(e ->> 'n')), nullif(e ->> 'hp', '')::numeric from jsonb_array_elements(hb) e
         where not exists (select 1 from bahan_masuk m where lower(btrim(m.nama)) = lower(btrim(e ->> 'n')) and coalesce(m.harga_total, 0) > 0 and coalesce(m.qty, 0) > 0)
        union all
        select lower(btrim(x.nama)), sum(x.total) / nullif(sum(x.qty), 0) from harga_beli_log x
         where btrim(x.kelompok) = 'Botol & stiker' and coalesce(x.total, 0) > 0 and coalesce(x.qty, 0) > 0
           and not exists (select 1 from bahan_masuk m where lower(btrim(m.nama)) = lower(btrim(x.nama)) and coalesce(m.harga_total, 0) > 0 and coalesce(m.qty, 0) > 0)
         group by 1) z
       where v > 0 group by nm),
    km as (select m.tanggal t, to_char(m.tanggal, 'YYYY-MM') b, btrim(m.jenis) j, btrim(m.nama) n, coalesce(m.qty, 0) q, coalesce(m.harga_total, 0) v
             from bahan_masuk m where m.tanggal >= p_dari and m.tanggal <= p_sampai),
    kp as (select l.tanggal t, to_char(l.tanggal, 'YYYY-MM') b, btrim(l.jenis) j, btrim(l.nama) n, coalesce(l.qty, 0) q,
                  coalesce((select v from hk where hk.nm = lower(btrim(l.nama))), 0) hp
             from bahan_log l where l.tanggal >= p_dari and l.tanggal <= p_sampai),
    kr as (select r.tanggal t, to_char(r.tanggal, 'YYYY-MM') b, btrim(r.jenis) j, btrim(r.nama) n, coalesce(r.qty, 0) q, left(btrim(coalesce(r.catatan, '')), 120) cat,
                  coalesce((select v from hk where hk.nm = lower(btrim(r.nama))), 0) hp
             from bahan_rusak r where r.tanggal >= p_dari and r.tanggal <= p_sampai),
    ses as (
      select (s.waktu_ajuan at time zone 'Asia/Makassar')::date t, btrim(s.bagian) bg, upper(btrim(s.kode)) k, btrim(s.nama_barang) n, upper(btrim(coalesce(s.warna, ''))) w,
             coalesce(s.selisih, 0) sel, left(btrim(regexp_replace(coalesce(s.alasan, ''), '\s+', ' ', 'g')), 160) al,
             public._buku_kat(s.alasan, (s.waktu_ajuan at time zone 'Asia/Makassar')::date) kat,
             case when btrim(s.bagian) = 'Produksi' then coalesce(nullif(h ->> upper(btrim(s.kode)), '')::numeric, 0)
                  else coalesce((select v from hk where hk.nm = lower(btrim(s.nama_barang))), 0) end hp
        from produksi_sesuai_log s
       where btrim(s.bagian) in ('Produksi', 'Botol', 'Stiker') and btrim(s.status) = 'Disetujui' and s.waktu_keputusan is not null and coalesce(s.selisih, 0) <> 0
         and s.waktu_ajuan >= w1 and s.waktu_ajuan < w2),
    sx as (select * from ses where kat <> 'Penetapan stok awal'),
    rg as (select coalesce(sum(sel) filter (where sel < 0 and public._buku_rugi(kat)), 0) q, coalesce(sum(sel * hp) filter (where sel < 0 and public._buku_rugi(kat)), 0) v, coalesce(sum(sel * hp) filter (where sel < 0 and public._buku_tinjau(kat)), 0) tk, coalesce(sum(sel * hp) filter (where sel > 0 and public._buku_tinjau(kat)), 0) tl from sx),
    tp as (select coalesce(sum(q), 0) q, coalesce(sum(q * hp), 0) vh, coalesce(sum(q * coalesce(bo.hj, 0)), 0) vj, coalesce(sum(q) filter (where hp = 0), 0) tq from pl left join bo on bo.k = pl.k),
    kem as (
      select u.j, u.n, coalesce((select v from hk where hk.nm = lower(u.n)), 0) hp,
             coalesce((select sum(q) from km where km.n = u.n and km.j = u.j), 0) mq, coalesce((select sum(v) from km where km.n = u.n and km.j = u.j), 0) mv,
             coalesce((select sum(q) from kp where kp.n = u.n and kp.j = u.j), 0) pq, coalesce((select sum(q) from kr where kr.n = u.n and kr.j = u.j), 0) rq
        from (select j, n from km union select j, n from kp union select j, n from kr) u)
    select json_build_object('ok', true, 'dari', p_dari, 'sampai', p_sampai, 'hpp_per', hw, 'data_mulai', (select min(tanggal) from produksi_log),
      'kpi', json_build_array(
          json_build_object('l', 'Hasil produksi', 'v', (select q from tp), 't', 'n', 'sl', 'Nilai HPP', 'sv', (select round(vh) from tp), 'st', 'r'),
          json_build_object('l', 'Nilai hasil produksi di harga jual', 'v', (select round(vj) from tp), 't', 'r', 'sl', 'Harga jual master dikali jumlah', 'sv', null, 'st', 't'),
          json_build_object('l', 'Botol & stiker dibeli', 'v', (select coalesce(round(sum(v)), 0) from km), 't', 'r', 'sl', 'Jumlah masuk', 'sv', (select coalesce(sum(q), 0) from km), 'st', 'n'),
          json_build_object('l', 'Botol & stiker terpakai', 'v', (select coalesce(round(sum(q * hp)), 0) from kp), 't', 'r', 'sl', 'Jumlah terpakai', 'sv', (select coalesce(sum(q), 0) from kp), 'st', 'n'),
          json_build_object('l', 'Kerugian tercatat', 'v', (select coalesce(round(sum(q * hp)), 0) from kr) + abs((select round(v) from rg)), 't', 'r', 'rugi', true,
                            'sl', 'Botol/stiker rusak ' || public._gd_fmt((select coalesce(sum(q), 0) from kr)) || ' pcs, penyesuaian rusak/hilang ' || public._gd_fmt(abs((select q from rg))) || ' pcs', 'sv', null, 'st', 't'),
          public._buku_kpi_selisih((select tk from rg), (select tl from rg))),
      'tabel', json_build_array(
        json_build_object('judul', 'Per bulan',
          'kol', json '[["Bulan","b"],["Hasil produksi (pcs)","N"],["Nilai HPP","R"],["Nilai di harga jual","R"],["Botol & stiker dibeli","R"],["Botol & stiker terpakai","R"],["Botol & stiker rusak","R"]]',
          'baris', coalesce((select json_agg(json_build_array(b.b,
                coalesce((select sum(q) from pl where pl.b = b.b), 0), coalesce((select round(sum(q * hp)) from pl where pl.b = b.b), 0),
                coalesce((select round(sum(pl.q * coalesce(bo.hj, 0))) from pl left join bo on bo.k = pl.k where pl.b = b.b), 0),
                coalesce((select round(sum(v)) from km where km.b = b.b), 0), coalesce((select round(sum(q * hp)) from kp where kp.b = b.b), 0),
                coalesce((select round(sum(q * hp)) from kr where kr.b = b.b), 0)) order by b.b)
              from (select b from pl union select b from km union select b from kp union select b from kr) b), '[]'::json)),
        json_build_object('judul', 'Hasil produksi per barang', 'cari', true, 'batas', 25, 'ket', 'Barang jadi yang dilaporkan staf produksi dan dikirim ke gudang.',
          'kol', json '[["Kode","t"],["Nama barang","t"],["Harga jual","r"],["HPP","r"],["Diproduksi (pcs)","N"],["Nilai HPP","R"],["Nilai di harga jual","R"]]',
          'baris', coalesce((select json_agg(json_build_array(k, n, hj, hp, q, round(q * hp), round(q * hj)) order by q desc, k) from (
              select pl.k, coalesce(bo.n, max(pl.n)) n, coalesce(bo.hj, 0) hj, max(pl.hp) hp, sum(pl.q) q from pl left join bo on bo.k = pl.k group by pl.k, bo.n, bo.hj) z), '[]'::json)),
        json_build_object('judul', 'Botol & stiker', 'cari', true, 'batas', 25, 'ket', 'Harga satuan = rata-rata pembelian yang sudah ada harganya. Nilai terpakai dan rusak = jumlah dikali harga satuan.',
          'kol', json '[["Jenis","t"],["Nama","t"],["Harga satuan","r"],["Masuk","N"],["Nilai beli","R"],["Terpakai","N"],["Nilai terpakai","R"],["Rusak","N"],["Nilai rusak","R"]]',
          'baris', coalesce((select json_agg(json_build_array(j, n, round(hp), mq, round(mv), pq, round(pq * hp), rq, round(rq * hp)) order by j, pq desc, n) from kem), '[]'::json)),
        json_build_object('judul', 'Botol & stiker rusak', 'lipat', true,
          'kol', json '[["Tanggal","d"],["Jenis","t"],["Nama","t"],["Rusak","N"],["Nilai","R"],["Catatan","t"]]',
          'baris', coalesce((select json_agg(json_build_array(t, j, n, q, round(q * hp), cat) order by t, n) from kr), '[]'::json)),
        json_build_object('judul', 'Penyesuaian stok per alasan', 'ket', 'Stok produksi, botol, dan stiker. Hanya alasan rusak atau hilang yang dihitung kerugian. Selisih hitung stok ditampilkan terpisah karena bisa berasal dari salah hitung atau stok awal yang kurang tepat.',
          'kol', json '[["Bagian","t"],["Kelompok alasan","t"],["Baris","N"],["Lebih","N"],["Nilai lebih","R"],["Kurang","N"],["Nilai kurang","R"],["Perlakuan","t"]]',
          'baris', coalesce((select json_agg(json_build_array(bg, kat, n, pq, round(ph), mq, round(mh), public._buku_perlakuan(kat)) order by bg, kat) from (
              select bg, kat, count(*) n, coalesce(sum(sel) filter (where sel > 0), 0) pq, coalesce(sum(sel * hp) filter (where sel > 0), 0) ph,
                     coalesce(sum(sel) filter (where sel < 0), 0) mq, coalesce(sum(sel * hp) filter (where sel < 0), 0) mh from sx group by bg, kat) z), '[]'::json)),
        json_build_object('judul', 'Rincian penyesuaian stok', 'lipat', true,
          'kol', json '[["Tanggal","d"],["Bagian","t"],["Kode","t"],["Nama","t"],["Warna","t"],["Kelompok","t"],["Alasan","t"],["Selisih","N"],["Nilai","R"]]',
          'baris', coalesce((select json_agg(json_build_array(t, bg, k, n, w, kat, al, sel, round(sel * hp)) order by t, bg, k) from sx), '[]'::json))),
      'catatan', (select json_agg(c) from (
          select 'HPP barang jadi memakai angka master per ' || to_char(hw at time zone 'Asia/Makassar', 'DD/MM/YYYY') || '.' c
          union all select public._gd_fmt((select tq from tp)) || ' pcs hasil produksi belum punya HPP di master, jadi nilainya terhitung Rp 0.' where (select tq from tp) > 0
          union all select public._gd_fmt((select count(*) from kem where hp = 0 and (pq > 0 or rq > 0))) || ' jenis botol/stiker (' || public._gd_fmt((select sum(pq + rq) from kem where hp = 0)) || ' pcs terpakai atau rusak) belum punya harga beli di sistem, jadi nilainya terhitung Rp 0. Nilai terpakai yang sebenarnya lebih besar dari angka di atas.' where exists (select 1 from kem where hp = 0 and (pq > 0 or rq > 0))
          union all select 'Selisih hitung stok bukan otomatis kerugian: bisa karena salah hitung, salah catat, atau stok awal yang kurang tepat.' where exists (select 1 from sx where public._buku_tinjau(kat))
          union all select public._gd_fmt((select count(*) from ses where kat = 'Penetapan stok awal')) || ' baris penetapan stok awal tidak dihitung sebagai selisih.' where exists (select 1 from ses where kat = 'Penetapan stok awal')) z)));
end $function$;

-- ============================ BAHAN BAKU ============================
create or replace function public.buku_bahan(p_dari date, p_sampai date)
returns json language plpgsql stable security definer set search_path to 'public' as $function$
declare w1 timestamptz; w2 timestamptz; hb jsonb;
begin
  if not public._boleh_peran(array['kendali_bisnis']) then return json_build_object('ok', false, 'pesan', 'Akses ditolak.'); end if;
  if p_dari is null or p_sampai is null or p_sampai < p_dari or p_sampai - p_dari > 400 then return json_build_object('ok', false, 'pesan', 'Periode tidak valid (paling lama 13 bulan).'); end if;
  w1 := p_dari::timestamp at time zone 'Asia/Makassar'; w2 := (p_sampai + 1)::timestamp at time zone 'Asia/Makassar';
  select coalesce(data::jsonb -> 'harga', '[]'::jsonb) into hb from hasil_hitung where kunci = 'md:hbb';
  hb := coalesce(hb, '[]'::jsonb);
  return (
    with bb as (select distinct on (upper(btrim(kode))) upper(btrim(kode)) k, btrim(nama_bahan) n, btrim(satuan) s, btrim(coalesce(kelompok, '')) kel from bahan_baku where coalesce(btrim(kode), '') <> '' order by upper(btrim(kode)), id),
    -- harga per satuan: rata-rata pembelian yang sudah sampai dan ada harganya; kalau belum ada, harga terakhir di master harga bahan
    hg as (
      select k, max(v) v from (
        select upper(btrim(kode)) k, sum(harga_total) / nullif(sum(qty_diterima), 0) v from bahan_baku_beli
         where btrim(status) = 'Sampai' and coalesce(harga_total, 0) > 0 and coalesce(qty_diterima, 0) > 0 group by 1
        union all
        select upper(btrim(e ->> 'k')), nullif(e ->> 'hp', '')::numeric from jsonb_array_elements(hb) e
         where not exists (select 1 from bahan_baku_beli x where upper(btrim(x.kode)) = upper(btrim(e ->> 'k')) and btrim(x.status) = 'Sampai' and coalesce(x.harga_total, 0) > 0 and coalesce(x.qty_diterima, 0) > 0)
        union all
        select upper(btrim(y.kode)), sum(y.total) / nullif(sum(y.qty), 0) from harga_beli_log y
         where btrim(y.kelompok) = 'Bahan baku' and coalesce(y.total, 0) > 0 and coalesce(y.qty, 0) > 0 and coalesce(btrim(y.kode), '') <> ''
           and not exists (select 1 from bahan_baku_beli x where upper(btrim(x.kode)) = upper(btrim(y.kode)) and btrim(x.status) = 'Sampai' and coalesce(x.harga_total, 0) > 0 and coalesce(x.qty_diterima, 0) > 0)
         group by 1) z
       where v > 0 and coalesce(k, '') <> '' group by k),
    bl as (select x.tanggal_sampai t, to_char(x.tanggal_sampai, 'YYYY-MM') b, upper(btrim(x.kode)) k, btrim(x.nama_bahan) n, coalesce(x.qty_diterima, 0) q, coalesce(x.harga_total, 0) v,
                  btrim(coalesce(x.supplier, '')) sup, x.no
             from bahan_baku_beli x where btrim(x.status) = 'Sampai' and x.tanggal_sampai >= p_dari and x.tanggal_sampai <= p_sampai),
    lg as (select l.tanggal t, to_char(l.tanggal, 'YYYY-MM') b, btrim(l.jenis) j, upper(btrim(l.kode)) k, btrim(l.nama_bahan) n, coalesce(l.qty, 0) q, btrim(coalesce(l.satuan, '')) s,
                  left(btrim(coalesce(l.catatan, '')), 120) cat, coalesce((select v from hg where hg.k = upper(btrim(l.kode))), 0) hp
             from bahan_baku_log l where l.tanggal >= p_dari and l.tanggal <= p_sampai and coalesce(btrim(l.kode), '') <> ''),
    bj as (select j.tanggal t, to_char(j.tanggal, 'YYYY-MM') b, upper(btrim(j.kode)) k, btrim(j.nama_bahan_jadi) n, btrim(coalesce(j.kelompok, '')) kel, coalesce(j.qty, 0) q,
                  btrim(coalesce(j.satuan, '')) s, coalesce(j.kali_produksi, 0) kali
             from bahan_jadi_log j where j.tanggal >= p_dari and j.tanggal <= p_sampai),
    ses as (
      select (s.waktu_ajuan at time zone 'Asia/Makassar')::date t, upper(btrim(s.kode)) k, btrim(s.nama_barang) n,
             coalesce(s.selisih, 0) sel, left(btrim(regexp_replace(coalesce(s.alasan, ''), '\s+', ' ', 'g')), 160) al,
             public._buku_kat(s.alasan, (s.waktu_ajuan at time zone 'Asia/Makassar')::date) kat,
             coalesce((select v from hg where hg.k = upper(btrim(s.kode))), 0) hp
        from produksi_sesuai_log s
       where btrim(s.bagian) = 'Bahan Baku' and btrim(s.status) = 'Disetujui' and s.waktu_keputusan is not null and coalesce(s.selisih, 0) <> 0
         and s.waktu_ajuan >= w1 and s.waktu_ajuan < w2),
    sx as (select * from ses where kat <> 'Penetapan stok awal'),
    rg as (select coalesce(sum(sel * hp) filter (where sel < 0 and public._buku_rugi(kat)), 0) v, count(*) filter (where sel < 0 and public._buku_rugi(kat)) n, coalesce(sum(sel * hp) filter (where sel < 0 and public._buku_tinjau(kat)), 0) tk, coalesce(sum(sel * hp) filter (where sel > 0 and public._buku_tinjau(kat)), 0) tl from sx),
    brg as (
      select u.k, coalesce(bb.n, (select max(n) from lg where lg.k = u.k), (select max(n) from bl where bl.k = u.k), u.k) n, coalesce(bb.s, '') s, coalesce(bb.kel, '') kel,
             coalesce((select v from hg where hg.k = u.k), 0) hp,
             coalesce((select sum(q) from bl where bl.k = u.k), 0) bq, coalesce((select sum(v) from bl where bl.k = u.k), 0) bv,
             coalesce((select sum(q) from lg where lg.k = u.k and j = 'Dibuat'), 0) dq,
             coalesce((select sum(q) from lg where lg.k = u.k and j = 'Terpakai'), 0) pq, coalesce((select sum(q) from lg where lg.k = u.k and j = 'Rusak'), 0) rq,
             coalesce((select sum(sel) from sx where sx.k = u.k), 0) sel
        from (select k from bl union select k from lg union select k from sx) u left join bb on bb.k = u.k)
    select json_build_object('ok', true, 'dari', p_dari, 'sampai', p_sampai, 'data_mulai', (select min(tanggal) from bahan_baku_log),
      'kpi', json_build_array(
          json_build_object('l', 'Pembelian bahan baku (sudah sampai)', 'v', (select coalesce(round(sum(v)), 0) from bl), 't', 'r', 'sl', 'Jumlah pembelian', 'sv', (select count(*) from bl), 'st', 'n'),
          json_build_object('l', 'Nilai bahan terpakai', 'v', (select coalesce(round(sum(q * hp)), 0) from lg where j = 'Terpakai'), 't', 'r', 'sl', 'Jumlah dikali harga beli rata-rata', 'sv', null, 'st', 't'),
          json_build_object('l', 'Bahan jadi dibuat (kg/liter)', 'v', (select coalesce(round(sum(q)), 0) from bj), 't', 'n', 'satuan', '', 'sl', 'Kali produksi', 'sv', (select coalesce(sum(kali), 0) from bj), 'st', 'n'),
          json_build_object('l', 'Kerugian tercatat', 'v', (select coalesce(round(sum(q * hp)), 0) from lg where j = 'Rusak') + abs((select round(v) from rg)), 't', 'r', 'rugi', true,
                            'sl', 'Rusak/tumpah ' || public._gd_fmt((select count(*) from lg where j = 'Rusak')) || ' catatan, penyesuaian rusak/hilang ' || public._gd_fmt((select n from rg)) || ' baris', 'sv', null, 'st', 't'),
          public._buku_kpi_selisih((select tk from rg), (select tl from rg))),
      'tabel', json_build_array(
        json_build_object('judul', 'Per bulan', 'ket', 'Bahan jadi dalam satuan aslinya (kg atau liter) dijumlah apa adanya.',
          'kol', json '[["Bulan","b"],["Pembelian (sampai)","R"],["Nilai terpakai","R"],["Nilai rusak","R"],["Bahan jadi dibuat (kg/liter)","N"],["Kali produksi","N"]]',
          'baris', coalesce((select json_agg(json_build_array(b.b,
                coalesce((select round(sum(v)) from bl where bl.b = b.b), 0), coalesce((select round(sum(q * hp)) from lg where lg.b = b.b and j = 'Terpakai'), 0),
                coalesce((select round(sum(q * hp)) from lg where lg.b = b.b and j = 'Rusak'), 0),
                coalesce((select sum(q) from bj where bj.b = b.b), 0), coalesce((select sum(kali) from bj where bj.b = b.b), 0)) order by b.b)
              from (select b from bl union select b from lg union select b from bj) b), '[]'::json)),
        json_build_object('judul', 'Per bahan baku', 'cari', true, 'batas', 25, 'ket', 'Harga satuan = rata-rata pembelian yang sudah sampai dan ada harganya. Bahan yang dibuat sendiri (pigment campuran) tidak punya harga beli.',
          'kol', json '[["Kode","t"],["Nama bahan","t"],["Satuan","t"],["Harga satuan","r"],["Dibeli","N"],["Nilai beli","R"],["Dibuat sendiri","N"],["Terpakai","N"],["Nilai terpakai","R"],["Rusak","N"],["Nilai rusak","R"],["Selisih stok","N"]]',
          'baris', coalesce((select json_agg(json_build_array(k, n, s, round(hp), bq, round(bv), dq, pq, round(pq * hp), rq, round(rq * hp), sel) order by pq * hp desc, k) from brg), '[]'::json)),
        json_build_object('judul', 'Bahan jadi yang dibuat', 'ket', 'Cat dasar dan bahan siap kemas hasil olahan staf bahan baku.',
          'kol', json '[["Kode","t"],["Nama bahan jadi","t"],["Kelompok","t"],["Satuan","t"],["Kali produksi","N"],["Jumlah dibuat","N"]]',
          'baris', coalesce((select json_agg(json_build_array(k, n, kel, s, kali, q) order by q desc, k) from (
              select k, max(n) n, max(kel) kel, s, sum(kali) kali, sum(q) q from bj group by k, s) z), '[]'::json)),
        json_build_object('judul', 'Pembelian yang sampai', 'lipat', true,
          'kol', json '[["Tanggal sampai","d"],["No","t"],["Kode","t"],["Nama bahan","t"],["Supplier","t"],["Diterima","N"],["Harga total","R"]]',
          'baris', coalesce((select json_agg(json_build_array(t, no, k, n, sup, q, round(v)) order by t, no) from bl), '[]'::json)),
        json_build_object('judul', 'Bahan rusak atau tumpah',
          'kol', json '[["Tanggal","d"],["Kode","t"],["Nama bahan","t"],["Jumlah","N"],["Satuan","t"],["Nilai","R"],["Catatan","t"]]',
          'baris', coalesce((select json_agg(json_build_array(t, k, n, q, s, round(q * hp), cat) order by t, k) from lg where j = 'Rusak'), '[]'::json)),
        json_build_object('judul', 'Penyesuaian stok per alasan', 'ket', 'Hanya alasan rusak atau hilang yang dihitung kerugian. Selisih hitung stok ditampilkan terpisah karena bisa berasal dari salah hitung atau stok awal yang kurang tepat.',
          'kol', json '[["Kelompok alasan","t"],["Baris","N"],["Nilai lebih","R"],["Nilai kurang","R"],["Perlakuan","t"]]',
          'baris', coalesce((select json_agg(json_build_array(kat, n, round(ph), round(mh), public._buku_perlakuan(kat)) order by kat) from (
              select kat, count(*) n, coalesce(sum(sel * hp) filter (where sel > 0), 0) ph, coalesce(sum(sel * hp) filter (where sel < 0), 0) mh from sx group by kat) z), '[]'::json)),
        json_build_object('judul', 'Rincian penyesuaian stok', 'lipat', true,
          'kol', json '[["Tanggal","d"],["Kode","t"],["Nama bahan","t"],["Kelompok","t"],["Alasan","t"],["Selisih","N"],["Nilai","R"]]',
          'baris', coalesce((select json_agg(json_build_array(t, k, n, kat, al, sel, round(sel * hp)) order by t, k) from sx), '[]'::json))),
      'catatan', (select json_agg(c) from (
          select 'Nilai terpakai, rusak, dan selisih memakai harga beli rata-rata, bukan harga saat bahan dipakai.' c
          union all select public._gd_fmt((select count(*) from brg where hp = 0 and (pq > 0 or rq > 0))) || ' dari ' || public._gd_fmt((select count(*) from brg where pq > 0 or rq > 0)) || ' bahan yang terpakai atau rusak belum punya harga beli di sistem (belum pernah dibeli sejak sistem dipakai, atau dibuat sendiri), jadi nilainya terhitung Rp 0. Nilai terpakai yang sebenarnya lebih besar dari angka di atas.' where exists (select 1 from brg where hp = 0 and (pq > 0 or rq > 0))
          union all select 'Selisih hitung stok bukan otomatis kerugian: bisa karena salah hitung, salah catat, atau stok awal yang kurang tepat.' where exists (select 1 from sx where public._buku_tinjau(kat))
          union all select public._gd_fmt((select count(*) from bl where v = 0)) || ' pembelian yang sudah sampai belum diisi harganya.' where exists (select 1 from bl where v = 0)
          union all select public._gd_fmt((select count(*) from ses where kat = 'Penetapan stok awal')) || ' baris penetapan stok awal tidak dihitung sebagai selisih.' where exists (select 1 from ses where kat = 'Penetapan stok awal')) z)));
end $function$;

-- ============================ CONSIGNMENT ============================
create or replace function public.buku_toko(p_dari date, p_sampai date)
returns json language plpgsql stable security definer set search_path to 'public' as $function$
declare w1 timestamptz; w2 timestamptz; h jsonb; hw timestamptz; tk text[] := array['Consignment Medan', 'Consignment Sidoarjo', 'Consignment Renon'];
begin
  if not public._boleh_peran(array['kendali_bisnis']) then return json_build_object('ok', false, 'pesan', 'Akses ditolak.'); end if;
  if p_dari is null or p_sampai is null or p_sampai < p_dari or p_sampai - p_dari > 400 then return json_build_object('ok', false, 'pesan', 'Periode tidak valid (paling lama 13 bulan).'); end if;
  w1 := p_dari::timestamp at time zone 'Asia/Makassar'; w2 := (p_sampai + 1)::timestamp at time zone 'Asia/Makassar';
  select coalesce(data::jsonb -> 'hpp', '{}'::jsonb), dibuat into h, hw from hasil_hitung where kunci = 'hpp';
  h := coalesce(h, '{}'::jsonb);
  return (
    with bo as (
      select distinct on (upper(btrim(kode))) upper(btrim(kode)) k, btrim(nama_barang) n, coalesce(harga_jual, 0) hj from barang_order
       where coalesce(btrim(kode), '') <> '' and position('-' in kode) = 0 order by upper(btrim(kode)), id),
    kr as (
      select btrim(regexp_replace(g.sumber_tujuan, '\s+', ' ', 'g')) toko, to_char(g.tanggal, 'YYYY-MM') b, upper(btrim(g.kode)) k, btrim(g.nama_barang) n, coalesce(g.qty, 0) q,
             coalesce(nullif(h ->> upper(btrim(g.kode)), '')::numeric, 0) hp
        from gudang_log g where g.jenis ~* '^keluar' and btrim(regexp_replace(coalesce(g.sumber_tujuan, ''), '\s+', ' ', 'g')) = any (tk) and g.tanggal >= p_dari and g.tanggal <= p_sampai),
    jl as (
      select btrim(j.toko) toko, to_char(j.tanggal, 'YYYY-MM') b, coalesce(nullif(btrim(j.saluran), ''), 'Tidak diisi') sal, upper(btrim(j.kode)) k, btrim(j.nama_barang) n,
             coalesce(j.qty_terjual, 0) q, coalesce(j.total, 0) v, coalesce(nullif(h ->> upper(btrim(j.kode)), '')::numeric, 0) hp
        from toko_jual_log j where btrim(j.toko) = any (tk) and j.tanggal >= p_dari and j.tanggal <= p_sampai),
    rt as (
      select r.tanggal t, btrim(r.toko) toko, to_char(r.tanggal, 'YYYY-MM') b, upper(btrim(r.kode)) k, btrim(r.nama_barang) n, coalesce(r.qty, 0) q, coalesce(r.nilai, 0) v,
             btrim(coalesce(r.kondisi, '')) kon, left(btrim(coalesce(r.catatan, '')), 120) cat, coalesce(nullif(h ->> upper(btrim(r.kode)), '')::numeric, 0) hp
        from toko_retur_log r where btrim(r.toko) = any (tk) and r.tanggal >= p_dari and r.tanggal <= p_sampai),
    bya as (select btrim(x.toko) toko, to_char(x.tanggal, 'YYYY-MM') b, x.tanggal t, btrim(coalesce(x.keterangan, '')) ket, coalesce(x.nominal, 0) v
             from toko_biaya_log x where btrim(x.toko) = any (tk) and x.tanggal >= p_dari and x.tanggal <= p_sampai),
    ses as (
      select (s.waktu_ajuan at time zone 'Asia/Makassar')::date t, btrim(s.toko) toko, upper(btrim(s.kode)) k, btrim(s.nama_barang) n, upper(btrim(coalesce(s.warna, ''))) w,
             coalesce(s.selisih, 0) sel, left(btrim(regexp_replace(coalesce(s.alasan, ''), '\s+', ' ', 'g')), 160) al,
             -- Toko yang stok awalnya di sistem hanya perkiraan sementara (toko_stok_awal: "sementara ... menunggu hitung"):
             -- hitung stok pertamanya adalah penetapan stok awal yang sebenarnya, bukan selisih.
             case when exists (select 1 from toko_stok_awal a where btrim(a.toko) = btrim(s.toko) and a.keterangan ~* 'sementara|menunggu hit')
                   and (s.waktu_ajuan at time zone 'Asia/Makassar')::date = (select min((z.waktu_ajuan at time zone 'Asia/Makassar')::date) from toko_sesuai_log z
                                                                              where btrim(z.toko) = btrim(s.toko) and btrim(z.status) = 'Disetujui' and z.waktu_keputusan is not null)
                  then 'Penetapan stok awal'
                  else public._buku_kat(s.alasan, (s.waktu_ajuan at time zone 'Asia/Makassar')::date) end kat,
             coalesce(nullif(h ->> upper(btrim(s.kode)), '')::numeric, 0) hp
        from toko_sesuai_log s
       where btrim(s.toko) = any (tk) and btrim(s.status) = 'Disetujui' and s.waktu_keputusan is not null and coalesce(s.selisih, 0) <> 0
         and s.waktu_ajuan >= w1 and s.waktu_ajuan < w2),
    sx as (select * from ses where kat <> 'Penetapan stok awal'),
    pt as (
      select t.toko,
             coalesce((select sum(q) from kr where kr.toko = t.toko), 0) kq, coalesce((select sum(q * hp) from kr where kr.toko = t.toko), 0) kh,
             coalesce((select sum(q) from jl where jl.toko = t.toko), 0) jq, coalesce((select sum(v) from jl where jl.toko = t.toko), 0) jv,
             coalesce((select sum(q * hp) from jl where jl.toko = t.toko), 0) jh, coalesce((select sum(q) from jl where jl.toko = t.toko and hp = 0), 0) tq,
             coalesce((select sum(q) from rt where rt.toko = t.toko), 0) rq, coalesce((select sum(v) from rt where rt.toko = t.toko), 0) rv,
             coalesce((select sum(q * hp) from rt where rt.toko = t.toko and kon !~* 'layak'), 0) rrh,
             coalesce((select sum(sel) from sx where sx.toko = t.toko and sel < 0 and public._buku_rugi(kat)), 0) gq,
             coalesce((select sum(sel * hp) from sx where sx.toko = t.toko and sel < 0 and public._buku_rugi(kat)), 0) gh,
             coalesce((select sum(sel) from sx where sx.toko = t.toko and sel < 0 and public._buku_tinjau(kat)), 0) sq,
             coalesce((select sum(sel * hp) from sx where sx.toko = t.toko and sel < 0 and public._buku_tinjau(kat)), 0) sh,
             coalesce((select sum(sel * hp) from sx where sx.toko = t.toko and sel > 0 and public._buku_tinjau(kat)), 0) lh,
             coalesce((select sum(v) from bya where bya.toko = t.toko), 0) bv
        from unnest(tk) t(toko))
    select json_build_object('ok', true, 'dari', p_dari, 'sampai', p_sampai, 'hpp_per', hw, 'data_mulai', (select min(tanggal) from toko_jual_log where btrim(toko) = any (tk)),
      'kpi', (select json_build_array(
          json_build_object('l', 'Kiriman dari Gudang Utama', 'v', sum(kq), 't', 'n', 'sl', 'Nilai HPP', 'sv', round(sum(kh)), 'st', 'r'),
          json_build_object('l', 'Terjual', 'v', sum(jq), 't', 'n', 'sl', 'Nilai jual', 'sv', round(sum(jv)), 'st', 'r'),
          json_build_object('l', 'HPP barang terjual', 'v', round(sum(jh)), 't', 'r', 'sl', 'Laba kotor', 'sv', round(sum(jv) - sum(jh)), 'st', 'r'),
          json_build_object('l', 'Retur', 'v', sum(rq), 't', 'n', 'sl', 'Nilai', 'sv', round(sum(rv)), 'st', 'r'),
          json_build_object('l', 'Kerugian tercatat (nilai HPP)', 'v', round(abs(sum(gh)) + sum(rrh)), 't', 'r', 'rugi', true,
                            'sl', 'Retur tidak layak jual dan penyesuaian rusak/hilang ' || public._gd_fmt(abs(sum(gq))) || ' pcs', 'sv', null, 'st', 't'),
          public._buku_kpi_selisih(sum(sh), sum(lh))) from pt),
      'tabel', json_build_array(
        json_build_object('judul', 'Per toko', 'ket', 'Laba kotor = nilai jual dikurangi HPP. Belum dikurangi potongan marketplace dan bagian toko consignment.',
          'kol', json '[["Toko","t"],["Kiriman (pcs)","N"],["Nilai HPP kiriman","R"],["Terjual (pcs)","N"],["Nilai jual","R"],["HPP terjual","R"],["Laba kotor","R"],["Retur (pcs)","N"],["Selisih kurang (pcs)","N"],["Nilai selisih kurang","R"],["Nilai selisih lebih","R"],["Biaya toko","R"]]',
          'baris', (select json_agg(json_build_array(toko, kq, round(kh), jq, round(jv), round(jh), round(jv - jh), rq, sq, round(sh), round(lh), round(bv)) order by toko) from pt)),
        json_build_object('judul', 'Per bulan per toko',
          'kol', json '[["Bulan","b"],["Toko","t"],["Kiriman (pcs)","N"],["Terjual (pcs)","N"],["Nilai jual","R"],["HPP terjual","R"],["Laba kotor","R"],["Retur (pcs)","N"]]',
          'baris', coalesce((select json_agg(json_build_array(u.b, u.toko,
                coalesce((select sum(q) from kr where kr.toko = u.toko and kr.b = u.b), 0), coalesce((select sum(q) from jl where jl.toko = u.toko and jl.b = u.b), 0),
                coalesce((select round(sum(v)) from jl where jl.toko = u.toko and jl.b = u.b), 0), coalesce((select round(sum(q * hp)) from jl where jl.toko = u.toko and jl.b = u.b), 0),
                coalesce((select round(sum(v) - sum(q * hp)) from jl where jl.toko = u.toko and jl.b = u.b), 0),
                coalesce((select sum(q) from rt where rt.toko = u.toko and rt.b = u.b), 0)) order by u.b, u.toko)
              from (select toko, b from kr union select toko, b from jl union select toko, b from rt) u), '[]'::json)),
        json_build_object('judul', 'Penjualan per saluran',
          'kol', json '[["Toko","t"],["Saluran","t"],["Terjual (pcs)","N"],["Nilai jual","R"]]',
          'baris', coalesce((select json_agg(json_build_array(toko, sal, q, round(v)) order by toko, v desc) from (select toko, sal, sum(q) q, sum(v) v from jl group by toko, sal) z), '[]'::json)),
        json_build_object('judul', 'Per barang per toko', 'cari', true, 'batas', 25,
          'kol', json '[["Toko","t"],["Kode","t"],["Nama barang","t"],["HPP","r"],["Kiriman","N"],["Terjual","N"],["Nilai jual","R"],["HPP terjual","R"],["Laba kotor","R"],["Retur","N"],["Selisih stok","N"]]',
          'baris', coalesce((select json_agg(json_build_array(u.toko, u.k, coalesce(bo.n, u.k), coalesce(nullif(h ->> u.k, '')::numeric, 0),
                coalesce((select sum(q) from kr where kr.toko = u.toko and kr.k = u.k), 0), coalesce((select sum(q) from jl where jl.toko = u.toko and jl.k = u.k), 0),
                coalesce((select round(sum(v)) from jl where jl.toko = u.toko and jl.k = u.k), 0), coalesce((select round(sum(q * hp)) from jl where jl.toko = u.toko and jl.k = u.k), 0),
                coalesce((select round(sum(v) - sum(q * hp)) from jl where jl.toko = u.toko and jl.k = u.k), 0),
                coalesce((select sum(q) from rt where rt.toko = u.toko and rt.k = u.k), 0), coalesce((select sum(sel) from sx where sx.toko = u.toko and sx.k = u.k), 0))
              order by u.toko, coalesce((select sum(v) from jl where jl.toko = u.toko and jl.k = u.k), 0) desc, u.k)
              from (select toko, k from kr union select toko, k from jl union select toko, k from rt union select toko, k from sx) u left join bo on bo.k = u.k), '[]'::json)),
        json_build_object('judul', 'Retur', 'ket', 'Retur yang dicatat staf toko beserta kondisi barangnya.',
          'kol', json '[["Tanggal","d"],["Toko","t"],["Kode","t"],["Nama barang","t"],["Kondisi","t"],["Jumlah","N"],["Nilai jual","R"],["Nilai HPP","R"],["Catatan","t"]]',
          'baris', coalesce((select json_agg(json_build_array(t, toko, k, n, kon, q, round(v), round(q * hp), cat) order by t, toko) from rt), '[]'::json)),
        json_build_object('judul', 'Penyesuaian stok per alasan', 'ket', 'Hanya alasan rusak atau hilang yang dihitung kerugian. Selisih hitung stok ditampilkan terpisah karena bisa berasal dari salah hitung atau stok awal yang kurang tepat.',
          'kol', json '[["Toko","t"],["Kelompok alasan","t"],["Baris","N"],["Lebih (pcs)","N"],["Nilai lebih","R"],["Kurang (pcs)","N"],["Nilai kurang","R"],["Perlakuan","t"]]',
          'baris', coalesce((select json_agg(json_build_array(toko, kat, n, pq, round(ph), mq, round(mh), public._buku_perlakuan(kat)) order by toko, kat) from (
              select toko, kat, count(*) n, coalesce(sum(sel) filter (where sel > 0), 0) pq, coalesce(sum(sel * hp) filter (where sel > 0), 0) ph,
                     coalesce(sum(sel) filter (where sel < 0), 0) mq, coalesce(sum(sel * hp) filter (where sel < 0), 0) mh from sx group by toko, kat) z), '[]'::json)),
        json_build_object('judul', 'Rincian penyesuaian stok', 'lipat', true,
          'kol', json '[["Tanggal","d"],["Toko","t"],["Kode","t"],["Nama barang","t"],["Warna","t"],["Kelompok","t"],["Alasan","t"],["Selisih","N"],["Nilai HPP","R"]]',
          'baris', coalesce((select json_agg(json_build_array(t, toko, k, n, w, kat, al, sel, round(sel * hp)) order by t, toko, k) from sx), '[]'::json)),
        json_build_object('judul', 'Biaya operasional toko', 'lipat', true,
          'kol', json '[["Tanggal","d"],["Toko","t"],["Keterangan","t"],["Nominal","R"]]',
          'baris', coalesce((select json_agg(json_build_array(t, toko, ket, round(v)) order by t, toko) from bya), '[]'::json))),
      'catatan', (select json_agg(c) from (
          select 'HPP memakai angka master per ' || to_char(hw at time zone 'Asia/Makassar', 'DD/MM/YYYY') || ', bukan HPP saat barang terjual.' c
          union all select 'Laba kotor belum dikurangi potongan marketplace dan bagian toko consignment. Angka setoran resmi tetap dari invoice bagi hasil.'
          union all select public._gd_fmt((select sum(tq) from pt)) || ' pcs terjual belum punya HPP di master, jadi HPP dan laba kotornya belum memuatnya.' where (select sum(tq) from pt) > 0
          union all select 'Selisih hitung stok bukan otomatis kerugian: bisa berasal dari stok awal yang kurang tepat, penjualan yang belum tercatat, atau salah hitung. Periksa rinciannya sebelum disimpulkan sebagai barang hilang.' where exists (select 1 from sx where sel < 0 and public._buku_tinjau(kat))
          union all select public._gd_fmt((select count(*) from ses where kat = 'Penetapan stok awal')) || ' baris penetapan stok awal tidak dihitung sebagai selisih. Termasuk hitung stok pertama toko yang stok awalnya di sistem hanya perkiraan sementara (Sidoarjo, 2 Nov 2026: stok awal diisi 20 pcs per warna sambil menunggu hitung fisik).' where exists (select 1 from ses where kat = 'Penetapan stok awal')) z)));
end $function$;

revoke all on function public._buku_kpi_selisih(numeric, numeric) from public, anon;
revoke all on function public.buku_gudang(date, date), public.buku_produksi(date, date), public.buku_bahan(date, date), public.buku_toko(date, date) from public, anon;
grant execute on function public.buku_gudang(date, date), public.buku_produksi(date, date), public.buku_bahan(date, date), public.buku_toko(date, date) to authenticated;
