-- 330: dana cair Tokopedia Official dari API -> tabel dana_cair / dana_cair_pesanan (bentuk sama dengan unggah file).
--  * Bulan = waktu dana dibayarkan (WIB), sama dengan file TikTok. Hanya statement SETTLED.
--  * Terbukti sama persis dengan file Okt & Nov 2026 (6.432 pesanan, selisih Rp 0).
--  * Tidak menyentuh bulan sebelum tokopedia_dana_otomatis_mulai, bulan yang sudah tutup buku, atau bulan yang diunggah manual.
--  * Jurnal Accounting (_dc_official_acc) hanya dibuat setelah bulan selesai, dan hanya bila angkanya berubah.

insert into public.mp_api_atur (kunci, nilai) values ('tokopedia_dana_otomatis_mulai', '2026-12'), ('tokopedia_dana_jurnal', 'ya')
on conflict (kunci) do nothing;

create or replace function public._mp_dana_nama_tiktok(p text) returns text language sql immutable as $$
  select case p
    when 'platform_commission_amount' then 'Platform commission fee'
    when 'affiliate_commission_amount' then 'Affiliate Commission'
    when 'affiliate_ads_commission_amount' then 'Affiliate Shop Ads commission'
    when 'dynamic_commission_amount' then 'Dynamic commission'
    when 'bonus_cashback_service_fee_amount' then 'Growth Xtra Program service fee'
    when 'vn_fix_infrastructure_fee' then 'Order processing fee'
    when 'article_22_income_tax_withheld' then 'Article 22 Income Tax withheld'
    when 'insurance_fee' then 'Insurance fee'
    when 'LOGISTICS_REIMBURSEMENT' then 'Logistics reimbursement'
    when 'SATISFACTION_SUBSIDY' then 'Satisfaction subsidy'
    when 'GMV_PAYMENT_FOR_ADS' then 'GMV payment for TikTok Ads'
    else initcap(replace(regexp_replace(lower(p), '_amount$', ''), '_', ' ')) end
$$;

create or replace function public._mp_dana_ke_laporan_tiktok(p_bulan text, p_jurnal boolean default false)
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare
  b date := to_date(p_bulan || '-01', 'YYYY-MM-DD');
  a timestamptz := b::timestamp at time zone 'Asia/Jakarta';
  z timestamptz := (b + interval '1 month')::timestamp at time zone 'Asia/Jakarta';
  mulai text := coalesce((select nilai from mp_api_atur where kunci = 'tokopedia_dana_otomatis_mulai'), '9999-12');
  x record; r record; rinciB text; rinciP text; tarik jsonb; rek text; kini timestamptz := now(); v_sampai date; nfile text;
  kunciJ text := 'tokopedia_dana_jurnal_' || p_bulan; jurnal jsonb;
begin
  if p_bulan !~ '^\d{4}-(0[1-9]|1[0-2])$' then return jsonb_build_object('ok', false, 'pesan', 'bulan tidak valid'); end if;
  if p_bulan < mulai then return jsonb_build_object('ok', false, 'pesan', 'sebelum bulan otomatis'); end if;
  if public._tb_tolak(p_bulan || '-01') <> '' then return jsonb_build_object('ok', false, 'pesan', 'buku sudah ditutup'); end if;
  perform pg_advisory_xact_lock(hashtext('dc|dana_cair'));
  select id, nama_file into x from dana_cair
   where public._bulan_teks(bulan) = p_bulan and toko = 'Official' and platform = 'Tokopedia'
   order by baris_sheet desc nulls first, id desc limit 1;
  if x.id is not null and coalesce(x.nama_file, '') !~ '^API ' then return jsonb_build_object('ok', false, 'pesan', 'sudah diunggah manual'); end if;

  create temp table if not exists _dtx (no text, jenis text, tp date, tc date, h numeric, rf numeric, pend numeric, biaya numeric, ongkir numeric, peny numeric, cair numeric, rincian jsonb) on commit drop;
  truncate _dtx;
  insert into _dtx
  select t.no_pesanan, t.jenis, (t.waktu_pesanan at time zone 'Asia/Jakarta')::date, (coalesce(s.waktu_bayar, s.waktu) at time zone 'Asia/Jakarta')::date,
         coalesce(t.harga_produk, 0), coalesce(t.pengembalian, 0), coalesce(t.pendapatan, 0), coalesce(t.biaya, 0), coalesce(t.ongkir, 0), coalesce(t.penyesuaian, 0), coalesce(t.cair, 0), t.rincian
    from mp_api_dana s join mp_api_dana_pesanan t on t.platform = s.platform and t.statement_id = s.id
   where s.platform = 'tiktok' and s.status = 'SETTLED' and s.transaksi_lengkap and coalesce(s.waktu_bayar, s.waktu) >= a and coalesce(s.waktu_bayar, s.waktu) < z;
  if not exists (select 1 from _dtx) then return jsonb_build_object('ok', false, 'pesan', 'belum ada dana cair'); end if;
  select max(tc) into v_sampai from _dtx;

  select string_agg(n || ': ' || round(v)::bigint, '; ' order by v) into rinciB from (
    select public._mp_dana_nama_tiktok(f.key) n, sum(f.value::numeric) v
      from _dtx, jsonb_each(coalesce(rincian, '{}')) g, jsonb_each_text(case when jsonb_typeof(g.value) = 'object' then g.value else '{}' end) f
     where g.key in ('biaya', 'pajak') group by 1
    union all select 'Shipping cost', sum(ongkir) from _dtx) q where round(v) <> 0;
  select string_agg(n || ': ' || round(v)::bigint, '; ' order by v desc) into rinciP from (
    select public._mp_dana_nama_tiktok(jenis) n, sum(peny) v from _dtx group by 1) q where round(v) <> 0;
  rek := (select (j ->> 'rek') from dana_cair d, jsonb_array_elements(case when coalesce(d.penarikan, '') ~ '^\s*\[' then d.penarikan::jsonb else '[]' end) j
           where d.toko = 'Official' and d.platform = 'Tokopedia' and coalesce(j ->> 'rek', '') <> '' order by d.id desc limit 1);
  select coalesce(jsonb_agg(jsonb_build_object('t', to_char(waktu at time zone 'Asia/Jakarta', 'YYYY-MM-DD'), 'v', round(jumlah), 'rek', coalesce(rek, '')) order by waktu), '[]')
    into tarik from mp_api_penarikan where platform = 'tiktok' and jenis = 'WITHDRAW' and status = 'SUCCESS' and waktu >= a and waktu < z;
  nfile := 'API Tokopedia (otomatis, s.d. ' || to_char(v_sampai, 'DD/MM/YYYY') || ')';

  select round(sum(h)) h, round(sum(rf)) rf, round(sum(pend)) pend, round(sum(biaya) + sum(ongkir)) bt, round(sum(peny)) peny, round(sum(cair)) cair,
         count(*) filter (where jenis = 'ORDER') jml into r from _dtx;
  if x.id is not null then
    update dana_cair set akun_toko = null, dari = to_char(b, 'DD/MM/YYYY'), sampai = to_char(v_sampai, 'DD/MM/YYYY'), harga_produk = r.h, pengembalian_dana = r.rf,
           total_pendapatan = r.pend, total_biaya = r.bt, rincian_biaya = rinciB, penyesuaian = r.peny, rincian_penyesuaian = rinciP, dana_cair = r.cair,
           jumlah_pesanan = r.jml, penarikan = tarik::text, nama_file = nfile, diupload_oleh = 'sistem: API Tokopedia', waktu_upload = kini
     where id = x.id;
  else
    insert into dana_cair (bulan, toko, platform, akun_toko, dari, sampai, harga_produk, pengembalian_dana, total_pendapatan, total_biaya, rincian_biaya,
                           penyesuaian, rincian_penyesuaian, dana_cair, jumlah_pesanan, penarikan, nama_file, diupload_oleh, waktu_upload)
    values (p_bulan, 'Official', 'Tokopedia', null, to_char(b, 'DD/MM/YYYY'), to_char(v_sampai, 'DD/MM/YYYY'), r.h, r.rf, r.pend, r.bt, rinciB,
            r.peny, rinciP, r.cair, r.jml, tarik::text, nfile, 'sistem: API Tokopedia', kini);
  end if;
  delete from dana_cair_pesanan where bulan = p_bulan and toko = 'Official' and platform = 'Tokopedia';
  insert into dana_cair_pesanan (bulan, toko, platform, no_pesanan, jenis, tanggal_pesanan, tanggal_cair, harga_produk, pengembalian_dana, dana_cair, waktu_upload, sidik)
  select p_bulan, 'Official', 'Tokopedia', coalesce(no, ''), case when jenis = 'ORDER' then 'Pesanan' else public._mp_dana_nama_tiktok(jenis) end,
         coalesce(to_char(tp, 'DD/MM/YYYY'), ''), to_char(tc, 'DD/MM/YYYY'), round(h), round(rf), round(cair), kini,
         left(md5(concat_ws('|', p_bulan, 'Official', 'Tokopedia', no, jenis, tp, tc, h, rf, cair, row_number() over ())), 16)
    from _dtx;

  if p_jurnal and coalesce((select nilai from mp_api_atur where kunci = 'tokopedia_dana_jurnal'), 'ya') = 'ya'
     and coalesce((select nilai from mp_api_atur where kunci = kunciJ), '') is distinct from r.cair::text then
    jurnal := to_jsonb(public._dc_official_acc(p_bulan, 'Tokopedia'));
    if coalesce((jurnal ->> 'ok')::boolean, false) then
      insert into mp_api_atur (kunci, nilai) values (kunciJ, r.cair::text) on conflict (kunci) do update set nilai = excluded.nilai;
    end if;
  end if;
  return jsonb_build_object('ok', true, 'bulan', p_bulan, 'sampai', v_sampai, 'cair', r.cair, 'pesanan', r.jml, 'jurnal', jurnal);
end $$;
revoke all on function public._mp_dana_ke_laporan_tiktok(text, boolean) from public, anon, authenticated;

-- Jadwal: bulan berjalan tanpa jurnal; bulan lalu dengan jurnal (hanya bila angkanya berubah).
create or replace function public.mp_api_dana_laporan_tokopedia()
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare kini date := (now() at time zone 'Asia/Jakarta')::date; h1 jsonb; h2 jsonb;
begin
  h1 := public._mp_dana_ke_laporan_tiktok(to_char(kini, 'YYYY-MM'), false);
  if extract(day from kini) between 2 and 10 then
    h2 := public._mp_dana_ke_laporan_tiktok(to_char(kini - interval '1 month', 'YYYY-MM'), true);
  end if;
  return jsonb_build_object('bulan_ini', h1, 'bulan_lalu', h2);
end $$;
revoke all on function public.mp_api_dana_laporan_tokopedia() from public, anon, authenticated;

create or replace function public.mp_api_tarik_dana_tiktok()
returns bigint language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare k text;
begin
  select nilai into k from public.mp_api_atur where kunci = 'tiktok_mulai_kunci';
  if k is null then return null; end if;
  return net.http_get(url := 'https://ufhuvwfudblbyrwzugaa.supabase.co/functions/v1/tiktok-dana?dana=' || k, timeout_milliseconds := 150000);
end $$;
revoke all on function public.mp_api_tarik_dana_tiktok() from public, anon, authenticated;

select cron.unschedule(j) from unnest(array['mp-api-tarik-dana-tiktok', 'mp-api-dana-laporan-tokopedia']) j where exists (select 1 from cron.job where jobname = j);
select cron.schedule('mp-api-tarik-dana-tiktok', '51 2,14 * * *', 'select public.mp_api_tarik_dana_tiktok()');
select cron.schedule('mp-api-dana-laporan-tokopedia', '57 2,14 * * *', 'select public.mp_api_dana_laporan_tokopedia()');

-- Tarik dana gagal -> peringatan Telegram (sama seperti tarik retur).
do $do$
declare d text := pg_get_functiondef('public._mp_api_log_tg'::regproc);
begin
  if position('baca_dana' in d) > 0 then return; end if;
  d := replace(d, $a$when 'baca_retur' then 'baca_retur'$a$, $a$when 'baca_retur' then 'baca_retur'
      when 'baca_dana' then 'baca_dana'$a$);
  d := replace(d, $a$when 'baca_retur' then 'Tarik data retur kembali normal'$a$, $a$when 'baca_retur' then 'Tarik data retur kembali normal'
        when 'baca_dana' then 'Tarik dana cair kembali normal'$a$);
  d := replace(d, $a$when 'baca_retur' then 'Tarik data retur gagal'$a$, $a$when 'baca_retur' then 'Tarik data retur gagal'
      when 'baca_dana' then 'Tarik dana cair gagal'$a$);
  d := replace(d, $a$when 'baca_retur' then 'Data retur di Beranda tertunda.$a$, $a$when 'baca_dana' then 'Data dana cair dari marketplace ini tertunda. Sistem akan mencoba lagi sesuai jadwal. Penjualan tidak terpengaruh.'
      when 'baca_retur' then 'Data retur di Beranda tertunda.$a$);
  if (length(d) - length(replace(d, 'baca_dana', ''))) / length('baca_dana') <> 5 then raise exception 'tambalan _mp_api_log_tg tidak lengkap'; end if;
  execute d;
end $do$;
