-- 1 Des 2026 (SQL 244): penanda staf yang slip gajinya tidak dikirim lewat WA (permintaan Mike; dipasang untuk Viory).
-- gaji_staf.slip_tanpa_wa; gaji_staf_daftar mengirim 'tw'; gaji_cek tidak memperingatkan WA kosong untuk staf ini.
alter table public.gaji_staf add column if not exists slip_tanpa_wa boolean not null default false;
update public.gaji_staf set slip_tanpa_wa = true where btrim(nama) = 'Viory Erdanella T';
