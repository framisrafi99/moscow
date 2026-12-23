-- =====================================================================
-- 368 KPI MEDIA SOSIAL (menu "KPI Media Sosial" di Manager Kreatif, kreatif.html)
-- 23 Des 2026, disetujui Iqbal.
--
-- Isi:
--   1. Tabel Manager Kreatif (kreatif_*) dipasang bila belum ada. Bagian izin peran di
--      sql/kreatif.sql TIDAK dijalankan di sini: daftar peran sekarang sudah memuat
--      kreatif_manager dan kreatif.
--   2. Petugas media sosial (kpi_sosmed_petugas): akun yang memegang akun media sosial.
--      Boleh membuka Manager Kreatif tanpa mengganti perannya (mis. Viory tetap Purchasing).
--   3. Kolom KPI di kreatif_konten: jenis, link tayang, checklist 8 poin, cek manager,
--      views, materi telat.
--   4. kpi_sosmed_bulan: target dan isian bulanan, kunci laporan.
--   5. kpi_sosmed_hitung(bulan): skor 0-100, bonus skor, bonus viral (dokumen KPI Viory).
--   6. kpi_sosmed_kunci(bulan, kunci): manager mengunci hasil akhir bulan.
-- Aman dijalankan ulang.
-- =====================================================================

-- 1. Tabel Manager Kreatif (sama dengan sql/kreatif.sql bagian 2-5) --------------------
create or replace function public.kreatif_kelola() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.peran_saya() in ('manajemen', 'kreatif_manager'), false)
$$;

create table if not exists public.kreatif_anggota (
  id bigint generated always as identity primary key,
  nama text not null,
  peran text not null check (peran in ('talent', 'videografer', 'editor', 'lainnya')),
  email text unique,
  aktif boolean not null default true,
  dibuat timestamptz not null default now()
);

create table if not exists public.kreatif_konten (
  id bigint generated always as identity primary key,
  judul text not null,
  platform text,
  status text not null default 'ide' check (status in ('ide', 'terjadwal', 'shooting', 'editing', 'review', 'tayang')),
  talent_id bigint references public.kreatif_anggota (id) on delete set null,
  videografer_id bigint references public.kreatif_anggota (id) on delete set null,
  editor_id bigint references public.kreatif_anggota (id) on delete set null,
  tgl_shooting date,
  tenggat date,
  tgl_tayang date,
  link_drive text,
  catatan text,
  revisi int not null default 0,
  selesai_shooting timestamptz,
  selesai_edit timestamptz,
  ditayangkan timestamptz,
  dibuat timestamptz not null default now(),
  diubah timestamptz not null default now(),
  dibuat_oleh text default auth.email()
);
create index if not exists kreatif_konten_status on public.kreatif_konten (status);

create table if not exists public.kreatif_log (
  id bigint generated always as identity primary key,
  konten_id bigint not null references public.kreatif_konten (id) on delete cascade,
  dari text,
  ke text not null,
  oleh text default auth.email(),
  waktu timestamptz not null default now()
);
create index if not exists kreatif_log_konten on public.kreatif_log (konten_id);

create table if not exists public.kreatif_target (
  id bigint generated always as identity primary key,
  anggota_id bigint references public.kreatif_anggota (id) on delete cascade,
  jenis text not null check (jenis in ('harian', 'bulanan')),
  bulan date not null,
  angka int not null check (angka >= 0)
);
create unique index if not exists kreatif_target_unik on public.kreatif_target (coalesce(anggota_id, 0), jenis, bulan);

create table if not exists public.kreatif_catatan (
  id bigint generated always as identity primary key,
  anggota_id bigint references public.kreatif_anggota (id) on delete cascade,
  tanggal date not null,
  isi text not null,
  kendala text,
  oleh text default auth.email(),
  dibuat timestamptz not null default now()
);

create or replace function public.kreatif_konten_status() returns trigger
language plpgsql as $$
begin
  new.diubah := now();
  if tg_op = 'INSERT' or new.status is distinct from old.status then
    if new.status in ('editing', 'review', 'tayang') and new.selesai_shooting is null then new.selesai_shooting := now(); end if;
    if new.status in ('review', 'tayang') and new.selesai_edit is null then new.selesai_edit := now(); end if;
    if new.status = 'tayang' and new.ditayangkan is null then new.ditayangkan := now(); end if;
    if new.status <> 'tayang' then new.ditayangkan := null; end if;
    if tg_op = 'UPDATE' and old.status = 'review' and new.status = 'editing' then
      new.revisi := old.revisi + 1;
      new.selesai_edit := null;
    end if;
  end if;
  return new;
end $$;

create or replace function public.kreatif_konten_log() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' or new.status is distinct from old.status then
    insert into public.kreatif_log (konten_id, dari, ke) values (new.id, case when tg_op = 'UPDATE' then old.status end, new.status);
  end if;
  return null;
end $$;

drop trigger if exists kreatif_konten_status on public.kreatif_konten;
create trigger kreatif_konten_status before insert or update on public.kreatif_konten
  for each row execute function public.kreatif_konten_status();
drop trigger if exists kreatif_konten_log on public.kreatif_konten;
create trigger kreatif_konten_log after insert or update on public.kreatif_konten
  for each row execute function public.kreatif_konten_log();

-- 2. Petugas media sosial ------------------------------------------------------------
create table if not exists public.kpi_sosmed_petugas (
  email text primary key check (email = lower(email)),
  nama text not null,
  aktif boolean not null default true,
  dibuat timestamptz not null default now()
);

create or replace function public.sosmed_petugas_saya() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.kpi_sosmed_petugas p
    where p.aktif and p.email = lower(coalesce(auth.jwt() ->> 'email', ''))
      and coalesce((auth.jwt() -> 'user_metadata' ->> 'email_verified')::boolean, true)
      and exists (select 1 from public.pengguna g where g.email = p.email and g.aktif))
$$;

-- Petugas media sosial ikut boleh membuka Manager Kreatif (bukan mengelola).
create or replace function public.kreatif_boleh() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.peran_saya() in ('manajemen', 'kreatif_manager', 'kreatif'), false) or public.sosmed_petugas_saya()
$$;

-- 3. Kolom KPI di konten --------------------------------------------------------------
alter table public.kreatif_konten add column if not exists jenis text not null default 'reels';
alter table public.kreatif_konten add column if not exists link_tayang text;
alter table public.kreatif_konten add column if not exists ceklis jsonb;           -- {"1":true,...,"8":false}
alter table public.kreatif_konten add column if not exists ceklis_oleh text;
alter table public.kreatif_konten add column if not exists ceklis_waktu timestamptz;
alter table public.kreatif_konten add column if not exists cek_manager text;       -- 'lolos' / 'tidak' (menggantikan checklist)
alter table public.kreatif_konten add column if not exists cek_manager_oleh text;
alter table public.kreatif_konten add column if not exists cek_manager_waktu timestamptz;
alter table public.kreatif_konten add column if not exists views int;
alter table public.kreatif_konten add column if not exists views_diisi timestamptz;
alter table public.kreatif_konten add column if not exists materi_telat boolean not null default false;
alter table public.kreatif_konten add column if not exists materi_telat_oleh text;
do $$ begin
  alter table public.kreatif_konten add constraint kreatif_konten_jenis check (jenis in ('reels', 'youtube', 'foto', 'desain', 'lainnya'));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.kreatif_konten add constraint kreatif_konten_cek check (cek_manager is null or cek_manager in ('lolos', 'tidak'));
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.kreatif_konten add constraint kreatif_konten_views check (views is null or views >= 0);
exception when duplicate_object then null; end $$;

-- Lolos = minimal 7 dari 8 poin dan poin 2 (nama/varian benar) serta 3 (tanpa klaim berlebihan) terpenuhi.
-- Cek manager menggantikan hasil checklist. null = belum dicek.
create or replace function public.kreatif_konten_lolos(c jsonb, m text) returns boolean
language sql immutable as $$
  select case
    when m is not null then m = 'lolos'
    when c is null then null
    else (select count(*) from generate_series(1, 8) i where coalesce((c ->> i::text)::boolean, false)) >= 7
         and coalesce((c ->> '2')::boolean, false) and coalesce((c ->> '3')::boolean, false)
  end
$$;

-- Hanya manager / manajemen yang boleh mengisi cek manager dan menandai materi telat.
-- Siapa dan kapan dicatat otomatis.
create or replace function public.kreatif_konten_kpi() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' then
    if (new.cek_manager is distinct from old.cek_manager or new.materi_telat is distinct from old.materi_telat)
       and not public.kreatif_kelola() then
      raise exception 'Cek manager dan tanda materi telat hanya bisa diisi manager kreatif atau manajemen.';
    end if;
    if new.cek_manager is distinct from old.cek_manager then new.cek_manager_oleh := auth.email(); new.cek_manager_waktu := now(); end if;
    if new.materi_telat is distinct from old.materi_telat then new.materi_telat_oleh := auth.email(); end if;
    if new.ceklis is distinct from old.ceklis then new.ceklis_oleh := auth.email(); new.ceklis_waktu := now(); end if;
    if new.views is distinct from old.views then new.views_diisi := now(); end if;
  else
    if new.ceklis is not null then new.ceklis_oleh := auth.email(); new.ceklis_waktu := now(); end if;
    if new.views is not null then new.views_diisi := now(); end if;
  end if;
  return new;
end $$;
drop trigger if exists kreatif_konten_kpi on public.kreatif_konten;
create trigger kreatif_konten_kpi before insert or update on public.kreatif_konten
  for each row execute function public.kreatif_konten_kpi();

-- 4. Target dan isian bulanan ---------------------------------------------------------
create table if not exists public.kpi_sosmed_bulan (
  bulan date primary key check (extract(day from bulan) = 1),
  target_reels int not null default 35 check (target_reels >= 0),
  target_youtube int not null default 4 check (target_youtube >= 0),
  target_views int not null default 4500 check (target_views >= 0),
  target_followers int check (target_followers is null or target_followers >= 0),
  b1_persen numeric(5, 2) check (b1_persen is null or b1_persen between 0 and 100),
  b2_persen numeric(5, 2) check (b2_persen is null or b2_persen between 0 and 100),
  followers_baru int,
  a3_tepat int check (a3_tepat is null or a3_tepat >= 0),
  a3_total int check (a3_total is null or a3_total >= 0),
  laporan_dikirim timestamptz,
  laporan_oleh text,
  catatan text,
  dikunci boolean not null default false,
  dikunci_oleh text,
  dikunci_waktu timestamptz,
  hasil jsonb,
  diubah timestamptz not null default now(),
  diubah_oleh text default auth.email(),
  check (a3_tepat is null or a3_total is null or a3_tepat <= a3_total)
);

create or replace function public.kpi_sosmed_bulan_jaga() returns trigger
language plpgsql security definer set search_path = public as $$
declare kelola boolean := public.kreatif_kelola();
begin
  -- Kunci dan hasil hanya lewat kpi_sosmed_kunci (yang menyalakan penanda ini).
  if coalesce(current_setting('moscow.kpi_kunci', true), '') <> '1' then
    if tg_op = 'UPDATE' and old.dikunci then
      raise exception 'Laporan KPI bulan ini sudah dikunci. Minta manager membuka kunci dulu.';
    end if;
    if new.dikunci or new.hasil is not null then
      raise exception 'Kunci laporan hanya lewat tombol Kunci laporan.';
    end if;
    if not kelola and (tg_op = 'INSERT' or new.target_reels is distinct from old.target_reels or new.target_youtube is distinct from old.target_youtube
        or new.target_views is distinct from old.target_views or new.target_followers is distinct from old.target_followers) then
      raise exception 'Target hanya bisa diubah manager kreatif atau manajemen.';
    end if;
    -- Laporan bulanan dihitung saat pertama kali dikirim; kirim ulang tidak mengubah waktunya.
    if tg_op = 'UPDATE' and old.laporan_dikirim is not null then
      new.laporan_dikirim := old.laporan_dikirim; new.laporan_oleh := old.laporan_oleh;
    elsif new.laporan_dikirim is not null then
      -- Laporan bulanan baru bisa dikirim mulai hari terakhir bulan itu.
      if (now() at time zone 'Asia/Makassar')::date < (new.bulan + interval '1 month' - interval '1 day')::date then
        raise exception 'Laporan bulanan baru bisa dikirim mulai tanggal terakhir bulan itu.';
      end if;
      new.laporan_dikirim := now(); new.laporan_oleh := auth.email();
    end if;
  end if;
  new.diubah := now(); new.diubah_oleh := auth.email();
  return new;
end $$;
drop trigger if exists kpi_sosmed_bulan_jaga on public.kpi_sosmed_bulan;
create trigger kpi_sosmed_bulan_jaga before insert or update on public.kpi_sosmed_bulan
  for each row execute function public.kpi_sosmed_bulan_jaga();

-- Baris bulan dibuat otomatis dengan target bertahap (23 Des 2026, dinaikkan atas permintaan Iqbal):
-- Jan 2027: 35 reels / 4.500 views, Feb: 38 / 4.700, Mar dst.: 40 / 5.000 bila konten lolos checklist
-- bulan sebelumnya minimal 90%, kalau tidak 38. Bulan sebelum Jan 2027 = data awal tanpa bonus.
create or replace function public.kpi_sosmed_siapkan(p_bulan date) returns void
language plpgsql security definer set search_path = public as $$
declare b date := date_trunc('month', p_bulan)::date; tr int; tv int; c1 numeric;
begin
  if not public.kreatif_boleh() then raise exception 'Tidak punya akses.'; end if;
  if exists (select 1 from public.kpi_sosmed_bulan where bulan = b) then return; end if;
  if b <= date '2027-01-01' then tr := 35; tv := 4500;
  elsif b = date '2027-02-01' then tr := 38; tv := 4700;
  else
    tv := 5000;
    c1 := ((public.kpi_sosmed_hitung((b - interval '1 month')::date)) -> 'c1_persen')::numeric;
    tr := case when coalesce(c1, 0) >= 90 then 40 else 38 end;
  end if;
  perform set_config('moscow.kpi_kunci', '1', true);
  insert into public.kpi_sosmed_bulan (bulan, target_reels, target_views) values (b, tr, tv) on conflict (bulan) do nothing;
  perform set_config('moscow.kpi_kunci', '', true);
end $$;

-- 5. Hitung skor ----------------------------------------------------------------------
create or replace function public.kpi_sosmed_hitung(p_bulan date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  b date := date_trunc('month', p_bulan)::date;
  akhir date := (date_trunc('month', p_bulan) + interval '1 month')::date;
  r public.kpi_sosmed_bulan;
  t_reels int; t_yt int; t_views int; t_foll int;
  n_reels int; n_yt int; batal_reels int; batal_yt int; n_cek int; n_lolos int; n_viral int;
  d1 numeric; a1 numeric; a2 numeric; a3 numeric; a4 numeric; b1 numeric; b2 numeric; c1p numeric; c1 numeric; dd1 numeric; dd2 numeric;
  p numeric[]; skor numeric; bonus int; viral int; batas_lapor date;
begin
  if not public.kreatif_boleh() then raise exception 'Tidak punya akses.'; end if;
  select * into r from public.kpi_sosmed_bulan where bulan = b;
  if found and r.dikunci and r.hasil is not null then return r.hasil; end if;
  t_reels := coalesce(r.target_reels, case when b <= date '2027-01-01' then 35 when b = date '2027-02-01' then 38 else 40 end);
  t_yt := coalesce(r.target_youtube, 4);
  t_views := coalesce(r.target_views, case when b <= date '2027-01-01' then 4500 when b = date '2027-02-01' then 4700 else 5000 end);
  t_foll := r.target_followers;

  with k as (
    select jenis, status, materi_telat, tgl_tayang, views, public.kreatif_konten_lolos(ceklis, cek_manager) lolos,
           (ditayangkan at time zone 'Asia/Makassar')::date tgl
    from public.kreatif_konten
  )
  select count(*) filter (where status = 'tayang' and jenis = 'reels' and tgl >= b and tgl < akhir),
         count(*) filter (where status = 'tayang' and jenis = 'youtube' and tgl >= b and tgl < akhir),
         count(*) filter (where status <> 'tayang' and materi_telat and jenis = 'reels' and tgl_tayang >= b and tgl_tayang < akhir),
         count(*) filter (where status <> 'tayang' and materi_telat and jenis = 'youtube' and tgl_tayang >= b and tgl_tayang < akhir),
         count(*) filter (where status = 'tayang' and jenis in ('reels', 'youtube') and tgl >= b and tgl < akhir),
         count(*) filter (where status = 'tayang' and jenis in ('reels', 'youtube') and tgl >= b and tgl < akhir and lolos),
         count(*) filter (where status = 'tayang' and jenis = 'reels' and tgl >= b and tgl < akhir and views >= 100000),
         percentile_cont(0.5) within group (order by views) filter (where status = 'tayang' and jenis = 'reels' and tgl >= b and tgl < akhir and views is not null)
    into n_reels, n_yt, batal_reels, batal_yt, n_cek, n_lolos, n_viral, d1
  from k;

  -- Capaian tiap indikator (persen, maksimal 100).
  a1 := case when greatest(t_reels - batal_reels, 0) = 0 then 100 else least(n_reels * 100.0 / (t_reels - batal_reels), 100) end;
  a2 := case when greatest(t_yt - batal_yt, 0) = 0 then 100 else least(n_yt * 100.0 / (t_yt - batal_yt), 100) end;
  a3 := case when r.a3_total is null then 0 when r.a3_total = 0 then 100 else least(coalesce(r.a3_tepat, 0) * 100.0 / r.a3_total, 100) end;
  batas_lapor := (akhir + 2);   -- paling lambat tanggal 3 bulan berikutnya
  a4 := case when r.laporan_dikirim is not null and (r.laporan_dikirim at time zone 'Asia/Makassar')::date <= batas_lapor then 100 else 0 end;
  b1 := case when r.b1_persen is null then 0 else least(r.b1_persen * 100.0 / 90, 100) end;
  b2 := case when r.b2_persen is null then 0 else least(r.b2_persen * 100.0 / 95, 100) end;
  c1p := case when n_cek = 0 then null else n_lolos * 100.0 / n_cek end;
  c1 := case when c1p is null then 0 else least(c1p * 100.0 / 90, 100) end;
  dd1 := case when d1 is null or t_views = 0 then 0 else least(d1 * 100.0 / t_views, 100) end;
  dd2 := case when t_foll is null or t_foll = 0 or r.followers_baru is null then 0 else greatest(least(r.followers_baru * 100.0 / t_foll, 100), 0) end;

  -- Poin = capaian x bobot, dibulatkan 1 desimal per indikator.
  p := array[round(a1 * 0.15, 1), round(a2 * 0.05, 1), round(a3 * 0.05, 1), round(a4 * 0.05, 1),
             round(b1 * 0.15, 1), round(b2 * 0.10, 1), round(c1 * 0.20, 1), round(dd1 * 0.15, 1), round(dd2 * 0.10, 1)];
  skor := p[1] + p[2] + p[3] + p[4] + p[5] + p[6] + p[7] + p[8] + p[9];
  bonus := case when skor >= 85 then 500000 when skor >= 70 then 350000 when skor >= 50 then 200000 else 0 end;
  -- Konten lolos checklist di bawah 70%: bonus skor paling tinggi Rp200.000.
  if c1p is not null and c1p < 70 then bonus := least(bonus, 200000); end if;
  viral := least(n_viral, 2) * 100000;
  -- Sebelum Januari 2027 hanya data awal (baseline): skor tetap dihitung, bonus tidak berlaku.
  if b < date '2027-01-01' then bonus := 0; viral := 0; end if;

  return jsonb_build_object(
    'bulan', b, 'dikunci', coalesce(r.dikunci, false), 'skor', skor, 'bonus_skor', bonus, 'bonus_viral', viral, 'bonus_total', bonus + viral,
    'c1_persen', round(c1p, 1), 'baseline', b < date '2027-01-01',
    'n_cek_isi', (select count(*) from public.kreatif_konten kk where kk.status = 'tayang' and kk.jenis in ('reels', 'youtube')
                  and (kk.ditayangkan at time zone 'Asia/Makassar')::date >= b and (kk.ditayangkan at time zone 'Asia/Makassar')::date < akhir
                  and (kk.ceklis is not null or kk.cek_manager is not null)),
    'batas_lapor', batas_lapor, 'laporan_dikirim', r.laporan_dikirim,
    'indikator', jsonb_build_array(
      jsonb_build_object('kode', 'A1', 'nama', 'Reels tayang sesuai kalender', 'hasil', n_reels, 'target', greatest(t_reels - batal_reels, 0), 'catatan', case when batal_reels > 0 then batal_reels || ' batal karena materi telat' end, 'capaian', round(a1, 1), 'bobot', 15, 'poin', p[1]),
      jsonb_build_object('kode', 'A2', 'nama', 'Video YouTube tayang', 'hasil', n_yt, 'target', greatest(t_yt - batal_yt, 0), 'capaian', round(a2, 1), 'bobot', 5, 'poin', p[2]),
      jsonb_build_object('kode', 'A3', 'nama', 'Permintaan foto dan desain tepat waktu', 'hasil', case when r.a3_total is null then null else coalesce(r.a3_tepat, 0) || ' dari ' || r.a3_total end, 'target', '100%', 'capaian', round(a3, 1), 'bobot', 5, 'poin', p[3]),
      jsonb_build_object('kode', 'A4', 'nama', 'Laporan bulanan dikirim', 'hasil', case when r.laporan_dikirim is null then null else to_char(r.laporan_dikirim at time zone 'Asia/Makassar', 'DD-MM-YYYY') end, 'target', 'paling lambat ' || to_char(batas_lapor, 'DD-MM-YYYY'), 'capaian', round(a4, 1), 'bobot', 5, 'poin', p[4]),
      jsonb_build_object('kode', 'B1', 'nama', 'DM dibalas maksimal 2 jam', 'hasil', r.b1_persen, 'target', 90, 'satuan', '%', 'capaian', round(b1, 1), 'bobot', 15, 'poin', p[5]),
      jsonb_build_object('kode', 'B2', 'nama', 'Komentar dibalas maksimal 1x24 jam', 'hasil', r.b2_persen, 'target', 95, 'satuan', '%', 'capaian', round(b2, 1), 'bobot', 10, 'poin', p[6]),
      jsonb_build_object('kode', 'C1', 'nama', 'Konten lolos checklist kualitas', 'hasil', round(c1p, 1), 'target', 90, 'satuan', '%', 'catatan', n_lolos || ' lolos dari ' || n_cek || ' konten tayang', 'capaian', round(c1, 1), 'bobot', 20, 'poin', p[7]),
      jsonb_build_object('kode', 'D1', 'nama', 'Nilai tengah views reels', 'hasil', round(d1), 'target', t_views, 'capaian', round(dd1, 1), 'bobot', 15, 'poin', p[8]),
      jsonb_build_object('kode', 'D2', 'nama', 'Followers baru bersih @moscowpaint', 'hasil', r.followers_baru, 'target', t_foll, 'catatan', case when t_foll is null then 'target belum diisi manager' end, 'capaian', round(dd2, 1), 'bobot', 10, 'poin', p[9])
    ),
    'viral', n_viral
  );
end $$;

-- 6. Kunci hasil akhir bulan ----------------------------------------------------------
create or replace function public.kpi_sosmed_kunci(p_bulan date, p_kunci boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
declare b date := date_trunc('month', p_bulan)::date; h jsonb; kini date := (now() at time zone 'Asia/Makassar')::date;
begin
  if not public.kreatif_kelola() then raise exception 'Hanya manager kreatif atau manajemen yang bisa mengunci laporan.'; end if;
  perform public.kpi_sosmed_siapkan(b);
  perform set_config('moscow.kpi_kunci', '1', true);
  if p_kunci then
    if kini < (b + interval '1 month')::date then raise exception 'Laporan baru bisa dikunci setelah bulannya selesai.'; end if;
    h := public.kpi_sosmed_hitung(b);
    update public.kpi_sosmed_bulan set dikunci = true, hasil = jsonb_set(h, '{dikunci}', 'true'::jsonb), dikunci_oleh = auth.email(), dikunci_waktu = now()
      where bulan = b and not dikunci;
  else
    update public.kpi_sosmed_bulan set dikunci = false, hasil = null, dikunci_oleh = auth.email(), dikunci_waktu = now()
      where bulan = b and dikunci;
  end if;
  perform set_config('moscow.kpi_kunci', '', true);
  return public.kpi_sosmed_hitung(b);
end $$;

-- 7. Hak akses ------------------------------------------------------------------------
alter table public.kreatif_anggota enable row level security;
alter table public.kreatif_konten enable row level security;
alter table public.kreatif_log enable row level security;
alter table public.kreatif_target enable row level security;
alter table public.kreatif_catatan enable row level security;
alter table public.kpi_sosmed_petugas enable row level security;
alter table public.kpi_sosmed_bulan enable row level security;

drop policy if exists baca on public.kreatif_anggota;
drop policy if exists kelola on public.kreatif_anggota;
create policy baca on public.kreatif_anggota for select to authenticated using (public.kreatif_boleh());
create policy kelola on public.kreatif_anggota for all to authenticated using (public.kreatif_kelola()) with check (public.kreatif_kelola());

drop policy if exists baca on public.kreatif_konten;
drop policy if exists tambah on public.kreatif_konten;
drop policy if exists ubah on public.kreatif_konten;
drop policy if exists hapus on public.kreatif_konten;
create policy baca on public.kreatif_konten for select to authenticated using (public.kreatif_boleh());
create policy tambah on public.kreatif_konten for insert to authenticated with check (public.kreatif_kelola());
create policy ubah on public.kreatif_konten for update to authenticated using (public.kreatif_boleh()) with check (public.kreatif_boleh());
create policy hapus on public.kreatif_konten for delete to authenticated using (public.kreatif_kelola());

drop policy if exists baca on public.kreatif_log;
create policy baca on public.kreatif_log for select to authenticated using (public.kreatif_boleh());

drop policy if exists baca on public.kreatif_target;
drop policy if exists kelola on public.kreatif_target;
create policy baca on public.kreatif_target for select to authenticated using (public.kreatif_boleh());
create policy kelola on public.kreatif_target for all to authenticated using (public.kreatif_kelola()) with check (public.kreatif_kelola());

drop policy if exists baca on public.kreatif_catatan;
drop policy if exists tambah on public.kreatif_catatan;
drop policy if exists hapus on public.kreatif_catatan;
create policy baca on public.kreatif_catatan for select to authenticated using (public.kreatif_boleh());
create policy tambah on public.kreatif_catatan for insert to authenticated with check (public.kreatif_boleh());
create policy hapus on public.kreatif_catatan for delete to authenticated using (public.kreatif_kelola() or oleh = auth.email());

drop policy if exists baca on public.kpi_sosmed_petugas;
drop policy if exists kelola on public.kpi_sosmed_petugas;
create policy baca on public.kpi_sosmed_petugas for select to authenticated using (public.kreatif_boleh());
create policy kelola on public.kpi_sosmed_petugas for all to authenticated using (public.peran_saya() = 'manajemen') with check (public.peran_saya() = 'manajemen');

drop policy if exists baca on public.kpi_sosmed_bulan;
drop policy if exists tambah on public.kpi_sosmed_bulan;
drop policy if exists ubah on public.kpi_sosmed_bulan;
create policy baca on public.kpi_sosmed_bulan for select to authenticated using (public.kreatif_boleh());
create policy tambah on public.kpi_sosmed_bulan for insert to authenticated with check (public.kreatif_kelola());
create policy ubah on public.kpi_sosmed_bulan for update to authenticated using (public.kreatif_boleh()) with check (public.kreatif_boleh());

grant select, insert, update, delete on public.kreatif_anggota, public.kreatif_konten, public.kreatif_target, public.kreatif_catatan to authenticated;
grant select on public.kreatif_log to authenticated;
grant select, insert, update, delete on public.kpi_sosmed_petugas to authenticated;
grant select, insert, update on public.kpi_sosmed_bulan to authenticated;
revoke all on function public.kpi_sosmed_hitung(date), public.kpi_sosmed_kunci(date, boolean), public.kpi_sosmed_siapkan(date), public.sosmed_petugas_saya() from public, anon;
grant execute on function public.kpi_sosmed_hitung(date), public.kpi_sosmed_kunci(date, boolean), public.kpi_sosmed_siapkan(date), public.sosmed_petugas_saya() to authenticated;
grant execute on function public.kreatif_konten_lolos(jsonb, text) to authenticated;

-- 8. Petugas media sosial didaftarkan langsung di database (email tidak ditulis di repo publik):
--    insert into public.kpi_sosmed_petugas (email, nama) values ('<email>', '<nama>') on conflict (email) do nothing;
