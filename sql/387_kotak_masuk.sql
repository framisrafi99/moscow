-- 387 (25 Des 2026): Kotak masuk per bagian.
-- Pengumuman dari manajemen Moscow Supplies dan pemberitahuan stok otomatis tampil di aplikasi staf sesuai bagiannya
-- (ikon 🔔 di kepala aplikasi + pita "pesan baru"). Staf menandai "Sudah dikerjakan"; manajemen melihat siapa yang sudah membaca.
-- Tujuan: semua, gudang, purchasing, produksi, bahan_baku, kantor_packing, kendali_bisnis, toko, toko:<nama toko>.
-- Pemberitahuan stok (06.15 dan 13.15 WITA, fungsi _km_stok):
--   Gudang utama  : barang yang stok Kantor Packing-nya tipis tapi masih ada di gudang -> kirim ke Kantor Packing.
--   Kantor Packing: stok minus -> hitung ulang.
--   Produksi      : produk Moscow & Kenka yang kosong / menipis -> produksi; botol & stiker yang perlu diajukan.
--   Bahan baku    : bahan kosong / menipis / saatnya pesan (robot pengadaan) -> ajukan pembelian.
--   Purchasing    : barang jualan yang perlu dipesan (robot pengadaan).
-- Batas memakai bisnis_atur (stok_tipis_hari, stok_habis_mendesak_hari). Kecepatan laku = perkiraan dari penjualan marketplace
-- bulan ini + bulan lalu (sama dengan Penjaga bisnis).

create table if not exists public.kotak_masuk (
  id bigint generated always as identity primary key,
  dibuat timestamptz not null default now(),
  diperbarui timestamptz not null default now(),
  tujuan text not null,
  jenis text not null default 'pengumuman' check (jenis in ('pengumuman', 'stok', 'tugas')),
  tingkat text not null default 'info' check (tingkat in ('penting', 'perhatian', 'info')),
  judul text not null check (length(judul) between 3 and 140),
  isi text not null default '' check (length(isi) <= 4000),
  langkah text check (length(langkah) <= 600),
  rincian jsonb not null default '[]'::jsonb,
  kunci text,
  dari text not null default 'manajemen Moscow Supplies',
  dikirim_oleh text,
  berlaku_sampai timestamptz,
  selesai timestamptz,
  selesai_oleh text,
  selesai_catatan text check (length(selesai_catatan) <= 300)
);
create unique index if not exists kotak_masuk_kunci on public.kotak_masuk (kunci) where kunci is not null;
create index if not exists kotak_masuk_tujuan on public.kotak_masuk (tujuan, dibuat desc);
create table if not exists public.kotak_masuk_baca (
  pesan bigint not null references public.kotak_masuk (id) on delete cascade,
  email text not null,
  nama text,
  waktu timestamptz not null default now(),
  primary key (pesan, email)
);
alter table public.kotak_masuk enable row level security;
alter table public.kotak_masuk_baca enable row level security;
revoke all on public.kotak_masuk, public.kotak_masuk_baca from anon, authenticated;

-- Tujuan yang boleh dilihat akun ini. '*' = manajemen (semua bagian). p_app = aplikasi yang sedang dibuka.
create or replace function public._km_tujuan(p_app text) returns text[] language plpgsql stable security definer set search_path to 'public' as $$
declare p text := public.peran_saya(); l text := public.lingkup_saya(); t text[];
begin
  if p is null or p = 'konsultan_pajak' then return '{}'; end if;
  if p = 'manajemen' then return array['*']; end if;
  t := array['semua'] || case p
    when 'gudang' then array['gudang']
    when 'purchasing_shopeepay' then array['purchasing', 'gudang']
    when 'produksi' then array['produksi']
    when 'bahan_baku' then array['bahan_baku']
    when 'kendali_bisnis' then array['kendali_bisnis', 'purchasing']
    when 'toko' then array['toko'] || case when l is not null then array['toko:' || l] else '{}'::text[] end
    else '{}'::text[] end;
  if p_app = 'packing' and public._kp_boleh() then t := t || array['kantor_packing']; end if;
  return t;
end $$;

-- Untuk manajemen: di aplikasi suatu bagian cukup tampil pesan bagian itu; di Master Data / Kendali tampil semua.
create or replace function public._km_app_tujuan(p_app text) returns text[] language sql immutable as $$
  select case p_app when 'gudang' then array['semua', 'gudang', 'purchasing'] when 'produksi' then array['semua', 'produksi']
    when 'bahanbaku' then array['semua', 'bahan_baku'] when 'packing' then array['semua', 'kantor_packing']
    when 'purchasing' then array['semua', 'purchasing'] else null end $$;

create or replace function public._km_lihat(p_id bigint, p_app text) returns boolean language sql stable security definer set search_path to 'public' as $$
  select exists (select 1 from kotak_masuk k, (select public._km_tujuan(p_app) t) z
                  where k.id = p_id and ('*' = any (z.t) or k.tujuan = any (z.t))) $$;

create or replace function public._km_nama() returns text language sql stable security definer set search_path to 'public' as $$
  select coalesce((select nullif(btrim(p.nama), '') from pengguna p where lower(p.email) = lower(coalesce(auth.jwt() ->> 'email', '')) limit 1),
                  case when public.peran_saya() = 'manajemen' then 'manajemen Moscow Supplies' else 'staf' end) $$;

create or replace function public.km_saya(p_app text) returns json language plpgsql stable security definer set search_path to 'public' as $$
declare t text[] := public._km_tujuan(p_app); mg boolean := '*' = any (public._km_tujuan(p_app)); f text[] := public._km_app_tujuan(p_app);
        em text := lower(coalesce(auth.jwt() ->> 'email', '')); v json;
begin
  if t is null or cardinality(t) = 0 then return json_build_object('ok', false, 'pesan', 'Akun ini tidak punya kotak masuk.'); end if;
  with k as (
    select k.* from kotak_masuk k
     where k.dibuat > now() - interval '30 days'
       and (k.berlaku_sampai is null or k.berlaku_sampai > now())
       and (k.selesai is null or k.selesai > now() - interval '7 days')
       and (case when mg then (f is null or k.tujuan = any (f)) else k.tujuan = any (t) end)
     order by (k.selesai is null) desc, case k.tingkat when 'penting' then 0 when 'perhatian' then 1 else 2 end, k.diperbarui desc
     limit 80)
  select json_build_object('ok', true, 'mgmt', mg, 'kirim', mg or public.peran_saya() = 'kendali_bisnis', 'sekarang', now(),
    'toko', case when mg or public.peran_saya() = 'kendali_bisnis' then (select coalesce(json_agg(distinct lingkup), '[]') from pengguna where aktif and peran = 'toko' and lingkup is not null) end,
    'items', coalesce(json_agg(json_build_object('id', k.id, 't', k.dibuat, 'u', k.diperbarui, 'tj', k.tujuan, 'j', k.jenis, 'tk', k.tingkat, 'jd', k.judul,
       'isi', k.isi, 'lg', k.langkah, 'r', k.rincian, 'dari', k.dari, 'sd', k.berlaku_sampai, 's', k.selesai, 'so', k.selesai_oleh, 'sc', k.selesai_catatan,
       'baca', exists (select 1 from kotak_masuk_baca b where b.pesan = k.id and b.email = em),
       'pembaca', case when mg then (select coalesce(json_agg(coalesce(b.nama, 'staf') order by b.waktu), '[]') from kotak_masuk_baca b where b.pesan = k.id) end)), '[]'),
    'baru', count(*) filter (where k.selesai is null and not exists (select 1 from kotak_masuk_baca b where b.pesan = k.id and b.email = em))) into v from k;
  return v;
end $$;

create or replace function public.km_tandai_baca(p_id bigint[], p_app text) returns json language plpgsql security definer set search_path to 'public' as $$
declare em text := lower(coalesce(auth.jwt() ->> 'email', '')); nm text := public._km_nama(); n int;
begin
  if em = '' or p_id is null then return json_build_object('ok', false, 'pesan', 'Masuk dulu.'); end if;
  insert into kotak_masuk_baca (pesan, email, nama) select x, em, nm from unnest(p_id[1:100]) x where public._km_lihat(x, p_app) on conflict do nothing;
  get diagnostics n = row_count;
  return json_build_object('ok', true, 'n', n);
end $$;

create or replace function public.km_tandai_selesai(p_id bigint, p_catatan text, p_app text) returns json language plpgsql security definer set search_path to 'public' as $$
declare r kotak_masuk;
begin
  if not public._km_lihat(p_id, p_app) then return json_build_object('ok', false, 'pesan', 'Pesan tidak ditemukan.'); end if;
  update kotak_masuk set selesai = now(), selesai_oleh = public._km_nama(), selesai_catatan = nullif(left(btrim(coalesce(p_catatan, '')), 300), '')
   where id = p_id and selesai is null returning * into r;
  if r.id is null then return json_build_object('ok', true, 'pesan', 'Pesan ini sudah ditandai selesai sebelumnya.'); end if;
  perform public.km_tandai_baca(array[p_id], p_app);
  return json_build_object('ok', true, 'pesan', 'Ditandai sudah dikerjakan.');
end $$;

-- Pengumuman dari manajemen Moscow Supplies atau Mike. Satu pesan per bagian, supaya tiap bagian menandai selesai sendiri.
create or replace function public.km_kirim(p_tujuan text[], p_judul text, p_isi text, p_tingkat text, p_hari int) returns json language plpgsql security definer set search_path to 'public' as $$
declare tj text; n int := 0; nm text := public._km_nama(); p text := public.peran_saya();
        boleh text[] := array['semua', 'gudang', 'purchasing', 'produksi', 'bahan_baku', 'kantor_packing', 'kendali_bisnis', 'toko'];
begin
  if not public._boleh_peran(array['kendali_bisnis']) then return json_build_object('ok', false, 'pesan', 'Hanya manajemen Moscow Supplies dan Mike yang bisa mengirim pengumuman.'); end if;
  if p_tujuan is null or cardinality(p_tujuan) = 0 then return json_build_object('ok', false, 'pesan', 'Pilih minimal satu bagian penerima.'); end if;
  if length(btrim(coalesce(p_judul, ''))) < 3 then return json_build_object('ok', false, 'pesan', 'Judul minimal 3 huruf.'); end if;
  if coalesce(p_tingkat, '') not in ('penting', 'perhatian', 'info') then return json_build_object('ok', false, 'pesan', 'Pilih tingkat pesan.'); end if;
  foreach tj in array p_tujuan loop
    if not (tj = any (boleh) or (tj like 'toko:%' and exists (select 1 from pengguna where aktif and peran = 'toko' and 'toko:' || lingkup = tj))) then
      return json_build_object('ok', false, 'pesan', 'Bagian penerima tidak dikenal: ' || tj); end if;
  end loop;
  insert into kotak_masuk (tujuan, jenis, tingkat, judul, isi, dari, dikirim_oleh, berlaku_sampai)
  select distinct tj2, 'pengumuman', p_tingkat, left(btrim(p_judul), 140), left(btrim(coalesce(p_isi, '')), 4000),
         case when p = 'kendali_bisnis' then 'Mike' else 'manajemen Moscow Supplies' end, nm,
         case when coalesce(p_hari, 0) > 0 then now() + make_interval(days => least(p_hari, 90)) end
    from unnest(p_tujuan) tj2;
  get diagnostics n = row_count;
  return json_build_object('ok', true, 'pesan', 'Pengumuman terkirim ke ' || n || ' bagian.');
end $$;

-- Tarik pengumuman (tidak tampil lagi). Hanya manajemen, atau Mike untuk pengumumannya sendiri.
create or replace function public.km_tarik(p_id bigint) returns json language plpgsql security definer set search_path to 'public' as $$
declare n int;
begin
  if not public._boleh_peran(array['kendali_bisnis']) then return json_build_object('ok', false, 'pesan', 'Akses ditolak.'); end if;
  update kotak_masuk set berlaku_sampai = now() where id = p_id and (public.peran_saya() = 'manajemen' or dari = 'Mike');
  get diagnostics n = row_count;
  return json_build_object('ok', n > 0, 'pesan', case when n > 0 then 'Pesan ditarik.' else 'Pesan tidak bisa ditarik.' end);
end $$;

-- Dipakai robot / agen: satu pesan per kunci. Bila pesan dengan kunci yang sama masih terbuka, isinya diperbarui;
-- bila isinya berubah, tanda "sudah dibaca" dihapus supaya staf melihat pembaruannya.
create or replace function public._km_robot(p_tujuan text, p_kunci text, p_jenis text, p_tingkat text, p_judul text, p_isi text, p_langkah text, p_rincian jsonb, p_dari text)
returns bigint language plpgsql security definer set search_path to 'public' as $$
declare r kotak_masuk; idb bigint;
begin
  select * into r from kotak_masuk where kunci = p_kunci;
  if r.id is null then
    insert into kotak_masuk (tujuan, kunci, jenis, tingkat, judul, isi, langkah, rincian, dari)
    values (p_tujuan, p_kunci, p_jenis, p_tingkat, left(p_judul, 140), left(coalesce(p_isi, ''), 4000), left(p_langkah, 600), coalesce(p_rincian, '[]'), coalesce(p_dari, 'Penjaga bisnis'))
    returning id into idb;
    return idb;
  end if;
  if r.selesai is not null then return r.id; end if;
  if r.rincian is distinct from coalesce(p_rincian, '[]') or r.judul is distinct from left(p_judul, 140) or r.tingkat is distinct from p_tingkat then
    update kotak_masuk set tingkat = p_tingkat, judul = left(p_judul, 140), isi = left(coalesce(p_isi, ''), 4000), langkah = left(p_langkah, 600),
           rincian = coalesce(p_rincian, '[]'), diperbarui = now() where id = r.id;
    delete from kotak_masuk_baca where pesan = r.id;
  end if;
  return r.id;
end $$;

-- Tutup pesan stok lama dengan awalan kunci yang sama (diganti pesan hari ini, atau keadaannya sudah aman).
create or replace function public._km_tutup_lama(p_awal text, p_kecuali text, p_alasan text) returns void language sql security definer set search_path to 'public' as $$
  update kotak_masuk set selesai = now(), selesai_oleh = 'Penjaga bisnis', selesai_catatan = p_alasan
   where kunci like p_awal || '%' and kunci is distinct from p_kecuali and selesai is null $$;

-- Angka untuk dibaca staf: 1.234 atau 0,12 (tanpa nol di belakang koma).
create or replace function public._km_angka(n numeric) returns text language sql immutable as $$
  select case when n is null then '0' when n = round(n) then public._gd_fmt(n) else replace(rtrim(rtrim(round(n, 2)::text, '0'), '.'), '.', ',') end $$;

create or replace function public._km_stok() returns json language plpgsql security definer set search_path to 'public' as $$
declare tipis numeric := coalesce((select nilai::numeric from bisnis_atur where kunci = 'stok_tipis_hari'), 7);
        desak numeric := coalesce((select nilai::numeric from bisnis_atur where kunci = 'stok_habis_mendesak_hari'), 3);
        hr date := (now() at time zone 'Asia/Makassar')::date;
        hb int := greatest(extract(day from (now() at time zone 'Asia/Makassar'))::int - 1, 0);
        hl int := extract(day from date_trunc('month', (now() at time zone 'Asia/Makassar')) - interval '1 day')::int;
        stok_t timestamptz; robot_t timestamptz; r jsonb; jml int; kc text; hasil jsonb := '{}';
begin
  select dibuat into stok_t from hasil_hitung where kunci = 'stok:semua';
  select dibuat into robot_t from hasil_hitung where kunci = 'md:pengadaan';
  if stok_t is null or stok_t < now() - interval '3 hours' then return json_build_object('ok', false, 'pesan', 'Hitungan stok belum terbaru, pemberitahuan tidak dikirim.'); end if;

  create temp table if not exists _km_b (k text, n text, kat text, kp numeric, gd numeric, tot numeric, per numeric, impor text) on commit drop;
  truncate _km_b;
  insert into _km_b
  with b as (select upper(e ->> 'k') k, min(e ->> 'n') n, min(e ->> 'kat') kat, sum(coalesce((e -> 'q' ->> 'kp')::numeric, 0)) kp,
                    sum(coalesce((e -> 'q' ->> 'gudang')::numeric, 0)) gd, sum(coalesce((e ->> 'tot')::numeric, 0)) tot
               from hasil_hitung h, jsonb_array_elements(h.data -> 'barang') e where h.kunci = 'stok:semua' and coalesce(e ->> 'k', '') <> '' group by 1),
       m as (select upper(x ->> 'k') k, sum((x ->> 'pcs')::numeric) filter (where h.kunci = 'md:mkt') a, sum((x ->> 'pcs')::numeric) filter (where h.kunci = 'md:mkt:lalu') l
               from hasil_hitung h, jsonb_array_elements(h.data -> 'top') x where h.kunci in ('md:mkt', 'md:mkt:lalu') group by 1)
  select b.k, b.n, b.kat, b.kp, b.gd, b.tot,
         case when m.k is null then 0 else (coalesce(case when hb > 0 then m.a end, 0) + coalesce(m.l, 0)) / greatest(case when hb > 0 then hb else 0 end + hl, 1) end,
         (select bi.asal from barang_impor bi where upper(bi.kode) = b.k)
    from b left join m on m.k = b.k
   where b.k <> all (string_to_array(coalesce((select nilai from mp_api_atur where kunci = 'iklan_kosong_sengaja'), ''), ','));

  -- 1. Gudang utama: kirim ke Kantor Packing.
  kc := 'stok:gudang:kirim:' || hr;
  select jsonb_agg(jsonb_build_object('k', k, 'n', n, 'tk', case when kp <= 0 or kp / per < desak then 'penting' else 'perhatian' end,
           'ket', 'Kantor Packing ' || _gd_fmt(kp) || ' · Gudang ' || _gd_fmt(gd) || ' · cukup ' || case when kp <= 0 then 'habis' else '±' || _gd_fmt(kp / per) || ' hari' end,
           'saran', 'Kirim ' || _gd_fmt(least(gd, greatest(1, ceil(per * 14 - greatest(kp, 0))))))
         order by kp / per, k), count(*) filter (where kp <= 0 or kp / per < desak)
    into r, jml from _km_b where per > 0 and gd > 0 and kp / per < tipis;
  if r is not null then
    perform _km_robot('gudang', kc, 'stok', case when jml > 0 then 'penting' else 'perhatian' end,
      'Kirim ' || jsonb_array_length(r) || ' barang ke Kantor Packing hari ini',
      'Stok barang ini di Kantor Packing tinggal sedikit (cukup kurang dari ' || tipis || ' hari), padahal di Gudang utama masih ada. ' ||
      case when jml > 0 then jml || ' barang sudah habis atau habis dalam ' || desak || ' hari. ' else '' end || 'Jumlah kirim = perkiraan untuk 2 minggu jualan online.',
      'Siapkan dan kirim barang di bawah ke Kantor Packing, mulai dari yang paling atas. Catat lewat menu Kirim ke saluran.', r, 'Penjaga bisnis');
    hasil := hasil || jsonb_build_object('gudang', jsonb_array_length(r));
  end if;
  perform _km_tutup_lama('stok:gudang:kirim:', case when r is not null then kc end, case when r is not null then 'Diganti pesan hari ini' else 'Stok Kantor Packing sudah cukup' end);

  -- Stok minus di Gudang utama.
  kc := 'stok:gudang:minus:' || hr;
  select jsonb_agg(jsonb_build_object('k', k, 'n', n, 'tk', 'perhatian', 'ket', 'Gudang utama ' || _gd_fmt(gd), 'saran', 'Hitung ulang') order by gd, k) into r from _km_b where gd < 0;
  if r is not null then
    perform _km_robot('gudang', kc, 'stok', 'perhatian', jsonb_array_length(r) || ' barang stoknya minus di Gudang utama',
      'Stok minus artinya ada barang keluar yang tercatat, tapi barang masuknya belum tercatat (atau salah hitung).',
      'Hitung fisik barang di bawah, lalu cek riwayat masuk & keluarnya. Bila ada yang terlewat, catat; bila hitungan beda, ajukan penyesuaian stok.', r, 'Penjaga bisnis');
    hasil := hasil || jsonb_build_object('gudang_minus', jsonb_array_length(r));
  end if;
  perform _km_tutup_lama('stok:gudang:minus:', case when r is not null then kc end, case when r is not null then 'Diganti pesan hari ini' else 'Sudah tidak ada stok minus' end);

  -- 2. Kantor Packing: stok minus.
  kc := 'stok:kp:minus:' || hr;
  select jsonb_agg(jsonb_build_object('k', k, 'n', n, 'tk', case when kp <= -5 then 'penting' else 'perhatian' end, 'ket', 'Kantor Packing ' || _gd_fmt(kp) || ' · Gudang ' || _gd_fmt(gd),
           'saran', case when gd > 0 then 'Hitung ulang, minta kiriman gudang' else 'Hitung ulang' end) order by kp, k) into r from _km_b where kp < 0;
  if r is not null then
    perform _km_robot('kantor_packing', kc, 'stok', 'perhatian', jsonb_array_length(r) || ' barang stoknya minus di Kantor Packing',
      'Stok minus artinya barang sudah terjual/terkirim lebih banyak dari yang tercatat masuk ke Kantor Packing. Biasanya karena kiriman dari Gudang utama belum discan di Barang masuk.',
      'Cek apakah ada kiriman dari Gudang utama yang belum discan di menu Barang masuk. Setelah itu hitung barang di bawah lewat menu Hitung stok.', r, 'Penjaga bisnis');
    hasil := hasil || jsonb_build_object('kantor_packing', jsonb_array_length(r));
  end if;
  perform _km_tutup_lama('stok:kp:minus:', case when r is not null then kc end, case when r is not null then 'Diganti pesan hari ini' else 'Sudah tidak ada stok minus' end);

  -- 3. Produksi: produk Moscow & Kenka kosong / menipis (Kantor Packing + Gudang utama).
  kc := 'stok:produksi:' || hr;
  select jsonb_agg(jsonb_build_object('k', k, 'n', n,
           'tk', case when kp + gd <= 0 or (kp + gd) / per < desak then 'penting' when (kp + gd) / per < tipis then 'perhatian' else 'info' end,
           'ket', case when kp + gd <= 0 then 'KOSONG' when (kp + gd) / per < tipis then 'Hampir habis' else 'Menipis' end || ' · KP ' || _gd_fmt(kp) || ' · Gudang ' || _gd_fmt(gd) ||
                  ' · laku ±' || _km_angka(round(per, 1)) || '/hari' || case when kp + gd > 0 then ' · cukup ±' || _gd_fmt((kp + gd) / per) || ' hari' else '' end,
           'saran', 'Buat ±' || _gd_fmt(greatest(1, ceil(per * 30 - greatest(kp + gd, 0)))))
         order by (kp + gd) / per, k), count(*) filter (where kp + gd <= 0 or (kp + gd) / per < desak)
    into r, jml from _km_b where per > 0 and kat in ('Produk Cat Moscow', 'Produk Kenka by Moscow') and impor is null and (kp + gd) / per < 14;
  if r is not null then
    perform _km_robot('produksi', kc, 'stok', case when jml > 0 then 'penting' else 'perhatian' end,
      jsonb_array_length(r) || ' produk perlu diproduksi' || case when jml > 0 then ' (' || jml || ' kosong / hampir habis)' else '' end,
      'Produk Moscow & Kenka yang stok Kantor Packing + Gudang utama-nya cukup kurang dari 2 minggu. KOSONG = tidak ada stok sama sekali, pesanan baru tidak bisa dikirim. ' ||
      'Jumlah "Buat" = perkiraan untuk 1 bulan jualan online.',
      'Masukkan produk di bawah ke rencana produksi hari ini, mulai dari yang KOSONG. Setelah jadi, kirim ke Kantor Packing. Cek dulu botol, stiker, dan bahannya cukup.', r, 'Penjaga bisnis');
    hasil := hasil || jsonb_build_object('produksi', jsonb_array_length(r));
  end if;
  perform _km_tutup_lama('stok:produksi:', case when r is not null then kc end, case when r is not null then 'Diganti pesan hari ini' else 'Stok produk sudah cukup' end);

  if robot_t is not null and robot_t > now() - interval '3 hours' then
    -- Produksi: botol & stiker yang perlu diajukan.
    kc := 'stok:botol:' || hr;
    select jsonb_agg(jsonb_build_object('k', kode, 'n', nama, 'tk', case when stok_gudang <= 0 or status_robot = 'Kritis' then 'penting' else 'perhatian' end,
             'ket', case when stok_gudang <= 0 then 'KOSONG' when status_robot = 'Kritis' then 'Hampir habis' else 'Saatnya pesan' end || ' · stok ' || _gd_fmt(stok_gudang) ||
                    case when transit > 0 then ' · dalam perjalanan ' || _gd_fmt(transit) else '' end || ' · cukup ±' || _gd_fmt(coalesce(hari_robot, 0)) || ' hari',
             'saran', 'Ajukan ±' || _gd_fmt(saran_pesan)) order by hari_robot nulls first, kode), count(*) filter (where status_robot = 'Kritis')
      into r, jml from audit.pengadaan_robot where kelompok = 'Botol & stiker' and status_robot in ('Kritis', 'Saatnya pesan');
    if r is not null then
      perform _km_robot('produksi', kc, 'stok', case when jml > 0 then 'penting' else 'perhatian' end,
        jsonb_array_length(r) || ' botol / stiker perlu diajukan pembeliannya',
        'Stok botol & stiker di bawah akan habis sebelum barang baru datang (waktu tunggu ±4 hari). Bila habis, produksi berhenti.',
        'Ajukan pembelian lewat menu Pengajuan pembelian, mulai dari yang KOSONG / Hampir habis. Jumlah "Ajukan" = saran robot pengadaan.', r, 'Penjaga bisnis');
      hasil := hasil || jsonb_build_object('botol', jsonb_array_length(r));
    end if;
    perform _km_tutup_lama('stok:botol:', case when r is not null then kc end, case when r is not null then 'Diganti pesan hari ini' else 'Stok botol & stiker sudah cukup' end);

    -- 4. Bahan baku: kosong / menipis / saatnya pesan.
    kc := 'stok:bahan:' || hr;
    select jsonb_agg(jsonb_build_object('k', kode, 'n', nama, 'tk', case when stok_gudang <= 0 or status_robot = 'Kritis' then 'penting' else 'perhatian' end,
             'ket', case when stok_gudang <= 0 then 'KOSONG' when status_robot = 'Kritis' then 'Hampir habis' else 'Saatnya pesan' end || ' · stok ' || _km_angka(stok_gudang) ||
                    case when transit > 0 then ' · dalam perjalanan ' || _km_angka(transit) else '' end ||
                    case when stok_gudang > 0 then ' · cukup ±' || _gd_fmt(coalesce(hari_robot, 0)) || ' hari' else '' end,
             'saran', 'Ajukan ±' || _km_angka(saran_pesan)) order by (stok_gudang <= 0) desc, hari_robot nulls first, kode),
           count(*) filter (where status_robot = 'Kritis')
      into r, jml from audit.pengadaan_robot where kelompok = 'Bahan baku' and status_robot in ('Kritis', 'Saatnya pesan');
    if r is not null then
      perform _km_robot('bahan_baku', kc, 'stok', case when jml > 0 then 'penting' else 'perhatian' end,
        jsonb_array_length(r) || ' bahan perlu diorder' || case when jml > 0 then ' (' || jml || ' kosong / hampir habis)' else '' end,
        'Bahan di bawah akan habis sebelum pembelian baru datang (waktu tunggu ±5 hari). KOSONG / Hampir habis = produksi yang memakai bahan ini bisa berhenti minggu ini.',
        'Ajukan pembelian lewat menu Pengajuan pembelian, mulai dari yang KOSONG. Jumlah "Ajukan" = saran robot pengadaan (satuan sama dengan Stok bahan). Bila stok minus, cek juga catatan pemakaian.', r, 'Penjaga bisnis');
      hasil := hasil || jsonb_build_object('bahan_baku', jsonb_array_length(r));
    end if;
    perform _km_tutup_lama('stok:bahan:', case when r is not null then kc end, case when r is not null then 'Diganti pesan hari ini' else 'Stok bahan sudah cukup' end);

    -- 5. Purchasing: barang jualan yang perlu dipesan.
    kc := 'stok:beli:' || hr;
    select jsonb_agg(jsonb_build_object('k', kode, 'n', nama, 'tk', case when status_robot = 'Kritis' then 'penting' else 'perhatian' end,
             'ket', case when sumber like 'impor/lokal%' then 'Impor atau lokal' when sumber = 'impor' then 'Impor (±105 hari)' else 'Lokal' end ||
                    ' · stok ' || _gd_fmt(stok_gudang) || case when transit > 0 then ' · dalam perjalanan ' || _gd_fmt(transit) else '' end || ' · cukup ±' || _gd_fmt(coalesce(hari_robot, 0)) || ' hari',
             'saran', case when sumber like 'impor/lokal%' then 'Beli lokal dulu bila mendesak · ' else '' end || 'Pesan ±' || _gd_fmt(saran_pesan)) order by hari_robot nulls first, kode),
           count(*) filter (where status_robot = 'Kritis')
      into r, jml from audit.pengadaan_robot where kelompok = 'Barang jualan' and status_robot in ('Kritis', 'Saatnya pesan');
    if r is not null then
      perform _km_robot('purchasing', kc, 'stok', case when jml > 0 then 'penting' else 'perhatian' end,
        jsonb_array_length(r) || ' barang jualan perlu dipesan',
        'Stok + barang dalam perjalanan akan habis sebelum pesanan baru datang. Barang impor butuh ±105 hari; barang campuran bisa dibeli lokal dulu bila mendesak (lebih cepat, biasanya lebih mahal).',
        'Buat pengajuan / PO untuk barang di bawah, mulai dari yang paling atas. Jumlah "Pesan" = saran robot pengadaan.', r, 'Penjaga bisnis');
      hasil := hasil || jsonb_build_object('purchasing', jsonb_array_length(r));
    end if;
    perform _km_tutup_lama('stok:beli:', case when r is not null then kc end, case when r is not null then 'Diganti pesan hari ini' else 'Tidak ada barang yang perlu dipesan' end);
  end if;
  return json_build_object('ok', true, 'kirim', hasil);
end $$;

revoke all on function public._km_tujuan(text), public._km_app_tujuan(text), public._km_lihat(bigint, text), public._km_nama(), public.km_saya(text),
  public.km_tandai_baca(bigint[], text), public.km_tandai_selesai(bigint, text, text), public.km_kirim(text[], text, text, text, int), public.km_tarik(bigint),
  public._km_robot(text, text, text, text, text, text, text, jsonb, text), public._km_tutup_lama(text, text, text), public._km_angka(numeric), public._km_stok() from public, anon, authenticated;
grant execute on function public.km_saya(text), public.km_tandai_baca(bigint[], text), public.km_tandai_selesai(bigint, text, text),
  public.km_kirim(text[], text, text, text, int), public.km_tarik(bigint) to authenticated;

-- 06.15 dan 13.15 WITA.
select cron.schedule('kotak-masuk-stok-pagi', '15 22 * * *', 'select public._km_stok()');
select cron.schedule('kotak-masuk-stok-siang', '15 5 * * *', 'select public._km_stok()');
