-- 21 Des 2026: staf pengaju diberi tahu kalau jumlah pengajuannya diubah.
-- 1) Pesan Telegram "PENGAJUAN DISETUJUI" menyebut jumlah yang diminta kalau berbeda dengan yang di-ACC.
-- 2) Keterangan di aplikasi staf (Barang dibayar - tandai diterima) ada di pengadaan.js + form-app.js.
do $$
declare d text; lama text; baru text;
begin
  d := pg_get_functiondef('public.pengadaan_aksi(text,jsonb,jsonb,text,text,text,text)'::regprocedure);
  lama := $q$|| ' ' || public._tg_esc(coalesce(nullif(a.satuan, ''), 'pcs')) || ' <i>(' || public._tg_esc(coalesce(a.pengaju, '')) || ')</i>'$q$;
  baru := $q$|| ' ' || public._tg_esc(coalesce(nullif(a.satuan, ''), 'pcs'))
                    || case when aksi = 'setuju' and coalesce(a.qty_disetujui, 0) <> 0 and a.qty_disetujui <> coalesce(a.qty, 0)
                            then ' — <b>jumlah diubah, diminta ' || public._gd_fmt(coalesce(a.qty, 0)) || '</b>' else '' end
                    || ' <i>(' || public._tg_esc(coalesce(a.pengaju, '')) || ')</i>'$q$;
  if position(lama in d) = 0 then raise exception 'pola pengadaan_aksi tidak ditemukan'; end if;
  if position('jumlah diubah, diminta' in d) = 0 then execute replace(d, lama, baru); end if;
end $$;

insert into app_pembaruan (judul, isi, oleh, aplikasi)
select 'Jumlah pengajuan yang diubah sekarang diberi keterangan',
       'Kalau jumlah barang yang kamu ajukan diubah (saat di-ACC atau saat dibelanjakan Purchasing), sekarang ada keterangan kuning di menu "Barang dibayar - tandai diterima", tepat di atas tombol Diterima. Isinya: diminta berapa, dibeli berapa, dan siapa yang mengubah. Kalau jumlah yang dibeli lebih sedikit dan masih kurang, buat pengajuan baru untuk sisanya. Pesan "Pengajuan disetujui" di Telegram juga menyebut jumlah yang diminta kalau berbeda.',
       'manajemen Moscow Supplies', array['gudang', 'produksi', 'bahanbaku', 'purchasing', 'master']
where not exists (select 1 from app_pembaruan where judul = 'Jumlah pengajuan yang diubah sekarang diberi keterangan');
