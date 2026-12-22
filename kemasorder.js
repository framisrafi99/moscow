/* =====================================================================
   KEMAS ORDER consignment & reseller dengan scan - 23 Des 2026
   Scan barcode order (lembar packing / invoice) -> isi order terbuka -> scan tiap barang -> lengkap -> kirim. Jumlah yang dikirim = hasil scan.
   Data: rpc order_kemas_daftar, order_kemas_kirim (sql/365). Dipakai Gudang Utama (form-app.js) dan Kantor Packing. Butuh jsbarcode128.js untuk lembar packing.
   Satu kotak: label 4 angka = barang; 1-3 angka + Enter = jumlah barang terakhir; nama barang = cari di order ini.
   Hitungan tersimpan di komputer ini per order, jadi boleh dilanjutkan nanti.
   ===================================================================== */
(function () {
  'use strict';
  var JEDA = 700, A = { el: null, sb: null, d: null, no: '', S: null, info: null, cari: '', kirim: false, kurang: null, galat: '', akhir: null, suara: null, bs: '', bsJalan: false };   // S: {H: {kw: {n, m}}, salah, tok, T, F}
  var CSS = '.ko-i{width:100%;height:56px;font-size:20px!important;font-weight:700;margin:0}.ko-h{border-radius:14px;padding:14px 18px;background:var(--garis2)}.ko-h h4{margin:0;font-size:20px}.ko-h p{margin:3px 0 0}.ko-h.ok{background:var(--hijauMuda);color:var(--hijau)}.ko-h.bad{background:var(--merahMuda);color:var(--merah)}' +
    '.ko-r{display:flex;align-items:center;gap:12px;padding:10px 8px;border-top:1px solid var(--garis2)}.ko-r .n{flex:1;min-width:0}.ko-r .n b{font-size:15.5px}.ko-r .n .w{display:inline-block;margin-left:6px;padding:1px 9px;border-radius:99px;background:var(--biruMuda);color:var(--biruTua);font-weight:800;font-size:13px}.ko-r small{display:block;color:var(--abu)}.ko-r small.m{color:var(--merah);font-weight:700}.ko-r .q{font-size:19px;font-weight:800;white-space:nowrap;text-align:right}.ko-r .q small{font-size:12px;font-weight:600}.ko-r.beres{background:var(--hijauMuda)}.ko-r.beres .q{color:var(--hijau)}.ko-r.aktif{box-shadow:inset 3px 0 0 var(--biru)}' +
    '.ko-p{height:8px;border-radius:99px;background:var(--garis2);overflow:hidden}.ko-p i{display:block;height:100%;background:var(--hijau)}.ko-f{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px}.ko-f .isian{margin:4px 0 0}@media (max-width:640px){.ko-f{grid-template-columns:1fr}.ko-r{flex-wrap:wrap}.ko-r .n{flex-basis:62%}}';
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function fmt(n) { return Math.round(Number(n) || 0).toLocaleString('id-ID'); }
  function $(i) { return document.getElementById(i); }
  function tgl(t) { var p = String(t || '').split('-'); return p.length === 3 ? +p[2] + '/' + +p[1] + '/' + p[0] : ''; }
  function jam(w) { var d = new Date(Date.parse(w) + 8 * 36e5).toISOString(); return d.slice(8, 10) + '/' + d.slice(5, 7) + ' ' + d.slice(11, 16).replace(':', '.'); }
  function acak() { return 'KO' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 12); }
  function bunyi(j) { try { var c = A.suara = A.suara || new (window.AudioContext || window.webkitAudioContext)(); (j === 'salah' ? [[240, 0, .5]] : j === 'lengkap' ? [[1250, 0, .09], [1650, .12, .16]] : [[1250, 0, .08]]).forEach(function (n) { var o = c.createOscillator(), g = c.createGain(), t = c.currentTime + n[1]; o.type = 'square'; o.frequency.value = n[0]; g.gain.value = .08; o.connect(g); g.connect(c.destination); o.start(t); o.stop(t + n[2]); }); } catch (e) { } }
  function info(j, h, p) { A.info = { j: j, h: h, p: p || '' }; if (j === 'bad') bunyi('salah'); }
  function fokus() { var i = $('koKode'); if (i) try { i.focus({ preventScroll: true }); } catch (e) { } }

  function order(no) { return A.d ? A.d.order.filter(function (o) { return o.no === (no || A.no); })[0] : null; }
  function kw(x) { return x.k + '|' + x.w; }
  function sisa(x) { return Math.max(0, x.q - x.kirim); }
  function daftarIsi(o) { return o.isi.filter(function (x) { return sisa(x) > 0; }); }
  function n(x) { var h = A.S && A.S.H[kw(x)]; return h ? h.n : 0; }
  function beres(x) { return n(x) === sisa(x); }
  function nmB(x) { return x.n + (x.w ? ' ' + x.w : ''); }
  // Barcode order: RO-261201-001 atau INV-261201-001; tanda hubung boleh hilang.
  function noOrder(t) { var m = /^(?:RO|INV)\W?(\d{6})\W?(\d{3,4})$/i.exec(t); return m ? 'RO-' + m[1] + '-' + m[2] : ''; }

  function kunci(no) { return 'orderKemas:' + no; }
  function simpanS() { try { localStorage.setItem(kunci(A.no), JSON.stringify(A.S)); } catch (e) { } }
  function muatS(no) { var s = null; try { s = JSON.parse(localStorage.getItem(kunci(no)) || 'null'); } catch (e) { } return s && s.H && s.tok ? s : { H: {}, salah: 0, tok: acak(), T: null, F: {} }; }
  function adaDraf(no) { var s = null; try { s = JSON.parse(localStorage.getItem(kunci(no)) || 'null'); } catch (e) { } return !!(s && s.H && Object.keys(s.H).length); }
  function buka(no) {
    var o = order(no); A.cari = '';
    if (!A.d.mode) { info('bad', 'Belum dibuka untuk akun ini', 'Kirim order dari menu Order toko & reseller seperti biasa.'); return gambar(); }
    if (!o) { var s = A.d.selesai.filter(function (x) { return x.no === no; })[0]; info('bad', no + ' tidak ada di daftar', s ? 'Order ini sudah dikirim ' + jam(s.w) + ' oleh ' + s.oleh + ' (' + s.sj + ').' : 'Order belum disetujui, sudah dikirim semua, atau dibatalkan.'); return gambar(); }
    A.no = no; A.S = muatS(no); A.kurang = null; A.info = null; A.akhir = null; gambar();
  }

  function hitung(x, jml, manual) {
    var s = sisa(x), h = A.S.H[kw(x)] || { n: 0, m: 0 };
    if (jml > s) { A.S.salah++; simpanS(); info('bad', 'Kelebihan: ' + nmB(x), 'Order ini cuma butuh ' + fmt(s) + (x.kirim ? ' lagi' : '') + '. Barangnya jangan dimasukkan.'); return; }
    if (manual) h.m = 1; h.n = jml; A.S.H[kw(x)] = h; A.S.akhir = kw(x); A.kurang = null; simpanS();
    var semua = daftarIsi(order()).every(beres); info('ok', nmB(x) + ': ' + fmt(jml) + ' dari ' + fmt(s), semua ? 'Semua barang sudah lengkap. Isi data pengiriman di bawah lalu kirim.' : jml < s ? 'Hitung barangnya, ketik jumlahnya, lalu Enter.' : 'Lengkap. Lanjut barang berikutnya.'); bunyi(semua ? 'lengkap' : 'ok');
  }
  function scan(t) {
    t = String(t || '').trim(); if (!t || A.kirim || !A.d) return; var no = noOrder(t); A.cari = '';
    if (no) { if (A.no && no !== A.no) { info('bad', 'Order ' + A.no + ' masih terbuka', 'Tekan "Tutup order" dulu, lalu scan ' + no + '. Hitungannya tetap tersimpan.'); return gambar(); } return buka(no); }
    if (!A.no) { info('bad', 'Scan barcode order dulu', 'Barcode ada di lembar packing atau invoice. Bisa juga tekan ordernya di bawah.'); return gambar(); }
    if (A.S.T) { info('bad', 'Kiriman tadi belum pasti tersimpan', 'Tekan kirim sekali lagi dulu.'); return gambar(); }
    var L = daftarIsi(order());
    if (/^\d{4}$/.test(t)) {
      var x = L.filter(function (y) { return y.bc === t; })[0], s = Date.now();
      if (!x) { var z = order().isi.filter(function (y) { return y.bc === t; })[0]; A.S.salah++; simpanS(); info('bad', z ? nmB(z) + ' sudah terkirim' : 'SALAH BARANG, tidak ada di order ini', z ? 'Barang ini sudah dikirim sebelumnya, tidak perlu lagi.' : 'Label ' + t + '. Sisihkan barangnya. Cek juga warna dan ukurannya.'); return gambar(); }
      if (A.akhir && A.akhir.k === t && s - A.akhir.w < JEDA) return gambar(); A.akhir = { k: t, w: s }; hitung(x, n(x) + 1); return gambar();
    }
    if (/^\d{1,3}$/.test(t)) {
      var a = L.filter(function (y) { return kw(y) === A.S.akhir; })[0]; if (!a) info('bad', 'Scan barangnya dulu', 'Setelah itu baru ketik jumlahnya.'); else if (+t < 1) { delete A.S.H[kw(a)]; simpanS(); info('ok', nmB(a) + ' dikosongkan', ''); } else hitung(a, +t); return gambar();
    }
    if (/^\d+$/.test(t)) { info('bad', t + ' bukan label barang', 'Label barang selalu 4 angka.'); return gambar(); }
    A.cari = t; gambar();
  }

  // ---------- Tampilan ----------
  function kotakScan(ph) { return '<input class="isian ko-i" id="koKode" autocomplete="off" placeholder="' + ph + '" aria-label="' + ph + '"><div id="koInfo" role="status">' + (A.info ? '<div class="ko-h ' + A.info.j + '"><h4>' + esc(A.info.h) + '</h4>' + (A.info.p ? '<p>' + esc(A.info.p) + '</p>' : '') + '</div>' : '') + '</div>'; }
  // Batalkan sisa: hanya manajemen, hanya order yang sebagian barangnya sudah dikirim (sql/366).
  function batalSisa(o) {
    if (!A.d.mgmt || !o.isi.some(function (x) { return x.kirim > 0; })) return '';
    if (A.bs !== o.no) return '<div style="padding:0 8px 10px"><button type="button" class="tbl kcl mer" data-ko-bs="' + esc(o.no) + '">Batalkan sisa ' + fmt(o.sisa) + ' pcs</button></div>';
    return '<div class="msg w" style="margin:0 8px 12px"><b>Barang ini tidak jadi dikirim:</b>' + daftarIsi(o).map(function (x) { return '<br>' + esc(nmB(x)) + ' ' + fmt(sisa(x)) + ' pcs'; }).join('') + '<br>Stok tidak berubah. Setelah ini tokonya bisa konfirmasi terima.' + (o.tp === 'Consignment' ? '' : ' Total invoice ikut berkurang.') +
      '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px"><button type="button" class="tbl mer" id="koBsYa"' + (A.bsJalan ? ' disabled' : '') + '>' + (A.bsJalan ? 'Membatalkan…' : 'Ya, batalkan sisanya') + '</button><button type="button" class="tbl" id="koBsTidak"' + (A.bsJalan ? ' disabled' : '') + '>Tidak jadi</button></div></div>';
  }
  async function kirimBatal() {
    if (A.bsJalan || !A.bs) return; var no = A.bs; A.bsJalan = true; gambar();
    var r; try { r = await A.sb.rpc('order_batal_sisa', { p_no: no }); } catch (e) { r = { error: { message: 'internet terputus' } }; }
    A.bsJalan = false; var d = r.data;
    if (r.error) info('bad', 'Belum pasti dibatalkan', r.error.message + '. Muat ulang untuk melihat hasilnya.');
    else if (d && d.ok) { A.bs = ''; try { localStorage.removeItem(kunci(no)); } catch (e) { } info('ok', 'Sisa order ' + no + ' dibatalkan', d.pesan + (d.bayar && +d.baru !== +d.lama ? ' Order ini sudah ada pembayarannya: total turun dari Rp ' + fmt(d.lama) + ' menjadi Rp ' + fmt(d.baru) + ', cek kelebihan bayarnya.' : '')); }
    else { A.bs = ''; info('bad', 'Tidak dibatalkan', (d && d.pesan) || 'Coba lagi.'); }
    await muat();
  }
  function layarDaftar() {
    var L = A.d.order, S = A.d.selesai;
    return '<div class="cd"><div class="kpl"><h3>Scan barcode order</h3></div>' + kotakScan('Scan barcode di lembar packing atau invoice') + '</div>' +
      '<div class="cd"><div class="kpl"><h3>Order siap dikemas (' + fmt(L.length) + ')</h3></div>' + (L.length ? '<div>' + L.map(function (o) { var I = daftarIsi(o), sb = o.isi.length > I.length || o.isi.some(function (x) { return x.kirim > 0; }), krg = I.filter(function (x) { return x.s < sisa(x); }).length;
        return '<div class="ko-r"><div class="n"><b>' + esc(o.pl) + '</b><small>' + esc(o.no) + ' · ' + tgl(o.t) + ' · ' + fmt(I.length) + ' jenis, ' + fmt(o.sisa) + ' pcs' + (sb ? ' belum dikirim' : '') + '</small>' + (krg ? '<small class="m">' + fmt(krg) + ' jenis stoknya belum cukup di Gudang Utama</small>' : '') + (adaDraf(o.no) ? '<small style="color:var(--biruTua);font-weight:700">sedang dikemas di komputer ini</small>' : '') + '</div><button type="button" class="tbl kcl" data-ko-cetak="' + esc(o.no) + '">Cetak lembar</button><button type="button" class="tbl kcl pri" data-ko-buka="' + esc(o.no) + '">Kemas</button></div>' + batalSisa(o); }).join('') + '</div>' : '<div class="ksg">Tidak ada order yang menunggu dikirim.</div>') + '</div>' +
      (S.length ? '<div class="cd"><div class="kpl"><h3>Sudah dikirim dengan scan</h3></div><div style="overflow-x:auto"><table class="tabel"><tbody>' + S.map(function (x) { return '<tr><td><b>' + esc(x.pl || x.no) + '</b><small style="display:block;color:var(--abu)">' + esc(x.no) + ' · ' + esc(x.sj) + '</small></td><td>' + jam(x.w) + '<small style="display:block;color:var(--abu)">' + esc(x.oleh || '') + '</small></td><td class="r"><b>' + fmt(x.pcs) + '</b> pcs<small style="display:block;color:var(--abu)">' + [x.sebagian ? 'sebagian' : 'lengkap', x.manual ? fmt(x.manual) + ' pcs tanpa scan' : '', x.salah ? fmt(x.salah) + ' salah scan' : ''].filter(Boolean).join(' · ') + '</small></td></tr>'; }).join('') + '</tbody></table></div></div>' : '');
  }
  function hasilCari() {
    if (!A.cari || !/[a-z]/i.test(A.cari)) return ''; var K = A.cari.toLowerCase().split(/\s+/).filter(Boolean), H = daftarIsi(order()).filter(function (x) { var s = (x.k + ' ' + x.n + ' ' + x.w).toLowerCase(); return K.every(function (k) { return s.indexOf(k) > -1; }); });
    return H.length ? '<div>' + H.map(function (x) { return '<div class="ko-r"><div class="n"><b>' + esc(x.n) + '</b>' + (x.w ? '<span class="w">' + esc(x.w) + '</span>' : '') + '<small>' + esc(x.k) + '</small></div><button type="button" class="tbl kcl" data-ko-m="' + esc(kw(x)) + '">Pilih tanpa scan</button></div>'; }).join('') + '</div>' : '<p class="sb" style="margin:0">Tidak ada barang dengan nama itu di order ini.</p>';
  }
  function layarOrder(o) {
    var L = daftarIsi(o), B = L.filter(beres).length, dapat = L.reduce(function (a, x) { return a + n(x); }, 0), F = A.S.F || {}, semua = B === L.length, stk = L.filter(function (x) { return n(x) > x.s; });
    var urut = L.slice().sort(function (a, b) { var p = function (x) { return kw(x) === A.S.akhir ? 0 : beres(x) ? 2 : 1; }; return p(a) - p(b); });
    return '<div class="cd"><div class="kpl"><h3>' + esc(o.pl) + '</h3><button type="button" class="tbl kcl" id="koTutup">Tutup order</button></div><p class="sb" style="margin:0">' + esc(o.no) + ' · ' + tgl(o.t) + (o.c ? '<br>Catatan: ' + esc(o.c) : '') + '</p>' + kotakScan('Scan label barang') + '<div id="koCari">' + hasilCari() + '</div>' +
      '<div><div style="display:flex;justify-content:space-between;gap:10px;margin-bottom:6px"><b>' + fmt(B) + ' dari ' + fmt(L.length) + ' jenis lengkap</b><span>' + fmt(dapat) + ' dari ' + fmt(o.sisa) + ' pcs</span></div><div class="ko-p"><i style="width:' + (o.sisa ? dapat / o.sisa * 100 : 0) + '%"></i></div></div></div>' +
      '<div class="cd"><div class="kpl"><h3>Isi order</h3><span class="sb">Scan 1 kali, lalu ketik jumlahnya</span></div><div>' + urut.map(function (x) { var h = A.S.H[kw(x)];
        return '<div class="ko-r' + (beres(x) ? ' beres' : '') + (kw(x) === A.S.akhir ? ' aktif' : '') + '"><div class="n"><b>' + esc(x.n) + '</b>' + (x.w ? '<span class="w">' + esc(x.w) + '</span>' : '') + '<small>' + esc(x.k) + (x.kirim ? ' · sudah dikirim ' + fmt(x.kirim) : '') + (h && h.m ? ' · dipilih tanpa scan' : '') + '</small>' + (x.s < sisa(x) ? '<small class="m">Stok Gudang Utama cuma ' + fmt(x.s) + '</small>' : '') + '</div><div class="q">' + fmt(n(x)) + ' / ' + fmt(sisa(x)) + '<small>' + (beres(x) ? 'lengkap' : n(x) ? 'kurang ' + fmt(sisa(x) - n(x)) : 'belum') + '</small></div></div>'; }).join('') + '</div></div>' +
      '<div class="cd"><div class="kpl"><h3>Kirim</h3></div>' + (stk.length ? '<div class="msg w" style="margin:0"><b>Stok Gudang Utama di sistem kurang</b> untuk ' + stk.map(function (x) { return esc(nmB(x)) + ' (ada ' + fmt(x.s) + ')'; }).join(', ') + '. Hitung lagi. Kalau barangnya memang ada, biasanya hasil produksinya belum dilaporkan.</div>' : '') +
      '<div class="ko-f"><label class="sb">Kurir (boleh kosong)<input class="isian" data-ko-f="kurir" maxlength="60" value="' + esc(F.kurir || '') + '"></label><label class="sb">No. resi (boleh kosong)<input class="isian" data-ko-f="resi" maxlength="60" value="' + esc(F.resi || '') + '"></label><label class="sb">Ongkir (boleh kosong)<input class="isian" data-ko-f="ongkir" inputmode="numeric" maxlength="12" value="' + esc(F.ongkir || '') + '"></label></div>' +
      (A.kurang ? '<div class="msg w" style="margin:0"><b>Belum lengkap:</b>' + A.kurang.map(function (y) { return '<br>' + esc(y.t) + ' kurang ' + fmt(y.kurang); }).join('') + '<br>Yang kurang tetap tercatat sebagai sisa order.<br><button type="button" class="tbl pri" id="koSebagian" style="margin-top:8px"' + (A.kirim ? ' disabled' : '') + '>Ya, kirim sebagian dulu</button></div>' : '') +
      '<button type="button" class="tbl pri lebar" id="koKirim"' + (A.kirim || A.kurang || (!A.S.T && (!dapat || stk.length)) ? ' disabled' : '') + '>' + (A.kirim ? 'Menyimpan…' : A.S.T ? 'Kirim sekali lagi' : semua ? 'Kirim ' + fmt(dapat) + ' pcs ke ' + esc(o.pl) : 'Kirim ' + fmt(dapat) + ' dari ' + fmt(o.sisa) + ' pcs') + '</button><p class="sb" style="margin:0">Setelah dikirim, stok Gudang Utama berkurang sesuai hasil scan.</p></div>';
  }
  function gambar() {
    if (!A.el) return;
    if (!A.d) { A.el.innerHTML = A.galat ? '<div class="msg bad">Order gagal dimuat: ' + esc(A.galat) + '</div><button type="button" class="tbl" id="koUlang">Coba lagi</button>' : '<div class="ksg">Memuat order…</div>'; if ($('koUlang')) $('koUlang').onclick = muat; return; }
    var o = A.no ? order() : null; if (A.no && !o) { A.no = ''; A.S = null; }
    var kunciUji = A.d.mode ? (A.d.mode === 'uji' ? '<div class="msg tunggu">Masa uji, hanya akun manajemen. Order yang dikirim dari sini <b>benar-benar mengurangi stok</b>, jadi jangan dikirim lagi dari menu Order toko &amp; reseller.</div>' : '') : '<div class="msg tunggu">Kemas order dengan scan sedang diuji manajemen. Untuk sementara order tetap dikirim dari menu Order toko &amp; reseller. Lembar packing sudah boleh dicetak dari sini.</div>';
    A.el.innerHTML = kunciUji + (A.galat ? '<div class="msg w">Data belum bisa diperbarui: ' + esc(A.galat) + '</div>' : '') + (o ? layarOrder(o) : layarDaftar());
    var k = $('koKode'); k.value = A.cari; k.onkeydown = function (e) { if (e.key === 'Enter') { e.preventDefault(); scan(k.value); } };
    var pilihan = function () { A.el.querySelectorAll('[data-ko-m]').forEach(function (b) { b.onclick = function () { var x = daftarIsi(order()).filter(function (y) { return kw(y) === b.getAttribute('data-ko-m'); })[0]; A.cari = ''; if (!x || A.S.T) return; if (n(x) >= sisa(x)) { A.S.akhir = kw(x); info('ok', nmB(x) + ' sudah lengkap', ''); } else hitung(x, n(x) + 1, true); gambar(); }; }); }; pilihan();
    if (o) k.oninput = function () { A.cari = k.value; $('koCari').innerHTML = hasilCari(); pilihan(); };
    A.el.querySelectorAll('[data-ko-buka]').forEach(function (b) { b.onclick = function () { buka(b.getAttribute('data-ko-buka')); try { window.scrollTo(0, 0); } catch (e) { } }; b.disabled = !A.d.mode; });
    A.el.querySelectorAll('[data-ko-bs]').forEach(function (b) { b.onclick = function () { if (A.bsJalan) return; A.bs = b.getAttribute('data-ko-bs'); A.info = null; gambar(); }; });
    if ($('koBsYa')) $('koBsYa').onclick = kirimBatal; if ($('koBsTidak')) $('koBsTidak').onclick = function () { A.bs = ''; gambar(); };
    A.el.querySelectorAll('[data-ko-cetak]').forEach(function (b) { b.onclick = function () { cetak(order(b.getAttribute('data-ko-cetak'))); }; });
    A.el.querySelectorAll('[data-ko-f]').forEach(function (i) { i.oninput = function () { A.S.F = A.S.F || {}; A.S.F[i.getAttribute('data-ko-f')] = i.value; simpanS(); }; });
    if ($('koTutup')) $('koTutup').onclick = function () { if (A.kirim) return; if (!Object.keys(A.S.H).length && !A.S.T) try { localStorage.removeItem(kunci(A.no)); } catch (e) { } A.no = ''; A.S = null; A.info = null; A.cari = ''; gambar(); };
    if ($('koKirim')) $('koKirim').onclick = function () { kirim(false); }; if ($('koSebagian')) $('koSebagian').onclick = function () { kirim(true); };
    fokus();
  }
  async function kirim(sebagian) {
    if (A.kirim || !A.S) return; var o = order(), L = daftarIsi(o), F = A.S.F || {}, T = A.S.T;
    if (!T) {
      var K = L.filter(function (x) { return n(x) < sisa(x); });
      if (K.length && !sebagian) { A.kurang = K.map(function (x) { return { t: nmB(x), kurang: sisa(x) - n(x) }; }); return gambar(); }
      T = { p_no: o.no, p_items: L.filter(function (x) { return n(x) > 0; }).map(function (x) { return { k: x.k, w: x.w, q: n(x), m: A.S.H[kw(x)].m ? n(x) : 0 }; }), p_sebagian: !!sebagian, p_salah: A.S.salah || 0, p_kurir: F.kurir || '', p_resi: F.resi || '', p_ongkir: F.ongkir || '', p_catatan: '', p_token: A.S.tok };
      if (!T.p_items.length) return; A.S.T = T; simpanS();   // jawaban bisa terputus: yang diulang persis sama, server tidak mencatat dua kali
    }
    A.kirim = true; A.kurang = null; gambar(); var no = A.no, r; try { r = await A.sb.rpc('order_kemas_kirim', T); } catch (e) { r = { error: { message: 'internet terputus' } }; }
    A.kirim = false; var d = r.data;
    if (r.error) { info('bad', 'Belum pasti tersimpan', r.error.message + '. Tekan kirim sekali lagi; aman, tidak tercatat dua kali.'); return gambar(); }
    if (d && d.ok) { try { localStorage.removeItem(kunci(no)); } catch (e) { } A.no = ''; A.S = null; A.kurang = null; info('ok', 'Order ' + no + ' terkirim', d.pesan); bunyi('lengkap'); return muat(); }
    A.S.T = null; A.kurang = null; simpanS(); info('bad', 'Belum terkirim', (d && d.pesan) || 'Coba lagi.'); return muat();
  }
  function cetak(o) {
    if (!o) return; var L = daftarIsi(o), svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    try { window.JsBarcode(svg, o.no, { format: 'CODE128', displayValue: true, fontSize: 15, margin: 0, width: 2, height: 54 }); } catch (e) { info('bad', 'Barcode gagal dibuat', 'Muat ulang halaman lalu coba lagi.'); return gambar(); }
    var w = window.open('', '_blank'); if (!w) { info('bad', 'Jendela cetak diblokir browser', 'Izinkan pop-up untuk halaman ini lalu coba lagi.'); return gambar(); }
    w.document.write('<!doctype html><html lang="id"><head><meta charset="utf-8"><title>Lembar packing ' + esc(o.no) + '</title><style>@page{size:A4;margin:12mm}body{font:13px/1.35 Arial,sans-serif;color:#000;margin:0}.a{display:flex;justify-content:space-between;gap:16px;align-items:flex-start;border-bottom:2px solid #000;padding-bottom:10px}h1{font-size:21px;margin:0}h2{font-size:18px;margin:6px 0 2px}table{width:100%;border-collapse:collapse;margin-top:10px}th,td{border:1px solid #777;padding:5px 7px;text-align:left}th{background:#eee;font-size:12px}.r{text-align:right;font-weight:700;font-size:15px}.k{width:18px}.k i{display:block;width:14px;height:14px;border:1.5px solid #000}tr{break-inside:avoid}thead{display:table-header-group}.t{display:flex;gap:40px;margin-top:22px}.t div{flex:1;border-top:1px solid #000;padding-top:4px;margin-top:44px}</style></head><body><div class="a"><div><h1>LEMBAR PACKING</h1><h2>' + esc(o.pl) + '</h2>Order ' + esc(o.no) + ' · ' + tgl(o.t) + '<br><b>' + fmt(L.length) + ' jenis, ' + fmt(o.sisa) + ' pcs</b></div><div>' + svg.outerHTML + '</div></div>' +
      (o.c ? '<p style="margin:8px 0 0"><b>Catatan:</b> ' + esc(o.c) + '</p>' : '') + '<table><thead><tr><th class="k"></th><th>Kode</th><th>Barang</th><th>Varian</th><th>No. label</th><th style="text-align:right">Jumlah</th></tr></thead><tbody>' + L.map(function (x) { return '<tr><td class="k"><i></i></td><td>' + esc(x.k) + '</td><td>' + esc(x.n) + '</td><td><b>' + esc(x.w || '-') + '</b></td><td>' + esc(x.bc || '-') + '</td><td class="r">' + fmt(sisa(x)) + '</td></tr>'; }).join('') + '</tbody></table><p>Scan barcode di kanan atas untuk membuka order ini di menu Kemas order, lalu scan tiap barang sebelum dimasukkan ke kardus.</p><div class="t"><div>Dikemas oleh</div><div>Diperiksa oleh</div></div><scr' + 'ipt>window.onload=function(){setTimeout(function(){window.print()},200)}</scr' + 'ipt></body></html>');
    w.document.close();
  }
  async function muat() {
    var r; try { r = await A.sb.rpc('order_kemas_daftar'); } catch (e) { r = { error: { message: 'Internet terputus.' } }; }
    if (r.error || !r.data) A.galat = (r.error && r.error.message) || 'Data kosong.'; else { A.galat = ''; A.d = r.data; A.d.order = A.d.order || []; A.d.selesai = A.d.selesai || []; A.d.order.forEach(function (o) { o.isi.forEach(function (x) { x.q = +x.q || 0; x.kirim = +x.kirim || 0; x.s = +x.s || 0; }); }); }
    gambar();
  }
  window.KemasOrder = { gambar: function (el, sb) { if (!$('koCss')) { var s = document.createElement('style'); s.id = 'koCss'; s.textContent = CSS; document.head.appendChild(s); } A.el = el; A.sb = sb; if (!A.no) A.info = null; gambar(); muat(); }, _A: A };
})();
