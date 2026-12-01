-- 1 Des 2026 (SQL 245): tab "Bahan baru" di aplikasi Staf Bahan Baku.
-- Staf bahan baku / manajemen menambah bahan mentah baru ke daftar bahan_baku. Kode dibuat otomatis
-- (Bahan Kenka = BKnn, selain itu BMnn), nama yang sudah ada ditolak, setiap penambahan tercatat di bahan_baku_tambah.

create table if not exists public.bahan_baku_tambah (
  id bigserial primary key, kode text not null, nama text not null, satuan text, kelompok text, pengganti text, catatan text,
  oleh text, email text, waktu timestamptz not null default now()
);
alter table public.bahan_baku_tambah enable row level security;

create or replace function public.bbk_bahan_daftar() returns json
language plpgsql stable security definer set search_path to 'public' as $$
begin
  if not public._boleh_peran(array['bahan_baku', 'manajemen']) then return json_build_object('ok', false, 'pesan', 'Akses ditolak.'); end if;
  return json_build_object('ok', true,
    'rows', (select coalesce(json_agg(json_build_object('k', btrim(kode), 'n', btrim(nama_bahan), 's', satuan, 'kel', kelompok) order by kelompok, btrim(kode)), '[]') from bahan_baku),
    'kelompok', (select coalesce(json_agg(distinct kelompok), '[]') from bahan_baku where coalesce(kelompok, '') <> ''),
    'baru', (select coalesce(json_agg(json_build_object('k', kode, 'n', nama, 'p', pengganti, 'o', oleh, 'w', to_char(waktu at time zone 'Asia/Makassar', 'DD/MM/YYYY HH24:MI')) order by id desc), '[]')
             from (select * from bahan_baku_tambah order by id desc limit 20) t));
end $$;

create or replace function public.bbk_bahan_tambah(p_nama text, p_satuan text, p_kelompok text, p_pengganti text, p_catatan text, p_pengisi text) returns json
language plpgsql security definer set search_path to 'public' as $$
declare
  v_nama text := left(btrim(regexp_replace(coalesce(p_nama, ''), '\s+', ' ', 'g')), 80);
  v_sat text := lower(btrim(coalesce(p_satuan, '')));
  v_kel text := btrim(coalesce(p_kelompok, ''));
  v_oleh text := left(btrim(coalesce(p_pengisi, '')), 40);
  ada record; awal text; nomor int; v_kode text;
begin
  if not public._boleh_peran(array['bahan_baku', 'manajemen']) then return json_build_object('ok', false, 'pesan', 'Akses ditolak.'); end if;
  if length(v_nama) < 3 then return json_build_object('ok', false, 'pesan', 'Tulis nama bahan (minimal 3 huruf).'); end if;
  if v_sat not in ('kg', 'gram', 'liter', 'ml', 'pcs') then return json_build_object('ok', false, 'pesan', 'Pilih satuan: kg, gram, liter, ml, atau pcs.'); end if;
  if not exists (select 1 from bahan_baku where kelompok = v_kel) then return json_build_object('ok', false, 'pesan', 'Pilih kelompok bahan dari daftar.'); end if;
  if length(v_oleh) < 2 then return json_build_object('ok', false, 'pesan', 'Isi nama kamu dulu.'); end if;
  perform pg_advisory_xact_lock(hashtext('bahan_baku|tambah'));
  select btrim(kode) k, btrim(nama_bahan) n into ada from bahan_baku
   where lower(regexp_replace(nama_bahan, '[^a-zA-Z0-9]', '', 'g')) = lower(regexp_replace(v_nama, '[^a-zA-Z0-9]', '', 'g')) limit 1;
  if ada.k is not null then return json_build_object('ok', false, 'pesan', 'Bahan "' || ada.n || '" sudah ada di daftar (kode ' || ada.k || ').'); end if;
  awal := case when v_kel = 'Bahan Kenka' then 'BK' else 'BM' end;
  select coalesce(max((substring(btrim(kode) from '^' || awal || '(\d+)$'))::int), 0) + 1 into nomor from bahan_baku where btrim(kode) ~ ('^' || awal || '\d+$');
  v_kode := awal || lpad(nomor::text, 2, '0');
  insert into bahan_baku (kode, nama_bahan, satuan, stok_awal, stok_minimum, kelompok) values (v_kode, v_nama, v_sat, 0, null, v_kel);
  insert into bahan_baku_tambah (kode, nama, satuan, kelompok, pengganti, catatan, oleh, email)
  values (v_kode, v_nama, v_sat, v_kel, nullif(left(btrim(coalesce(p_pengganti, '')), 80), ''), nullif(left(btrim(coalesce(p_catatan, '')), 200), ''), v_oleh, auth.email());
  return json_build_object('ok', true, 'kode', v_kode, 'pesan', v_nama || ' ditambahkan ke daftar bahan dengan kode ' || v_kode || '. Stok awal 0; stok bertambah dari pembelian yang diterima.');
end $$;

revoke all on function public.bbk_bahan_daftar() from public, anon;
revoke all on function public.bbk_bahan_tambah(text, text, text, text, text, text) from public, anon;
grant execute on function public.bbk_bahan_daftar() to authenticated;
grant execute on function public.bbk_bahan_tambah(text, text, text, text, text, text) to authenticated;
