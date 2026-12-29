/* =====================================================================
   SISA PAKET PER TOKO (Kantor Packing) - 22 Des 2026
   Paket dikelompokkan Shopee / Tokopedia / Lazada: berapa yang belum discan, paket mana saja, dan produk apa saja yang masih harus dikemas.
   Dipakai layar Isi paket (isipaket.js) dan Cek kirim (cekkirim.js). Data: hasil rpc kp_cek_daftar.
   ===================================================================== */
(function () {
  var TOKO = [['shopee', 'Shopee', '#EE4D2D'], ['kilat', 'Shopee Kilat', '#B3261E'], ['tiktok', 'Tokopedia', '#03AC0E'], ['lazada', 'Lazada', '#1A3FD6']];
  var S = { toko: '', cara: 'paket' }, INS = {};   // INS: pesanan instan yang pernah terlihat, supaya tetap dikenali setelah discan
  function ingat(D) { ((D && D.belum) || []).forEach(function (x) { if (x.ins) INS[x.p + '|' + x.no] = x; }); }
  function instan(p, no) { return INS[p + '|' + no] || null; }
  function namaIns(x) { return (x.ins === 'sameday' ? 'SAME-DAY' : 'INSTAN') + (x.eks ? ' · ' + x.eks : ''); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function fmt(n) { return Math.round(Number(n) || 0).toLocaleString('id-ID'); }
  function info(p) { return TOKO.filter(function (t) { return t[0] === p; })[0] || [p, p, '#8793a3']; }
  function titik(p) { return '<span aria-hidden="true" style="display:inline-block;width:10px;height:10px;border-radius:50%;margin-right:7px;background:' + info(p)[2] + '"></span>'; }
  function namaBarang(y) { return y.k ? y.k + (y.w ? ' ' + y.w : '') : y.n; }
  // Baris dengan barang dan varian yang sama persis dijadikan satu, jumlahnya dijumlah (Tokopedia suka memecahnya).
  function gabung(L) { var I = {}, O = []; (L || []).forEach(function (y) { var k = [y.k || '', y.w || '', y.n || '', y.v || ''].join('|'); if (I[k]) I[k].q += Number(y.q) || 0; else O.push(I[k] = Object.assign({}, y, { q: Number(y.q) || 0 })); }); return O; }
  function tglJam(ts) { var d = new Date(ts); if (isNaN(d)) return '–'; var w = new Date(d.getTime() + 8 * 3600e3).toISOString(); return w.slice(8, 10) + '/' + w.slice(5, 7) + ' ' + w.slice(11, 16); }
  function sisa(D, p) { return ((D && D.belum) || []).filter(function (x) { return x.p === p; }); }

  // Tiga kotak: jumlah belum discan per toko. Ditekan = hanya tampilkan toko itu; ditekan lagi = semua.
  function kotak(D) {
    ingat(D);
    var penuh = (D.scan || []).length >= 300;   // daftar scan hari ini dibatasi 300 baris, jadi angka per toko tidak ditampilkan kalau lebih
    return '<div class="kp" style="margin:14px 0 12px" role="group" aria-label="Pilih toko">' + TOKO.map(function (t) {
      var L = sisa(D, t[0]), n = L.length, lw = L.filter(function (x) { return x.lewat; }).length, it = L.filter(function (x) { return x.ins; }).length, on = S.toko === t[0], su = (D.scan || []).filter(function (x) { return x.p === t[0]; }).length;
      return '<button type="button" class="kt" data-ks-toko="' + t[0] + '" aria-pressed="' + on + '" style="font:inherit;text-align:left;cursor:pointer' + (on ? ';border-color:' + t[2] + ';box-shadow:inset 0 0 0 1px ' + t[2] : '') + '">' +
        '<span class="l">' + titik(t[0]) + t[1] + '</span><span class="v angka">' + fmt(n) + '</span><span class="k">belum discan' + (penuh ? '' : ' · ' + fmt(su) + ' sudah hari ini') + (it ? '<b style="display:block;color:#b45309">' + fmt(it) + ' instan</b>' : '') + (lw ? '<b style="display:block;color:var(--merah)">' + fmt(lw) + ' terlewat</b>' : '') + '</span></button>';
    }).join('') + '</div>';
  }
  function perProduk(L) {
    var m = {};
    L.forEach(function (x) { (x.b || []).forEach(function (y) { var k = namaBarang(y), o = m[k] = m[k] || { k: k, n: y.n, q: 0, p: 0 }; o.q += Number(y.q) || 0; o.p++; }); });
    var U = Object.keys(m).map(function (k) { return m[k]; }).sort(function (a, b) { return b.q - a.q || (a.k < b.k ? -1 : 1); });
    return '<table class="tabel"><tbody>' + U.map(function (o) { return '<tr><td><b>' + esc(o.k) + '</b>' + (o.k === o.n ? '' : '<small style="display:block;color:var(--abu)">' + esc(o.n) + '</small>') + '</td><td class="r"><b>' + fmt(o.q) + '</b> pcs<small style="display:block;color:var(--abu)">' + fmt(o.p) + ' paket</small></td></tr>'; }).join('') + '</tbody></table>';
  }
  function perPaket(L) {
    return '<table class="tabel"><tbody>' + L.map(function (x) {
      return '<tr><td><b>' + esc(x.resi || x.no) + '</b><small style="display:block;color:var(--abu)">pesanan ' + esc(x.no) + ' · resi ' + tglJam(x.w) + '</small><small style="display:block">' + esc(gabung(x.b).map(function (y) { return namaBarang(y) + ' ×' + fmt(y.q); }).join(', ')) + '</small></td><td class="r" style="vertical-align:top;white-space:nowrap">' + fmt(x.n) + ' barang</td></tr>';
    }).join('') + '</tbody></table>';
  }
  function daftar(D) {
    var T = TOKO.filter(function (t) { return !S.toko || t[0] === S.toko; });
    var lewat = 0; T.forEach(function (t) { lewat += sisa(D, t[0]).filter(function (x) { return x.lewat && !x.ins; }).length; });
    var ins = 0; T.forEach(function (t) { ins += sisa(D, t[0]).filter(function (x) { return x.ins; }).length; });
    var tb = function (k, t) { return '<button type="button" class="tbl" data-ks-cara="' + k + '" aria-pressed="' + (S.cara === k) + '"' + (S.cara === k ? ' style="background:var(--navy,#172434);color:#fff;border-color:var(--navy,#172434)"' : '') + '>' + t + '</button>'; };
    var bd = (D && D.ringkas && D.ringkas.belumDiatur) || 0;
    if (!(D.belum || []).length && bd) return '<div class="msg tunggu"><b>Belum ada paket yang siap dikemas.</b> ' + fmt(bd) + ' pesanan sudah masuk, tapi pengirimannya belum diatur, jadi belum punya resi. Atur dan cetak resinya dulu.</div>';
    return '<div style="display:flex;gap:8px;flex-wrap:wrap;margin:0 0 6px">' + tb('paket', 'Per paket') + tb('produk', 'Per produk') + '</div><div class="ck-gulir" style="max-height:560px;overflow:auto">' + (ins ? '<div style="border:1px solid #d97706;border-radius:12px;padding:10px 14px;margin:8px 0 14px"><b style="color:#b45309">Paket instan: ' + fmt(ins) + '</b><small style="display:block;color:var(--abu)">Diambil ojek online di lokasi. Kemas lebih dulu dan taruh terpisah dari paket kurir biasa.</small>' + grup('ins') + '</div>' : '') + (lewat ? '<div style="border:1px solid var(--merah);border-radius:12px;padding:10px 14px;margin:8px 0 14px"><b style="color:var(--merah)">Terlewat dari hari sebelumnya: ' + fmt(lewat) + ' paket</b><small style="display:block;color:var(--abu)">Resinya dibuat sebelum hari ini, tapi belum discan dan belum diambil kurir. Cari dan kirim lebih dulu.</small>' + grup(true) + '</div><b>Hari ini</b>' : ins ? '<b>Kurir biasa</b>' : '') + grup(false) + '</div>';
    function grup(lw) { return T.map(function (t) {
      var L = sisa(D, t[0]).filter(function (x) { return lw === 'ins' ? !!x.ins : !x.ins && !!x.lewat === lw; }), pcs = 0; L.forEach(function (x) { (x.b || []).forEach(function (y) { pcs += Number(y.q) || 0; }); });
      if (lw && !L.length) return '';
      return '<h4 style="margin:14px 0 4px;font-size:15px">' + titik(t[0]) + t[1] + ' <span style="font-weight:500;color:var(--abu)">' + (L.length ? fmt(L.length) + ' paket, ' + fmt(pcs) + ' barang' : 'semua sudah discan') + '</span></h4>' + (L.length ? (S.cara === 'produk' ? perProduk(L) : perPaket(L)) : '');
    }).join(''); }
  }
  function pasang(el, ulang) {
    el.querySelectorAll('[data-ks-toko]').forEach(function (b) { b.onclick = function () { var t = b.getAttribute('data-ks-toko'); S.toko = S.toko === t ? '' : t; ulang(true); }; });
    el.querySelectorAll('[data-ks-cara]').forEach(function (b) { b.onclick = function () { S.cara = b.getAttribute('data-ks-cara'); ulang(); }; });
  }
  // Satu kalimat sisa untuk kotak hasil scan.
  function kalimat(D) { return D && D.belum ? 'Sisa belum discan: ' + TOKO.map(function (t) { return t[1] + ' ' + fmt(sisa(D, t[0]).length); }).join(' · ') : ''; }

  window.KpSisa = { gabung: gabung, kotak: kotak, daftar: daftar, pasang: pasang, kalimat: kalimat, titik: titik, ingat: ingat, instan: instan, namaIns: namaIns, S: S };
})();
/* =====================================================================
   BUNYI SCAN (29 Des 2026): satu tempat untuk Kemas paket dan Cek paket keluar, supaya artinya selalu sama.
   ok = satu bip tinggi · lengkap = dua bip naik · sudah = dua nada sedang (sudah pernah discan) · salah = satu nada rendah panjang · bahaya = tiga nada rendah (batal / resi lama)
   Bunyinya dari komputer, bukan dari alat scanner: alat scanner selalu berbunyi sama setiap kali barcode terbaca.
   ===================================================================== */
(function () {
  var suara = null, N = {   // [frekuensi, mulai, lama]
    ok: [[1250, 0, .09]], lengkap: [[1250, 0, .09], [1650, .12, .18]], sudah: [[620, 0, .14], [620, .22, .14]], salah: [[220, 0, .6]], bahaya: [[220, 0, .22], [220, .3, .22], [220, .6, .22]] };
  var CONTOH = [['ok', 'Benar'], ['lengkap', 'Paket lengkap'], ['sudah', 'Sudah pernah discan'], ['salah', 'Salah'], ['bahaya', 'Batal / resi lama']];
  function main(j) {
    KpBunyi.akhir = j;
    try {
      suara = suara || new (window.AudioContext || window.webkitAudioContext)(); if (suara.state === 'suspended') suara.resume();
      (N[j] || N.salah).forEach(function (n) { var o = suara.createOscillator(), g = suara.createGain(), t = suara.currentTime + n[1]; o.type = 'square'; o.frequency.value = n[0]; g.gain.value = .16; o.connect(g); g.connect(suara.destination); o.start(t); o.stop(t + n[2]); });
    } catch (e) { }
  }
  function kotak() { return '<details style="margin:10px 0 0"><summary style="cursor:pointer;color:var(--abu);font-size:13px">Contoh bunyi scan</summary><div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px">' + CONTOH.map(function (c) { return '<button type="button" class="tbl" data-kp-bunyi="' + c[0] + '">' + c[1] + '</button>'; }).join('') + '</div></details>'; }
  document.addEventListener('click', function (e) { var b = e.target.closest && e.target.closest('[data-kp-bunyi]'); if (!b) return; main(b.getAttribute('data-kp-bunyi'));
    var i = b.closest('.cd') && b.closest('.cd').querySelector('#ckKode, #ipKode'); if (i) i.focus(); });   // kursor kembali ke kotak scan
  window.KpBunyi = { main: main, kotak: kotak, akhir: '' };
})();
