-- 388 (27 Des 2026): atur pengiriman Shopee dari aplikasi Kantor Packing dibuka dari 1 menjadi paling banyak 50 pesanan sekali atur.
-- Dasar: 2 instan (24 Des) dan 2 pesanan biasa (26 Des) berhasil dan sudah diambil kurir. Kembali ke 1 per 1: ubah nilainya jadi '1'.
update public.mp_api_atur set nilai = '0', diperbarui = now() where kunci = 'kp_pickup_shopee_satu';
