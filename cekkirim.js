/* =====================================================================
   CEK PAKET KELUAR (Kantor Packing) - 22 Des 2026, diubah 23 Des 2026
   Paket yang ditumpuk untuk kurir discan resinya satu per satu. Jumlah paket keluar harus sama dengan jumlah resi;
   sisanya langsung terlihat: belum dikemas, atau sudah dikemas tapi paketnya belum keluar.
   Hanya mencatat di sistem sendiri (kp_keluar); tidak mengubah apa pun di marketplace.
   Data: rpc kp_keluar_daftar, kp_cek_scan, kp_cek_urung (sql/357), kp_cek_tunda_hapus, kp_cek_segarkan (sql/339).
   ===================================================================== */
(function () {
  var NP = { tiktok: 'Tokopedia', shopee: 'Shopee', kilat: 'Shopee Kilat', lazada: 'Lazada' };
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function fmt(n) { return Math.round(Number(n) || 0).toLocaleString('id-ID'); }
  function jam(ts) { var d = new Date(ts); if (isNaN(d)) return '–'; return new Date(d.getTime() + 8 * 3600e3).toISOString().slice(11, 16); }
  function tglJam(ts) { var d = new Date(ts); if (isNaN(d)) return '–'; var w = new Date(d.getTime() + 8 * 3600e3).toISOString(); return w.slice(8, 10) + '/' + w.slice(5, 7) + ' ' + w.slice(11, 16); }

  var CSS = '' +
    '.ck-scan{display:flex;gap:10px;flex-wrap:wrap;align-items:stretch}.ck-scan input{flex:1 1 260px;font-size:20px;padding:14px 16px;font-weight:700;letter-spacing:.5px}' +
    '.ck-h{border-radius:14px;padding:16px 18px;margin-top:12px;border:2px solid transparent}.ck-h h4{margin:0 0 4px;font-size:20px;font-weight:800}.ck-h p{margin:0}' +
    '.ck-ok{background:#e8f7ee;border-color:#2e9e5b}.ck-ok h4{color:#1c7a41}' +
    '.ck-sudah{background:#fff6dd;border-color:#d39b00}.ck-sudah h4{color:#8a6400}' +
    '.ck-batal{background:#fde8e8;border-color:#d43b3b}.ck-batal h4{color:#b01f1f}' +
    '.ck-tunda{background:#eef1f5;border-color:#8793a3}.ck-tunda h4{color:#3d4a5c}' +
    '.ck-brg{margin:8px 0 0;padding:0;list-style:none}.ck-brg li{padding:5px 0;border-top:1px solid rgba(0,0,0,.08);display:flex;gap:10px;justify-content:space-between}' +
    '.ck-brg b.q{white-space:nowrap}.ck-t td{vertical-align:top}.ck-t small{display:block;color:var(--abu)}.ck-gulir{max-height:520px;overflow:auto}';

  var TAB = [['belum', 'Belum keluar'], ['keluar', 'Sudah keluar hari ini'], ['tanpa', 'Diambil kurir tanpa discan'], ['tarik', 'Perlu ditarik kembali'], ['tunda', 'Belum dikenali']];
  var A = { el: null, sb: null, data: null, tab: 'belum', toko: '', hasil: null, sibuk: false, antre: [], suara: null, pesan: '' };

  function bunyi(baik) {
    try {
      A.suara = A.suara || new (window.AudioContext || window.webkitAudioContext)();
      var o = A.suara.createOscillator(), g = A.suara.createGain();
      o.type = 'square'; o.frequency.value = baik ? 1250 : 240; g.gain.value = 0.08;
      o.connect(g); g.connect(A.suara.destination); o.start(); o.stop(A.suara.currentTime + (baik ? 0.09 : 0.45));
    } catch (e) { }
  }
  function fokus() { var i = document.getElementById('ckKode'); if (i) { try { i.focus(); } catch (e) { } } }

  async function muat(diam) {
    var r = await A.sb.rpc('kp_keluar_daftar');
    if (r.error) { if (!diam) A.el.innerHTML = '<div class="msg bad">Data gagal dimuat: ' + esc(r.error.message) + '</div>'; return; }
    A.data = r.data; KpSisa.ingat(A.data); if (diam) gambarBawah(); else gambar();
  }

  function barang(b) {
    if (!b || !b.length) return '';
    return '<ul class="ck-brg">' + b.map(function (x) {
      return '<li><span>' + (x.k ? '<b>' + esc(x.k) + (x.w ? ' ' + esc(x.w) : '') + '</b> · ' : '') + esc(x.n) + (x.v ? ' <span class="sb">(' + esc(x.v) + ')</span>' : '') + '</span><b class="q">× ' + fmt(x.q) + '</b></li>';
    }).join('') + '</ul>';
  }
  function kotakHasil() {
    var h = A.hasil; if (!h) return '';
    if (h.galat) return '<div class="ck-h ck-batal"><h4>Gagal mencatat</h4><p>' + esc(h.galat) + '</p></div>';
    if (h.hasil === 'tunda' || h.hasil === 'salah') return '<div class="ck-h ck-tunda"' + (h.lama ? ' style="border-color:#d43b3b;background:#fde8e8"' : '') + '><h4>' + (h.lama ? 'RESI LAMA, cetak ulang dulu' : h.hasil === 'salah' ? 'Kode tidak dikenali' : 'Belum dikenali, sedang dicari ke marketplace') + '</h4><p>' + esc(h.kode) + ' · ' + esc(h.pesan || '') + '</p></div>';
    return (h.pesanan || []).map(function (p) {
      var kls = p.hasil === 'ok' ? (p.isi ? 'ck-ok' : 'ck-sudah') : p.hasil === 'sudah' ? 'ck-sudah' : 'ck-batal';
      var jdl = p.hasil === 'ok' ? (p.isi ? 'Paket keluar tercatat' : 'Tercatat keluar, tapi isinya belum dicek di Kemas paket') : p.hasil === 'sudah' ? 'Sudah discan keluar (' + tglJam(p.waktu) + (p.oleh ? ', ' + esc(p.oleh) : '') + ')' : 'PESANAN DIBATALKAN, jangan dikirim';
      return '<div class="ck-h ' + kls + '"><h4>' + jdl + '</h4><p>' + (KpSisa.instan(p.platform, p.no) ? '<b style="color:#b45309">' + esc(KpSisa.namaIns(KpSisa.instan(p.platform, p.no))) + ', taruh terpisah</b> · ' : '') + KpSisa.titik(p.platform) + '<b>' + esc(NP[p.platform] || p.platform) + '</b> · pesanan ' + esc(p.no) + (p.resi ? ' · resi ' + esc(p.resi) : '') + (p.ekspedisi ? ' · ' + esc(p.ekspedisi) : '') + '</p>' + barang(p.barang) + '</div>';
    }).join('');
  }

  function pilih(k) { return (A.data[k] || []).filter(function (x) { return k === 'tunda' || !A.toko || x.p === A.toko; }); }
  function baris(L, t) {
    return '<table class="tabel ck-t"><tbody>' + L.map(function (x) {
      var isi = (x.b || []).map(function (y) { return (y.k ? y.k + (y.w ? ' ' + y.w : '') : y.n) + ' ×' + fmt(y.q); }).join(', ');
      var ket = t === 'belum' ? 'resi ' + tglJam(x.w) : t === 'keluar' ? 'keluar ' + jam(x.w) + (x.oleh ? ' · ' + x.oleh : '') + (x.isi ? '' : ' · isi belum dicek') : t === 'tanpa' ? 'diambil kurir ' + jam(x.w) + (x.isi ? ' · isi sudah dicek' : ' · isi belum dicek') : 'keluar ' + tglJam(x.w) + ' · lalu dibatalkan pembeli';
      var lihat = t === 'belum' && bisaCetak();
      return '<tr' + (lihat ? ' data-ck-lihat="' + esc(x.p + '|' + x.no) + '" style="cursor:pointer"' : '') + '><td>' + KpSisa.titik(x.p) + '<b>' + esc(x.resi || x.no) + '</b>' + (x.ins ? ' <b style="color:#b45309">' + esc(KpSisa.namaIns({ ins: x.ins })) + '</b>' : '') + (t === 'belum' && x.lewat ? ' <b style="color:var(--merah)">dari hari sebelumnya</b>' : '') + '<small>' + esc((x.eks ? x.eks + ' · ' : '') + 'pesanan ' + x.no + ' · ' + ket) + '</small>' + (isi ? '<small style="color:inherit">' + esc(isi) + '</small>' : '') + '</td>' +
        '<td class="r">' + (t === 'keluar' ? '<button type="button" class="tbl" data-ck-urung="' + esc(x.p + '|' + x.no) + '">Batalkan scan</button>' : fmt(x.n) + ' barang' + (lihat ? '<br><button type="button" class="tbl" style="margin-top:4px">Lihat & cetak resi</button>' : '')) + '</td></tr>';
    }).join('') + '</tbody></table>';
  }
  function isiTab() {
    var t = A.tab, L = pilih(t);
    if (!L.length) return '<div class="ksg">' + ({ belum: 'Tidak ada resi yang tertinggal.', keluar: 'Belum ada paket yang discan keluar hari ini.', tanpa: 'Tidak ada.', tarik: 'Tidak ada paket yang perlu ditarik kembali.', tunda: 'Tidak ada kode yang belum dikenali.' })[t] + '</div>';
    if (t === 'tunda') return '<div class="ck-gulir"><table class="tabel ck-t"><tbody>' + L.map(function (x) {
      return '<tr><td><b>' + esc(x.kode) + '</b><small>discan ' + tglJam(x.w) + ' · menunggu data marketplace</small></td><td class="r"><button type="button" class="tbl" data-ck-hapus="' + esc(x.kode) + '">Hapus</button></td></tr>'; }).join('') + '</tbody></table></div>';
    if (t !== 'belum') return '<div class="ck-gulir">' + baris(L, t) + '</div>';
    var K = L.filter(function (x) { return !x.isi; }), S = L.filter(function (x) { return x.isi; });
    return '<div class="ck-gulir">' + (S.length ? '<h4 style="margin:10px 0 2px;color:#8a6400">Sudah dikemas, paketnya belum discan keluar: ' + fmt(S.length) + '</h4><small style="color:var(--abu)">Cari paketnya. Kemungkinan tertinggal di meja atau belum discan.</small>' + baris(S, t) : '') +
      (K.length ? '<h4 style="margin:16px 0 2px;color:var(--merah)">Belum dikemas: ' + fmt(K.length) + '</h4><small style="color:var(--abu)">Resinya sudah ada, tapi isinya belum dicek di Kemas paket.' + (bisaCetak() ? ' Klik paketnya untuk melihat dan mencetak resinya.' : '') + '</small>' + (bisaCetak() ? '<div style="margin:8px 0 4px"><button type="button" class="tbl pri" id="ckCetakSemua">Cetak ' + fmt(Math.min(K.length, 100)) + ' resi yang belum dikemas</button></div>' : '') + baris(K, t) : '') + '</div>';
  }
  // Satu kalimat keputusan: cocok atau masih kurang berapa.
  function putusan(nb, nk) {
    var B = pilih('belum'), kemas = B.filter(function (x) { return !x.isi; }).length, tk = A.toko ? ' ' + NP[A.toko] : '';
    if (!nb && !nk) return '<div class="ck-h ck-tunda"><h4>Belum ada resi' + tk + ' untuk dicek</h4><p>' + (A.data.belumDiatur ? fmt(A.data.belumDiatur) + ' pesanan sudah masuk, tapi pengirimannya belum diatur, jadi belum punya resi.' : 'Resi muncul di sini setelah pengirimannya diatur.') + '</p></div>';
    if (!nb) return '<div class="ck-h ck-ok"><h4>COCOK: ' + fmt(nk) + ' resi' + tk + ', ' + fmt(nk) + ' paket keluar</h4><p>Tidak ada resi yang tertinggal.</p></div>';
    return '<div class="ck-h ck-batal"><h4>Masih kurang ' + fmt(nb) + ' paket' + tk + '</h4><p>' + [kemas ? fmt(kemas) + ' belum dikemas' : '', nb - kemas ? fmt(nb - kemas) + ' sudah dikemas tapi belum keluar' : ''].filter(Boolean).join(', ') + '.</p></div>';
  }
  function angka(p) { var h = function (k) { return A.data[k].filter(function (x) { return x.p === p; }).length; }; return { b: h('belum'), k: h('keluar') }; }
  function perKurir() {
    var m = {}; ['belum', 'keluar'].forEach(function (k) { pilih(k).forEach(function (x) { var n = (x.eks || 'Kurir belum diketahui'), o = m[n] = m[n] || { n: n, belum: 0, keluar: 0 }; o[k]++; }); });
    var L = Object.keys(m).map(function (n) { return m[n]; }).sort(function (a, b) { return b.belum + b.keluar - a.belum - a.keluar; }); if (!L.length) return '';
    return '<div class="cd"><div class="kpl"><h3>Per kurir</h3><span class="sb">cocokkan saat serah terima</span></div><div style="overflow-x:auto"><table class="tabel"><thead><tr><th>Kurir</th><th class="r">Resi</th><th class="r">Sudah keluar</th><th class="r">Kurang</th></tr></thead><tbody>' + L.map(function (o) {
      return '<tr><td>' + esc(o.n) + '</td><td class="r">' + fmt(o.belum + o.keluar) + '</td><td class="r"><b>' + fmt(o.keluar) + '</b></td><td class="r">' + (o.belum ? '<b style="color:var(--merah)">' + fmt(o.belum) + '</b>' : '0') + '</td></tr>'; }).join('') + '</tbody></table></div></div>';
  }

  function bawah() {
    var D = A.data, T = D.ditarik || {}, nb = pilih('belum').length, nk = pilih('keluar').length;
    if (A.tab !== 'belum' && A.tab !== 'keluar' && !D[A.tab].length) A.tab = 'belum';
    var h = putusan(nb, nk) + '<div class="kp" style="margin:14px 0 12px" role="group" aria-label="Pilih toko">' + ['shopee', 'kilat', 'tiktok', 'lazada'].map(function (p) {
      var n = angka(p), on = A.toko === p; return '<button type="button" class="kt" data-ck-toko="' + p + '" aria-pressed="' + on + '" style="font:inherit;text-align:left;cursor:pointer' + (on ? ';border-color:var(--navy,#172434);box-shadow:inset 0 0 0 1px var(--navy,#172434)' : '') + '"><span class="l">' + KpSisa.titik(p) + NP[p] + '</span><span class="v angka">' + fmt(n.k) + ' / ' + fmt(n.k + n.b) + '</span><span class="k">paket keluar dari jumlah resi' + (n.b ? '<b style="display:block;color:var(--merah)">kurang ' + fmt(n.b) + '</b>' : '') + '</span></button>'; }).join('') + '</div>' +
      '<div class="cd"><div role="group" aria-label="Pilih daftar" style="display:flex;gap:8px;flex-wrap:wrap;margin:0 0 10px">' + TAB.filter(function (t) { return t[0] === 'belum' || t[0] === 'keluar' || D[t[0]].length; }).map(function (t) {
        return '<button type="button" class="tbl" data-ck-tab="' + t[0] + '" aria-pressed="' + (A.tab === t[0]) + '"' + (A.tab === t[0] ? ' style="background:var(--navy,#172434);color:#fff;border-color:var(--navy,#172434)"' : '') + '>' + t[1] + ' (' + fmt(pilih(t[0]).length) + ')</button>'; }).join('') + '</div>' + isiTab() + '</div>' + perKurir() +
      '<p class="sb" style="margin:0 0 12px">Data pesanan terakhir ditarik: ' + ['shopee', 'tiktok', 'lazada'].filter(function (p) { return T[p]; }).map(function (p) { return NP[p] + ' ' + jam(T[p]); }).join(', ') + '.' + (D.belumDiatur && (nb || nk) ? ' ' + fmt(D.belumDiatur) + ' pesanan belum diatur pengirimannya, jadi belum dihitung di sini.' : '') + '</p>';
    return h;
  }
  // ---------- Lihat & cetak ulang resi yang tertinggal (file langsung dari marketplace, tidak disimpan) ----------
  function bisaCetak() { return !!(window.CetakResi && CetakResi.ambil); }
  function tutupResi() { var e = document.getElementById('ckResi'); if (e) e.remove(); if (A.resi && A.resi.url) { var u = A.resi.url; setTimeout(function () { URL.revokeObjectURL(u); }, 60000); } A.resi = null; fokus(); }
  async function bukaResi(L) {
    if (A.resi || !L.length) return; L = L.slice(0, 100); var R = A.resi = { L: L, n: 0 }; gambarResi();
    try { var h = await CetakResi.ambil(A.sb, L, function (n) { R.n = n; var e = document.getElementById('ckResiN'); if (e && A.resi === R) e.textContent = fmt(n) + ' dari ' + fmt(L.length); }); R.ok = h.ok; R.gagal = h.gagal; R.url = h.url; }
    catch (e) { R.ok = []; R.gagal = []; R.galat = e.message; }
    if (A.resi !== R) { if (R.url) URL.revokeObjectURL(R.url); return; }   // ditutup sebelum selesai
    gambarResi();
  }
  function gambarResi() {
    var R = A.resi, e = document.getElementById('ckResi'); if (!R) return;
    if (!e) { e = document.createElement('div'); e.id = 'ckResi'; e.setAttribute('role', 'dialog'); e.setAttribute('aria-modal', 'true'); e.setAttribute('aria-label', 'Resi'); e.style.cssText = 'position:fixed;inset:0;z-index:999;background:rgba(12,31,64,.55);display:flex;align-items:center;justify-content:center;padding:16px'; document.body.appendChild(e); }
    var satu = R.L.length === 1 ? R.L[0] : null, siap = R.ok && R.ok.length;
    e.innerHTML = '<div style="background:#fff;border-radius:16px;padding:18px;width:min(560px,100%);max-height:100%;overflow:auto;display:flex;flex-direction:column;gap:10px"><h3 style="margin:0">' + (satu ? KpSisa.titik(satu.p) + 'Resi ' + esc(satu.resi || satu.no) : fmt(R.L.length) + ' resi yang belum dikemas') + '</h3>' +
      (satu ? '<p style="margin:0">' + esc((satu.b || []).map(function (y) { return (y.k ? y.k + (y.w ? ' ' + y.w : '') : y.n) + ' ×' + fmt(y.q); }).join(', ')) + '</p>' : '') +
      (!R.ok ? '<div class="ksg" role="status">Mengambil resi… <span id="ckResiN">0 dari ' + fmt(R.L.length) + '</span></div>' : siap ? '<iframe id="ckResiPdf" title="Pratinjau resi" src="' + R.url + '#toolbar=0&view=FitH" style="width:100%;height:min(58vh,560px);border:1px solid var(--garis);border-radius:10px"></iframe>' : '<div class="msg bad">Resi gagal diambil. ' + esc(R.galat || (R.gagal[0] && R.gagal[0].alasan) || '') + '</div>') +
      (siap && R.gagal.length ? '<div class="msg bad">' + fmt(R.gagal.length) + ' resi gagal diambil: ' + esc(R.gagal.slice(0, 5).map(function (x) { return x.no + ' (' + x.alasan + ')'; }).join(', ')) + '</div>' : '') +
      (siap ? '<p class="sb" style="margin:0">Ini resi yang sama, bukan resi baru. Kalau resi lamanya ketemu, buang salah satu.</p>' : '') +
      '<div style="display:flex;gap:8px;flex-wrap:wrap">' + (siap ? '<button type="button" class="tbl pri" id="ckResiCetak">Cetak ' + fmt(R.ok.length) + ' resi</button>' : '') + '<button type="button" class="tbl" id="ckResiTutup">Tutup</button></div></div>';
    document.getElementById('ckResiTutup').onclick = tutupResi; e.onclick = function (v) { if (v.target === e) tutupResi(); };
    var c = document.getElementById('ckResiCetak'); if (c) { c.focus(); c.onclick = function () {
      try { var f = document.getElementById('ckResiPdf').contentWindow; f.focus(); f.print(); } catch (x) { window.open(R.url, '_blank'); }
      if (R.catat) return; R.catat = true;   // jendela cetak dibuka ulang tidak dihitung dua kali
      ['shopee', 'tiktok', 'lazada'].forEach(function (p) { var no = R.ok.filter(function (x) { return x.p === p; }).map(function (x) { return x.no; }); if (no.length) A.sb.rpc('kp_cetak_catat', { p_platform: p, p_no: no, p_luar: false }).then(function () { }, function () { }); });
    }; }
  }
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && A.resi) tutupResi(); });

  function gambarBawah() {
    var b = document.getElementById('ckBawah'); if (!b) return gambar();
    b.innerHTML = bawah(); pasangBawah();
  }
  function pasangBawah() {
    A.el.querySelectorAll('[data-ck-toko]').forEach(function (b) { b.onclick = function () { var t = b.getAttribute('data-ck-toko'); A.toko = A.toko === t ? '' : t; gambarBawah(); fokus(); }; });
    A.el.querySelectorAll('[data-ck-lihat]').forEach(function (b) { b.onclick = function () { var k = b.getAttribute('data-ck-lihat'); bukaResi(A.data.belum.filter(function (x) { return x.p + '|' + x.no === k; })); }; });
    var cs = document.getElementById('ckCetakSemua'); if (cs) cs.onclick = function () { bukaResi(pilih('belum').filter(function (x) { return !x.isi; })); };
    A.el.querySelectorAll('[data-ck-tab]').forEach(function (b) { b.onclick = function () { A.tab = b.getAttribute('data-ck-tab'); gambarBawah(); fokus(); }; });
    A.el.querySelectorAll('[data-ck-urung]').forEach(function (b) { b.onclick = async function () {
      if (b.disabled) return; b.disabled = true; var p = b.getAttribute('data-ck-urung').split('|');
      var r = await A.sb.rpc('kp_cek_urung', { p_platform: p[0], p_no: p.slice(1).join('|') });
      if (r.error) { b.disabled = false; pesan('Gagal membatalkan: ' + r.error.message, true); return; }
      await muat(true); fokus();
    }; });
    A.el.querySelectorAll('[data-ck-hapus]').forEach(function (b) { b.onclick = async function () {
      if (b.disabled) return; b.disabled = true;
      var r = await A.sb.rpc('kp_cek_tunda_hapus', { p_kode: b.getAttribute('data-ck-hapus') });
      if (r.error) { b.disabled = false; pesan('Gagal menghapus: ' + r.error.message, true); return; }
      await muat(true); fokus();
    }; });
  }
  function pesan(t, buruk) { var m = document.getElementById('ckPesan'); if (m) m.innerHTML = t ? '<div class="msg ' + (buruk ? 'bad' : 'ok') + '">' + esc(t) + '</div>' : ''; }

  async function scan() {
    var i = document.getElementById('ckKode'); if (!i) return;
    var kode = i.value.trim(); i.value = ''; fokus();
    // Scan beruntun: kode masuk antrean dan dicatat satu per satu, supaya scan cepat tidak hilang atau tergabung dengan kode berikutnya.
    if (kode) A.antre.push(kode);
    if (A.sibuk || !A.antre.length) return;
    A.sibuk = true; pesan('');
    var gagal = [], berhasil = false;
    while (A.antre.length) {
      var k = A.antre.shift(), r;
      if (/^\d{4}$/.test(k)) { A.hasil = { hasil: 'salah', kode: k, pesan: 'Ini label barang, bukan resi. Scan barcode resi di paketnya.' }; bunyi(false); var h4 = document.getElementById('ckHasil'); if (h4) h4.innerHTML = kotakHasil(); continue; }
      try { r = await A.sb.rpc('kp_cek_scan', { p_kode: k }); } catch (e) { r = { error: { message: 'internet terputus' } }; }
      if (r.error) gagal.push(k); else berhasil = true;
      A.hasil = r.error ? { galat: k + ' belum tercatat: ' + r.error.message } : r.data;
      bunyi(!r.error && r.data && r.data.hasil === 'ok' && r.data.pesanan.every(function (p) { return p.isi; }));
      var hs = document.getElementById('ckHasil'); if (hs) hs.innerHTML = kotakHasil();
    }
    A.sibuk = false;
    if (gagal.length) pesan('Belum tercatat, scan ulang: ' + gagal.join(', '), true);
    if (berhasil) muat(true);
    if (A.hasil && A.hasil.hasil === 'tunda') cariLangsung();
  }
  // Aturan 22 Des 2026: resi belum dikenali -> langsung dicari ke marketplace. Kodenya sudah disimpan, jadi scan paket lain boleh jalan terus;
  // begitu pesanannya ketemu, kode dicocokkan sendiri (kp_keluar_daftar) dan kotak hasil berubah hijau.
  async function cariLangsung() {
    if (A.mencari) { A.mencari = 3; return; }
    A.mencari = 3;
    while (A.mencari-- > 0) {
      try { await A.sb.rpc('kp_resi_cari'); } catch (e) { }
      await new Promise(function (x) { setTimeout(x, 8000); }); await muat(true); await new Promise(function (x) { setTimeout(x, 8000); }); await muat(true);
      var h = A.hasil, T = (A.data && A.data.tunda) || [];
      if (h && h.hasil === 'tunda' && !T.some(function (x) { return x.kode === h.kode; })) {
        var r = await A.sb.rpc('kp_cek_scan', { p_kode: h.kode });
        if (!r.error && A.hasil === h) {
          (r.data.pesanan || []).forEach(function (p) { if (p.hasil === 'sudah') p.hasil = 'ok'; });
          A.hasil = r.data; var e2 = document.getElementById('ckHasil'); if (e2) e2.innerHTML = kotakHasil(); bunyi((r.data.pesanan || []).every(function (p) { return p.hasil === 'ok'; }));
        }
      }
      if (!T.length) break;
    }
    A.mencari = 0;
  }

  function gambar() {
    if (!document.getElementById('ckCss')) { var st = document.createElement('style'); st.id = 'ckCss'; st.textContent = CSS; document.head.appendChild(st); }
    A.el.innerHTML = '<div id="ckPesan"></div><div class="cd"><div class="kpl"><h3>Cek paket keluar</h3><span class="sb">scan resi tiap paket yang ditumpuk untuk kurir</span></div>' +
      '<div class="ck-scan"><input class="isian" id="ckKode" type="text" inputmode="text" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="Scan resi di sini" aria-label="Scan nomor resi atau nomor pesanan">' +
      '<button type="button" class="tbl pri" id="ckCatat">Catat</button><button type="button" class="tbl" id="ckSegar">Tarik data terbaru</button></div>' +
      '<div id="ckHasil" aria-live="assertive">' + kotakHasil() + '</div></div><div id="ckBawah">' + bawah() + '</div>';
    var i = document.getElementById('ckKode');
    i.onkeydown = function (e) { if (e.key === 'Enter') { e.preventDefault(); scan(); } };
    document.getElementById('ckCatat').onclick = scan;
    document.getElementById('ckSegar').onclick = async function () {
      var b = this; if (b.disabled) return; b.disabled = true;
      var r = await A.sb.rpc('kp_cek_segarkan');
      pesan(r.error ? 'Gagal menarik data: ' + r.error.message : (r.data && r.data.pesan) || '', !!r.error || !(r.data && r.data.ok));
      setTimeout(function () { b.disabled = false; muat(true); }, 60000); fokus();
    };
    pasangBawah(); fokus();
  }

  // Kursor hilang dari kotak scan (mis. habis menekan tombol): ketikan scanner tetap diarahkan ke kotak scan.
  document.addEventListener('keydown', function (e) {
    var i = document.getElementById('ckKode'); if (!i || A.resi || i.offsetParent === null || e.ctrlKey || e.altKey || e.metaKey || e.key.length !== 1 || e.key === ' ') return;
    var t = e.target; if (t && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) return;
    i.focus();
  }, true);

  window.CekKirim = { gambar: function (el, sb) { A.el = el; A.sb = sb; if (A.data) gambar(); else el.innerHTML = '<div class="ksg">Memuat cek paket keluar…</div>'; muat(); } };
})();
