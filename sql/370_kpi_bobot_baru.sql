-- =====================================================================
-- 370 — KPI Media Sosial: bobot baru (disetujui manajemen Moscow Supplies 24 Des 2026, berlaku Januari 2027)
--   Reels lolos checklist 45% · YouTube 10% · nilai tengah views tanpa iklan 15% · balas DM & komentar 25% · followers 5%.
--   * Hanya reels yang lolos checklist (atau diloloskan manager) masuk hitungan jumlah. Batas bonus "lolos di bawah 70%" dihapus.
--   * Laporan bulanan tidak dinilai lagi, tapi jadi syarat bonus cair: belum dikirim = bonus_ditahan.
--   * Bonus viral: Rp100.000 per reels tembus 25.000 views tanpa iklan, maksimal 2.
--   * Target reels tetap: Jan 35, Feb 38, Mar dan seterusnya 40. Target followers bawaan 600.
-- Laporan yang sudah dikunci tidak berubah (hasil tersimpan).
-- =====================================================================
create or replace function public.kpi_sosmed_siapkan(p_bulan date) returns void
language plpgsql security definer set search_path = public as $$
declare b date := date_trunc('month', p_bulan)::date; tr int; tv int;
begin
  if not public.kreatif_boleh() then raise exception 'Tidak punya akses.'; end if;
  if exists (select 1 from public.kpi_sosmed_bulan where bulan = b) then return; end if;
  if b <= date '2027-01-01' then tr := 35; tv := 4500;
  elsif b = date '2027-02-01' then tr := 38; tv := 4700;
  else tr := 40; tv := 5000;
  end if;
  perform set_config('moscow.kpi_kunci', '1', true);
  insert into public.kpi_sosmed_bulan (bulan, target_reels, target_views, target_followers) values (b, tr, tv, 600) on conflict (bulan) do nothing;
  perform set_config('moscow.kpi_kunci', '', true);
end $$;

create or replace function public.kpi_sosmed_hitung(p_bulan date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  b date := date_trunc('month', p_bulan)::date;
  akhir date := (date_trunc('month', p_bulan) + interval '1 month')::date;
  r public.kpi_sosmed_bulan;
  t_reels int; t_yt int; t_views int; t_foll int;
  n_reels int; n_lolos int; n_isi int; n_yt int; batal_reels int; batal_yt int; n_viral int; med numeric;
  c_reels numeric; c_yt numeric; c_views numeric; c_dm numeric; c_kom numeric; c_balas numeric; c_foll numeric;
  p numeric[]; skor numeric; bonus int; viral int; batas_lapor date; dasar boolean := b < date '2027-01-01';
begin
  if not public.kreatif_boleh() then raise exception 'Tidak punya akses.'; end if;
  select * into r from public.kpi_sosmed_bulan where bulan = b;
  if found and r.dikunci and r.hasil is not null then return r.hasil; end if;
  t_reels := coalesce(r.target_reels, case when b <= date '2027-01-01' then 35 when b = date '2027-02-01' then 38 else 40 end);
  t_yt := coalesce(r.target_youtube, 4);
  t_views := coalesce(r.target_views, case when b <= date '2027-01-01' then 4500 when b = date '2027-02-01' then 4700 else 5000 end);
  t_foll := r.target_followers;
  batas_lapor := akhir + 2;   -- paling lambat tanggal 3 bulan berikutnya

  with k as (
    select jenis, status, materi_telat, tgl_tayang, views, (ceklis is not null or cek_manager is not null) isi,
           public.kreatif_konten_lolos(ceklis, cek_manager) lolos, (ditayangkan at time zone 'Asia/Makassar')::date tgl
    from public.kreatif_konten
  )
  select count(*) filter (where status = 'tayang' and jenis = 'reels' and tgl >= b and tgl < akhir),
         count(*) filter (where status = 'tayang' and jenis = 'reels' and tgl >= b and tgl < akhir and lolos),
         count(*) filter (where status = 'tayang' and jenis = 'reels' and tgl >= b and tgl < akhir and isi),
         count(*) filter (where status = 'tayang' and jenis = 'youtube' and tgl >= b and tgl < akhir),
         count(*) filter (where status <> 'tayang' and materi_telat and jenis = 'reels' and tgl_tayang >= b and tgl_tayang < akhir),
         count(*) filter (where status <> 'tayang' and materi_telat and jenis = 'youtube' and tgl_tayang >= b and tgl_tayang < akhir),
         count(*) filter (where status = 'tayang' and jenis = 'reels' and tgl >= b and tgl < akhir and views >= 25000),
         percentile_cont(0.5) within group (order by views) filter (where status = 'tayang' and jenis = 'reels' and tgl >= b and tgl < akhir and views is not null)
    into n_reels, n_lolos, n_isi, n_yt, batal_reels, batal_yt, n_viral, med
  from k;

  -- Capaian tiap indikator (persen, maksimal 100).
  c_reels := case when greatest(t_reels - batal_reels, 0) = 0 then 100 else least(n_lolos * 100.0 / (t_reels - batal_reels), 100) end;
  c_yt := case when greatest(t_yt - batal_yt, 0) = 0 then 100 else least(n_yt * 100.0 / (t_yt - batal_yt), 100) end;
  c_views := case when med is null or t_views = 0 then 0 else least(med * 100.0 / t_views, 100) end;
  c_dm := case when r.b1_persen is null then 0 else least(r.b1_persen * 100.0 / 90, 100) end;
  c_kom := case when r.b2_persen is null then 0 else least(r.b2_persen * 100.0 / 95, 100) end;
  c_balas := (c_dm + c_kom) / 2;
  c_foll := case when t_foll is null or t_foll = 0 or r.followers_baru is null then 0 else greatest(least(r.followers_baru * 100.0 / t_foll, 100), 0) end;

  -- Poin = capaian x bobot, dibulatkan 1 desimal per indikator.
  p := array[round(c_reels * 0.45, 1), round(c_yt * 0.10, 1), round(c_views * 0.15, 1), round(c_balas * 0.25, 1), round(c_foll * 0.05, 1)];
  skor := p[1] + p[2] + p[3] + p[4] + p[5];
  bonus := case when skor >= 85 then 500000 when skor >= 70 then 350000 when skor >= 50 then 200000 else 0 end;
  viral := least(n_viral, 2) * 100000;
  -- Sebelum Januari 2027 hanya data awal: skor tetap dihitung, bonus tidak berlaku.
  if dasar then bonus := 0; viral := 0; end if;

  return jsonb_build_object(
    'versi', 2, 'bulan', b, 'dikunci', coalesce(r.dikunci, false), 'skor', skor, 'bonus_skor', bonus, 'bonus_viral', viral, 'bonus_total', bonus + viral,
    'baseline', dasar, 'n_reels', n_reels, 'n_lolos', n_lolos, 'n_belum_cek', n_reels - n_isi, 'n_cek_isi', n_isi, 'c1_persen', null,
    'batas_lapor', batas_lapor, 'laporan_dikirim', r.laporan_dikirim,
    'bonus_ditahan', (not dasar and r.laporan_dikirim is null and bonus + viral > 0),
    'viral', n_viral, 'batas_viral', 25000,
    'indikator', jsonb_build_array(
      jsonb_build_object('kode', '1', 'nama', 'Reels tayang yang lolos checklist', 'hasil', n_lolos, 'target', greatest(t_reels - batal_reels, 0),
        'catatan', n_reels || ' reels tayang' || case when n_reels > n_isi then ', ' || (n_reels - n_isi) || ' belum diisi checklist' else '' end || case when batal_reels > 0 then ', target dikurangi ' || batal_reels || ' karena materi telat' else '' end,
        'capaian', round(c_reels, 1), 'bobot', 45, 'poin', p[1]),
      jsonb_build_object('kode', '2', 'nama', 'Video YouTube tayang', 'hasil', n_yt, 'target', greatest(t_yt - batal_yt, 0), 'capaian', round(c_yt, 1), 'bobot', 10, 'poin', p[2]),
      jsonb_build_object('kode', '3', 'nama', 'Nilai tengah views reels (tanpa iklan)', 'hasil', round(med), 'target', t_views, 'capaian', round(c_views, 1), 'bobot', 15, 'poin', p[3]),
      jsonb_build_object('kode', '4', 'nama', 'Balas DM dan komentar',
        'hasil', case when r.b1_persen is null and r.b2_persen is null then null else 'DM ' || coalesce(trim_scale(r.b1_persen)::text || '%', 'belum') || ' · komentar ' || coalesce(trim_scale(r.b2_persen)::text || '%', 'belum') end,
        'target', 'DM 90% · komentar 95%', 'catatan', 'DM maks. 2 jam, komentar maks. 1x24 jam, dirata-rata', 'capaian', round(c_balas, 1), 'bobot', 25, 'poin', p[4]),
      jsonb_build_object('kode', '5', 'nama', 'Followers baru bersih @moscowpaint', 'hasil', r.followers_baru, 'target', t_foll,
        'catatan', case when t_foll is null then 'target belum diisi manager' end, 'capaian', round(c_foll, 1), 'bobot', 5, 'poin', p[5])
    )
  );
end $$;

-- Target followers Januari 2027 sesuai KPI yang disetujui.
do $$ begin
  perform set_config('moscow.kpi_kunci', '1', true);
  update public.kpi_sosmed_bulan set target_followers = 600 where bulan = date '2027-01-01' and target_followers is null and not dikunci;
  perform set_config('moscow.kpi_kunci', '', true);
end $$;

insert into public.sql_terpasang (file, dipasang, cara) values ('370_kpi_bobot_baru.sql', now(), 'Claude') on conflict (file) do nothing;
