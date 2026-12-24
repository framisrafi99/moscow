-- 380 (24 Des 2026): penjualan beli putus tanpa order ikut di laporan konsultan pajak.
-- Sumber: acc_log Masuk kategori "Penjualan reseller (beli putus)", status Aktif. Yang menyebut nomor order RO-... dilewati
-- karena sudah dihitung dari order_log. Sudah dipasang lewat migrasi laporan_pajak_beli_putus.
insert into public.acc_kategori(jenis, kategori, kelompok)
select 'Masuk', 'Penjualan reseller (beli putus)', 'Pendapatan'
 where not exists (select 1 from public.acc_kategori where jenis = 'Masuk' and kategori = 'Penjualan reseller (beli putus)');
do $mig$
declare s text;
  lama text := $a$where tipe = 'Reseller' and status ~* '^(dikirim|selesai)$' and tanggal between a and b group by 1, 2, 3, 4) z), '[]'))$a$;
  baru text := $a$where tipe = 'Reseller' and status ~* '^(dikirim|selesai)$' and tanggal between a and b group by 1, 2, 3, 4
        union all
        -- beli putus tanpa order (dicatat langsung di accounting, sudah dibayar). Yang menyebut nomor order RO dilewati supaya tidak dobel.
        select no, tanggal, keterangan, 'Selesai', nominal, 0 from acc_log
         where status = 'Aktif' and jenis = 'Masuk' and kategori = 'Penjualan reseller (beli putus)' and coalesce(keterangan, '') !~* 'RO-\d{6}-\d+'
           and tanggal between a and b) z), '[]'))$a$;
begin
  s := pg_get_functiondef('public.laporan_pajak(text)'::regprocedure);
  if position('Penjualan reseller (beli putus)' in s) > 0 then return; end if;
  if (length(s) - length(replace(s, lama, ''))) / length(lama) <> 1 then raise exception 'pola tidak ketemu tepat satu kali'; end if;
  execute replace(s, lama, baru);
end $mig$;
