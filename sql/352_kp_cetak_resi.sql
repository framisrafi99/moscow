-- 352 (22 Des 2026): Kantor Packing - Cetak resi. Catatan resi yang sudah dicetak (kali = 0: ditandai, dicetak di luar aplikasi).
-- File resi diambil Edge Function resi-cetak dan tidak disimpan. kp_cetak_tiktok = 'ya' setelah aplikasi TikTok Shop mendapat izin fulfillment.
create table if not exists public.kp_cetak (
  platform text not null,
  no_pesanan text not null,
  pertama timestamptz not null default now(),
  terakhir timestamptz not null default now(),
  kali int not null default 0,
  oleh text,
  primary key (platform, no_pesanan)
);
create index if not exists kp_cetak_terakhir on public.kp_cetak (terakhir);
alter table public.kp_cetak enable row level security;
insert into public.mp_api_atur (kunci, nilai) values ('kp_cetak_tiktok', 'belum') on conflict (kunci) do nothing;

create or replace function public.kp_cetak_baca()
returns json language plpgsql stable security definer set search_path to 'public' as $$
begin
  if not public._kp_boleh() then raise exception 'Akses ditolak.'; end if;
  return json_build_object(
    'tiktok', coalesce((select nilai from mp_api_atur where kunci = 'kp_cetak_tiktok'), '') = 'ya',
    'cetak', (select coalesce(json_agg(json_build_object('p', platform, 'no', no_pesanan, 'w', terakhir, 'kali', kali, 'oleh', oleh)), '[]') from kp_cetak where terakhir > now() - interval '15 days'));
end $$;
revoke all on function public.kp_cetak_baca() from public, anon;
grant execute on function public.kp_cetak_baca() to authenticated;

create or replace function public.kp_cetak_catat(p_platform text, p_no text[], p_luar boolean default false)
returns json language plpgsql security definer set search_path to 'public' as $$
declare n int; siapa text;
begin
  if not public._kp_boleh() then raise exception 'Akses ditolak.'; end if;
  if p_platform not in ('shopee', 'tiktok', 'lazada') or coalesce(array_length(p_no, 1), 0) not between 1 and 300 then raise exception 'Pilih pesanan dulu.'; end if;
  siapa := coalesce((select nama from pengguna where aktif and email = lower(coalesce(auth.jwt() ->> 'email', '')) limit 1), auth.jwt() ->> 'email');
  insert into kp_cetak as c (platform, no_pesanan, kali, oleh)
  select p.platform, p.no_pesanan, case when p_luar then 0 else 1 end, siapa from mp_api_pesanan p where p.platform = p_platform and p.no_pesanan = any (p_no)
  on conflict (platform, no_pesanan) do update set terakhir = now(), oleh = excluded.oleh,
    kali = c.kali + case when not p_luar and c.terakhir < now() - interval '20 seconds' then 1 else 0 end;
  get diagnostics n = row_count;
  return json_build_object('ok', true, 'jumlah', n);
end $$;
revoke all on function public.kp_cetak_catat(text, text[], boolean) from public, anon;
grant execute on function public.kp_cetak_catat(text, text[], boolean) to authenticated;
