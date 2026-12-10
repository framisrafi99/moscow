-- 279: selisih kecil setoran bagi hasil consignment bisa dihapuskan (diikhlaskan).
-- Baris Keluar dari akun "Setoran <toko> (belum disetor)" bertanda [BH yyyy-mm] dihitung sebagai bagian setoran yang
-- sudah beres, supaya pemeriksaan tutup buku dan invoice tidak terus menagih selisih yang sudah diputuskan dihapus.
-- Nominalnya masuk Biaya lain-lain (laba rugi), bukan uang masuk rekening.

create or replace function public._setoran_tercatat(p_toko text, p_bulan text)
returns table (no text, tanggal date, akun text, nominal numeric, jenis text, keterangan text, pengisi text)
language sql stable security definer set search_path = public as $$
  select l.no, l.tanggal, case when l.jenis = 'Pindah' then l.akun_tujuan else l.akun end, l.nominal, l.jenis, l.keterangan, l.pengisi
    from acc_log l
   where l.status = 'Aktif' and position('[BH ' || p_bulan || ']' in coalesce(l.keterangan, '')) > 0
     and ((l.jenis = 'Masuk' and l.kategori = 'Penjualan ' || p_toko)
       or (l.jenis in ('Pindah', 'Keluar') and l.akun = 'Setoran ' || p_toko || ' (belum disetor)'))
   order by l.tanggal, l.id
$$;

do $$
declare d text; lama text; baru text;
begin
  d := pg_get_functiondef('public._tbbh_live'::regproc);
  lama := $q$(left(public._rapi_spasi(jenis, 1000), 10) = 'Pindah' and akun = 'Setoran ' || p_toko || ' (belum disetor)')$q$;
  baru := $q$(left(public._rapi_spasi(jenis, 1000), 10) in ('Pindah', 'Keluar') and akun = 'Setoran ' || p_toko || ' (belum disetor)')$q$;
  if position(baru in d) > 0 then return; end if;
  if position(lama in d) = 0 then raise exception '_tbbh_live: bagian setor tidak ditemukan'; end if;
  execute replace(d, lama, baru);
end $$;
