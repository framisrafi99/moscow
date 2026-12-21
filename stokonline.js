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
    '.so-gulir{max-height:560px;overflow:auto}';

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

  function tabel() {
    var D = A.data, q = A.cari.trim().toLowerCase();
    var B = (D.baris || []).filter(cocokFilter).filter(function (x) { return !q || (x.k + ' ' + x.n + ' ' + (x.kat || '')).toLowerCase().indexOf(q) > -1; });
    var adaLz = (D.baris || []).some(function (x) { return x.lz != null; });
    if (!B.length) return '<div class="ksg">Tidak ada barang untuk pilihan ini.</div>';
    return '<div class="so-gulir"><table class="tabel so-t"><thead><tr><th>Barang</th><th class="r">Kantor Packing</th><th class="r">Gudang utama</th><th class="r">Stok jual online</th>' +
      '<th class="r">Terjual / hari</th><th class="r">Target 30 hari</th><th class="r">Cukup</th><th class="r">Shopee</th><th class="r">Tokopedia</th>' + (adaLz ? '<th class="r">Lazada</th>' : '') + '</tr></thead><tbody>' +
      B.map(function (x) {
        var tanda = [];
        if (x.mn) tanda.push('<span class="so-x">stok minus</span>');
        if (x.lb) tanda.push('<span class="so-x">dijual melebihi stok</span>');
        if (x.kr) tanda.push('<span class="so-w">kurang ' + fmt(x.tg - Math.max(x.t, 0)) + ' dari target</span>');
        var cukup = x.hr == null ? '–' : x.t <= 0 ? '<span class="so-x">habis</span>' : fmt(x.hr) + ' hari';
        return '<tr><td><b>' + esc(x.k) + '</b> ' + esc(x.n) + '<small>' + (tanda.length ? tanda.join(' · ') : esc(x.kat || '')) + '</small></td>' +
          '<td class="r' + (x.kp < 0 ? ' so-x' : '') + '">' + fmt(x.kp) + '</td><td class="r' + (x.g < 0 ? ' so-x' : '') + '">' + fmt(x.g) + '</td>' +
          '<td class="r"><b>' + fmt(x.t) + '</b></td><td class="r">' + (x.h ? des(x.h) : '–') + '</td><td class="r">' + (x.tg ? fmt(x.tg) : '–') + '</td><td class="r">' + cukup + '</td>' +
          sel(x.sp, x.spT, x.t) + sel(x.tk, x.tkT, x.t) + (adaLz ? sel(x.lz, x.lzT, x.t) : '') + '</tr>';
      }).join('') + '</tbody></table></div>';
  }

  function gambar() {
    if (!document.getElementById('soCss')) { var st = document.createElement('style'); st.id = 'soCss'; st.textContent = CSS; document.head.appendChild(st); }
    var D = A.data, R = D.ringkas || {}, T = D.ditarik || {};
    var h = '<div class="cd"><div class="kpl"><h3>Stok jual online</h3><span class="sb">stok dihitung ' + esc(D.diperbarui || '–') + '</span></div>' +
      '<div class="kp" style="margin-bottom:4px">' +
      '<div class="kt"><span class="l">Di bawah target 30 hari</span><span class="v angka' + (R.kurang ? ' mn' : '') + '">' + fmt(R.kurang) + '</span><span class="k">dari ' + fmt(R.kode) + ' kode barang</span></div>' +
      '<div class="kt"><span class="l">Dijual melebihi stok</span><span class="v angka' + (R.lebih ? ' mn' : '') + '">' + fmt(R.lebih) + '</span><span class="k">stok di marketplace &gt; stok jual online</span></div>' +
      '<div class="kt"><span class="l">Stok minus</span><span class="v angka' + (R.minus ? ' mn' : '') + '">' + fmt(R.minus) + '</span><span class="k">perlu hitung ulang</span></div>' +
      '<div class="kt"><span class="l">Angka tetap di marketplace</span><span class="v angka">' + fmt(R.tetap) + '</span><span class="k">stok ±90.000, bukan stok nyata</span></div></div>' +
      '<p class="sb" style="margin:0">Stok jual online = Kantor Packing + Gudang utama. Target 30 hari = rata-rata terjual per hari di toko Official (Shopee, Tokopedia, Lazada; ' + fmt(D.hari) + ' hari terakhir, dikurangi retur) × 30. ' +
      'Stok marketplace ditarik tiap pagi' + (T.shopee ? ' (Shopee ' + esc(jam(T.shopee)) + (T.tiktok ? ', Tokopedia ' + esc(jam(T.tiktok)) : '') + ')' : '') + '; per kode = jumlah semua warna.</p></div>';

    h += '<div class="cd"><div class="ma-bl" role="group" aria-label="Pilih tampilan" style="display:flex;gap:8px;flex-wrap:wrap;margin:0 0 10px">' +
      FILTER.map(function (f) { return '<button type="button" class="tbl" data-sof="' + f[0] + '" aria-pressed="' + (A.filter === f[0]) + '"' + (A.filter === f[0] ? ' style="background:var(--navy,#172434);color:#fff;border-color:var(--navy,#172434)"' : '') + '>' + f[1] + '</button>'; }).join('') + '</div>' +
      '<input class="isian so-cari" type="search" id="soCari" placeholder="Cari kode atau nama barang" value="' + esc(A.cari) + '">' +
      '<div id="soTabel">' + tabel() + '</div></div>';

    h += '<p class="sb">Halaman ini hanya membaca: tidak mengubah stok di Master Data maupun di marketplace. Stok di marketplace saat ini masih diatur Master Online. ' +
      'Stok Master Data dicatat per kode (semua warna dijumlah); perbandingan per warna menyusul.</p>';

    A.el.innerHTML = h;
    A.el.querySelectorAll('[data-sof]').forEach(function (b) { b.onclick = function () { A.filter = b.getAttribute('data-sof'); gambar(); }; });
    var c = document.getElementById('soCari');
    if (c) c.oninput = function () { A.cari = c.value; document.getElementById('soTabel').innerHTML = tabel(); };
  }

  window.StokOnline = { gambar: function (el, sb) { A.el = el; A.sb = sb; if (A.data) gambar(); else el.innerHTML = '<div class="ksg">Memuat stok jual online…</div>'; muat(); } };
})();
