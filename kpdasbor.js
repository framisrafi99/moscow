/* =====================================================================
   DASBOR PESANAN KANTOR PACKING - 23 Des 2026
   Naik turunnya pesanan MASUK: hari ke hari, minggu ke minggu, bulan ke bulan, atau rentang pilihan.
   Data: rpc kp_pesanan_dasbor() (sql/362), sejak 1 Okt 2026. Pekerjaan sekarang: rpc kp_kerja_kini() (sql/363). Hanya baca. Semua hitungan rentang dilakukan di sini, jadi ganti tanggal tidak menunggu server.
   Hari yang belum selesai selalu dibandingkan sampai JAM YANG SAMA (kolom s), supaya pagi hari tidak terlihat turun.
   ===================================================================== */
(function () {
  'use strict';
  var TOKO = [['shopee', 'Shopee', '#EE4D2D'], ['tiktok', 'Tokopedia', '#03AC0E'], ['lazada', 'Lazada', '#1A3FD6']];
  var BLN = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'], HR = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];
  var CSS = '.kd-u{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px;margin:14px 0 16px}' +
    '.kd-u button{display:flex;flex-direction:column;align-items:flex-start;justify-content:flex-start;text-align:left;background:#fff;border:1px solid var(--garis);border-radius:16px;padding:14px 16px;font:inherit;color:inherit;cursor:pointer;min-width:0}.kd-u button:hover{border-color:var(--biru)}' +
    '.kd-u button[aria-pressed=true]{border-color:var(--biru);box-shadow:0 0 0 1px var(--biru)}.kd-u b{display:block;font-size:26px;font-weight:800;line-height:1.2;margin:2px 0 4px}.kd-u .n{font-size:13px;font-weight:700;color:var(--teks2)}.kd-u small{display:block;font-size:12px;color:var(--abu);margin-top:4px}' +
    '.kd-k{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px;margin:14px 0 0}.kd-k button{display:flex;align-items:center;gap:14px;text-align:left;background:#fff;border:1px solid var(--garis);border-radius:16px;padding:12px 16px;font:inherit;color:inherit;cursor:pointer;min-width:0}.kd-k button:hover{border-color:var(--biru)}.kd-k .a{font-size:26px;font-weight:800;line-height:1.1;min-width:34px}.kd-k .nol .a{color:var(--abu)}.kd-k .t{flex:1;min-width:0;font-size:14px;font-weight:700}.kd-k small{display:block;font-size:12px;font-weight:500;color:var(--abu);margin-top:2px}.kd-k small.o{color:#9A5B00;font-weight:700}.kd-k small.m{color:var(--merah);font-weight:700}.kd-k .p{color:var(--abu);font-size:20px}' +
    '.kd-s{font-size:13.5px;font-weight:700;white-space:nowrap}.kd-s.naik{color:var(--hijau)}.kd-s.turun{color:var(--merah)}.kd-s.tetap{color:var(--abu)}' +
    '.kd-f{display:flex;flex-wrap:wrap;gap:8px;align-items:center}.kd-f .isian{width:auto;margin:0;height:40px;padding-top:0;padding-bottom:0;font-size:14px}.kd-f label{font-size:13px;color:var(--abu);display:inline-flex;align-items:center;gap:6px}' +
    '.kd-f .tbl[aria-pressed=true]{background:var(--navy);color:#fff;border-color:var(--navy)}' +
    '.kd-g{position:relative}.kd-g svg{display:block;width:100%;touch-action:pan-y}.kd-t{position:absolute;top:0;pointer-events:none;background:#fff;border:1px solid var(--garis);border-radius:10px;box-shadow:0 6px 18px rgba(15,27,42,.12);padding:8px 10px;font-size:12.5px;line-height:1.5;white-space:nowrap;z-index:2}' +
    '.kd-l{display:flex;flex-wrap:wrap;gap:4px 18px;font-size:13px;color:var(--teks2)}.kd-l i{display:inline-block;width:20px;height:0;border-top:3px solid var(--biru);margin-right:7px;vertical-align:4px}.kd-l i.b{border-top:2px dashed #7B8794}' +
    '.kd-2{display:grid;grid-template-columns:1fr 1fr;gap:16px}.kd-2>.cd{margin-bottom:16px}@media (max-width:560px){.kd-h td:nth-child(4),.kd-h th:nth-child(4){display:none}.kd-h td,.kd-h th{padding-left:4px!important;padding-right:4px!important;font-size:12.5px}}@media (max-width:700px){.kd-k{grid-template-columns:1fr;gap:8px}.kd-k button{padding:10px 14px}}@media (max-width:900px){.kd-2{grid-template-columns:1fr;gap:0}.kd-u{grid-template-columns:1fr 1fr}.kd-u b{font-size:22px}.kd-u button{padding:12px}}';
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function fmt(n) { return Math.round(Number(n) || 0).toLocaleString('id-ID'); }
  function $(i) { return document.getElementById(i); }
  function geser(t, n) { return new Date(Date.parse(t + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10); }
  function bulanGeser(b, n) { var p = b.split('-'); return new Date(Date.UTC(+p[0], +p[1] - 1 + n, 1)).toISOString().slice(0, 7); }
  function akhirBulan(b) { return geser(bulanGeser(b, 1) + '-01', -1); }
  function selisih(a, z) { return Math.round((Date.parse(z) - Date.parse(a)) / 864e5) + 1; }
  function hari(t) { return HR[new Date(t + 'T00:00:00Z').getUTCDay()]; }
  function pdk(t) { return +t.slice(8) + ' ' + BLN[+t.slice(5, 7) - 1].slice(0, 3); }
  function rentang(a, z) { return a === z ? hari(a) + ', ' + pdk(a) : a.slice(0, 7) === z.slice(0, 7) ? +a.slice(8) + '–' + pdk(z) : pdk(a) + ' – ' + pdk(z); }
  function jamBatas() { return new Date(Date.parse(A.d.batas) + 8 * 36e5).toISOString().slice(11, 16).replace(':', '.'); }

  var A = { el: null, sb: null, d: null, M: null, toko: '', mode: 'bulan', dari: '', sampai: '', banding: 'bulan', galat: '', ambil: 0, sibuk: false, k: null, kGalat: false, buka: null };

  // ---------- Hitungan ----------
  function nilai(d, k, p) { var x = d && A.M[d], n = 0; if (!x) return 0; TOKO.forEach(function (t) { if ((!p || p === t[0]) && x[t[0]]) n += +x[t[0]][k] || 0; }); return n; }
  function pasangan(dari, sampai, cara) {   // tiap tanggal dengan tanggal pembandingnya
    var n = selisih(dari, sampai), P = [], i, b0 = dari.slice(0, 7), penuh = cara === 'bulan' && dari.slice(8) === '01' && sampai === akhirBulan(b0), bl = bulanGeser(b0, -1);
    for (i = 0; i < n; i++) {
      var d = geser(dari, i), c = geser(d, cara === 'minggu' ? -7 : -n);
      if (cara === 'bulan') { var m = bulanGeser(d.slice(0, 7), -1); c = m + '-' + d.slice(8); if (c > akhirBulan(m)) c = null; }
      P.push([d, c]);
    }
    if (penuh) for (i = n + 1; i <= +akhirBulan(bl).slice(8); i++) P.push([null, bl + '-' + ('0' + i).slice(-2)]);
    return P;
  }
  function hitung(P, p) {
    var R = { n: 0, c: 0, b: 0, ada: true, hari: 0 };
    P.forEach(function (x) { var k = x[0] === A.d.hari ? 's' : 'n'; if (x[0]) { R.n += nilai(x[0], k, p); R.b += nilai(x[0], 'b', p); R.hari++; } if (x[1]) { if (x[1] < A.d.awal) R.ada = false; R.c += nilai(x[1], k, p); } });
    return R;
  }
  function tanda(n, c, ada, pendek) {
    if (ada === false) return pendek ? '<span class="kd-s tetap" title="Belum ada pembanding">–</span>' : '<span class="kd-s tetap">belum ada pembanding</span>';
    var s = n - c, q; if (!s) return '<span class="kd-s tetap">sama</span>';
    q = c >= 30 ? Math.abs(s / c * 100) : null; var a = q === null ? fmt(Math.abs(s)) + (pendek ? '' : ' pesanan') : (q < 10 ? q.toFixed(1).replace('.', ',') : fmt(q)) + '%';
    return '<span class="kd-s ' + (s > 0 ? 'naik">▲ ' + (pendek ? '' : 'naik ') : 'turun">▼ ' + (pendek ? '' : 'turun ')) + a + '</span>';
  }
  function siapkan(k) {   // rentang tiap pilihan cepat: [dari, sampai, cara, nama, keterangan]
    var h = A.d.hari, km = geser(h, -1), b = h.slice(0, 7);
    if (k === 'hari') return [h, h, 'sebelum', 'Hari ini', 'sampai ' + jamBatas() + ', dibanding kemarin jam sama'];
    if (k === 'kemarin') return [km, km, 'sebelum', 'Kemarin', 'dibanding ' + rentang(geser(km, -1), geser(km, -1))];
    if (k === 'tujuh') return [geser(h, -7), km, 'sebelum', '7 hari terakhir', 'dibanding 7 hari sebelumnya'];
    if (k === 'lalu') { var l = bulanGeser(b, -1); return [l + '-01', akhirBulan(l), 'bulan', 'Bulan lalu', '']; }
    return [b + '-01', h, 'bulan', 'Bulan ini', 'dibanding tanggal sama bulan lalu'];
  }
  function pilih(k) { var r = siapkan(k); A.mode = k; A.dari = r[0]; A.sampai = r[1]; A.banding = r[2]; }
  function caraBoleh() { var n = selisih(A.dari, A.sampai), L = [['sebelum', n === 1 ? 'Hari sebelumnya' : fmt(n) + ' hari sebelumnya']]; if (n < 7) L.push(['minggu', n === 1 ? 'Hari sama minggu lalu' : 'Hari sama minggu lalu']); if (n <= 31) L.push(['bulan', 'Tanggal sama bulan lalu']); return L; }

  // ---------- Grafik ----------
  function titik(P) {   // [{t: judul, x: label sumbu, n, c, belum, ket}]
    if (P.length === 1) {
      var d = P[0][0], c = P[0][1], jb = d === A.d.hari ? +jamBatas().slice(0, 2) : 24, Q = [], i, am = function (e, i) { var x = e && A.M[e], n = 0; if (x) TOKO.forEach(function (t) { if ((!A.toko || A.toko === t[0]) && x[t[0]]) n += x[t[0]].j[i] || 0; }); return n; };
      for (i = 0; i < 24; i++) Q.push({ t: 'Jam ' + ('0' + i).slice(-2) + '.00–' + ('0' + i).slice(-2) + '.59', x: ('0' + i).slice(-2), n: i < jb ? am(d, i) : null, c: c && c >= A.d.awal ? am(c, i) : null, tn: pdk(d), tc: c ? pdk(c) : '' });
      return Q;
    }
    return P.map(function (x) { var ini = x[0] === A.d.hari, k = ini ? 's' : 'n', kbr = x[0] && +x[0].slice(8) === +x[0].slice(5, 7); return { t: '', x: x[0] ? String(+x[0].slice(8)) : String(+x[1].slice(8)), d: x[0], n: x[0] ? nilai(x[0], k, A.toko) : null, c: x[1] && x[1] >= A.d.awal ? nilai(x[1], 'n', A.toko) : null, cs: ini && x[1] ? nilai(x[1], 's', A.toko) : null, belum: ini, kembar: kbr, tn: x[0] ? hari(x[0]) + ', ' + pdk(x[0]) + (ini ? ' (sampai ' + jamBatas() + ')' : '') : '', tc: x[1] ? hari(x[1]) + ', ' + pdk(x[1]) + (ini ? ' (jam sama)' : '') : '' }; });
  }
  function grafik(P) {
    var el = $('kdGrafik'); if (!el) return; var Q = titik(P), W = Math.max(280, el.clientWidth), H = W < 520 ? 210 : 270, kr = 40, kn = 14, at = 24, bw = 28, n = Q.length;
    var mx = Math.max.apply(0, Q.map(function (q) { return Math.max(q.n || 0, q.c || 0); }).concat([4])), lk = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 5000].filter(function (s) { return mx / s <= 4; })[0] || mx / 4, ats = Math.ceil(mx / lk) * lk;
    var X = function (i) { return n < 2 ? (kr + W - kn) / 2 : kr + i * (W - kr - kn) / (n - 1); }, Y = function (v) { return at + (1 - v / ats) * (H - at - bw); };
    var garis = function (k, a, z) { var s = '', p = false; for (var i = a; i < z; i++) { if (Q[i][k] === null) { p = false; continue; } s += (p ? 'L' : 'M') + X(i).toFixed(1) + ' ' + Y(Q[i][k]).toFixed(1); p = true; } return s; };
    var ib = Q.findIndex(function (q) { return q.belum; }), h = '', v; for (v = 0; v <= ats + 1e-6; v += lk) h += '<line x1="' + kr + '" x2="' + (W - kn) + '" y1="' + Y(v) + '" y2="' + Y(v) + '" stroke="' + (v ? '#E8EDF2' : '#C9D1DB') + '"/><text x="' + (kr - 8) + '" y="' + (Y(v) + 4) + '" text-anchor="end">' + fmt(v) + '</text>';
    var lbr = P.length === 1 ? 26 : n > 31 ? 46 : 24, lp = Math.max(1, Math.ceil(n * lbr / (W - kr - kn)));
    Q.forEach(function (q, i) { if (i % lp === 0) h += '<text x="' + X(i) + '" y="' + (H - 8) + '" text-anchor="middle">' + (n > 31 && q.d ? pdk(q.d) : q.x) + '</text>'; });
    h += '<path d="' + garis('c', 0, n) + '" fill="none" stroke="#7B8794" stroke-width="2" stroke-dasharray="5 4" stroke-linejoin="round"/><path d="' + garis('n', 0, ib < 0 ? n : ib) + '" fill="none" stroke="#1E78A8" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"/>';
    if (ib >= 0) h += '<circle cx="' + X(ib) + '" cy="' + Y(Q[ib].n) + '" r="5" fill="#fff" stroke="#1E78A8" stroke-width="2.5"/>';
    if (n < 32) Q.forEach(function (q, i) { if (q.n !== null && i !== ib) h += '<circle cx="' + X(i) + '" cy="' + Y(q.n) + '" r="4" fill="#1E78A8" stroke="#fff" stroke-width="1.5"/>'; });
    Q.forEach(function (q, i) { if (q.kembar && !q.belum) h += '<text x="' + X(i) + '" y="' + (Y(q.n) - 11) + '" text-anchor="' + (i < 2 ? 'start' : i > n - 3 ? 'end' : 'middle') + '" style="font-weight:700;fill:#344154">' + q.d.slice(8).replace(/^0/, '') + '.' + (+q.d.slice(5, 7)) + '</text>'; });
    el.innerHTML = '<svg viewBox="0 0 ' + W + ' ' + H + '" height="' + H + '" tabindex="0" role="img" aria-label="Grafik jumlah pesanan. Angka lengkapnya ada di tabel hari ke hari." style="font-size:12px;fill:#5A6677;outline-offset:2px">' + h + '<line id="kdGaris" y1="' + at + '" y2="' + (H - bw) + '" stroke="#98A3B1" hidden/></svg><div class="kd-t" id="kdTip" hidden></div>';
    var sv = el.querySelector('svg'), gr = sv.querySelector('#kdGaris'), tp = $('kdTip'), k = -1; gr.style.display = 'none';
    var tampil = function (i) { k = i; var q = Q[i], qc = q.c !== null && q.cs != null ? q.cs : q.c; gr.style.display = ''; gr.setAttribute('x1', X(i)); gr.setAttribute('x2', X(i)); tp.hidden = false;
      tp.innerHTML = (q.t ? '<b>' + q.t + '</b><br>' : '') + (q.n !== null ? esc(q.tn) + ': <b>' + fmt(q.n) + '</b>' : '') + (q.c !== null ? (q.n !== null ? '<br>' : '') + esc(q.tc) + ': <b>' + fmt(qc) + '</b>' : '') + (q.n !== null && q.c !== null ? '<br>' + tanda(q.n, qc) : '');
      var l = X(i) + 12; if (l + tp.offsetWidth > W) l = X(i) - tp.offsetWidth - 12; tp.style.left = Math.max(0, l) + 'px'; }, tutup = function () { gr.style.display = 'none'; tp.hidden = true; k = -1; };
    sv.onpointermove = sv.onpointerdown = function (e) { var r = sv.getBoundingClientRect(), x = (e.clientX - r.left) * W / r.width; tampil(Math.max(0, Math.min(n - 1, Math.round((x - kr) / ((W - kr - kn) / Math.max(1, n - 1)))))); };
    sv.onpointerleave = tutup; sv.onblur = tutup; sv.onkeydown = function (e) { if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { e.preventDefault(); tampil(Math.max(0, Math.min(n - 1, k + (e.key === 'ArrowRight' ? 1 : -1)))); } else if (e.key === 'Escape') tutup(); };
  }

  // ---------- Pekerjaan sekarang ----------
  function kerja() {
    if (!A.k) return A.kGalat ? '<div class="msg w" style="margin:14px 0 0">Jumlah pekerjaan sekarang belum terbaca. Dicoba lagi sebentar lagi.</div>' : '';
    var jml = function (f) { return A.k.reduce(function (n, x) { return n + (+x[f] || 0); }, 0); };
    var rinci = function (f) { return [TOKO[0], ['kilat', 'Kilat']].concat(TOKO.slice(1)).map(function (t) { var x = A.k.filter(function (y) { return y.p === t[0]; })[0]; return x && +x[f] ? t[1] + ' ' + fmt(x[f]) : ''; }).filter(Boolean).join(' · '); };
    return '<div class="kd-k" role="group" aria-label="Pekerjaan sekarang">' + [['atur', 'baru', 'Pesanan baru', 'semua sudah diatur', 'baruIns'], ['belum', 'cetak', 'Resi siap cetak', 'tidak ada resi yang menunggu', ''], ['kemas', 'kemas', 'Belum dikemas', 'tidak ada paket beresi yang menunggu', 'kemasIns']].map(function (b) {
      var n = jml(b[1]), i = b[4] ? jml(b[4]) : 0, l = b[0] === 'kemas' ? jml('lewat') : 0;
      return '<button type="button" data-kdk="' + b[0] + '" class="' + (n || i ? '' : 'nol') + '"><span class="a">' + fmt(n) + '</span><span class="t">' + b[2] + '<small>' + (rinci(b[1]) || (i ? '' : b[3])) + '</small>' + (i ? '<small class="o">' + (b[0] === 'atur' ? 'ditambah ' : 'termasuk ') + fmt(i) + ' instan</small>' : '') + (l ? '<small class="m">' + fmt(l) + ' dari hari sebelumnya</small>' : '') + '</span><span class="p" aria-hidden="true">›</span></button>'; }).join('') + '</div>';
  }
  function gambarKerja() {
    var el = $('kdKerja'); if (!el) return; var h = kerja(), f = document.activeElement && document.activeElement.getAttribute('data-kdk'); if (el._h === h) return; el.innerHTML = h; el._h = h;
    el.querySelectorAll('[data-kdk]').forEach(function (b) { b.onclick = function () { var k = b.getAttribute('data-kdk'), c = k === 'atur' ? 'baru' : 'cetak', L = A.k.slice().sort(function (x, y) { return y[c] - x[c]; }); if (A.buka) A.buka(k, k !== 'kemas' && L[0] && +L[0][c] ? L[0].p : ''); }; });
    if (f) { var g = el.querySelector('[data-kdk="' + f + '"]'); if (g) g.focus(); }
  }
  async function muatKerja() {
    var z; try { z = await A.sb.rpc('kp_kerja_kini'); } catch (e) { z = { error: e }; }
    A.kAmbil = Date.now(); if (z.error || !Array.isArray(z.data)) { A.k = null; A.kGalat = true; } else { A.k = z.data; A.kGalat = false; } gambarKerja();
  }

  // ---------- Tampilan ----------
  function kartu(j, isi, ket) { return '<div class="cd"><div class="kpl"><h3>' + j + '</h3>' + (ket ? '<span class="sb">' + ket + '</span>' : '') + '</div>' + isi + '</div>'; }
  function bulatan(t) { return '<span aria-hidden="true" style="display:inline-block;width:9px;height:9px;border-radius:50%;margin-right:7px;background:' + t[2] + '"></span>'; }
  function kalimat(P, R) {
    if (!R.ada) return 'Data pesanan baru ada sejak ' + pdk(A.d.awal) + ' ' + A.d.awal.slice(0, 4) + ', jadi rentang ini belum punya pembanding.';
    if (R.n === R.c) return 'Jumlah pesanan sama dengan pembandingnya.';
    var naik = R.n > R.c, s = 'Pesanan ' + (naik ? 'naik ' : 'turun ') + fmt(Math.abs(R.n - R.c)) + ' dibanding pembandingnya.', T;
    if (!A.toko) { T = TOKO.map(function (t) { var r = hitung(P, t[0]); return [t[1], r.n - r.c]; }).sort(function (a, b) { return naik ? b[1] - a[1] : a[1] - b[1]; })[0]; s += ' ' + (naik ? 'Kenaikan' : 'Penurunan') + ' terbesar di ' + T[0] + ' (' + (T[1] > 0 ? '+' : '−') + fmt(Math.abs(T[1])) + ' pesanan).'; }
    return s;
  }
  function tabelToko(P) {
    return '<div style="overflow-x:auto"><table class="tabel"><thead><tr><th>Toko</th><th class="r">Pesanan</th><th class="r">Pembanding</th><th class="r">Naik / turun</th></tr></thead><tbody>' + TOKO.map(function (t) { var r = hitung(P, t[0]); return '<tr><td>' + bulatan(t) + '<b>' + t[1] + '</b></td><td class="r"><b>' + fmt(r.n) + '</b></td><td class="r">' + (r.ada ? fmt(r.c) : '–') + '</td><td class="r">' + tanda(r.n, r.c, r.ada, true) + '</td></tr>'; }).join('') + '</tbody></table></div>';
  }
  function tabelBulan() {
    var L = [], b = A.d.awal.slice(0, 7), k = A.d.hari.slice(0, 7); while (b <= k) { L.unshift(b); b = bulanGeser(b, 1); }
    return '<div style="max-height:330px;overflow:auto"><table class="tabel"><thead><tr><th>Bulan</th><th class="r">Pesanan</th><th class="r">Per hari</th><th class="r">Naik / turun</th></tr></thead><tbody>' + L.map(function (m) {
      var ini = m === k, z = ini ? A.d.hari : akhirBulan(m), r = hitung(pasangan(m + '-01', z, 'bulan'), A.toko), hr = ini ? r.hari - 1 : r.hari, rt = ini ? r.n - nilai(A.d.hari, 's', A.toko) : r.n;
      return '<tr><td><b>' + BLN[+m.slice(5) - 1] + '</b>' + (ini ? '<small style="display:block;color:var(--abu)">sampai tanggal ' + (+A.d.hari.slice(8)) + '</small>' : '') + '</td><td class="r"><b>' + fmt(r.n) + '</b></td><td class="r">' + (hr ? fmt(rt / hr) : '–') + '</td><td class="r">' + tanda(r.n, r.c, r.ada, true) + '</td></tr>'; }).join('') + '</tbody></table></div><p class="sb" style="margin:0">Bulan yang belum selesai dibandingkan dengan tanggal yang sama di bulan sebelumnya.</p>';
  }
  function tabelHari() {
    var L = [], d = A.sampai, a = A.dari; if (a === d) a = geser(d, -6) < A.d.awal ? A.d.awal : geser(d, -6); while (d >= a) { L.push(d); d = geser(d, -1); }
    return kartu('Hari ke hari', '<div style="max-height:420px;overflow:auto"><table class="tabel kd-h"><thead><tr><th>Tanggal</th>' + TOKO.map(function (t) { return '<th class="r">' + t[1] + '</th>'; }).join('') + '<th class="r">Total</th><th class="r">Selisih</th></tr></thead><tbody>' + L.map(function (d) {
      var ini = d === A.d.hari, k = ini ? 's' : 'n', c = geser(d, -1), n = nilai(d, k, '');
      return '<tr><td style="white-space:nowrap">' + hari(d) + ', ' + pdk(d) + (ini ? '<small style="display:block;color:var(--abu)">sampai ' + jamBatas() + '</small>' : '') + '</td>' + TOKO.map(function (t) { return '<td class="r">' + fmt(nilai(d, k, t[0])) + '</td>'; }).join('') + '<td class="r"><b>' + fmt(n) + '</b></td><td class="r">' + tanda(n, nilai(c, k, ''), c >= A.d.awal, true) + '</td></tr>'; }).join('') + '</tbody></table></div>', 'dibanding hari sebelumnya');
  }
  function gambar() {
    if (!$('kdIsi')) { A.el.innerHTML = '<div id="kdKerja"></div><div id="kdIsi"></div>'; gambarKerja(); }
    var isi = $('kdIsi');
    if (!A.d) { isi.innerHTML = A.galat ? '<div class="msg bad">Dasbor gagal dimuat: ' + esc(A.galat) + '</div><button type="button" class="tbl" id="kdUlang">Coba lagi</button>' : '<div class="ksg">Memuat jumlah pesanan…</div>'; if ($('kdUlang')) $('kdUlang').onclick = muat; return; }
    var C = caraBoleh(); if (!C.some(function (x) { return x[0] === A.banding; })) A.banding = 'sebelum';
    var P = pasangan(A.dari, A.sampai, A.banding), R = hitung(P, A.toko), pc = P.map(function (x) { return x[1]; }).filter(Boolean), tua = Date.now() - Date.parse(A.d.batas) > 2 * 36e5;
    isi.innerHTML = (tua ? '<div class="msg w">Data pesanan terakhir masuk ' + pdk(A.d.hari) + ' jam ' + jamBatas() + ', jadi pesanan setelah itu belum terhitung.</div>' : '') +
      '<div class="kd-u">' + ['hari', 'kemarin', 'tujuh', 'bulan'].map(function (k) { var r = siapkan(k), z = hitung(pasangan(r[0], r[1], r[2]), A.toko); return '<button type="button" data-kd="' + k + '" aria-pressed="' + (A.mode === k) + '"><span class="n">' + r[3] + '</span><b>' + fmt(z.n) + '</b>' + tanda(z.n, z.c, z.ada) + '<small>' + r[4] + '</small></button>'; }).join('') + '</div>' +
      '<div class="cd"><div class="kpl"><h3>Pesanan masuk ' + esc(rentang(A.dari, A.sampai)) + '</h3><span>' + (R.ada ? '<b>' + fmt(R.n) + '</b> dari ' + fmt(R.c) + ' &nbsp;' : '<b>' + fmt(R.n) + '</b> &nbsp;') + tanda(R.n, R.c, R.ada) + '</span></div>' +
      '<div class="kd-f"><button type="button" class="tbl" data-kd="lalu" aria-pressed="' + (A.mode === 'lalu') + '">Bulan lalu</button><label>Dari <input class="isian" type="date" id="kdDari" min="' + A.d.awal + '" max="' + A.d.hari + '" value="' + A.dari + '"></label><label>sampai <input class="isian" type="date" id="kdSampai" min="' + A.d.awal + '" max="' + A.d.hari + '" value="' + A.sampai + '"></label>' +
      '<label>Bandingkan <select class="isian" id="kdBanding">' + C.map(function (x) { return '<option value="' + x[0] + '"' + (x[0] === A.banding ? ' selected' : '') + '>' + x[1] + '</option>'; }).join('') + '</select></label><label>Toko <select class="isian" id="kdToko"><option value="">Semua toko</option>' + TOKO.map(function (t) { return '<option value="' + t[0] + '"' + (A.toko === t[0] ? ' selected' : '') + '>' + t[1] + '</option>'; }).join('') + '</select></label></div>' +
      '<div class="kd-l"><span><i></i>' + esc(rentang(A.dari, A.sampai)) + '</span>' + (R.ada && pc.length ? '<span><i class="b"></i>' + esc(rentang(pc[0], pc[pc.length - 1])) + '</span>' : '') + (P.length > 1 && A.sampai === A.d.hari ? '<span style="color:var(--abu)">Titik kosong = hari ini, baru sampai ' + jamBatas() + '</span>' : '') + '</div><div class="kd-g" id="kdGrafik"></div><p style="margin:0">' + esc(kalimat(P, R)) + '</p></div>' +
      '<div class="kd-2">' + kartu('Per toko', tabelToko(P) + '<p class="sb" style="margin:0">' + (A.toko ? '' : 'Batal: ' + fmt(R.b) + ' dari ' + fmt(P.reduce(function (n, x) { return n + nilai(x[0], 'n', ''); }, 0)) + ' pesanan. Pesanan baru masih bisa batal, jadi angka ini bisa bertambah.') + '</p>') + kartu('Bulan ke bulan', tabelBulan(), A.toko ? esc(TOKO.filter(function (t) { return t[0] === A.toko; })[0][1]) : 'semua toko') + '</div>' + tabelHari() +
      '<p class="sb">Yang dihitung adalah semua pesanan yang dibuat pembeli di toko Official, termasuk yang kemudian batal. Jumlah paket yang benar-benar dikirim ada di menu Laporan.</p>';
    grafik(P);
    A.el.querySelectorAll('[data-kd]').forEach(function (b) { b.onclick = function () { var k = b.getAttribute('data-kd'); pilih(k); gambar(); var f = A.el.querySelector('[data-kd="' + k + '"]'); if (f) f.focus(); }; });
    var tg = function (e) { var a = $('kdDari').value, z = $('kdSampai').value, ini = e.target; if (!a || !z || a < A.d.awal || z < A.d.awal || a > A.d.hari || z > A.d.hari) return; if (a > z) { if (ini.id === 'kdDari') z = a; else a = z; } A.mode = ''; A.dari = a; A.sampai = z; gambar(); $(ini.id).focus(); };
    $('kdDari').onchange = tg; $('kdSampai').onchange = tg;
    $('kdBanding').onchange = function () { A.banding = this.value; A.mode = ''; gambar(); $('kdBanding').focus(); }; $('kdToko').onchange = function () { A.toko = this.value; gambar(); $('kdToko').focus(); };
  }
  async function muat() {
    if (A.sibuk) return; A.sibuk = true; if (!A.d) { A.galat = ''; gambar(); }
    var z; try { z = await A.sb.rpc('kp_pesanan_dasbor'); } catch (e) { z = { error: { message: 'Internet terputus.' } }; }
    A.sibuk = false; if (z.error || !z.data) { A.galat = (z.error && z.error.message) || 'Data kosong.'; if (!A.d) gambar(); return; }
    var lama = A.d && A.d.hari; A.d = z.data; A.M = {}; A.ambil = Date.now(); A.d.baris.forEach(function (x) { (A.M[x.d] = A.M[x.d] || {})[x.p] = x; });
    if (A.mode && (!lama || lama !== A.d.hari || A.mode !== '')) pilih(A.mode);
    if (!$('kdDari') || document.activeElement !== $('kdDari') && document.activeElement !== $('kdSampai')) gambar();
  }
  function tampak() { return A.el && A.el.offsetParent !== null && !document.hidden; }
  var ukur; window.addEventListener('resize', function () { clearTimeout(ukur); ukur = setTimeout(function () { if (A.d && tampak()) grafik(pasangan(A.dari, A.sampai, A.banding)); }, 150); });
  setInterval(function () { if (!A.sb || !tampak()) return; if (Date.now() - (A.kAmbil || 0) > 55e3) muatKerja(); if (Date.now() - A.ambil > 5 * 6e4) muat(); }, 3e4);

  window.KpDasbor = { gambar: function (el, sb, buka) { if (!$('kdCss')) { var s = document.createElement('style'); s.id = 'kdCss'; s.textContent = CSS; document.head.appendChild(s); } A.el = el; A.sb = sb; A.buka = buka; gambar(); muatKerja(); muat(); }, _A: A };
})();
