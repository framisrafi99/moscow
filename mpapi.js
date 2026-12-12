/* =====================================================================
   SAMBUNGAN MARKETPLACE (Master Data › Penjualan › Sambungan marketplace)
   Memantau sambungan API toko Official (Tokopedia/TikTok, Shopee, Lazada) dan
   mencocokkan pesanan dari API dengan file pesanan yang diunggah manual.
   Hanya baca: tidak mengubah stok, accounting, atau data toko.
   Data: rpc mp_api_pantau_md(bulan) (sql/306).
   ===================================================================== */
(function () {
  var BLS = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
  var NAMA = { tiktok: 'Tokopedia/TikTok', shopee: 'Shopee', lazada: 'Lazada' };
  var STATUS = { UNPAID: 'Belum dibayar', ON_HOLD: 'Ditahan', AWAITING_SHIPMENT: 'Perlu dikirim', PARTIALLY_SHIPPING: 'Dikirim sebagian',
    AWAITING_COLLECTION: 'Menunggu kurir', IN_TRANSIT: 'Dalam pengiriman', DELIVERED: 'Sudah sampai', COMPLETED: 'Selesai', CANCELLED: 'Batal' };
  var KEJADIAN = { segarkan: 'Perpanjang izin', baca_pesanan: 'Tarik pesanan', baca_toko: 'Cek toko', terhubung: 'Toko terhubung',
    tukar_kode: 'Ambil token', galat: 'Gangguan', info_toko: 'Baca nama toko' };
  var JENIS = { segarkan: 'Perpanjangan izin gagal', baca_pesanan: 'Tarik pesanan gagal', hubungkan: 'Token gagal diambil',
    izin_habis: 'Izin toko hampir habis', tarik_macet: 'Tarik pesanan tidak berjalan', galat: 'Gangguan fungsi' };

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function fmt(n) { return Math.round(Number(n) || 0).toLocaleString('id-ID'); }
  function rp(n) { n = Math.round(Number(n) || 0); return (n < 0 ? '−Rp' : 'Rp') + Math.abs(n).toLocaleString('id-ID'); }
  function wita(ts) { var d = new Date(ts); return isNaN(d) ? null : new Date(d.getTime() + 8 * 3600e3); }
  function tgl(s) { var p = String(s || '').slice(0, 10).split('-'); return p.length < 3 ? '–' : Number(p[2]) + ' ' + BLS[Number(p[1]) - 1]; }
  function jam(ts) { var w = wita(ts); if (!w) return '–'; var i = w.toISOString(); return tgl(i) + ' ' + i.slice(11, 16); }
  function lalu(ts) {
    var d = new Date(ts); if (isNaN(d)) return '–';
    var m = Math.round((Date.now() - d) / 60000);
    if (m < 1) return 'baru saja'; if (m < 60) return m + ' menit lalu';
    var j = Math.round(m / 60); if (j < 24) return j + ' jam lalu';
    return jam(ts);
  }
  function blnIni() { var w = wita(Date.now()).toISOString(); return w.slice(0, 7); }
  function geserBln(b, n) { var y = +b.slice(0, 4), m = +b.slice(5, 7) + n; while (m < 1) { m += 12; y--; } while (m > 12) { m -= 12; y++; } return y + '-' + ('0' + m).slice(-2); }
  function namaBln(b) { return BLS[+b.slice(5, 7) - 1] + ' ' + b.slice(0, 4); }

  var CSS = '' +
    '.ma-pf{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:12px;margin-bottom:16px}' +
    '.ma-pf>div{background:#fff;border:1px solid var(--garis);border-radius:14px;padding:14px 16px;display:flex;flex-direction:column;gap:4px}' +
    '.ma-pf h4{margin:0 0 4px;font-size:15px;display:flex;justify-content:space-between;align-items:center;gap:8px}' +
    '.ma-pf p{margin:0;font-size:13px;color:var(--teks2)}' +
    '.ma-bl{display:flex;gap:8px;flex-wrap:wrap;margin:0 0 12px}.ma-bl button{height:38px;padding:0 14px;border:1px solid var(--garis);border-radius:999px;background:#fff;font-weight:700;font-size:13.5px;color:var(--teks2);cursor:pointer}' +
    '.ma-bl button[aria-pressed="true"]{background:var(--navy,#172434);border-color:var(--navy,#172434);color:#fff}' +
    '.ma-x{color:var(--merah);font-weight:800}.ma-ok{color:var(--hijau);font-weight:700}' +
    '.ma-d summary{cursor:pointer;font-weight:700;color:var(--biru);font-size:13.5px;padding:4px 0}' +
    '.ma-d .gulir{max-height:420px;overflow-y:auto;margin-top:6px}';

  var A = { el: null, sb: null, data: null, bulan: '' };

  async function muat() {
    if (A.data) A.el.style.opacity = '.55';
    var r = await A.sb.rpc('mp_api_pantau_md', { p_bulan: A.bulan });
    A.el.style.opacity = '';
    if (r.error) { A.el.innerHTML = '<div class="msg bad">Data gagal dimuat: ' + esc(r.error.message) + '</div>'; return; }
    A.data = r.data; gambar();
  }

  function kartuPlatform(D) {
    var S = {}; (D.sambungan || []).forEach(function (s) { S[s.platform] = s; });
    var T = D.terakhir || {}, P = D.peringatan || [];
    return '<div class="ma-pf">' + ['tiktok', 'shopee', 'lazada'].map(function (p) {
      var s = S[p], masalah = P.filter(function (x) { return x.platform === p; }).length;
      if (!s) return '<div><h4><span>' + NAMA[p] + '</span><span class="label abu">Belum terhubung</span></h4><p>' + esc((D.tahap || {})[p] || 'Belum diajukan.') + '</p></div>';
      var habis = s.accessHabis && new Date(s.accessHabis) < new Date();
      var lbl = !s.aktif ? '<span class="label no">Nonaktif</span>' : habis ? '<span class="label no">Izin habis</span>' : masalah ? '<span class="label w">Ada gangguan</span>' : '<span class="label ok">Terhubung</span>';
      return '<div><h4><span>' + NAMA[p] + '</span>' + lbl + '</h4>' +
        '<p>Toko <b>' + esc(s.toko || '–') + '</b> · ' + fmt(s.izin) + ' izin baca</p>' +
        (T[p + '|baca_pesanan'] ? '<p>Pesanan terakhir ditarik <b>' + esc(lalu(T[p + '|baca_pesanan'])) + '</b></p>' : '<p>Pesanan belum pernah ditarik.</p>') +
        '<p>Izin berlaku s/d ' + esc(jam(s.accessHabis)) + ' (diperpanjang otomatis)</p></div>';
    }).join('') + '</div>';
  }

  function gambar() {
    if (!document.getElementById('maCss')) { var st = document.createElement('style'); st.id = 'maCss'; st.textContent = CSS; document.head.appendChild(st); }
    var D = A.data, R = D.ringkas || {}, h = '';

    h += kartuPlatform(D);
    (D.peringatan || []).forEach(function (x) {
      h += '<div class="msg bad"><b>' + esc(NAMA[x.platform] || x.platform) + ': ' + esc(JENIS[x.jenis] || x.jenis) + '</b> sejak ' + esc(jam(x.sejak)) +
        (x.kali > 1 ? ' (' + fmt(x.kali) + 'x)' : '') + '. Penjualan di toko tetap berjalan; yang tertunda hanya data ke Master Data.</div>';
    });

    // Pencocokan Tokopedia
    var ini = blnIni();
    h += '<div class="cd"><div class="kpl"><h3>Pesanan Tokopedia: API vs file unggahan</h3><span class="sb">' + tgl(D.dari) + ' – ' + tgl(D.sampai) + '</span></div>' +
      '<div class="ma-bl" role="group" aria-label="Pilih bulan">' + [geserBln(ini, -2), geserBln(ini, -1), ini].map(function (b) {
        return '<button type="button" data-mab="' + b + '" aria-pressed="' + (b === D.bulan) + '">' + namaBln(b) + '</button>'; }).join('') + '</div>';
    h += '<div class="kp" style="margin-bottom:4px">' +
      '<div class="kt"><span class="l">Pesanan dari API</span><span class="v angka">' + fmt(R.api) + '</span><span class="k">termasuk ' + fmt((R.api || 0) - (R.apiBukanBatal || 0)) + ' batal / belum dibayar</span></div>' +
      '<div class="kt"><span class="l">Cocok dengan file</span><span class="v angka">' + fmt(R.cocok) + '</span><span class="k">' + (R.bedaIsi ? '<b class="ma-x">' + fmt(R.bedaIsi) + ' isinya beda</b>' : 'jumlah barang &amp; subtotal sama') + '</span></div>' +
      '<div class="kt"><span class="l">Terlewat dari file</span><span class="v angka' + (R.terlewat ? ' mn' : '') + '">' + fmt(R.terlewat) + '</span><span class="k">' + (R.terlewat ? rp(R.terlewatNilai) + ', stoknya belum berkurang' : 'tidak ada') + '</span></div>' +
      '<div class="kt"><span class="l">Belum diunggah</span><span class="v angka">' + fmt(R.belumUnggah) + '</span><span class="k">dibuat setelah file terakhir</span></div></div>';
    h += '<p class="sb" style="margin:0">' + (D.batasManual ? 'File unggahan terakhir mencakup pesanan s/d <b>' + esc(jam(D.batasManual)) + ' WITA</b>. ' : 'Belum ada file unggahan. ') +
      '"Terlewat" = pesanan sebelum jam itu yang ada di API tapi tidak ada di file (tidak termasuk yang batal, karena tidak memengaruhi stok).</p>';

    var Lw = D.daftarTerlewat || [], Bd = D.daftarBeda || [], Hm = D.daftarHanyaManual || [];
    if (Lw.length) h += '<details class="ma-d"><summary>' + fmt(Lw.length) + ' pesanan terlewat ›</summary><div class="gulir"><table class="tabel"><thead><tr><th>No. pesanan</th><th>Dibuat</th><th>Status</th><th class="r">Barang</th><th class="r">Subtotal</th></tr></thead><tbody>' +
      Lw.map(function (x) { return '<tr><td>' + esc(x.no) + '</td><td>' + esc(jam(x.w)) + '</td><td>' + esc(STATUS[x.s] || x.s) + '</td><td class="r">' + fmt(x.q) + '</td><td class="r">' + rp(x.v) + '</td></tr>'; }).join('') + '</tbody></table></div></details>';
    if (Bd.length) h += '<details class="ma-d"><summary>' + fmt(Bd.length) + ' pesanan isinya beda ›</summary><div class="gulir"><table class="tabel"><thead><tr><th>No. pesanan</th><th>Dibuat</th><th class="r">Barang API / file</th><th class="r">Subtotal API / file</th></tr></thead><tbody>' +
      Bd.map(function (x) { return '<tr><td>' + esc(x.no) + '</td><td>' + esc(jam(x.w)) + '</td><td class="r">' + fmt(x.qa) + ' / ' + fmt(x.qm) + '</td><td class="r">' + rp(x.va) + ' / ' + rp(x.vm) + '</td></tr>'; }).join('') + '</tbody></table></div></details>';
    if (Hm.length) h += '<details class="ma-d"><summary>' + fmt(Hm.length) + ' pesanan hanya ada di file ›</summary><div class="gulir"><table class="tabel"><thead><tr><th>No. pesanan</th><th>Dibuat</th><th>Status di file</th><th class="r">Barang</th></tr></thead><tbody>' +
      Hm.map(function (x) { return '<tr><td>' + esc(x.no) + '</td><td>' + esc(jam(x.w)) + '</td><td>' + esc(x.s || '–') + '</td><td class="r">' + fmt(x.q) + '</td></tr>'; }).join('') + '</tbody></table></div></details>';

    var Hr = (D.harian || []).filter(function (x) { return x.api || x.man; });
    if (Hr.length) h += '<details class="ma-d"><summary>Per hari ›</summary><div class="gulir"><table class="tabel"><thead><tr><th>Tanggal</th><th class="r">API</th><th class="r">File</th><th class="r">Terlewat</th></tr></thead><tbody>' +
      Hr.slice().reverse().map(function (x) { return '<tr><td>' + tgl(x.t) + '</td><td class="r">' + fmt(x.api) + '</td><td class="r">' + fmt(x.man) + '</td><td class="r">' + (x.lewat ? '<span class="ma-x">' + fmt(x.lewat) + '</span>' : '–') + '</td></tr>'; }).join('') +
      '</tbody></table></div><p class="sb" style="margin:6px 0 0">Kolom API termasuk pesanan batal; kolom File termasuk pesanan batal di file.</p></details>';

    var St = D.status || [];
    if (St.length) h += '<details class="ma-d"><summary>Status pesanan bulan ini (dari API) ›</summary><div class="gulir"><table class="tabel"><thead><tr><th>Status</th><th class="r">Pesanan</th><th class="r">Subtotal</th></tr></thead><tbody>' +
      St.map(function (x) { return '<tr><td>' + esc(STATUS[x.s] || x.s) + '</td><td class="r">' + fmt(x.n) + '</td><td class="r">' + rp(x.v) + '</td></tr>'; }).join('') + '</tbody></table></div></details>';
    h += '</div>';

    // Catatan kejadian
    var Lg = D.log || [];
    h += '<div class="cd"><details class="ma-d"><summary>Catatan sambungan terakhir (' + Lg.length + ') ›</summary><div class="gulir"><table class="tabel"><thead><tr><th>Waktu</th><th>Platform</th><th>Kejadian</th><th>Keterangan</th></tr></thead><tbody>' +
      Lg.map(function (x) { return '<tr><td>' + esc(jam(x.w)) + '</td><td>' + esc(NAMA[x.platform] || x.platform) + '</td><td>' + (x.ok ? '<span class="ma-ok">✓</span> ' : '<span class="ma-x">✕</span> ') + esc(KEJADIAN[x.kejadian] || x.kejadian) + '</td><td><small>' + esc(x.rincian || '') + '</small></td></tr>'; }).join('') +
      '</tbody></table></div></details></div>';

    h += '<p class="sb">Halaman ini hanya membaca. Pesanan dari API belum mengurangi stok dan belum masuk accounting; stok tetap dari file yang diunggah seperti biasa. ' +
      'Jam pesanan di file unggahan Tokopedia tercatat 1 jam lebih awal (berkas memakai WIB); pencocokan di sini sudah memperhitungkannya.</p>';

    A.el.innerHTML = h;
    A.el.querySelectorAll('[data-mab]').forEach(function (b) { b.onclick = function () { A.bulan = b.getAttribute('data-mab'); muat(); }; });
  }

  window.MpApi = { gambar: function (el, sb) { A.el = el; A.sb = sb; if (!A.bulan) A.bulan = blnIni(); if (A.data) gambar(); else el.innerHTML = '<div class="ksg">Memuat sambungan marketplace…</div>'; muat(); } };
})();
