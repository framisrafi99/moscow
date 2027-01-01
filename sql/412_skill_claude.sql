-- 412: daftar skill Claude dan aturan yang dibacanya (Master Data > Skill Claude).
-- Langkah kerja ada di skill. Aturan yang sering berubah ada di skill_aturan, dibaca skill setiap kali dipakai,
-- jadi aturan baru langsung diikuti tanpa menyimpan ulang skillnya. Hanya peran manajemen.
-- Isi daftar dan aturan tidak ditulis di repo ini (repo publik).
create table public.skill_daftar (
  nama text primary key, judul text not null, guna text not null, contoh jsonb not null default '[]'::jsonb,
  urut int not null default 100, aktif boolean not null default true,
  dibuat timestamptz not null default now(), diubah timestamptz not null default now());
create table public.skill_aturan (
  id bigint generated always as identity primary key,
  skill text not null references public.skill_daftar(nama), isi text not null check (length(isi) between 5 and 600),
  aktif boolean not null default true, oleh text not null default 'manajemen Moscow Supplies',
  waktu timestamptz not null default now(), dihentikan timestamptz);
create unique index skill_aturan_sama on public.skill_aturan (skill, lower(isi)) where aktif;
alter table public.skill_daftar enable row level security;
alter table public.skill_aturan enable row level security;
revoke all on table public.skill_daftar, public.skill_aturan from public, anon, authenticated;

create function public.skill_baca() returns json language plpgsql stable security definer set search_path to 'public' as $f$
begin
  if public.peran_saya() is distinct from 'manajemen' then raise exception 'Akses ditolak.'; end if;
  return (select coalesce(json_agg(json_build_object('nama', d.nama, 'judul', d.judul, 'guna', d.guna, 'contoh', d.contoh, 'dibuat', d.dibuat,
      'diubah', greatest(d.diubah, (select max(greatest(a.waktu, coalesce(a.dihentikan, a.waktu))) from skill_aturan a where a.skill = d.nama)),
      'aturan', (select coalesce(json_agg(json_build_object('id', a.id, 'isi', a.isi, 'waktu', a.waktu) order by a.id), '[]'::json) from skill_aturan a where a.skill = d.nama and a.aktif))
      order by d.urut, d.judul), '[]'::json) from skill_daftar d where d.aktif);
end $f$;
revoke all on function public.skill_baca() from public, anon;
grant execute on function public.skill_baca() to authenticated;

create function public.skill_aturan_tambah(p_skill text, p_isi text) returns json language plpgsql security definer set search_path to 'public' as $f$
declare t text := btrim(regexp_replace(coalesce(p_isi, ''), '\s+', ' ', 'g'));
begin
  if public.peran_saya() is distinct from 'manajemen' then raise exception 'Akses ditolak.'; end if;
  if length(t) < 5 then return json_build_object('ok', false, 'pesan', 'Tulis aturannya dulu, minimal 5 huruf.'); end if;
  if length(t) > 600 then return json_build_object('ok', false, 'pesan', 'Aturannya terlalu panjang. Maksimal 600 huruf.'); end if;
  if not exists (select 1 from skill_daftar where nama = p_skill and aktif) then return json_build_object('ok', false, 'pesan', 'Skill tidak ditemukan.'); end if;
  insert into skill_aturan (skill, isi) values (p_skill, t) on conflict (skill, lower(isi)) where aktif do nothing;   -- tekan dua kali = tetap satu
  return json_build_object('ok', true);
end $f$;
revoke all on function public.skill_aturan_tambah(text, text) from public, anon;
grant execute on function public.skill_aturan_tambah(text, text) to authenticated;

create function public.skill_aturan_henti(p_id bigint) returns json language plpgsql security definer set search_path to 'public' as $f$
begin
  if public.peran_saya() is distinct from 'manajemen' then raise exception 'Akses ditolak.'; end if;
  update skill_aturan set aktif = false, dihentikan = now() where id = p_id and aktif;
  return json_build_object('ok', true);
end $f$;
revoke all on function public.skill_aturan_henti(bigint) from public, anon;
grant execute on function public.skill_aturan_henti(bigint) to authenticated;
