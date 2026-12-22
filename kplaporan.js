/* =====================================================================
   LAPORAN KANTOR PACKING (harian & bulanan) - 22 Des 2026
   Terkirim = diambil kurir pada tanggal itu. Data: rpc kp_laporan(p_dari, p_sampai) (sql/351). Hanya baca.
   ===================================================================== */
(function () {
  var NP = { shopee: 'Shopee', tiktok: 'Tokopedia', lazada: 'Lazada' }, AWAL = '2026-12-01';
  var BLN = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'], HR = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function fmt(n) { return Math.round(Number(n) || 0).toLocaleString('id-ID'); }
  function $(i) { return document.getElementById(i); }
  function hariIni() { return new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10); }
  function geser(t, n) { return new Date(Date.parse(t + 'T00:00:00Z') + n * 86400e3).toISOString().slice(0, 10); }
  function geserBulan(b, n) { var p = b.split('-'); return new Date(Date.UTC(+p[0], +p[1] - 1 + n, 1)).toISOString().slice(0, 7); }
  function akhirBulan(b) { return geser(geserBulan(b, 1) + '-01', -1); }
  function tgl(t) { return +t.slice(8, 10) + ' ' + BLN[+t.slice(5, 7) - 1] + ' ' + t.slice(0, 4); }
  function jam(w) { return new Date(Date.parse(w) + 8 * 3600e3).toISOString(); }

  var A = { el: null, sb: null, cara: 'hari', t: '', b: '', d: null, galat: '', muat: false, urut: 0 };
  function rentang() { return A.cara === 'hari' ? [A.t, A.t] : [A.b + '-01', akhirBulan(A.b)]; }
  function judul() { return A.cara === 'hari' ? tgl(A.t) : BLN[+A.b.slice(5) - 1] + ' ' + A.b.slice(0, 4); }

  async function muat() {
    var u = ++A.urut, r = rentang(); A.muat = true; A.galat = ''; gambar();
    var z; try { z = await A.sb.rpc('kp_laporan', { p_dari: r[0], p_sampai: r[1] }); } catch (e) { z = { error: { message: 'Internet terputus.' } }; }
    if (u !== A.urut) return;   // sudah pindah tanggal: hasil lama diabaikan
    A.muat = false; if (z.error) { A.galat = z.error.message; A.d = null; } else { A.d = z.data; var U = Object.keys(NP); A.d.toko.sort(function (x, y) { return U.indexOf(x.p) - U.indexOf(y.p); }); } gambar();
  }

  // Baris tabel utama: [nama, kunci, penjelasan]
  function baris() {
    var sebelum = rentang()[1] < A.d.mulai;
    return [['Paket terkirim', 'kirim', 'diambil kurir'], ['Barang terkirim', 'pcs', 'jumlah pcs'], ['Sudah discan', 'scan', 'dicek sebelum dikirim'],
      ['Dikirim tanpa discan', 'tanpa', sebelum ? 'scan baru dipakai mulai ' + tgl(A.d.mulai) : 'keluar tanpa dicek'], ['Batal setelah dikirim', 'batal', 'gagal kirim atau ditolak pembeli'], ['Return', 'retur', 'diajukan pembeli']];
  }
  function total(k) { return A.d.toko.reduce(function (n, x) { return n + (Number(x[k]) || 0); }, 0); }
  function kosong(k) { return k === 'tanpa' && rentang()[1] < A.d.mulai; }

  function tabelUtama() {
    var D = A.d;
    return '<div style="overflow-x:auto"><table class="tabel"><thead><tr><th></th>' + D.toko.map(function (x) { return '<th class="r">' + esc(NP[x.p]) + '</th>'; }).join('') + '<th class="r">Total</th></tr></thead><tbody>' + baris().map(function (b) {
      var merah = b[1] === 'tanpa' && total('tanpa') > 0 ? ' style="color:var(--merah)"' : '';
      return '<tr><td><b' + merah + '>' + b[0] + '</b><small style="display:block;color:var(--abu)">' + esc(b[2]) + '</small></td>' + D.toko.map(function (x) { return '<td class="r">' + (kosong(b[1]) ? '–' : fmt(x[b[1]])) + '</td>'; }).join('') + '<td class="r"><b' + merah + '>' + (kosong(b[1]) ? '–' : fmt(total(b[1]))) + '</b></td></tr>';
    }).join('') + '</tbody></table></div>';
  }
  function kartu(j, isi, ket) { return '<div class="cd"><div class="kpl"><h3>' + j + '</h3>' + (ket ? '<span class="sb">' + ket + '</span>' : '') + '</div>' + isi + '</div>'; }
  function tabelHari() {
    return '<div style="overflow-x:auto"><table class="tabel"><thead><tr><th>Tanggal</th><th class="r">Shopee</th><th class="r">Tokopedia</th><th class="r">Lazada</th><th class="r">Terkirim</th><th class="r">Discan</th><th class="r">Tanpa discan</th></tr></thead><tbody>' + A.d.hari.map(function (x) {
      var lama = x.d < A.d.mulai;
      return '<tr><td>' + HR[new Date(x.d + 'T00:00:00Z').getUTCDay()] + ', ' + (+x.d.slice(8)) + '</td><td class="r">' + fmt(x.s) + '</td><td class="r">' + fmt(x.t) + '</td><td class="r">' + fmt(x.l) + '</td><td class="r"><b>' + fmt(x.n) + '</b></td><td class="r">' + (lama ? '–' : fmt(x.scan)) + '</td><td class="r"' + (x.tanpa ? ' style="color:var(--merah);font-weight:700"' : '') + '>' + (lama ? '–' : fmt(x.tanpa)) + '</td></tr>';
    }).join('') + '</tbody></table></div>';
  }
  function tabelTanpa(maks) {
    var L = A.d.tanpa;
    return '<div style="max-height:420px;overflow:auto"><table class="tabel"><tbody>' + L.slice(0, maks).map(function (x) { var j = jam(x.w); return '<tr><td><b>' + esc(x.resi || x.no) + '</b><small style="display:block;color:var(--abu)">' + esc(NP[x.p]) + ' · pesanan ' + esc(x.no) + '</small></td><td class="r">' + j.slice(8, 10) + '/' + j.slice(5, 7) + ' ' + j.slice(11, 16) + '<small style="display:block;color:var(--abu)">' + fmt(x.n) + ' barang</small></td></tr>'; }).join('') + '</tbody></table></div>';
  }
  function tabelProduk(n) {
    return '<table class="tabel"><tbody>' + A.d.produk.slice(0, n).map(function (x) { return '<tr><td><b>' + esc(x.k ? x.k + (x.w ? ' ' + x.w : '') : x.n) + '</b>' + (x.k ? '<small style="display:block;color:var(--abu)">' + esc(x.n) + '</small>' : '') + '</td><td class="r">' + fmt(x.q) + ' pcs</td></tr>'; }).join('') + '</tbody></table>';
  }
  function tabelPetugas() {
    return '<div style="overflow-x:auto"><table class="tabel"><thead><tr><th>Nama</th><th class="r">Paket discan</th><th class="r">Isi paket dicek</th><th class="r">Salah scan</th></tr></thead><tbody>' + A.d.petugas.map(function (x) { return '<tr><td>' + esc(x.oleh) + '</td><td class="r">' + fmt(x.scan) + '</td><td class="r">' + fmt(x.isi) + '</td><td class="r">' + fmt(x.salah) + '</td></tr>'; }).join('') + '</tbody></table></div>';
  }
  function isi(cetak) {
    var D = A.d, h = kartu(judul(), tabelUtama(), 'per toko');
    if (D.tanpa.length) h += kartu('Dikirim tanpa discan', tabelTanpa(cetak ? 60 : 500), total('tanpa') > D.tanpa.length ? fmt(D.tanpa.length) + ' terbaru dari ' + fmt(total('tanpa')) : fmt(D.tanpa.length) + ' paket');
    if (A.cara === 'bulan' && D.hari.length) h += kartu('Per tanggal', tabelHari());
    if (D.petugas.length) h += kartu('Petugas scan', tabelPetugas());
    if (D.produk.length) h += kartu(A.cara === 'bulan' ? '20 produk terbanyak dikirim' : 'Produk yang dikirim', tabelProduk(A.cara === 'bulan' ? 20 : 500), A.cara === 'bulan' ? 'semua produk ada di file Excel' : '');
    if (A.cara === 'bulan' && D.salah.length) h += kartu('Barang yang sering salah scan', '<table class="tabel"><tbody>' + D.salah.map(function (x) { return '<tr><td>' + esc(x.k + (x.w ? ' ' + x.w : '')) + '</td><td class="r">' + fmt(x.n) + ' kali</td></tr>'; }).join('') + '</tbody></table>');
    return h + '<p class="sb">Lazada tidak memberi tahu kapan paket diambil kurir, jadi tanggal kirimnya memakai tanggal scan atau tanggal resi dibuat.</p>';
  }

  function unduh() {
    var D = A.d, B = [], sel = function (v) { v = String(v == null ? '' : v); if (/^[=+\-@]/.test(v) && isNaN(v)) v = "'" + v; return /[;"\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
    B.push(['Laporan Kantor Packing', judul()], [], [''].concat(D.toko.map(function (x) { return NP[x.p]; }), 'Total'));
    baris().forEach(function (b) { B.push([b[0]].concat(D.toko.map(function (x) { return kosong(b[1]) ? '' : x[b[1]]; }), kosong(b[1]) ? '' : total(b[1]))); });
    B.push([], ['Tanggal', 'Shopee', 'Tokopedia', 'Lazada', 'Terkirim', 'Discan', 'Tanpa discan']); D.hari.forEach(function (x) { B.push([x.d, x.s, x.t, x.l, x.n, x.d < D.mulai ? '' : x.scan, x.d < D.mulai ? '' : x.tanpa]); });
    B.push([], ['Petugas', 'Paket discan', 'Isi paket dicek', 'Salah scan']); D.petugas.forEach(function (x) { B.push([x.oleh, x.scan, x.isi, x.salah]); });
    B.push([], ['Kode', 'Warna', 'Produk', 'Pcs dikirim']); D.produk.forEach(function (x) { B.push([x.k, x.w, x.n, x.q]); });
    if (D.tanpa.length) { B.push([], ['Dikirim tanpa discan', 'Toko', 'Pesanan', 'Diambil kurir', 'Barang']); D.tanpa.forEach(function (x) { B.push([x.resi, NP[x.p], ' ' + x.no, jam(x.w).slice(0, 16).replace('T', ' '), x.n]); }); }
    var u = URL.createObjectURL(new Blob(['\ufeffsep=;\r\n' + B.map(function (r) { return r.map(sel).join(';'); }).join('\r\n')], { type: 'text/csv;charset=utf-8' })), l = document.createElement('a');
    l.href = u; l.download = 'Laporan Kantor Packing ' + judul() + '.csv'; document.body.appendChild(l); l.click(); l.remove(); setTimeout(function () { URL.revokeObjectURL(u); }, 5000);
  }
  function cetak() {
    var w = window.open('', '_blank'); if (!w) { alertTeks('Jendela cetak diblokir browser. Izinkan pop-up untuk halaman ini lalu coba lagi.'); return; }
    w.document.write('<!doctype html><html lang="id"><head><meta charset="utf-8"><title>Laporan Kantor Packing ' + esc(judul()) + '</title><style>@page{size:A4;margin:14mm}:root{--merah:#b01f1f;--abu:#555}body{font:12px/1.4 Arial,sans-serif;color:#000;margin:0}h1{font-size:19px;margin:0 0 2px}h3{font-size:14px;margin:16px 0 4px}table{width:100%;border-collapse:collapse}th,td{border-bottom:1px solid #ccc;padding:4px 6px;text-align:left;vertical-align:top}.r{text-align:right}tr{break-inside:avoid}div{max-height:none!important;overflow:visible!important}.sb{color:#555;font-size:11px}</style></head><body><h1>Laporan Kantor Packing</h1><div>Moscow Supplies · ' + esc(judul()) + '</div>' + isi(true) + '<script>window.onload=function(){setTimeout(function(){window.print()},200)}<\/script></body></html>');
    w.document.close();
  }
  function alertTeks(t) { var m = $('klPesan'); if (m) m.innerHTML = '<div class="msg bad">' + esc(t) + '</div>'; }

  function gambar() {
    var kini = hariIni(), v = A.cara === 'hari' ? A.t : A.b, min = A.cara === 'hari' ? AWAL : AWAL.slice(0, 7), maks = A.cara === 'hari' ? kini : kini.slice(0, 7);
    var tb = function (k, t) { return '<button type="button" class="tbl" data-kl="' + k + '" aria-pressed="' + (A.cara === k) + '"' + (A.cara === k ? ' style="background:var(--navy,#172434);color:#fff;border-color:var(--navy,#172434)"' : '') + '>' + t + '</button>'; };
    A.el.innerHTML = '<div id="klPesan"></div><div class="cd"><div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">' + tb('hari', 'Harian') + tb('bulan', 'Bulanan') +
      '<span style="flex:1 1 12px"></span><button type="button" class="tbl" id="klMundur" aria-label="Sebelumnya"' + (v <= min ? ' disabled' : '') + '>‹</button>' +
      (A.cara === 'hari' ? '<input class="isian" type="date" id="klIsi" aria-label="Tanggal" min="' + min + '" max="' + maks + '" value="' + v + '" style="width:auto;margin:0">' : '<b style="min-width:130px;text-align:center">' + esc(judul()) + '</b>') +
      '<button type="button" class="tbl" id="klMaju" aria-label="Berikutnya"' + (v >= maks ? ' disabled' : '') + '>›</button></div>' +
      (A.d && !A.muat ? '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px"><button type="button" class="tbl" id="klUnduh">Unduh Excel</button><button type="button" class="tbl" id="klCetak">Cetak / PDF</button></div>' : '') + '</div>' +
      (A.galat ? '<div class="msg bad">Laporan gagal dimuat: ' + esc(A.galat) + '</div>' : A.muat || !A.d ? '<div class="ksg">Memuat laporan ' + esc(judul()) + '…</div>' : isi(false));
    A.el.querySelectorAll('[data-kl]').forEach(function (b) { b.onclick = function () { var k = b.getAttribute('data-kl'); if (k !== A.cara) { A.cara = k; muat(); } }; });
    var pindah = function (n) { if (A.cara === 'hari') A.t = geser(A.t, n); else A.b = geserBulan(A.b, n); muat(); };
    $('klMundur').onclick = function () { pindah(-1); }; $('klMaju').onclick = function () { pindah(1); };
    if ($('klIsi')) $('klIsi').onchange = function () { if (this.value >= min && this.value <= maks) { A.t = this.value; muat(); } else this.value = A.t; };
    if ($('klUnduh')) $('klUnduh').onclick = unduh; if ($('klCetak')) $('klCetak').onclick = cetak;
  }

  window.KpLaporan = { gambar: function (el, sb) { A.el = el; A.sb = sb; if (!A.t) { A.t = hariIni(); A.b = A.t.slice(0, 7); } muat(); }, _A: A };
})();
