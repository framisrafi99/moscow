-- 30 Nov 2026 (SQL 239): Payroll mudah dipakai Mike dari Kendali Bisnis.
-- 1) gaji_cek(per): status tiap langkah gajian + daftar yang menghalangi ACC.
-- 2) gaji_putus: ACC ditolak bila data belum lengkap / bagi hasil Kenka belum terbit (bisa "tanpa bonus Kenka");
--    "Buka kembali" ditolak bila sudah ada transfer dicentang.
-- 3) gaji_simpan: manajemen / Mike boleh mengisi gaji pokok bulan itu (kunci item 'gpu').
-- 4) gaji_wa + gaji_wa_tandai: catatan slip WA yang sudah dikirim.
-- 5) gaji_staf_daftar: daftar staf untuk menu Data staf di Kendali Bisnis.

create table if not exists public.gaji_wa (
  per text not null, nama text not null, oleh text, waktu timestamptz not null default now(),
  primary key (per, nama)
);
alter table public.gaji_wa enable row level security;

create or replace function public.gaji_cek(p_per text) returns json
language plpgsql stable security definer set search_path to 'public' as $$
declare
  v_st text; n_log int; bh record; stop text[] := '{}'; warn text[] := '{}';
  baru text[]; gp0 text[]; nowa text[]; ks text[]; tf_n int; tf_tot numeric; kirim_n int; wa jsonb;
begin
  if not public._boleh_peran(array['manajemen', 'kendali_bisnis']) then return json_build_object('ok', false, 'pesan', 'Akses ditolak.'); end if;
  if coalesce(p_per, '') !~ '^\d{4}-(0[1-9]|1[0-2])$' then return json_build_object('ok', false, 'pesan', 'Periode tidak valid.'); end if;
  select count(*), public._gj_status(array_agg(z.st)) into n_log, v_st from public._gj_log() z where z.per = p_per and z.st <> 'Ditolak';
  select no, total_mike, total_junior into bh from kenka_bh where bulan = p_per order by waktu desc limit 1;
  select array_agg(s.n order by s.u) into baru from public._gj_staf() s
   where s.aktif and not exists (select 1 from public._gj_log() z where z.per = p_per and z.st <> 'Ditolak' and z.n = s.n);
  select array_agg(z.n order by z.u) into gp0 from public._gj_log() z
   where z.per = p_per and z.st <> 'Ditolak' and coalesce(z.gp, 0) <= 0 and coalesce(z.kel, '') <> 'DW';
  select array_agg(z.n order by z.u) into nowa from public._gj_log() z
   where z.per = p_per and z.st <> 'Ditolak' and z.thp > 0
     and coalesce((select public._gj_wa(s.wa) from public._gj_staf() s where s.n = z.n order by s.u limit 1), '') = '';
  select array_agg(z.n || ' (kasbon Rp ' || public._gd_fmt(z.ks) || ')' order by z.u) into ks from public._gj_log() z
   where z.per = p_per and z.st <> 'Ditolak' and z.ks > 0 and z.ks > (z.gp + z.um + z.lb + z.bn) * 0.5;
  select count(*), coalesce(sum(jumlah), 0) into tf_n, tf_tot from gaji_transfer where per = p_per;
  select count(*) into kirim_n from public._gj_log() z where z.per = p_per and z.st <> 'Ditolak' and z.thp > 0;
  select coalesce(jsonb_agg(jsonb_build_object('n', nama, 'o', oleh, 'w', to_char(waktu at time zone 'Asia/Makassar', 'DD/MM HH24:MI'))), '[]') into wa from gaji_wa where per = p_per;
  if n_log = 0 then stop := stop || ('Absensi ' || public._gj_per_nama(p_per) || ' belum dihitung dan data gaji belum disimpan.');
  elsif baru is not null then stop := stop || ('Belum ada di data gaji bulan ini: ' || array_to_string(baru, ', ') || '. Tekan "Simpan data gaji" dulu.'); end if;
  if gp0 is not null then stop := stop || ('Gaji pokok masih 0: ' || array_to_string(gp0, ', ') || '.'); end if;
  if nowa is not null then warn := warn || ('Nomor WA kosong (slip tidak bisa dikirim lewat WA): ' || array_to_string(nowa, ', ') || '.'); end if;
  if ks is not null then warn := warn || ('Kasbon lebih dari separuh gaji kotor: ' || array_to_string(ks, ', ') || '.'); end if;
  return json_build_object('ok', true, 'per', p_per, 'nama', public._gj_per_nama(p_per), 'status', coalesce(v_st, 'Kosong'), 'log', n_log,
    'baru', coalesce(to_jsonb(baru), '[]'), 'gp0', coalesce(to_jsonb(gp0), '[]'),
    'kenka', case when bh.no is null then null else json_build_object('no', bh.no, 'mike', bh.total_mike, 'junior', bh.total_junior) end,
    'stop', to_jsonb(stop), 'warn', to_jsonb(warn), 'tf', json_build_object('n', tf_n, 'tot', tf_tot), 'kirim', kirim_n, 'wa', wa);
end $$;
grant execute on function public.gaji_cek(text) to authenticated;

create or replace function public.gaji_wa_tandai(p_per text, p_nama text) returns json
language plpgsql security definer set search_path to 'public' as $$
declare v_oleh text := case when public.peran_saya() = 'kendali_bisnis' then 'Mike' else 'manajemen' end;
begin
  if not public._boleh_peran(array['manajemen', 'kendali_bisnis']) then return json_build_object('ok', false, 'pesan', 'Akses ditolak.'); end if;
  if coalesce(p_per, '') !~ '^\d{4}-\d{2}$' or coalesce(btrim(p_nama), '') = '' then return json_build_object('ok', false, 'pesan', 'Data tidak lengkap.'); end if;
  insert into gaji_wa (per, nama, oleh) values (p_per, btrim(p_nama), v_oleh)
  on conflict (per, nama) do update set oleh = excluded.oleh, waktu = now();
  return json_build_object('ok', true);
end $$;
grant execute on function public.gaji_wa_tandai(text, text) to authenticated;

create or replace function public.gaji_staf_daftar() returns json
language plpgsql stable security definer set search_path to 'public' as $$
begin
  if not public._boleh_peran(array['manajemen', 'kendali_bisnis']) then return json_build_object('ok', false, 'pesan', 'Akses ditolak.'); end if;
  return json_build_object('ok', true, 'rows', (select coalesce(json_agg(json_build_object(
      'n', btrim(nama), 'div', divisi, 'kel', kelompok, 'gp', gaji_pokok, 'um', uang_makan, 'bk', bpjs_karyawan, 'bp', bpjs_ditanggung_pt,
      'wa', no_wa, 'aktif', coalesce(btrim(aktif), 'Ya') <> 'Tidak', 'cat', catatan)
    order by (coalesce(btrim(aktif), 'Ya') = 'Tidak'), case kelompok when 'Direksi' then 0 when 'Karyawan' then 1 when 'Magang' then 2 else 3 end, btrim(nama)), '[]')
    from gaji_staf));
end $$;
grant execute on function public.gaji_staf_daftar() to authenticated;
-- gaji_putus & gaji_simpan ditambal di DB dengan pg_get_functiondef + replace (lihat catatan di bawah, diterapkan 30 Nov 2026):
--  gaji_putus/setuju: cek gaji_cek.stop; Kenka belum terbit -> ditolak kecuali catatan memuat "tanpa bonus Kenka".
--  gaji_putus/buka  : ditolak bila gaji_transfer periode itu sudah ada; gaji_wa periode itu dihapus.
--  gaji_simpan      : 'gp' memakai item 'gpu' bila peran manajemen/kendali_bisnis.
-- 30 Nov 2026 malam (perbaikan): syarat 'gpu' di gaji_simpan diganti menjadi "it ? 'gpu' dan isinya angka/teks tidak kosong".
--  Sebelumnya _gj_int(null) = 0 sehingga simpanan tanpa 'gpu' (Hitung absensi, Gaji staf) membuat gaji pokok jadi 0.
