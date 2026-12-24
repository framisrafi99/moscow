-- Produk baru dari satu pintu (24 Des 2026): sekali isi, dibuat di Shopee, Tokopedia, Lazada lewat Edge Function produk-baru.
create table if not exists public.kp_produk_baru (
  token text primary key, nama text not null, isi jsonb not null, oleh text, dibuat timestamptz not null default now());
create table if not exists public.kp_produk_baru_toko (
  token text not null references public.kp_produk_baru(token) on delete cascade, platform text not null, hasil text not null default 'proses',
  id_produk text, pesan text, badan jsonb, waktu timestamptz not null default now(), primary key (token, platform));
alter table public.kp_produk_baru enable row level security;
alter table public.kp_produk_baru_toko enable row level security;
revoke all on public.kp_produk_baru, public.kp_produk_baru_toko from anon, authenticated;
-- uji = hanya manajemen; ya = semua peran Kantor Packing; lainnya = mati
insert into public.mp_api_atur (kunci, nilai) values ('kp_baru', 'uji') on conflict (kunci) do nothing;
create or replace function public.kp_produk_baru_daftar() returns json language plpgsql stable security definer set search_path to 'public' as $f$
declare m text := coalesce((select nilai from mp_api_atur where kunci = 'kp_baru'), '');
begin
  if not public._kp_boleh() then raise exception 'Akses ditolak.'; end if;
  return json_build_object('boleh', m = 'ya' or (m = 'uji' and public.peran_saya() = 'manajemen'), 'mode', m,
    'daftar', (select coalesce(json_agg(json_build_object('token', b.token, 'nama', b.nama, 'w', b.dibuat, 'oleh', b.oleh, 'isi', b.isi - 'deskripsi',
        'toko', (select coalesce(json_object_agg(t.platform, json_build_object('hasil', t.hasil, 'id', t.id_produk, 'pesan', t.pesan)), '{}') from kp_produk_baru_toko t where t.token = b.token)) order by b.dibuat desc), '[]')
      from (select * from kp_produk_baru order by dibuat desc limit 40) b));
end $f$;
revoke all on function public.kp_produk_baru_daftar() from public, anon;
grant execute on function public.kp_produk_baru_daftar() to authenticated;
-- Klaim satu toko untuk satu produk baru: tidak pernah dibuat dua kali. Hanya yang jelas gagal yang boleh diulang.
create or replace function public._kp_baru_klaim(p_token text, p_platform text) returns text language plpgsql security definer set search_path to 'public' as $f$
declare h text;
begin
  insert into kp_produk_baru_toko (token, platform) values (p_token, p_platform) on conflict do nothing;
  if found then return 'baru'; end if;
  update kp_produk_baru_toko set hasil = 'proses', pesan = null, waktu = now() where token = p_token and platform = p_platform and hasil = 'gagal';
  if found then return 'baru'; end if;
  select hasil into h from kp_produk_baru_toko where token = p_token and platform = p_platform;
  return h;
end $f$;
revoke all on function public._kp_baru_klaim(text, text) from public, anon, authenticated;
