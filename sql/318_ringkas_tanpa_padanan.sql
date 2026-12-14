-- 14 Des 2026: sejak pesanan Tokopedia & Shopee masuk otomatis, produk/variasi yang belum pernah terjual bisa masuk
-- tanpa padanan (stok tidak terpotong) tanpa ada yang tahu. Ringkasan pagi sekarang menyebut daftarnya.
create or replace function public._mp_tanpa_padanan()
 returns table(platform text, nama text, variasi text, baris bigint, qty numeric)
 language sql stable security definer set search_path to 'public' as $$
  select p.platform, p.nama_produk, coalesce(p.variasi, ''), count(*), sum(p.qty)
    from mp_pesanan p
   where p.toko = 'Official' and coalesce(p.status, '') !~* 'batal|cancel|belum bayar'
     and p.waktu_dibuat >= date_trunc('month', now() at time zone 'Asia/Makassar') at time zone 'Asia/Makassar'
     and not exists (select 1 from mp_padanan d
                      where upper(public._mp_t(d.nama_produk, 250) || '|' || public._mp_t(coalesce(d.variasi, ''), 120))
                          = upper(public._mp_t(p.nama_produk, 250) || '|' || public._mp_t(coalesce(p.variasi, ''), 120)))
   group by 1, 2, 3 order by 4 desc, 2
$$;
revoke execute on function public._mp_tanpa_padanan() from public, anon, authenticated;

do $$ declare d text; begin
  d := pg_get_functiondef('public.mp_api_ringkas_pagi()'::regprocedure);
  if position('_mp_tanpa_padanan' in d) = 0 then
    d := replace(d, $a$  select count(*) into buka from mp_api_peringatan where gagal_sejak is not null;$a$,
$a$  select count(*) into n from public._mp_tanpa_padanan();
  if n > 0 then
    t := t || E'\n🧩 <b>' || n || ' produk belum punya kode barang</b> (stoknya belum terpotong):' || E'\n' ||
         (select string_agg('• ' || public._tg_esc(z.platform || ': ' || left(z.nama, 45) || case when z.variasi <> '' then ' · ' || left(z.variasi, 30) else '' end) || ' (' || z.qty || ' pcs)', E'\n')
            from (select * from public._mp_tanpa_padanan() limit 10) z) ||
         case when n > 10 then E'\n… dan ' || (n - 10) || ' lainnya' else '' end ||
         E'\nPerlu dipadankan di Master Data.' || E'\n';
  end if;
  select count(*) into buka from mp_api_peringatan where gagal_sejak is not null;$a$);
    execute d;
  end if;
end $$;
