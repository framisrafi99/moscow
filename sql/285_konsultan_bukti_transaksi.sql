-- 11 Des 2026: bukti dari Telegram (Admin Accounting) otomatis tampil di aplikasi konsultan pajak, per transaksi, mulai 1 Des 2026.
-- Hanya bukti yang sudah tertaut ke transaksi pembukuan yang tidak dibatalkan.
create or replace function public._konsultan_bukti_berkas(p_nama text) returns boolean language sql stable security definer set search_path to 'public' as $f$
  select exists (select 1 from public.bb_bukti b join public.acc_bukti ab on ab.bukti_id = b.id join public.acc_log a on a.no = ab.acc_no
    where b.berkas = p_nama and b.status is distinct from 'bukan' and a.tanggal >= date '2026-12-01' and coalesce(a.status, '') <> 'Batal');
$f$;
revoke all on function public._konsultan_bukti_berkas(text) from public, anon;
grant execute on function public._konsultan_bukti_berkas(text) to authenticated;

drop policy if exists bukti_bayar_konsultan on storage.objects;
create policy bukti_bayar_konsultan on storage.objects for select to authenticated
  using (bucket_id = 'bukti-bayar' and (select public.peran_saya()) = 'konsultan_pajak' and public._konsultan_bukti_berkas(name));

create or replace function public.konsultan_bukti_transaksi(p_dari date default null, p_sampai date default null) returns jsonb
language plpgsql stable security definer set search_path to 'public' as $f$
declare v_dari date := greatest(coalesce(p_dari, date '2026-12-01'), date '2026-12-01'); v_sampai date := coalesce(p_sampai, date '2999-12-31'); v_rows jsonb; v_tanpa int;
begin
  if not public._konsultan_boleh() then return jsonb_build_object('ok', false, 'pesan', 'Akses ditolak.'); end if;
  select coalesce(jsonb_agg(x.r order by x.tanggal desc, x.no desc), '[]'::jsonb) into v_rows from (
    select a.tanggal, a.no, jsonb_build_object('no', a.no, 'tanggal', to_char(a.tanggal, 'YYYY-MM-DD'), 'jenis', a.jenis, 'akun', a.akun, 'kategori', a.kategori,
      'keterangan', a.keterangan, 'nominal', a.nominal,
      'pihak', (select string_agg(distinct nullif(btrim(b.baca->>'penerima'), ''), '; ') from public.acc_bukti ab join public.bb_bukti b on b.id = ab.bukti_id
                where ab.acc_no = a.no and b.status is distinct from 'bukan' and jsonb_typeof(b.baca) = 'object'),
      'bukti', (select jsonb_agg(jsonb_build_object('id', b.id, 'berkas', b.berkas, 'dok', case when jsonb_typeof(b.baca) = 'object' then b.baca->>'dokumen' end) order by b.id)
                from public.acc_bukti ab join public.bb_bukti b on b.id = ab.bukti_id where ab.acc_no = a.no and b.berkas is not null and b.status is distinct from 'bukan')) r
    from public.acc_log a
    where a.tanggal between v_dari and v_sampai and coalesce(a.status, '') <> 'Batal'
      and exists (select 1 from public.acc_bukti ab join public.bb_bukti b on b.id = ab.bukti_id where ab.acc_no = a.no and b.berkas is not null and b.status is distinct from 'bukan')
    order by a.tanggal desc, a.no desc limit 2000) x;
  select count(*) into v_tanpa from public.acc_log a where a.tanggal between v_dari and v_sampai and coalesce(a.status, '') <> 'Batal' and a.jenis = 'Keluar'
    and not exists (select 1 from public.acc_bukti ab join public.bb_bukti b on b.id = ab.bukti_id where ab.acc_no = a.no and b.berkas is not null and b.status is distinct from 'bukan');
  return jsonb_build_object('ok', true, 'mulai', '2026-12-01', 'rows', v_rows, 'tanpa_bukti', v_tanpa);
end $f$;
revoke all on function public.konsultan_bukti_transaksi(date, date) from public, anon;
grant execute on function public.konsultan_bukti_transaksi(date, date) to authenticated;
