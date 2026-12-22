-- 339 (22 Des 2026): Aplikasi Kantor Packing tahap 1 - CEK KIRIM dengan scan resi.
-- Scan resi (atau nomor pesanan) -> pesanan ditandai sudah dikemas. Daftar "belum discan" = paket yang terlewat.
-- Hanya mencatat di sistem sendiri; tidak mengubah apa pun di marketplace. Tidak menyimpan data pembeli.

create table if not exists public.kp_scan (
  id bigint generated always as identity primary key,
  platform text not null,
  no_pesanan text not null,
  resi text,
  waktu timestamptz not null default now(),
  oleh text,
  unique (platform, no_pesanan)
);
create index if not exists kp_scan_waktu on public.kp_scan (waktu);
alter table public.kp_scan enable row level security;

-- Kode yang discan tapi pesanannya belum dikenali (data marketplace belum tertarik). Dicocokkan otomatis kemudian.
create table if not exists public.kp_scan_tunda (
  kode text primary key,
  waktu timestamptz not null default now(),
  oleh text
);
alter table public.kp_scan_tunda enable row level security;

create index if not exists mp_api_pesanan_no on public.mp_api_pesanan (no_pesanan);

-- Tahap pesanan untuk Kantor Packing: belum_diatur (belum ada resi) | kemas (resi ada, menunggu kurir) | jalan | batal | lain
create or replace function public._kp_tahap(p_platform text, p_status text)
returns text language sql immutable as $$
  select case
    when p_platform = 'shopee' then case
      when p_status = 'READY_TO_SHIP' then 'belum_diatur'
      when p_status in ('PROCESSED', 'RETRY_SHIP') then 'kemas'
      when p_status in ('SHIPPED', 'TO_CONFIRM_RECEIVE', 'COMPLETED', 'TO_RETURN') then 'jalan'
      when p_status in ('CANCELLED', 'IN_CANCEL') then 'batal' else 'lain' end
    when p_platform = 'tiktok' then case
      when p_status = 'AWAITING_SHIPMENT' then 'belum_diatur'
      when p_status in ('AWAITING_COLLECTION', 'PARTIALLY_SHIPPING') then 'kemas'
      when p_status in ('IN_TRANSIT', 'DELIVERED', 'COMPLETED') then 'jalan'
      when p_status = 'CANCELLED' then 'batal' else 'lain' end
    when p_platform = 'lazada' then case
      when lower(p_status) = 'pending' then 'belum_diatur'
      when lower(p_status) in ('packed', 'repacked', 'ready_to_ship', 'ready_to_ship_pending', 'topack', 'toship') then 'kemas'
      when lower(p_status) in ('canceled', 'cancelled') then 'batal'
      when lower(p_status) = 'unpaid' then 'lain' else 'jalan' end
    else 'lain' end
$$;

-- Pesanan yang resinya belum tersimpan (dipakai shopee-resi & lazada-resi; hanya service role).
create or replace function public._mp_resi_perlu(p_platform text, p_batas int default 300)
returns table (no_pesanan text) language sql stable security definer set search_path to 'public' as $$
  select p.no_pesanan
    from mp_api_pesanan p left join mp_api_pesanan_kirim k on k.platform = p.platform and k.no_pesanan = p.no_pesanan
   where p.platform = p_platform and k.resi is null and p.waktu_dibuat > now() - interval '10 days'
     and public._kp_tahap(p.platform, p.status) in ('kemas', 'jalan', 'belum_diatur')
     and (p_platform <> 'shopee' or p.status <> 'READY_TO_SHIP')
   order by (public._kp_tahap(p.platform, p.status) = 'kemas') desc, p.waktu_dibuat desc
   limit greatest(1, least(coalesce(p_batas, 300), 1000))
$$;
revoke all on function public._mp_resi_perlu(text, int) from public, anon, authenticated;
grant execute on function public._mp_resi_perlu(text, int) to service_role;

create or replace function public._kp_boleh() returns boolean language sql stable security definer set search_path to 'public' as $$
  select coalesce((select public.peran_saya()), '') in ('manajemen', 'kendali_bisnis', 'gudang')
$$;

-- Isi pesanan untuk layar: nama, variasi, qty, + kode barang & warna bila sudah dipadankan.
create or replace function public._kp_barang(p_barang jsonb)
returns jsonb language sql stable security definer set search_path to 'public' as $$
  select coalesce(jsonb_agg(jsonb_build_object('n', e ->> 'nama', 'v', coalesce(e ->> 'variasi', ''), 'q', coalesce((e ->> 'qty')::numeric, 1),
           'k', pd.kode, 'w', pd.warna) order by o), '[]'::jsonb)
    from jsonb_array_elements(coalesce(p_barang, '[]'::jsonb)) with ordinality t(e, o)
    left join lateral (
      select upper(m.kode) kode, m.warna from mp_padanan m
       where coalesce(m.status, '') <> 'Diabaikan' and coalesce(m.kode, '') <> ''
         and upper(public._mp_t(m.nama_produk, 250) || '|' || public._mp_t(coalesce(m.variasi, ''), 120))
           = upper(public._mp_t(e ->> 'nama', 250) || '|' || public._mp_t(coalesce(e ->> 'variasi', ''), 120))
       order by m.waktu desc limit 1) pd on true
$$;

-- Cocokkan kode yang tertunda dengan pesanan yang sekarang sudah dikenali.
create or replace function public._kp_cocokkan_tunda()
returns int language plpgsql security definer set search_path to 'public' as $$
declare t record; n int := 0; ada boolean;
begin
  for t in select * from kp_scan_tunda order by waktu loop
    ada := false;
    insert into kp_scan (platform, no_pesanan, resi, waktu, oleh)
    select p.platform, p.no_pesanan, k.resi, t.waktu, t.oleh
      from mp_api_pesanan p left join mp_api_pesanan_kirim k on k.platform = p.platform and k.no_pesanan = p.no_pesanan
     where (p.no_pesanan = t.kode or upper(k.resi) = t.kode) and public._kp_tahap(p.platform, p.status) <> 'batal'
    on conflict (platform, no_pesanan) do nothing;
    select exists (select 1 from mp_api_pesanan p left join mp_api_pesanan_kirim k on k.platform = p.platform and k.no_pesanan = p.no_pesanan
                    where p.no_pesanan = t.kode or upper(k.resi) = t.kode) into ada;
    if ada then delete from kp_scan_tunda where kode = t.kode; n := n + 1; end if;
  end loop;
  return n;
end $$;
revoke all on function public._kp_cocokkan_tunda() from public, anon, authenticated;

-- Scan satu kode (nomor resi atau nomor pesanan). Scan ulang tidak membuat catatan dobel.
create or replace function public.kp_cek_scan(p_kode text)
returns json language plpgsql security definer set search_path to 'public' as $$
declare v text := upper(regexp_replace(coalesce(p_kode, ''), '\s+', '', 'g')); r record; lama record; siapa text; hasil text; n int := 0; daftar jsonb := '[]'::jsonb;
begin
  if not public._kp_boleh() then raise exception 'Akses ditolak.'; end if;
  if length(v) < 6 or length(v) > 60 then return json_build_object('hasil', 'salah', 'kode', v, 'pesan', 'Kode tidak dikenali. Scan barcode resi.'); end if;
  siapa := coalesce((select nama from pengguna where aktif and email = lower(coalesce(auth.jwt() ->> 'email', '')) limit 1), auth.jwt() ->> 'email');
  for r in
    select p.platform, p.no_pesanan, p.status, p.barang, p.jumlah_barang, k.resi, k.ekspedisi, public._kp_tahap(p.platform, p.status) tahap
      from mp_api_pesanan p left join mp_api_pesanan_kirim k on k.platform = p.platform and k.no_pesanan = p.no_pesanan
     where p.no_pesanan = v or upper(k.resi) = v
     order by p.waktu_dibuat desc limit 5
  loop
    n := n + 1;
    select * into lama from kp_scan s where s.platform = r.platform and s.no_pesanan = r.no_pesanan;
    if r.tahap = 'batal' then hasil := 'batal';
    elsif lama.id is not null then hasil := 'sudah';
    else
      insert into kp_scan (platform, no_pesanan, resi, oleh) values (r.platform, r.no_pesanan, r.resi, siapa) on conflict (platform, no_pesanan) do nothing;
      hasil := 'ok';
    end if;
    daftar := daftar || jsonb_build_object('hasil', hasil, 'platform', r.platform, 'no', r.no_pesanan, 'resi', r.resi, 'ekspedisi', r.ekspedisi, 'tahap', r.tahap,
      'waktu', coalesce(lama.waktu, now()), 'oleh', coalesce(lama.oleh, siapa), 'barang', public._kp_barang(r.barang));
  end loop;
  if n = 0 then
    insert into kp_scan_tunda (kode, oleh) values (v, siapa) on conflict (kode) do nothing;
    return json_build_object('hasil', 'tunda', 'kode', v, 'pesan', 'Pesanan belum dikenali. Kode disimpan dan dicocokkan otomatis saat data marketplace masuk.');
  end if;
  return json_build_object('hasil', daftar -> 0 ->> 'hasil', 'kode', v, 'pesanan', daftar);
end $$;
revoke all on function public.kp_cek_scan(text) from public, anon;
grant execute on function public.kp_cek_scan(text) to authenticated;

-- Batalkan tanda scan (salah scan).
create or replace function public.kp_cek_urung(p_platform text, p_no text)
returns json language plpgsql security definer set search_path to 'public' as $$
declare n int;
begin
  if not public._kp_boleh() then raise exception 'Akses ditolak.'; end if;
  delete from kp_scan where platform = p_platform and no_pesanan = p_no and waktu > now() - interval '3 days';
  get diagnostics n = row_count;
  return json_build_object('ok', n > 0);
end $$;
revoke all on function public.kp_cek_urung(text, text) from public, anon;
grant execute on function public.kp_cek_urung(text, text) to authenticated;

create or replace function public.kp_cek_tunda_hapus(p_kode text)
returns json language plpgsql security definer set search_path to 'public' as $$
begin
  if not public._kp_boleh() then raise exception 'Akses ditolak.'; end if;
  delete from kp_scan_tunda where kode = upper(btrim(p_kode));
  return json_build_object('ok', true);
end $$;
revoke all on function public.kp_cek_tunda_hapus(text) from public, anon;
grant execute on function public.kp_cek_tunda_hapus(text) to authenticated;

-- Ringkasan + daftar untuk layar Cek kirim.
create or replace function public.kp_cek_daftar()
returns json language plpgsql security definer set search_path to 'public' as $$
declare hasil json; hari timestamptz := ((now() at time zone 'Asia/Makassar')::date)::timestamp at time zone 'Asia/Makassar';
begin
  if not public._kp_boleh() then raise exception 'Akses ditolak.'; end if;
  perform public._kp_cocokkan_tunda();
  with a as materialized (
    select p.platform, p.no_pesanan, p.status, p.barang, p.jumlah_barang, p.waktu_dibuat, p.waktu_siap_kirim, p.ditarik, k.resi, k.ekspedisi,
           public._kp_tahap(p.platform, p.status) tahap, s.waktu scan, s.oleh
      from mp_api_pesanan p
      left join mp_api_pesanan_kirim k on k.platform = p.platform and k.no_pesanan = p.no_pesanan
      left join kp_scan s on s.platform = p.platform and s.no_pesanan = p.no_pesanan
     where p.waktu_dibuat > now() - interval '14 days'),
  belum as materialized (select * from a where scan is null and (tahap = 'kemas' or (tahap = 'belum_diatur' and resi is not null))),
  hariini as (select * from a where scan >= hari),
  -- sudah discan tapi kemudian dibatalkan: paketnya perlu ditarik kembali
  tarik as (select * from a where scan is not null and tahap = 'batal' and scan > now() - interval '7 days'),
  -- padanan dihitung sekali (bukan per barang) supaya cepat; cara per barang (_kp_barang) membuat daftar kena batas waktu
  pd as materialized (
    select distinct on (k) k, kode, warna from (
      select upper(public._mp_t(nama_produk, 250) || '|' || public._mp_t(coalesce(variasi, ''), 120)) k, upper(kode) kode, warna, waktu
        from mp_padanan where coalesce(status, '') <> 'Diabaikan' and coalesce(kode, '') <> '') z
     order by k, waktu desc),
  bb as (
    select b.platform, b.no_pesanan,
           jsonb_agg(jsonb_build_object('n', e ->> 'nama', 'v', coalesce(e ->> 'variasi', ''), 'q', coalesce((e ->> 'qty')::numeric, 1), 'k', pd.kode, 'w', pd.warna) order by o) isi
      from belum b cross join lateral jsonb_array_elements(coalesce(b.barang, '[]'::jsonb)) with ordinality t(e, o)
      left join pd on pd.k = upper(public._mp_t(e ->> 'nama', 250) || '|' || public._mp_t(coalesce(e ->> 'variasi', ''), 120))
     group by 1, 2)
  select json_build_object(
    'ok', true,
    'ringkas', json_build_object(
      'belum', (select count(*) from belum), 'hariIni', (select count(*) from hariini),
      'belumDiatur', (select count(*) from a where tahap = 'belum_diatur' and resi is null),
      'tanpaResi', (select count(*) from a where tahap = 'kemas' and resi is null),
      'tarik', (select count(*) from tarik), 'tunda', (select count(*) from kp_scan_tunda)),
    'ditarik', (select json_object_agg(platform, t) from (select platform, max(ditarik) t from a group by 1) z),
    'belum', (select coalesce(json_agg(json_build_object('p', b.platform, 'no', b.no_pesanan, 'resi', b.resi, 'eks', b.ekspedisi, 'w', coalesce(b.waktu_siap_kirim, b.waktu_dibuat),
                 'n', b.jumlah_barang, 'b', coalesce(bb.isi, '[]'::jsonb)) order by coalesce(b.waktu_siap_kirim, b.waktu_dibuat)), '[]')
                from belum b left join bb on bb.platform = b.platform and bb.no_pesanan = b.no_pesanan),
    'scan', (select coalesce(json_agg(json_build_object('p', platform, 'no', no_pesanan, 'resi', resi, 'eks', ekspedisi, 'w', scan, 'oleh', oleh, 'n', jumlah_barang) order by scan desc), '[]')
               from (select * from hariini order by scan desc limit 300) z),
    'tarik', (select coalesce(json_agg(json_build_object('p', platform, 'no', no_pesanan, 'resi', resi, 'eks', ekspedisi, 'w', scan)), '[]') from tarik),
    'tunda', (select coalesce(json_agg(json_build_object('kode', kode, 'w', waktu) order by waktu desc), '[]') from kp_scan_tunda)
  ) into hasil;
  return hasil;
end $$;
revoke all on function public.kp_cek_daftar() from public, anon;
grant execute on function public.kp_cek_daftar() to authenticated;

-- Tarik resi: Tokopedia tiap 15 menit (tiktok-kirim), Shopee tiap 10 menit (shopee-resi), Lazada tiap 15 menit (lazada-resi). Semua hanya baca.
create or replace function public.mp_api_tarik_resi(p_platform text)
returns bigint language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare k text; fn text;
begin
  if p_platform not in ('shopee', 'lazada') then return null; end if;
  select nilai into k from public.mp_api_atur where kunci = p_platform || '_mulai_kunci';
  if k is null then return null; end if;
  return net.http_get(url := 'https://ufhuvwfudblbyrwzugaa.supabase.co/functions/v1/' || p_platform || '-resi?resi=' || k, timeout_milliseconds := 120000);
end $$;
revoke all on function public.mp_api_tarik_resi(text) from public, anon, authenticated;

-- Tombol "Tarik data terbaru" di layar Cek kirim (paling sering 3 menit sekali).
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
  perform public.mp_api_tarik_kirim_tiktok();
  perform public.mp_api_tarik_resi('shopee');
  perform public.mp_api_tarik_resi('lazada');
  return json_build_object('ok', true, 'pesan', 'Data sedang ditarik. Daftar diperbarui dalam 1 menit.');
end $$;
revoke all on function public.kp_cek_segarkan() from public, anon;
grant execute on function public.kp_cek_segarkan() to authenticated;

select cron.schedule('mp-api-tarik-resi-shopee', '5-59/10 * * * *', $c$select public.mp_api_tarik_resi('shopee')$c$);
select cron.schedule('mp-api-tarik-resi-lazada', '9-59/15 * * * *', $c$select public.mp_api_tarik_resi('lazada')$c$);
select cron.schedule('mp-api-tarik-kirim-tiktok', '3-59/15 * * * *', 'select public.mp_api_tarik_kirim_tiktok()');
