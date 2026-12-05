-- 264 (5 Des 2026): hapus link pelanggan reseller / pembeli grosir yang tidak dipakai lagi.
-- Permintaan manajemen: di Master Data > Pengaturan > Pelanggan & link ada tombol Hapus, dan link/kode masuk
-- yang sudah dihapus tidak bisa dipakai masuk lagi.
-- Dihapus = ditandai (dihapus, dihapus_oleh, alasan_hapus), BUKAN dibuang dari tabel, supaya riwayat order,
-- invoice, dan kuitansi lama tetap terbaca atas nama pelanggan itu.
-- Aturan:
--   * hanya manajemen; wajib alasan (min. 3 huruf);
--   * hanya tipe Reseller (termasuk pembeli grosir). Toko consignment & Toko Offline tidak bisa dihapus dari sini
--     karena stok, laporan toko, dan akun stafnya bergantung pada nama toko;
--   * ditolak kalau masih ada order yang belum Selesai / Batal;
--   * semua pintu masuk link order (order_halaman, order_kunci_simpan, order_kunci_riwayat, link lama) lewat _order_pel,
--     jadi cukup _order_pel yang menolak kode milik pelanggan terhapus.

alter table public.pelanggan add column if not exists dihapus timestamptz;
alter table public.pelanggan add column if not exists dihapus_oleh text;
alter table public.pelanggan add column if not exists alasan_hapus text;

create or replace function public.pelanggan_hapus(p_nama text, p_alasan text)
 returns json language plpgsql security definer set search_path to 'public'
as $function$
declare nama text := btrim(coalesce(p_nama, '')); al text := left(btrim(regexp_replace(coalesce(p_alasan, ''), '\s+', ' ', 'g')), 200);
        pel record; terbuka text;
begin
  if (select public.peran_saya()) is distinct from 'manajemen' then return json_build_object('ok', false, 'pesan', 'Akses ditolak.'); end if;
  if length(al) < 3 then return json_build_object('ok', false, 'pesan', 'Tulis alasan menghapus dulu (minimal 3 huruf).'); end if;
  perform pg_advisory_xact_lock(hashtext('pelanggan'));
  select * into pel from pelanggan where btrim(nama_pelanggan) = nama and dihapus is null order by baris_sheet nulls last, id limit 1 for update;
  if pel.id is null then return json_build_object('ok', false, 'pesan', 'Pelanggan "' || nama || '" tidak ditemukan atau sudah dihapus.'); end if;
  if coalesce(pel.tipe, '') !~* 'resel|putus' then
    return json_build_object('ok', false, 'pesan', 'Toko consignment / Toko Offline tidak bisa dihapus dari sini, karena stok dan laporan tokonya memakai nama ini.');
  end if;
  select string_agg(distinct btrim(no_order), ', ') into terbuka from order_log
   where btrim(coalesce(pelanggan, '')) = nama and coalesce(btrim(no_order), '') <> '' and coalesce(status, '') not in ('Selesai', 'Batal');
  if terbuka is not null then
    return json_build_object('ok', false, 'pesan', nama || ' masih punya order yang belum selesai: ' || terbuka || '. Selesaikan atau batalkan dulu, baru hapus.');
  end if;
  update pelanggan set dihapus = now(), dihapus_oleh = left(coalesce(public._mgmt_nama(), 'manajemen Moscow Supplies'), 60), alasan_hapus = al where id = pel.id;
  return json_build_object('ok', true, 'pesan', nama || ' dihapus. Link dan kode masuk ' || coalesce(nullif(btrim(pel.kunci_link), ''), '-') ||
    ' sudah tidak bisa dipakai lagi. Riwayat order lamanya tetap tersimpan.');
end $function$;
revoke all on function public.pelanggan_hapus(text, text) from public, anon;
grant execute on function public.pelanggan_hapus(text, text) to authenticated, service_role;

-- Kode masuk milik pelanggan terhapus ditolak (dicatat sebagai percobaan salah, sama seperti kode tak dikenal).
create or replace function public._order_pel(p_kunci text)
 returns json language plpgsql security definer set search_path to 'public'
as $function$
declare k text := lower(btrim(coalesce(p_kunci, ''))); pel record; salah int; mati boolean := false;
begin
  select count(*) into salah from order_kode_salah where waktu > now() - interval '10 minutes';
  if salah >= 20 then return json_build_object('ok', false, 'pesan', 'Terlalu banyak percobaan kode yang salah. Coba lagi 10 menit lagi.'); end if;
  if length(k) >= 8 and length(k) <= 64 then
    select nama_pelanggan n, case when coalesce(tipe, '') ~* 'resel|putus' then 'Reseller' else 'Consignment' end t,
           coalesce(diskon_persen, 0) d, btrim(kunci_link) kunci, coalesce(tanpa_harga, false) th, kategori_boleh kb, coalesce(grosir, false) g
      into pel from pelanggan where lower(btrim(coalesce(kunci_link, ''))) = k and dihapus is null order by baris_sheet nulls last, id limit 1;
    if pel.n is null then mati := exists (select 1 from pelanggan where lower(btrim(coalesce(kunci_link, ''))) = k and dihapus is not null); end if;
  end if;
  if pel.n is null then
    delete from order_kode_salah where waktu < now() - interval '1 day';
    insert into order_kode_salah default values;
    if mati then return json_build_object('ok', false, 'pesan', 'Link / kode ini sudah tidak berlaku. Hubungi Moscow Supplies.'); end if;
    return json_build_object('ok', false, 'pesan', 'Kode tidak dikenal. Periksa lagi, atau hubungi Moscow Supplies.');
  end if;
  if pel.t <> 'Reseller' then
    return json_build_object('ok', false, 'toko', true, 'pesan', 'Ini kunci toko consignment. Order re-stock toko sekarang lewat aplikasi Moscow (masuk dengan akun toko).');
  end if;
  return json_build_object('ok', true, 'kunci', pel.kunci, 'pelanggan', json_build_object('n', pel.n, 't', pel.t, 'd', case when pel.t = 'Reseller' then pel.d else 0 end, 'th', coalesce(pel.th, false), 'kb', to_json(pel.kb), 'g', coalesce(pel.g, false)));
end $function$;
revoke all on function public._order_pel(text) from public, anon, authenticated;

-- Link lama (Apps Script) juga tidak boleh memakai pelanggan terhapus.
create or replace function public.order_simpan_layanan(p_pelanggan text, p_tanggal text, p_nama text, p_catatan text, p_items jsonb, p_token text)
 returns json language plpgsql security definer set search_path to 'public'
as $function$
declare k text;
begin
  if auth.role() is distinct from 'service_role' then return json_build_object('ok', false, 'pesan', 'Akses ditolak.'); end if;
  select btrim(kunci_link) into k from pelanggan where btrim(nama_pelanggan) = btrim(coalesce(p_pelanggan, '')) and coalesce(btrim(kunci_link), '') <> '' and dihapus is null
   order by baris_sheet nulls last, id limit 1;
  if k is null then return json_build_object('ok', false, 'pesan', 'Nama pelanggan tidak ada di daftar. Muat ulang halaman, atau hubungi Moscow Supplies.'); end if;
  return public.order_kunci_simpan(k, p_tanggal, p_nama, p_catatan, p_items, p_token);
end $function$;

-- Nama pelanggan terhapus boleh dipakai lagi untuk pelanggan baru (kode masuknya baru).
create or replace function public.pelanggan_tambah(p_nama text, p_tipe text, p_diskon numeric)
 returns json language plpgsql security definer set search_path to 'public'
as $function$
declare nama text := left(btrim(regexp_replace(coalesce(p_nama, ''), '\s+', ' ', 'g')), 60); tipe text; d numeric := 0; k text; huruf text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; i int;
begin
  if (select public.peran_saya()) is distinct from 'manajemen' then return json_build_object('ok', false, 'pesan', 'Akses ditolak.'); end if;
  if length(nama) < 2 then return json_build_object('ok', false, 'pesan', 'Nama pelanggan belum diisi.'); end if;
  tipe := case when p_tipe = 'Reseller' then 'Reseller' when p_tipe = 'Consignment' then 'Consignment' end;
  if tipe is null then return json_build_object('ok', false, 'pesan', 'Pilih tipe pelanggan.'); end if;
  if tipe = 'Reseller' then
    d := coalesce(p_diskon, 0);
    if d <> 0 and not (d = any (array[15, 20, 25, 35]::numeric[])) then return json_build_object('ok', false, 'pesan', 'Pilih diskon: 15, 20, 25, 35 persen, atau tanpa diskon.'); end if;
  end if;
  perform pg_advisory_xact_lock(hashtext('pelanggan'));
  if exists (select 1 from pelanggan where lower(btrim(nama_pelanggan)) = lower(nama) and dihapus is null) then
    return json_build_object('ok', false, 'pesan', 'Nama "' || nama || '" sudah ada di daftar pelanggan.');
  end if;
  loop
    if tipe = 'Consignment' then k := left(replace(gen_random_uuid()::text, '-', ''), 16);
    else k := ''; for i in 1..8 loop k := k || substr(huruf, 1 + floor(random() * 32)::int, 1); end loop; end if;
    exit when not exists (select 1 from pelanggan where lower(btrim(coalesce(kunci_link, ''))) = lower(k));
  end loop;
  insert into pelanggan (nama_pelanggan, tipe, diskon_persen, kunci_link, link_order)
  values (nama, tipe, case when tipe = 'Reseller' then d end, k,
          case when tipe = 'Reseller' then 'https://app.moscowsupplies.com/order.html?k=' || k else 'https://app.moscowsupplies.com/consignment.html' end);
  return json_build_object('ok', true, 'pesan', nama || ' ditambahkan sebagai ' || tipe || '.' ||
    case when tipe = 'Reseller' then ' Kode masuk: ' || k || '.' else ' Buatkan akun toko di Akses & perangkat supaya stafnya bisa masuk aplikasi.' end,
    'kode', case when tipe = 'Reseller' then k end);
end $function$;

insert into public.app_pembaruan (waktu, aplikasi, judul, isi, oleh)
select now(), array['master'], 'Hapus link pelanggan yang tidak dipakai',
  E'- Di Pengaturan > Pelanggan & link, reseller / pembeli grosir sekarang punya tombol Hapus (wajib tulis alasan).\n- Link dan kode masuk pelanggan yang dihapus langsung tidak bisa dipakai lagi. Kalau dibuka, muncul pesan "Link / kode ini sudah tidak berlaku".\n- Riwayat order, invoice, dan kuitansi lamanya tetap tersimpan.\n- Pelanggan yang masih punya order belum selesai tidak bisa dihapus. Toko consignment dan Toko Offline tidak bisa dihapus dari sini.',
  'manajemen Moscow Supplies'
where not exists (select 1 from public.app_pembaruan where judul = 'Hapus link pelanggan yang tidak dipakai');

insert into public.sql_terpasang (file, dipasang, cara, catatan)
select '264_pelanggan_hapus.sql', now(), 'Claude (chat)', 'Hapus pelanggan reseller (tanda dihapus) + kode masuknya ditolak di _order_pel'
where not exists (select 1 from public.sql_terpasang where file = '264_pelanggan_hapus.sql');
