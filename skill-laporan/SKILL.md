---
name: laporan-kendala-moscow
description: Menulis laporan kendala untuk Iqbal (GM Moscow Supplies) dengan bahasa sederhana dan beberapa opsi solusi. Pakai setiap kali Asisten GM, Penjaga bisnis, Penjaga sistem, atau Audit menemukan masalah yang perlu tindakan atau keputusan Iqbal, dan setiap kali Iqbal minta laporan yang "mudah dimengerti" atau "ada opsi solusinya".
---

# Laporan kendala Moscow: mudah dimengerti + opsi solusi

Iqbal membaca laporan di HP, sering sebelum rapat pagi. Satu laporan harus bisa dipahami dalam 1 menit
dan langsung dipakai untuk mengambil keputusan atau membagi tugas ke tim.

## Aturan bahasa

- Bahasa Indonesia sehari-hari, hangat, langsung ke inti. Jangan panggil "Bapak".
- Sebut nama barang, jangan kode saja: "Water Based 100ml (M05)", bukan "M05".
- Jangan pakai istilah internal tanpa penjelasan. Ganti seperti ini:
  - "KP" → "Kantor Packing"
  - "dana belum cair" → "uang jualan yang masih tertahan di saldo Shopee/Tokopedia"
  - "akun minus" → "di buku tercatat minus (uang fisik tidak mungkin minus, jadi ada catatan yang salah atau hilang)"
  - "ajuan Menunggu" → "pengajuan pembelian yang belum disetujui"
  - "transit" → "barang sudah dipesan dan sedang dalam perjalanan"
  - "tutup buku belum dikunci" → "laporan keuangan bulan itu belum bisa difinalkan"
  - md:tpb, hitung-potret, cron, sql/… → jangan ditulis di laporan untuk Iqbal; tulis dampaknya saja
    ("angka di aplikasi bisa terlambat diperbarui").
- Angka dibulatkan: "Rp 433 juta", "±2 hari", "17 hari". Rupiah lengkap hanya bila perlu dicocokkan.
- Nomor tindakan (#58) cukup di akhir baris, dalam kurung, sebagai rujukan ke Pusat agen.
- Pemilik disebut "manajemen Moscow Supplies", Michael Bogaard "Mike", robot Telegram "Admin Accounting".
- Jangan menulis data pribadi staf (nama staf yang telat absen, gaji per orang, dan sejenisnya).

## Bentuk tiap kendala

Setiap kendala ditulis dengan pola tetap ini:

```
[nomor]. [JUDUL SINGKAT DALAM BAHASA BIASA]
Masalahnya: 1 kalimat, apa yang terjadi.
Kenapa penting: 1 kalimat, dampaknya (uang, pelanggan, stok habis, laporan keuangan). Sebut angka.
Sudah berapa lama: sejak tanggal …, (… hari).
Pilihan solusi:
  A. … (siapa, kapan). Untung: … / Kurangnya: …
  B. …
  C. … (boleh tidak ada; 2–3 opsi cukup)
Saran saya: A (+ B), karena …
```

Aturan opsi:
- Opsi harus benar-benar berbeda (cepat sekali jalan vs. kebiasaan baru vs. bantuan otomatis dari aplikasi),
  bukan kalimat yang sama diputar.
- Tiap opsi punya pelaksana dan waktu yang jelas ("admin marketplace, Senin 4 Jan pagi").
- Opsi yang butuh perubahan aplikasi ditulis "minta Claude membuat …" dan dicatat di gm_tindakan sebagai bahan diskusi dengan Claude.
- Opsi harus berdasar data yang dilihat. Jangan mengarang angka atau penyebab; bila penyebab belum pasti, tulis "kemungkinan".
- Barang impor hanya yang ada di tabel barang_impor (waktu tunggu ±105 hari). Barang lain = lokal/produksi sendiri.
- Selalu tutup dengan "Saran saya", supaya Iqbal tinggal bilang setuju atau pilih yang lain.

## Susunan laporan

1. **Kalimat pembuka** (jadi banner HP): kabar terpenting dalam bahasa biasa. Boleh gabung 1 kabar baik + 1 masalah utama.
2. **Yang perlu keputusanmu** (maks 4 kendala, paling mendesak dulu), masing-masing dengan pola di atas.
3. **Kabar baik** (1–2 baris): yang sudah beres, supaya tim juga dihargai.
4. **Hal kecil** (maks 3 baris, tanpa opsi): hal yang cukup diingatkan saja.
5. **Ingat tanggal** (1 baris): tenggat rutin terdekat.
6. Penutup: "Detail: Master Data › Pusat agen".

Urutan prioritas kendala:
1. Uang (kas tertahan, akun minus, pembayaran yang tertunda)
2. Barang laris yang akan/sudah habis (pelanggan batal beli)
3. Keputusan yang tertunda lama (pengajuan, persetujuan)
4. Laporan keuangan/tutup buku
5. Masalah sistem (hanya bila berdampak ke kerja tim)

## Panjang

- Pesan ke HP (PushNotification): versi ringkas. Kalimat pembuka, lalu tiap kendala 2 baris
  ("Masalah … → Saran: …"), maks 15 baris.
- Versi lengkap dengan semua opsi disimpan di gm_laporan.isi dan dikirim lewat SendUserMessage.

## Cek sebelum mengirim

- [ ] Orang yang tidak membuka aplikasi bisa paham tiap kendala?
- [ ] Tidak ada kode/istilah teknis tanpa nama/penjelasan?
- [ ] Tiap kendala punya 2–3 opsi dan satu "Saran saya"?
- [ ] Tiap opsi punya siapa + kapan?
- [ ] Angka sesuai data hari ini (bukan minggu lalu)?
- [ ] Tidak ada data pribadi staf?

## Contoh

```
1. UANG JUALAN ONLINE RP 433 JUTA MASIH TERTAHAN
Masalahnya: uang hasil jualan di Shopee dan Tokopedia belum dipindah ke rekening perusahaan.
Kenapa penting: Rp 269 juta di antaranya sudah lebih dari 2 minggu; kas perusahaan jadi terlihat kecil dan laporan Desember tidak bisa final.
Sudah berapa lama: terus naik sejak 21 Des (waktu itu Rp 304 juta).
Pilihan solusi:
  A. Tarik semuanya sekali, Senin 4 Jan pagi (admin marketplace), Accounting catat hari itu. Untung: cepat beres. Kurangnya: bisa menumpuk lagi.
  B. Jadwal tetap: 1 admin menarik tiap Senin & Kamis, Iqbal cek jam 10.00. Untung: tidak menumpuk. Kurangnya: perlu dipantau 2–3 minggu pertama.
  C. Minta Claude membuat pengingat otomatis ke admin bila uang tertahan lebih dari Rp 100 juta.
Saran saya: A minggu ini, lalu B mulai Kamis 7 Jan. (#58)
```
