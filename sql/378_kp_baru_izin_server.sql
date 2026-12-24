-- Edge Function produk-baru dan produk-batal memakai service_role; dua fungsi bantu ini belum diberi izin
-- (24 Des 2026, uji coba pertama Daffa: "permission denied for function _kp_baru_klaim", tidak ada produk yang terbuat).
grant execute on function public._kp_baru_klaim(text, text) to service_role;
grant execute on function public._kp_baru_bersihkan(text) to service_role;
