-- 326: pesanan batal & gagal kirim per platform di kartu retur Beranda; peringatan Telegram bila tarik retur gagal.

create or replace function public._mp_retur_ringkas(p_bulan text)
 returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
declare
  b date := to_date(coalesce(nullif(p_bulan, ''), to_char(now() at time zone 'Asia/Makassar', 'YYYY-MM')) || '-01', 'YYYY-MM-DD');
  a timestamptz := b::timestamp at time zone 'Asia/Makassar';
  z timestamptz := (b + interval '1 month')::timestamp at time zone 'Asia/Makassar';
  hasil jsonb;
begin
  with r as (
    select case platform when 'tiktok' then 'Tokopedia' else initcap(platform) end pf, no_retur, no_pesanan, alasan, nilai_refund v, waktu_dibuat w, barang,
           case when platform = 'shopee' and status = 'ACCEPTED' then 'setuju'
                when platform = 'shopee' and status in ('REQUESTED', 'PROCESSING', 'JUDGING', 'SELLER_DISPUTE') then 'proses'
                when platform = 'lazada' then 'setuju'
                when platform = 'tiktok' and status ~* 'COMPLETE|REFUND_SUCCESS|RETURN_OR_REFUND_REQUEST_COMPLETE' then 'setuju'
                when platform = 'tiktok' and status !~* 'CANCEL|REJECT|CLOSE' then 'proses'
                else 'lain' end g
      from mp_api_retur where jenis <> 'pembatalan' and waktu_dibuat >= a and waktu_dibuat < z
  ),
  o as (
    -- pesanan batal (dikelompokkan menurut waktu batal): nilai = harga pesanan (bukan uang keluar). Gagal kirim = sudah diambil kurir lalu batal, atau hilang di ekspedisi.
    select case s.platform when 'tiktok' then 'Tokopedia' else initcap(s.platform) end pf,
           coalesce(nullif(s.total, 0), s.subtotal, 0) v,
           (s.waktu_diambil_kurir is not null or s.status ~* 'lost') gk
      from mp_api_pesanan s
     where coalesce(s.waktu_batal, s.waktu_ubah, s.waktu_dibuat) >= a and coalesce(s.waktu_batal, s.waktu_ubah, s.waktu_dibuat) < z and s.status ~* '^cancel|lost'
       and not (s.platform = 'tiktok' and exists (select 1 from mp_api_retur t where t.platform = 'tiktok' and t.jenis = 'pembatalan'
                 and t.no_pesanan = s.no_pesanan and t.alasan ~* 'unpaid|overdue to pay'))
  )
  select jsonb_build_object(
    'bulan', to_char(b, 'YYYY-MM'),
    'pf', (select coalesce(jsonb_agg(jsonb_build_object('pf', p.pf,
              'n', (select count(*) from r where r.pf = p.pf and g = 'setuju'),
              'v', (select coalesce(round(sum(v)), 0) from r where r.pf = p.pf and g = 'setuju'),
              'pn', (select count(*) from r where r.pf = p.pf and g = 'proses'),
              'pv', (select coalesce(round(sum(v)), 0) from r where r.pf = p.pf and g = 'proses'),
              'siap', p.siap) order by p.urut), '[]'::jsonb)
           from (values ('Shopee', 1, exists (select 1 from mp_api_log where platform = 'shopee' and kejadian = 'baca_retur' and berhasil)),
                        ('Tokopedia', 2, exists (select 1 from mp_api_log where platform = 'tiktok' and kejadian = 'baca_retur' and berhasil)),
                        ('Lazada', 3, exists (select 1 from mp_api_token where platform = 'lazada' and aktif))) p(pf, urut, siap)),
    'alasan', (select coalesce(jsonb_agg(x), '[]'::jsonb) from (select public._mp_retur_alasan(alasan) a, count(*) n, round(sum(v)) v from r where g = 'setuju' group by 1 order by 2 desc, 3 desc limit 4) x),
    'produk', (select coalesce(jsonb_agg(x), '[]'::jsonb) from (select left(i ->> 'nama', 60) nm, sum(coalesce((i ->> 'qty')::numeric, 1)) q from r, jsonb_array_elements(coalesce(r.barang, '[]')) i where g = 'setuju' group by 1 order by 2 desc limit 4) x),
    'daftar', (select coalesce(jsonb_agg(x), '[]'::jsonb) from (select to_char(w at time zone 'Asia/Makassar', 'YYYY-MM-DD') t, pf, no_pesanan no, public._mp_retur_alasan(alasan) a, round(v) v, g,
                 (select string_agg(left(i ->> 'nama', 40) || ' ×' || coalesce(i ->> 'qty', '1'), '; ') from jsonb_array_elements(coalesce(r.barang, '[]')) i) brg
               from r where g in ('setuju', 'proses') order by w desc limit 60) x),
    'batal', (select coalesce(jsonb_agg(jsonb_build_object('pf', p.pf,
              'bn', (select count(*) from o where o.pf = p.pf and not gk),
              'bv', (select coalesce(round(sum(v)), 0) from o where o.pf = p.pf and not gk),
              'gn', (select count(*) from o where o.pf = p.pf and gk),
              'gv', (select coalesce(round(sum(v)), 0) from o where o.pf = p.pf and gk),
              'lengkap', p.lengkap) order by p.urut), '[]'::jsonb)
           from (values ('Shopee', 1, b >= coalesce((select nilai::date from mp_api_atur where kunci = 'shopee_otomatis_mulai'), b)),
                        ('Tokopedia', 2, true), ('Lazada', 3, true)) p(pf, urut, lengkap)),
    'sampai', (select to_char(max(ditarik) at time zone 'Asia/Makassar', 'YYYY-MM-DD HH24:MI') from mp_api_retur)
  ) into hasil;
  return hasil;
end $$;
revoke execute on function public._mp_retur_ringkas(text) from public, anon, authenticated;

-- Tarik retur gagal -> peringatan ke Telegram (sama seperti tarik pesanan).
do $do$
declare d text := pg_get_functiondef('public._mp_api_log_tg'::regproc); d0 text;
begin
  if position('baca_retur' in d) > 0 then return; end if;
  d0 := d;
  d := replace(d, $a$when 'baca_pesanan' then 'baca_pesanan'$a$, $a$when 'baca_pesanan' then 'baca_pesanan'
      when 'baca_retur' then 'baca_retur'$a$);
  d := replace(d, $a$when 'baca_pesanan' then 'Tarik pesanan kembali normal'$a$, $a$when 'baca_pesanan' then 'Tarik pesanan kembali normal'
        when 'baca_retur' then 'Tarik data retur kembali normal'$a$);
  d := replace(d, $a$when 'baca_pesanan' then 'Tarik pesanan gagal'$a$, $a$when 'baca_pesanan' then 'Tarik pesanan gagal'
      when 'baca_retur' then 'Tarik data retur gagal'$a$);
  d := replace(d, $a$when 'baca_pesanan' then 'Pesanan dari API tertunda.$a$, $a$when 'baca_retur' then 'Data retur di Beranda tertunda. Sistem akan mencoba lagi sesuai jadwal. Penjualan tidak terpengaruh.'
      when 'baca_pesanan' then 'Pesanan dari API tertunda.$a$);
  if (length(d) - length(replace(d, 'baca_retur', ''))) / length('baca_retur') <> 5 then raise exception 'tambalan _mp_api_log_tg tidak lengkap'; end if;
  execute d;
end $do$;
