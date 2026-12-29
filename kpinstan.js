/* =====================================================================
   KABAR PAKET INSTAN (Kantor Packing) - 22 Des 2026
   Dicek tiap 20 detik di semua menu. Paket instan baru: bunyi + pita oranye di atas halaman, bunyi diulang tiap menit sampai ditekan "Kerjakan" atau "Nanti".
   Data: rpc kp_instan_baca (sql/355); pesanan ditarik dari Shopee & Tokopedia tiap 1 menit oleh Edge Function pesanan-cepat.
   Kode jemput (29 Des 2026, sql/403): paket instan Shopee dan Tokopedia (sql/404) yang menunggu kurir, kodenya dicocokkan dengan HP kurir. Resi berganti = peringatan merah + tombol cetak ulang.
   ===================================================================== */
(function () {
  var K = { sb: null, buka: null, ada: [], jemput: [], tahu: {}, segar: null, bunyiAkhir: 0, detak: 0, sidik: null, judul: '' };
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
  function isi(x) { return (x.b || []).map(function (y) { return (y.k ? y.k + (y.w ? ' ' + y.w : '') : y.n) + ' ×' + (Number(y.q) || 1); }).join(', '); }
  function jam(t) { var d = new Date(t); return isNaN(d) ? '' : new Date(d.getTime() + 8 * 36e5).toISOString().slice(11, 16); }
  function kotakJemput() {
    var S = K.jemput, J = K.lihat ? S : S.filter(function (x) { return x.ganti; }); if (!S.length) return '';
    return '<div class="cd" id="kpJemput" style="margin:0 0 14px"><div style="display:flex;gap:12px;flex-wrap:wrap;align-items:center"><span style="flex:1 1 260px"><b>' + S.length + ' paket menunggu kurir instan</b><small style="display:block;color:var(--abu)">Serahkan paket hanya kalau kodenya sama dengan di HP kurir. Tokopedia tidak memberi kode, jadi cocokkan resinya.</small></span><button type="button" class="tbl" data-ki-lihat aria-expanded="' + !!K.lihat + '">' + (K.lihat ? 'Tutup' : 'Lihat daftar') + '</button></div>' + (J.length ? '<table class="tabel" style="margin-top:8px"><tbody>' + J.map(function (x) {
      var tua = x.dicek && Date.now() - Date.parse(x.dicek) > 10 * 6e4;
      return '<tr><td style="width:1%;white-space:nowrap;vertical-align:top;padding-right:16px"><b style="font-size:26px;letter-spacing:2px">' + esc(x.p === 'tiktok' ? String(x.resi || '').slice(-5) : x.kode || '–') + '</b><small style="display:block;color:' + (tua ? 'var(--merah)' : 'var(--abu)') + '">' + (x.p === 'tiktok' ? 'cocokkan resi' : x.dicek ? 'dicek ' + jam(x.dicek) : 'belum dicek') + '</small></td><td>' + KpSisa.titik(x.p) + '<b>' + esc(isi(x)) + '</b><small style="display:block;color:var(--abu)">' + esc(x.eks || 'Instan') + ' · pesanan ' + esc(x.no) + ' · resi ' + esc(x.resi) + '</small>' +
        (x.ganti ? '<b style="display:block;color:var(--merah)">Resi berganti, cetak ulang dan tempel yang baru.</b>' : '') + (x.gagal ? '<b style="display:block;color:#b45309">Gagal dijemput. Cek di Shopee Seller Centre, atur ulang jemputnya.</b>' : '') + '</td><td class="r" style="vertical-align:middle">' + (x.ganti ? '<button type="button" class="tbl pri" data-ki-ulang="' + esc(x.no) + '">Cetak ulang</button>' : '') + '</td></tr>'; }).join('') + '</tbody></table>' : '') + '</div>';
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
    h += kotakJemput();
    if (!h) { if (el) el.remove(); return; }
    if (!el) { el = document.createElement('div'); el.id = 'kpInstan'; }
    if (induk.firstChild !== el) induk.insertBefore(el, induk.firstChild);
    if (el.innerHTML !== h && el._h !== h) { el.innerHTML = h; el._h = h; }
    var lt = el.querySelector('[data-ki-lihat]'); if (lt) lt.onclick = function () { K.lihat = !K.lihat; gambar(); };
    el.querySelectorAll('[data-ki-ulang]').forEach(function (b) { b.onclick = function () { K.buka(); CetakResi.ulang(b.getAttribute('data-ki-ulang')); }; });
    el.querySelectorAll('[data-ki]').forEach(function (b) { b.onclick = function () { var k = b.getAttribute('data-ki'); tahu(); if (k === 'buka') K.buka(); }; });
  }
  async function cek() {
    var r; try { r = await K.sb.rpc('kp_instan_baca'); } catch (e) { r = { error: e }; }
    if (!r.error && r.data) {
      K.ada = r.data.ada || []; K.jemput = r.data.jemput || []; K.segar = r.data.segar;
      // daftar instan berubah (baru, resi keluar, selesai): layar Cetak resi yang sedang terbuka ikut disegarkan
      var s = K.ada.map(function (x) { return kunci(x) + (x.resi ? '+' : ''); }).join(); if (K.sidik !== null && s !== K.sidik && window.CetakResi) CetakResi.segarkan(); K.sidik = s;
    }
    if (K.ada.some(function (x) { return !K.tahu[kunci(x)]; }) && Date.now() - K.bunyiAkhir > 55000) { K.bunyiAkhir = Date.now(); bunyi(); }
    gambar();
  }
  window.KpInstan = { mulai: function (sb, buka) { if (K.detak) return; K.sb = sb; K.buka = buka; K.judul = document.title; cek(); K.detak = setInterval(cek, 20000); } };
})();
