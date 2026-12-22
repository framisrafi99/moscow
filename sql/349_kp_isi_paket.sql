-- 349 (22 Des 2026): Aplikasi Kantor Packing tahap 2 - ISI PAKET.
-- Scan resi -> daftar barang yang harus masuk paket -> scan label tiap barang. Salah barang / salah warna / kelebihan langsung ditolak di layar.
-- Setelah lengkap, paket tercatat di kp_isi dan otomatis juga di Cek kirim (kp_scan). Hanya mencatat di sistem sendiri; stok & marketplace tidak berubah.

create table if not exists public.kp_isi (
  platform text not null,
  no_pesanan text not null,
  resi text,
  jumlah int not null default 0,      -- jumlah barang (pcs) seharusnya
  manual int not null default 0,      -- pcs yang dicentang tanpa scan (barang belum berlabel)
  salah int not null default 0,       -- berapa kali salah scan sebelum lengkap
  isi jsonb,
  waktu timestamptz not null default now(),
  oleh text,
  primary key (platform, no_pesanan)
);
create index if not exists kp_isi_waktu on public.kp_isi (waktu);
alter table public.kp_isi enable row level security;

create table if not exists public.kp_isi_salah (
  id bigint generated always as identity primary key,
  waktu timestamptz not null default now(),
  platform text, no_pesanan text, resi text,
  jenis text not null,                -- salah | lebih
  barcode text, kode text, warna text,
  oleh text
);
create index if not exists kp_isi_salah_waktu on public.kp_isi_salah (waktu);
alter table public.kp_isi_salah enable row level security;

-- Pesanan pada satu resi (atau nomor pesanan) + barang yang harus masuk paket. Barang yang sama dijumlahkan.
create or replace function public._kp_isi_cari(p_kode text)
returns jsonb language sql stable security definer set search_path to 'public' as $$
  with p as materialized (
    select p.platform, p.no_pesanan, p.barang, k.resi, k.ekspedisi, public._kp_tahap(p.platform, p.status) tahap, p.waktu_dibuat, i.waktu cek, i.oleh cek_oleh
      from mp_api_pesanan p
      left join mp_api_pesanan_kirim k on k.platform = p.platform and k.no_pesanan = p.no_pesanan
      left join kp_isi i on i.platform = p.platform and i.no_pesanan = p.no_pesanan
     where p.no_pesanan = p_kode or upper(k.resi) = p_kode
     order by p.waktu_dibuat desc limit 5),
  b as (
    select e ->> 'n' n, e ->> 'v' v, (e ->> 'q')::numeric q, e ->> 'k' k, coalesce(public._rapi_warna(e ->> 'w'), '') w, p.waktu_dibuat, o
      from p cross join lateral jsonb_array_elements(public._kp_barang(p.barang)) with ordinality t(e, o)
     where p.tahap <> 'batal'),
  c as (
    select b.*, bb.barcode bc, (select bo.nama_barang from barang_order bo where upper(btrim(bo.kode)) = b.k order by bo.id limit 1) nama
      from b left join barang_barcode bb on bb.kode = b.k and bb.warna = b.w),
  g as (
    select coalesce(bc, 'x' || md5(coalesce(n, '') || '|' || coalesce(v, ''))) id, min(bc) bc, min(k) k, min(w) w, min(nama) nama, min(n) n, min(v) v, sum(q)::int q,
           min(waktu_dibuat) t, min(o) o
      from c group by 1)
  select jsonb_build_object(
    'pesanan', (select coalesce(jsonb_agg(jsonb_build_object('platform', platform, 'no', no_pesanan, 'resi', resi, 'ekspedisi', ekspedisi, 'tahap', tahap, 'cek', cek, 'cek_oleh', cek_oleh) order by waktu_dibuat), '[]') from p),
    'barang', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'bc', bc, 'k', k, 'w', w, 'nama', nama, 'n', n, 'v', v, 'q', q) order by t, o), '[]') from g))
$$;
revoke all on function public._kp_isi_cari(text) from public, anon, authenticated;

create or replace function public.kp_isi_buka(p_kode text)
returns json language plpgsql stable security definer set search_path to 'public' as $$
declare v text := upper(regexp_replace(coalesce(p_kode, ''), '\s+', '', 'g')); d jsonb; hasil text;
begin
  if not public._kp_boleh() then raise exception 'Akses ditolak.'; end if;
  if length(v) < 6 or length(v) > 60 then return json_build_object('hasil', 'salah', 'kode', v); end if;
  d := public._kp_isi_cari(v);
  hasil := case
    when jsonb_array_length(d -> 'pesanan') = 0 then 'tidak_ada'
    when not exists (select 1 from jsonb_array_elements(d -> 'pesanan') e where e ->> 'tahap' <> 'batal') then 'batal'
    when not exists (select 1 from jsonb_array_elements(d -> 'pesanan') e where e ->> 'tahap' <> 'batal' and e ->> 'cek' is null) then 'sudah'
    when jsonb_array_length(d -> 'barang') = 0 then 'kosong'
    else 'ok' end;
  return (jsonb_build_object('hasil', hasil, 'kode', v) || d)::json;
end $$;
revoke all on function public.kp_isi_buka(text) from public, anon;
grant execute on function public.kp_isi_buka(text) to authenticated;

-- Simpan paket yang isinya sudah lengkap. p_hitung: {"<id barang>": {"s": hasil scan, "m": tanpa scan}}. Jumlah diperiksa ulang di server.
create or replace function public.kp_isi_selesai(p_kode text, p_hitung jsonb, p_salah int default 0)
returns json language plpgsql security definer set search_path to 'public' as $$
declare v text := upper(regexp_replace(coalesce(p_kode, ''), '\s+', '', 'g')); d jsonb; b jsonb; p jsonb; s int; m int; tm int := 0; tq int := 0; n int := 0; r int; siapa text; pertama boolean := true;
begin
  if not public._kp_boleh() then raise exception 'Akses ditolak.'; end if;
  perform pg_advisory_xact_lock(hashtext('kp_isi:' || v));
  d := public._kp_isi_cari(v);
  if not exists (select 1 from jsonb_array_elements(d -> 'pesanan') e where e ->> 'tahap' <> 'batal') then
    return json_build_object('hasil', case when jsonb_array_length(d -> 'pesanan') = 0 then 'tidak_ada' else 'batal' end);
  end if;
  for b in select * from jsonb_array_elements(d -> 'barang') loop
    s := coalesce((p_hitung -> (b ->> 'id') ->> 's')::int, 0); m := coalesce((p_hitung -> (b ->> 'id') ->> 'm')::int, 0);
    if s < 0 or m < 0 or s + m <> (b ->> 'q')::int then
      return json_build_object('hasil', 'kurang', 'pesan', 'Isi paket belum cocok: ' || coalesce(b ->> 'k', b ->> 'n') || ' ' || coalesce(b ->> 'w', '') || ' harus ' || (b ->> 'q') || ', tercatat ' || (s + m) || '.');
    end if;
    tm := tm + m; tq := tq + s + m;
  end loop;
  if tq = 0 then return json_build_object('hasil', 'kosong', 'pesan', 'Pesanan ini tidak punya daftar barang.'); end if;
  siapa := coalesce((select nama from pengguna where aktif and email = lower(coalesce(auth.jwt() ->> 'email', '')) limit 1), auth.jwt() ->> 'email');
  for p in select * from jsonb_array_elements(d -> 'pesanan') e where e ->> 'tahap' <> 'batal' loop
    -- beberapa pesanan dalam satu resi: angka disimpan di pesanan pertama saja supaya tidak terhitung dobel
    insert into kp_isi (platform, no_pesanan, resi, jumlah, manual, salah, isi, oleh)
    values (p ->> 'platform', p ->> 'no', p ->> 'resi', case when pertama then tq else 0 end, case when pertama then tm else 0 end,
            case when pertama then greatest(0, least(coalesce(p_salah, 0), 999)) else 0 end, case when pertama then p_hitung end, siapa)
    on conflict (platform, no_pesanan) do nothing;
    get diagnostics r = row_count; n := n + r; pertama := false;
    insert into kp_scan (platform, no_pesanan, resi, oleh) values (p ->> 'platform', p ->> 'no', p ->> 'resi', siapa) on conflict (platform, no_pesanan) do nothing;
  end loop;
  return json_build_object('hasil', case when n > 0 then 'ok' else 'sudah' end, 'jumlah', tq, 'manual', tm);
end $$;
revoke all on function public.kp_isi_selesai(text, jsonb, int) from public, anon;
grant execute on function public.kp_isi_selesai(text, jsonb, int) to authenticated;

-- Catat salah scan (untuk melihat barang yang sering tertukar).
create or replace function public.kp_isi_catat_salah(p_resi text, p_jenis text, p_barcode text)
returns void language plpgsql security definer set search_path to 'public' as $$
begin
  if not public._kp_boleh() then raise exception 'Akses ditolak.'; end if;
  if p_jenis not in ('salah', 'lebih') then return; end if;
  insert into kp_isi_salah (resi, jenis, barcode, kode, warna, platform, no_pesanan, oleh)
  select left(p_resi, 60), p_jenis, left(p_barcode, 20), b.kode, b.warna, k.platform, k.no_pesanan,
         coalesce((select nama from pengguna where aktif and email = lower(coalesce(auth.jwt() ->> 'email', '')) limit 1), auth.jwt() ->> 'email')
    from (select 1) x left join barang_barcode b on b.barcode = p_barcode
    left join lateral (select platform, no_pesanan from mp_api_pesanan_kirim where upper(resi) = upper(p_resi) limit 1) k on true;
end $$;
revoke all on function public.kp_isi_catat_salah(text, text, text) from public, anon;
grant execute on function public.kp_isi_catat_salah(text, text, text) to authenticated;

create index if not exists mp_api_pesanan_kirim_resi on public.mp_api_pesanan_kirim (upper(resi));

-- Ringkasan hari ini untuk layar Isi paket.
create or replace function public.kp_isi_hari()
returns json language plpgsql stable security definer set search_path to 'public' as $$
declare hari timestamptz := ((now() at time zone 'Asia/Makassar')::date)::timestamp at time zone 'Asia/Makassar';
begin
  if not public._kp_boleh() then raise exception 'Akses ditolak.'; end if;
  return json_build_object(
    'paket', (select count(*) from kp_isi where waktu >= hari), 'pcs', (select coalesce(sum(jumlah), 0) from kp_isi where waktu >= hari),
    'manual', (select coalesce(sum(manual), 0) from kp_isi where waktu >= hari), 'salah', (select count(*) from kp_isi_salah where waktu >= hari),
    'daftar', (select coalesce(json_agg(z order by z.w desc), '[]') from (select platform p, no_pesanan no, resi, jumlah n, manual m, salah s, waktu w, oleh from kp_isi where waktu >= hari order by waktu desc limit 100) z));
end $$;
revoke all on function public.kp_isi_hari() from public, anon;
grant execute on function public.kp_isi_hari() to authenticated;

-- "Batalkan scan" di Cek kirim ikut membatalkan hasil Isi paket, supaya paketnya bisa dicek ulang.
create or replace function public.kp_cek_urung(p_platform text, p_no text)
returns json language plpgsql security definer set search_path to 'public' as $$
declare n int;
begin
  if not public._kp_boleh() then raise exception 'Akses ditolak.'; end if;
  delete from kp_scan where platform = p_platform and no_pesanan = p_no and waktu > now() - interval '3 days';
  get diagnostics n = row_count;
  if n > 0 then delete from kp_isi where platform = p_platform and no_pesanan = p_no; end if;
  return json_build_object('ok', n > 0);
end $$;

-- Tombol "Tarik data terbaru": pesanan baru ikut ditarik (dulu hanya resi, sehingga pesanan yang baru masuk tetap belum dikenali).
create or replace function public.kp_cek_segarkan()
returns json language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare akhir timestamptz;
begin
  if not public._kp_boleh() then raise exception 'Akses ditolak.'; end if;
  perform pg_advisory_xact_lock(hashtext('kp_cek_segarkan'));
  select diperbarui into akhir from mp_api_atur where kunci = 'kp_segar_terakhir';
  if akhir is not null and akhir > now() - interval '3 minutes' then
    return json_build_object('ok', false, 'pesan', 'Baru saja ditarik. Coba lagi beberapa menit lagi.');
  end if;
  insert into mp_api_atur (kunci, nilai, diperbarui) values ('kp_segar_terakhir', 'ya', now())
    on conflict (kunci) do update set diperbarui = now();
  perform public.mp_api_tarik_pesanan_shopee();
  perform public.mp_api_tarik_pesanan_tiktok();
  perform public.mp_api_tarik_pesanan_lazada();
  perform public.mp_api_tarik_kirim_tiktok();
  perform public.mp_api_tarik_resi('shopee');
  perform public.mp_api_tarik_resi('lazada');
  return json_build_object('ok', true, 'pesan', 'Pesanan dan resi sedang ditarik. Daftar diperbarui dalam 1 menit; pesanan yang baru sekali masuk bisa perlu 10 menit.');
end $$;

-- Pesanan ditarik tiap 15 menit (dulu tiap jam) supaya paket yang langsung dikemas sudah dikenali saat discan. Tetap hanya baca.
select cron.schedule('mp-api-tarik-pesanan-shopee', '7,22,37,52 * * * *', 'select public.mp_api_tarik_pesanan_shopee()');
select cron.schedule('mp-api-tarik-pesanan-tiktok', '10,25,40,55 * * * *', 'select public.mp_api_tarik_pesanan_tiktok()');
