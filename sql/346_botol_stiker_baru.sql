-- 21 Des 2026: staf produksi menambah botol / stiker baru sendiri (aplikasi Produksi > Botol, stiker & packaging > Tambah botol / stiker).
-- Kode dibuat otomatis (BT.. / ST..), nama yang sudah ada ditolak, setiap penambahan tercatat (siapa, kapan).
create table if not exists public.bahan_tambah (
  id bigint generated always as identity primary key,
  kode text not null, jenis text not null, nama text not null, satuan text not null, stok_minimum numeric, catatan text,
  oleh text, email text, waktu timestamptz not null default now());
alter table public.bahan_tambah enable row level security;
revoke all on public.bahan_tambah from anon, authenticated;

create or replace function public._bahan_kunci_nama(p text)
returns text language sql immutable as $function$
  select lower(regexp_replace(regexp_replace(coalesce(p, ''), '^\s*(BT|ST|PG)\s*\d+\s*-\s*', '', 'i'), '[^a-zA-Z0-9]', '', 'g'));
$function$;

create or replace function public.bahan_kemasan_daftar()
returns json language plpgsql stable security definer set search_path to 'public' as $function$
begin
  if not public._boleh_peran(array['produksi']) then return json_build_object('ok', false, 'pesan', 'Akses ditolak.'); end if;
  return json_build_object('ok', true,
    'rows', coalesce((select json_agg(json_build_object('j', btrim(jenis), 'k', btrim(coalesce(kode, '')), 'n', btrim(nama), 's', btrim(coalesce(satuan, '')))
                      order by btrim(jenis), nullif(regexp_replace(coalesce(kode, ''), '\D', '', 'g'), '')::int nulls last, nama) from bahan where btrim(jenis) in ('Botol', 'Stiker')), '[]'::json),
    'baru', coalesce((select json_agg(json_build_object('k', kode, 'n', nama, 'j', jenis, 's', satuan, 'o', oleh, 'w', to_char(waktu at time zone 'Asia/Makassar', 'DD/MM/YYYY HH24:MI')) order by waktu desc)
                      from (select * from bahan_tambah order by waktu desc limit 15) z), '[]'::json));
end $function$;

create or replace function public.bahan_kemasan_tambah(p_jenis text, p_nama text, p_satuan text, p_minimum text, p_catatan text, p_pengisi text)
returns json language plpgsql security definer set search_path to 'public' as $function$
declare
  v_jenis text := initcap(lower(btrim(coalesce(p_jenis, ''))));
  v_nama text := left(btrim(regexp_replace(regexp_replace(coalesce(p_nama, ''), '^\s*(BT|ST|PG)\s*\d+\s*-\s*', '', 'i'), '\s+', ' ', 'g')), 70);
  v_sat text := lower(btrim(coalesce(p_satuan, '')));
  v_oleh text := left(btrim(coalesce(p_pengisi, '')), 40);
  v_min numeric; v_teks text := btrim(replace(replace(coalesce(p_minimum, ''), '.', ''), ',', '.'));
  ada record; awal text; nomor int; v_kode text; v_lengkap text;
begin
  if not public._boleh_peran(array['produksi']) then return json_build_object('ok', false, 'pesan', 'Akses ditolak.'); end if;
  if v_jenis not in ('Botol', 'Stiker') then return json_build_object('ok', false, 'pesan', 'Pilih jenisnya: Botol atau Stiker.'); end if;
  if length(v_nama) < 3 then return json_build_object('ok', false, 'pesan', 'Tulis namanya (minimal 3 huruf).'); end if;
  if v_jenis = 'Botol' then v_sat := 'pcs';
  elsif v_sat not in ('lembar', 'roll') then return json_build_object('ok', false, 'pesan', 'Pilih satuan stiker: lembar atau roll.'); end if;
  if v_teks <> '' then
    if v_teks !~ '^\d+(\.\d+)?$' then return json_build_object('ok', false, 'pesan', 'Stok minimum harus angka.'); end if;
    v_min := v_teks::numeric;
    if v_min > 1000000 then return json_build_object('ok', false, 'pesan', 'Stok minimum terlalu besar. Periksa lagi.'); end if;
  end if;
  if length(v_oleh) < 2 then return json_build_object('ok', false, 'pesan', 'Isi nama kamu dulu.'); end if;
  perform pg_advisory_xact_lock(hashtext('bahan|tambah'));
  select btrim(coalesce(kode, '')) k, btrim(nama) n into ada from bahan
   where btrim(jenis) = v_jenis and public._bahan_kunci_nama(nama) = public._bahan_kunci_nama(v_nama) limit 1;
  if ada.n is not null then return json_build_object('ok', false, 'pesan', '"' || ada.n || '" sudah ada di daftar. Tidak perlu ditambahkan lagi.'); end if;
  awal := case when v_jenis = 'Botol' then 'BT' else 'ST' end;
  select coalesce(max((substring(btrim(kode) from '^' || awal || '(\d+)$'))::int), 0) + 1 into nomor from bahan where btrim(kode) ~ ('^' || awal || '\d+$');
  v_kode := awal || nomor::text;
  v_lengkap := v_kode || ' - ' || v_nama;
  insert into bahan (jenis, nama, catatan, kode, stok_awal, stok_minimum, satuan)
  values (v_jenis, v_lengkap, nullif(left(btrim(coalesce(p_catatan, '')), 200), ''), v_kode, 0, v_min, v_sat);
  insert into bahan_tambah (kode, jenis, nama, satuan, stok_minimum, catatan, oleh, email)
  values (v_kode, v_jenis, v_lengkap, v_sat, v_min, nullif(left(btrim(coalesce(p_catatan, '')), 200), ''), v_oleh, auth.email());
  return json_build_object('ok', true, 'kode', v_kode,
    'pesan', v_lengkap || ' ditambahkan. Stok awal 0: stok bertambah saat barang datang dicatat. Kalau barangnya sudah ada di rak, isi jumlahnya lewat Penyesuaian stok produksi.');
end $function$;

revoke all on function public.bahan_kemasan_daftar(), public.bahan_kemasan_tambah(text, text, text, text, text, text) from public, anon;
grant execute on function public.bahan_kemasan_daftar(), public.bahan_kemasan_tambah(text, text, text, text, text, text) to authenticated;

insert into app_pembaruan (judul, isi, oleh, aplikasi)
select 'Tambah botol atau stiker baru sendiri',
       'Di menu "Botol, stiker & packaging" ada bagian baru "Tambah botol / stiker". Kalau ada botol atau stiker yang belum ada di daftar, pilih jenisnya, tulis namanya, lalu tekan Tambah. Kode (BT.. atau ST..) dibuat otomatis, dan nama yang sudah ada tidak bisa ditambahkan dua kali. Stok awalnya 0: stok bertambah saat barang datang dicatat, atau isi lewat Penyesuaian stok produksi kalau barangnya sudah ada.',
       'manajemen Moscow Supplies', array['produksi', 'master']
where not exists (select 1 from app_pembaruan where judul = 'Tambah botol atau stiker baru sendiri');
