-- 321 (15 Des 2026) Pengaman bayar lewat Telegram: uang satu invoice tidak boleh dibagi ke
-- pengajuan yang barangnya tidak ada di invoice. Dipasang sebagai migration bb_cek_barang_invoice_318.
-- Kasus asal: bukti #250 (Lem PU 55 Rp1.662.000) terbagi ke Kenka Bond + 3 botol.
-- Aturan: kalau invoice (bukti / lampirannya) terbaca N barang, dipilih lebih dari N pengajuan,
-- dan ada pengajuan yang tidak terhubung ke baris invoice (nota kosong) -> ditahan.
-- Diuji ke semua pembayaran lama: hanya #250 yang tertahan.
create or replace function public._bb_cek_barang(p_id bigint) returns text
language plpgsql stable security definer set search_path to 'public' as $$
declare x record; nbar int; np int; lepas text;
begin
  select * into x from bb_bukti where id = p_id;
  np := jsonb_array_length(coalesce(x.baca->'rencana'->'p', '[]'));
  if np <= 1 then return ''; end if;
  select coalesce(sum(jsonb_array_length(coalesce(y.baca->'barang', '[]'))), 0) into nbar
    from bb_bukti y
   where y.id = x.id
      or y.id in (select (v)::bigint from jsonb_array_elements_text(coalesce(x.baca->'lampiran', '[]')) v where v ~ '^\d+$');
  if nbar = 0 or np <= nbar then return ''; end if;
  select string_agg(split_part(z->>'n', ' - ', 1), ', ') into lepas
    from jsonb_array_elements(x.baca->'rencana'->'p') z where coalesce(btrim(z->>'nota'), '') = '';
  if lepas is null then return ''; end if;
  return 'Invoice ini hanya berisi ' || nbar || ' barang, tapi dipilih ' || np || ' pengajuan. Barang ini tidak ditemukan di invoice: ' || lepas ||
         '. Pilih ulang hanya pengajuan yang barangnya ada di invoice. Kalau memang satu invoice untuk semua barang itu, minta manajemen Moscow Supplies mencatatnya.';
end $$;
-- bb_bayar: sebelum "tgl := to_char(b.tanggal ...)" ditambah
--   salah := public._bb_cek_barang(b.id);
--   if salah <> '' then return json_build_object('ok', false, 'pesan', salah); end if;
-- Data 15 Des: TR-261215-002 -> Rp1.662.000, TR-261215-003 Batal, PG-261212-001/002/003 kembali Menunggu,
-- harga_beli_log 107 dibetulkan, 108-110 dihapus (ada di hapus_jejak), trigger hapus_jejak dipasang di harga_beli_log.
