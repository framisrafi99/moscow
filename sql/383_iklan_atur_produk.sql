-- 383 (24 Des 2026): Tahap 1 mengatur iklan Shopee dari halaman Hasil iklan: keluarkan / masukkan lagi produk di iklan otomatis toko (GMV Max).
-- Disetujui manajemen 24 Des 2026 untuk manajemen dan Kendali Bisnis (Mike, Junior). Anggaran, target ROAS, dan jeda iklan TIDAK bisa diubah dari sini (tahap berikutnya).
-- iklan_atur: 'ya' = tombol aktif, lainnya = mati.
create table if not exists public.mp_iklan_keluar (platform text not null, id_produk text not null, sejak timestamptz not null default now(), dibaca timestamptz not null default now(), primary key (platform, id_produk));
create table if not exists public.iklan_aksi (
  id bigint generated always as identity primary key, waktu timestamptz not null default now(), token text not null unique, platform text not null default 'shopee', id_iklan text, id_produk text not null, kode text, nama text,
  aksi text not null check (aksi in ('keluar', 'masuk')), hasil text not null default 'proses',   -- proses | ok | gagal | periksa
  pesan text, oleh text);
create index if not exists iklan_aksi_produk on public.iklan_aksi (id_produk, id desc);
alter table public.mp_iklan_keluar enable row level security; alter table public.iklan_aksi enable row level security;
revoke all on public.mp_iklan_keluar, public.iklan_aksi from anon, authenticated;
grant all on public.mp_iklan_keluar, public.iklan_aksi to service_role;
insert into public.mp_api_atur (kunci, nilai) values ('iklan_atur', 'ya') on conflict (kunci) do nothing;

-- Satu token hanya jalan sekali; satu produk hanya satu kiriman dalam satu waktu; paling banyak 5 produk dikeluarkan per 24 jam supaya pengaruhnya masih bisa dinilai.
create or replace function public._iklan_aksi_klaim(p_token text, p_iklan text, p_produk text, p_aksi text, p_oleh text) returns json language plpgsql security definer set search_path to 'public' as $f$
declare i bigint; h text; n text; k text;
begin
  perform pg_advisory_xact_lock(hashtext('iklan_aksi'));
  select id, hasil into i, h from iklan_aksi where token = p_token;
  if i is not null then return json_build_object('baru', false, 'id', i, 'hasil', h); end if;
  if exists (select 1 from iklan_aksi where id_produk = p_produk and hasil = 'proses' and waktu > now() - interval '2 minutes') then return json_build_object('baru', false, 'pesan', 'Produk ini sedang diproses. Tunggu sebentar.'); end if;
  if p_aksi = 'keluar' and (select count(*) from iklan_aksi where aksi = 'keluar' and hasil in ('ok', 'periksa', 'proses') and waktu > now() - interval '24 hours') >= 5 then
    return json_build_object('baru', false, 'pesan', 'Sudah 5 produk dikeluarkan dalam 24 jam terakhir. Lanjutkan besok, supaya pengaruhnya ke penjualan masih bisa dinilai.'); end if;
  select min(nama), string_agg(distinct kode, ', ') into n, k from mp_api_produk where platform = 'shopee' and id_produk = p_produk;
  insert into iklan_aksi (token, id_iklan, id_produk, kode, nama, aksi, oleh) values (p_token, p_iklan, p_produk, k, n, p_aksi, p_oleh) returning id into i;
  return json_build_object('baru', true, 'id', i, 'nama', n, 'kode', k);
end $f$;
revoke all on function public._iklan_aksi_klaim(text, text, text, text, text) from public, anon, authenticated;
grant execute on function public._iklan_aksi_klaim(text, text, text, text, text) to service_role;

-- Catat hasil, daftar produk yang di luar iklan, dan kabar ke manajemen.
create or replace function public._iklan_aksi_tutup(p_id bigint, p_hasil text, p_pesan text) returns void language plpgsql security definer set search_path to 'public' as $f$
declare a iklan_aksi;
begin
  update iklan_aksi set hasil = p_hasil, pesan = p_pesan where id = p_id and hasil = 'proses' returning * into a;
  if a.id is null or p_hasil = 'gagal' then return; end if;
  insert into efek_antre (jenis, data) values ('tg', jsonb_build_object('asal', jsonb_build_object('e', '📣', 'n', 'Hasil iklan', 'nama', a.oleh),
    'teks', case when a.aksi = 'keluar' then '⏸ <b>PRODUK DIKELUARKAN DARI IKLAN SHOPEE</b>' else '▶️ <b>PRODUK DIMASUKKAN LAGI KE IKLAN SHOPEE</b>' end || E'\n' || public._tg_esc(coalesce(a.kode || ' · ', '') || left(coalesce(a.nama, a.id_produk), 90))
      || E'\nOleh: ' || public._tg_esc(coalesce(a.oleh, '-')) || case when p_hasil = 'periksa' then E'\nHasilnya belum pasti, cek di Seller Center.' else '' end || E'\n\n<i>' || to_char(now() at time zone 'Asia/Makassar', 'DD/MM/YYYY HH24:MI') || '</i>'));
end $f$;
revoke all on function public._iklan_aksi_tutup(bigint, text, text) from public, anon, authenticated;
grant execute on function public._iklan_aksi_tutup(bigint, text, text) to service_role;

-- Daftar untuk layar + penjualan produk 7 hari sebelum dan sesudah perubahan (semua penjualan toko Shopee, bukan hanya dari iklan).
create or replace function public.iklan_aksi_daftar() returns json language plpgsql stable security definer set search_path to 'public' as $f$
begin
  if not public._boleh_peran(array['kendali_bisnis']) then return json_build_object('ok', false, 'pesan', 'Akses ditolak.'); end if;
  return json_build_object('ok', true, 'boleh', (select nilai = 'ya' from mp_api_atur where kunci = 'iklan_atur'),
    'gms', (select coalesce(json_agg(distinct id_produk), '[]') from mp_iklan_produk where platform = 'shopee' and id_produk <> 'TOTAL' and bulan >= to_char(now() - interval '35 days', 'YYYY-MM')),
    'keluar', (select coalesce(json_agg(json_build_object('id', k.id_produk, 'sejak', k.sejak, 'nama', p.nama, 'kode', p.kode) order by k.sejak desc), '[]') from mp_iklan_keluar k
                 join lateral (select min(nama) nama, string_agg(distinct kode, ', ') kode from mp_api_produk where platform = 'shopee' and id_produk = k.id_produk and status_produk = 'NORMAL') p on p.nama is not null where k.platform = 'shopee'),
    'riwayat', (select coalesce(json_agg(json_build_object('id', a.id, 'w', a.waktu, 'ip', a.id_produk, 'kode', a.kode, 'nama', a.nama, 'aksi', a.aksi, 'hasil', a.hasil, 'pesan', a.pesan, 'oleh', a.oleh,
        'hari', least(7, extract(epoch from now() - a.waktu) / 86400), 'sebelum', s.v, 'sesudah', d.v) order by a.id desc), '[]')
      from (select * from iklan_aksi order by id desc limit 30) a
      left join lateral (select coalesce(sum((b ->> 'qty')::numeric * (b ->> 'harga_jual')::numeric), 0) v from mp_api_pesanan o, jsonb_array_elements(o.barang) b where o.platform = 'shopee' and o.status not in ('CANCELLED', 'IN_CANCEL', 'UNPAID') and o.waktu_dibuat >= a.waktu - interval '7 days' and o.waktu_dibuat < a.waktu and b ->> 'id_produk' = a.id_produk) s on true
      left join lateral (select coalesce(sum((b ->> 'qty')::numeric * (b ->> 'harga_jual')::numeric), 0) v from mp_api_pesanan o, jsonb_array_elements(o.barang) b where o.platform = 'shopee' and o.status not in ('CANCELLED', 'IN_CANCEL', 'UNPAID') and o.waktu_dibuat >= a.waktu and o.waktu_dibuat < a.waktu + interval '7 days' and b ->> 'id_produk' = a.id_produk) d on true));
end $f$;
revoke all on function public.iklan_aksi_daftar() from public, anon;
grant execute on function public.iklan_aksi_daftar() to authenticated;
