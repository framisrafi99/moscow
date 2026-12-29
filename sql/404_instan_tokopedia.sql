-- 404 (29 Des 2026): lanjutan 403. Paket instan dan same-day Tokopedia ikut di kotak "menunggu kurir instan" (tanpa kode jemput, dicocokkan lewat resi),
-- dan peringatan "resi lama" berlaku juga untuk Tokopedia. Resi Tokopedia sudah ikut diperbarui oleh pesanan-cepat dan tiktok-kirim.
drop trigger if exists mp_api_kirim_resi_berganti on public.mp_api_pesanan_kirim;
create trigger mp_api_kirim_resi_berganti after update of resi on public.mp_api_pesanan_kirim for each row
  when (new.platform in ('shopee', 'tiktok') and old.resi is not null and new.resi is not null and upper(old.resi) <> upper(new.resi))
  execute function public._mp_resi_berganti();

do $do$
declare d text; z text;
begin
  d := pg_get_functiondef('public.kp_instan_baca()'::regprocedure);
  if position('p.platform in (''shopee'', ''tiktok'') and p.waktu_dibuat' in d) = 0 then
    z := replace(d, 'where p.platform = ''shopee'' and p.waktu_dibuat', 'where p.platform in (''shopee'', ''tiktok'') and p.waktu_dibuat');
    if z = d then raise exception 'kp_instan_baca tidak cocok'; end if;
    execute z;
  end if;
  d := pg_get_functiondef('public.kp_cek_scan(text)'::regprocedure);
  if position('sudah diganti Shopee' in d) > 0 then
    execute replace(d, ''' sudah diganti Shopee. Cetak', ''' sudah diganti '' || case platform when ''tiktok'' then ''Tokopedia'' else ''Shopee'' end || ''. Cetak');
  end if;
end $do$;
