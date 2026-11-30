-- 235 (30 Nov 2026): Mike (peran kendali_bisnis) memproses payroll seperti manajemen:
-- isi gaji/kasbon (gaji_simpan), hitung absensi, ubah data gaji staf, dan ACC sendiri (gaji_putus) -- keputusan manajemen Moscow Supplies.
-- Nama yang tercatat untuk tindakan Mike = 'Mike' (bukan nama manajemen).
do $$ declare f text; d text; begin
  foreach f in array array['gaji_data(text)','gaji_simpan(text,text,boolean,boolean,boolean,jsonb,text)','gaji_putus(text,text,text)',
    'gaji_staf_ubah(jsonb)','gaji_staf_simpan(jsonb,text)','gaji_absen_hitung(text)','gaji_atur_baca(text)',
    'gaji_atur_simpan(text,jsonb,jsonb)','gaji_berjalan_hitung(text)'] loop
    d := pg_get_functiondef(('public.' || f)::regprocedure);
    d := replace(d, $x$array['manajemen', 'payroll']$x$, $x$array['manajemen', 'payroll', 'kendali_bisnis']$x$);
    d := replace(d, $x$(select public.peran_saya()) is distinct from 'manajemen'$x$, $x$coalesce((select public.peran_saya()), '') not in ('manajemen', 'kendali_bisnis')$x$);
    d := replace(d, $x$(select public.peran_saya()) = 'manajemen' then$x$, $x$(select public.peran_saya()) in ('manajemen', 'kendali_bisnis') then$x$);
    d := replace(d, $x$pemilik := peran = 'manajemen';$x$, $x$pemilik := peran in ('manajemen', 'kendali_bisnis');$x$);
    d := replace(d, $x$public._mgmt_nama()$x$, $x$(case when (select public.peran_saya()) = 'kendali_bisnis' then 'Mike' else public._mgmt_nama() end)$x$);
    execute d;
  end loop;
end $$;
-- 30 Nov 2026 (lanjutan): halaman aplikasi Payroll (halaman_baca 'payroll') juga untuk kendali_bisnis.
do $$ declare d text; begin
  d := pg_get_functiondef('public.halaman_baca'::regproc);
  d := replace(d, $x$when 'payroll' then array['manajemen']$x$, $x$when 'payroll' then array['manajemen', 'kendali_bisnis']$x$);
  execute d;
end $$;
