/* =====================================================================
   STOK JUAL ONLINE (Master Data › Penjualan › Stok jual online)
   Stok jual online = Kantor Packing + Gudang utama (keputusan manajemen 22 Des 2026).
   Dibandingkan dengan target 30 hari (rata-rata terjual per hari di toko Official x 30)
   dan dengan stok yang tampil di marketplace (Shopee, Tokopedia, Lazada).
   Hanya baca: tidak mengubah stok di Master Data maupun di marketplace.
   Data: rpc mp_stok_jual_online() (sql/336).
   ===================================================================== */
(function () {
  var BLS = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function fmt(n) { return Math.round(Number(n) || 0).toLocaleString('id-ID'); }
  function des(n) { return (Math.round((Number(n) || 0) * 10) / 10).toLocaleString('id-ID'); }
  function jam(ts) { var d = new Date(ts); if (isNaN(d)) return '–'; var w = new Date(d.getTime() + 8 * 3600e3).toISOString(); return Number(w.slice(8, 10)) + ' ' + BLS[Number(w.slice(5, 7)) - 1] + ' ' + w.slice(11, 16); }

  var CSS = '' +
    '.so-cari{width:100%;max-width:320px;margin:0 0 10px}' +
    '.so-t td,.so-t th{white-space:nowrap}.so-t td:first-child{white-space:normal;min-width:180px}' +
    '.so-t .r{text-align:right}.so-x{color:var(--merah);font-weight:800}.so-w{color:#b26a00;font-weight:700}.so-ab{color:var(--teks2)}' +
    '.so-t small{display:block;color:var(--teks2)}' +
    '.so-gulir{max-height:560px;overflow:auto}.so-wr td{background:var(--latar2,#f6f7f9);font-size:.92em}';

  var FILTER = [['perhatian', 'Perlu perhatian'], ['kurang', 'Di bawah target'], ['lebih', 'Dijual melebihi stok'], ['minus', 'Stok minus'], ['tetap', 'Angka tetap'], ['semua', 'Semua']];
  var A = { el: null, sb: null, data: null, filter: 'perhatian', cari: '' };

  async function muat() {
    if (A.data) A.el.style.opacity = '.55';
    var r = await A.sb.rpc('mp_stok_jual_online');
    A.el.style.opacity = '';
    if (r.error) { A.el.innerHTML = '<div class="msg bad">Data gagal dimuat: ' + esc(r.error.message) + '</div>'; return; }
    A.data = r.data; gambar();
  }

  function cocokFilter(x) {
    if (A.filter === 'semua') return true;
    if (A.filter === 'perhatian') return x.mn || x.lb || x.kr;
    if (A.filter === 'kurang') return x.kr;
    if (A.filter === 'lebih') return x.lb;
    if (A.filter === 'minus') return x.mn;
    if (A.filter === 'tetap') return x.tt;
    return true;
  }

  function sel(v, tetap, total) {
    if (v == null) return '<td class="r so-ab">–</td>';
    if (tetap) return '<td class="r so-ab" title="Angka tetap di marketplace, bukan stok nyata">' + fmt(v) + '<small>angka tetap</small></td>';
    return '<td class="r' + (v > Math.max(total, 0) ? ' so-x' : '') + '">' + fmt(v) + '</td>';
  }

  var BUKA = {};
  function selW(v, total) {
    if (v == null) return '<td class="r so-ab">–</td>';
    if (v >= 10000) return '<td class="r so-ab">angka tetap</td>';
    return '<td class="r' + (v > Math.max(total, 0) ? ' so-x' : '') + '">' + fmt(v) + '</td>';
  }
  function barisWarna(y, adaLz) {
    var t = [];
    if (y.mn) t.push('<span class="so-x">minus</span>');
    if (y.lb) t.push('<span class="so-x">dijual melebihi stok</span>');
    if (y.kr) t.push('<span class="so-w">kurang ' + fmt(y.tg - Math.max(y.t, 0)) + '</span>');
    var cukup = y.hr == null ? '–' : y.t <= 0 ? '<span class="so-x">habis</span>' : fmt(y.hr) + ' hari';
    return '<tr class="so-wr"><td style="padding-left:22px">' + esc(y.w) + (t.length ? '<small>' + t.join(' · ') + '</small>' : '') + '</td>' +
      '<td class="r' + (y.kp < 0 ? ' so-x' : '') + '">' + fmt(y.kp) + '</td><td class="r">' + fmt(y.g) + '</td><td class="r"><b>' + fmt(y.t) + '</b></td>' +
      '<td class="r">' + (y.h ? des(y.h) : '–') + '</td><td class="r">' + (y.tg ? fmt(y.tg) : '–') + '</td><td class="r">' + cukup + '</td>' +
      selW(y.sp, y.t) + selW(y.tk, y.t) + (adaLz ? selW(y.lz, y.t) : '') + '</tr>';
  }

  function tabel() {
    var D = A.data, q = A.cari.trim().toLowerCase();
    var B = (D.baris || []).filter(cocokFilter).filter(function (x) { return !q || (x.k + ' ' + x.n + ' ' + (x.kat || '')).toLowerCase().indexOf(q) > -1; });
    var adaLz = (D.baris || []).some(function (x) { return x.lz != null; });
    if (!B.length) return '<div class="ksg">Tidak ada barang untuk pilihan ini.</div>';
    return '<div class="so-gulir"><table class="tabel so-t"><thead><tr><th>Barang</th><th class="r">Kantor Packing</th><th class="r">Gudang utama</th><th class="r">Stok jual online</th>' +
      '<th class="r">Terjual / hari</th><th class="r">Target 30 hari</th><th class="r">Cukup</th><th class="r">Shopee</th><th class="r">Tokopedia</th>' + (adaLz ? '<th class="r">Lazada</th>' : '') + '</tr></thead><tbody>' +
      B.map(function (x) {
        var tanda = [];
        if (x.kp < 0 || x.g < 0) tanda.push('<span class="so-x">stok minus</span>');
        if (x.lb) tanda.push('<span class="so-x">dijual melebihi stok</span>');
        if (x.kr && x.tg > Math.max(x.t, 0)) tanda.push('<span class="so-w">kurang ' + fmt(x.tg - Math.max(x.t, 0)) + ' dari target</span>');
        if (x.wMn) tanda.push('<span class="so-x">' + fmt(x.wMn) + ' warna minus</span>');
        if (x.wKr) tanda.push('<span class="so-w">' + fmt(x.wKr) + ' warna di bawah target</span>');
        var cukup = x.hr == null ? '–' : x.t <= 0 ? '<span class="so-x">habis</span>' : fmt(x.hr) + ' hari';
        return '<tr><td><b>' + esc(x.k) + '</b> ' + esc(x.n) + '<small>' + (tanda.length ? tanda.join(' · ') : esc(x.kat || '')) + '</small></td>' +
          '<td class="r' + (x.kp < 0 ? ' so-x' : '') + '">' + fmt(x.kp) + '</td><td class="r' + (x.g < 0 ? ' so-x' : '') + '">' + fmt(x.g) + '</td>' +
          '<td class="r"><b>' + fmt(x.t) + '</b></td><td class="r">' + (x.h ? des(x.h) : '–') + '</td><td class="r">' + (x.tg ? fmt(x.tg) : '–') + '</td><td class="r">' + cukup + '</td>' +
          sel(x.sp, x.spT, x.t) + sel(x.tk, x.tkT, x.t) + (adaLz ? sel(x.lz, x.lzT, x.t) : '') + '</tr>' +
          (x.w && x.w.length ? '<tr><td colspan="' + (adaLz ? 10 : 9) + '" style="padding-top:0"><button type="button" class="tbl" data-sow="' + esc(x.k) + '">' +
            (BUKA[x.k] ? 'Tutup' : 'Lihat') + ' ' + x.w.length + ' warna</button></td></tr>' + (BUKA[x.k] ? x.w.map(function (y) { return barisWarna(y, adaLz); }).join('') : '') : '');
      }).join('') + '</tbody></table></div>';
  }

  // ---------- Latihan kirim stok (25 Des 2026, sql/386): angka yang akan dikirim, dibandingkan dengan stok toko. Tidak mengirim apa pun. ----------
  var LT = null, LG = '', LF = 'penting', TK = [['shopee', 'Shopee'], ['tiktok', 'Tokopedia'], ['lazada', 'Lazada']];
  var LS = { cocok: 'Sudah cocok', naik: 'Akan naik', turun: 'Akan turun', jadi_ada: 'Kosong jadi ada', jadi_kosong: 'Ada jadi kosong', minus: 'Stok kita minus', tanpa_stok: 'Belum ada di stok kita', belum: 'Belum dipasangkan', tetap: 'Dibuat banyak, tidak diubah', mati: 'Sengaja dimatikan' };
  var LP = { penting: ['minus', 'jadi_ada', 'jadi_kosong'], beda: ['naik', 'turun'], belum: ['belum', 'tanpa_stok'] };
  function latihan() {
    if (LG) return '<div class="cd"><h3>Latihan kirim stok</h3><div class="msg bad">Gagal dimuat: ' + esc(LG) + '</div></div>';
    if (!LT) return '<div class="cd"><h3>Latihan kirim stok</h3><div class="ksg">Menghitung…</div></div>';
    var N = {}; (LT.ringkas || []).forEach(function (x) { N[x.p + x.s] = x.n; }); var ikut = function (p) { return ['cocok', 'naik', 'turun', 'jadi_ada', 'jadi_kosong', 'minus'].reduce(function (a, s) { return a + (N[p + s] || 0); }, 0); };
    var B = (LT.baris || []).filter(function (x) { return LP[LF].indexOf(x.s) > -1; });
    return '<div class="cd"><div class="kpl"><h3>Latihan kirim stok</h3><span class="sb">tidak mengirim apa pun ke toko</span></div><p style="margin:0 0 10px">Angka yang akan dikirim nanti = Kantor Packing + Gudang utama, dikurangi pesanan dan paket Kilat yang belum memotong stok. Stok toko masih diatur Master Online.</p>' +
      '<div class="gulir"><table class="tabel so-t"><thead><tr><th>Pilihan produk</th>' + TK.map(function (t) { return '<th class="r">' + t[1] + '</th>'; }).join('') + '</tr></thead><tbody>' +
      Object.keys(LS).filter(function (s) { return TK.some(function (t) { return N[t[0] + s]; }); }).map(function (s) { return '<tr><td>' + LS[s] + '</td>' + TK.map(function (t) { return '<td class="r">' + fmt(N[t[0] + s] || 0) + '</td>'; }).join('') + '</tr>'; }).join('') +
      '<tr><td><b>Cocok dari yang akan dikirim</b></td>' + TK.map(function (t) { var i = ikut(t[0]); return '<td class="r"><b>' + (i ? Math.round((N[t[0] + 'cocok'] || 0) / i * 100) : 0) + '%</b></td>'; }).join('') + '</tr></tbody></table></div>' +
      '<div role="group" aria-label="Pilih daftar" style="display:flex;gap:8px;flex-wrap:wrap;margin:14px 0 10px">' + [['penting', 'Paling penting'], ['beda', 'Angkanya berbeda'], ['belum', 'Belum bisa dikirim']].map(function (f) { return '<button type="button" class="tbl" data-lt="' + f[0] + '" aria-pressed="' + (LF === f[0]) + '"' + (LF === f[0] ? ' style="background:var(--navy,#172434);color:#fff;border-color:var(--navy,#172434)"' : '') + '>' + f[1] + ' (' + fmt((LT.baris || []).filter(function (x) { return LP[f[0]].indexOf(x.s) > -1; }).length) + ')</button>'; }).join('') + '</div>' +
      (B.length ? '<div class="so-gulir" style="max-height:420px"><table class="tabel so-t"><thead><tr><th>Produk di toko</th><th>Toko</th><th class="r">Stok toko</th><th class="r">Akan dikirim</th><th class="r">Kantor Packing</th><th class="r">Gudang utama</th><th class="r">Belum dipotong</th></tr></thead><tbody>' + B.map(function (x) {
        return '<tr><td><b>' + esc((x.k || '') + (x.w ? ' ' + x.w : '')) + '</b> ' + esc(x.n) + (x.v ? ' · ' + esc(x.v) : '') + '<small>' + LS[x.s] + '</small></td><td>' + esc((TK.filter(function (t) { return t[0] === x.p; })[0] || [])[1]) + '</td><td class="r">' + fmt(x.st) + '</td><td class="r">' + (x.kr == null ? '–' : '<b>' + fmt(x.kr) + '</b>') + '</td><td class="r' + (x.kp < 0 ? ' so-x' : '') + '">' + (x.kp == null ? '–' : fmt(x.kp)) + '</td><td class="r">' + (x.g == null ? '–' : fmt(x.g)) + '</td><td class="r">' + (x.kr == null ? '–' : fmt(x.d)) + '</td></tr>'; }).join('') + '</tbody></table></div>' : '<div class="ksg">Tidak ada.</div>') +
      '<p class="sb" style="margin:8px 0 0">Angka stok toko dibaca tiap pagi, jadi siang hari bisa sedikit berbeda karena penjualan. "Cocok" berarti selisihnya paling banyak 2 pcs.</p></div>';
  }
  function gambarLatihan() { var e = document.getElementById('soLatih'); if (!e) return; e.innerHTML = latihan(); e.querySelectorAll('[data-lt]').forEach(function (b) { b.onclick = function () { LF = b.getAttribute('data-lt'); gambarLatihan(); }; }); }
  async function muatLatihan() { var r; try { r = await A.sb.rpc('stok_kirim_daftar'); } catch (e) { r = { error: { message: 'Internet terputus.' } }; } LG = r.error ? r.error.message : r.data && r.data.ok ? '' : (r.data && r.data.pesan) || 'coba lagi'; if (!LG) LT = r.data; gambarLatihan(); }

  function gambar() {
    if (!document.getElementById('soCss')) { var st = document.createElement('style'); st.id = 'soCss'; st.textContent = CSS; document.head.appendChild(st); }
    var D = A.data, R = D.ringkas || {}, T = D.ditarik || {};
    var h = '<div class="cd"><div class="kpl"><h3>Stok jual online</h3><span class="sb">stok dihitung ' + esc(D.diperbarui || '–') + '</span></div>' +
      '<div class="kp" style="margin-bottom:4px">' +
      '<div class="kt"><span class="l">Di bawah target 30 hari</span><span class="v angka' + (R.kurang ? ' mn' : '') + '">' + fmt(R.kurang) + '</span><span class="k">dari ' + fmt(R.kode) + ' kode barang' + (R.warnaKurang ? '; ' + fmt(R.warnaKurang) + ' warna' : '') + '</span></div>' +
      '<div class="kt"><span class="l">Dijual melebihi stok</span><span class="v angka' + (R.lebih ? ' mn' : '') + '">' + fmt(R.lebih) + '</span><span class="k">stok di marketplace &gt; stok jual online</span></div>' +
      '<div class="kt"><span class="l">Stok minus</span><span class="v angka' + (R.minus ? ' mn' : '') + '">' + fmt(R.minus) + '</span><span class="k">perlu hitung ulang' + (R.warnaMinus ? ' (' + fmt(R.warnaMinus) + ' warna)' : '') + '</span></div>' +
      '<div class="kt"><span class="l">Angka tetap di marketplace</span><span class="v angka">' + fmt(R.tetap) + '</span><span class="k">stok ±90.000, bukan stok nyata</span></div></div>' +
      '<p class="sb" style="margin:0">Stok jual online = Kantor Packing + Gudang utama. Target 30 hari = rata-rata terjual per hari di toko Official (Shopee, Tokopedia, Lazada; ' + fmt(D.hari) + ' hari terakhir, dikurangi retur) × 30. ' +
      'Stok marketplace ditarik tiap pagi' + (T.shopee ? ' (Shopee ' + esc(jam(T.shopee)) + (T.tiktok ? ', Tokopedia ' + esc(jam(T.tiktok)) : '') + ')' : '') + '. Barang yang punya warna (cat) bisa dibuka per warna; angka ±90.000 per warna ditulis "angka tetap".</p></div>';

    h += '<div class="cd"><div class="ma-bl" role="group" aria-label="Pilih tampilan" style="display:flex;gap:8px;flex-wrap:wrap;margin:0 0 10px">' +
      FILTER.map(function (f) { return '<button type="button" class="tbl" data-sof="' + f[0] + '" aria-pressed="' + (A.filter === f[0]) + '"' + (A.filter === f[0] ? ' style="background:var(--navy,#172434);color:#fff;border-color:var(--navy,#172434)"' : '') + '>' + f[1] + '</button>'; }).join('') + '</div>' +
      '<input class="isian so-cari" type="search" id="soCari" placeholder="Cari kode atau nama barang" value="' + esc(A.cari) + '">' +
      '<div id="soTabel">' + tabel() + '</div></div>';

    h += '<div id="soLatih"></div>';
    h += '<p class="sb">Halaman ini hanya membaca: tidak mengubah stok di Master Data maupun di marketplace. Stok di marketplace saat ini masih diatur Master Online. ' +
      'Rincian warna diambil dari stok Kantor Packing dan Gudang utama per warna.</p>';

    A.el.innerHTML = h; gambarLatihan();
    A.el.querySelectorAll('[data-sof]').forEach(function (b) { b.onclick = function () { A.filter = b.getAttribute('data-sof'); gambar(); }; });
    var c = document.getElementById('soCari');
    var pasang = function () {
      A.el.querySelectorAll('[data-sow]').forEach(function (b) { b.onclick = function () { var k = b.getAttribute('data-sow'); BUKA[k] = !BUKA[k]; document.getElementById('soTabel').innerHTML = tabel(); pasang(); }; });
    };
    pasang();
    if (c) c.oninput = function () { A.cari = c.value; document.getElementById('soTabel').innerHTML = tabel(); pasang(); };
  }

  window.StokOnline = { gambar: function (el, sb) { A.el = el; A.sb = sb; if (A.data) gambar(); else el.innerHTML = '<div class="ksg">Memuat stok jual online…</div>'; muat(); muatLatihan(); } };
})();
