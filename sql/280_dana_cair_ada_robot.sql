-- 280 (10 Des 2026, Penjaga sistem): robot hitung (hitung-potret, service_role) memanggil dana_cair_ada
-- dari tpb.js sejak perubahan tutup buku 10 Des. Fungsi hanya di-grant ke authenticated, sehingga potret md:tpb
-- menampilkan "Laporan dana marketplace Official: Belum diupload" walau laporan sudah ada (403 permission denied).
-- peran_saya() sudah mengenali robot potret sebagai manajemen, jadi cukup izin execute untuk service_role.
grant execute on function public.dana_cair_ada(text, text) to service_role;
