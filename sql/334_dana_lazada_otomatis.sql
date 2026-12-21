-- 334: dana cair Lazada Official dari API -> dana_cair / dana_cair_pesanan (bentuk sama dengan unggah file).
--  * Bulan = tanggal transaksi Lazada (sama dengan laporan penghasilan Lazada). Cocok dengan file Nov 2026: Rp 1.404.937, 33 pesanan, potongan sama.
--  * Potongan pesanan (Orders-*) -> rincian biaya; transaksi lain (koreksi, klaim) -> penyesuaian.
--  * Payout ke rekening TIDAK dimasukkan (dicatat manual dari mutasi bank).
--  * Pengaman sama dengan Shopee/Tokopedia.

insert into public.mp_api_atur (kunci, nilai) values ('lazada_dana_otomatis_mulai', '2026-12'), ('lazada_dana_jurnal', 'ya')
on conflict (kunci) do nothing;

create or replace function public._mp_dana_nama_lazada(p text) returns text language sql immutable as $$
  select case p
    when 'Commission' then 'Komisi'
    when 'Free Shipping Max Fee' then 'Biaya Free Shipping Max'
    when 'Order Processing Fee' then 'Order Processing Fee'
    when 'Payment Fee' then 'Biaya Transaksi'
    when 'LazCoins Discount Promotion Fee' then 'Biaya Promosi Diskon LazKoin'
    when 'Withholding tax - PIT' then 'Pajak Penghasilan Pasal 22'
    when 'LazCoins Discount' then 'Diskon LazKoin'
    else coalesce(nullif(p, ''), 'Lain-lain') end
$$;

create or replace function public._mp_dana_ke_laporan_lazada(p_bulan text, p_jurnal boolean default false)
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare
  b date := to_date(p_bulan || '-01', 'YYYY-MM-DD');
  e date := (to_date(p_bulan || '-01', 'YYYY-MM-DD') + interval '1 month')::date;
  mulai text := coalesce((select nilai from mp_api_atur where kunci = 'lazada_dana_otomatis_mulai'), '9999-12');
  x record; r record; rinciB text; rinciP text; kini timestamptz := now(); v_sampai date; nfile text;
  kunciJ text := 'lazada_dana_jurnal_' || p_bulan; jurnal jsonb;
begin
  if p_bulan !~ '^\d{4}-(0[1-9]|1[0-2])$' then return jsonb_build_object('ok', false, 'pesan', 'bulan tidak valid'); end if;
  if p_bulan < mulai then return jsonb_build_object('ok', false, 'pesan', 'sebelum bulan otomatis'); end if;
  if public._tb_tolak(p_bulan || '-01') <> '' then return jsonb_build_object('ok', false, 'pesan', 'buku sudah ditutup'); end if;
  perform pg_advisory_xact_lock(hashtext('dc|dana_cair'));
  select id, nama_file into x from dana_cair
   where public._bulan_teks(bulan) = p_bulan and toko = 'Official' and platform = 'Lazada'
   order by baris_sheet desc nulls first, id desc limit 1;
  if x.id is not null and coalesce(x.nama_file, '') !~ '^API ' then return jsonb_build_object('ok', false, 'pesan', 'sudah diunggah manual'); end if;

  create temp table if not exists _dlx (no text, jenis text, nama text, tgl date, v numeric, kelompok text) on commit drop;
  truncate _dlx;
  insert into _dlx
  select no_pesanan, jenis, nama_biaya, tanggal, jumlah,
         case when jenis = 'Orders-Sales' and nama_biaya = 'Item Price Credit' then 'harga'
              when jenis like 'Refunds-%' and nama_biaya ~* 'item price' then 'refund'
              when jenis like 'Orders-%' then 'biaya'
              else 'penyesuaian' end
    from mp_api_lazada_transaksi where tanggal >= b and tanggal < e;
  if not exists (select 1 from _dlx) then return jsonb_build_object('ok', false, 'pesan', 'belum ada transaksi'); end if;
  select max(tgl) into v_sampai from _dlx;

  select round(coalesce(sum(v) filter (where kelompok = 'harga'), 0)) h, round(coalesce(sum(v) filter (where kelompok = 'refund'), 0)) rf,
         round(coalesce(sum(v) filter (where kelompok = 'biaya'), 0)) bt, round(coalesce(sum(v) filter (where kelompok = 'penyesuaian'), 0)) peny,
         round(sum(v)) cair, count(distinct no) filter (where kelompok = 'harga') jml into r from _dlx;
  select string_agg(n || ': ' || round(v)::bigint, '; ' order by v) into rinciB from (
    select public._mp_dana_nama_lazada(nama) n, sum(v) v from _dlx where kelompok = 'biaya' group by 1) q where round(v) <> 0;
  select string_agg(n || ': ' || round(v)::bigint, '; ' order by v) into rinciP from (
    select public._mp_dana_nama_lazada(nama) n, sum(v) v from _dlx where kelompok = 'penyesuaian' group by 1) q where round(v) <> 0;
  nfile := 'API Lazada (otomatis, s.d. ' || to_char(v_sampai, 'DD/MM/YYYY') || ')';

  if x.id is not null then
    update dana_cair set dari = to_char(b, 'DD/MM/YYYY'), sampai = to_char(v_sampai, 'DD/MM/YYYY'), harga_produk = r.h, pengembalian_dana = r.rf,
           total_pendapatan = r.h + r.rf, total_biaya = r.bt, rincian_biaya = rinciB, penyesuaian = r.peny, rincian_penyesuaian = rinciP, dana_cair = r.cair,
           jumlah_pesanan = r.jml, penarikan = '[]', nama_file = nfile, diupload_oleh = 'sistem: API Lazada', waktu_upload = kini
     where id = x.id;
  else
    insert into dana_cair (bulan, toko, platform, akun_toko, dari, sampai, harga_produk, pengembalian_dana, total_pendapatan, total_biaya, rincian_biaya,
                           penyesuaian, rincian_penyesuaian, dana_cair, jumlah_pesanan, penarikan, nama_file, diupload_oleh, waktu_upload)
    values (p_bulan, 'Official', 'Lazada', null, to_char(b, 'DD/MM/YYYY'), to_char(v_sampai, 'DD/MM/YYYY'), r.h, r.rf, r.h + r.rf, r.bt, rinciB,
            r.peny, rinciP, r.cair, r.jml, '[]', nfile, 'sistem: API Lazada', kini);
  end if;
  delete from dana_cair_pesanan where bulan = p_bulan and toko = 'Official' and platform = 'Lazada';
  insert into dana_cair_pesanan (bulan, toko, platform, no_pesanan, jenis, tanggal_pesanan, tanggal_cair, harga_produk, pengembalian_dana, dana_cair, waktu_upload, sidik)
  select p_bulan, 'Official', 'Lazada', coalesce(q.no, ''), q.j, coalesce(to_char((p.waktu_dibuat at time zone 'Asia/Jakarta')::date, 'DD/MM/YYYY'), ''),
         to_char(q.tc, 'DD/MM/YYYY'), round(q.h), round(q.rf), round(q.d), kini,
         left(md5(concat_ws('|', p_bulan, 'Official', 'Lazada', q.no, q.j, q.tc, q.h, q.rf, q.d)), 16)
    from (select no, case when bool_or(kelompok in ('harga', 'refund', 'biaya')) then 'Pesanan' else min(public._mp_dana_nama_lazada(nama)) end j,
                 max(tgl) tc, sum(v) filter (where kelompok = 'harga') h, coalesce(sum(v) filter (where kelompok = 'refund'), 0) rf, sum(v) d
            from _dlx group by no) q
    left join mp_api_pesanan p on p.platform = 'lazada' and p.no_pesanan = q.no;

  if p_jurnal and coalesce((select nilai from mp_api_atur where kunci = 'lazada_dana_jurnal'), 'ya') = 'ya'
     and coalesce((select nilai from mp_api_atur where kunci = kunciJ), '') is distinct from r.cair::text then
    jurnal := to_jsonb(public._dc_official_acc(p_bulan, 'Lazada'));
    if coalesce((jurnal ->> 'ok')::boolean, false) then
      insert into mp_api_atur (kunci, nilai) values (kunciJ, r.cair::text) on conflict (kunci) do update set nilai = excluded.nilai;
    end if;
  end if;
  return jsonb_build_object('ok', true, 'bulan', p_bulan, 'sampai', v_sampai, 'cair', r.cair, 'pesanan', r.jml, 'jurnal', jurnal);
end $$;
revoke all on function public._mp_dana_ke_laporan_lazada(text, boolean) from public, anon, authenticated;

create or replace function public.mp_api_dana_laporan_lazada()
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare kini date := (now() at time zone 'Asia/Jakarta')::date; h1 jsonb; h2 jsonb;
begin
  h1 := public._mp_dana_ke_laporan_lazada(to_char(kini, 'YYYY-MM'), false);
  if extract(day from kini) between 2 and 10 then
    h2 := public._mp_dana_ke_laporan_lazada(to_char(kini - interval '1 month', 'YYYY-MM'), true);
  end if;
  return jsonb_build_object('bulan_ini', h1, 'bulan_lalu', h2);
end $$;
revoke all on function public.mp_api_dana_laporan_lazada() from public, anon, authenticated;

create or replace function public.mp_api_tarik_dana_lazada()
returns bigint language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare k text;
begin
  select nilai into k from public.mp_api_atur where kunci = 'lazada_mulai_kunci';
  if k is null then return null; end if;
  return net.http_get(url := 'https://ufhuvwfudblbyrwzugaa.supabase.co/functions/v1/lazada-dana?dana=' || k, timeout_milliseconds := 150000);
end $$;
revoke all on function public.mp_api_tarik_dana_lazada() from public, anon, authenticated;

select cron.unschedule(j) from unnest(array['mp-api-tarik-dana-lazada', 'mp-api-dana-laporan-lazada']) j where exists (select 1 from cron.job where jobname = j);
select cron.schedule('mp-api-tarik-dana-lazada', '13 3,15 * * *', 'select public.mp_api_tarik_dana_lazada()');
select cron.schedule('mp-api-dana-laporan-lazada', '19 3,15 * * *', 'select public.mp_api_dana_laporan_lazada()');
