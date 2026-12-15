-- 322 (15 Des 2026, Penjaga sistem) Fungsi internal _bb_cek_barang (sql/321) ikut aturan sql/311:
-- tidak boleh dipanggil langsung lewat /rest/v1/rpc dengan kunci aplikasi.
-- bb_bayar (SECURITY DEFINER, pemilik postgres) tetap bisa memakainya.
revoke execute on function public._bb_cek_barang(bigint) from public, anon, authenticated;
grant execute on function public._bb_cek_barang(bigint) to service_role;
