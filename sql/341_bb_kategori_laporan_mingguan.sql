-- 19 Des 2026: Admin Accounting tahap 2.
-- 1) Dua kategori baru supaya "Biaya lain-lain" tidak jadi tempat campuran.
-- 2) Laporan rapikan mingguan ke manajemen (Senin pagi): catatan yang masih Biaya lain-lain, transfer besar tanpa nota,
--    dan bukti yang belum dicatat lebih dari 1 hari. Tidak mengirim apa pun kalau semuanya kosong.

insert into public.acc_kategori (jenis, kategori, kelompok)
select v.j, v.k, v.g from (values
  ('Keluar', 'Konsumsi & entertainment', 'Biaya operasional'),
  ('Keluar', 'Pengembalian dana pembeli', 'Biaya operasional')) v(j, k, g)
where not exists (select 1 from public.acc_kategori a where a.kategori = v.k and a.jenis = v.j);

create or replace function public.bb_rapikan_teks()
 returns text
 language plpgsql
 stable security definer
 set search_path to 'public'
as $function$
declare kini date := (now() at time zone 'Asia/Makassar')::date; dari date := kini - 7;
  t text := ''; s text; n int; tot numeric;
begin
  -- 1. masih Biaya lain-lain
  select count(*), coalesce(sum(nominal), 0), string_agg(baris, E'\n' order by nominal desc) filter (where urut <= 6) into n, tot, s from (
    select nominal, '• ' || no || ' · ' || to_char(tanggal, 'DD/MM') || ' · ' || ('Rp ' || public._gd_fmt(nominal)) || ' · ' || public._tg_esc(left(regexp_replace(coalesce(keterangan, ''), ' \[Telegram: [^\]]*\]$', ''), 70)) baris,
           row_number() over (order by nominal desc) urut
      from acc_log where jenis = 'Keluar' and coalesce(status, 'Aktif') = 'Aktif' and kategori = 'Biaya lain-lain' and tanggal between dari and kini) x;
  if n > 0 then t := t || E'\n\n🏷️ <b>Masih "Biaya lain-lain" (' || n || ', total ' || ('Rp ' || public._gd_fmt(tot)) || E')</b>\n' || s || case when n > 6 then E'\n• ... dan ' || (n - 6) || ' lainnya' else '' end; end if;
  -- 2. transfer >= Rp500.000 tanpa nota / invoice
  select count(*), string_agg(baris, E'\n' order by nominal desc) filter (where urut <= 6) into n, s from (
    select b.nominal, '• ' || coalesce(b.acc_no, '#' || b.id) || ' · ' || to_char(b.tanggal, 'DD/MM') || ' · ' || ('Rp ' || public._gd_fmt(b.nominal)) || ' · ' || public._tg_esc(b.pengirim) || ' · ' || public._tg_esc(left(coalesce(b.keterangan, ''), 60)) baris,
           row_number() over (order by b.nominal desc) urut
      from bb_bukti b
     where b.status = 'dicatat' and b.waktu >= now() - interval '7 days' and b.nominal >= 500000
       and b.baca ->> 'dokumen' = 'transfer' and coalesce(b.baca ->> 'arah', 'keluar') = 'keluar' and (b.baca -> 'pindah' is null or jsonb_typeof(b.baca -> 'pindah') = 'null')
       and coalesce(jsonb_array_length(case when jsonb_typeof(b.baca -> 'lampiran') = 'array' then b.baca -> 'lampiran' else '[]'::jsonb end), 0) = 0
       and coalesce(jsonb_array_length(case when jsonb_typeof(b.baca -> 'sistem') = 'array' then b.baca -> 'sistem' else '[]'::jsonb end), 0) = 0
       and b.kategori not in ('Pindah dana', 'Gaji & upah', 'Pembagian laba (dividen)', 'Bayar pinjaman', 'Sewa tempat', 'Listrik, air & internet', 'Pajak & perizinan')) x;
  if n > 0 then t := t || E'\n\n🧾 <b>Transfer tanpa nota, Rp500 rb ke atas (' || n || E')</b>\n' || s || case when n > 6 then E'\n• ... dan ' || (n - 6) || ' lainnya' else '' end; end if;
  -- 3. bukti belum dicatat > 1 hari
  select count(*), string_agg(baris, E'\n' order by waktu) filter (where urut <= 6) into n, s from (
    select b.waktu, '• #' || b.id || ' · ' || to_char(b.waktu at time zone 'Asia/Makassar', 'DD/MM') || ' · ' || ('Rp ' || public._gd_fmt(coalesce(b.nominal, 0))) || ' · ' || public._tg_esc(b.pengirim) || ' · ' || public._tg_esc(left(coalesce(b.keterangan, b.caption, ''), 60)) baris,
           row_number() over (order by b.waktu) urut
      from bb_bukti b where b.status in ('usul', 'tunggu') and b.waktu < now() - interval '1 day' and b.waktu >= now() - interval '30 days' and b.baca -> 'pj' is null) x;
  if n > 0 then t := t || E'\n\n⏳ <b>Bukti belum dicatat lebih dari 1 hari (' || n || E')</b>\n' || s || case when n > 6 then E'\n• ... dan ' || (n - 6) || ' lainnya' else '' end; end if;
  if t = '' then return ''; end if;
  return '🧹 <b>RAPIKAN ACCOUNTING · minggu ' || to_char(dari, 'DD/MM') || '–' || to_char(kini, 'DD/MM') || '</b>' || t ||
    E'\n\n<i>Kategori bisa diperbaiki di Master &gt; Accounting, atau minta Claude merapikannya.</i>';
end $function$;

create or replace function public.bb_rapikan_kirim()
 returns void
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare t text := public.bb_rapikan_teks();
begin
  if coalesce(t, '') <> '' then insert into efek_antre (jenis, data) values ('pl_gm', jsonb_build_object('teks', left(t, 3900))); end if;
end $function$;

revoke all on function public.bb_rapikan_teks() from public, anon, authenticated;
revoke all on function public.bb_rapikan_kirim() from public, anon, authenticated;

-- Senin 08:20 WITA
select cron.unschedule(jobid) from cron.job where jobname = 'bb-rapikan-mingguan';
select cron.schedule('bb-rapikan-mingguan', '20 0 * * 1', 'select public.bb_rapikan_kirim()');

-- 341b: "transfer tanpa nota" memakai keterangan & kategori terbaru dari acc_log, dan melewatkan kasbon / pinjaman,
-- transaksi yang sudah punya lebih dari satu lampiran (nota ditempel belakangan), serta kategori rutin tanpa nota.
do $$
declare d text; lama text; baru text;
begin
  d := pg_get_functiondef('public.bb_rapikan_teks()'::regprocedure);
  if position('join acc_log a on a.no = split_part(b.acc_no' in d) > 0 then return; end if;
  lama := $a$public._tg_esc(left(coalesce(b.keterangan, ''), 60)) baris,
           row_number() over (order by b.nominal desc) urut
      from bb_bukti b
     where b.status = 'dicatat'$a$;
  baru := $b$public._tg_esc(left(regexp_replace(coalesce(a.keterangan, ''), ' \[Telegram: [^\]]*\]$', ''), 60)) baris,
           row_number() over (order by b.nominal desc) urut
      from bb_bukti b join acc_log a on a.no = split_part(b.acc_no, ',', 1) and coalesce(a.status, 'Aktif') = 'Aktif' and a.jenis = 'Keluar'
     where b.baca -> 'pj' is null and (select count(*) from acc_bukti ab where ab.acc_no = a.no) <= 1
       and a.kategori not in ('Kasbon karyawan', 'Piutang / dana talangan', 'Ambil pribadi (prive)', 'Gaji & upah', 'Pembagian laba (dividen)', 'Bayar pinjaman', 'Sewa tempat', 'Listrik, air & internet', 'Pajak & perizinan')
       and b.status = 'dicatat'$b$;
  if position(lama in d) = 0 then raise exception 'teks tidak ditemukan'; end if;
  execute replace(d, lama, baru);
end $$;
