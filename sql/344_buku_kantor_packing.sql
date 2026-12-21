-- 21 Des 2026: Pembukuan per form, tahap 1 = Kantor Packing & retur (Master Data > Pembukuan per form).
-- Hanya membaca. Barang masuk dari Gudang Utama, barang keluar terjual (pesanan Official yang sudah dikirim),
-- retur / refund marketplace, dan selisih hitung stok; semuanya dinilai dengan HPP (hasil_hitung 'hpp') dan harga jual.
create or replace function public.buku_kp(p_dari date, p_sampai date)
returns json language plpgsql stable security definer set search_path to 'public' as $function$
declare w1 timestamptz; w2 timestamptz; h jsonb; hw timestamptz;
begin
  if not public._boleh_peran(array['kendali_bisnis']) then return json_build_object('ok', false, 'pesan', 'Akses ditolak.'); end if;
  if p_dari is null or p_sampai is null or p_sampai < p_dari or p_sampai - p_dari > 400 then return json_build_object('ok', false, 'pesan', 'Periode tidak valid (paling lama 13 bulan).'); end if;
  w1 := p_dari::timestamp at time zone 'Asia/Makassar'; w2 := (p_sampai + 1)::timestamp at time zone 'Asia/Makassar';
  select coalesce(data::jsonb -> 'hpp', '{}'::jsonb), dibuat into h, hw from hasil_hitung where kunci = 'hpp';
  h := coalesce(h, '{}'::jsonb);
  return (
    with bo as (
      select distinct on (upper(btrim(kode))) upper(btrim(kode)) k, btrim(nama_barang) n, coalesce(harga_jual, 0) hj from barang_order
       where coalesce(btrim(kode), '') <> '' and position('-' in kode) = 0 order by upper(btrim(kode)), id),
    pd as (
      select distinct on (kunci) kunci, kode from (
        select upper(public._mp_t(nama_produk, 250) || '|' || public._mp_t(coalesce(variasi, ''), 120)) kunci, upper(btrim(kode)) kode,
               coalesce(nullif(btrim(status), ''), 'Dikonfirmasi') st, baris_sheet, id from mp_padanan) x
       where st = 'Dikonfirmasi' and coalesce(kode, '') not in ('', '-') order by kunci, baris_sheet desc nulls first, id desc),
    psn as (
      select o.platform pf, o.no_pesanan no, o.nama_produk nm, coalesce(o.variasi, '') vr, pd.kode k, o.waktu_kirim wk,
             coalesce(o.harga_setelah_diskon, 0) hd,
             greatest(coalesce(o.qty, 0) - coalesce(o.qty_return, 0), 0) q,
             case when coalesce(o.qty, 0) > 0 then coalesce(o.subtotal, 0) * greatest(o.qty - coalesce(o.qty_return, 0), 0) / o.qty else 0 end v
        from mp_pesanan o
        left join pd on pd.kunci = upper(public._mp_t(o.nama_produk, 250) || '|' || public._mp_t(coalesce(o.variasi, ''), 120))
       where btrim(regexp_replace(coalesce(o.toko, ''), '\s+', ' ', 'g')) = 'Official' and coalesce(o.status, '') !~* '(batal|cancel|belum bayar|unpaid)'),
    jual as (
      select to_char(wk at time zone 'Asia/Makassar', 'YYYY-MM') b, pf, k, nm, vr, q, v, nullif(h ->> k, '')::numeric hp
        from psn where wk >= w1 and wk < w2 and q > 0),
    masuk as (
      select to_char(g.tanggal, 'YYYY-MM') b, upper(btrim(g.kode)) k, max(btrim(g.nama_barang)) n, sum(coalesce(g.qty, 0)) q
        from gudang_log g
       where g.jenis ~* '^keluar' and lower(btrim(regexp_replace(coalesce(g.sumber_tujuan, ''), '\s+', ' ', 'g'))) = 'kantor packing'
         and g.tanggal >= p_dari and g.tanggal <= p_sampai and coalesce(btrim(g.kode), '') <> ''
       group by 1, 2),
    ses as (
      select (s.waktu_ajuan at time zone 'Asia/Makassar')::date t, upper(btrim(s.kode)) k, btrim(s.nama_barang) n, upper(btrim(coalesce(s.warna, ''))) w,
             coalesce(s.selisih, 0) sel, left(btrim(regexp_replace(coalesce(s.alasan, ''), '\s+', ' ', 'g')), 160) al,
             case when (s.waktu_ajuan at time zone 'Asia/Makassar')::date <= date '2026-10-31' and s.alasan ~* '^\s*so\M' then 'Penetapan stok awal'
                  when s.alasan ~* 'rusak' then 'Barang rusak' when s.alasan ~* 'hilang' then 'Barang hilang'
                  when s.alasan ~* 'sampel|promosi' then 'Sampel / promosi' when s.alasan ~* 'retur' then 'Retur dari pelanggan'
                  when s.alasan ~* 'salah input' then 'Salah input' when s.alasan ~* 'ditemukan' then 'Barang ditemukan'
                  when s.alasan ~* 'hitung fisik|opname' then 'Selisih hitung stok' else 'Lainnya' end kat
        from produksi_sesuai_log s
       where btrim(s.bagian) = 'Kantor Packing' and btrim(s.status) = 'Disetujui' and s.waktu_keputusan is not null and coalesce(s.selisih, 0) <> 0
         and s.waktu_ajuan >= w1 and s.waktu_ajuan < w2 and coalesce(btrim(s.kode), '') <> ''),
    rt as (
      select (r.waktu_dibuat at time zone 'Asia/Makassar')::date t, r.platform pf, r.no_retur no, r.no_pesanan psn_no, r.status st0,
             case when r.status ~* '(CANCEL|CLOSED|REJECT)' and r.status !~* 'CANCELLATION' then 'Ditolak / dibatalkan'
                  when r.status ~* '(ACCEPT|COMPLETE|SUCCESS|shipped_back|lost)' then 'Disetujui' else 'Masih diproses' end st,
             public._mp_retur_alasan(r.alasan) al,
             b.value ->> 'nama' nm, coalesce(nullif(b.value ->> 'qty', '')::numeric, 1) q,
             coalesce(nullif(b.value ->> 'harga_refund', '')::numeric, 0) vr, nullif(b.value ->> 'harga', '')::numeric hg,
             nullif(b.value ->> 'id_sku', '') sku, nullif(b.value ->> 'sku_penjual', '') skp
        from mp_api_retur r cross join lateral jsonb_array_elements(case when jsonb_typeof(r.barang) = 'array' then r.barang else '[]'::jsonb end) b
       where coalesce(r.jenis, '') <> 'pembatalan' and r.waktu_dibuat >= w1 and r.waktu_dibuat < w2),
    rtk as (
      select rt.*, coalesce(
               (select p.k from psn p where p.no = rt.psn_no and p.k is not null and lower(btrim(p.nm)) = lower(btrim(rt.nm))
                 order by abs(p.hd - coalesce(rt.hg, rt.vr)) limit 1),
               (select upper(btrim(a.kode)) from mp_api_produk a where a.id_sku = rt.sku and coalesce(a.kode, '') not in ('', '-') limit 1),
               (select bo.k from bo where bo.k = upper(split_part(coalesce(rt.skp, ''), '.', 1)) limit 1)) k
        from rt),
    rtx as (
      select x.*, nullif(h ->> x.k, '')::numeric hp,
             case when x.al ~* '(tumpah|tidak berfungsi|rusak|pecah|cacat)' then 'Barang rusak'
                  when x.al ~* '(tidak diterima|kurang|terlambat|mencurigakan)' then 'Uang dikembalikan, barang tidak kembali'
                  else 'Barang kembali' end kel
        from rtk x),
    kunci as (select k from masuk union select k from jual where k is not null union select k from ses),
    brg as (
      select u.k, coalesce(bo.n, (select max(n) from masuk m where m.k = u.k), (select max(n) from ses s where s.k = u.k), u.k) n,
             coalesce(bo.hj, 0) hj, coalesce(nullif(h ->> u.k, '')::numeric, 0) hp,
             coalesce((select sum(q) from masuk m where m.k = u.k), 0) mq,
             coalesce((select sum(q) from jual j where j.k = u.k), 0) jq,
             coalesce((select sum(v) from jual j where j.k = u.k), 0) jv,
             coalesce((select sum(sel) from ses s where s.k = u.k and s.sel > 0 and s.kat <> 'Penetapan stok awal'), 0) sp,
             coalesce((select sum(sel) from ses s where s.k = u.k and s.sel < 0 and s.kat <> 'Penetapan stok awal'), 0) sm,
             coalesce((select sum(q) from rtx r where r.k = u.k and r.st = 'Disetujui'), 0) rq
        from kunci u left join bo on bo.k = u.k)
    select json_build_object('ok', true, 'dari', p_dari, 'sampai', p_sampai, 'hpp_per', hw,
      'data_mulai', (select min(wk at time zone 'Asia/Makassar')::date from psn where wk is not null),
      'bulan', coalesce((select json_agg(z order by z.b) from (
          select b.b,
                 coalesce((select sum(m.q) from masuk m where m.b = b.b), 0) mq,
                 coalesce((select round(sum(m.q * coalesce(nullif(h ->> m.k, '')::numeric, 0))) from masuk m where m.b = b.b), 0) mh,
                 coalesce((select sum(j.q) from jual j where j.b = b.b), 0) jq,
                 coalesce((select round(sum(j.v)) from jual j where j.b = b.b), 0) jv,
                 coalesce((select round(sum(j.q * j.hp)) from jual j where j.b = b.b and j.hp > 0), 0) jh,
                 coalesce((select sum(j.q) from jual j where j.b = b.b and not coalesce(j.hp > 0, false)), 0) tq,
                 coalesce((select round(sum(j.v)) from jual j where j.b = b.b and not coalesce(j.hp > 0, false)), 0) tv
            from (select b from masuk union select b from jual) b) z), '[]'::json),
      'saluran', coalesce((select json_agg(z order by z.pf) from (
          select pf, sum(q) q, round(sum(v)) v, round(sum(case when hp > 0 then q * hp else 0 end)) h,
                 sum(case when hp > 0 then 0 else q end) tq, round(sum(case when hp > 0 then 0 else v end)) tv from jual group by pf) z), '[]'::json),
      'barang', coalesce((select json_agg(json_build_object('k', k, 'n', n, 'hj', hj, 'hp', hp, 'mq', mq, 'jq', jq, 'jv', round(jv), 'sp', sp, 'sm', sm, 'rq', rq) order by jv desc, k) from brg), '[]'::json),
      'sesuai', coalesce((select json_agg(json_build_object('t', t, 'k', k, 'n', n, 'w', w, 'sel', sel, 'hp', coalesce(nullif(h ->> k, '')::numeric, 0), 'kat', kat, 'al', al) order by t, k, w) from ses), '[]'::json),
      'retur', coalesce((select json_agg(json_build_object('t', t, 'pf', pf, 'no', no, 'psn', psn_no, 'st', st, 'al', al, 'kel', kel, 'n', nm, 'k', k, 'q', q, 'v', round(vr), 'hp', coalesce(hp, 0)) order by t, no) from rtx), '[]'::json),
      'tanpa', coalesce((select json_agg(z) from (
          select nm n, vr, sum(q) q, round(sum(v)) v, max(k) k from jual where not coalesce(hp > 0, false) group by nm, vr order by sum(v) desc limit 40) z), '[]'::json)));
end $function$;

revoke all on function public.buku_kp(date, date) from public, anon;
grant execute on function public.buku_kp(date, date) to authenticated;

insert into app_pembaruan (judul, isi, oleh, aplikasi)
select 'Menu baru: Pembukuan per form (tahap 1: Kantor Packing & retur)',
       'Di Master Data ada menu baru "Pembukuan per form". Tahap pertama berisi Kantor Packing & retur: barang masuk dari Gudang Utama, barang keluar terjual per bulan dan per marketplace, retur dan refund, serta selisih hitung stok, semuanya dengan nilai HPP dan harga jual. Pilih periode lalu unduh Excel atau PDF. Data tersedia sejak 1 Oktober 2026. Bagian Gudang Utama, Produksi, Bahan Baku, dan Consignment menyusul.',
       'manajemen Moscow Supplies', array['master']
where not exists (select 1 from app_pembaruan where judul = 'Menu baru: Pembukuan per form (tahap 1: Kantor Packing & retur)');
