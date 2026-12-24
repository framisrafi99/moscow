-- 24 Des 2026: ubah harga 3 toko dan produk baru dibuka untuk semua peran Kantor Packing, dipantau manajemen.
-- Selama <kunci>_satu = '1' layar tetap memakai aturan masa uji (berhenti di toko pertama yang gagal). Tutup lagi: ubah nilainya jadi 'uji'.
do $do$
declare d text := pg_get_functiondef('public.kp_produk_daftar'::regproc); a text := 'json_object_agg(x.p, m.nilai)';
begin
  if position(a in d) = 0 then raise exception 'tempat ubah tidak ketemu'; end if;
  execute replace(d, a, 'json_object_agg(x.p, case when m.nilai = ''ya'' and (select s.nilai from mp_api_atur s where s.kunci = m.kunci || ''_satu'') = ''1'' then ''uji'' else m.nilai end)');
end $do$;
insert into public.mp_api_atur (kunci, nilai) values ('kp_harga_shopee_satu', '1'), ('kp_harga_tiktok_satu', '1'), ('kp_harga_lazada_satu', '1') on conflict (kunci) do update set nilai = '1', diperbarui = now();
update public.mp_api_atur set nilai = 'ya', diperbarui = now() where kunci in ('kp_harga_shopee', 'kp_harga_tiktok', 'kp_harga_lazada', 'kp_baru');
