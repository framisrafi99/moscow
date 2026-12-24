-- =====================================================================
-- 369 — Data Instagram otomatis untuk KPI Media Sosial
--   * ig_sambungan  : satu baris, menyimpan token akses Instagram (Instagram API with Instagram Login).
--                     Token TIDAK bisa dibaca dari aplikasi (RLS tanpa policy, grant dicabut);
--                     hanya Edge Function "ig-tarik" (kunci server) yang membacanya.
--   * ig_media      : reels/postingan @moscowpaint beserta views, likes, komentar terbaru.
--   * ig_followers_harian : jumlah followers per hari (WITA), dasar hitung followers baru bersih.
--   * kreatif_konten.ig_media_id : konten di aplikasi yang sudah tersambung ke postingan Instagram;
--                     views-nya diisi otomatis dan tidak diketik manual lagi.
--   * kpi_sosmed_bulan.followers_baru diisi otomatis (followers akhir bulan - followers akhir bulan lalu)
--     selama laporan bulan itu belum dikunci.
-- Jadwal: pg_cron "ig-tarik" tiap 6 jam memanggil Edge Function ig-tarik (header x-moscow-robot-kunci).
-- Token baru diisi manajemen lewat Manager Kreatif › KPI Media Sosial › Sambungan Instagram.
-- =====================================================================

-- 1. Tabel --------------------------------------------------------------
create table if not exists public.ig_sambungan (
  id int primary key default 1 check (id = 1),
  token text,
  ig_user_id text,
  username text,
  token_disimpan timestamptz,
  token_disimpan_oleh text,
  token_berlaku_sampai timestamptz,
  terakhir_tarik timestamptz,
  terakhir_berhasil timestamptz,
  terakhir_hasil text,
  gagal_berturut int not null default 0
);
alter table public.ig_sambungan enable row level security;
revoke all on public.ig_sambungan from anon, authenticated;

create table if not exists public.ig_media (
  id text primary key,
  shortcode text,
  permalink text,
  jenis text,            -- media_product_type: REELS / FEED / STORY
  tipe text,             -- media_type: VIDEO / IMAGE / CAROUSEL_ALBUM
  tayang timestamptz,
  caption text,
  views int,
  likes int,
  komentar int,
  diperbarui timestamptz not null default now()
);
create index if not exists ig_media_shortcode on public.ig_media (shortcode);
create index if not exists ig_media_tayang on public.ig_media (tayang desc);
alter table public.ig_media enable row level security;
drop policy if exists baca on public.ig_media;
create policy baca on public.ig_media for select to authenticated using (public.kreatif_boleh());
revoke insert, update, delete on public.ig_media from anon, authenticated;

create table if not exists public.ig_followers_harian (
  tanggal date primary key,
  followers int not null,
  dicatat timestamptz not null default now()
);
alter table public.ig_followers_harian enable row level security;
drop policy if exists baca on public.ig_followers_harian;
create policy baca on public.ig_followers_harian for select to authenticated using (public.kreatif_boleh());
revoke insert, update, delete on public.ig_followers_harian from anon, authenticated;

alter table public.kreatif_konten add column if not exists ig_media_id text;
create index if not exists kreatif_konten_ig on public.kreatif_konten (ig_media_id);

-- Shortcode dari link Instagram: .../reel/ABC123/, .../p/ABC123/, .../tv/ABC123/
create or replace function public.ig_shortcode(p_link text) returns text
language sql immutable set search_path = '' as $$
  select (regexp_match(coalesce(p_link, ''), 'instagram\.com/(?:[A-Za-z0-9_.]+/)?(?:reels?|p|tv)/([A-Za-z0-9_-]+)'))[1]
$$;

-- Views konten yang tersambung ke Instagram hanya boleh diubah robot (bukan diketik manual).
create or replace function public.kreatif_konten_ig_jaga() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if coalesce(current_setting('moscow.ig_robot', true), '') <> '1' then
    if new.ig_media_id is distinct from old.ig_media_id then new.ig_media_id := old.ig_media_id; end if;
    if old.ig_media_id is not null and new.views is distinct from old.views then new.views := old.views; end if;
    -- Link diganti: sambungan lama dilepas, nanti dicocokkan ulang oleh robot.
    if new.link_tayang is distinct from old.link_tayang then new.ig_media_id := null; end if;
  end if;
  return new;
end $$;
drop trigger if exists kreatif_konten_ig_jaga on public.kreatif_konten;
create trigger kreatif_konten_ig_jaga before update on public.kreatif_konten
  for each row execute function public.kreatif_konten_ig_jaga();

-- 2. Simpan hasil tarik (dipanggil Edge Function dengan kunci server) ----------------
-- p: {ok, pesan, user:{id,username,followers}, media:[{id,shortcode,permalink,jenis,tipe,tayang,caption,views,likes,komentar}],
--     token_baru, berlaku_detik}
create or replace function public.ig_simpan_hasil(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  hari date := (now() at time zone 'Asia/Makassar')::date;
  bln date := date_trunc('month', hari)::date;
  n_media int := 0; n_konten int := 0; n_belum int := 0;
  f_akhir int; f_awal int; gagal int;
begin
  if not coalesce((p ->> 'ok')::boolean, false) then
    update ig_sambungan set terakhir_tarik = now(), terakhir_hasil = left(coalesce(p ->> 'pesan', 'gagal'), 300),
      gagal_berturut = gagal_berturut + 1 where id = 1 returning gagal_berturut into gagal;
    -- Kabar ke grup hanya pada kegagalan pertama, supaya tidak berulang tiap 6 jam.
    if gagal = 1 then
      insert into efek_antre (jenis, data) values ('tg', jsonb_build_object('teks',
        '⚠️ <b>DATA INSTAGRAM BELUM MASUK</b>' || chr(10) || 'Views dan followers untuk KPI Media Sosial gagal diambil.' || chr(10) ||
        'Sebab: ' || replace(replace(left(coalesce(p ->> 'pesan', '-'), 200), '<', '&lt;'), '>', '&gt;') || chr(10) ||
        'Cek menu Manager Kreatif › KPI Media Sosial › Sambungan Instagram.'));
    end if;
    return jsonb_build_object('ok', false);
  end if;

  perform set_config('moscow.ig_robot', '1', true);

  update ig_sambungan set
    ig_user_id = coalesce(p -> 'user' ->> 'id', ig_user_id),
    username = coalesce(p -> 'user' ->> 'username', username),
    token = coalesce(nullif(p ->> 'token_baru', ''), token),
    token_berlaku_sampai = case when nullif(p ->> 'token_baru', '') is not null and (p ->> 'berlaku_detik') is not null
      then now() + ((p ->> 'berlaku_detik')::int * interval '1 second') else token_berlaku_sampai end,
    terakhir_tarik = now(), terakhir_berhasil = now(), gagal_berturut = 0
  where id = 1;

  -- Media
  insert into ig_media (id, shortcode, permalink, jenis, tipe, tayang, caption, views, likes, komentar, diperbarui)
  select m ->> 'id', m ->> 'shortcode', m ->> 'permalink', m ->> 'jenis', m ->> 'tipe', (m ->> 'tayang')::timestamptz,
         left(m ->> 'caption', 500), (m ->> 'views')::int, (m ->> 'likes')::int, (m ->> 'komentar')::int, now()
  from jsonb_array_elements(coalesce(p -> 'media', '[]'::jsonb)) m
  where m ->> 'id' is not null
  on conflict (id) do update set shortcode = excluded.shortcode, permalink = excluded.permalink, jenis = excluded.jenis,
    tipe = excluded.tipe, tayang = excluded.tayang, caption = excluded.caption,
    views = coalesce(excluded.views, ig_media.views), likes = coalesce(excluded.likes, ig_media.likes),
    komentar = coalesce(excluded.komentar, ig_media.komentar), diperbarui = now();
  get diagnostics n_media = row_count;

  -- Sambungkan konten aplikasi ke postingan lewat shortcode di link tayang (sekali sambung, tetap).
  update kreatif_konten k set ig_media_id = m.id
  from ig_media m
  where k.ig_media_id is null and k.link_tayang is not null and public.ig_shortcode(k.link_tayang) = m.shortcode;

  -- Views otomatis, kecuali bulan tayangnya sudah dikunci.
  update kreatif_konten k set views = m.views
  from ig_media m
  where k.ig_media_id = m.id and m.views is not null and k.views is distinct from m.views
    and not exists (select 1 from kpi_sosmed_bulan b where b.dikunci
                    and b.bulan = date_trunc('month', coalesce(k.tgl_tayang, (k.ditayangkan at time zone 'Asia/Makassar')::date))::date);
  get diagnostics n_konten = row_count;

  -- Reels 60 hari terakhir yang belum tercatat di aplikasi (ditampilkan sebagai pengingat, tidak dibuat otomatis).
  select count(*) into n_belum from ig_media m
  where m.jenis = 'REELS' and m.tayang >= now() - interval '60 days'
    and not exists (select 1 from kreatif_konten k where k.ig_media_id = m.id);

  -- Followers harian dan followers baru bulan berjalan.
  if (p -> 'user' ->> 'followers') is not null then
    insert into ig_followers_harian (tanggal, followers) values (hari, (p -> 'user' ->> 'followers')::int)
    on conflict (tanggal) do update set followers = excluded.followers, dicatat = now();
  end if;
  select followers into f_akhir from ig_followers_harian where tanggal <= hari order by tanggal desc limit 1;
  select followers into f_awal from ig_followers_harian where tanggal < bln order by tanggal desc limit 1;
  if f_akhir is not null and f_awal is not null then
    update kpi_sosmed_bulan set followers_baru = f_akhir - f_awal
    where bulan = bln and not dikunci and followers_baru is distinct from f_akhir - f_awal;
  end if;
  -- Bulan lalu: angka akhir dibetulkan sekali lagi selama belum dikunci (tarik terakhir di bulan lalu bisa terlewat).
  select followers into f_akhir from ig_followers_harian where tanggal < bln order by tanggal desc limit 1;
  select followers into f_awal from ig_followers_harian where tanggal < (bln - interval '1 month')::date order by tanggal desc limit 1;
  if f_akhir is not null and f_awal is not null then
    update kpi_sosmed_bulan set followers_baru = f_akhir - f_awal
    where bulan = (bln - interval '1 month')::date and not dikunci and followers_baru is distinct from f_akhir - f_awal;
  end if;

  update ig_sambungan set terakhir_hasil = n_media || ' postingan diperbarui, ' || n_konten || ' views konten berubah'
    || case when n_belum > 0 then ', ' || n_belum || ' reels belum tercatat di aplikasi' else '' end
  where id = 1;
  perform set_config('moscow.ig_robot', '', true);
  return jsonb_build_object('ok', true, 'media', n_media, 'konten', n_konten, 'belum_tercatat', n_belum);
end $$;
revoke all on function public.ig_simpan_hasil(jsonb) from public, anon, authenticated;
grant execute on function public.ig_simpan_hasil(jsonb) to service_role;  -- hanya Edge Function ig-tarik
grant select, update on public.ig_sambungan to service_role;

-- 3. Panggil robot sekarang (dipakai jadwal dan tombol) ---------------------------------
create or replace function public._ig_panggil() returns void
language plpgsql security definer set search_path = public as $$
begin
  perform net.http_post(url := 'https://ufhuvwfudblbyrwzugaa.supabase.co/functions/v1/ig-tarik',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-moscow-robot-kunci', (select kunci from public.robot_kunci where id = 1)),
    body := '{}'::jsonb, timeout_milliseconds := 60000);
end $$;
revoke all on function public._ig_panggil() from public, anon, authenticated;

-- Token baru dari manajemen. Token tidak pernah dikembalikan ke aplikasi.
create or replace function public.ig_simpan_token(p_token text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare t text := btrim(coalesce(p_token, ''));
begin
  if public.peran_saya() is distinct from 'manajemen' then
    raise exception 'Token Instagram hanya bisa diisi manajemen Moscow Supplies.';
  end if;
  if length(t) < 40 or t ~ '\s' then
    raise exception 'Token tidak dikenali. Salin ulang token dari halaman Meta for Developers tanpa spasi.';
  end if;
  insert into ig_sambungan (id, token, token_disimpan, token_disimpan_oleh, token_berlaku_sampai, terakhir_hasil, gagal_berturut)
  values (1, t, now(), auth.email(), now() + interval '60 days', 'Token baru disimpan, menunggu tarik pertama', 0)
  on conflict (id) do update set token = excluded.token, token_disimpan = excluded.token_disimpan,
    token_disimpan_oleh = excluded.token_disimpan_oleh, token_berlaku_sampai = excluded.token_berlaku_sampai,
    terakhir_hasil = excluded.terakhir_hasil, gagal_berturut = 0;
  perform public._ig_panggil();
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.ig_simpan_token(text) from public, anon;
grant execute on function public.ig_simpan_token(text) to authenticated;

-- Tombol "Ambil sekarang" untuk manager / manajemen. Dibatasi sekali per 2 menit supaya klik berulang tidak menumpuk.
create or replace function public.ig_tarik_sekarang() returns jsonb
language plpgsql security definer set search_path = public as $$
declare s ig_sambungan;
begin
  if not public.kreatif_kelola() then raise exception 'Hanya manager kreatif atau manajemen.'; end if;
  select * into s from ig_sambungan where id = 1;
  if s.token is null then raise exception 'Instagram belum disambungkan.'; end if;
  if s.terakhir_tarik is not null and s.terakhir_tarik > now() - interval '2 minutes' then
    return jsonb_build_object('ok', true, 'pesan', 'Baru saja diambil. Tunggu sebentar lalu muat ulang.');
  end if;
  update ig_sambungan set terakhir_tarik = now(), terakhir_hasil = 'Sedang mengambil data…' where id = 1;
  perform public._ig_panggil();
  return jsonb_build_object('ok', true, 'pesan', 'Sedang mengambil data dari Instagram. Muat ulang dalam 1 menit.');
end $$;
revoke all on function public.ig_tarik_sekarang() from public, anon;
grant execute on function public.ig_tarik_sekarang() to authenticated;

-- Status untuk layar KPI (tanpa token).
create or replace function public.ig_status() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare s ig_sambungan; f record; n_belum int;
begin
  if not public.kreatif_boleh() then return null; end if;
  select * into s from ig_sambungan where id = 1;
  select tanggal, followers into f from ig_followers_harian order by tanggal desc limit 1;
  select count(*) into n_belum from ig_media m
  where m.jenis = 'REELS' and m.tayang >= now() - interval '60 days'
    and not exists (select 1 from kreatif_konten k where k.ig_media_id = m.id);
  return jsonb_build_object(
    'terhubung', s.token is not null, 'username', s.username,
    'terakhir_tarik', s.terakhir_tarik, 'terakhir_berhasil', s.terakhir_berhasil, 'hasil', s.terakhir_hasil,
    'gagal', coalesce(s.gagal_berturut, 0), 'berlaku_sampai', s.token_berlaku_sampai,
    'followers', f.followers, 'followers_tanggal', f.tanggal, 'belum_tercatat', n_belum);
end $$;
revoke all on function public.ig_status() from public, anon;
grant execute on function public.ig_status() to authenticated;

-- 4. Jadwal: tiap 6 jam (menit 23) -------------------------------------------------------
select cron.unschedule('ig-tarik') where exists (select 1 from cron.job where jobname = 'ig-tarik');
select cron.schedule('ig-tarik', '23 */6 * * *', $c$
  select public._ig_panggil() where exists (select 1 from public.ig_sambungan where id = 1 and token is not null)
$c$);

insert into public.sql_terpasang (file, dipasang, cara) values ('369_instagram_otomatis.sql', now(), 'Claude')
on conflict (file) do nothing;

-- 5. Dua angka views: views = tanpa iklan (dipakai KPI), views_total = termasuk iklan/boost dan Facebook (pembanding) ----
alter table public.ig_media add column if not exists views_total int;
create or replace function public.ig_simpan_total(p jsonb) returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  update ig_media m set views_total = (x ->> 'views_total')::int
  from jsonb_array_elements(coalesce(p, '[]'::jsonb)) x
  where m.id = x ->> 'id' and (x ->> 'views_total') is not null;
  get diagnostics n = row_count; return n;
end $$;
revoke all on function public.ig_simpan_total(jsonb) from public, anon, authenticated;
grant execute on function public.ig_simpan_total(jsonb) to service_role;
