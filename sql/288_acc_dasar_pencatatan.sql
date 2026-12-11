-- 11 Des 2026: setiap uang keluar punya "dasar pencatatan" yang jelas, supaya pembukuan tanpa staf admin tetap bisa diperiksa.
-- 1) _acc_dasar: dari mana sebuah transaksi dicatat. 2) Aplikasi konsultan menampilkan SEMUA uang keluar + dasarnya.
-- 3) Laporan "Perlu tindakan" harian menagih uang keluar yang belum ada buktinya dan catatan yang nominalnya beda dengan bukti transfer.
create or replace function public._acc_dasar(p_no text, p_pengisi text, p_kategori text, p_keterangan text) returns text
language sql stable security definer set search_path to 'public' as $f$
  select case
    when exists (select 1 from acc_bukti ab join bb_bukti b on b.id = ab.bukti_id where ab.acc_no = p_no and b.berkas is not null and b.status is distinct from 'bukan') then 'Bukti terlampir'
    when coalesce(p_pengisi, '') ilike 'payroll%' then 'Payroll (slip gaji)'
    when coalesce(p_pengisi, '') ilike '%mutasi bank%' or coalesce(p_kategori, '') ilike 'Penyesuaian saldo%' then 'Rekening koran'
    when coalesce(p_pengisi, '') ilike '%riwayat ShopeePay%' then 'Riwayat ShopeePay'
    when coalesce(p_kategori, '') ilike 'Bonus bagi hasil%' or coalesce(p_keterangan, '') ~ '\[(BH|BHK)[ -]' then 'Invoice bagi hasil'
    when coalesce(p_keterangan, '') ~* 'dana cair|laporan penghasilan|biaya (admin|layanan) (shopee|tiktok|tokopedia|lazada)' then 'Laporan penghasilan marketplace'
    when coalesce(p_pengisi, '') ilike 'otomatis%' or coalesce(p_keterangan, '') ilike '%dicatat kasir%' then 'Catatan kasir (tunai)'
    else 'Belum ada bukti' end;
$f$;
revoke all on function public._acc_dasar(text, text, text, text) from public, anon;
grant execute on function public._acc_dasar(text, text, text, text) to authenticated;

create or replace function public.konsultan_bukti_transaksi(p_dari date default null, p_sampai date default null) returns jsonb
language plpgsql stable security definer set search_path to 'public' as $f$
declare v_dari date := greatest(coalesce(p_dari, date '2026-12-01'), date '2026-12-01'); v_sampai date := coalesce(p_sampai, date '2999-12-31');
  v_mj boolean := public.peran_saya() = 'manajemen'; v_rows jsonb; v_tutup text[]; v_belum jsonb;
begin
  if not public._konsultan_boleh() then return jsonb_build_object('ok', false, 'pesan', 'Akses ditolak.'); end if;
  select coalesce(array_agg(bl) filter (where public._bulan_ditutup(bl)), '{}'), coalesce(jsonb_agg(bl order by bl) filter (where not public._bulan_ditutup(bl)), '[]'::jsonb)
    into v_tutup, v_belum
    from (select distinct to_char(a.tanggal, 'YYYY-MM') bl from public.acc_log a where a.tanggal between v_dari and v_sampai) m;
  select coalesce(jsonb_agg(x.r order by x.tanggal desc, x.no desc), '[]'::jsonb) into v_rows from (
    select a.tanggal, a.no, jsonb_build_object('no', a.no, 'tanggal', to_char(a.tanggal, 'YYYY-MM-DD'), 'jenis', a.jenis, 'akun', a.akun, 'kategori', a.kategori,
      'keterangan', btrim(regexp_replace(coalesce(a.keterangan, ''), '\s*\[(Telegram|Payroll|tanggal|diubah)[^\]]*\]', '', 'gi')), 'nominal', a.nominal,
      'dasar', public._acc_dasar(a.no, a.pengisi, a.kategori, a.keterangan),
      'pihak', (select string_agg(distinct nullif(btrim(b.baca->>'penerima'), ''), '; ') from public.acc_bukti ab join public.bb_bukti b on b.id = ab.bukti_id
                where ab.acc_no = a.no and b.status is distinct from 'bukan' and jsonb_typeof(b.baca) = 'object'),
      'bukti', coalesce((select jsonb_agg(jsonb_build_object('id', b.id, 'berkas', b.berkas, 'dok', case when jsonb_typeof(b.baca) = 'object' then b.baca->>'dokumen' end) order by b.id)
                from public.acc_bukti ab join public.bb_bukti b on b.id = ab.bukti_id where ab.acc_no = a.no and b.berkas is not null and b.status is distinct from 'bukan'), '[]'::jsonb)) r
    from public.acc_log a
    where a.tanggal between v_dari and v_sampai and coalesce(a.status, '') <> 'Batal' and (v_mj or to_char(a.tanggal, 'YYYY-MM') = any (v_tutup))
      and (a.jenis = 'Keluar' or exists (select 1 from public.acc_bukti ab join public.bb_bukti b on b.id = ab.bukti_id where ab.acc_no = a.no and b.berkas is not null and b.status is distinct from 'bukan'))
    order by a.tanggal desc, a.no desc limit 3000) x;
  return jsonb_build_object('ok', true, 'mulai', '2026-12-01', 'rows', v_rows, 'belum_tutup', v_belum,
    'tanpa_bukti', (select count(*) from jsonb_array_elements(v_rows) z where z->>'dasar' = 'Belum ada bukti'));
end $f$;

-- Laporan harian "Perlu tindakan": tagih uang keluar tanpa bukti dan nominal yang beda dengan bukti transfer.
do $$
declare d text; tambah text;
begin
  d := pg_get_functiondef('public.perlu_tindakan_teks()'::regprocedure);
  if position('belum ada buktinya' in d) = 0 then
    tambah := $t$  select count(*), string_agg('• ' || a.no || ' · ' || to_char(a.tanggal, 'DD/MM') || ' · Rp ' || replace(to_char(a.nominal, fmt), ',', '.') || ' · ' || public._tg_esc(coalesce(a.akun, '-')) || ' · '
           || public._tg_esc(left(regexp_replace(coalesce(a.keterangan, ''), '\s*\[[^\]]*\]', '', 'g'), 60)), E'\n' order by a.nominal desc)
    into n, bag
    from (select * from acc_log a
           where a.status = 'Aktif' and a.jenis = 'Keluar' and a.nominal >= 50000 and a.tanggal >= greatest(date '2026-12-01', hari - 45)
             and not public._bulan_ditutup(to_char(a.tanggal, 'YYYY-MM'))
             and public._acc_dasar(a.no, a.pengisi, a.kategori, a.keterangan) = 'Belum ada bukti'
           order by a.nominal desc limit 10) a;
  if n > 0 then total := total + n;
    h := h || E'\n\n🧾 <b>Uang keluar belum ada buktinya (' || n || E')</b>\n' || bag
         || E'\n<i>Kirim foto bukti transfer, nota, atau invoice-nya ke grup ini. Tanpa bukti, biaya ini bisa ditolak saat pelaporan pajak.</i>';
  end if;
  select count(*), string_agg('• ' || a.no || ' · ' || to_char(a.tanggal, 'DD/MM') || ' · tercatat Rp ' || replace(to_char(a.nominal, fmt), ',', '.') || ', di bukti transfer Rp ' || replace(to_char(a.nb, fmt), ',', '.'), E'\n' order by a.tanggal desc)
    into n, bag
    from (select a.no, a.tanggal, a.nominal, b.nominal nb from acc_log a join acc_bukti ab on ab.acc_no = a.no join bb_bukti b on b.id = ab.bukti_id
           where a.status = 'Aktif' and a.tanggal >= greatest(date '2026-12-01', hari - 45) and not public._bulan_ditutup(to_char(a.tanggal, 'YYYY-MM'))
             and jsonb_typeof(b.baca) = 'object' and b.baca->>'dokumen' = 'transfer' and b.status is distinct from 'bukan' and b.nominal > 0
             and (select count(*) from acc_bukti x where x.bukti_id = b.id) = 1
             and (select count(*) from acc_bukti x join bb_bukti y on y.id = x.bukti_id where x.acc_no = a.no and jsonb_typeof(y.baca) = 'object' and y.baca->>'dokumen' = 'transfer') = 1
             and abs(a.nominal - b.nominal) > 6500
           order by a.tanggal desc limit 10) a;
  if n > 0 then total := total + n;
    h := h || E'\n\n🔎 <b>Nominal catatan beda dengan bukti transfer (' || n || E')</b>\n' || bag
         || E'\n<i>Periksa mana yang benar. Kalau catatannya salah, minta manajemen Moscow Supplies membetulkannya.</i>';
  end if;
$t$;
    d := replace(d, E'  return ''📋 <b>PERLU TINDAKAN', tambah || E'  return ''📋 <b>PERLU TINDAKAN');
    if position('belum ada buktinya' in d) = 0 then raise exception 'perlu_tindakan_teks gagal ditambal'; end if;
    execute d;
  end if;
end $$;
