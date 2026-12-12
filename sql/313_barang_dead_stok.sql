-- 12 Des 2026: tab Dead stok di Master Data (Pengaturan). Barang yang tidak dijual lagi dipindah dari daftar
-- barang (tidak dihapus): baris-barisnya disalin utuh ke barang_dead, lalu disembunyikan dari semua daftar
-- barang aplikasi. Bisa dipulihkan kapan saja persis seperti semula (id, harga, kategori, warna, HPP consignment).
-- Catatan transaksi lama (gudang, penjualan, penyesuaian) tidak disentuh.
-- Syarat pindah: stok semua lokasi 0 (menurut hitungan stok terakhir) dan tidak ada padanan marketplace aktif,
-- supaya nilai aset dan perhitungan stok tidak berubah.
create table if not exists public.barang_dead (
  id bigserial primary key,
  kode text not null,
  nama text,
  kategori text,
  data jsonb not null,
  alasan text,
  dipindah timestamptz not null default now(),
  dipindah_oleh text,
  dipulihkan timestamptz,
  dipulihkan_oleh text,
  alasan_pulih text
);
create unique index if not exists barang_dead_aktif on public.barang_dead (upper(kode)) where dipulihkan is null;
alter table public.barang_dead enable row level security;
revoke all on public.barang_dead from anon, authenticated;

-- tabel daftar barang yang ikut dipindah (bukan tabel catatan stok/transaksi)
create or replace function public._dead_tabel()
 returns text[] language sql immutable as $$
  select array['barang_order', 'katalog', 'online_stok_awal', 'robot_isi_barang', 'barang_impor', 'hpp_medan', 'hpp_sidoarjo', 'hpp_renon']
$$;

create or replace function public.barang_dead_daftar()
 returns json language plpgsql stable security definer set search_path to 'public' as $$
begin
  if (select public.peran_saya()) is distinct from 'manajemen' then return json_build_object('ok', false, 'pesan', 'Akses ditolak.'); end if;
  return json_build_object('ok', true,
    'aktif', coalesce((select json_agg(json_build_object('k', kode, 'n', nama, 'kat', kategori, 'al', alasan,
        'wk', to_char(dipindah at time zone 'Asia/Makassar', 'DD/MM/YYYY HH24:MI'), 'oleh', dipindah_oleh,
        'hj', (data -> 'barang_order' -> 0 ->> 'harga_jual')) order by dipindah desc) from barang_dead where dipulihkan is null), '[]'),
    'pulih', coalesce((select json_agg(x) from (select json_build_object('k', kode, 'n', nama,
        'wk', to_char(dipulihkan at time zone 'Asia/Makassar', 'DD/MM/YYYY HH24:MI'), 'oleh', dipulihkan_oleh, 'al', alasan_pulih) x
        from barang_dead where dipulihkan is not null order by dipulihkan desc limit 20) z), '[]'));
end $$;

create or replace function public.barang_dead_pindah(p_k text, p_alasan text, p_token text)
 returns json language plpgsql security definer set search_path to 'public' as $$
declare v_k text; v_al text; b record; t text; isi jsonb := '{}'; rows jsonb; st jsonb; tot numeric; n int; awalan text; maks int; nomor text;
begin
  if (select public.peran_saya()) is distinct from 'manajemen' then return json_build_object('ok', false, 'pesan', 'Akses ditolak.'); end if;
  v_al := left(btrim(regexp_replace(coalesce(p_alasan, ''), '\s+', ' ', 'g')), 300);
  if length(v_al) < 3 then return json_build_object('ok', false, 'pesan', 'Tulis alasan dulu (minimal 3 huruf), misalnya "tidak dijual lagi".'); end if;
  v_k := upper(left(btrim(coalesce(p_k, '')), 30));
  perform pg_advisory_xact_lock(hashtext('barang_dead|' || v_k));
  if coalesce(p_token, '') <> '' and exists (select 1 from toko_token where token = 'dead|' || left(p_token, 60)) then
    return json_build_object('ok', true, 'ulang', true, 'pesan', 'Sudah dipindahkan sebelumnya (tidak dicatat dua kali).');
  end if;
  select * into b from barang_order where upper(btrim(kode)) = v_k order by baris_sheet nulls last limit 1;
  if b.id is null then return json_build_object('ok', false, 'pesan', 'Barang ' || v_k || ' tidak ada di daftar barang.'); end if;
  if exists (select 1 from barang_dead where upper(kode) = v_k and dipulihkan is null) then
    return json_build_object('ok', false, 'pesan', v_k || ' sudah ada di dead stok.');
  end if;
  if exists (select 1 from mp_padanan where upper(btrim(kode)) = v_k and coalesce(status, '') <> 'Diabaikan') then
    return json_build_object('ok', false, 'pesan', v_k || ' masih dipasangkan ke produk marketplace. Ubah atau abaikan padanannya dulu, supaya penjualan marketplace tidak mengurangi stok barang yang sudah tidak aktif.');
  end if;
  select data into st from hasil_hitung where kunci = 'stok:semua';
  select (x ->> 'tot')::numeric into tot from jsonb_array_elements(coalesce(st -> 'barang', '[]')) x where upper(x ->> 'k') = v_k limit 1;
  if coalesce(tot, 0) <> 0 then
    return json_build_object('ok', false, 'pesan', 'Stok ' || b.nama_barang || ' masih ' || tot || ' pcs di semua lokasi. Dead stok hanya untuk barang yang stoknya sudah 0, supaya nilai aset tidak hilang. Nolkan dulu lewat penyesuaian stok.');
  end if;
  if exists (select 1 from online_stok_awal where upper(btrim(kode)) = v_k and coalesce(qty, 0) <> 0) then
    return json_build_object('ok', false, 'pesan', 'Stok awal online ' || v_k || ' tidak 0, jadi tidak bisa dipindah tanpa mengubah hitungan stok.');
  end if;

  foreach t in array public._dead_tabel() loop
    execute format('select coalesce(jsonb_agg(to_jsonb(z)), ''[]'') from public.%I z where upper(btrim(z.kode)) = $1', t) into rows using v_k;
    if jsonb_array_length(rows) > 0 then
      isi := isi || jsonb_build_object(t, rows);
      execute format('delete from public.%I where upper(btrim(kode)) = $1', t) using v_k;
    end if;
  end loop;

  insert into barang_dead (kode, nama, kategori, data, alasan, dipindah_oleh)
  values (v_k, b.nama_barang, b.kategori, isi, v_al, public._mgmt_nama() || ' (Master Data)');

  awalan := 'MD-' || to_char(now() at time zone 'Asia/Makassar', 'YYMMDD') || '-';
  select coalesce(max(case when substr(btrim(no), length(awalan) + 1) ~ '^\d+' then substring(substr(btrim(no), length(awalan) + 1) from '^\d+')::int else 0 end), 0)
    into maks from md_ubah_log where left(btrim(coalesce(no, '')), length(awalan)) = awalan;
  nomor := awalan || right('00' || (maks + 1)::text, 3);
  insert into md_ubah_log (no, waktu, jenis, kode, nama_barang, lokasi, warna, lama, baru, berlaku_mulai, alasan, oleh)
  values (nomor, now(), 'Dead stok', v_k, b.nama_barang, 'Daftar barang', '', 'Aktif', 'Dead stok',
          (now() at time zone 'Asia/Makassar')::date, v_al, public._mgmt_nama() || ' (Master Data)');
  if coalesce(p_token, '') <> '' then insert into toko_token (token) values ('dead|' || left(p_token, 60)) on conflict do nothing; end if;
  delete from halaman_cache where kunci is not null;
  return json_build_object('ok', true, 'no', nomor, 'pesan', b.nama_barang || ' (' || v_k || ') dipindah ke dead stok dan tidak muncul lagi di daftar barang. Bisa dipulihkan kapan saja dari tab Dead stok.');
end $$;

create or replace function public.barang_dead_pulihkan(p_k text, p_alasan text, p_token text)
 returns json language plpgsql security definer set search_path to 'public' as $$
declare v_k text; v_al text; d record; t text; r jsonb; awalan text; maks int; nomor text;
begin
  if (select public.peran_saya()) is distinct from 'manajemen' then return json_build_object('ok', false, 'pesan', 'Akses ditolak.'); end if;
  v_k := upper(left(btrim(coalesce(p_k, '')), 30));
  v_al := nullif(left(btrim(regexp_replace(coalesce(p_alasan, ''), '\s+', ' ', 'g')), 300), '');
  perform pg_advisory_xact_lock(hashtext('barang_dead|' || v_k));
  if coalesce(p_token, '') <> '' and exists (select 1 from toko_token where token = 'pulih|' || left(p_token, 60)) then
    return json_build_object('ok', true, 'ulang', true, 'pesan', 'Sudah dipulihkan sebelumnya (tidak dicatat dua kali).');
  end if;
  select * into d from barang_dead where upper(kode) = v_k and dipulihkan is null;
  if d.id is null then return json_build_object('ok', false, 'pesan', v_k || ' tidak ada di dead stok.'); end if;
  if exists (select 1 from barang_order where upper(btrim(kode)) = v_k) then
    return json_build_object('ok', false, 'pesan', 'Kode ' || v_k || ' sudah dipakai barang lain di daftar barang. Ganti kode barang itu dulu.');
  end if;
  foreach t in array public._dead_tabel() loop
    for r in select jsonb_array_elements(coalesce(d.data -> t, '[]')) loop
      if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = t and column_name = 'id' and is_identity = 'YES') then
        execute format('insert into public.%I overriding system value select * from jsonb_populate_record(null::public.%I, $1)', t, t) using r;
      else
        execute format('insert into public.%I select * from jsonb_populate_record(null::public.%I, $1)', t, t) using r;
      end if;
    end loop;
  end loop;
  update barang_dead set dipulihkan = now(), dipulihkan_oleh = public._mgmt_nama() || ' (Master Data)', alasan_pulih = v_al where id = d.id;

  awalan := 'MD-' || to_char(now() at time zone 'Asia/Makassar', 'YYMMDD') || '-';
  select coalesce(max(case when substr(btrim(no), length(awalan) + 1) ~ '^\d+' then substring(substr(btrim(no), length(awalan) + 1) from '^\d+')::int else 0 end), 0)
    into maks from md_ubah_log where left(btrim(coalesce(no, '')), length(awalan)) = awalan;
  nomor := awalan || right('00' || (maks + 1)::text, 3);
  insert into md_ubah_log (no, waktu, jenis, kode, nama_barang, lokasi, warna, lama, baru, berlaku_mulai, alasan, oleh)
  values (nomor, now(), 'Pulih dari dead stok', v_k, d.nama, 'Daftar barang', '', 'Dead stok', 'Aktif',
          (now() at time zone 'Asia/Makassar')::date, coalesce(v_al, 'Dipulihkan'), public._mgmt_nama() || ' (Master Data)');
  if coalesce(p_token, '') <> '' then insert into toko_token (token) values ('pulih|' || left(p_token, 60)) on conflict do nothing; end if;
  delete from halaman_cache where kunci is not null;
  return json_build_object('ok', true, 'no', nomor, 'pesan', d.nama || ' (' || v_k || ') sudah aktif lagi di daftar barang dengan data seperti semula.');
end $$;

revoke execute on function public._dead_tabel() from public, anon, authenticated;
revoke execute on function public.barang_dead_daftar() from public, anon;
revoke execute on function public.barang_dead_pindah(text, text, text) from public, anon;
revoke execute on function public.barang_dead_pulihkan(text, text, text) from public, anon;
grant execute on function public.barang_dead_daftar() to authenticated;
grant execute on function public.barang_dead_pindah(text, text, text) to authenticated;
grant execute on function public.barang_dead_pulihkan(text, text, text) to authenticated;

-- kode otomatis barang baru tidak boleh memakai lagi kode barang yang sedang di dead stok
CREATE OR REPLACE FUNCTION public._produk_kode_berikut(p_kat text)
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with a as (select public._produk_awalan(p_kat) aw),
  k as (select upper(btrim(kode)) kode from barang_order union all select upper(kode) from barang_dead where dipulihkan is null)
  select (select aw from a) || lpad((coalesce(max(substring(k.kode from '^' || (select aw from a) || '(\d+)$')::int), 0) + 1)::text, 2, '0')
    from k where k.kode ~ ('^' || (select aw from a) || '\d{2}$')
$function$;
revoke execute on function public._produk_kode_berikut(text) from public, anon, authenticated;
grant execute on function public._produk_kode_berikut(text) to service_role;
