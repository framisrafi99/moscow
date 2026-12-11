-- 11 Des 2026: tab "Bukti pembayaran" di aplikasi konsultan pajak. Berkas bukti dipisah dari dokumen umum dan punya periode.
alter table public.konsultan_dokumen add column if not exists kelompok text not null default 'dokumen';
alter table public.konsultan_dokumen add column if not exists dari date;
alter table public.konsultan_dokumen add column if not exists sampai date;

create or replace function public.konsultan_dokumen_daftar() returns jsonb language plpgsql stable security definer set search_path to 'public' as $f$
begin
  if not public._konsultan_boleh() then return jsonb_build_object('ok', false, 'pesan', 'Akses ditolak.'); end if;
  return jsonb_build_object('ok', true, 'rows', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'bulan', bulan, 'judul', judul, 'path', path,
    'ukuran', ukuran, 'jenis', jenis, 'waktu', to_char(waktu at time zone 'Asia/Makassar', 'DD/MM/YYYY HH24:MI')) order by bulan desc nulls last, waktu desc), '[]'::jsonb)
    from public.konsultan_dokumen where kelompok = 'dokumen'));
end $f$;

create or replace function public.konsultan_bukti_daftar(p_dari date default null, p_sampai date default null) returns jsonb
language plpgsql stable security definer set search_path to 'public' as $f$
begin
  if not public._konsultan_boleh() then return jsonb_build_object('ok', false, 'pesan', 'Akses ditolak.'); end if;
  return jsonb_build_object('ok', true, 'rows', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'judul', judul, 'path', path, 'ukuran', ukuran,
    'dari', to_char(dari, 'YYYY-MM-DD'), 'sampai', to_char(sampai, 'YYYY-MM-DD'),
    'waktu', to_char(waktu at time zone 'Asia/Makassar', 'DD/MM/YYYY HH24:MI')) order by dari desc, waktu desc), '[]'::jsonb)
    from public.konsultan_dokumen
    where kelompok = 'bukti' and (p_sampai is null or dari <= p_sampai) and (p_dari is null or sampai >= p_dari)));
end $f$;

create or replace function public.konsultan_bukti_catat(p_judul text, p_path text, p_ukuran bigint, p_jenis text, p_dari date, p_sampai date) returns jsonb
language plpgsql security definer set search_path to 'public' as $f$
begin
  if public.peran_saya() is distinct from 'manajemen' then return jsonb_build_object('ok', false, 'pesan', 'Hanya manajemen yang bisa mengunggah.'); end if;
  if coalesce(btrim(p_judul), '') = '' or coalesce(p_path, '') = '' then return jsonb_build_object('ok', false, 'pesan', 'Judul wajib diisi.'); end if;
  if p_dari is null or p_sampai is null or p_sampai < p_dari then return jsonb_build_object('ok', false, 'pesan', 'Periode belum benar: isi tanggal awal dan akhir.'); end if;
  insert into public.konsultan_dokumen (bulan, judul, path, ukuran, jenis, oleh, kelompok, dari, sampai)
  values (to_char(p_dari, 'YYYY-MM'), btrim(p_judul), p_path, p_ukuran, p_jenis, 'manajemen Moscow Supplies', 'bukti', p_dari, p_sampai)
  on conflict (path) do nothing;
  return jsonb_build_object('ok', true);
end $f$;

revoke all on function public.konsultan_bukti_daftar(date, date), public.konsultan_bukti_catat(text, text, bigint, text, date, date) from public, anon;
grant execute on function public.konsultan_bukti_daftar(date, date), public.konsultan_bukti_catat(text, text, bigint, text, date, date) to authenticated;
