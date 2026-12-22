/* =====================================================================
   KABAR PAKET INSTAN (Kantor Packing) - 22 Des 2026
   Dicek tiap 20 detik di semua menu. Paket instan baru: bunyi + pita oranye di atas halaman, bunyi diulang tiap menit sampai ditekan "Kerjakan" atau "Nanti".
   Data: rpc kp_instan_baca (sql/355); pesanan ditarik dari Shopee & Tokopedia tiap 1 menit oleh Edge Function pesanan-cepat.
   ===================================================================== */
(function () {
  var K = { sb: null, buka: null, ada: [], tahu: {}, segar: null, bunyiAkhir: 0, detak: 0, sidik: null, judul: '' };
  try { K.tahu = JSON.parse(localStorage.getItem('kpInstanTahu') || '{}') || {}; } catch (e) { }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function kunci(x) { return x.p + '|' + x.no; }
  function bunyi() {
    try {
      var c = K.suara = K.suara || new (window.AudioContext || window.webkitAudioContext)(); if (c.state === 'suspended') c.resume();
      [0, 0.35, 0.7].forEach(function (t) { var o = c.createOscillator(), g = c.createGain(); o.frequency.value = 880; g.gain.value = 0.15; o.connect(g); g.connect(c.destination); o.start(c.currentTime + t); o.stop(c.currentTime + t + 0.22); });
    } catch (e) { }
  }
  function tahu() {
    var batas = Date.now() - 8 * 864e5; K.ada.forEach(function (x) { K.tahu[kunci(x)] = Date.now(); });
    Object.keys(K.tahu).forEach(function (k) { if (K.tahu[k] < batas) delete K.tahu[k]; });
    try { localStorage.setItem('kpInstanTahu', JSON.stringify(K.tahu)); } catch (e) { }
    gambar();
  }
  function gambar() {
    var induk = document.getElementById('mIsi'), el = document.getElementById('kpInstan'); if (!induk) return;
    var B = K.ada.filter(function (x) { return !K.tahu[kunci(x)]; }), telat = K.segar ? Math.floor((Date.now() - Date.parse(K.segar)) / 60000) : 0;
    document.title = (B.length ? '(' + B.length + ' INSTAN) ' : '') + K.judul;
    var h = '';
    if (B.length) h += '<div role="alert" style="display:flex;gap:12px;flex-wrap:wrap;align-items:center;background:#fff4e0;border:2px solid #d97706;border-radius:14px;padding:12px 16px;margin:0 0 14px;color:#5c3300"><span style="flex:1 1 260px"><b style="font-size:17px">' + B.length + ' paket instan baru</b>' +
      B.slice(0, 3).map(function (x) { return '<small style="display:block">' + KpSisa.titik(x.p) + esc(KpSisa.namaIns(x)) + ': ' + esc((x.b || []).map(function (y) { return (y.k ? y.k + (y.w ? ' ' + y.w : '') : y.n) + ' ×' + (Number(y.q) || 1); }).join(', ')) + '</small>'; }).join('') + (B.length > 3 ? '<small style="display:block">dan ' + (B.length - 3) + ' lagi</small>' : '') +
      '</span><button type="button" class="tbl pri" data-ki="buka">Kerjakan</button><button type="button" class="tbl" data-ki="nanti">Nanti</button></div>';
    if (telat >= 5) h += '<div class="msg bad" style="margin:0 0 14px">Pesanan instan belum diperbarui ' + (telat > 1440 ? 'lebih dari sehari' : telat + ' menit') + '. Cek juga notifikasi Shopee dan Tokopedia.</div>';
    if (!h) { if (el) el.remove(); return; }
    if (!el) { el = document.createElement('div'); el.id = 'kpInstan'; }
    if (induk.firstChild !== el) induk.insertBefore(el, induk.firstChild);
    if (el.innerHTML !== h && el._h !== h) { el.innerHTML = h; el._h = h; }
    el.querySelectorAll('[data-ki]').forEach(function (b) { b.onclick = function () { var k = b.getAttribute('data-ki'); tahu(); if (k === 'buka') K.buka(); }; });
  }
  async function cek() {
    var r; try { r = await K.sb.rpc('kp_instan_baca'); } catch (e) { r = { error: e }; }
    if (!r.error && r.data) {
      K.ada = r.data.ada || []; K.segar = r.data.segar;
      // daftar instan berubah (baru, resi keluar, selesai): layar Cetak resi yang sedang terbuka ikut disegarkan
      var s = K.ada.map(function (x) { return kunci(x) + (x.resi ? '+' : ''); }).join(); if (K.sidik !== null && s !== K.sidik && window.CetakResi) CetakResi.segarkan(); K.sidik = s;
    }
    if (K.ada.some(function (x) { return !K.tahu[kunci(x)]; }) && Date.now() - K.bunyiAkhir > 55000) { K.bunyiAkhir = Date.now(); bunyi(); }
    gambar();
  }
  window.KpInstan = { mulai: function (sb, buka) { if (K.detak) return; K.sb = sb; K.buka = buka; K.judul = document.title; cek(); K.detak = setInterval(cek, 20000); } };
})();
