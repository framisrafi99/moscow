/* =====================================================================
   PRODUK BARU (Kantor Packing › Produk & harga) - 24 Des 2026
   Sekali isi, produknya dibuat di Shopee, Tokopedia, dan Lazada lewat Edge Function produk-baru (sql/374). Selalu tersembunyi dulu; ditayangkan setelah diperiksa.
   Pertama dipilih: tanpa varian (satu barang) atau ada varian (beberapa warna/ukuran). Barang yang belum punya kode didaftarkan di sini juga (rpc produk_baru_gu, produk_varian_ubah).
   Kategori, merek, atribut, dan kurir disalin dari produk lama (produk contoh); contohnya disarankan otomatis dari jenis barang yang sama dan bisa diganti per toko.
   Foto dirapikan jadi persegi 1200 px di browser, lalu diteruskan ke toko; tidak disimpan di sistem.
   ===================================================================== */
(function () {
  var TOKO = [['shopee', 'Shopee', '#EE4D2D'], ['tiktok', 'Tokopedia', '#03AC0E'], ['lazada', 'Lazada', '#1A3FD6']], MAKS = 8, AK = 'background:var(--navy,#172434);color:#fff;border-color:var(--navy,#172434)';
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function fmt(n) { return Math.round(Number(n) || 0).toLocaleString('id-ID'); }
  function $(i) { return document.getElementById(i); }
  function np(p) { return TOKO.filter(function (t) { return t[0] === p; })[0][1]; }
  function titik(p) { return '<span aria-hidden="true" style="display:inline-block;width:9px;height:9px;border-radius:50%;margin-right:6px;background:' + TOKO.filter(function (t) { return t[0] === p; })[0][2] + '"></span>'; }
  function jam(w) { var d = new Date(Date.parse(w) + 8 * 3600e3).toISOString(); return d.slice(8, 10) + '/' + d.slice(5, 7) + ' ' + d.slice(11, 16); }
  function acak(a) { return a + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 12); }
  function besar(w) { return w.toLowerCase().replace(/(^|\s)\S/g, function (c) { return c.toUpperCase(); }); }
  function kosong() { return { token: acak('P'), jenis: '', sumber: 'ada', cari: '', pecah: [], brg: null, warnaBaru: '', contoh: {}, sama: true, info: null, isiAuto: {}, foto: [], nama: '', deskripsi: '', berat: '', p: '', l: '', t: '', namaVarian: 'Warna', varian: [], toko: { shopee: true, tiktok: true, lazada: true }, hasil: null }; }
  function brgKosong() { return { kat: '', nama: '', warna: '', hj: '', hpp: '', tanya: '', token: acak('B') }; }
  var A = { el: null, sb: null, d: null, F: kosong(), r: null, jalan: '', pesan: '', ok: '', B: {}, prod: null, seri: 0 };

  function siapData() {
    A.B = {}; ((A.r && A.r.barang) || []).forEach(function (b) { A.B[b.k] = b; });
    A.prod = { shopee: {}, tiktok: {}, lazada: {} }; A.d.baris.forEach(function (x) { x.l.forEach(function (y) { var o = A.prod[y.p][y.ip] = A.prod[y.p][y.ip] || { n: y.n, k: {}, sku: 0 }; o.k[x.k] = (o.k[x.k] || 0) + 1; o.sku++; }); });
  }
  function dijual(k) { return TOKO.filter(function (t) { return Object.keys(A.prod[t[0]]).some(function (i) { return A.prod[t[0]][i].k[k]; }); }).map(function (t) { return t[1]; }); }
  // Ketikan "M03", "m03 ochre", atau pilihan dari daftar -> kode dan warna.
  function kenali(t) { t = String(t || '').trim().toUpperCase().replace(/\s+/g, ' '); var k = t.split(' ')[0], b = A.B[k], w = t.slice(k.length + 1); return b && (!w || b.w.indexOf(w) > -1) ? { b: b, w: w } : null; }
  function ukuran(n) { var m = String(n).match(/\d+([.,]\d+)?\s?(ml|liter|kg|gr|gram|cm|mm|inch|pcs|meter|m)\b/i); return m ? m[0].replace(/\s+/g, '') : ''; }
  function namai() {   // nama pilihan otomatis: warna; ditambah ukuran kalau kodenya lebih dari satu. Yang sudah diketik sendiri tidak diubah.
    var F = A.F, K = {}; F.varian.forEach(function (v) { K[v.k] = 1; }); var banyak = Object.keys(K).length > 1;
    F.varian.forEach(function (v) { if (v.sendiri) return; var u = banyak || !v.w ? ukuran(A.B[v.k].n) : ''; v.nama = (besar(v.w) + (v.w && u ? ' ' : '') + (u || (v.w ? '' : A.B[v.k].n))).slice(0, 20).trim(); });
  }
  function tambah(k, w) { var F = A.F, b = A.B[k]; if (F.varian.length >= 30 || F.varian.some(function (v) { return v.k === k && v.w === w; })) return; F.varian.push({ k: k, w: w, nama: '', harga: +b.hj || '', stok: '', foto: 0 }); }

  // ---------- Produk contoh ----------
  function awalan(k) { return k.replace(/\d.*$/, ''); }
  function jenisProd(o) { return o.sku > 1 ? 'varian' : 'satu'; }
  // Disarankan: barang yang sama kalau sudah dijual, kalau tidak yang kodenya sejenis; diutamakan yang jenisnya sama (varian / tanpa varian) dan ada di semua toko.
  function sarankan() {
    var F = A.F; if (!F.varian.length) { F.contoh = {}; F.info = null; return; } var k0 = F.varian[0].k, a = awalan(k0), S = {};
    TOKO.forEach(function (t) { Object.keys(A.prod[t[0]]).forEach(function (i) { var o = A.prod[t[0]][i]; Object.keys(o.k).forEach(function (k) { if (awalan(k) !== a) return; var s = S[k] = S[k] || { n: 0, j: 0, p: {} }, c = s.p[t[0]], pas = jenisProd(o) === F.jenis; if (!c) s.n++; if (!c || (pas && !c.pas) || (pas === c.pas && o.k[k] > c.jml)) s.p[t[0]] = { i: i, pas: pas, jml: o.k[k] }; }); }); });
    var skor = function (k) { var s = S[k]; return s.n * 10 + TOKO.filter(function (t) { return s.p[t[0]] && s.p[t[0]].pas; }).length * 4 + (k === k0 ? 25 : 0); }, U = Object.keys(S).sort(function (x, y) { return skor(y) - skor(x) || (x < y ? 1 : -1); }), h = {};
    TOKO.forEach(function (t) { for (var n = 0; n < U.length && !h[t[0]]; n++) if (S[U[n]].p[t[0]]) h[t[0]] = S[U[n]].p[t[0]].i; });
    F.contoh = h; TOKO.forEach(function (t) { F.toko[t[0]] = !!h[t[0]]; }); bacaContoh();
  }
  function gantiContoh(p, i) {
    var F = A.F; F.contoh[p] = i; F.toko[p] = true;
    if (F.sama) { var K = Object.keys(A.prod[p][i].k); TOKO.forEach(function (t) { if (t[0] === p) return; var P = A.prod[t[0]], L = Object.keys(P).filter(function (x) { return K.some(function (k) { return P[x].k[k]; }); }).sort(function (x, y) { return (jenisProd(P[y]) === jenisProd(A.prod[p][i])) - (jenisProd(P[x]) === jenisProd(A.prod[p][i])); }); if (L[0]) { F.contoh[t[0]] = L[0]; F.toko[t[0]] = true; } }); }
    bacaContoh(); gambar();
  }
  // Kategori dibaca dari Tokopedia dulu karena namanya jelas; berat, ukuran, dan deskripsi hanya mengisi kotak yang belum diubah sendiri.
  async function bacaContoh() {
    var F = A.F, p = ['tiktok', 'shopee', 'lazada'].filter(function (q) { return F.contoh[q]; })[0], n = ++A.seri; F.info = null; if (!p) return; F.info = { muat: true };
    var r = await panggil({ aksi: 'contoh', platform: p, id_produk: F.contoh[p] }); if (n !== A.seri || F !== A.F) return;
    if (!r.ok) F.info = { galat: r.pesan }; else {
      F.info = { kategori: p === 'tiktok' ? r.kategori : '', merek: r.merek };
      [['berat', r.berat], ['p', Math.ceil(r.p)], ['l', Math.ceil(r.l)], ['t', Math.ceil(r.t)], ['deskripsi', String(r.deskripsi || '').slice(0, 3000)]].forEach(function (x) { if (x[1] && (!String(F[x[0]]).trim() || F[x[0]] === F.isiAuto[x[0]])) { F[x[0]] = x[1]; F.isiAuto[x[0]] = x[1]; } });
    }
    gambar();
  }

  // ---------- Barang ----------
  function pilih(t) {
    var F = A.F, o = kenali(t); A.pesan = ''; A.ok = ''; if (!o) { A.pesan = 'Kode "' + t + '" tidak ada di daftar. Pilih dari daftar yang muncul, atau tekan Barang baru.'; return gambar(); }
    F.cari = '';
    if (F.jenis === 'satu') { if (o.b.w.length && !o.w) { F.pecah = [o.b.k]; return gambar(); } F.varian = []; F.pecah = []; tambah(o.b.k, o.w); namai(); sarankan(); return gambar(); }
    if (o.b.w.length) { if (F.pecah.indexOf(o.b.k) < 0) F.pecah.push(o.b.k); if (o.w) tambah(o.b.k, o.w); } else tambah(o.b.k, '');
    ubahVarian(true);
  }
  function ubahVarian(paksa) { namai(); if (paksa || !Object.keys(A.F.contoh).length || !A.F.varian.length) sarankan(); gambar(); }
  function mirip(n) { var K = n.toLowerCase().split(/[^a-z0-9]+/).filter(function (x) { return x.length > 2; }); if (!K.length) return []; return Object.keys(A.B).map(function (k) { var t = A.B[k].n.toLowerCase(); return { b: A.B[k], s: K.filter(function (x) { return t.indexOf(x) > -1; }).length }; }).filter(function (x) { return x.s >= Math.min(2, K.length); }).sort(function (a, b) { return b.s - a.s; }).slice(0, 4).map(function (x) { return x.b; }); }
  async function segarBarang() { var r = await rpc('barang_barcode_daftar'), q = await rpc('kp_produk_baru_daftar'); if (!q.error) A.r = q.data; siapData(); return r.error || q.error; }
  async function rpc(n, a) { try { return await A.sb.rpc(n, a); } catch (e) { return { error: { message: 'Internet terputus.' } }; } }
  async function daftarkan() {
    var F = A.F, b = F.brg; if (A.jalan) return; A.jalan = 'Mendaftarkan kode barang…'; A.pesan = ''; A.ok = ''; gambar();
    var r = await rpc('produk_baru_gu', { p_kat: b.kat, p_nama: b.nama, p_warna: F.jenis === 'varian' ? b.warna : '', p_hj: String(b.hj), p_hpp: String(b.hpp || ''), p_staf: (A.r && A.r.saya) || 'Kantor Packing', p_yakin: !!b.tanya, p_token: b.token });
    if (r.error || !r.data.ok) { A.jalan = ''; if (r.data && r.data.tanya) b.tanya = r.data.pesan; else { b.tanya = ''; A.pesan = r.error ? 'Belum tersimpan: ' + r.error.message : r.data.pesan; } return gambar(); }
    var g = await segarBarang(); A.jalan = ''; var k = r.data.k || (Object.keys(A.B).filter(function (x) { return A.B[x].n.toLowerCase() === b.nama.trim().replace(/\s+/g, ' ').toLowerCase(); })[0]);
    if (g || !A.B[k]) { A.pesan = 'Kode sudah terdaftar, tapi daftarnya belum terbaca. Tekan Refresh aplikasi.'; return gambar(); }
    A.ok = 'Kode baru: ' + k + ' ' + A.B[k].n + '. Stoknya masih 0 dan bertambah saat barangnya diterima di gudang.'; F.sumber = 'ada'; F.brg = null;
    if (F.jenis === 'satu') { F.varian = []; tambah(k, ''); } else if (A.B[k].w.length) { if (F.pecah.indexOf(k) < 0) F.pecah.push(k); A.B[k].w.forEach(function (w) { tambah(k, w); }); } else tambah(k, '');
    ubahVarian(true);
  }
  async function warnaBaru(k) {
    var F = A.F, w = F.warnaBaru.trim(); if (!w || A.jalan) return; A.jalan = 'Mendaftarkan warna…'; A.pesan = ''; A.ok = ''; gambar();
    var r = await rpc('produk_varian_ubah', { p_kode: [k], p_aksi: 'tambah', p_warna: w, p_alasan: 'Warna baru dari formulir produk baru', p_staf: (A.r && A.r.saya) || 'Kantor Packing', p_token: acak('W') });
    if (r.error || !r.data.ok) { A.jalan = ''; A.pesan = r.error ? 'Belum tersimpan: ' + r.error.message : r.data.pesan; return gambar(); }
    await segarBarang(); A.jalan = ''; F.warnaBaru = ''; A.ok = r.data.pesan; var u = w.toUpperCase().replace(/-/g, ' ').replace(/\s+/g, ' ').trim(); if (A.B[k] && A.B[k].w.indexOf(u) > -1) { if (F.jenis === 'satu') F.varian = []; tambah(k, u); if (F.jenis === 'satu') F.pecah = []; } ubahVarian();
  }

  async function panggil(badan, f) {
    try { var z = await A.sb.functions.invoke(f || 'produk-baru', { body: badan }), d = z.data; if (!d) { try { d = await z.error.context.json(); } catch (e) { d = { ok: false, putus: true, pesan: 'Internet terputus.' }; } } return d; } catch (e) { return { ok: false, putus: true, pesan: 'Internet terputus.' }; }
  }
  // ---------- Foto ----------
  function b64(b) { return new Promise(function (ok, x) { var r = new FileReader(); r.onload = function () { ok(String(r.result)); }; r.onerror = x; r.readAsDataURL(b); }); }
  async function olahFoto(f) {
    var g = await createImageBitmap(f, { imageOrientation: 'from-image' }), S = 1200, c = document.createElement('canvas'); c.width = c.height = S; var x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, S, S);
    if (Math.min(g.width, g.height) < 330) throw new Error('fotonya terlalu kecil');
    var s = Math.min(S / g.width, S / g.height); x.imageSmoothingQuality = 'high'; x.drawImage(g, (S - g.width * s) / 2, (S - g.height * s) / 2, g.width * s, g.height * s);
    for (var q = .9; ; q -= .12) { var b = await new Promise(function (ok) { c.toBlob(ok, 'image/jpeg', q); }); if (b.size < 900000 || q < .4) return b64(b); }
  }
  async function tambahFoto(L) {
    var g = []; A.ok = ''; for (var i = 0; i < L.length && A.F.foto.length < MAKS; i++) { try { A.F.foto.push(await olahFoto(L[i])); } catch (e) { g.push(L[i].name + ' (' + (/kecil/.test(e.message) ? e.message : 'bukan foto yang bisa dibaca') + ')'); } }
    A.pesan = g.length ? 'Foto tidak dipakai: ' + g.join(', ') : ''; gambar();
  }
  function geser(i, ke) { var F = A.F, x = F.foto.splice(i, 1)[0]; if (ke >= 0) F.foto.splice(ke, 0, x); F.varian.forEach(function (v) { var n = v.foto - 1; if (n < 0) return; if (n === i) n = ke; else { if (n > i) n--; if (ke >= 0 && n >= ke) n++; } v.foto = n + 1; }); gambar(); }

  // ---------- Periksa ----------
  function periksa() {
    var F = A.F, G = [], V = F.varian, vr = F.jenis === 'varian', T = TOKO.filter(function (t) { return F.toko[t[0]] && F.contoh[t[0]]; }), nm = F.nama.trim().replace(/\s+/g, ' '), ds = F.deskripsi.trim(), nv = {}, nf = V.filter(function (v) { return v.foto; }).length;
    if (!V.length) G.push('Pilih barangnya.'); else if (vr && V.length < 2) G.push('Produk varian butuh minimal 2 pilihan. Kalau hanya 1, pilih Tanpa varian.');
    V.forEach(function (v) {
      var b = vr ? (v.nama || v.k + ' ' + v.w) + ': ' : '', h = +A.B[v.k].hpp || 0; if (!(+v.harga >= 100)) G.push(b + 'isi harga.'); else if (h && +v.harga < h) G.push(b + 'harga di bawah HPP ' + fmt(h) + '.'); if (!(+v.stok >= 1)) G.push(b + 'isi stok, minimal 1.');
      if (vr) { var n = v.nama.trim().toLowerCase(); if (!n || n.length > 20) G.push('Nama pilihan ' + v.k + ' ' + v.w + ' harus 1 sampai 20 huruf.'); else if (nv[n]) G.push('Nama pilihan "' + v.nama + '" kembar.'); nv[n] = 1; }
    });
    if (V.length && !T.length) G.push('Pilih produk contoh dan tokonya.');
    if (!F.foto.length) G.push('Tambahkan foto, minimal 1.'); else if (vr && nf && nf < V.length) G.push('Foto tiap varian: isi untuk semua, atau kosongkan semua.');
    if (nm.length < 25) G.push('Nama produk minimal 25 huruf, sekarang ' + nm.length + '.');
    if (ds.length < 20) G.push('Isi deskripsi.'); else if (ds.length > 3000) G.push('Deskripsi paling panjang 3.000 huruf.'); else if (F.deskripsi === F.isiAuto.deskripsi && !V.some(function (v) { return dijual(v.k).length; })) G.push('Deskripsi masih salinan produk contoh, sesuaikan dulu.');
    if (!(+F.berat >= 1) || !(+F.p >= 1) || !(+F.l >= 1) || !(+F.t >= 1)) G.push('Isi berat dan ukuran paket.');
    return { G: G, T: T };
  }
  function isiKirim() { var F = A.F, vr = F.jenis === 'varian'; return { nama: F.nama, deskripsi: F.deskripsi, berat: +F.berat, p: +F.p, l: +F.l, t: +F.t, namaVarian: F.namaVarian, varian: F.varian.map(function (v) { return { nama: vr ? v.nama.trim() : '', kode: v.k, warna: v.w, harga: +v.harga, stok: +v.stok, foto: vr ? v.foto : 0 }; }) }; }
  async function kirim() {
    var F = A.F, q = periksa(); if (A.jalan || q.G.length) return; F.hasil = F.hasil || {}; A.ok = ''; A.pesan = ''; var foto = F.foto.map(function (x) { return x.slice(x.indexOf(',') + 1); }), isi = isiKirim();
    for (var i = 0; i < q.T.length; i++) { var p = q.T[i][0], h = F.hasil[p]; if (h && /sembunyi|tayang|periksa/.test(h.hasil)) continue; A.jalan = 'Membuat produk di ' + np(p) + '… Jangan ditutup dulu.'; gambar();
      var r = await panggil({ aksi: 'kirim', platform: p, token: F.token, contoh: F.contoh[p], isi: isi, foto: foto });
      F.hasil[p] = r.ok ? { hasil: r.hasil === 'sudah' ? 'sembunyi' : r.hasil, pesan: r.pesan } : { hasil: r.putus ? 'periksa' : 'gagal', pesan: r.pesan + (r.putus ? ' Muat ulang daftar di bawah sebelum mengulang.' : '') }; }
    A.jalan = ''; await muat(); if (A.el) A.el.scrollIntoView({ block: 'start' });
  }
  async function tayang(token, L) {
    if (A.jalan) return; var g = []; for (var i = 0; i < L.length; i++) { A.jalan = 'Menayangkan di ' + np(L[i]) + '…'; gambar(); var r = await panggil({ aksi: 'tayang', platform: L[i], token: token }); if (!r.ok) g.push(np(L[i]) + ': ' + r.pesan); else if (A.F.token === token && A.F.hasil) A.F.hasil[L[i]] = { hasil: 'tayang' }; }
    A.jalan = ''; A.pesan = g.length ? 'Belum tayang. ' + g.join(' ') + ' Bisa ditayangkan dari Seller Center.' : ''; await muat();
  }
  // Sembunyikan yang sudah tayang, atau hapus yang masih tersembunyi (Edge Function produk-batal). Hanya produk yang dibuat dari formulir ini.
  async function batalkan(aksi, token, L) {
    if (A.jalan) return; var g = [], n = 0; A.pesan = ''; A.ok = '';
    for (var i = 0; i < L.length; i++) { A.jalan = (aksi === 'hapus' ? 'Menghapus dari ' : 'Menyembunyikan di ') + np(L[i]) + '…'; gambar(); var r = await panggil({ aksi: aksi, platform: L[i], token: token }, 'produk-batal'); if (!r.ok) g.push(np(L[i]) + ': ' + r.pesan); else { n++; if (A.F.token === token && A.F.hasil) { if (aksi === 'hapus') delete A.F.hasil[L[i]]; else A.F.hasil[L[i]] = { hasil: 'sembunyi' }; } } }
    if (A.F.token === token && A.F.hasil && !Object.keys(A.F.hasil).some(function (p) { return /sembunyi|tayang|periksa/.test(A.F.hasil[p].hasil); })) { A.F.hasil = null; A.F.token = acak('P'); }   // isian tetap ada, bisa dibuat lagi dari awal
    A.jalan = ''; if (n) A.ok = aksi === 'hapus' ? 'Sudah dihapus dari ' + n + ' toko.' : 'Sudah disembunyikan di ' + n + ' toko.'; if (g.length) A.pesan = (aksi === 'hapus' ? 'Belum terhapus. ' : 'Belum tersembunyi. ') + g.join(' ') + ' Bisa juga dari Seller Center.'; await muat();
  }
  async function batalKode(k) {
    if (A.jalan) return; A.jalan = 'Membatalkan kode ' + k + '…'; A.pesan = ''; A.ok = ''; gambar(); var r = await rpc('kp_kode_baru_batal', { p_kode: k }); A.jalan = '';
    if (r.error || !r.data.ok) { A.pesan = r.error ? 'Belum dibatalkan: ' + r.error.message : r.data.pesan; return gambar(); }
    var F = A.F; if (F.varian.some(function (v) { return v.k === k; })) { F.varian = F.varian.filter(function (v) { return v.k !== k; }); F.contoh = {}; F.info = null; } F.pecah = F.pecah.filter(function (x) { return x !== k; }); A.ok = r.data.pesan; await muat();
  }
  async function muat() { var r = await rpc('kp_produk_baru_daftar'); if (r.error) A.pesan = 'Daftar gagal dimuat: ' + r.error.message; else { A.r = r.data; siapData(); } gambar(); }

  // ---------- Tampilan ----------
  var ARTI = { sembunyi: ['Sudah dibuat, masih tersembunyi', '#8a4b00'], tayang: ['Sudah tayang', '#1c7a41'], gagal: ['Belum dibuat', 'var(--merah)'], periksa: ['Perlu dicek di Seller Center', 'var(--merah)'], proses: ['Sedang dibuat', 'var(--abu)'], dihapus: ['Sudah dihapus dari toko', 'var(--abu)'] };
  function hasilToko(H) { return TOKO.filter(function (t) { return H[t[0]]; }).map(function (t) { var h = H[t[0]], a = ARTI[h.hasil] || [h.hasil, 'var(--abu)']; return '<div style="padding:6px 0">' + titik(t[0]) + t[1] + ': <b style="color:' + a[1] + '">' + esc(a[0]) + '</b>' + (h.pesan ? '<small style="display:block;color:var(--abu);overflow-wrap:anywhere">' + esc(h.pesan) + '</small>' : '') + '</div>'; }).join(''); }
  function tayangDi(H) { return TOKO.map(function (t) { return t[0]; }).filter(function (p) { return H[p] && H[p].hasil === 'tayang'; }); }
  function tbBatal(token, H, mati) { var S = siapTayang(H), T = tayangDi(H), b = function (a, L, t) { return L.length ? '<button type="button" class="tbl" data-kb-batal="' + a + '" data-t="' + esc(token) + '" data-l="' + L.join() + '"' + mati + '>' + t + '</button>' : ''; }; return b('sembunyi', T, 'Sembunyikan lagi') + b('hapus', S, 'Hapus dari ' + S.length + ' toko'); }
  function siapTayang(H) { return TOKO.map(function (t) { return t[0]; }).filter(function (p) { return H[p] && H[p].hasil === 'sembunyi'; }); }
  function langkah(n, j, k, isi) { return '<section style="border-top:1px solid var(--garis);padding:18px 0"><h4 style="margin:0 0 2px;font-size:16px">' + n + '. ' + j + '</h4>' + (k ? '<p class="sb" style="margin:0 0 10px">' + k + '</p>' : '') + isi + '</section>'; }
  function besarPilih(nama, nilai, L, mati) { return '<div role="group" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(230px,1fr));gap:10px">' + L.map(function (x) { var on = nilai === x[0]; return '<button type="button" data-kb-' + nama + '="' + x[0] + '" aria-pressed="' + on + '"' + mati + ' style="font:inherit;color:inherit;text-align:left;cursor:pointer;background:' + (on ? 'var(--latar2,#f0f5fb)' : 'var(--kartu,#fff)') + ';border:' + (on ? '2px solid var(--navy,#172434);padding:13px 15px' : '1px solid var(--garis);padding:14px 16px') + ';border-radius:14px"><b style="display:block;font-size:16px">' + x[1] + '</b><span class="sb">' + x[2] + '</span></button>'; }).join('') + '</div>'; }
  function kotak(k, n, v, a, w, mati) { return '<label style="flex:1 1 ' + w + 'px;min-width:0">' + n + '<input class="isian" data-kb="' + k + '" ' + a + ' value="' + esc(v) + '" style="margin:4px 0 0"' + mati + '></label>'; }
  function ket(k) { var b = A.B[k], j = dijual(k); return 'HPP ' + (b.hpp ? fmt(b.hpp) : 'belum ada') + ' · harga Master Data ' + fmt(b.hj) + (j.length ? '<b style="color:#b45309"> · sudah dijual di ' + j.join(', ') + ', pastikan memang mau dibuat lagi</b>' : ''); }
  function formBarang(mati) {
    var F = A.F, b = F.brg = F.brg || brgKosong(), M = b.nama.trim().length > 3 ? mirip(b.nama) : [], kd = ((A.r.kat || []).filter(function (x) { return x.kat === b.kat; })[0] || {}).kode;
    if (!A.r.daftarkan) return '<div class="msg tunggu">Akun ini tidak bisa mendaftarkan kode barang. Minta Gudang Utama atau manajemen.</div>';
    return '<div style="display:grid;gap:10px;max-width:640px"><label>Kategori<select class="isian" data-kb="brg.kat" style="margin:4px 0 0"' + mati + '><option value="">Pilih kategori</option>' + (A.r.kat || []).map(function (x) { return '<option value="' + esc(x.kat) + '"' + (x.kat === b.kat ? ' selected' : '') + '>' + esc(x.kat.replace(/^Produk /, '')) + '</option>'; }).join('') + '</select></label>' +
      '<label>Nama barang di sistem kita<input class="isian" data-kb="brg.nama" maxlength="120" value="' + esc(b.nama) + '" placeholder="Singkat saja, contoh: Lem kain 50ml" style="margin:4px 0 0"' + mati + '></label><div id="kbMiripNama">' + miripHtml(M) + '</div>' +
      (F.jenis === 'varian' ? '<label>Warna, pisahkan dengan koma<input class="isian" data-kb="brg.warna" value="' + esc(b.warna) + '" placeholder="Merah, Biru, Hitam" style="margin:4px 0 0"' + mati + '></label><small class="sb">Untuk pilihan ukuran, kosongkan warnanya dan daftarkan tiap ukuran sebagai kode sendiri.</small>' : '') +
      '<div style="display:flex;gap:10px;flex-wrap:wrap">' + kotak('brg.hj', 'Harga jual (Rp)', b.hj ? fmt(b.hj) : '', 'inputmode="numeric" data-angka="1"', 150, mati) + kotak('brg.hpp', 'HPP / harga beli (Rp)', b.hpp ? fmt(b.hpp) : '', 'inputmode="numeric" data-angka="1" placeholder="Boleh kosong"', 150, mati) + '</div>' +
      (b.tanya ? '<div class="msg tunggu">' + esc(b.tanya) + ' Tekan sekali lagi kalau sudah benar.</div>' : '') + '<div><button type="button" class="tbl pri" id="kbDaftar"' + mati + '>' + (b.tanya ? 'Tetap daftarkan' : 'Daftarkan') + '<span id="kbKode">' + (kd ? ' sebagai ' + esc(kd) : '') + '</span></button></div></div>';
  }
  function miripHtml(M) { return M.length ? '<div class="msg tunggu" style="margin:0"><b>Mungkin sudah ada kodenya:</b>' + M.map(function (x) { return '<div style="margin-top:6px"><button type="button" class="tbl" style="padding:5px 10px" data-kb-ambil="' + esc(x.k) + '">Pakai ' + esc(x.k) + '</button> ' + esc(x.n) + '</div>'; }).join('') + '</div>' : ''; }
  function warnaHtml(k, mati) {
    var F = A.F, b = A.B[k], satu = F.jenis === 'satu', ada = function (w) { return F.varian.some(function (v) { return v.k === k && v.w === w; }); }, n = b.w.filter(ada).length;
    return '<div style="border:1px solid var(--garis);border-radius:14px;padding:12px 14px;margin-top:10px"><div style="display:flex;gap:8px;justify-content:space-between;align-items:center;flex-wrap:wrap"><b>' + esc(k + ' ' + b.n) + '</b><span>' + (satu ? '' : '<button type="button" class="tbl" style="padding:5px 10px" data-kb-semua="' + esc(k) + '"' + mati + '>' + (n === b.w.length ? 'Lepas semua' : 'Pilih semua') + '</button> ') + '<button type="button" class="tbl" style="padding:5px 10px" data-kb-tutup="' + esc(k) + '"' + mati + '>Hapus</button></span></div><p class="sb" style="margin:4px 0 8px">' + (satu ? 'Barang ini punya beberapa warna. Pilih satu.' : 'Tekan warna yang mau dijual. Terpilih ' + n + ' dari ' + b.w.length + '.') + '</p><div style="display:flex;gap:6px;flex-wrap:wrap">' + b.w.map(function (w) { var on = ada(w); return '<button type="button" class="tbl" style="padding:6px 11px' + (on ? ';' + AK : '') + '" aria-pressed="' + on + '" data-kb-warna="' + esc(k + '|' + w) + '"' + mati + '>' + esc(besar(w)) + '</button>'; }).join('') + '</div>' +
      (A.r.daftarkan ? '<details style="margin-top:10px"' + (F.warnaBaru ? ' open' : '') + '><summary class="sb" style="cursor:pointer">Warnanya belum ada?</summary><div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px"><input class="isian" data-kb="warnaBaru" value="' + esc(F.warnaBaru) + '" placeholder="Nama warna baru" aria-label="Nama warna baru" style="flex:1 1 160px;max-width:260px;margin:0"' + mati + '><button type="button" class="tbl" data-kb-warnabaru="' + esc(k) + '"' + mati + '>Daftarkan warna</button></div></details>' : '') + '</div>';
  }
  function langkahBarang(mati) {
    var F = A.F, satu = F.jenis === 'satu', v = F.varian[0], h = '';
    if (!(satu && v)) h += '<div role="group" style="display:flex;gap:8px;flex-wrap:wrap;margin:0 0 12px">' + [['ada', 'Sudah ada kodenya'], ['baru', 'Barang baru, belum ada kode']].map(function (x) { var on = F.sumber === x[0]; return '<button type="button" class="tbl" data-kb-sumber="' + x[0] + '" aria-pressed="' + on + '"' + (on ? ' style="' + AK + '"' : '') + mati + '>' + x[1] + '</button>'; }).join('') + '</div>' +
      (F.sumber === 'baru' ? formBarang(mati) : '<div style="display:flex;gap:8px;flex-wrap:wrap"><input class="isian" list="kbBarang" data-kb="cari" value="' + esc(F.cari) + '" placeholder="Ketik kode atau nama barang" aria-label="Kode barang" style="flex:1 1 240px;max-width:420px;margin:0"' + mati + '><button type="button" class="tbl" id="kbPilih"' + mati + '>' + (satu ? 'Pilih' : 'Tambah') + '</button></div>' + F.pecah.map(function (k) { return A.B[k] ? warnaHtml(k, mati) : ''; }).join(''));
    if (satu && v) h += '<div style="border:1px solid var(--garis);border-radius:14px;padding:12px 14px"><div style="display:flex;gap:8px;justify-content:space-between;align-items:center"><b>' + esc((v.k + ' ' + A.B[v.k].n + ' ' + besar(v.w)).trim()) + '</b><button type="button" class="tbl" style="padding:5px 10px" id="kbGanti"' + mati + '>Ganti</button></div><small class="sb">' + ket(v.k) + '</small><div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:10px;max-width:420px">' + kotak('v0.harga', 'Harga (Rp)', v.harga ? fmt(v.harga) : '', 'inputmode="numeric" data-angka="1"', 140, mati) + kotak('v0.stok', 'Stok', v.stok ? fmt(v.stok) : '', 'inputmode="numeric" data-angka="1"', 100, mati) + '</div></div>';
    if (!satu && F.varian.length) { var K = {}; F.varian.forEach(function (x) { K[x.k] = 1; });
      h += '<div style="margin-top:16px"><div style="display:flex;gap:10px;flex-wrap:wrap;align-items:flex-end;justify-content:space-between">' + '<label style="flex:0 1 220px">Pembeli memilih berdasarkan<input class="isian" data-kb="namaVarian" maxlength="14" value="' + esc(F.namaVarian) + '" placeholder="Warna / Ukuran" style="margin:4px 0 0"' + mati + '></label>' + (F.varian.length > 1 ? '<button type="button" class="tbl" id="kbSama"' + mati + '>Samakan harga dan stok dengan baris pertama</button>' : '') + '</div>' +
        Object.keys(K).map(function (k) { return '<small class="sb" style="display:block;margin-top:8px">' + esc(k) + ': ' + ket(k) + '</small>'; }).join('') + '<div style="overflow-x:auto;margin-top:8px"><table class="tabel" style="min-width:560px"><thead><tr><th>Barang</th><th>Nama yang dibaca pembeli</th><th>Harga (Rp)</th><th>Stok</th><th></th></tr></thead><tbody>' + F.varian.map(function (x, i) { var f = function (n, a, l) { return '<input class="isian" data-kb="v' + i + '.' + n + '" ' + a + ' aria-label="' + l + ' ' + esc(x.k + ' ' + x.w) + '" value="' + esc(n === 'nama' ? x.nama : x[n] ? fmt(x[n]) : '') + '" style="margin:0;min-width:' + (n === 'nama' ? 150 : 90) + 'px"' + mati + '>'; }; return '<tr><td><b>' + esc(x.k) + '</b> ' + esc(besar(x.w) || A.B[x.k].n) + '</td><td>' + f('nama', 'maxlength="20"', 'Nama') + '</td><td>' + f('harga', 'inputmode="numeric" data-angka="1"', 'Harga') + '</td><td>' + f('stok', 'inputmode="numeric" data-angka="1"', 'Stok') + '</td><td><button type="button" class="tbl" style="padding:5px 10px" data-kb-hapus="' + i + '"' + mati + ' aria-label="Hapus ' + esc(x.nama) + '">Hapus</button></td></tr>'; }).join('') + '</tbody></table></div></div>'; }
    return langkah(2, satu ? 'Barang, harga, dan stok' : 'Pilihan, harga, dan stok', satu ? '' : 'Pilih kode barangnya, lalu warnanya. Untuk pilihan ukuran, tambah beberapa kode, contoh M02 dan M03.', h);
  }
  function langkahContoh(mati) {
    var F = A.F, I = F.info || {}, op = function (p) { var P = A.prod[p], G = { varian: [], satu: [] }; Object.keys(P).forEach(function (i) { G[jenisProd(P[i])].push(i); }); var o = function (j, n) { return '<optgroup label="' + n + ' (' + G[j].length + ')">' + G[j].sort(function (a, b) { var x = Object.keys(P[a].k)[0], y = Object.keys(P[b].k)[0]; return x < y ? -1 : x > y ? 1 : 0; }).map(function (i) { var K = Object.keys(P[i].k); return '<option value="' + i + '"' + (F.contoh[p] === i ? ' selected' : '') + '>' + esc(K.slice(0, 2).join(', ') + (K.length > 2 ? ', …' : '') + ' · ' + P[i].n.slice(0, 70)) + '</option>'; }).join('') + '</optgroup>'; }; return F.jenis === 'varian' ? o('varian', 'ADA VARIAN') + o('satu', 'TANPA VARIAN') : o('satu', 'TANPA VARIAN') + o('varian', 'ADA VARIAN'); };
    return langkah(3, 'Contoh kategori dan toko', 'Kategori, merek, dan kurir disalin dari produk lama di bawah. Sudah dipilihkan yang sejenis; ganti kalau kurang cocok.', (I.muat ? '<p class="sb" style="margin:0 0 8px">Membaca kategorinya…</p>' : I.galat ? '<div class="msg bad">Produk contoh tidak terbaca: ' + esc(I.galat) + '</div>' : I.merek ? '<p style="margin:0 0 8px">' + (I.kategori ? 'Kategori: <b>' + esc(I.kategori) + '</b> · ' : '') + 'Merek: <b>' + esc(I.merek) + '</b></p>' : '') +
      TOKO.map(function (t) { var i = F.contoh[t[0]]; return '<div style="display:flex;gap:10px;align-items:center;padding:7px 0;flex-wrap:wrap"><label style="display:flex;gap:8px;align-items:center;flex:0 0 130px;font-weight:700"><input type="checkbox" data-kb-toko="' + t[0] + '"' + (F.toko[t[0]] && i ? ' checked' : '') + (i ? '' : ' disabled') + mati + '>' + titik(t[0]) + t[1] + '</label><select class="isian" data-kb-contoh="' + t[0] + '" aria-label="Produk contoh ' + t[1] + '" style="flex:1 1 260px;min-width:0;margin:0"' + mati + '>' + (i ? '' : '<option value="">Pilih produk contoh</option>') + op(t[0]) + '</select></div>'; }).join('') +
      '<label style="display:flex;gap:8px;align-items:center;margin-top:6px"><input type="checkbox" id="kbSamaToko"' + (F.sama ? ' checked' : '') + mati + '> Kalau satu toko diganti, toko lain ikut barang yang sama</label>');
  }
  function langkahFoto(mati) {
    var F = A.F; return langkah(4, 'Foto', 'Paling banyak ' + MAKS + '. Foto pertama jadi foto utama. Foto yang tidak persegi diberi tepi putih.', '<div style="display:flex;gap:10px;flex-wrap:wrap">' + F.foto.map(function (x, i) { return '<div style="width:150px"><img src="' + x + '" alt="Foto ' + (i + 1) + '" style="width:150px;height:150px;object-fit:cover;border:1px solid var(--garis);border-radius:10px;display:block"><small style="display:block;text-align:center;margin:3px 0">' + (i ? 'Foto ' + (i + 1) : '<b>Foto 1, utama</b>') + '</small><div style="display:flex;gap:4px;justify-content:center">' + (i ? '<button type="button" class="tbl" style="padding:4px 8px" data-kb-depan="' + i + '"' + mati + '>Utamakan</button>' : '') + '<button type="button" class="tbl" style="padding:4px 8px" data-kb-buang="' + i + '"' + mati + ' aria-label="Hapus foto ' + (i + 1) + '">Hapus</button></div></div>'; }).join('') + '</div>' + (F.foto.length < MAKS ? '<label class="tbl" style="display:inline-flex;align-items:center;margin-top:10px;cursor:pointer">Tambah foto<input type="file" id="kbFoto" accept="image/*" multiple style="position:absolute;opacity:0;width:1px;height:1px"' + mati + '></label>' : '') +
      (F.jenis === 'varian' && F.foto.length && F.varian.length > 1 ? '<div style="margin-top:14px"><b>Foto tiap varian</b><p class="sb" style="margin:0 0 8px">Boleh dikosongkan semua.</p><div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:8px">' + F.varian.map(function (v, i) { return '<label style="display:flex;gap:8px;align-items:center"><span style="flex:1;min-width:0;overflow-wrap:anywhere">' + esc(v.nama || v.k) + '</span><select class="isian" data-kb="v' + i + '.foto" style="width:96px;margin:0"' + mati + '><option value="0">–</option>' + F.foto.map(function (_, n) { return '<option value="' + (n + 1) + '"' + (v.foto === n + 1 ? ' selected' : '') + '>Foto ' + (n + 1) + '</option>'; }).join('') + '</select></label>'; }).join('') + '</div></div>' : ''));
  }
  function gambar() {
    if (!A.el || !A.el.isConnected) return; var F = A.F, mati = A.jalan ? ' disabled' : '', ae = document.activeElement, aw = ae && ae.getAttribute && ae.getAttribute('data-kb'), ps = null; try { ps = aw ? ae.selectionStart : null; } catch (e) { }
    var h = (A.pesan ? '<div class="msg bad" role="alert">' + esc(A.pesan) + '</div>' : '') + (A.ok ? '<div class="msg ok" role="status">' + esc(A.ok) + '</div>' : '') + (A.jalan ? '<div class="msg tunggu" role="status"><b>' + esc(A.jalan) + '</b></div>' : '');
    if (!A.r) { A.el.innerHTML = h || '<div class="ksg">Memuat daftar barang…</div>'; return; }
    if (!A.r.boleh) { A.el.innerHTML = h + '<div class="ksg">Produk baru belum dibuka untuk akun ini.</div>'; return; }
    var jadi = F.hasil && Object.keys(F.hasil).some(function (p) { return /sembunyi|tayang|periksa/.test(F.hasil[p].hasil); });
    if (F.hasil) { var S = siapTayang(F.hasil), gg = Object.keys(F.hasil).filter(function (p) { return F.hasil[p].hasil === 'gagal'; });
      h += '<div style="border:2px solid var(--navy,#172434);border-radius:14px;padding:14px 16px;margin:0 0 14px"><b>' + esc(F.nama.trim()) + '</b>' + hasilToko(F.hasil) + (S.length ? '<p class="sb" style="margin:6px 0 10px">Kabari manajemen untuk memeriksanya di Seller Center: foto, harga, dan kategori. Pembeli belum bisa melihatnya.</p>' : '') + '<div style="display:flex;gap:8px;flex-wrap:wrap">' + (S.length ? '<button type="button" class="tbl" data-kb-tayang="' + esc(F.token) + '" data-l="' + S.join() + '"' + mati + '>Tayangkan di ' + S.length + ' toko</button>' : '') + tbBatal(F.token, F.hasil, mati) + (jadi ? '<button type="button" class="tbl pri" id="kbBaru"' + mati + '>Buat produk lain</button>' : '') + '</div>' + (gg.length ? '<p class="sb" style="margin:10px 0 0">Toko yang belum dibuat bisa diulang: perbaiki isiannya, lalu tekan tombol paling bawah.</p>' : '') + '</div>'; }
    h += '<datalist id="kbBarang">' + Object.keys(A.B).map(function (k) { var b = A.B[k]; return '<option value="' + esc(k) + '">' + esc(b.n + (b.w.length ? ' (' + b.w.length + ' warna)' : '')) + '</option>'; }).join('') + '</datalist>' +
      langkah(1, 'Jenis produk', '', besarPilih('jenis', F.jenis, [['satu', 'Tanpa varian', 'Satu barang, satu harga. Contoh: lem, spray gun.'], ['varian', 'Ada varian', 'Beberapa warna atau ukuran dalam satu produk. Contoh: cat 60ml banyak warna.']], mati || (jadi ? ' disabled' : '')));
    if (F.jenis) h += langkahBarang(mati);
    if (F.jenis && F.varian.length) h += langkahContoh(mati) + langkahFoto(mati) +
      langkah(5, 'Nama dan deskripsi', 'Yang dibaca pembeli, sama di semua toko. Deskripsi awalnya salinan produk contoh, jadi <b>sesuaikan dulu</b>.', '<label style="font-weight:600">Nama produk<input class="isian" data-kb="nama" maxlength="255" value="' + esc(F.nama) + '" style="margin:4px 0 2px"' + mati + '></label><small id="kbNNama" class="sb"></small><label style="font-weight:600;display:block;margin-top:10px">Deskripsi<textarea class="isian" data-kb="deskripsi" rows="9" maxlength="3000" style="margin:4px 0 2px;font-weight:400"' + mati + '>' + esc(F.deskripsi) + '</textarea></label><small id="kbNDes" class="sb"></small>') +
      langkah(6, 'Berat dan ukuran paket', 'Setelah dibungkus.', '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(120px,1fr));gap:10px">' + [['berat', 'Berat (gram)'], ['p', 'Panjang (cm)'], ['l', 'Lebar (cm)'], ['t', 'Tinggi (cm)']].map(function (x) { return kotak(x[0], x[1], F[x[0]], 'inputmode="numeric" data-angka="1"', 100, mati); }).join('') + '</div>') +
      '<div style="border-top:1px solid var(--garis);padding:18px 0"><div id="kbCek"></div><button type="button" class="tbl pri" id="kbKirim" disabled></button><p class="sb" style="margin:8px 0 0">Produk dibuat tersembunyi dulu. Stok dikirim sekali ini saja; setelah itu hubungkan produknya di Master Online supaya stoknya ikut diatur.</p></div>';
    if (A.r.daftar.length) h += '<section style="border-top:1px solid var(--garis);padding:16px 0"><h4 style="margin:0 0 8px;font-size:16px">Yang sudah pernah dibuat</h4>' + A.r.daftar.map(function (x) { var S = siapTayang(x.toko); return '<div style="padding:10px 0;border-top:1px solid var(--garis)"><b>' + esc(x.nama) + '</b><small style="display:block;color:var(--abu)">' + jam(x.w) + ' · ' + esc(x.oleh || '') + '</small>' + hasilToko(x.toko) + (x.token === F.token && F.hasil ? '' : '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:4px">') + (S.length && !(x.token === F.token && F.hasil) ? '<button type="button" class="tbl" data-kb-tayang="' + esc(x.token) + '" data-l="' + S.join() + '"' + mati + '>Tayangkan di ' + S.length + ' toko</button>' : '') + (x.token === F.token && F.hasil ? '' : tbBatal(x.token, x.toko, mati) + '</div>') + '</div>'; }).join('') + '</section>';
    if ((A.r.kodeBaru || []).length && A.r.daftarkan) h += '<section style="border-top:1px solid var(--garis);padding:16px 0"><h4 style="margin:0 0 2px;font-size:16px">Kode barang yang baru didaftarkan</h4><p class="sb" style="margin:0 0 6px">7 hari terakhir. Bisa dibatalkan selama kodenya belum pernah dipakai.</p>' + A.r.kodeBaru.map(function (x) { return '<div style="display:flex;gap:10px;align-items:center;justify-content:space-between;padding:8px 0;border-top:1px solid var(--garis)"><span><b>' + esc(x.k) + '</b> ' + esc(x.n) + '<small style="display:block;color:var(--abu)">' + jam(x.w) + ' · ' + esc(x.oleh || '') + '</small></span><button type="button" class="tbl" data-kb-kodebatal="' + esc(x.k) + '"' + mati + '>Batalkan kode</button></div>'; }).join('') + '</section>';
    A.el.innerHTML = h; pasang(); ringkas(); if (aw) { var e = A.el.querySelector('[data-kb="' + aw + '"]'); if (e) { e.focus(); try { if (ps != null) e.setSelectionRange(ps, ps); } catch (x) { } } }
  }
  function ringkas() {
    var F = A.F, b = $('kbKirim'); if (!b) return; var q = periksa(), c = $('kbCek'), n = q.T.filter(function (t) { var h = F.hasil && F.hasil[t[0]]; return !(h && /sembunyi|tayang|periksa/.test(h.hasil)); });
    $('kbNNama').textContent = F.nama.trim().length + ' huruf, minimal 25'; $('kbNDes').textContent = fmt(F.deskripsi.trim().length) + ' dari 3.000 huruf';
    c.innerHTML = q.G.length ? '<p style="margin:0 0 4px"><b>Yang masih perlu diisi:</b></p><ul style="margin:0 0 12px;padding-left:20px">' + q.G.slice(0, 6).map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + (q.G.length > 6 ? '<li>dan ' + (q.G.length - 6) + ' lagi</li>' : '') + '</ul>' : '';
    b.disabled = !!(A.jalan || q.G.length || !n.length); b.textContent = n.length ? 'Buat di ' + n.map(function (t) { return t[1]; }).join(', ') : F.hasil ? 'Sudah dibuat di toko yang dipilih' : 'Buat produk';
  }
  function pasang() {
    var F = A.F, el = A.el, tiap = function (a, f) { el.querySelectorAll('[data-kb-' + a + ']').forEach(function (b) { b.onclick = function () { f(b.getAttribute('data-kb-' + a), b); }; }); }, ambil = function () { tiap('ambil', function (k) { F.sumber = 'ada'; F.brg = null; pilih(k); }); };
    el.querySelectorAll('[data-kb]').forEach(function (e) {
      var k = e.getAttribute('data-kb'), m = k.match(/^(v(\d+)|brg)\.(.+)$/), o = !m ? F : m[1] === 'brg' ? F.brg : F.varian[+m[2]], n = m ? m[3] : k;
      e[e.tagName === 'SELECT' ? 'onchange' : 'oninput'] = function (ev) { var v = e.value; if (n === 'foto') v = +v; else if (e.getAttribute('data-angka')) { v = +v.replace(/\D/g, '').slice(0, 9) || ''; e.value = v && m ? fmt(v) : v; } o[n] = v;
        if (n === 'nama' && m && m[2]) o.sendiri = true; if (m && m[1] === 'brg') { o.tanya = ''; if (n === 'nama') { $('kbMiripNama').innerHTML = miripHtml(v.trim().length > 3 ? mirip(v) : []); ambil(); } if (n === 'kat') gambar(); }
        if (n === 'cari' && ev && (ev.inputType === 'insertReplacementText' || ev.inputType == null) && A.B[v.trim().toUpperCase()]) return pilih(v); ringkas(); };
      if (n === 'cari') e.onkeydown = function (v) { if (v.key === 'Enter' && F.cari.trim()) { v.preventDefault(); pilih(F.cari); } };
    });
    tiap('jenis', function (j) { if (j === F.jenis) return; F.jenis = j; F.varian = []; F.pecah = []; F.contoh = {}; F.info = null; F.sumber = 'ada'; F.brg = null; A.pesan = ''; A.ok = ''; gambar(); });
    tiap('sumber', function (s) { F.sumber = s; A.pesan = ''; gambar(); }); ambil();
    tiap('warna', function (x) { var i = x.lastIndexOf('|'), k = x.slice(0, i), w = x.slice(i + 1), n = -1; F.varian.forEach(function (v, j) { if (v.k === k && v.w === w) n = j; }); if (F.jenis === 'satu') { F.varian = []; F.pecah = []; tambah(k, w); return ubahVarian(true); } if (n > -1) F.varian.splice(n, 1); else tambah(k, w); ubahVarian(); });
    tiap('semua', function (k) { var L = A.B[k].w, p = L.every(function (w) { return F.varian.some(function (v) { return v.k === k && v.w === w; }); }); if (p) F.varian = F.varian.filter(function (v) { return v.k !== k; }); else L.forEach(function (w) { tambah(k, w); }); ubahVarian(); });
    tiap('tutup', function (k) { F.pecah = F.pecah.filter(function (x) { return x !== k; }); F.varian = F.varian.filter(function (v) { return v.k !== k; }); ubahVarian(); });
    tiap('warnabaru', warnaBaru); tiap('hapus', function (i) { F.varian.splice(+i, 1); ubahVarian(); });
    tiap('depan', function (i) { geser(+i, 0); }); tiap('buang', function (i) { geser(+i, -1); });
    tiap('tayang', function (t, b) { if (b.getAttribute('data-yakin') !== '1') { b.setAttribute('data-yakin', '1'); b.textContent = 'Sudah dicek manajemen? Pembeli langsung bisa membeli'; return; } tayang(t, b.getAttribute('data-l').split(',')); });
    var yakin = function (b, t) { if (b.getAttribute('data-yakin') === '1') return true; b.setAttribute('data-yakin', '1'); b.textContent = t; return false; };
    tiap('batal', function (a, b) { if (yakin(b, a === 'hapus' ? 'Yakin hapus? Tidak bisa dikembalikan' : 'Yakin? Pembeli tidak bisa melihatnya lagi')) batalkan(a, b.getAttribute('data-t'), b.getAttribute('data-l').split(',')); });
    tiap('kodebatal', function (k, b) { if (yakin(b, 'Yakin batalkan ' + k + '?')) batalKode(k); });
    el.querySelectorAll('[data-kb-toko]').forEach(function (b) { b.onchange = function () { F.toko[b.getAttribute('data-kb-toko')] = b.checked; ringkas(); }; });
    el.querySelectorAll('[data-kb-contoh]').forEach(function (b) { b.onchange = function () { if (b.value) gantiContoh(b.getAttribute('data-kb-contoh'), b.value); }; });
    var klik = function (i, f) { if ($(i)) $(i).onclick = f; };
    if ($('kbSamaToko')) $('kbSamaToko').onchange = function () { F.sama = this.checked; }; if ($('kbFoto')) $('kbFoto').onchange = function () { tambahFoto([].slice.call(this.files)); };
    klik('kbPilih', function () { if (F.cari.trim()) pilih(F.cari); }); klik('kbGanti', function () { F.varian = []; F.pecah = []; F.contoh = {}; F.info = null; gambar(); }); klik('kbDaftar', daftarkan);
    klik('kbSama', function () { F.varian.forEach(function (v) { v.harga = F.varian[0].harga; v.stok = F.varian[0].stok; }); gambar(); }); klik('kbBaru', function () { A.F = kosong(); A.pesan = ''; A.ok = ''; gambar(); }); klik('kbKirim', kirim);
  }
  window.KpBaru = { gambar: function (el, sb, d) { A.el = el; A.sb = sb; A.d = d; siapData(); gambar(); if (!A.jalan) muat(); }, olahFoto: olahFoto, _A: A };
})();
