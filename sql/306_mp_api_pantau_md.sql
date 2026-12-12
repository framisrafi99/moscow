-- 306: Master Data › Penjualan › Sambungan marketplace (mpapi.js).
-- Dipasang 12 Des 2026.
--
-- Satu rpc baca-saja untuk manajemen (dan Kendali Bisnis):
--   - status sambungan tiap platform (TikTok/Tokopedia, Shopee, Lazada)
--   - peringatan yang sedang aktif (mp_api_peringatan) dan catatan kejadian terakhir
--   - pencocokan pesanan Tokopedia dari API dengan unggahan manual (mp_pesanan) per bulan
-- Tidak mengubah stok, accounting, atau data toko. Tidak pernah mengembalikan token,
-- kunci pembuka, app key, atau isi mp_api_atur selain baris tahap_*.
--
-- Catatan waktu: jam pesanan Tokopedia di unggahan manual tercatat 1 jam lebih awal
-- (berkas ekspor WIB dibaca sebagai WITA; ditemukan 12 Des 2026, belum diperbaiki di
-- mp_upload). Pencocokan di sini memakai jam dari API, yang benar.

-- Tahap pengajuan platform yang belum terhubung (teks bebas, diubah manajemen bila berubah).
insert into public.mp_api_atur (kunci, nilai) values
  ('tahap_shopee', 'Go Live sedang ditinjau Shopee (diajukan 12 Des 2026). Penerima izin sudah siap.'),
  ('tahap_lazada', 'Profil developer sudah diisi, belum terkirim (12 Des 2026).')
on conflict (kunci) do nothing;

create or replace function public.mp_api_pantau_md(p_bulan text)
returns json
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  hari date := (now() at time zone 'Asia/Makassar')::date;
  a date; b date;
  batas_manual timestamptz;
  hasil json;
begin
  if coalesce((select public.peran_saya()), '') not in ('manajemen', 'kendali_bisnis') then raise exception 'Akses ditolak.'; end if;
  if coalesce(p_bulan, '') ~ '^\d{4}-\d{2}$' then a := to_date(p_bulan || '-01', 'YYYY-MM-DD'); else a := date_trunc('month', hari)::date; end if;
  b := least((a + interval '1 month' - interval '1 day')::date, hari);

  -- Unggahan manual Tokopedia terakhir mencakup pesanan s/d jam ini (dikoreksi +1 jam).
  select max(waktu_dibuat) + interval '1 hour' into batas_manual
    from mp_pesanan where toko = 'Official' and platform = 'Tokopedia';

  with
  api as (
    select no_pesanan, status, waktu_dibuat w, jumlah_barang q, coalesce(subtotal, 0) v,
           (waktu_dibuat at time zone 'Asia/Makassar')::date t,
           status in ('CANCELLED', 'UNPAID') batal
      from mp_api_pesanan
     where platform = 'tiktok' and (waktu_dibuat at time zone 'Asia/Makassar')::date between a and b),
  man as (
    select no_pesanan, max(status) status, min(waktu_dibuat) + interval '1 hour' w, sum(qty) q, sum(coalesce(subtotal, 0)) v
      from mp_pesanan
     where toko = 'Official' and platform = 'Tokopedia'
       and ((waktu_dibuat + interval '1 hour') at time zone 'Asia/Makassar')::date between a and b
     group by no_pesanan),
  gab as (
    select coalesce(x.no_pesanan, y.no_pesanan) no, x.status sa, y.status sm, coalesce(x.w, y.w) w,
           x.q qa, y.q qm, x.v va, y.v vm, coalesce(x.batal, false) batal,
           x.no_pesanan is not null ada_api, y.no_pesanan is not null ada_man
      from api x full join man y on y.no_pesanan = x.no_pesanan)
  select json_build_object(
    'ok', true, 'bulan', to_char(a, 'YYYY-MM'), 'dari', a, 'sampai', b,
    'sambungan', (select coalesce(json_agg(json_build_object(
        'platform', t.platform, 'toko', t.nama_toko, 'wilayah', t.wilayah, 'aktif', t.aktif,
        'izin', coalesce(array_length(t.izin, 1), 0), 'terhubung', t.terhubung,
        'accessHabis', t.access_habis, 'refreshHabis', t.refresh_habis, 'diperbarui', t.diperbarui) order by t.platform), '[]')
        from mp_api_token t),
    'tahap', json_build_object(
        'shopee', (select nilai from mp_api_atur where kunci = 'tahap_shopee'),
        'lazada', (select nilai from mp_api_atur where kunci = 'tahap_lazada')),
    'terakhir', (select coalesce(json_object_agg(k.platform || '|' || k.kejadian, k.w), '{}')
        from (select platform, kejadian, max(waktu) w from mp_api_log where berhasil group by 1, 2) k),
    'peringatan', (select coalesce(json_agg(json_build_object('platform', platform, 'jenis', jenis, 'sejak', gagal_sejak, 'kali', jumlah, 'rincian', rincian) order by gagal_sejak), '[]')
        from mp_api_peringatan where gagal_sejak is not null),
    'log', (select coalesce(json_agg(json_build_object('w', waktu, 'platform', platform, 'kejadian', kejadian, 'ok', berhasil, 'rincian', left(rincian, 160)) order by id desc), '[]')
        from (select * from mp_api_log where kejadian not in ('mulai', 'izin') order by id desc limit 15) l),
    'batasManual', batas_manual,
    'ringkas', json_build_object(
        'api', (select count(*) from gab where ada_api),
        'apiBukanBatal', (select count(*) from gab where ada_api and not batal),
        'manual', (select count(*) from gab where ada_man),
        'cocok', (select count(*) from gab where ada_api and ada_man),
        'bedaIsi', (select count(*) from gab where ada_api and ada_man and (qa <> qm or round(va) <> round(vm))),
        'terlewat', (select count(*) from gab where ada_api and not ada_man and not batal and (batas_manual is null or w <= batas_manual)),
        'terlewatNilai', (select coalesce(round(sum(va)), 0) from gab where ada_api and not ada_man and not batal and (batas_manual is null or w <= batas_manual)),
        'belumUnggah', (select count(*) from gab where ada_api and not ada_man and not batal and batas_manual is not null and w > batas_manual),
        'hanyaManual', (select count(*) from gab where ada_man and not ada_api)),
    'status', (select coalesce(json_agg(json_build_object('s', status, 'n', n, 'v', v) order by n desc), '[]')
        from (select status, count(*) n, round(sum(v)) v from api group by status) z),
    'harian', (select coalesce(json_agg(json_build_object('t', h.t, 'api', coalesce(x.n, 0), 'man', coalesce(y.n, 0), 'lewat', coalesce(x.lewat, 0)) order by h.t), '[]')
        from (select d::date t from generate_series(a, b, interval '1 day') d) h
        left join (select (g.w at time zone 'Asia/Makassar')::date t, count(*) filter (where g.ada_api) n,
                          count(*) filter (where g.ada_api and not g.ada_man and not g.batal and (batas_manual is null or g.w <= batas_manual)) lewat
                     from gab g group by 1) x on x.t = h.t
        left join (select (g.w at time zone 'Asia/Makassar')::date t, count(*) filter (where g.ada_man) n from gab g group by 1) y on y.t = h.t),
    'daftarTerlewat', (select coalesce(json_agg(json_build_object('no', no, 'w', w, 's', sa, 'q', qa, 'v', round(va)) order by w), '[]')
        from (select * from gab where ada_api and not ada_man and not batal and (batas_manual is null or w <= batas_manual) order by w limit 200) z),
    'daftarBeda', (select coalesce(json_agg(json_build_object('no', no, 'w', w, 'qa', qa, 'qm', qm, 'va', round(va), 'vm', round(vm)) order by w), '[]')
        from (select * from gab where ada_api and ada_man and (qa <> qm or round(va) <> round(vm)) order by w limit 200) z),
    'daftarHanyaManual', (select coalesce(json_agg(json_build_object('no', no, 'w', w, 's', sm, 'q', qm, 'v', round(vm)) order by w), '[]')
        from (select * from gab where ada_man and not ada_api order by w limit 200) z)
  ) into hasil;
  return hasil;
end $$;
revoke all on function public.mp_api_pantau_md(text) from public, anon;
grant execute on function public.mp_api_pantau_md(text) to authenticated;
