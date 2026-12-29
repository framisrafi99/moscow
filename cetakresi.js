/* =====================================================================
   PESANAN & RESI (Kantor Packing) - 22 Des 2026; nama menu dan tab diganti 23 Des 2026 (dulu Cetak resi: Belum diatur, Belum dicetak, Sudah dicetak)
   Pesanan yang sudah punya resi -> pilih -> file resi diambil langsung dari marketplace (Edge Function resi-cetak) -> digabung jadi satu PDF -> cetak.
   Atur pengiriman: Shopee lewat Edge Function shopee-kirim (sql/353), Tokopedia & Lazada lewat kirim-atur (sql/354). Ketiganya dibuka 27 Des 2026 (sql/388, 389); Shopee Kilat diatur di Master Online.
   Paket instan / same-day (diambil ojek online) selalu dipisah di kotak sendiri, tidak ikut daftar dan tidak ikut tercetak bersama resi biasa.
   Shopee Kilat (24 Des 2026): paket reservasi Pengiriman Kilat, dikirim ke gudang Shopee sebelum ada pembeli; data kp_kilat, file dari Edge Function kilat-cetak.
   Cetak ulang dari scan (24 Des 2026): scan resi -> pesanannya muncul -> tekan cetak (rpc kp_cetak_cari).
   Cetak per toko (27 Des 2026): sekali tekan semua resi satu toko, urut per barang. Toko tidak pernah dicampur dalam satu cetakan. Kertas habis di tengah: scan resi terakhir yang keluar.
   File resi tidak disimpan; hanya nomor pesanan yang dicatat sudah dicetak (kp_cetak, sql/352).
   ===================================================================== */
(function () {
  var TOKO = ['shopee', 'kilat', 'tiktok', 'lazada'], NP = { shopee: 'Shopee', kilat: 'Shopee Kilat', tiktok: 'Tokopedia', lazada: 'Lazada' }, MAKS = 100, MAKS_SEMUA = 300, POTONG = 10;
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function fmt(n) { return Math.round(Number(n) || 0).toLocaleString('id-ID'); }
  function $(i) { return document.getElementById(i); }
  function wita(w) { var j = new Date(Date.parse(w) + 8 * 3600e3).toISOString(); return j.slice(8, 10) + '/' + j.slice(5, 7) + ' ' + j.slice(11, 16); }

  var A = { el: null, sb: null, d: null, c: null, toko: 'shopee', tab: 'belum', lepas: {}, pilih: {}, bd: [], atur: null, aturPilih: {}, detak: 0, galat: '', jalan: null, hasil: null, pesan: null };
  async function rpc(n, a) { try { return await A.sb.rpc(n, a); } catch (e) { return { error: { message: 'Internet terputus.' } }; } }
  async function muat() {
    var r = await Promise.all([rpc('kp_cek_daftar'), rpc('kp_cetak_baca'), rpc('kp_belum_diatur')]), g = r[0].error || r[1].error || r[2].error;
    A.galat = g ? g.message : ''; if (!r[0].error) A.d = r[0].data; if (!r[1].error) A.c = r[1].data; if (!r[2].error) A.bd = r[2].data || [];
    if (!r[0].error) KpSisa.ingat(A.d);
    gambar();
  }
  function cetakan(x) { return A.c.cetak.filter(function (c) { return c.p === x.p && c.no === x.no; })[0]; }
// Urutan cetak: 1 jenis barang dulu (barang sama berurutan, dari jumlah terkecil), lalu pesanan campur (isi yang sama berurutan).
  function urutan(x) {
    var m = {}; (x.b || []).forEach(function (b) { var k = (b.k || '~' + b.n) + '|' + (b.w || (b.k ? '' : b.v || '')); m[k] = (m[k] || 0) + (Number(b.q) || 0); });
    var K = Object.keys(m).sort(), q = function (k) { return ('00000' + m[k]).slice(-5); };
    return (K.length > 1 ? 'z' : 'a') + '|' + K.join('+') + '|' + K.map(q).join('+') + '|' + (x.w || '') + x.no;
  }
  function siapToko(p) { return bisa(p) ? daftar(p, 'belum').filter(function (x) { return !A.lepas[p + '|' + x.no]; }) : []; }
  function perToko(L) { return TOKO.map(function (p) { return { p: p, n: L.filter(function (x) { return x.p === p; }).length }; }).filter(function (t) { return t.n; }); }
  function teksToko(L) { return perToko(L).map(function (t) { return NP[t.p] + ' ' + fmt(t.n); }).join(' · '); }
  function daftar(p, tab) { return A.d.belum.filter(function (x) { return x.p === p && !x.ins && !!cetakan(x) === (tab === 'sudah'); }).sort(function (a, b) { var u = urutan(a), v = urutan(b); return u < v ? -1 : u > v ? 1 : 0; }); }
  // Belum dicetak: semua terpilih kecuali yang dilepas. Sudah dicetak: tidak ada yang terpilih kecuali dicentang (cetak ulang harus disengaja).
  function belumDiatur(p) { return A.bd.filter(function (x) { return x.p === p && !x.ins; }); }
  function isiTab() { return A.tab === 'atur' ? belumDiatur(A.toko) : daftar(A.toko, A.tab); }
  function mode(p) { return A.c ? (A.c.atur ? A.c.atur[p] : p === 'shopee' ? A.c.pickup : '') || '' : ''; }   // '' = terkunci | uji = 1 pesanan sekali atur | ya
  function bisaAtur(p) { return !!mode(p); }
  function terpilih(x) { var k = x.p + '|' + x.no; return A.tab === 'belum' ? !A.lepas[k] : A.tab === 'atur' ? !!A.aturPilih[k] : !!A.pilih[k]; }
  function teksAtur(n) { return 'Atur pengiriman ' + fmt(Math.min(n, mode(A.toko) === 'uji' ? 1 : 50)) + ' pesanan'; }
  function bisa(p) { return p !== 'tiktok' || (A.c && A.c.tiktok); }

  function alasan(t) {
    if (/105005|access scope|permission/i.test(t)) return 'marketplace belum memberi izin cetak resi ke aplikasi ini';
    if (/print|package_can_not_print|not ready/i.test(t)) return 'marketplace belum menyiapkan file resinya, coba lagi beberapa menit lagi';
    return t;
  }
  function muatPdf() {
    if (window.PDFLib) return Promise.resolve();
    return new Promise(function (ok, gagal) { var s = document.createElement('script'); s.src = 'pdf-lib.min.js?v=1'; s.onload = ok; s.onerror = function () { s.remove(); gagal(new Error('Pembuat PDF gagal dimuat. Periksa internet.')); }; document.head.appendChild(s); });
  }
  // ---------- Daftar barang ----------
  // 24 Des 2026: file resi Tokopedia & Lazada hanya label, tanpa isi pesanan. Daftar barangnya dibuat di sini dari data pesanan (kode, varian, jumlah; tanpa data pembeli).
  function pakaiDaftar() { try { return localStorage.getItem('crDaftar') !== 'tidak'; } catch (e) { return true; } }
  function perluDaftar(p) { return p !== 'shopee' && p !== 'kilat' && pakaiDaftar(); }   // label Shopee sudah memuat isi pesanan
  function huruf(t) { return String(t == null ? '' : t).replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D]/g, '"').replace(/[\u2013\u2014]/g, '-').replace(/[^\x20-\x7E\xA1-\xFF]/g, ' ').replace(/\s+/g, ' ').trim(); }
  // Nama barang memakai nama kita (kode -> nama), bukan judul marketplace yang panjang. Varian marketplace ditambahkan hanya kalau isinya belum terwakili; "Default" dibuang.
  async function muatNama(sb) {
    if (A.nama) return; try { var r = await sb.rpc('barang_barcode_daftar'); if (!r.error && Array.isArray(r.data)) { var N = {}; r.data.forEach(function (x) { N[x.k] = x.n; }); A.nama = N; } } catch (e) { }
  }
  function namaBarang(b) {
    var v = /^default$/i.test(String(b.v || '').trim()) ? '' : String(b.v || '').trim(), n = b.k && A.nama && A.nama[b.k]; if (!n) return { t: v ? v + ' - ' + b.n : b.n, k: b.k || '' };
    var w = /ochre/i.test(v) && /^gold yellow$/i.test(b.w || '') ? 'OCHRE' : b.w, t = n + (w ? ' ' + w : ''), ada = t.toLowerCase(), kurang = v.toLowerCase().split(/[^a-z0-9]+/).some(function (k) { return k && ada.indexOf(k) < 0; }); return { t: t + (v && kurang ? ' (' + v + ')' : ''), k: b.k };
  }
  // 29 Des 2026: Tokopedia memecah barang yang sama jadi beberapa baris (selisih harga karena diskon). Di label dijadikan satu baris, jumlahnya dijumlah.
  // Yang disatukan hanya yang tulisannya di label persis sama; ukuran atau varian yang berbeda tetap terpisah.
  function satukan(L) {
    var I = {}, O = []; (L || []).forEach(function (b) { var n = namaBarang(b), t = huruf((n.k ? n.k + ' ' : '') + n.t), k = t.toUpperCase(); if (I[k]) I[k].q += +b.q || 0; else O.push(I[k] = { q: +b.q || 0, t: t, nb: n, n: b.n }); }); return O;
  }
  function muatUkur() {
    if (window.pdfjsLib) return Promise.resolve(true);
    return new Promise(function (ok) { var s = document.createElement('script'); s.src = 'pdfjs.min.js?v=1'; s.onload = function () { try { window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'pdfjs.worker.min.js?v=1'; ok(true); } catch (e) { ok(false); } }; s.onerror = function () { s.remove(); ok(false); }; document.head.appendChild(s); });
  }
  // Ukur ruang kosong di bagian bawah label (satuan titik PDF). Halaman digambar di memori hanya untuk mencari baris terakhir yang ada tintanya; tidak disimpan. 0 = tidak bisa dipakai.
  async function ruangKosong(isi) {
    var dok = null;
    try {
      if (!window.pdfjsLib) return 0; dok = await window.pdfjsLib.getDocument({ data: Uint8Array.from(atob(isi), function (c) { return c.charCodeAt(0); }), isEvalSupported: false }).promise;
      if (dok.numPages !== 1) return 0; var h = await dok.getPage(1); if (h.rotate) return 0;
      var sk = 1.5, vp = h.getViewport({ scale: sk }), kv = document.createElement('canvas'); kv.width = Math.ceil(vp.width); kv.height = Math.ceil(vp.height);
      var g = kv.getContext('2d', { willReadFrequently: true }); g.fillStyle = '#fff'; g.fillRect(0, 0, kv.width, kv.height); await h.render({ canvasContext: g, viewport: vp }).promise;
      var D = g.getImageData(0, 0, kv.width, kv.height).data, br = kv.height - 1, l = kv.width * 4, ada = false;
      for (; br >= 0 && !ada; br--) for (var i = br * l, z = i + l; i < z; i += 4) if (D[i] < 235 || D[i + 1] < 235 || D[i + 2] < 235) { ada = true; break; }
      kv.width = 0; return ada ? (kv.height - 2 - br) / sk : 0;   // halaman yang terbaca kosong dianggap gagal diukur
    } catch (e) { return 0; } finally { if (dok) try { dok.destroy(); } catch (e) { } }
  }
  async function huruf2(doc) { return doc._crF || (doc._crF = { b: await doc.embedFont(PDFLib.StandardFonts.HelveticaBold), n: await doc.embedFont(PDFLib.StandardFonts.Helvetica) }); }
  // Tulis daftar barang di ruang kosong label yang sama. Huruf dicoba dari besar ke kecil, lalu dua kolom; paling kecil 8,5 titik supaya tetap terbaca. false = tidak muat.
  async function tulisDiLabel(doc, hal, L, kosong) {
    var F = await huruf2(doc), uk = hal.getSize(), bx = hal.getCropBox(), M = 20, atas = kosong - 7, bawah = 9, B = []; if (bx.x || bx.y || kosong < 34) return false;
    B = satukan([].concat.apply([], L.map(function (x) { return x.b || []; }))); if (!B.length) return false;
    var tot = B.reduce(function (n, b) { return n + b.q; }, 0), jd = 'ISI PESANAN: ' + fmt(B.length) + ' jenis, ' + fmt(tot) + ' pcs', hit = PDFLib.rgb(0, 0, 0), putih = PDFLib.rgb(1, 1, 1);
    var bagi = function (t, u, w) { var O = [''], i = 0; t.split(' ').forEach(function (k) { var g = O[i] ? O[i] + ' ' + k : k; if (F.b.widthOfTextAtSize(g, u) <= w || !O[i]) O[i] = g; else { O.push(k); i++; } }); return O.some(function (z) { return F.b.widthOfTextAtSize(z, u) > w; }) ? null : O; };
    var C = [[14, 1], [13, 1], [12, 1], [11, 1], [10, 1], [9.5, 1], [9, 1], [10, 2], [9.5, 2], [9, 2], [8.5, 1], [8.5, 2]];
    for (var c = 0; c < C.length; c++) {
      var u = C[c][0], kol = C[c][1], sela = 8, lw = (uk.width - 2 * M - (kol - 1) * sela) / kol, qw = u * 2.1, tb = u * 1.16, tj = Math.min(11, u + 1), ruang = atas - bawah - tj - 7, O = [], muat = true, K = [[]], y = 0;
      for (var i = 0; i < B.length && muat; i++) { var T = bagi(B[i].t, u, lw - qw - 4); if (!T) { muat = false; break; } var t = T.length * tb + u * .34; if (t > ruang) { muat = false; break; } if (y + t > ruang) { if (K.length === kol) { muat = false; break; } K.push([]); y = 0; } K[K.length - 1].push({ b: B[i], T: T, t: t }); y += t; }
      if (!muat) continue;
      hal.drawText(jd, { x: M, y: atas - tj, size: tj, font: F.b, color: hit }); hal.drawLine({ start: { x: M, y: atas - tj - 3 }, end: { x: uk.width - M, y: atas - tj - 3 }, thickness: .8, color: hit });
      K.forEach(function (R, ki) { var x = M + ki * (lw + sela), yy = atas - tj - 7; R.forEach(function (z) { var q = fmt(z.b.q) + 'x', qu = Math.min(u, u * (qw - 3) / F.b.widthOfTextAtSize(q, u)), dasar = yy - u;
        if (z.b.q > 1) hal.drawRectangle({ x: x, y: dasar - u * .26, width: qw, height: u * 1.24, color: hit });
        hal.drawText(q, { x: x + (qw - F.b.widthOfTextAtSize(q, qu)) / 2, y: dasar, size: qu, font: F.b, color: z.b.q > 1 ? putih : hit });
        z.T.forEach(function (s, si) { hal.drawText(s, { x: x + qw + 4, y: dasar - si * tb, size: u, font: F.b, color: hit }); }); yy -= z.t; }); });
      return true;
    }
    return false;
  }
  // Tiap panggilan mulai di halaman baru (dipasangkan dengan resinya). Beberapa pesanan dalam satu panggilan mengalir di satu halaman supaya hemat kertas.
  async function tulisDaftar(doc, L, ukuran) {
    var F = await huruf2(doc);
    var W = ukuran[0], H = ukuran[1], M = 12, hit = PDFLib.rgb(0, 0, 0), hal = null, y = 0;
    var potong = function (t, f, u, w, maks) {
      var K = huruf(t).split(' '), B = [''], i = 0; K.forEach(function (k) { while (f.widthOfTextAtSize(k, u) > w && k.length > 1) { var c = k.length; while (c > 1 && f.widthOfTextAtSize(k.slice(0, c), u) > w) c--; if (B[i]) { B.push(''); i++; } B[i] = k.slice(0, c); B.push(''); i++; k = k.slice(c); } var g = B[i] ? B[i] + ' ' + k : k; if (f.widthOfTextAtSize(g, u) <= w) B[i] = g; else { B.push(k); i++; } });
      B = B.filter(Boolean); if (B.length > maks) { B = B.slice(0, maks); var z = B[maks - 1]; while (z && f.widthOfTextAtSize(z + '...', u) > w) z = z.slice(0, -1); B[maks - 1] = z + '...'; } return B;
    };
    var baru = function () { hal = doc.addPage([W, H]); y = H - M; };
    var kepala = function (x, lanjut) {
      hal.drawText('DAFTAR BARANG ' + NP[x.p].toUpperCase() + (lanjut ? ' (lanjutan)' : ''), { x: M, y: y - 8, size: 8, font: F.b, color: hit });
      var J = satukan(x.b).length, q = (x.b || []).reduce(function (n, z) { return n + (+z.q || 0); }, 0), t = fmt(J) + ' jenis, ' + fmt(q) + ' pcs'; hal.drawText(t, { x: W - M - F.b.widthOfTextAtSize(t, 10), y: y - 9, size: 10, font: F.b, color: hit });
      hal.drawText(huruf(x.resi ? 'Resi ' + x.resi : 'Pesanan ' + x.no), { x: M, y: y - 24, size: 13, font: F.b, color: hit }); y -= 30; hal.drawLine({ start: { x: M, y: y }, end: { x: W - M, y: y }, thickness: 1.2, color: hit }); y -= 4;
    };
    baru();
    for (var i = 0; i < L.length; i++) {
      var x = L[i], B = satukan(x.b); if (y - 30 - 34 < M) baru(); else if (i) y -= 10;
      kepala(x);
      for (var j = 0; j < B.length; j++) {
        var b = B[j], xt = M + 40, w = W - M - xt, nb = b.nb, T = potong(b.t, F.b, 12, w, 3), S = nb.t === b.n ? [] : potong(b.n, F.n, 8.5, w, 1), t2 = 5 + T.length * 13.5 + S.length * 10.5 + 3, q2 = fmt(b.q) + 'x';
        if (y - t2 < M) { baru(); kepala(x, true); }
        if (+b.q > 1) hal.drawRectangle({ x: M, y: y - 21, width: 34, height: 18, color: hit });   // jumlah lebih dari 1 dibuat mencolok
        hal.drawText(q2, { x: M + (34 - F.b.widthOfTextAtSize(q2, 13)) / 2, y: y - 16.5, size: 13, font: F.b, color: +b.q > 1 ? PDFLib.rgb(1, 1, 1) : hit });
        var yy = y - 14; T.forEach(function (z) { hal.drawText(z, { x: xt, y: yy, size: 12, font: F.b, color: hit }); yy -= 13.5; }); S.forEach(function (z) { hal.drawText(z, { x: xt, y: yy + 2, size: 8.5, font: F.n, color: hit }); });
        y -= t2; hal.drawLine({ start: { x: M, y: y }, end: { x: W - M, y: y }, thickness: .4, color: hit });
      }
    }
  }
  async function daftarSaja(L) {
    if (A.jalan || !L.length) return; A.jalan = { n: 0, dari: L.length, t: 'Menyiapkan daftar barang' }; A.pesan = null; gambar();
    try { await Promise.all([muatPdf(), muatNama(A.sb)]); var d = await PDFLib.PDFDocument.create(); await tulisDaftar(d, L, [283, 425]); var u = URL.createObjectURL(new Blob([await d.save()], { type: 'application/pdf' })); A.jalan = null; A.pesan = { t: 'Daftar barang ' + fmt(L.length) + ' pesanan siap. Pilih printer dan kertas resi di jendela cetak. Cocokkan nomor resinya dengan resi yang sudah tercetak.' }; gambar(); cetakUrl(u); setTimeout(function () { URL.revokeObjectURL(u); }, 600000); }
    catch (e) { A.jalan = null; A.pesan = { buruk: true, t: 'Daftar barang gagal dibuat: ' + e.message }; gambar(); }
  }
  // Ambil file resi untuk daftar pesanan (boleh campur toko) dan gabungkan jadi satu PDF, urut sesuai daftar. Dipakai layar ini dan Cek paket keluar.
  async function ambil(sb, L, kabar) {
    var file = {}, gagal = [], potong = [], galat = '', kn = function (p, n) { return p + '|' + n; }, n = 0;
    TOKO.forEach(function (p) { var T = L.filter(function (x) { return x.p === p; }); for (var i = 0; i < T.length; i += POTONG) potong.push(T.slice(i, i + POTONG)); });
    var kerja = async function () {
      while (potong.length) {
        var g = potong.shift(), p = g[0].p, minta = g.map(function (x) { return x.no; }), r, sisa = [];
        // Resi yang gagal dicoba lagi otomatis (paling banyak 4 kali): marketplace kadang menolak sesaat atau filenya belum siap.
        for (var u = 0; u < 4 && minta.length; u++) {
          if (u) await new Promise(function (x) { setTimeout(x, 1500 * u); });
          try { r = await sb.functions.invoke(p === 'kilat' ? 'kilat-cetak' : 'resi-cetak', { body: { platform: p, no: minta } }); } catch (e) { r = { error: e }; }
          if (r.error || !r.data || !r.data.ok) { galat = (r.data && r.data.pesan) || 'Internet terputus.'; sisa = minta.map(function (n) { return { no: n, alasan: galat }; }); continue; }
          r.data.file.forEach(function (f) { var k = kn(p, f.no[0]); (file[k] = file[k] || []).push(f); });
          var tetap = function (x) { return /dibatalkan|belum punya resi|tidak ditemukan/.test(x.alasan) || !!file[kn(p, x.no)]; };
          r.data.gagal.filter(tetap).forEach(function (x) { gagal.push({ p: p, no: x.no, alasan: alasan(x.alasan) }); });
          sisa = r.data.gagal.filter(function (x) { return !tetap(x); }); minta = sisa.map(function (x) { return x.no; });
        }
        sisa.forEach(function (x) { gagal.push({ p: p, no: x.no, alasan: alasan(x.alasan) }); });
        n += g.length; if (kabar) kabar(n);
      }
    };
    var pd = L.some(function (x) { return perluDaftar(x.p); });
    await Promise.all([muatPdf(), pd ? muatUkur() : null, pd ? muatNama(sb) : null, kerja(), kerja()]);
    var hasil = await PDFLib.PDFDocument.create(), jadi = {}, tanpa = 0, lembar = 0;
    for (var k = 0; k < L.length; k++) for (var m = 0, F = file[kn(L[k].p, L[k].no)] || []; m < F.length; m++) {
      try { var s = await PDFLib.PDFDocument.load(F[m].pdf, { ignoreEncryption: true }), h = await hasil.copyPages(s, s.getPageIndices()); h.forEach(function (x) { hasil.addPage(x); }); F[m].no.forEach(function (n) { jadi[kn(L[k].p, n)] = 1; });
        if (m === F.length - 1 && perluDaftar(L[k].p)) {   // satu paket bisa memuat beberapa pesanan: semua isinya ditulis
          var nn = {}; F.forEach(function (f) { f.no.forEach(function (n) { nn[n] = 1; }); });
          var isi = L.filter(function (x) { return x.p === L[k].p && nn[x.no] && (x.b || []).length; }), uk = h[0] ? h[0].getSize() : null, kecil = uk && uk.width <= uk.height && uk.width < 330 && uk.width > 200, dl = false;
          // Satu label untuk satu paket: tulis di ruang kosongnya. Tidak muat, atau pesanannya dipecah beberapa paket: lembar sendiri.
          if (isi.length && kecil && F.length === 1 && h.length === 1) try { dl = await tulisDiLabel(hasil, h[0], isi, await ruangKosong(F[m].pdf)); } catch (e) { dl = false; }
          if (isi.length && !dl) lembar++;
          if (isi.length && !dl) try { await tulisDaftar(hasil, isi, kecil ? [uk.width, uk.height] : [283, 425]); } catch (e) { tanpa++; }
        } }
      catch (e) { gagal.push({ p: L[k].p, no: L[k].no, alasan: 'file resi rusak' }); }
    }
    var ok = Object.keys(jadi).map(function (x) { var i = x.indexOf('|'); return { p: x.slice(0, i), no: x.slice(i + 1) }; }).filter(function (x) { return !gagal.some(function (g) { return g.p === x.p && g.no === x.no; }); });
    return { ok: ok, gagal: gagal, tanpa: tanpa, lembar: lembar, url: ok.length ? URL.createObjectURL(new Blob([await hasil.save()], { type: 'application/pdf' })) : '' };
  }
  async function siapkan(khusus) {
    if (A.jalan) return;
    var L = Array.isArray(khusus) ? khusus.slice(0, MAKS_SEMUA) : daftar(A.toko, A.tab).filter(terpilih).slice(0, MAKS); if (!L.length) return;
    var p = L[0].p; A.jalan = { n: 0, dari: L.length, t: 'Mengambil resi dari ' + (perToko(L).length > 1 ? 'semua toko' : NP[p]) }; A.pesan = null; buang(); gambar();
    try {
      var h = await ambil(A.sb, L, function (n) { A.jalan.n = n; var e = $('crJalan'); if (e) e.textContent = teksJalan(); });
      if (h.ok.length) A.hasil = { p: p, ins: L[0].ins, L: h.ok.map(function (o) { return L.filter(function (x) { return x.p === o.p && x.no === o.no; })[0] || o; }), url: h.url, gagal: h.gagal, tanpa: h.tanpa, lembar: h.lembar };
      else A.pesan = { buruk: true, t: 'Resi gagal diambil. ' + (h.gagal[0] ? 'Alasan: ' + h.gagal[0].alasan + '.' : '') };
    } catch (e) { A.pesan = { buruk: true, t: 'Resi gagal disiapkan: ' + e.message }; }
    A.jalan = null; gambar(); if (A.hasil) cetak();
  }
  function buang() { if (A.hasil) { var u = A.hasil.url; setTimeout(function () { URL.revokeObjectURL(u); }, 60000); A.hasil = null; } var f = $('crBingkai'); if (f) f.remove(); }
  function cetak() { cetakUrl(A.hasil.url); }
  function cetakUrl(url) {
    var f = $('crBingkai'); if (f) f.remove();
    f = document.createElement('iframe'); f.id = 'crBingkai'; f.title = 'Resi'; f.style.cssText = 'position:fixed;right:0;bottom:0;width:1px;height:1px;border:0;opacity:0';
    f.onload = function () { setTimeout(function () { try { f.contentWindow.focus(); f.contentWindow.print(); } catch (e) { } }, 400); };
    f.src = url; document.body.appendChild(f);
  }
  async function catat(L, luar) {
    var jadi = [], T = perToko(L);
    for (var i = 0; i < T.length; i++) {
      var no = L.filter(function (x) { return x.p === T[i].p; }).map(function (x) { return x.no; }), r = await rpc('kp_cetak_catat', { p_platform: T[i].p, p_no: no, p_luar: luar });
      if (r.error) { A.pesan = { buruk: true, t: 'Gagal mencatat ' + NP[T[i].p] + ': ' + r.error.message + (jadi.length ? ' Yang sudah tercatat: ' + jadi.join(', ') + '.' : '') + ' Tekan tombolnya sekali lagi.' }; gambar(); return false; }
      jadi.push(NP[T[i].p]);
    }
    A.pesan = { t: fmt(L.length) + ' resi ' + jadi.join(', ') + (luar ? ' ditandai sudah dicetak.' : ' tercatat sudah dicetak. Lanjut ke menu Kemas paket.') }; await muat(); return true;
  }
  // Kertas habis atau printer berhenti: resi terakhir yang keluar discan, yang sesudahnya tetap di Siap cetak.
  function sampaiResi(kode) {
    kode = String(kode || '').trim().toUpperCase(); if (kode.length < 5) return { t: 'Scan barcodenya, atau ketik paling sedikit 5 huruf/angka terakhir.' };
    var L = A.hasil.L, r = function (x) { return String(x.resi || '').toUpperCase(); }, n = function (x) { return String(x.no).toUpperCase(); }, C = L.filter(function (x) { return r(x) === kode || n(x) === kode; });
    if (!C.length) C = L.filter(function (x) { return r(x).slice(-kode.length) === kode || n(x).slice(-kode.length) === kode; });
    if (!C.length) return { t: kode + ' tidak ada di cetakan ini.' };
    if (C.some(function (x) { return x.p !== C[0].p || r(x) !== r(C[0]); })) return { t: 'Lebih dari satu resi cocok. Ketik lebih banyak angka.' };
    return { L: L.slice(0, L.lastIndexOf(C[C.length - 1]) + 1) };
  }
  function teksJalan() { return A.jalan.t + '… ' + fmt(A.jalan.n) + ' dari ' + fmt(A.jalan.dari); }

  function kotakHasil() {
    var h = A.hasil; if (!h) return '';
    return '<div class="cd" style="border:2px solid #2e9e5b"><h3 style="margin:0 0 4px">' + fmt(h.L.length) + ' resi ' + (h.ins ? 'INSTAN ' : '') + (perToko(h.L).length > 1 ? '' : NP[h.p] + ' ') + 'siap dicetak</h3>' + (perToko(h.L).length > 1 ? '<p style="margin:0 0 6px"><b>Urutan keluar: ' + esc(teksToko(h.L)) + '.</b> Di tiap toko, barang yang sama berurutan.</p>' : '') + '<p style="margin:0 0 10px">Di jendela cetak, pilih printer resi dan ukuran kertas resinya.' + (h.L.some(function (x) { return perluDaftar(x.p); }) ? ' Daftar barang ada di bagian bawah label.' + (h.lembar ? ' ' + fmt(h.lembar) + ' pesanan barangnya banyak, jadi daftarnya di lembar berikutnya.' : '') : '') + ' Setelah keluar semua, tekan tombol hijau.</p>' +
      '<div style="display:flex;gap:8px;flex-wrap:wrap"><button type="button" class="tbl pri" id="crSelesai" style="background:#1c7a41;border-color:#1c7a41">Sudah keluar semua</button><button type="button" class="tbl" id="crLagi">Buka jendela cetak lagi</button><a class="tbl" href="' + h.url + '" target="_blank" rel="noopener" style="text-decoration:none">Buka file PDF</a><button type="button" class="tbl" id="crBatal">Batal</button></div>' +
      (h.L.length > 1 ? '<div style="margin:12px 0 0;border-top:1px solid var(--garis);padding-top:10px"><label for="crAkhir"><b>Berhenti di tengah?</b> Scan resi terakhir yang keluar dengan benar. Sisanya tetap di Siap cetak.</label><div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:6px"><input class="isian" id="crAkhir" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="Scan resi terakhir" style="flex:1 1 220px;margin:0"><button type="button" class="tbl" id="crSampai">Catat sampai resi ini</button></div><p id="crAkhirGalat" role="alert" style="margin:6px 0 0;color:var(--merah);font-weight:600"></p></div>' : '') +
      (h.tanpa ? '<p style="margin:12px 0 0;color:var(--merah)"><b>' + fmt(h.tanpa) + ' daftar barang gagal dibuat.</b> Resinya tetap tercetak; lihat isinya di menu Kemas paket.</p>' : '') +
      (h.gagal.length ? '<p style="margin:12px 0 0;color:var(--merah)"><b>' + fmt(h.gagal.length) + ' resi gagal diambil</b> dan tetap ada di tab Siap cetak:</p><ul style="margin:4px 0 0;padding-left:18px">' + h.gagal.slice(0, 10).map(function (g) { return '<li>' + NP[g.p] + ' ' + esc(g.no) + ': ' + esc(g.alasan) + '</li>'; }).join('') + '</ul>' : '') + '</div>';
  }
  // ---------- Cetak per toko ----------
  function kotakSemua(mati) {
    if (A.jalan || A.hasil || A.atur) return ''; var T = TOKO.map(function (p) { return { p: p, n: siapToko(p).length }; }).filter(function (t) { return t.n; }); if (!T.length) return '';
    var lebih = T.filter(function (t) { return t.n > MAKS_SEMUA; });
    return '<div class="cd" style="border:2px solid var(--navy,#172434)"><div class="kpl"><h3>Cetak semua resi per toko</h3><span class="sb">barang yang sama keluar berurutan, pesanan campur di akhir</span></div><div style="display:flex;gap:10px;flex-wrap:wrap">' + T.map(function (t) {
      return '<button type="button" class="tbl" data-cr-semua="' + t.p + '" style="font-size:16px;padding:13px 18px;font-weight:700"' + mati + '>' + KpSisa.titik(t.p) + 'Cetak ' + NP[t.p] + ' (' + fmt(Math.min(t.n, MAKS_SEMUA)) + ')</button>'; }).join('') + '</div>' +
      (lebih.length ? '<p class="sb" style="margin:10px 0 0">Paling banyak ' + MAKS_SEMUA + ' resi sekali cetak. Sisa ' + lebih.map(function (t) { return NP[t.p] + ' ' + fmt(t.n - MAKS_SEMUA); }).join(', ') + ' dicetak setelah ini.</p>' : '') + '</div>';
  }
  // ---------- Cetak ulang dari scan ----------
  async function cariUlang(kode) {
    kode = String(kode || '').trim(); if (!kode || A.cariJalan) return; A.cariJalan = true; A.ulang = null; A.kode = kode; gambar();
    var r = await rpc('kp_cetak_cari', { p_kode: kode }); A.cariJalan = false; A.kode = ''; if ($('crKode')) $('crKode').value = '';
    if (r.error) A.ulang = { galat: 'Pencarian gagal: ' + r.error.message }; else if (!r.data.ok) A.ulang = { galat: r.data.pesan }; else A.ulang = { kode: r.data.kode, persis: r.data.persis, L: r.data.hasil };
    gambar(); fokusCari();
  }
  function fokusCari() { var i = $('crKode'); if (i && !i.disabled) try { i.focus({ preventScroll: true }); } catch (e) { } }
  // Satu resi bisa memuat beberapa pesanan (digabung marketplace): dicetak sekaligus, sekali tekan.
  function grupUlang() { var G = [], I = {}; ((A.ulang && A.ulang.L) || []).forEach(function (x) { var k = x.p + '|' + (x.resi || x.no); if (!I[k]) { I[k] = []; G.push(I[k]); } I[k].push(x); }); return G; }
  function kotakUlang(mati) {
    var U = A.ulang, h = '<div class="cd"><div class="kpl"><h3>Cetak ulang resi</h3><span class="sb">resi rusak: scan barcodenya · resi hilang: ketik 5 huruf/angka terakhir nomor resi atau pesanan</span></div><div style="display:flex;gap:8px;flex-wrap:wrap"><input class="isian" id="crKode" autocomplete="off" autocapitalize="characters" spellcheck="false" aria-label="Scan atau ketik nomor resi" placeholder="Scan resi di sini" value="' + esc(A.kode || '') + '" style="flex:1 1 240px;margin:0"' + (A.cariJalan ? ' disabled' : '') + mati + '><button type="button" class="tbl" id="crCari"' + (A.cariJalan ? ' disabled' : '') + mati + '>' + (A.cariJalan ? 'Mencari…' : 'Cari') + '</button></div>';
    if (U && U.galat) h += '<div class="msg bad" style="margin:10px 0 0">' + esc(U.galat) + '</div>';
    else if (U && !U.L.length) h += '<div class="msg bad" style="margin:10px 0 0"><b>' + esc(U.kode) + '</b> tidak ditemukan. Kalau resinya baru dibuat, tekan "Ambil resi terbaru" lalu scan lagi.</div>';
    else if (U) h += (U.persis ? '' : '<p style="margin:10px 0 0">Cocokkan dulu isi dan nomornya sebelum mencetak.</p>') + '<table class="tabel" style="margin-top:8px"><tbody>' + grupUlang().map(function (g, i) {
      var x = g[0], batal = g.every(function (y) { return y.tahap === 'batal'; });
      return '<tr><td>' + KpSisa.titik(x.p) + '<b>' + esc(NP[x.p]) + '</b>' + (x.ins ? ' <b style="color:#b45309">' + esc(KpSisa.namaIns(x)) + '</b>' : '') + '<b style="display:block;font-size:16px">' + esc(g.map(isiBarang).join(', ')) + '</b><small style="display:block;color:var(--abu)">' + (x.resi ? 'resi ' + esc(x.resi) + ' · ' : '') + (x.p === 'kilat' ? 'reservasi ' : 'pesanan ') + esc(g.map(function (y) { return y.no; }).join(', ')) + (x.cetak ? ' · terakhir dicetak ' + wita(x.cetak) + (x.coleh ? ' ' + esc(x.coleh) : '') : '') + '</small>' +
        (x.tahap === 'jalan' ? '<small style="display:block;color:#b45309;font-weight:700">Paket ini sudah tercatat diambil kurir. Pastikan paketnya memang masih di sini.</small>' : '') + '</td><td class="r" style="vertical-align:middle">' +
        (batal ? '<b style="color:var(--merah)">DIBATALKAN, jangan dikirim</b>' : !x.resi ? '<b>Belum punya resi</b>' : bisa(x.p) ? '<button type="button" class="tbl pri" data-cr-ulang="' + i + '"' + mati + '>Cetak ulang</button>' : '<b>Cetak lewat Master Online</b>') + '</td></tr>'; }).join('') + '</tbody></table>';
    return h + '</div>';
  }
  // ---------- Minta pickup Shopee ----------
  function hariTgl(t) { var d = new Date((Number(t) + 8 * 3600) * 1000); return ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'][d.getUTCDay()] + ' ' + d.getUTCDate() + '/' + (d.getUTCMonth() + 1); }
  async function panggilAtur(fungsi, isi) {
    try { var r = await A.sb.functions.invoke(fungsi, { body: isi }); if (r.data) return r.data; var t = null; try { t = await r.error.context.json(); } catch (e) { } return { ok: false, pesan: (t && t.pesan) || 'Internet terputus.' }; } catch (e) { return { ok: false, pesan: 'Internet terputus.' }; }
  }
  async function mulaiAtur(L) {
    if (A.jalan || A.atur || !L.length) return;
    var p = L[0].p; L = L.slice(0, mode(p) === 'uji' ? 1 : 50); A.pesan = null;
    if (p !== 'shopee') {   // cara serah (drop-off/pickup) mengikuti setelan toko di Seller Center, tidak ada jadwal yang dipilih
      var H = {}; L.forEach(function (x) { var n = x.eks || 'Kurir pilihan ' + NP[p]; (H[n] = H[n] || { eks: n, cara: 'toko', ins: x.ins, L: [] }).L.push(x); });
      A.atur = { p: p, L: L, G: Object.keys(H).map(function (n) { return H[n]; }), tolak: [] }; return gambar();
    }
    A.atur = { p: p, L: L, muat: true }; gambar();
    var r = await panggilAtur('shopee-kirim', { aksi: 'pilihan', no: L.map(function (x) { return x.no; }) });
    if (!r.ok) { A.atur = null; A.pesan = { buruk: true, t: 'Jadwal jemput gagal diambil: ' + r.pesan }; return gambar(); }
    var K = {}, tolak = [];
    L.forEach(function (x) {
      var h = r.hasil.filter(function (y) { return y.no === x.no; })[0] || {};
      if (h.galat || (!h.dropoff && !(h.pickup && h.slot.length))) return tolak.push({ no: x.no, alasan: h.galat || 'belum ada jadwal jemput' });
      var cara = h.pickup && h.slot.length ? 'pickup' : 'dropoff', n = (x.eks || 'Kurir Shopee') + '|' + cara, g = K[n] = K[n] || { eks: x.eks || 'Kurir Shopee', cara: cara, L: [], slot: null, i: 0 };
      g.L.push(x);
      if (cara === 'pickup') g.slot = g.slot ? g.slot.filter(function (s) { return h.slot.some(function (y) { return y.tgl === s.tgl && y.teks === s.teks; }); }) : h.slot;
    });
    var G = Object.keys(K).map(function (n) { return K[n]; });
    G.forEach(function (g) { if (g.slot) g.slot.forEach(function (s, i) { if (s.saran && !g.ada) { g.i = i; g.ada = 1; } }); });
    // Jadwal jemput pesanan satu kurir tidak ada yang sama: disebutkan, bukan hilang diam-diam.
    G.forEach(function (g) { if (g.cara === 'pickup' && !g.slot.length) g.L.forEach(function (x) { tolak.push({ no: x.no, alasan: 'jadwal jemputnya berbeda, atur sendiri-sendiri' }); }); });
    A.atur = { p: p, L: L, G: G.filter(function (g) { return g.cara === 'dropoff' || g.slot.length; }), tolak: tolak }; gambar();
  }
  async function jalankanAtur() {
    var T = A.atur; if (!T || !T.G || A.jalan) return;
    var kerja = [], p = T.p; T.G.forEach(function (g) { var s = g.slot && g.slot[g.i]; g.L.forEach(function (x) { kerja.push({ x: x, isi: p !== 'shopee' ? { aksi: 'atur', platform: p, no: x.no } : { aksi: 'atur', no: x.no, cara: g.cara, tgl: s ? s.tgl : 0, teks: s ? s.teks : '' } }); }); });
    A.jalan = { n: 0, dari: kerja.length, t: p === 'shopee' ? 'Meminta pickup ke Shopee' : 'Mengatur pengiriman di ' + NP[p] }; A.atur = null; gambar();
    var jadi = [], tanpa = [], gagal = [];
    var satu = async function () { while (kerja.length) { var k = kerja.shift(), r = await panggilAtur(p === 'shopee' ? 'shopee-kirim' : 'kirim-atur', k.isi); if (r.ok && r.hasil !== 'gagal') (r.resi ? jadi : tanpa).push(Object.assign({}, k.x, { resi: r.resi })); else gagal.push({ no: k.x.no, alasan: r.pesan || 'gagal' }); A.jalan.n++; var e = $('crJalan'); if (e) e.textContent = teksJalan(); } };
    await Promise.all([satu(), satu()]);
    A.jalan = null; await muat();
    if (jadi.length) await siapkan(jadi.sort(function (a, b) { return urutan(a) < urutan(b) ? -1 : 1; }));
    var t = (jadi.length + tanpa.length ? fmt(jadi.length + tanpa.length) + ' pesanan ' + NP[p] + ' sudah diatur.' : '') + (tanpa.length ? ' ' + fmt(tanpa.length) + ' resinya belum keluar, tunggu sebentar lalu tekan "Ambil resi terbaru".' : '') + (gagal.length ? ' ' + fmt(gagal.length) + ' gagal: ' + gagal.slice(0, 3).map(function (g) { return g.no + ' (' + g.alasan + ')'; }).join(', ') + '.' : '');
    A.pesan = { buruk: !!gagal.length, t: ((A.pesan && A.pesan.buruk ? A.pesan.t + ' ' : '') + t).trim() }; gambar();
  }
  function kotakAtur() {
    var T = A.atur; if (!T) return '';
    if (T.muat) return '<div class="cd"><div class="ksg">Mengambil jadwal jemput dari Shopee…</div></div>';
    var n = T.G.reduce(function (a, g) { return a + g.L.length; }, 0), j = T.G.some(function (g) { return g.cara === 'pickup'; });
    return '<div class="cd" style="border:2px solid var(--navy,#172434)"><h3 style="margin:0 0 8px">Atur pengiriman ' + fmt(n) + ' pesanan ' + NP[T.p] + '</h3>' + T.G.map(function (g, i) {
      return '<div style="display:flex;gap:12px;flex-wrap:wrap;align-items:center;padding:8px 0;border-top:1px solid var(--garis)"><span style="flex:1 1 200px"><b>' + esc(g.eks) + '</b><small style="display:block;color:var(--abu)">' + fmt(g.L.length) + ' pesanan' + (n === 1 ? ' · ' + esc(g.L[0].no) : '') + '</small></span>' +
        (g.cara === 'pickup' ? '<label>Dijemput <select class="isian" data-cr-slot="' + i + '" style="width:auto;margin:0">' + g.slot.map(function (s, k) { return '<option value="' + k + '"' + (k === g.i ? ' selected' : '') + '>' + esc(hariTgl(s.tgl) + (s.teks ? ', ' + s.teks : '') + (s.saran && s.teks ? ' (disarankan)' : '')) + '</option>'; }).join('') + '</select></label>' : g.cara === 'toko' ? '<span>' + (g.ins ? 'Ojek online dipanggil untuk mengambil' : 'Drop-off atau dijemput: ikut setelan toko') + '</span>' : '<b style="color:#b45309">Antar sendiri ke agen, kurir ini tidak menjemput</b>') + '</div>'; }).join('') +
      (T.tolak.length ? '<p style="color:var(--merah);margin:8px 0">' + fmt(T.tolak.length) + ' pesanan tidak bisa diatur sekarang: ' + esc(T.tolak.slice(0, 3).map(function (x) { return x.no + ' (' + x.alasan + ')'; }).join(', ')) + '</p>' : '') +
      (n ? '<p style="margin:10px 0">Setelah ditekan, ' + NP[T.p] + ' langsung memproses pesanan ini dan <b>tidak bisa dibatalkan dari aplikasi</b>.</p>' : '') +
      '<div style="display:flex;gap:8px;flex-wrap:wrap">' + (n ? '<button type="button" class="tbl pri" id="crAturYa">' + (j ? 'Minta pickup' : 'Atur') + ' & cetak ' + fmt(n) + ' resi</button>' : '') + '<button type="button" class="tbl" id="crAturBatal">Batal</button></div></div>';
  }

  // ---------- Paket instan ----------
  function umur(w) { var m = Math.max(0, Math.round((Date.now() - Date.parse(w)) / 60000)); return m < 60 ? m + ' menit lalu' : m < 1440 ? Math.floor(m / 60) + ' jam ' + (m % 60) + ' menit lalu' : Math.floor(m / 1440) + ' hari lalu'; }
  function kotakInstan(mati) {
    var L = A.bd.filter(function (x) { return x.ins; }).map(function (x) { return { x: x, t: 'atur' }; }).concat(A.d.belum.filter(function (x) { return x.ins; }).map(function (x) { return { x: x, t: cetakan(x) ? 'cetak' : 'resi' }; }));
    if (!L.length) return '';
    return '<div class="cd" style="border:2px solid #d97706"><div class="kpl"><h3 style="color:#8a4b00">Paket instan: ' + fmt(L.length) + '</h3><span class="sb">diambil ojek online di lokasi, taruh terpisah</span></div><table class="tabel"><tbody>' + L.map(function (o) {
      var x = o.x, k = esc(x.p + '|' + x.no), tb = function (a, t, u) { return '<button type="button" class="tbl' + (u ? ' pri' : '') + '" data-cr-ins="' + a + '" data-k="' + k + '"' + mati + '>' + t + '</button>'; };
      return '<tr><td>' + KpSisa.titik(x.p) + '<b>' + esc(KpSisa.namaIns(x)) + '</b><small style="display:block">' + esc(isiBarang(x)) + '</small><small style="display:block;color:var(--abu)">' + NP[x.p] + ' ' + esc(x.no) + (x.resi ? ' · resi ' + esc(x.resi) : ' · masuk ' + umur(x.w)) + '</small></td><td class="r" style="vertical-align:middle">' +
        (o.t === 'atur' ? (bisaAtur(x.p) ? tb('atur', 'Panggil kurir & cetak', 1) : '<b>Atur di Master Online</b>') : o.t === 'resi' ? (bisa(x.p) ? tb('cetak', 'Cetak resi', 1) : '<b>Cetak lewat Master Online</b>') : '<small style="display:block">Sudah dicetak, belum discan</small>' + tb('cetak', 'Cetak ulang')) + '</td></tr>';
    }).join('') + '</tbody></table></div>';
  }
  function isiBarang(x) { return KpSisa.gabung(x.b).map(function (y) { return (y.k ? y.k + (y.w ? ' ' + y.w : '') : y.n) + ' ×' + fmt(y.q); }).join(', '); }

  function gambar() {
    if (!A.el) return;
    if (!A.d || !A.c) { A.el.innerHTML = A.galat ? '<div class="msg bad">Data gagal dimuat: ' + esc(A.galat) + '</div>' : '<div class="ksg">Memuat resi…</div>'; return; }
    // Belum ada resi tapi ada pesanan yang belum diatur: langsung buka tab itu supaya layar tidak terlihat kosong.
    if (!A.tabPilih && A.tab === 'belum' && !daftar(A.toko, 'belum').length && belumDiatur(A.toko).length) A.tab = 'atur';
    var ki = $('crKode'), kf = ki && document.activeElement === ki; if (ki && !A.cariJalan) A.kode = ki.value;
    var gl = A.el.querySelector('[data-cr-gulir]'), gs = gl ? gl.scrollTop : 0;
    var L = isiTab(), n = L.filter(terpilih).length, bd = belumDiatur(A.toko).length, bdLain = TOKO.reduce(function (a, p) { return a + (bisaAtur(p) ? 0 : belumDiatur(p).length); }, 0), kunci = !!(A.jalan || A.hasil || A.atur), ak = 'background:var(--navy,#172434);color:#fff;border-color:var(--navy,#172434)', mati = kunci ? ' disabled' : '';
    var h = (A.galat ? '<div class="msg bad">Sebagian data gagal dimuat, jadi angka di bawah bisa kurang. Tekan "Ambil resi terbaru". (' + esc(A.galat) + ')</div>' : '') + (A.pesan ? '<div class="msg ' + (A.pesan.buruk ? 'bad' : 'ok') + '">' + esc(A.pesan.t) + '</div>' : '') +
      (A.jalan ? '<div class="msg tunggu"><b id="crJalan" role="status">' + esc(teksJalan()) + '</b></div>' : '') + kotakHasil() + kotakAtur() + kotakSemua(mati) + kotakUlang(mati) + kotakInstan(mati) +
      '<div class="kp" style="margin:0 0 12px" role="group" aria-label="Pilih toko">' + TOKO.map(function (p) {
        var on = A.toko === p; return '<button type="button" class="kt" data-cr-toko="' + p + '" aria-pressed="' + on + '"' + mati + ' style="font:inherit;text-align:left;cursor:pointer' + (on ? ';border-color:var(--navy,#172434);box-shadow:inset 0 0 0 1px var(--navy,#172434)' : '') + '"><span class="l">' + KpSisa.titik(p) + NP[p] + '</span><span class="v angka">' + fmt(daftar(p, 'belum').length) + '</span><span class="k">' + (bisa(p) ? 'siap cetak' : 'cetak lewat Master Online dulu') + (belumDiatur(p).length ? ' · ' + fmt(belumDiatur(p).length) + ' pesanan baru' : '') + '</span></button>';
      }).join('') + '</div>' +
      '<p class="sb" style="margin:0 0 12px">' + (bdLain ? '<b>' + fmt(bdLain) + ' pesanan' + (bisaAtur('shopee') ? ' ' + TOKO.filter(function (p) { return !bisaAtur(p) && belumDiatur(p).length; }).map(function (p) { return NP[p]; }).join(' dan ') : '') + ' belum diatur pengirimannya.</b> Atur dulu di Master Online, resinya muncul di sini setelah itu. ' : '') + '<button type="button" class="tbl" id="crSegar" style="margin-left:4px">Ambil resi terbaru</button></p>' +
      '<div class="cd"><div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px">' + [['atur', '1. Pesanan baru'], ['belum', '2. Siap cetak'], ['sudah', '3. Sudah dicetak']].map(function (t) { return '<button type="button" class="tbl" data-cr-tab="' + t[0] + '" aria-pressed="' + (A.tab === t[0]) + '"' + mati + (A.tab === t[0] ? ' style="' + ak + '"' : '') + '>' + t[1] + ' (' + fmt(t[0] === 'atur' ? bd : daftar(A.toko, t[0]).length) + ')</button>'; }).join('') + '</div>';
    if (!bisa(A.toko)) h += '<div class="msg tunggu">Resi Tokopedia belum bisa dicetak dari sini karena izinnya belum aktif. Sementara cetak lewat Master Online, lalu tekan "Tandai sudah dicetak".</div>';
    if (!L.length) h += '<div class="ksg">' + (A.tab === 'atur' ? 'Tidak ada pesanan baru ' + NP[A.toko] + '. Semua sudah diatur pengirimannya.' : A.tab === 'belum' && bd ? 'Belum ada resi yang bisa dicetak. ' + fmt(bd) + ' pesanan ' + NP[A.toko] + ' sudah masuk, tapi pengirimannya belum diatur' + '. Buka tab 1. Pesanan baru.' : A.tab === 'belum' ? 'Semua resi ' + NP[A.toko] + ' sudah dicetak.' : 'Belum ada resi yang dicetak.') + '</div>';
    else {
      var baca = A.tab === 'atur' && !bisaAtur(A.toko);   // pengiriman toko ini belum dibuka dari aplikasi: hanya daftar
      h += baca ? '<div class="msg tunggu">Atur pengiriman pesanan ini di Master Online. Setelah itu resinya pindah sendiri ke tab 2. Siap cetak.</div>' : '<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:8px">' + (A.jalan ? '' :
        (A.tab === 'atur' ? '<button type="button" class="tbl pri" id="crAtur"' + (n && !kunci ? '' : ' disabled') + '>' + teksAtur(n) + '</button>' : bisa(A.toko) ? '<button type="button" class="tbl pri" id="crCetak"' + (n && !kunci ? '' : ' disabled') + '>' + (A.tab === 'sudah' ? 'Cetak ulang ' : 'Cetak ') + fmt(Math.min(n, MAKS)) + ' resi</button>' : '') +
        (A.tab === 'belum' ? '<button type="button" class="tbl" id="crTandai"' + (n && !kunci ? '' : ' disabled') + '>Tandai sudah dicetak</button>' : '') + (A.tab === 'sudah' ? '<button type="button" class="tbl" id="crDaftarSaja"' + (n && !kunci ? '' : ' disabled') + '>Cetak daftar barang saja</button>' : '') + (A.tab !== 'atur' && A.toko !== 'shopee' && A.toko !== 'kilat' ? '<label style="display:flex;gap:6px;align-items:center;font-weight:600"><input type="checkbox" id="crPakai"' + (pakaiDaftar() ? ' checked' : '') + mati + '> Sertakan daftar barang</label>' : '') + '<label style="display:flex;gap:6px;align-items:center;font-weight:600"><input type="checkbox" id="crSemua"' + (n === L.length ? ' checked' : '') + mati + '> Pilih semua</label>' + (A.tab !== 'atur' && n > MAKS ? '<span class="sb">paling banyak ' + MAKS + ' sekali cetak</span>' : '') + (A.tab === 'atur' && mode(A.toko) === 'uji' ? '<span class="sb">Coba 1 pesanan dulu. Setelah berhasil, bisa sampai 50 sekali atur.</span>' : '')) + '</div>';
      h += '<div data-cr-gulir style="max-height:560px;overflow:auto"><table class="tabel"><tbody>' + L.map(function (x) {
          var c = cetakan(x), k = esc(x.p + '|' + x.no);
          return '<tr>' + (baca ? '' : '<td style="width:34px;vertical-align:top"><input type="checkbox" data-cr-p="' + k + '"' + (terpilih(x) ? ' checked' : '') + mati + ' aria-label="Pilih ' + esc(x.resi || x.no) + '"></td>') + '<td><b>' + esc(isiBarang(x)) + '</b><small style="display:block;color:var(--abu)">' + (x.resi ? 'resi ' + esc(x.resi) + ' · ' + wita(x.w) : 'pesanan ' + esc(x.no) + ' · masuk ' + wita(x.w) + (x.eks ? ' · ' + esc(x.eks) : '') + (x.batas ? ' · kirim sebelum ' + wita(x.batas) : '')) + (x.lewat ? ' · <b style="color:var(--merah)">dari hari sebelumnya</b>' : '') + (c ? ' · ' + (c.kali ? 'dicetak ' + (c.kali > 1 ? fmt(c.kali) + ' kali, terakhir ' : '') : 'ditandai ') + wita(c.w) + (c.oleh ? ' ' + esc(c.oleh) : '') : '') + '</small></td></tr>';
        }).join('') + '</tbody></table></div>';
    }
    A.el.innerHTML = h + '</div>';
    gl = A.el.querySelector('[data-cr-gulir]'); if (gl) gl.scrollTop = gs;
    if (kf) fokusCari();
    if ($('crKode')) $('crKode').onkeydown = function (e) { if (e.key === 'Enter') { e.preventDefault(); cariUlang(this.value); } };
    if ($('crCari')) $('crCari').onclick = function () { cariUlang($('crKode').value); };
    A.el.querySelectorAll('[data-cr-ulang]').forEach(function (b) { b.onclick = function () { var g = grupUlang()[+b.getAttribute('data-cr-ulang')]; if (g) { A.ulang = null; siapkan(g); } }; });
    if ($('crAtur')) $('crAtur').onclick = function () { mulaiAtur(L.filter(terpilih)); };
    if ($('crAturYa')) $('crAturYa').onclick = function () { this.disabled = true; jalankanAtur(); };
    if ($('crAturBatal')) $('crAturBatal').onclick = function () { A.atur = null; gambar(); };
    A.el.querySelectorAll('[data-cr-slot]').forEach(function (b) { b.onchange = function () { A.atur.G[+b.getAttribute('data-cr-slot')].i = +b.value; }; });
    A.el.querySelectorAll('[data-cr-ins]').forEach(function (b) { b.onclick = function () { var k = b.getAttribute('data-k'), x = A.bd.concat(A.d.belum).filter(function (y) { return y.p + '|' + y.no === k; })[0]; if (!x) return; if (b.getAttribute('data-cr-ins') === 'atur') mulaiAtur([x]); else siapkan([x]); }; });
    A.el.querySelectorAll('[data-cr-toko]').forEach(function (b) { b.onclick = function () { A.toko = b.getAttribute('data-cr-toko'); A.tab = 'belum'; A.tabPilih = false; A.aturPilih = {}; A.pesan = null; gambar(); }; });
    A.el.querySelectorAll('[data-cr-tab]').forEach(function (b) { b.onclick = function () { A.tab = b.getAttribute('data-cr-tab'); A.tabPilih = true; A.pesan = null; gambar(); }; });
    var ubah = function (k, v) { if (A.tab === 'belum') { if (v) delete A.lepas[k]; else A.lepas[k] = 1; } else if (A.tab === 'atur') { if (mode(A.toko) === 'uji' && v) A.aturPilih = {}; if (v) A.aturPilih[k] = 1; else delete A.aturPilih[k]; } else if (v) A.pilih[k] = 1; else delete A.pilih[k]; };
    var ringkas = function () { var m = L.filter(terpilih).length, t = $('crCetak'), u = $('crAtur'); if (u) { u.disabled = !m; u.textContent = teksAtur(m); if (mode(A.toko) === 'uji') A.el.querySelectorAll('[data-cr-p]').forEach(function (b) { b.checked = !!A.aturPilih[b.getAttribute('data-cr-p')]; }); } if (t) { t.disabled = !m; t.textContent = (A.tab === 'sudah' ? 'Cetak ulang ' : 'Cetak ') + fmt(Math.min(m, MAKS)) + ' resi'; } if ($('crTandai')) $('crTandai').disabled = !m; if ($('crDaftarSaja')) $('crDaftarSaja').disabled = !m; if ($('crSemua')) $('crSemua').checked = m === L.length; };
    A.el.querySelectorAll('[data-cr-p]').forEach(function (b) { b.onchange = function () { ubah(b.getAttribute('data-cr-p'), b.checked); ringkas(); }; });
    if ($('crSemua')) $('crSemua').onchange = function () { var v = this.checked; L.forEach(function (x) { ubah(x.p + '|' + x.no, v); }); gambar(); };
    if ($('crDaftarSaja')) $('crDaftarSaja').onclick = function () { daftarSaja(L.filter(terpilih)); };
    if ($('crPakai')) $('crPakai').onchange = function () { try { localStorage.setItem('crDaftar', this.checked ? 'ya' : 'tidak'); } catch (e) { } };
    if ($('crCetak')) $('crCetak').onclick = function () { siapkan(); };
    A.el.querySelectorAll('[data-cr-semua]').forEach(function (b) { b.onclick = function () { var p = b.getAttribute('data-cr-semua'); A.toko = p; A.tab = 'belum'; siapkan(siapToko(p)); }; });
    if ($('crTandai')) $('crTandai').onclick = function () {
      var b = this, no = L.filter(terpilih).slice(0, 300);
      if (b.getAttribute('data-yakin') !== '1') { b.setAttribute('data-yakin', '1'); b.textContent = 'Yakin? ' + fmt(no.length) + ' resi sudah dicetak di Master Online'; return; }
      b.disabled = true; catat(no, true);
    };
    var selesai = async function (T, b) { b.disabled = true; if (await catat(T, false)) { T.forEach(function (x) { delete A.pilih[x.p + '|' + x.no]; }); buang(); gambar(); } };
    if ($('crSelesai')) $('crSelesai').onclick = function () { selesai(A.hasil.L, this); };
    if ($('crSampai')) { $('crSampai').onclick = function () { var z = sampaiResi($('crAkhir').value); if (z.L) selesai(z.L, this); else { $('crAkhirGalat').textContent = z.t; $('crAkhir').select(); } }; $('crAkhir').onkeydown = function (e) { if (e.key === 'Enter') { e.preventDefault(); $('crSampai').click(); } }; }
    if ($('crLagi')) $('crLagi').onclick = cetak;
    if ($('crBatal')) $('crBatal').onclick = function () { buang(); gambar(); };
    if ($('crSegar')) $('crSegar').onclick = async function () { var b = this; b.disabled = true; b.textContent = 'Mengambil…'; var r = await rpc('kp_resi_cari'); if (r.error) { A.pesan = { buruk: true, t: r.error.message }; gambar(); return; } setTimeout(muat, 9000); };
  }

  function segarkan() { if (A.el && A.el.offsetParent !== null && !document.hidden && !A.jalan && !A.hasil && !A.atur && !A.el.querySelector('[data-yakin]')) muat(); }
  // Dibuka dari Dasbor pesanan: langsung ke tab dan toko yang masih ada pekerjaannya. Tidak mengganggu cetak yang sedang berjalan.
  function tuju(tab, toko) { if (A.jalan || A.hasil || A.atur) return; if (toko) A.toko = toko; A.tab = tab; A.tabPilih = true; A.aturPilih = {}; A.pesan = null; }
  window.CetakResi = { ulang: function (no) { if (!A.jalan && !A.hasil && !A.atur) cariUlang(no); }, segarkan: segarkan, ambil: ambil, tuju: tuju, gambar: function (el, sb) {
    A.el = el; A.sb = sb; gambar(); muat();
    // Data disegarkan tiap menit selama halaman terbuka, dan langsung saat ada paket instan baru (kpinstan.js).
    if (!A.detak) A.detak = setInterval(segarkan, 60000);
  }, _A: A };
})();
