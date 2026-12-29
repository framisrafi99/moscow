-- 403 (29 Des 2026): resi paket instan Shopee ikut diperbarui sampai dijemput, kode jemput kurir tampil di Kantor Packing.
-- Sebab: Shopee mengganti nomor resi saat kurir instan dicari ulang, sedangkan resi hanya diambil sekali.
-- Dibaca oleh Edge Function shopee-jemput tiap 2 menit (hanya kalau ada paket instan yang menunggu). Tidak mengubah apa pun di Shopee.
alter table public.mp_api_pesanan_kirim add column if not exists kode_jemput text, add column if not exists jemput_status text, add column if not exists jemput_dicek timestamptz;

create table if not exists public.mp_resi_lama (
  platform text not null, resi text not null, no_pesanan text not null, resi_baru text not null, waktu timestamptz not null default now(),
  primary key (platform, resi));
create index if not exists mp_resi_lama_pesanan on public.mp_resi_lama (platform, no_pesanan);
alter table public.mp_resi_lama enable row level security;
revoke all on public.mp_resi_lama from public, anon, authenticated;

create or replace function public._mp_resi_berganti() returns trigger
language plpgsql security definer set search_path to 'public' as $$
begin
  delete from mp_resi_lama where platform = new.platform and resi = upper(new.resi);
  insert into mp_resi_lama (platform, resi, no_pesanan, resi_baru) values (new.platform, upper(old.resi), new.no_pesanan, new.resi)
    on conflict (platform, resi) do update set no_pesanan = excluded.no_pesanan, resi_baru = excluded.resi_baru, waktu = now();
  return null;
end $$;
revoke execute on function public._mp_resi_berganti() from public, anon, authenticated;
drop trigger if exists mp_api_kirim_resi_berganti on public.mp_api_pesanan_kirim;
create trigger mp_api_kirim_resi_berganti after update of resi on public.mp_api_pesanan_kirim for each row
  when (new.platform = 'shopee' and old.resi is not null and new.resi is not null and upper(old.resi) <> upper(new.resi))
  execute function public._mp_resi_berganti();

-- Paket instan yang masih menunggu kurir. Yang menurut Shopee sudah jalan dicek lagi tiap 15 menit, jaga-jaga kalau kembali.
create or replace function public._mp_instan_perlu() returns table (no_pesanan text)
language sql stable security definer set search_path to 'public' as $$
  select p.no_pesanan from mp_api_pesanan p join mp_api_pesanan_kirim k on k.platform = p.platform and k.no_pesanan = p.no_pesanan
   where p.platform = 'shopee' and p.waktu_dibuat > now() - interval '7 days' and public._kp_instan(k.ekspedisi, k.layanan) is not null
     and public._kp_tahap(p.platform, p.status) in ('belum_diatur', 'kemas') and (k.resi is not null or p.status <> 'READY_TO_SHIP')
     and (k.jemput_dicek is null or public._kp_tahap('shopee', coalesce(k.jemput_status, 'PROCESSED')) not in ('jalan', 'batal') or k.jemput_dicek < now() - interval '15 minutes')
   order by k.jemput_dicek nulls first, p.waktu_dibuat limit 40
$$;
revoke execute on function public._mp_instan_perlu() from public, anon, authenticated;
grant execute on function public._mp_instan_perlu() to service_role;

create or replace function public.mp_api_tarik_jemput() returns bigint
language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare k text;
begin
  if not exists (select 1 from public._mp_instan_perlu()) then return null; end if;
  select nilai into k from public.mp_api_atur where kunci = 'shopee_mulai_kunci';
  if k is null then return null; end if;
  return net.http_get(url := 'https://ufhuvwfudblbyrwzugaa.supabase.co/functions/v1/shopee-jemput?simpan=1&jemput=' || k, timeout_milliseconds := 60000);
end $$;
revoke execute on function public.mp_api_tarik_jemput() from public, anon, authenticated;
select cron.schedule('mp-api-tarik-jemput', '*/2 * * * *', 'select public.mp_api_tarik_jemput()');

create or replace function public.kp_instan_baca() returns json
language plpgsql stable security definer set search_path to 'public' as $$
begin
  if not public._kp_boleh() then raise exception 'Akses ditolak.'; end if;
  return json_build_object(
    'segar', (select min(coalesce(waktu, 'epoch')) from kp_segar where platform in ('shopee', 'tiktok')),
    'ada', (select coalesce(json_agg(json_build_object('p', p.platform, 'no', p.no_pesanan, 'ins', public._kp_instan(k.ekspedisi, k.layanan), 'eks', k.ekspedisi, 'resi', k.resi,
              'w', coalesce(p.waktu_bayar, p.waktu_dibuat), 'b', public._kp_barang(p.barang)) order by p.waktu_dibuat), '[]')
       from mp_api_pesanan p join mp_api_pesanan_kirim k on k.platform = p.platform and k.no_pesanan = p.no_pesanan
      where p.waktu_dibuat > now() - interval '7 days' and public._kp_instan(k.ekspedisi, k.layanan) is not null
        and public._kp_tahap(p.platform, p.status) in ('belum_diatur', 'kemas')
        and not exists (select 1 from kp_cetak c where c.platform = p.platform and c.no_pesanan = p.no_pesanan)
        and not exists (select 1 from kp_scan s where s.platform = p.platform and s.no_pesanan = p.no_pesanan)),
    'jemput', (select coalesce(json_agg(json_build_object('p', p.platform, 'no', p.no_pesanan, 'eks', k.ekspedisi, 'ins', public._kp_instan(k.ekspedisi, k.layanan), 'resi', k.resi, 'kode', k.kode_jemput,
              'gagal', coalesce(k.jemput_status, p.status) = 'RETRY_SHIP', 'dicek', k.jemput_dicek, 'cetak', c.terakhir, 'kemas', s.waktu is not null,
              'ganti', c.terakhir is not null and exists (select 1 from mp_resi_lama l where l.platform = p.platform and l.no_pesanan = p.no_pesanan and l.waktu > c.terakhir),
              'b', public._kp_barang(p.barang)) order by p.waktu_dibuat), '[]')
       from mp_api_pesanan p join mp_api_pesanan_kirim k on k.platform = p.platform and k.no_pesanan = p.no_pesanan
       left join kp_cetak c on c.platform = p.platform and c.no_pesanan = p.no_pesanan left join kp_scan s on s.platform = p.platform and s.no_pesanan = p.no_pesanan
      where p.platform = 'shopee' and p.waktu_dibuat > now() - interval '7 days' and public._kp_instan(k.ekspedisi, k.layanan) is not null and k.resi is not null
        and public._kp_tahap(p.platform, p.status) in ('belum_diatur', 'kemas') and public._kp_tahap('shopee', coalesce(k.jemput_status, 'PROCESSED')) not in ('jalan', 'batal')));
end $$;

-- Scan label yang resinya sudah diganti: diberi tahu supaya dicetak ulang, bukan "tidak ditemukan".
do $do$
declare d text;
begin
  d := pg_get_functiondef('public.kp_isi_buka(text)'::regprocedure);
  if position('mp_resi_lama' in d) = 0 then
    d := replace(d, E'  d := public._kp_isi_cari(v);\n', E'  d := public._kp_isi_cari(v);\n  if jsonb_array_length(d -> ''pesanan'') = 0 and exists (select 1 from mp_resi_lama where resi = v) then\n    return (select json_build_object(''hasil'', ''resi_lama'', ''kode'', v, ''no'', no_pesanan, ''baru'', resi_baru, ''platform'', platform) from mp_resi_lama where resi = v limit 1);\n  end if;\n');
    if position('mp_resi_lama' in d) = 0 then raise exception 'kp_isi_buka tidak cocok'; end if;
    execute d;
  end if;
  d := pg_get_functiondef('public.kp_cek_scan(text)'::regprocedure);
  if position('mp_resi_lama' in d) = 0 then
    d := replace(d, E'  if n = 0 then\n', E'  if n = 0 and exists (select 1 from mp_resi_lama where resi = v) then\n    return (select json_build_object(''hasil'', ''salah'', ''lama'', true, ''kode'', v, ''pesan'', ''Resi pesanan '' || no_pesanan || '' sudah diganti Shopee. Cetak ulang resinya, tempel, lalu scan resi yang baru.'') from mp_resi_lama where resi = v limit 1);\n  end if;\n  if n = 0 then\n');
    if position('mp_resi_lama' in d) = 0 then raise exception 'kp_cek_scan tidak cocok'; end if;
    execute d;
  end if;
end $do$;
