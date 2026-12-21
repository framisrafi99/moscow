-- 332: dana cair Shopee Official dari API -> dana_cair / dana_cair_pesanan (bentuk sama dengan unggah file).
--  * Dana dilepas per pesanan (escrow) dikelompokkan menurut waktu dilepas (WIB), sama dengan file Shopee.
--    Terbukti sama dengan file Okt & Nov 2026 (6.245 & 6.579 pesanan, harga/refund/cair/tanggal sama, selisih Rp 0).
--  * Kelompok biaya mengikuti ringkasan file Shopee; "Biaya Layanan" dan "Gratis Ongkir XTRA" tidak dipisah oleh API -> satu baris.
--  * Penyesuaian dari transaksi dompet: komisi AMS, kompensasi, pengembalian setelah dilepas, penyesuaian saldo,
--    dan isi ulang saldo iklan dari saldo Shopee (tidak ada di file; bisa dimatikan: shopee_dana_iklan_dompet = 'tidak').
--  * Penarikan ke rekening TIDAK dimasukkan (dicatat manual dari mutasi bank).
--  * Pengaman sama dengan Tokopedia: bulan sebelum shopee_dana_otomatis_mulai, bulan tutup buku, dan unggahan manual tidak disentuh.

insert into public.mp_api_atur (kunci, nilai) values ('shopee_dana_otomatis_mulai', '2026-12'), ('shopee_dana_jurnal', 'ya'), ('shopee_dana_iklan_dompet', 'ya')
on conflict (kunci) do nothing;

create or replace function public._mp_dana_nama_shopee_dompet(p_jenis text, p_ket text) returns text language sql immutable as $$
  select case
    when p_jenis = 'AMS_COMMISSION_FEE_DEDUCT' then 'Biaya Komisi AMS'
    when p_jenis = 'FULFILMENT_COMPENSATE_ADD' then 'Kompensasi atas pesanan hilang'
    when p_jenis = 'RETURN_COMPENSATION_SERVICE_ADD' then 'Kompensasi Jasa Kirim'
    when p_jenis = 'ADJUSTMENT_FOR_RR_AFTER_ESCROW_VERIFIED' then 'Pengembalian Barang/Dana setelah Dana Dilepaskan'
    when p_jenis = 'SPM_DEDUCT' then 'Isi ulang saldo iklan dari saldo Shopee'
    when p_jenis like 'ADJUSTMENT_CENTER%' and coalesce(p_ket, '') ~* 'gratis ongkir' then 'Pengembalian Biaya Gratis Ongkir XTRA'
    when p_jenis like 'ADJUSTMENT_CENTER%' and coalesce(p_ket, '') ~* 'kilat|hilang' then 'Ganti rugi stok hilang (Pengiriman Kilat)'
    when p_jenis like 'ADJUSTMENT_CENTER%' and coalesce(p_ket, '') ~* 'komisi ams' then 'Pengembalian Komisi AMS'
    when p_jenis like 'ADJUSTMENT_CENTER%' then 'Penyesuaian/Kompensasi Pengembalian Barang/Dana'
    else initcap(replace(lower(coalesce(p_jenis, 'lain')), '_', ' ')) end
$$;

create or replace function public._mp_dana_ke_laporan_shopee(p_bulan text, p_jurnal boolean default false)
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare
  b date := to_date(p_bulan || '-01', 'YYYY-MM-DD');
  a timestamptz := b::timestamp at time zone 'Asia/Jakarta';
  z timestamptz := (b + interval '1 month')::timestamp at time zone 'Asia/Jakarta';
  mulai text := coalesce((select nilai from mp_api_atur where kunci = 'shopee_dana_otomatis_mulai'), '9999-12');
  iklan boolean := coalesce((select nilai from mp_api_atur where kunci = 'shopee_dana_iklan_dompet'), 'ya') = 'ya';
  x record; r record; rinciB text; rinciP text; kini timestamptz := now(); v_sampai date; nfile text; v_akun text; n_kosong int;
  kunciJ text := 'shopee_dana_jurnal_' || p_bulan; jurnal jsonb; v_peny numeric;
begin
  if p_bulan !~ '^\d{4}-(0[1-9]|1[0-2])$' then return jsonb_build_object('ok', false, 'pesan', 'bulan tidak valid'); end if;
  if p_bulan < mulai then return jsonb_build_object('ok', false, 'pesan', 'sebelum bulan otomatis'); end if;
  if public._tb_tolak(p_bulan || '-01') <> '' then return jsonb_build_object('ok', false, 'pesan', 'buku sudah ditutup'); end if;
  if exists (select 1 from mp_api_dana_pesanan where platform = 'shopee' and waktu_cair >= a and waktu_cair < z and rincian is null) then
    return jsonb_build_object('ok', false, 'pesan', 'rincian pesanan belum lengkap');
  end if;
  perform pg_advisory_xact_lock(hashtext('dc|dana_cair'));
  select id, nama_file into x from dana_cair
   where public._bulan_teks(bulan) = p_bulan and toko = 'Official' and platform = 'Shopee'
   order by baris_sheet desc nulls first, id desc limit 1;
  if x.id is not null and coalesce(x.nama_file, '') !~ '^API ' then return jsonb_build_object('ok', false, 'pesan', 'sudah diunggah manual'); end if;

  create temp table if not exists _dsx (no text, tp date, tc date, h numeric, rf numeric, pend numeric, cair numeric, platform_fee numeric, layanan numeric,
                                        promosi numeric, kirim numeric, pajak numeric, kosong boolean) on commit drop;
  truncate _dsx;
  insert into _dsx
  select t.no_pesanan, (p.waktu_dibuat at time zone 'Asia/Jakarta')::date, (t.waktu_cair at time zone 'Asia/Jakarta')::date,
         coalesce((t.rincian ->> 'order_discounted_price')::numeric, 0) - coalesce((t.rincian ->> 'seller_return_refund')::numeric, 0),
         coalesce((t.rincian ->> 'seller_return_refund')::numeric, 0),
         case when t.rincian ? 'tidak_ada' then coalesce(t.cair, 0) else coalesce((t.rincian ->> 'cost_of_goods_sold')::numeric, 0) end,
         coalesce(t.cair, 0),
         -(coalesce((t.rincian ->> 'commission_fee')::numeric, 0) + coalesce((t.rincian ->> 'seller_order_processing_fee')::numeric, 0)),
         -coalesce((t.rincian ->> 'service_fee')::numeric, 0),
         -(coalesce((t.rincian ->> 'ads_escrow_top_up_fee_or_technical_support_fee')::numeric, 0) + coalesce((t.rincian ->> 'order_ams_commission_fee')::numeric, 0)),
         coalesce((t.rincian ->> 'final_shipping_fee')::numeric, 0) + coalesce((t.rincian ->> 'buyer_paid_shipping_fee')::numeric, 0) - coalesce((t.rincian ->> 'reverse_shipping_fee')::numeric, 0),
         -(coalesce((t.rincian ->> 'withholding_tax')::numeric, 0) + coalesce((t.rincian ->> 'escrow_tax')::numeric, 0)),
         t.rincian ? 'tidak_ada'
    from mp_api_dana_pesanan t left join mp_api_pesanan p on p.platform = 'shopee' and p.no_pesanan = t.no_pesanan
   where t.platform = 'shopee' and t.waktu_cair >= a and t.waktu_cair < z;
  if not exists (select 1 from _dsx) then return jsonb_build_object('ok', false, 'pesan', 'belum ada dana dilepas'); end if;
  select max(tc), count(*) filter (where kosong) into v_sampai, n_kosong from _dsx;

  select round(sum(h)) h, round(sum(rf)) rf, round(sum(pend)) pend, round(sum(cair) - sum(pend)) bt, round(sum(cair)) dilepas, count(*) jml,
         round(sum(platform_fee)) pf, round(sum(layanan)) ly, round(sum(promosi)) pr, round(sum(kirim)) kr, round(sum(pajak)) pj into r from _dsx;
  select string_agg(n || ': ' || v::bigint, '; ' order by o) into rinciB from (values
    (1, 'Total Biaya Pengiriman', r.kr), (2, 'Biaya Platform', r.pf), (3, 'Biaya Layanan & program XTRA', r.ly), (4, 'Biaya Promosi', r.pr),
    (5, 'Biaya Lainnya', r.bt - r.kr - r.pf - r.ly - r.pr - r.pj), (6, 'Pajak', r.pj)) q(o, n, v) where v <> 0;

  select string_agg(n || ': ' || round(v)::bigint, '; ' order by v) , coalesce(round(sum(v)), 0) into rinciP, v_peny from (
    select public._mp_dana_nama_shopee_dompet(jenis, keterangan) n, sum(jumlah) v from mp_api_dompet
     where platform = 'shopee' and waktu >= a and waktu < z and coalesce(status, '') = 'COMPLETED'
       and jenis not in ('ESCROW_VERIFIED_ADD', 'ESCROW_VERIFIED_MINUS') and jenis !~ 'WITHDRAW' and (iklan or jenis <> 'SPM_DEDUCT')
     group by 1) q where round(v) <> 0;
  v_akun := (select akun_toko from dana_cair where toko = 'Official' and platform = 'Shopee' and coalesce(akun_toko, '') <> '' order by id desc limit 1);
  nfile := 'API Shopee (otomatis, s.d. ' || to_char(v_sampai, 'DD/MM/YYYY') || ')';

  if x.id is not null then
    update dana_cair set akun_toko = v_akun, dari = to_char(b, 'DD/MM/YYYY'), sampai = to_char(v_sampai, 'DD/MM/YYYY'), harga_produk = r.h, pengembalian_dana = r.rf,
           total_pendapatan = r.pend, total_biaya = r.bt, rincian_biaya = rinciB, penyesuaian = v_peny, rincian_penyesuaian = rinciP, dana_cair = r.dilepas + v_peny,
           jumlah_pesanan = r.jml, penarikan = '[]', nama_file = nfile, diupload_oleh = 'sistem: API Shopee', waktu_upload = kini
     where id = x.id;
  else
    insert into dana_cair (bulan, toko, platform, akun_toko, dari, sampai, harga_produk, pengembalian_dana, total_pendapatan, total_biaya, rincian_biaya,
                           penyesuaian, rincian_penyesuaian, dana_cair, jumlah_pesanan, penarikan, nama_file, diupload_oleh, waktu_upload)
    values (p_bulan, 'Official', 'Shopee', v_akun, to_char(b, 'DD/MM/YYYY'), to_char(v_sampai, 'DD/MM/YYYY'), r.h, r.rf, r.pend, r.bt, rinciB,
            v_peny, rinciP, r.dilepas + v_peny, r.jml, '[]', nfile, 'sistem: API Shopee', kini);
  end if;
  delete from dana_cair_pesanan where bulan = p_bulan and toko = 'Official' and platform = 'Shopee';
  insert into dana_cair_pesanan (bulan, toko, platform, no_pesanan, jenis, tanggal_pesanan, tanggal_cair, harga_produk, pengembalian_dana, dana_cair, waktu_upload, sidik)
  select p_bulan, 'Official', 'Shopee', no, 'Pesanan', coalesce(to_char(tp, 'DD/MM/YYYY'), ''), to_char(tc, 'DD/MM/YYYY'), round(h), round(rf), round(cair), kini,
         left(md5(concat_ws('|', p_bulan, 'Official', 'Shopee', no, tp, tc, h, rf, cair)), 16)
    from _dsx;

  if p_jurnal and coalesce((select nilai from mp_api_atur where kunci = 'shopee_dana_jurnal'), 'ya') = 'ya'
     and coalesce((select nilai from mp_api_atur where kunci = kunciJ), '') is distinct from (r.dilepas + v_peny)::text then
    jurnal := to_jsonb(public._dc_official_acc(p_bulan, 'Shopee'));
    if coalesce((jurnal ->> 'ok')::boolean, false) then
      insert into mp_api_atur (kunci, nilai) values (kunciJ, (r.dilepas + v_peny)::text) on conflict (kunci) do update set nilai = excluded.nilai;
    end if;
  end if;
  return jsonb_build_object('ok', true, 'bulan', p_bulan, 'sampai', v_sampai, 'dilepas', r.dilepas, 'penyesuaian', v_peny, 'cair', r.dilepas + v_peny,
                            'pesanan', r.jml, 'tanpa_rincian', n_kosong, 'jurnal', jurnal);
end $$;
revoke all on function public._mp_dana_ke_laporan_shopee(text, boolean) from public, anon, authenticated;

create or replace function public.mp_api_dana_laporan_shopee()
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare kini date := (now() at time zone 'Asia/Jakarta')::date; h1 jsonb; h2 jsonb;
begin
  h1 := public._mp_dana_ke_laporan_shopee(to_char(kini, 'YYYY-MM'), false);
  if extract(day from kini) between 2 and 10 then
    h2 := public._mp_dana_ke_laporan_shopee(to_char(kini - interval '1 month', 'YYYY-MM'), true);
  end if;
  return jsonb_build_object('bulan_ini', h1, 'bulan_lalu', h2);
end $$;
revoke all on function public.mp_api_dana_laporan_shopee() from public, anon, authenticated;

create or replace function public.mp_api_tarik_dana_shopee()
returns bigint language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare k text;
begin
  select nilai into k from public.mp_api_atur where kunci = 'shopee_mulai_kunci';
  if k is null then return null; end if;
  return net.http_get(url := 'https://ufhuvwfudblbyrwzugaa.supabase.co/functions/v1/shopee-dana?dana=' || k, timeout_milliseconds := 200000);
end $$;
revoke all on function public.mp_api_tarik_dana_shopee() from public, anon, authenticated;

select cron.unschedule(j) from unnest(array['mp-api-tarik-dana-shopee', 'mp-api-dana-laporan-shopee']) j where exists (select 1 from cron.job where jobname = j);
select cron.schedule('mp-api-tarik-dana-shopee', '21 3,15 * * *', 'select public.mp_api_tarik_dana_shopee()');
select cron.schedule('mp-api-dana-laporan-shopee', '29 3,15 * * *', 'select public.mp_api_dana_laporan_shopee()');
