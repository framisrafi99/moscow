/* =====================================================================
   BARANG MASUK KANTOR PACKING - 23 Des 2026
   Barang dari Gudang Utama discan saat tiba: stok pindah Gudang Utama -> Kantor Packing. Data: rpc kp_masuk_data, kp_masuk_simpan (sql/364).
   Satu kotak: scan label (4 angka) = tambah barang; ketik 1-3 angka + Enter = jumlah barang terakhir; ketik nama = cari.
   Daftar yang belum disimpan tersimpan di komputer ini, jadi tidak hilang kalau halaman tertutup. Token tetap sama sampai berhasil, jadi tidak tercatat dua kali.
   ===================================================================== */
(function () {
  'use strict';
  var KUNCI = 'kpMasukDraf', JEDA = 700;
  var A = { el: null, sb: null, d: null, P: null, L: [], T: null, tok: '', info: null, cari: '', kirim: false, yakin: null, galat: '', akhir: null, suara: null, buka: {} };
  var CSS = '.km-i{width:100%;height:56px;font-size:20px!important;font-weight:700;margin:0}.km-h{border-radius:14px;padding:14px 18px;margin:12px 0 0;background:var(--garis2)}.km-h h4{margin:0;font-size:20px}.km-h p{margin:3px 0 0}.km-h.ok{background:var(--hijauMuda);color:var(--hijau)}.km-h.bad{background:var(--merahMuda);color:var(--merah)}' +
    '.km-r{display:flex;align-items:center;gap:12px;padding:10px 0;border-top:1px solid var(--garis2)}.km-r .n{flex:1;min-width:0}.km-r .n b{font-size:15.5px}.km-r small{display:block;color:var(--abu)}.km-r small.m{color:var(--merah);font-weight:700}.km-q{display:flex;align-items:center;gap:6px}.km-q .isian{width:82px;height:42px;margin:0;text-align:center;font-weight:800;font-size:18px;padding:0 4px}.km-q .tbl{width:40px;padding:0;height:42px;font-size:20px}' +
    '.km-c button{display:flex;justify-content:space-between;gap:10px;width:100%;text-align:left;background:none;border:0;border-top:1px solid var(--garis2);padding:10px 4px;font:inherit;color:inherit;cursor:pointer}.km-c button:hover{background:var(--latar)}.km-b{position:sticky;bottom:0;background:#fff;border-top:1px solid var(--garis);padding:12px 0 2px;display:flex;flex-wrap:wrap;gap:10px;align-items:center;justify-content:space-between}' +
    '@media (max-width:560px){.km-r{flex-wrap:wrap}.km-r .n{flex-basis:100%}}@media (max-width:900px){.km-b{bottom:64px}}';
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function fmt(n) { return Math.round(Number(n) || 0).toLocaleString('id-ID'); }
  function $(i) { return document.getElementById(i); }
  function jam(w) { var d = new Date(Date.parse(w) + 8 * 36e5).toISOString(); return d.slice(8, 10) + '/' + d.slice(5, 7) + ' ' + d.slice(11, 16).replace(':', '.'); }
  function nm(b) { return b.n + (b.w ? ' ' + b.w : ''); }
  function acak() { return 'KM' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 12); }
  function bunyi(j) { try { var c = A.suara = A.suara || new (window.AudioContext || window.webkitAudioContext)(); (j === 'salah' ? [[240, 0, .5]] : j === 'simpan' ? [[1250, 0, .09], [1650, .12, .16]] : [[1250, 0, .08]]).forEach(function (n) { var o = c.createOscillator(), g = c.createGain(), t = c.currentTime + n[1]; o.type = 'square'; o.frequency.value = n[0]; g.gain.value = .08; o.connect(g); g.connect(c.destination); o.start(t); o.stop(t + n[2]); }); } catch (e) { } }
  function simpanDraf() { try { if (A.L.length) localStorage.setItem(KUNCI, JSON.stringify({ L: A.L, tok: A.tok, T: A.T })); else localStorage.removeItem(KUNCI); } catch (e) { } }
  function bacaDraf() { try { var x = JSON.parse(localStorage.getItem(KUNCI) || 'null'); if (x && Array.isArray(x.L) && x.tok) { A.L = x.L.filter(function (y) { return y && y.bc && y.q > 0; }); A.tok = x.tok; A.T = Array.isArray(x.T) ? x.T : null; } } catch (e) { } if (!A.tok) A.tok = acak(); }
  function barang(bc) { return A.P && A.P[bc]; }
  function lebih(x) { var b = barang(x.bc); return !b || x.q > b.s; }
  function boleh() { return !!(A.d && A.d.mode); }
  function info(j, h, p) { A.info = { j: j, h: h, p: p || '' }; }
  function fokus() { var i = $('kmKode'); if (i) try { i.focus({ preventScroll: true }); } catch (e) { } }

  // Isi daftar berubah: konfirmasi "sudah pernah dicatat" yang lama tidak berlaku lagi.
  function ubah() { A.yakin = null; simpanDraf(); }
  function tambah(b, n) {
    var x = A.L.filter(function (y) { return y.bc === b.bc; })[0];
    if (x) { x.q += n; A.L.splice(A.L.indexOf(x), 1); A.L.unshift(x); } else { x = { bc: b.bc, q: n }; A.L.unshift(x); }
    ubah(); var l = x.q > b.s; info(l ? 'bad' : 'ok', nm(b) + ' × ' + fmt(x.q), l ? 'Stok Gudang Utama di sistem cuma ' + fmt(b.s) + '. Hitung lagi barangnya.' : 'Kalau lebih dari 1, ketik jumlahnya lalu Enter.'); bunyi(l ? 'salah' : 'ok');
  }
  function scan(t) {
    t = String(t || '').trim(); if (!t || A.kirim) return; A.cari = '';
    if (/^\d{4}$/.test(t)) {
      var b = barang(t), s = Date.now(); if (!b) { info('bad', 'Label ' + t + ' tidak dikenal', 'Periksa labelnya, atau ketik nama barangnya.'); bunyi('salah'); return gambar(); }
      if (A.akhir && A.akhir.k === t && s - A.akhir.w < JEDA) return gambar(); A.akhir = { k: t, w: s }; tambah(b, 1); return gambar();
    }
    if (/^\d{1,3}$/.test(t)) {
      var x = A.L[0], c = x && barang(x.bc); if (!c) { info('bad', 'Scan barangnya dulu', 'Setelah itu baru ketik jumlahnya.'); bunyi('salah'); return gambar(); }
      if (+t < 1) { info('bad', 'Jumlah minimal 1', 'Untuk membatalkan barang, tekan Hapus.'); bunyi('salah'); return gambar(); }
      x.q = 0; tambah(c, +t); return gambar();
    }
    var H = temukan(t); if (H.length === 1) { tambah(H[0], 1); return gambar(); }
    A.cari = t; if (/^\d+$/.test(t)) { A.cari = ''; info('bad', t + ' bukan label barang', 'Label barang selalu 4 angka. Jumlah di atas 999 diisi di daftar bawah.'); bunyi('salah'); } gambar();
  }
  function temukan(t) { var K = t.toLowerCase().split(/\s+/).filter(Boolean); if (!K.length) return []; return A.d.barang.filter(function (b) { var s = (b.k + ' ' + b.n + ' ' + b.w).toLowerCase(); return K.every(function (k) { return s.indexOf(k) > -1; }); }); }

  function hasilCari() {
    if (!A.cari || !/[a-z]/i.test(A.cari)) return ''; var H = temukan(A.cari); if (!H.length) return '<p class="sb" style="margin:10px 0 0">Tidak ada barang dengan nama itu.</p>';
    return '<div class="km-c" style="max-height:300px;overflow:auto;margin-top:8px">' + H.slice(0, 40).map(function (b) { return '<button type="button" data-km-p="' + b.bc + '"><span><b>' + esc(nm(b)) + '</b> <span class="sb">' + esc(b.k) + '</span></span><span class="sb">stok ' + fmt(b.s) + '</span></button>'; }).join('') + '</div>' + (H.length > 40 ? '<p class="sb" style="margin:6px 0 0">' + fmt(H.length - 40) + ' lagi, ketik lebih lengkap.</p>' : '');
  }
  function konfirmasi() {
    return (A.yakin ? '<div class="msg w" style="margin:10px 0 0"><b>Sudah pernah dicatat dalam 24 jam terakhir:</b>' + A.yakin.map(function (y) { var b = A.d.barang.filter(function (z) { return z.k === y.k && z.w === y.w; })[0]; return '<br>' + esc(b ? nm(b) : y.k + ' ' + y.w) + ' × ' + fmt(y.q) + ' oleh ' + esc(y.oleh) + ', ' + jam(y.waktu); }).join('') + '<br>Kalau ini barang yang sama, hapus dari daftar supaya stok tidak pindah dua kali.<br><button type="button" class="tbl pri" id="kmYakin" style="margin-top:8px"' + (A.kirim ? ' disabled' : '') + '>Ini kiriman lain, tetap simpan</button></div>' : '');
  }
  function daftar() {
    if (!A.L.length) return '<div class="ksg">Belum ada barang. Scan label barang yang baru datang dari Gudang Utama.</div>';
    var cukup = A.L.filter(function (x) { return !lebih(x); }), krg = A.L.length - cukup.length, pcs = cukup.reduce(function (n, x) { return n + x.q; }, 0);
    return A.L.map(function (x) { var b = barang(x.bc) || { n: 'Label ' + x.bc, w: '', k: '', s: 0 }, l = lebih(x);
      return '<div class="km-r"><div class="n"><b>' + esc(nm(b)) + '</b><small>' + esc(b.k) + ' · Gudang Utama ' + fmt(b.s) + (l ? '' : ' → ' + fmt(b.s - x.q)) + '</small>' + (l ? '<small class="m">Lebih ' + fmt(x.q - b.s) + ' dari stok Gudang Utama</small>' : '') + '</div><div class="km-q"><button type="button" class="tbl" data-km-k="' + x.bc + '" aria-label="Kurangi"' + (x.q < 2 ? ' disabled' : '') + '>−</button><input class="isian" inputmode="numeric" data-km-q="' + x.bc + '" aria-label="Jumlah ' + esc(nm(b)) + '" value="' + x.q + '"><button type="button" class="tbl" data-km-t="' + x.bc + '" aria-label="Tambah">+</button></div><button type="button" class="tbl kcl" data-km-x="' + x.bc + '">Hapus</button></div>'; }).join('') +
      (krg ? '<div class="msg w" style="margin:10px 0 0"><b>' + fmt(krg) + ' barang melebihi stok Gudang Utama</b>, jadi belum bisa disimpan. Hitung lagi. Kalau jumlahnya memang benar, biasanya hasil produksinya belum dilaporkan atau stok Gudang Utama perlu dibetulkan. Barang ini tetap ada di daftar.</div>' : '') +
      '<div class="km-b"><span><b>' + fmt(cukup.length) + ' jenis, ' + fmt(pcs) + ' pcs</b></span><button type="button" class="tbl pri lebar" id="kmSimpan"' + ((cukup.length || A.T) && !A.kirim && !A.yakin ? '' : ' disabled') + '>' + (A.kirim ? 'Menyimpan…' : krg ? 'Simpan yang cukup saja' : 'Simpan, barang sudah diterima') + '</button></div>';
  }
  function riwayat() {
    var R = A.d.riwayat; if (!R.length) return '<div class="ksg">Belum ada.</div>';
    return '<div style="max-height:420px;overflow:auto">' + R.map(function (g) { return '<details style="border-top:1px solid var(--garis2);padding:9px 0" data-km-sj="' + esc(g.sj) + '"' + (A.buka[g.sj] ? ' open' : '') + '><summary style="cursor:pointer"><b>' + jam(g.w) + '</b> · ' + fmt(g.q) + ' pcs · ' + esc(g.oleh) + ' <span class="sb">' + (g.scan ? 'scan' : 'diketik') + ' · ' + esc(g.sj) + '</span>' + (g.batal ? ' <b style="color:var(--merah)">dibatalkan</b>' : '') + '</summary><table class="tabel"><tbody>' + g.b.map(function (x) { return '<tr><td>' + esc(x.n + (x.w ? ' ' + x.w : '')) + '</td><td class="r">' + fmt(x.q) + '</td></tr>'; }).join('') + '</tbody></table></details>'; }).join('') + '</div>';
  }
  function gambar() {
    if (!A.el) return;
    if (!A.d) { A.el.innerHTML = A.galat ? '<div class="msg bad">Data gagal dimuat: ' + esc(A.galat) + '</div><button type="button" class="tbl" id="kmUlang">Coba lagi</button>' : '<div class="ksg">Memuat barang…</div>'; if ($('kmUlang')) $('kmUlang').onclick = muat; return; }
    var aktif = document.activeElement, q = aktif && aktif.getAttribute && aktif.getAttribute('data-km-q'), i = A.info;
    A.el.innerHTML = (A.galat ? '<div class="msg w">Stok belum bisa diperbarui: ' + esc(A.galat) + '</div>' : '') + (boleh() ? (A.d.mode === 'uji' ? '<div class="msg tunggu">Masa uji, hanya akun manajemen. Barang yang disimpan di sini <b>benar-benar pindah stok</b>, jadi jangan dicatat lagi di aplikasi staf produksi atau Gudang Utama.</div>' : '') +
      '<div class="cd"><div class="kpl"><h3>Scan barang yang datang</h3></div><input class="isian km-i" id="kmKode" autocomplete="off" placeholder="Scan label, atau ketik nama barang" aria-label="Scan label atau ketik nama barang"><p class="sb" style="margin:0">Barang banyak cukup scan 1 kali, lalu ketik jumlahnya dan tekan Enter.</p><div id="kmInfo" role="status">' + (i ? '<div class="km-h ' + i.j + '" style="margin:0"><h4>' + esc(i.h) + '</h4><p>' + esc(i.p) + '</p></div>' : '') + konfirmasi() + '</div><div id="kmCari">' + hasilCari() + '</div></div>' +
      '<div class="cd"><div class="kpl"><h3>Akan dipindahkan ke Kantor Packing</h3>' + (A.L.length ? '<button type="button" class="tbl kcl" id="kmKosong">Kosongkan</button>' : '') + '</div><div>' + daftar() + '</div></div>'
      : '<div class="msg tunggu">Scan barang masuk sedang diuji manajemen. Untuk sementara barang ke Kantor Packing tetap dicatat seperti biasa.</div>') +
      '<div class="cd"><div class="kpl"><h3>Sudah masuk Kantor Packing</h3><span class="sb">14 hari terakhir</span></div>' + riwayat() + '</div>';
    pasang(); if (q) { var f = A.el.querySelector('[data-km-q="' + q + '"]'); if (f) f.focus(); } else fokus();
  }
  function pasang() {
    A.el.querySelectorAll('details[data-km-sj]').forEach(function (d) { d.ontoggle = function () { A.buka[d.getAttribute('data-km-sj')] = d.open; }; });
    var k = $('kmKode'); if (!k) return;
    k.value = A.cari; k.onkeydown = function (e) { if (e.key === 'Enter') { e.preventDefault(); scan(k.value); } };
    k.oninput = function () { A.cari = k.value; $('kmCari').innerHTML = hasilCari(); pilihan(); };
    var pilihan = function () { A.el.querySelectorAll('[data-km-p]').forEach(function (b) { b.onclick = function () { A.cari = ''; tambah(barang(b.getAttribute('data-km-p')), 1); gambar(); }; }); }; pilihan();
    var cari = function (bc) { return A.L.filter(function (x) { return x.bc === bc; })[0]; }, geser = function (at, n) { A.el.querySelectorAll('[' + at + ']').forEach(function (b) { b.onclick = function () { var x = cari(b.getAttribute(at)); if (!x || A.kirim) return; x.q = Math.max(1, x.q + n); ubah(); gambar(); }; }); };
    geser('data-km-k', -1); geser('data-km-t', 1);
    A.el.querySelectorAll('[data-km-x]').forEach(function (b) { b.onclick = function () { if (A.kirim) return; A.L = A.L.filter(function (x) { return x.bc !== b.getAttribute('data-km-x'); }); A.info = null; ubah(); gambar(); }; });
    A.el.querySelectorAll('[data-km-q]').forEach(function (i) {
      // Scanner mengetik sangat cepat. Kalau label terscan saat kursor ada di kotak jumlah, angkanya tidak boleh menempel ke jumlah.
      var W = [], awal = i.value; i.onfocus = function () { awal = i.value; W = []; i.select(); };
      i.onkeydown = function (e) {
        if (/^\d$/.test(e.key)) { W.push([Date.now(), e.key]); return; } if (e.key !== 'Enter') return; e.preventDefault();
        var Z = W.slice(-4), kd = Z.map(function (z) { return z[1]; }).join(''); if (Z.length === 4 && Z[3][0] - Z[0][0] < 150 && barang(kd)) { i.value = awal; i.onchange = null; i.blur(); scan(kd); return; }
        i.blur(); fokus();
      };
      i.onchange = function () { var x = cari(i.getAttribute('data-km-q')), n = String(i.value).replace(/\D/g, ''); if (!x || A.kirim) return; if (n && +n >= 1 && +n <= 100000) { x.q = +n; ubah(); } setTimeout(gambar, 0); };
    });
    if ($('kmKosong')) $('kmKosong').onclick = function () { if (A.kirim) return; if (this.getAttribute('data-y')) { A.L = []; A.info = null; ubah(); gambar(); } else { this.setAttribute('data-y', '1'); this.textContent = 'Yakin kosongkan?'; } };
    if ($('kmSimpan')) $('kmSimpan').onclick = function () { simpan(false); }; if ($('kmYakin')) $('kmYakin').onclick = function () { simpan(true); };
  }
  async function simpan(yakin) {
    if (A.kirim) return; var K = A.T || A.L.filter(function (x) { return !lebih(x); }).map(function (x) { return { bc: x.bc, q: x.q }; }); if (!K.length) return; A.kirim = true; A.T = K; simpanDraf(); gambar();   // T: kiriman yang jawabannya belum diterima; diulang persis sama
    var r; try { r = await A.sb.rpc('kp_masuk_simpan', { p_items: K.map(function (x) { var b = barang(x.bc); return { k: b.k, w: b.w, q: x.q }; }), p_token: A.tok, p_yakin: !!yakin }); } catch (e) { r = { error: { message: 'internet terputus' } }; }
    A.kirim = false; var d = r.data;
    if (r.error) { info('bad', 'Belum pasti tersimpan', r.error.message + '. Tekan simpan sekali lagi; aman, tidak tercatat dua kali.'); bunyi('salah'); }
    else if (d && d.ok) { K.forEach(function (k) { A.L.forEach(function (x) { if (x.bc === k.bc) x.q -= k.q; }); }); A.L = A.L.filter(function (x) { return x.q > 0; }); A.T = null; A.tok = acak(); A.yakin = null; simpanDraf(); info('ok', 'Stok sudah pindah ke Kantor Packing', d.pesan); bunyi('simpan'); await muat(); return; }
    else if (d && d.kembar) { A.T = null; simpanDraf(); A.yakin = d.kembar; info('bad', 'Periksa dulu', d.pesan); bunyi('salah'); }
    else { A.T = null; simpanDraf(); info('bad', 'Belum tersimpan', (d && d.pesan) || 'Coba lagi.'); bunyi('salah'); await muat(); return; }
    gambar();
  }
  async function muat() {
    var r; try { r = await A.sb.rpc('kp_masuk_data'); } catch (e) { r = { error: { message: 'Internet terputus.' } }; }
    if (r.error || !r.data) A.galat = (r.error && r.error.message) || 'Data kosong.'; else { A.galat = ''; A.d = r.data; A.d.barang = A.d.barang || []; A.P = {}; A.d.barang.forEach(function (b) { b.s = +b.s || 0; A.P[b.bc] = b; }); }
    gambar();
  }
  window.KpMasuk = { gambar: function (el, sb) { if (!$('kmCss')) { var s = document.createElement('style'); s.id = 'kmCss'; s.textContent = CSS; document.head.appendChild(s); } if (!A.tok) bacaDraf(); A.el = el; A.sb = sb; A.info = null; gambar(); muat(); }, _A: A };
})();
