-- 24 Des 2026. Dipasang MATI (kp_kilat_stok). Hitung stok tetap patokan: paket yang diambil sebelum jam hitung tidak dipotong lagi (kp.js).
-- Stok Kantor Packing berkurang saat kurir mengambil paket Kilat (belum ada pembeli). Mati dulu: kp_kilat_stok = 'mati'. Nyalakan: 'ya'.
-- Begitu pesanan pembelinya tercatat terkirim di mp_pesanan, baris Kilat hilang dan baris pesanan yang memotong, dengan waktu ambil yang sama: tidak dobel.
-- Hanya yang diambil kurir sejak 1 Des 2026, supaya Oktober dan November tidak berubah.
insert into public.mp_api_atur (kunci, nilai) values ('kp_kilat_stok', 'mati') on conflict (kunci) do nothing;
create or replace function public._kp_kilat_potong() returns table (waktu_kirim timestamptz, nama_produk text, variasi text, qty numeric) language sql stable security definer set search_path to 'public' as $f$
  select k.waktu_diambil_kurir, e ->> 'nama', coalesce(e ->> 'variasi', ''), coalesce((e ->> 'qty')::numeric, 1)
    from kp_kilat k cross join lateral jsonb_array_elements(k.barang) e
   where k.waktu_diambil_kurir >= '2026-12-01'::timestamp at time zone 'Asia/Makassar'
     and not exists (select 1 from mp_pesanan p where p.no_pesanan = k.no_pesanan and p.waktu_kirim is not null)
$f$;
revoke all on function public._kp_kilat_potong() from public, anon, authenticated;
do $do$
declare d text := pg_get_functiondef('public.lembar_baca'::regproc); a text := E'        into isi;\n    else\n'; 
begin
  if (length(d) - length(replace(d, a, ''))) / length(a) <> 1 then raise exception 'tempat sisip tidak ketemu'; end if;
  d := replace(d, a, E'        into isi;\n      -- 24 Des 2026: paket Kilat yang sudah diambil kurir dan belum ada pesanannya ikut memotong stok (sql/373).\n      if (select nilai from public.mp_api_atur where kunci = ''kp_kilat_stok'') = ''ya'' then\n        isi := (select case when k.x is null then isi::text when isi::text = ''[]'' then ''['' || k.x || '']'' else left(isi::text, -1) || '', '' || k.x || '']'' end from (select string_agg(json_build_array(null, null, ''Official'', null, ''x'', '''', null, waktu_kirim, null, nama_produk, variasi, qty, 0, null, null, null, null, null)::text, '', '') x from public._kp_kilat_potong()) k)::json;\n      end if;\n    else\n');
  execute d;
end $do$;
