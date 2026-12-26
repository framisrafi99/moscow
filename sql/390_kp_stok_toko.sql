-- 390 (27 Des 2026): Kantor Packing - Stok toko: kirim stok ke Shopee, Tokopedia, Lazada dari satu layar (Edge Function stok-kirim). DIPASANG TERKUNCI.
-- Mode kp_stok_shopee / _tiktok / _lazada: 'mati' = tidak ada yang bisa mengirim; 'uji' = hanya manajemen; 'ya' = semua peran Kantor Packing.
-- JANGAN dibuka selama Master Online masih mengirim stok ke toko itu: dua sistem akan saling menimpa.
-- Angka yang boleh dikirim = Kantor Packing + Gudang utama - pesanan yang belum memotong stok (_stok_kirim, sql/386); boleh kurang, tidak boleh lebih.
-- Hanya barang yang sudah dihitung fisik 30 hari terakhir dan hitungannya sudah beres.
create table if not exists public.kp_stok_log (
  id bigint generated always as identity primary key,
  waktu timestamptz not null default now(), token text not null, platform text not null, id_produk text not null, id_sku text not null,
  kode text, warna text, nama text, variasi text, lama numeric, baru numeric not null, saran numeric,
  hasil text not null default 'proses',   -- proses | ok | gagal | belum_terbaca
  pesan text, oleh text,
  unique (token, platform, id_sku)
);
create index if not exists kp_stok_log_waktu on public.kp_stok_log (waktu desc);
alter table public.kp_stok_log enable row level security;
revoke all on public.kp_stok_log from anon, authenticated;
insert into public.mp_api_atur (kunci, nilai) values ('kp_stok_shopee', 'mati'), ('kp_stok_tiktok', 'mati'), ('kp_stok_lazada', 'mati') on conflict (kunci) do nothing;

-- Tiap pilihan produk di toko + alasan kenapa stoknya belum boleh dikirim (null = boleh).
create or replace function public._kp_stok_siap() returns table (platform text, id_produk text, id_sku text, nama text, variasi text, kode text, warna text, stok_toko numeric, kp numeric, gudang numeric, dipesan numeric, kirim numeric, dihitung timestamptz, alasan text) language sql stable security definer set search_path to 'public' as $$
  with f as materialized (select * from _stok_kirim()),
  l as materialized (select upper(btrim(x.kode)) kode, _rapi_warna(x.warna) warna, bool_or(btrim(x.status) = 'Menunggu') tunggu, max(x.waktu_ajuan) filter (where btrim(x.status) = 'Disetujui') setuju, max(x.waktu_keputusan) filter (where btrim(x.status) = 'Disetujui') putus
         from produksi_sesuai_log x where btrim(x.bagian) = 'Kantor Packing' and x.waktu_ajuan > now() - interval '30 days' group by 1, 2),
  h as materialized (select x.kode, x.warna, max(x.waktu) w from kp_hitung x where x.hitung = x.sistem and x.waktu > now() - interval '30 days' group by 1, 2),
  p as (select dibuat from hasil_hitung where kunci = 'stok:semua')
  select f.platform, f.id_produk, f.id_sku, f.nama, f.variasi, f.kode, f.warna, f.stok_toko, f.kp, f.gudang, f.dipesan, f.kirim, greatest(l.setuju, h.w),
    case when f.kode is null then 'belum dipasangkan ke kode barang' when f.keadaan = 'mati' then 'sengaja dimatikan' when f.keadaan = 'tetap' then 'stok tokonya angka tetap'
         when f.kirim is null then 'belum ada di stok sistem' when coalesce(l.tunggu, false) then 'hitungannya menunggu persetujuan' when greatest(l.setuju, h.w) is null then 'belum dihitung'
         when f.kp < 0 or f.gudang < 0 then 'stok sistem minus, hitung lagi' when coalesce(l.putus > p.dibuat, false) then 'stok sedang dihitung ulang, tunggu beberapa menit'
         when p.dibuat is null or p.dibuat < now() - interval '40 minutes' then 'stok sistem belum diperbarui, tunggu beberapa menit' end
    from f left join l on l.kode = f.kode and l.warna = f.warna left join h on h.kode = f.kode and h.warna = f.warna left join p on true $$;

-- Dipakai Edge Function stok-kirim sebelum mengirim.
create or replace function public._kp_stok_cek(p_platform text, p_produk text, p_sku text[]) returns table (id_sku text, nama text, variasi text, kode text, warna text, kirim numeric, alasan text) language sql stable security definer set search_path to 'public' as $$
  select id_sku, nama, variasi, kode, warna, kirim, alasan from _kp_stok_siap() where platform = p_platform and id_produk = p_produk and id_sku = any (p_sku) $$;

create or replace function public.kp_stok_daftar() returns json language plpgsql stable security definer set search_path to 'public' as $$
declare v json; mg boolean := coalesce(public.peran_saya(), '') = 'manajemen';
begin
  if not public._kp_boleh() then raise exception 'Akses ditolak.'; end if;
  with s as materialized (select * from _kp_stok_siap() where kode is not null),
  bo as (select distinct on (upper(btrim(kode))) upper(btrim(kode)) kode, nama_barang from barang_order where btrim(coalesce(kode, '')) <> '' order by upper(btrim(kode)), id),
  z as (select s.kode, s.warna, max(kp) kp, max(gudang) g, max(dipesan) d, max(kirim) kr, max(dihitung) h, min(alasan) filter (where alasan <> 'stok tokonya angka tetap') al, bool_and(alasan is not null) tutup,
               json_agg(json_build_object('p', platform, 'ip', id_produk, 'id', id_sku, 'n', left(nama, 120), 'v', variasi, 's', stok_toko, 't', coalesce(alasan = 'stok tokonya angka tetap', false)) order by platform, id_sku) l from s group by 1, 2)
  select json_build_object('mode', (select json_object_agg(p, case when m = 'ya' then 'ya' when m = 'uji' and mg then 'uji' end) from (select x.p, (select nilai from mp_api_atur where kunci = 'kp_stok_' || x.p) m from (values ('shopee'), ('tiktok'), ('lazada')) x(p)) y),
    'stok', (select dibuat from hasil_hitung where kunci = 'stok:semua'), 'ditarik', (select json_object_agg(platform, t) from (select platform, max(ditarik) t from mp_api_produk group by 1) q),
    'baris', (select coalesce(json_agg(json_build_object('k', z.kode, 'w', z.warna, 'n', coalesce(bo.nama_barang, z.kode), 'kp', z.kp, 'g', z.g, 'd', z.d, 'kr', z.kr, 'h', z.h, 'al', coalesce(z.al, case when z.tutup then 'stok tokonya angka tetap' end), 'l', z.l) order by z.kode, z.warna), '[]') from z left join bo on bo.kode = z.kode),
    'riwayat', (select coalesce(json_agg(json_build_object('w', waktu, 'p', platform, 'k', kode, 'wr', warna, 'n', nama, 'v', variasi, 'lama', lama, 'baru', baru, 'hasil', hasil, 'pesan', pesan, 'oleh', oleh) order by id desc), '[]') from (select * from kp_stok_log order by id desc limit 200) r)) into v;
  return v;
end $$;

revoke all on function public._kp_stok_siap(), public._kp_stok_cek(text, text, text[]), public.kp_stok_daftar() from public, anon, authenticated;
grant execute on function public.kp_stok_daftar() to authenticated;
grant execute on function public._kp_stok_cek(text, text, text[]) to service_role;
