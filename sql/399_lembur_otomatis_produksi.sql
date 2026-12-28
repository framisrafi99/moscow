-- 399 (28 Des 2026): lembur otomatis juga untuk tim produksi. Kolom "dari" = jam mulai lembur khusus
-- (Doni: jam pulang 15.00 karena mengantar roti Sabich, lemburnya baru dihitung lewat 17.00). Isi lengkap: migrasi 399_lembur_otomatis_produksi.
alter table public.absen_lembur_oto add column if not exists dari time;
create or replace function public._lembur_oto_dari(p_staf bigint, p_tgl date) returns time
language sql stable security definer set search_path to 'public' as $$
  select greatest(coalesce(s.jam_pulang, time '17:00'), o.dari) from absen_lembur_oto o join absen_staf s on s.id = o.staf_id
   where o.staf_id = p_staf and p_tgl >= o.mulai and (o.selesai is null or p_tgl <= o.selesai) order by o.id desc limit 1;
$$;
revoke execute on function public._lembur_oto_dari(bigint, date) from public, anon, authenticated;
grant execute on function public._lembur_oto_dari(bigint, date) to service_role;
-- _lembur_oto_menit, absen_lembur_oto_atur, absen_catat, absen_saya memakai jam ini; staf produksi didaftarkan mulai 2026-12-28.
-- 28 Des 2026, sore: tim produksi dikeluarkan lagi dari lembur otomatis (kembali ke pengajuan + ACC) lewat absen_lembur_oto.selesai.
-- 28 Des 2026, 17.24: keputusan akhir manajemen, tim produksi tetap lembur otomatis seperti tim packing.
