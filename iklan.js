/* Hasil & biaya iklan Shopee dan TikTok/Tokopedia (Kendali Bisnis, aplikasi Mike, Master Data). Data dari RPC iklan_hasil dan iklan_baca (manajemen & kendali bisnis).
 * Tidak ada angka di file ini. Hasil iklan (klik, penjualan, per produk) dari laporan iklan Shopee lewat API sejak Juli 2026 (sql/381).
 * Biaya: Jan–Okt 2026 dari laporan yang disusun manajemen; mulai Nov dari API toko, sudah termasuk PPN 11%.
 * Saran dihitung dari datanya, bukan teks tetap: lihat fungsi saran(). */
(function () {
  var BLN = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
  var B3 = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
  var PL = [{ k: 'Shopee', n: 'Iklan Shopee', c: '#E8833A' }, { k: 'affiliate', n: 'Komisi affiliate', c: '#C9A227' },
    { k: 'TikTok/Tokopedia', n: 'Iklan TikTok (GMV Pay)', c: '#0C1F40' }, { k: 'Iklan lain (Meta, eksternal, rekening)', n: 'Iklan lain (Meta, eksternal)', c: '#5FA8D3' }];
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function jt(n) { var v = Math.round((Number(n) || 0) / 1e5) / 10; return (v < 0 ? '−' : '') + Math.abs(v).toLocaleString('id-ID', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + ' jt'; }
  function rpL(n) { return 'Rp ' + Math.round(Number(n) || 0).toLocaleString('id-ID'); }
  function pr(a, b) { return b ? (Math.round(a / b * 1000) / 10).toLocaleString('id-ID', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + '%' : '–'; }
  function kali(a, b) { return a ? (Math.round(b / a * 10) / 10).toLocaleString('id-ID', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + '×' : '–'; }
  function nm(b) { return BLN[Number(String(b).slice(5, 7)) - 1] + ' ' + String(b).slice(0, 4); }
  function tgl(d) { if (!d) return '–'; var x = String(d).slice(0, 10).split('-'); return Number(x[2]) + ' ' + B3[Number(x[1]) - 1] + ' ' + x[0]; }

  function olah(d) {
    var per = {}, urut = [];
    (d.bulan || []).forEach(function (r) {
      if (!per[r.bulan]) { per[r.bulan] = { b: r.bulan, Shopee: 0, affiliate: 0, 'TikTok/Tokopedia': 0, 'Iklan lain (Meta, eksternal, rekening)': 0, jSh: 0, jTt: 0, afSh: 0, afTt: 0, sumber: r.sumber }; urut.push(r.bulan); }
      var x = per[r.bulan]; x[r.platform] += Number(r.iklan) || 0; x.affiliate += Number(r.affiliate) || 0;
      if (r.platform === 'Shopee') { x.jSh = Number(r.penjualan) || 0; x.afSh = Number(r.affiliate) || 0; } if (r.platform === 'TikTok/Tokopedia') { x.jTt = Number(r.penjualan) || 0; x.afTt = Number(r.affiliate) || 0; }
    });
    urut.sort();
    var M = urut.map(function (b) { var x = per[b]; x.tot = x.Shopee + x.affiliate + x['TikTok/Tokopedia'] + x['Iklan lain (Meta, eksternal, rekening)']; x.jual = x.jSh + x.jTt; x.shTot = x.Shopee + x.afSh; x.ttTot = x['TikTok/Tokopedia'] + x.afTt; return x; });
    var W = {}, wu = [];
    (d.minggu || []).forEach(function (r) {
      if (!W[r.mulai]) { W[r.mulai] = { m: r.mulai, ik: 0, af: 0, sh: 0, tt: 0, ikSh: 0, ikTt: 0 }; wu.push(r.mulai); }
      var w = W[r.mulai]; w.ik += Number(r.iklan) || 0; w.af += Number(r.affiliate) || 0;
      if (r.platform === 'Shopee') { w.sh = Number(r.penjualan) || 0; w.ikSh = (Number(r.iklan) || 0) + (Number(r.affiliate) || 0); }
      if (r.platform === 'TikTok/Tokopedia') { w.tt = Number(r.penjualan) || 0; w.ikTt = (Number(r.iklan) || 0) + (Number(r.affiliate) || 0); }
    });
    return { M: M, W: wu.sort().map(function (k) { return W[k]; }), cat: d.catatan || [], data: d.data || {} };
  }

  function grafik(D) {
    var M = D.M, W = 680, H = 270, ki = 44, ka = 44, at = 14, bw = 32, n = M.length || 1;
    var maks = Math.max.apply(null, M.map(function (x) { return x.tot; }).concat([1])), lang = 20e6;
    while (maks / lang > 6) lang *= 2; maks = Math.ceil(maks / lang) * lang;
    var mr = Math.max.apply(null, M.map(function (x) { return x.jual ? x.tot / x.jual : 0; }).concat([0.05])); mr = Math.ceil(mr * 20) / 20;
    var tg = H - at - bw, y = function (v) { return at + (maks - v) / maks * tg; }, yr = function (r) { return at + (mr - r) / mr * tg; };
    var kol = (W - ki - ka) / n, lb = Math.min(26, kol * 0.55), s = '';
    for (var g = 0; g <= maks + 1; g += lang) s += '<line x1="' + ki + '" x2="' + (W - ka) + '" y1="' + y(g).toFixed(1) + '" y2="' + y(g).toFixed(1) + '" class="ik-grid"/><text x="' + (ki - 6) + '" y="' + (y(g) + 4).toFixed(1) + '" text-anchor="end" class="ik-sb">' + Math.round(g / 1e6) + '</text>';
    for (var r = 0; r <= mr + 1e-9; r += mr / 4) s += '<text x="' + (W - ka + 6) + '" y="' + (yr(r) + 4).toFixed(1) + '" class="ik-sb">' + Math.round(r * 100) + '%</text>';
    var titik = [];
    M.forEach(function (x, i) {
      var cx = ki + kol * (i + 0.5), dasar = 0, bar = '';
      PL.forEach(function (p) { var v = x[p.k]; if (!v) return; var a = y(dasar + v), b = y(dasar); bar += '<rect x="' + (cx - lb / 2).toFixed(1) + '" y="' + a.toFixed(1) + '" width="' + lb.toFixed(1) + '" height="' + Math.max(0.5, b - a).toFixed(1) + '" fill="' + p.c + '"/>'; dasar += v; });
      if (x.jual && x.tot) titik.push([cx, yr(x.tot / x.jual)]);
      s += '<g class="ik-kol" data-i="' + i + '" tabindex="0" role="button" aria-label="' + esc(nm(x.b) + ': iklan ' + jt(x.tot) + ', ' + pr(x.tot, x.jual) + ' dari penjualan') + '">' +
        '<rect class="ik-hit" x="' + (cx - kol / 2).toFixed(1) + '" y="' + at + '" width="' + kol.toFixed(1) + '" height="' + (tg + bw) + '"/>' + bar +
        '<text x="' + cx.toFixed(1) + '" y="' + (H - 10) + '" text-anchor="middle" class="ik-bl">' + B3[Number(x.b.slice(5, 7)) - 1] + (/berjalan/.test(x.sumber || '') ? '*' : '') + '</text></g>';
    });
    if (titik.length > 1) s += '<polyline fill="none" stroke="#B42318" stroke-width="2.2" points="' + titik.map(function (t) { return t[0].toFixed(1) + ',' + t[1].toFixed(1); }).join(' ') + '"/>';
    titik.forEach(function (t) { s += '<circle cx="' + t[0].toFixed(1) + '" cy="' + t[1].toFixed(1) + '" r="3.5" fill="#B42318"/>'; });
    return '<svg class="ik-svg" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Biaya iklan per bulan dan rasio iklan terhadap penjualan">' + s + '</svg>';
  }
  function rinci(x) {
    var br = function (a, b, c) { return '<tr><td>' + a + '</td><td class="r">' + b + '</td><td class="r">' + c + '</td></tr>'; };
    return '<div class="ik-rk"><b>' + esc(nm(x.b)) + '</b><span>' + (/berjalan/.test(x.sumber || '') ? 'bulan berjalan, dari data sistem' : 'dari laporan') + '</span></div>' +
      '<table class="ik-rt"><thead><tr><th></th><th class="r">Biaya</th><th class="r">Penjualan per Rp1 iklan</th></tr></thead><tbody>' +
      br('Shopee (iklan + affiliate)', jt(x.shTot), kali(x.shTot, x.jSh)) +
      br('<small>iklan</small>', jt(x.Shopee), '') + br('<small>affiliate</small>', jt(x.afSh), '') +
      br('TikTok/Tokopedia (iklan + affiliate)', jt(x.ttTot), kali(x.ttTot, x.jTt)) +
      br('Iklan lain (Meta, eksternal)', jt(x['Iklan lain (Meta, eksternal, rekening)']), '') +
      '<tr class="tot"><td>Total iklan</td><td class="r">' + jt(x.tot) + '</td><td class="r">' + kali(x.tot, x.jual) + '</td></tr></tbody></table>' +
      '<p class="ik-kt">Penjualan Shopee ' + jt(x.jSh) + ' · TikTok/Tokopedia ' + jt(x.jTt) + '. Biaya iklan = <b>' + pr(x.tot, x.jual) + '</b> dari penjualan.</p>';
  }


  // ---------- Hasil iklan (24 Des 2026) ----------
  var ST = { keluar: ['Rugi, hentikan', '#B42318'], pantau: ['Kurangi atau pantau', '#B45309'], lanjut: ['Lanjutkan', '#146C43'], dorong: ['Paling bagus', '#146C43'], data: ['Data masih sedikit', 'var(--abu)'], hpp: ['HPP belum ada', 'var(--abu)'] };
  function hr(t, n) { var d = new Date(Date.parse(t + 'T00:00:00Z') + n * 864e5); return d.toISOString().slice(0, 10); }
  function jml(L) { var o = { b: 0, j: 0, k: 0, v: 0, p: 0, s: 0, tt: 0, n: L.length }; L.forEach(function (x) { ['b', 'j', 'k', 'v', 'p', 's', 'tt'].forEach(function (f) { o[f] += Number(x[f]) || 0; }); }); o.cpc = o.k ? o.b / o.k : 0; return o; }
  function beda(a, b) { return b ? Math.round((a / b - 1) * 100) : null; }
  function tb(n, balik) { if (n == null) return ''; var bagus = balik ? n < 0 : n > 0; return '<span style="font-weight:700;color:' + (Math.abs(n) < 3 ? 'var(--abu)' : bagus ? '#146C43' : '#B42318') + '">' + (n > 0 ? 'naik ' : n < 0 ? 'turun ' : 'sama ') + Math.abs(n) + '%</span>'; }
  function persen(n) { return (Math.round(n * 10) / 10).toLocaleString('id-ID') + '%'; }
  // Bulan yang dipilih s.d. kemarin, dibandingkan dengan tanggal yang sama bulan sebelumnya.
  function banding(H) {
    var L = H.hari || [], b = H.bulan, ini = L.filter(function (x) { return x.t.slice(0, 7) === b; }), akhir = ini.length ? Number(ini[ini.length - 1].t.slice(8)) : 0, bl = hr(b + '-01', -1).slice(0, 7);
    var lalu = L.filter(function (x) { return x.t.slice(0, 7) === bl && Number(x.t.slice(8)) <= akhir; });
    return { ini: jml(ini), lalu: jml(lalu), akhir: akhir, bl: bl, jalan: b === String(H.sampai).slice(0, 7) };
  }
  function saran(H, D) {
    var B = banding(H), c = B.ini, l = B.lalu, P = H.produk || [], S = [], nama = function (L) { return L.slice(0, 5).map(function (p) { return (p.kode || p.nama).split(', ').slice(0, 2).join('/'); }).join(', ') + (L.length > 5 ? ' dan ' + (L.length - 5) + ' lainnya' : ''); };
    var jP = 0, uP = 0; P.forEach(function (p) { if (p.mk != null) { jP += +p.jual; uP += p.jual * (p.mk - p.pot); } }); var m = jP ? uP / jP : 0;   // sisa dari tiap Rp1 penjualan sesudah HPP dan potongan Shopee
    var klaim = c.s ? c.j / c.s : 0, dCpc = beda(c.cpc, l.cpc), dK = beda(c.k, l.k), rasio = c.s ? c.b / c.s : 0, rl = l.s ? l.b / l.s : 0;
    if (B.jalan && klaim > .8 && m > 0) { var batas = .2 * c.b / m / c.s * 100; S.push({ j: 'Uji anggaran iklan Shopee lebih kecil selama 14 hari', a: 'Shopee mencatat ' + jt(c.j) + ' penjualan berasal dari iklan, padahal seluruh penjualan toko hanya ' + jt(c.s) + '. Angka Shopee juga menghitung pesanan yang batal dan pembeli yang mungkin tetap membeli tanpa iklan.', t: 'Turunkan anggaran harian 20%, mulai di hari biasa dan bukan menjelang tanggal kembar. Kalau penjualan toko turun kurang dari ' + persen(batas) + ', anggaran kecil lebih untung dan bisa dipertahankan. Kalau turun lebih dari itu, kembalikan ke semula.' }); }
    if (dCpc != null && dCpc >= 20) {
      var W = {}, U = []; (H.hari || []).forEach(function (x) { var d = new Date(x.t + 'T00:00:00Z'), w = hr(x.t, -((d.getUTCDay() + 6) % 7)); if (!W[w]) { W[w] = []; U.push(w); } W[w].push(x); });
      var tu = null, k0 = 0; U.filter(function (w) { return W[w].length === 7; }).slice(-9).forEach(function (w, i, a) { if (!i) return; var r = jml(W[w]).k / (jml(W[a[i - 1]]).k || 1) - 1; if (r < k0) { k0 = r; tu = w; } });
      S.push({ j: 'Cari penyebab klik makin mahal', a: 'Satu klik sekarang ' + rpL(c.cpc) + ', dulu ' + rpL(l.cpc) + '. Jumlah klik ' + (dK < 0 ? 'turun ' + -dK + '%' : 'naik ' + dK + '%') + ', sedangkan biayanya ' + (beda(c.b, l.b) < 0 ? 'hanya turun ' + -beda(c.b, l.b) + '%' : 'naik ' + beda(c.b, l.b) + '%') + '.' + (tu && k0 < -.25 ? ' Klik paling tajam turun di pekan mulai ' + tgl(tu) + '.' : ''), t: 'Buka Seller Center › Iklan Shopee dan cek apakah target ROAS, anggaran, atau daftar produknya diubah sekitar waktu itu. Jangan tambah anggaran sebelum penyebabnya jelas.' });
    }
    var LN = 'Iklan lain (Meta, eksternal, rekening)', ln = (D ? D.M : []).filter(function (x) { return x.b >= '2026-10' && x[LN] > 0; });
    if (B.jalan && ln.length) S.push({ j: 'Minta laporan hasil iklan Meta dan eksternal', a: ln.map(function (x) { return jt(x[LN]) + ' di ' + nm(x.b); }).join(' dan ') + ' keluar untuk iklan di luar Shopee, tetapi hasilnya tidak ada di sistem.', t: 'Jangan isi saldonya lagi sebelum ada laporan penjualan dari iklan itu.' });
    var K = P.filter(function (p) { return p.status === 'keluar'; }), Q = P.filter(function (p) { return p.status === 'pantau'; }), G = P.filter(function (p) { return p.status === 'dorong'; }), bi = function (L) { return L.reduce(function (a, p) { return a + Number(p.biaya); }, 0); };
    if (K.length) S.push({ j: 'Hentikan iklan ' + K.length + ' produk yang rugi', a: nama(K) + '. Biayanya ' + jt(bi(K)) + ', lebih besar daripada sisa untungnya.', t: 'Matikan sakelarnya di daftar kelompok produk di bawah.' });
    if (Q.length) S.push({ j: 'Kurangi atau pantau ' + Q.length + ' produk', a: nama(Q) + '. Belum rugi, tetapi hasilnya jauh di bawah produk lain. Biayanya ' + jt(bi(Q)) + '.', t: 'Cek foto, harga, dan stoknya. Kalau dua minggu lagi belum membaik, nonaktifkan lewat sakelar di daftar kelompok produk di bawah.' });
    if (G.length) S.push({ j: 'Produk dengan hasil iklan terbaik', a: nama(G) + '.', t: 'Kalau mau mencoba menambah iklan, mulai dari sini, sedikit demi sedikit. Pastikan stoknya cukup dulu.' });
    var tahan = (dCpc != null && dCpc >= 20) || (rl && rasio > rl * 1.05 && c.s < l.s);
    return { S: S, B: B, rasio: rasio, rl: rl, dCpc: dCpc, dK: dK, klaim: klaim, putusan: !c.s ? 'Penjualan toko bulan ini belum ada di sistem' : tahan ? 'Tahan dulu, jangan tambah anggaran iklan Shopee' : rl && rasio < rl * .95 ? 'Iklan Shopee makin hemat, lanjutkan' : 'Iklan Shopee stabil, lanjutkan sambil dipantau' };
  }
  function kartu(H, D) {
    var R = saran(H, D), B = R.B, c = B.ini, l = B.lalu, T = (H.tt || []).filter(function (x) { return x.b === H.bulan; })[0], T0 = (H.tt || []).filter(function (x) { return x.b === B.bl; })[0], af = Number((H.aff || {})[H.bulan]) || 0, bn = 'dibanding 1–' + B.akhir + ' ' + BLN[Number(B.bl.slice(5)) - 1];
    var kt = function (n, v, s) { return '<div><div class="n">' + n + '</div><div class="v">' + v + '</div><div class="s">' + s + '</div></div>'; };
    return '<div class="ik-kop"><div><p>Kesimpulan ' + esc(nm(H.bulan)) + (B.jalan ? ' sampai ' + esc(tgl(H.sampai)) : '') + '</p><h2>' + R.putusan + '</h2></div><div class="dt">Data iklan ditarik otomatis<br>setiap halaman dibuka</div></div>' +
      '<div class="ik-kpi">' + kt('Biaya iklan Shopee', jt(c.b), 'termasuk PPN 11%<br>' + tb(beda(c.b, l.b), true) + ' ' + bn) + kt('Penjualan toko Shopee', c.s ? jt(c.s) : '–', c.s ? tb(beda(c.s, l.s)) + ' ' + bn : 'belum ada di sistem') +
      kt('Biaya iklan dari penjualan', c.s ? persen(R.rasio * 100) : '–', (R.rl ? 'bulan lalu ' + persen(R.rl * 100) : '') + (af && c.s ? '<br>dengan affiliate ' + persen((c.b + af) / c.s * 100) : '')) +
      kt('Iklan Tokopedia', T ? jt(T.biaya) : '–', T ? persen(T.jual ? T.biaya / T.jual * 100 : 0) + ' dari penjualan' + (T0 && T0.jual ? '<br>bulan lalu ' + persen(T0.biaya / T0.jual * 100) : '') : 'data mulai Oktober') + '</div>' +
      '<div class="cd"><div class="kpl"><h3>Saran</h3><span class="sb">dihitung dari data, urut dari yang paling penting</span></div>' + (R.S.length ? '<ol class="ik-sr">' + R.S.map(function (x) { return '<li><b>' + esc(x.j) + '</b><p>' + esc(x.a) + '</p><p class="lk"><b>Lakukan:</b> ' + esc(x.t) + '</p></li>'; }).join('') + '</ol>' : '<p class="sb">Tidak ada yang perlu diubah untuk bulan ini.</p>') + '</div>';
  }
  // ---------- Mengatur iklan, tahap 1 (24 Des 2026, sql/383) ----------
  // Keluarkan / masukkan lagi satu produk di iklan otomatis toko Shopee lewat Edge Function iklan-atur. Anggaran dan target ROAS belum bisa dari sini.
  var AT = { r: null, jalan: '', pesan: null, segar: 0 };
  function luar(i) { return AT.r && AT.r.keluar.some(function (x) { return x.id === i; }); }
  // Status iklan satu produk: true = aktif, false = nonaktif, null = tidak diketahui. sendiri = produk dengan iklannya sendiri, di luar iklan otomatis toko.
  function sendiri(i) { return AT.r && (AT.r.sendiri || []).filter(function (x) { return x.id === i; })[0]; }
  function aktif(i) { var d = sendiri(i); return !AT.r ? null : d ? d.aktif : luar(i) ? false : AT.r.gms.indexOf(i) > -1 ? true : null; }
  function sakelar(i) {
    var a = aktif(i); if (a === null) return '<small class="ik-na">' + (AT.r ? 'Tidak diiklankan' : '…') + '</small>'; if (!AT.r.boleh) return '<small class="ik-na">' + (a ? 'Aktif' : 'Nonaktif') + '</small>';
    var aksi = sendiri(i) ? (a ? 'jeda' : 'lanjut') : (a ? 'keluar' : 'masuk');
    return '<button type="button" role="switch" aria-checked="' + a + '" class="ik-sw" data-ik-atur="' + esc(i) + '" data-a="' + aksi + '"' + (AT.jalan ? ' disabled' : '') + '><i></i><span>' + (AT.jalan === i ? 'Mengirim…' : a ? 'Aktif' : 'Nonaktif') + '</span></button>';
  }
  function aturHtml() {
    var R = AT.r; if (!R) return ''; var HS = { ok: 'Berhasil', gagal: 'Tidak diubah', periksa: 'Cek di Seller Center', proses: 'Belum selesai' };
    var bd = function (x) {
      if (x.hasil !== 'ok') return ''; var h = Number(x.hari) || 0, a = x.sebelum / 7, b = h ? x.sesudah / h : 0; if (h < 1) return 'Penjualan produk sebelumnya ' + rpL(a) + ' per hari. Hasilnya mulai terlihat besok.';
      return 'Penjualan produk per hari: ' + rpL(a) + ' sebelum, ' + rpL(b) + ' sesudah ' + (h >= 7 ? '7 hari' : '(baru ' + Math.floor(h) + ' dari 7 hari)') + (a ? ', ' + tb(beda(b, a)) : '') + '.'; };
    return (AT.pesan ? '<div class="msg ' + (AT.pesan.buruk ? 'bad' : 'ok') + '" role="status">' + esc(AT.pesan.t) + '</div>' : '') +
      (R.riwayat.length ? '<h4 style="margin:0 0 4px;font-size:15px">Perubahan iklan</h4>' + R.riwayat.slice(0, 10).map(function (x) { return '<div style="padding:8px 0;border-top:1px solid var(--garis);font-size:13.5px"><b>' + (x.aksi === 'keluar' || x.aksi === 'jeda' ? 'Dinonaktifkan' : 'Diaktifkan') + ': ' + esc((x.kode || '').split(', ').slice(0, 3).join(', ')) + '</b> ' + esc(String(x.nama || '').slice(0, 60)) + '<small style="display:block;color:var(--abu)">' + tgl(new Date(Date.parse(x.w) + 8 * 3600e3).toISOString()) + ' ' + jm(x.w) + ' · ' + esc(x.oleh || '') + ' · <span' + (x.hasil === 'ok' ? '' : ' style="color:#B42318"') + '>' + (HS[x.hasil] || esc(x.hasil)) + '</span>' + (x.pesan ? '. ' + esc(x.pesan) : '') + '</small>' + (bd(x) ? '<small style="display:block">' + bd(x) + '</small>' : '') + '</div>'; }).join('') : '');
  }
  // ---------- Peringatan (24 Des 2026, sql/384) ----------
  // Produk diiklankan tapi kosong di toko, dan biaya harian yang melonjak. Tidak tampil kalau tidak ada masalah.
  var PG = null;
  function pgLonjak(G) { return [[G.hari, 'Hari ini'], [G.kemarin, 'Kemarin']].filter(function (x) { return x[0] && x[0].lonjak; }); }
  function pgSingkat() {
    if (!PG) return ''; var K = PG.kosong || [], U = pgLonjak(PG), t = U.map(function (x) { return 'Biaya iklan ' + x[1].toLowerCase() + ' melonjak: ' + rpL(x[0].biaya) + ', biasanya ' + rpL(x[0].biasa) + '.'; }).concat(K.length ? [K.length + ' produk diiklankan tapi stoknya kosong: ' + K.map(function (p) { return p.kode || 'tanpa kode'; }).join(', ') + '.'] : []);
    return t.length ? '<div class="msg bad" style="margin:0">' + t.map(esc).join('<br>') + '</div>' : '';
  }
  function ingatHtml(G, H) {
    if (!G) return ''; var K = G.kosong || [], U = pgLonjak(G); if (!K.length && !U.length) return '';
    return '<div class="kpl"><h3>Perlu dicek</h3><span class="sb">' + (K.length ? 'stok toko dibaca jam ' + jm(K[0].dibaca) + ' WITA' : '') + '</span></div>' +
      U.map(function (x) { return '<div class="msg bad" style="margin:0 0 10px"><b>Biaya iklan melonjak.</b> ' + x[1] + ' ' + rpL(x[0].biaya) + ', biasanya ' + rpL(x[0].biasa) + ' sehari. Cek anggaran iklan di Seller Center.</div>'; }).join('') +
      (K.length ? '<p style="margin:0 0 4px"><b>' + K.length + ' produk diiklankan, tetapi stoknya kosong di Shopee.</b></p>' + K.map(function (p) {
        return '<div style="padding:8px 0;border-top:1px solid var(--garis);font-size:13.5px"><b>' + esc(p.kode || 'Tanpa kode') + '</b> ' + esc(String(p.nama || '').slice(0, 60)) + '<small style="display:block;color:var(--abu)">' + (Number(p.kp) > 0 ? 'Di Kantor Packing tercatat ' + Number(p.kp).toLocaleString('id-ID') + ' pcs. Hitung barangnya, lalu isi stok toko.' : Number(p.gudang) > 0 ? 'Di Gudang Utama tercatat ' + Number(p.gudang).toLocaleString('id-ID') + ' pcs. Pindahkan dulu ke Kantor Packing.' : 'Barangnya memang habis. Isi lagi, atau nonaktifkan iklannya.') + '</small>' +
          (H && !(Number(p.kp) > 0 || Number(p.gudang) > 0) ? '<div style="margin-top:6px">' + sakelar(p.id) + '</div>' : '') + '</div>'; }).join('') : '');
  }
  function tanyaAtur(id, aksi, H, kirim) {
    if (document.getElementById('ikTanya') || AT.jalan) return; var P = H.produk || [], p = P.filter(function (x) { return x.id === id; })[0], k = AT.r.keluar.filter(function (x) { return x.id === id; })[0], sd = sendiri(id), mati = aksi === 'keluar' || aksi === 'jeda', q = p || k || sd || {}, tot = P.reduce(function (a, x) { return a + Number(x.biaya); }, 0), bg = p && tot ? p.biaya / tot : 0, pulang = document.activeElement;
    var e = document.createElement('div'); e.id = 'ikTanya'; e.setAttribute('role', 'dialog'); e.setAttribute('aria-modal', 'true'); e.setAttribute('aria-labelledby', 'ikTj'); e.style.cssText = 'position:fixed;inset:0;z-index:999;background:rgba(12,31,64,.55);display:flex;align-items:center;justify-content:center;padding:16px';
    e.innerHTML = '<div style="background:#fff;border-radius:16px;padding:20px;width:min(460px,100%);max-height:100%;overflow:auto;display:flex;flex-direction:column;gap:12px"><h3 id="ikTj" style="margin:0">' + (mati ? 'Nonaktifkan iklan produk ini?' : 'Aktifkan iklan produk ini?') + '</h3><p style="margin:0"><b>' + esc((q.kode || '').split(', ').slice(0, 3).join(', ')) + '</b> ' + esc(String(q.nama || '').slice(0, 90)) + '</p>' +
      (p ? '<p style="margin:0">Biaya ' + esc(nm(H.bulan)) + ' ' + rpL(p.biaya) + ', penjualan yang dicatat dari iklan ' + rpL(p.jual) + '.</p>' : '') +
      (mati && bg >= .05 ? '<div class="msg bad" style="margin:0">Produk ini memakai ' + persen(bg * 100) + ' biaya iklan Shopee. Penjualannya bisa ikut turun.</div>' : '') +
      '<p class="sb" style="margin:0">' + (mati ? 'Produknya tetap dijual di toko, hanya tidak diiklankan. ' + (sd ? 'Produk ini punya iklan sendiri, jadi biayanya berhenti.' : 'Biaya iklan toko tidak ikut berkurang, karena Shopee membagi anggarannya ke produk lain.') + ' Bisa diaktifkan lagi kapan saja.' : 'Shopee akan mulai mengiklankan produk ini lagi dengan ' + (sd ? 'anggaran iklannya sendiri yang terakhir dipakai.' : 'anggaran iklan toko yang ada.')) + '</p><div style="display:flex;gap:8px;flex-wrap:wrap"><button type="button" class="tbl pri" id="ikYa">' + (mati ? 'Ya, nonaktifkan' : 'Ya, aktifkan') + '</button><button type="button" class="tbl" id="ikTidak">Batal</button></div></div>';
    var tutup = function () { e.remove(); document.removeEventListener('keydown', esk); if (pulang && pulang.focus) pulang.focus(); }, esk = function (v) { if (v.key === 'Escape') tutup(); }; document.addEventListener('keydown', esk);
    document.body.appendChild(e); e.onclick = function (v) { if (v.target === e) tutup(); }; document.getElementById('ikTidak').onclick = tutup; document.getElementById('ikTidak').focus();
    document.getElementById('ikYa').onclick = function () { if (AT.jalan) return; tutup(); kirim(id, aksi, (q.kode || '').split(', ').slice(0, 3).join(', ') || 'Produk'); };
  }

  // ---------- Produk berkelompok + sakelar (26 Des 2026, sql/387) ----------
  var KL = 'jenis', BKA = {};
  var KN = { jenis: 'Jenis barang', hasil: 'Hasil iklan', status: 'Aktif / nonaktif' };
  function kelompok(H) {
    var P = (H.produk || []).slice(), ada = {}, G = {}, U = []; P.forEach(function (p) { ada[p.id] = 1; });
    if (AT.r) AT.r.keluar.concat((AT.r.sendiri || [])).forEach(function (k) { if (!ada[k.id]) { ada[k.id] = 1; P.push({ id: k.id, nama: k.nama || '', kode: k.kode, biaya: 0, jual: 0, kosong: true }); } });
    P.forEach(function (p) {
      var a = aktif(p.id), g = KL === 'jenis' ? ((AT.r && AT.r.kat && AT.r.kat[p.id]) || 'Lainnya') : KL === 'hasil' ? (p.kosong ? 'Belum ada hasil bulan ini' : ST[p.status][0]) : a === true ? 'Aktif' : a === false ? 'Nonaktif' : 'Tidak diiklankan';
      if (!G[g]) { G[g] = { n: g, L: [], b: 0, j: 0, a: 0, m: 0, r: 0 }; U.push(G[g]); } var x = G[g]; x.L.push(p); x.b += Number(p.biaya) || 0; x.j += Number(p.jual) || 0; if (a === true) x.a++; if (a === false) x.m++; if (a !== false && (p.status === 'keluar' || p.status === 'pantau')) x.r++;
    });
    U.forEach(function (g) { g.L.sort(function (a, b) { return (aktif(b.id) !== false) - (aktif(a.id) !== false) || b.biaya - a.biaya; }); }); return U.sort(function (a, b) { return b.b - a.b || b.L.length - a.L.length; });
  }
  function barisProduk(p) {
    var kd = (p.kode || '').split(', '), s = ST[p.status];
    return '<div class="ik-pr"><div class="n"><b>' + esc(kd.slice(0, 3).join(', ') + (kd.length > 3 ? ' +' + (kd.length - 3) : '')) + '</b> ' + esc(String(p.nama || '').slice(0, 70)) + (p.kosong ? '<small>Tidak ada biaya iklan bulan ini</small>' :
      '<small>Biaya <b>' + rpL(p.biaya) + '</b> · Penjualan dari iklan <b>' + rpL(p.jual) + '</b></small><small>Hasil per Rp1 <b>' + kali(1, p.roas || 0) + '</b>' + (p.impas ? ', batas tidak rugi ' + kali(1, p.impas) : '') + (p.roas_lalu ? ', bulan sebelumnya ' + kali(1, p.roas_lalu) : '') + ' · <span style="font-weight:700;color:' + s[1] + '">' + s[0] + '</span></small>') + '</div>' + sakelar(p.id) + '</div>';
  }
  function produk(H) {
    var P = H.produk || [], G = kelompok(H), tot = G.reduce(function (a, g) { return a + g.b; }, 0);
    return '<div class="kpl"><h3>Iklan per kelompok di Shopee</h3><label class="sb">Bulan <select id="ikBulan" class="isian" style="width:auto;display:inline-block;margin:0 0 0 6px">' + (H.daftar_bulan || []).map(function (b) { return '<option value="' + b + '"' + (b === H.bulan ? ' selected' : '') + '>' + esc(nm(b)) + '</option>'; }).join('') + '</select></label></div>' +
      '<div role="group" aria-label="Kelompokkan menurut" style="display:flex;gap:8px;flex-wrap:wrap;margin:0 0 10px">' + Object.keys(KN).map(function (k) { return '<button type="button" class="tbl" data-ik-k="' + k + '" aria-pressed="' + (KL === k) + '"' + (KL === k ? ' style="background:#0C1F40;color:#fff;border-color:#0C1F40"' : '') + '>' + KN[k] + '</button>'; }).join('') + '</div>' +
      G.map(function (g) {
        return '<details class="ik-gp" data-ik-g="' + esc(KL + '|' + g.n) + '"' + (BKA[KL + '|' + g.n] ? ' open' : '') + '><summary><span class="n"><b>' + esc(g.n) + '</b><small>' + (AT.r ? g.a + ' aktif' + (g.m ? ', ' + g.m + ' nonaktif' : '') : g.L.length + ' produk') + (g.r && KL !== 'hasil' ? ' · <span style="color:#B45309;font-weight:700">' + g.r + ' perlu ditinjau</span>' : '') + '</small></span>' +
          '<span class="a"><small>Biaya</small><b>' + jt(g.b) + '</b><small>' + (tot ? persen(g.b / tot * 100) : '–') + '</small></span><span class="a"><small>Penjualan</small><b>' + jt(g.j) + '</b></span><span class="a"><small>Hasil per Rp1</small><b>' + (g.b ? kali(g.b, g.j) : '–') + '</b></span></summary>' + g.L.map(barisProduk).join('') + '</details>'; }).join('') +
      '<p class="sb" style="margin:10px 0 0">Tekan nama kelompok untuk melihat produknya. <b>Hasil per Rp1</b> = penjualan yang dicatat Shopee dari iklan dibagi biayanya. <b>Batas tidak rugi</b> dihitung dari harga, HPP, dan potongan Shopee' + (P[0] && P[0].pot ? ' (rata-rata ' + persen(P[0].pot * 100) + ')' : '') + ', belum termasuk gaji dan biaya lain. Angka Shopee cenderung terlalu bagus, jadi pakai untuk membandingkan produk.</p>' +
      '<p class="sb" style="margin:6px 0 0">Paling banyak 5 produk dinonaktifkan dalam 24 jam, supaya pengaruhnya masih bisa dinilai. Iklan Tokopedia dan Meta belum bisa diatur dari sini.</p>';
  }

  var CSS = '.ik-gp{border:1px solid var(--garis);border-radius:14px;margin:0 0 10px;overflow:hidden}.ik .ik-gp>summary{display:flex;gap:16px;align-items:center;padding:12px 16px;font-size:15px;font-weight:400;list-style:none}.ik-gp>summary::-webkit-details-marker{display:none}.ik-gp>summary::before{content:"";width:8px;height:8px;border-right:2px solid var(--abu);border-bottom:2px solid var(--abu);transform:rotate(-45deg);transition:transform .15s;flex:none}.ik-gp[open]>summary::before{transform:rotate(45deg)}.ik-gp[open]>summary{background:var(--latar)}.ik-gp .n{flex:1;min-width:0}.ik-gp small{display:block;font-size:12.5px;color:var(--abu);margin-top:2px}.ik-gp .a{width:104px;text-align:right}.ik-gp .a small{margin:0}.ik-pr{display:flex;gap:14px;align-items:center;padding:12px 16px;border-top:1px solid var(--garis);font-size:14px}.ik-sw{display:inline-flex;align-items:center;gap:8px;min-height:44px;background:none;border:0;padding:0 2px;font:inherit;font-size:13px;font-weight:700;color:var(--abu);cursor:pointer;min-width:108px}.ik-sw i{width:42px;height:24px;border-radius:99px;background:#9AA5B4;position:relative;flex:none;transition:background .15s}.ik-sw i::after{content:"";position:absolute;width:18px;height:18px;border-radius:50%;background:#fff;top:3px;left:3px;transition:left .15s}.ik-sw[aria-checked="true"]{color:#146C43}.ik-sw[aria-checked="true"] i{background:#146C43}.ik-sw[aria-checked="true"] i::after{left:21px}.ik-sw:disabled{opacity:.55;cursor:default}.ik-na{min-width:108px;color:var(--abu);font-size:12.5px}@media (max-width:640px){.ik .ik-gp>summary{flex-wrap:wrap;gap:8px 14px;padding:12px}.ik-gp .n{flex-basis:80%}.ik-gp .a{width:auto;text-align:left;flex:1}.ik-pr{flex-direction:column;align-items:flex-start;gap:4px;padding:12px}}' +
    '.ik-kini{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:14px}.ik-kini .n{font-size:12.5px;color:var(--abu);font-weight:600}.ik-kini .v{font-size:20px;font-weight:800;margin-top:2px}.ik-kini .s{font-size:12px;color:var(--abu);margin-top:2px}@media (max-width:900px){.ik-kini{grid-template-columns:repeat(2,minmax(0,1fr))}}@media (max-width:520px){.ik-kini .v{font-size:17px}}.ik-hd{display:inline-block;width:8px;height:8px;border-radius:50%;background:#1E9E5A;margin-right:6px}.ik-pt{border-top:1px solid var(--garis);padding-top:12px;display:flex;flex-direction:column;gap:2px;font-size:14px}.ik-pt span{font-size:12.5px;color:var(--abu)}' +
    '.ik-sr{margin:0;padding-left:22px;display:flex;flex-direction:column;gap:14px;font-size:14px}.ik-sr li::marker{font-weight:800}.ik-sr p{margin:3px 0 0;color:var(--teks2)}.ik-sr .lk{color:inherit}#ikProduk .ik-t th:nth-child(2){text-align:left}@media (max-width:700px){.ik-kop .dt{text-align:left!important}}.ik details>summary{cursor:pointer;font-weight:800;font-size:16px;padding:4px 0}' +
    '.ik{--ikN:#0C1F40;display:flex;flex-direction:column;gap:16px}' +
    '.ik-kop{background:var(--ikN);color:#fff;border-radius:18px;padding:20px 22px;display:flex;flex-wrap:wrap;gap:12px 24px;justify-content:space-between;align-items:flex-end}' +
    '.ik-kop h2{margin:0;font-size:22px;font-weight:800;letter-spacing:-.02em}.ik-kop p{margin:4px 0 0;font-size:13px;color:#B9C6DB}.ik-kop .dt{font-size:12.5px;color:#B9C6DB;text-align:right}.ik-kop .dt b{color:#fff}' +
    '.ik-kpi{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px}.ik-kpi>div{border:1px solid var(--garis);border-top:4px solid #E8833A;border-radius:14px;padding:14px 16px;background:var(--kartu)}' +
    '.ik-kpi>div:nth-child(2){border-top-color:var(--ikN)}.ik-kpi>div:nth-child(3){border-top-color:#B42318}.ik-kpi>div:nth-child(4){border-top-color:#146C43}' +
    '.ik-kpi .n{font-size:12.5px;color:var(--abu);font-weight:600}.ik-kpi .v{font-size:23px;font-weight:800;margin-top:4px;letter-spacing:-.02em}.ik-kpi .s{font-size:12px;color:var(--abu);margin-top:4px}' +
    '.ik-gr{display:grid;grid-template-columns:minmax(0,1.7fr) minmax(250px,1fr);gap:16px;align-items:start}.ik-svg{width:100%;height:auto;display:block}' +
    '.ik-grid{stroke:var(--garis2)}.ik-sb{font-size:11px;fill:var(--abu)}.ik-bl{font-size:12px;fill:var(--teks2);font-weight:600}.ik-hit{fill:transparent}.ik-kol{cursor:pointer;outline:none}' +
    '.ik-kol:hover .ik-hit,.ik-kol:focus-visible .ik-hit{fill:rgba(12,31,64,.05)}.ik-kol.on .ik-hit{fill:rgba(12,31,64,.1)}.ik-kol.on .ik-bl{fill:var(--ikN);font-weight:800}' +
    '.ik-lg{display:flex;flex-wrap:wrap;gap:6px 14px;font-size:12.5px;color:var(--teks2);margin-top:4px}.ik-lg i{display:inline-block;width:10px;height:10px;border-radius:3px;margin-right:5px;vertical-align:-1px}' +
    '.ik-box{background:var(--latar);border-radius:14px;padding:14px 16px}.ik-rk{display:flex;justify-content:space-between;align-items:baseline;gap:8px;margin-bottom:6px}.ik-rk b{font-size:15px}.ik-rk span{font-size:12px;color:var(--abu)}' +
    '.ik-rt{width:100%;border-collapse:collapse;font-size:13px}.ik-rt th{font-size:11.5px;color:var(--abu);font-weight:600;padding:4px 0}.ik-rt td{padding:5px 0;border-bottom:1px solid var(--garis)}.ik-rt .r{text-align:right;white-space:nowrap;padding-left:8px}' +
    '.ik-rt small{padding-left:12px;color:var(--abu)}.ik-rt tr.tot td{font-weight:800;border-bottom:0}.ik-kt{margin:8px 0 0;font-size:12.5px;color:var(--teks2)}' +
    '.ik-t{width:100%;border-collapse:collapse;font-size:13px;min-width:720px}.ik-t th,.ik-t td{padding:8px 6px;border-bottom:1px solid var(--garis2);text-align:right;white-space:nowrap}' +
    '.ik-t th:first-child,.ik-t td:first-child{text-align:left}.ik-t thead th{background:var(--ikN);color:#fff;font-size:12px}.ik-t tr.tot td{font-weight:800;border-top:2px solid var(--ikN)}' +
    '.ik-t td.naik{color:#B42318;font-weight:700}.ik-t td.turun{color:#146C43;font-weight:700}' +
    '.ik-cat{display:flex;flex-direction:column;gap:10px}.ik-cat div{border-left:4px solid var(--ikN);background:var(--latar);border-radius:0 12px 12px 0;padding:10px 14px;font-size:13.5px;white-space:pre-line}.ik-cat small{display:block;color:var(--abu);margin-bottom:4px}' +
    '.ik-ul{margin:0;padding-left:18px;font-size:13.5px;color:var(--teks2);display:flex;flex-direction:column;gap:5px}' +
    '@media (max-width:900px){.ik-kpi{grid-template-columns:repeat(2,minmax(0,1fr))}.ik-gr{grid-template-columns:minmax(0,1fr)}}@media (max-width:520px){.ik-kpi{grid-template-columns:minmax(0,1fr)}}';

  function gambar(el, d) {
    var D = olah(d), M = D.M, L = M.filter(function (x) { return !/berjalan/.test(x.sumber || ''); }), lalu = L[L.length - 1], kini = M[M.length - 1];
    var sum = function (k) { return L.reduce(function (a, x) { return a + x[k]; }, 0); };
    var tIk = sum('tot'), tJ = sum('jual');
    var h = '<div class="ik">';
    if (lalu) h += '<div class="ik-kpi">' +
      '<div><div class="n">Biaya iklan ' + esc(nm(lalu.b)) + '</div><div class="v">' + jt(lalu.tot) + '</div><div class="s">' + pr(lalu.tot, lalu.jual) + ' dari penjualan marketplace</div></div>' +
      '<div><div class="n">Penjualan per Rp1 iklan</div><div class="v">' + kali(lalu.tot, lalu.jual) + '</div><div class="s">Shopee ' + kali(lalu.shTot, lalu.jSh) + ' · TikTok ' + kali(lalu.ttTot, lalu.jTt) + '</div></div>' +
      '<div><div class="n">Total iklan ' + L.length + ' bulan</div><div class="v">' + jt(tIk) + '</div><div class="s">rata-rata ' + jt(tIk / (L.length || 1)) + ' per bulan</div></div>' +
      '<div><div class="n">Rasio iklan ' + L.length + ' bulan</div><div class="v">' + pr(tIk, tJ) + '</div><div class="s">dari penjualan ' + jt(tJ) + '</div></div></div>';
    h += '<div class="cd"><div class="kpl"><h3>Biaya iklan per bulan</h3><span class="sb">juta rupiah · garis merah = % dari penjualan · klik bulan untuk rinciannya</span></div>' +
      '<div class="ik-gr"><div>' + grafik(D) + '<div class="ik-lg">' + PL.map(function (p) { return '<span><i style="background:' + p.c + '"></i>' + esc(p.n) + '</span>'; }).join('') +
      '<span><i style="background:#B42318;border-radius:50%"></i>% dari penjualan</span></div>' + (M.some(function (x) { return /berjalan/.test(x.sumber || ''); }) ? '<p class="sb" style="margin:6px 0 0">* bulan berjalan, angkanya bertambah sesuai data yang masuk.</p>' : '') +
      '</div><div class="ik-box" id="ikRinci"></div></div></div>';
    // per minggu
    var ada = D.W.some(function (w) { return w.ik || w.sh || w.tt; });
    h += '<div class="cd"><div class="kpl"><h3>Per minggu (8 minggu terakhir)</h3><span class="sb">Senin–Minggu · dari data sistem</span></div>';
    if (!ada) h += '<p class="sb">Belum ada data mingguan.</p>';
    else {
      h += '<div class="gulir"><table class="ik-t"><thead><tr><th>Minggu mulai</th><th>Iklan Shopee + affiliate</th><th>Penjualan Shopee</th><th>% Shopee</th><th>Iklan TikTok + affiliate</th><th>Penjualan TikTok/Tokopedia</th><th>% TikTok</th><th>Total iklan</th><th>% total</th></tr></thead><tbody>';
      var sebelum = null;
      D.W.forEach(function (w) {
        var tot = w.ik + w.af, j = w.sh + w.tt, r = j ? tot / j : null, kosong = !w.ik && !w.af;
        var arah = sebelum != null && r != null ? (r > sebelum + 0.01 ? 'naik' : r < sebelum - 0.01 ? 'turun' : '') : '';
        h += '<tr><td>' + esc(tgl(w.m)) + '</td><td>' + (w.ikSh ? jt(w.ikSh) : '–') + '</td><td>' + (w.sh ? jt(w.sh) : '–') + '</td><td>' + (w.ikSh && w.sh ? pr(w.ikSh, w.sh) : '–') + '</td>' +
          '<td>' + (w.ikTt ? jt(w.ikTt) : '–') + '</td><td>' + (w.tt ? jt(w.tt) : '–') + '</td><td>' + (w.ikTt && w.tt ? pr(w.ikTt, w.tt) : '–') + '</td><td>' + (tot ? jt(tot) : '–') + '</td>' +
          '<td class="' + arah + '">' + (kosong ? '<small>data iklan belum masuk</small>' : r != null ? pr(tot, j) : '–') + '</td></tr>';
        if (r != null && !kosong) sebelum = r;
      });
      h += '</tbody></table></div>';
    }
    h += '</div>';
    // tabel per bulan
    h += '<div class="cd"><div class="kpl"><h3>Per bulan</h3><span class="sb">juta rupiah</span></div><div class="gulir"><table class="ik-t"><thead><tr><th>Bulan</th><th>Iklan Shopee</th><th>Affiliate</th><th>Iklan TikTok</th><th>Iklan lain</th><th>Total iklan</th><th>Penjualan</th><th>% dari penjualan</th><th>Penjualan per Rp1</th></tr></thead><tbody>' +
      M.map(function (x) { return '<tr><td>' + esc(nm(x.b)) + (/berjalan/.test(x.sumber || '') ? '*' : '') + '</td><td>' + jt(x.Shopee) + '</td><td>' + jt(x.affiliate) + '</td><td>' + jt(x['TikTok/Tokopedia']) + '</td><td>' + jt(x['Iklan lain (Meta, eksternal, rekening)']) + '</td><td><b>' + jt(x.tot) + '</b></td><td>' + jt(x.jual) + '</td><td>' + pr(x.tot, x.jual) + '</td><td>' + kali(x.tot, x.jual) + '</td></tr>'; }).join('') +
      '<tr class="tot"><td>Total ' + L.length + ' bulan</td><td>' + jt(sum('Shopee')) + '</td><td>' + jt(sum('affiliate')) + '</td><td>' + jt(sum('TikTok/Tokopedia')) + '</td><td>' + jt(sum('Iklan lain (Meta, eksternal, rekening)')) + '</td><td>' + jt(tIk) + '</td><td>' + jt(tJ) + '</td><td>' + pr(tIk, tJ) + '</td><td>' + kali(tIk, tJ) + '</td></tr></tbody></table></div></div>';
    // catatan mingguan
    h += '<div class="cd"><h3>Catatan mingguan</h3>' + (D.cat.length ? '<div class="ik-cat">' + D.cat.map(function (c) { return '<div><small>Minggu ' + esc(c.minggu) + ' · ' + esc(tgl(c.dibuat)) + '</small>' + esc(c.teks) + '</div>'; }).join('') + '</div>'
      : '<p class="sb">Catatan analisis ditulis otomatis setiap Senin pagi.</p>') + '</div>';
    h += '<div class="cd"><h3>Cara membaca</h3><ul class="ik-ul">' +
      '<li><b>% dari penjualan</b>: biaya iklan dibagi penjualan platform itu. Makin kecil makin hemat. Kalau naik terus tapi penjualan tidak ikut naik, iklannya perlu dievaluasi.</li>' +
      '<li><b>Penjualan per Rp1 iklan</b>: setiap Rp1 iklan diikuti berapa rupiah penjualan (semua penjualan, bukan hanya dari iklan). Makin besar makin baik.</li>' +
      '<li>Mulai November biaya diambil otomatis dari toko. Iklan Shopee = biaya di laporan iklan + PPN 11%. Affiliate = komisi yang dipotong dari pesanan. Iklan TikTok = GMV Pay, ditagih TikTok tiap ±9 hari, jadi angka per mingguannya naik turun. Iklan lain = Meta dan iklan eksternal.</li>' +
      '<li>Januari–Oktober dari laporan yang disusun manajemen.</li></ul></div></div>';
    el.innerHTML = h;
    var pilih = function (i) { el.querySelectorAll('.ik-kol').forEach(function (g) { g.classList.toggle('on', Number(g.getAttribute('data-i')) === i); }); var r = el.querySelector('#ikRinci'); if (r && M[i]) r.innerHTML = rinci(M[i]); };
    el.querySelectorAll('.ik-kol').forEach(function (g) {
      g.addEventListener('click', function () { pilih(Number(g.getAttribute('data-i'))); });
      g.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pilih(Number(g.getAttribute('data-i'))); } });
    });
    pilih(L.length ? M.indexOf(lalu) : M.length - 1);
  }

  // ---------- Angka hari ini, langsung (24 Des 2026) ----------
  // Saat halaman dibuka: tampilkan data terakhir dulu, minta tarikan baru ke Shopee, lalu ganti angkanya begitu datang. Selama halaman terbuka diulang tiap 5 menit.
  var HD = { n: 0, waktu: null, kini: null, hasil: null, D: null };
  function jm(w) { return w ? new Date(Date.parse(w) + 8 * 3600e3).toISOString().slice(11, 16) : '–'; }
  async function tanya(sb, n, a) { try { var r = await sb.rpc(n, a); return r.error || !r.data || !r.data.ok ? { salah: (r.error && r.error.message) || (r.data && r.data.pesan) || 'coba lagi' } : r.data; } catch (e) { return { salah: 'Internet terputus.' }; } }
  function kiniHtml(K, st) {
    if (!K) return ''; var i = K.iklan, d = beda(K.toko, K.toko_kemarin), ang = function (n, v, s) { return '<div><div class="n">' + n + '</div><div class="v">' + v + '</div><div class="s">' + s + '</div></div>'; };
    return '<div class="kpl"><h3>Hari ini</h3><span class="sb" role="status">' + (st === 'jalan' ? 'Mengambil angka terbaru dari Shopee…' : st ? '<span style="color:#B42318">' + esc(st) + '</span> Data terakhir jam ' + jm(K.ditarik) : '<i class="ik-hd"></i>Diperbarui jam ' + jm(K.ditarik) + ' WITA') + '</span></div>' +
      '<div class="ik-kini">' + ang('Biaya iklan Shopee', i ? rpL(i.b) : 'Rp 0', K.rata ? 'rata-rata sehari penuh ' + rpL(K.rata) : '') +
      ang('Penjualan toko Shopee', rpL(K.toko), d == null ? '' : tb(d) + ' dari kemarin jam yang sama') +
      ang('Penjualan yang dicatat dari iklan', i ? rpL(i.j) : 'Rp 0', 'masih bertambah sampai 7 hari') + ang('Klik iklan', i ? Math.round(i.k).toLocaleString('id-ID') : '0', i && i.k ? rpL(i.b / i.k) + ' per klik' : '') + '</div>';
  }
  function hidup(el, sb, gambarKini, segarHasil) {
    var id = ++HD.n, ada = function () { return id === HD.n && document.body.contains(el); }; clearTimeout(HD.waktu);
    async function putar() {
      if (!ada()) return; if (document.hidden) { HD.waktu = setTimeout(putar, 5000); return; }
      var K = await tanya(sb, 'iklan_kini'); if (!ada()) return;
      if (K.salah) { gambarKini(HD.kini, K.salah); HD.waktu = setTimeout(putar, 60000); return; }
      HD.kini = K; gambarKini(K, 'jalan'); var S = await tanya(sb, 'iklan_segarkan'), t0 = K.ditarik, p0 = K.ditarik_produk, st = '', beres = !S.hari;
      if (S.salah) st = S.salah;
      for (var c = 0; ada() && !beres && c < 12; c++) { await new Promise(function (ok) { setTimeout(ok, 2500); }); var B = await tanya(sb, 'iklan_kini'); if (!B.salah) { HD.kini = B; if (B.ditarik !== t0) beres = true; } }
      if (!ada()) return; if (!beres && !st) st = 'Shopee belum menjawab.'; gambarKini(HD.kini, st);
      if (S.produk && segarHasil) { for (c = 0; ada() && c < 10; c++) { await new Promise(function (ok) { setTimeout(ok, 2500); }); B = await tanya(sb, 'iklan_kini'); if (!B.salah && B.ditarik_produk !== p0) break; } if (ada()) await segarHasil(); }
      if (ada()) HD.waktu = setTimeout(putar, 5 * 60000);
    }
    putar();
  }

  window.Iklan = {
    muat: async function (el, sb) {
      if (!el.querySelector('.ik')) el.innerHTML = '<div class="ksg">Memuat data iklan…</div>';
      var R = await Promise.all([sb.rpc('iklan_hasil'), sb.rpc('iklan_baca')].map(function (p) { return Promise.resolve(p).catch(function () { return { error: { message: 'Internet terputus.' } }; }); })), H = R[0], r = R[1];
      var salah = function (x) { return x.error || !x.data || !x.data.ok ? (x.error && x.error.message) || (x.data && x.data.pesan) || 'coba lagi' : ''; };
      if (salah(H) && salah(r)) { el.innerHTML = '<div class="msg bad">Data iklan gagal dimuat: ' + esc(salah(H)) + '</div>'; return; }
      var D = salah(r) ? null : olah(r.data), hs = salah(H) ? null : H.data;
      el.innerHTML = '<style>' + CSS + '</style><div class="ik"><div class="cd" id="ikKini"' + (HD.kini ? '' : ' hidden') + '>' + kiniHtml(HD.kini, 'jalan') + '</div><div class="cd" id="ikIngat" hidden></div><div id="ikAtas" class="ik"></div><div class="cd" id="ikProduk"' + (hs ? '' : ' hidden') + '></div><div class="cd" id="ikAtur" hidden></div><div class="cd"' + (D ? '' : ' hidden') + '><details id="ikRiwayat"><summary>Rincian biaya per bulan dan per minggu</summary><div id="ikLama" style="margin-top:12px"></div></details></div></div>';
      if (D) gambar(document.getElementById('ikLama'), r.data);
      var atas = function () { document.getElementById('ikAtas').innerHTML = hs ? kartu(hs, D) : '<div class="msg bad">Hasil iklan gagal dimuat: ' + esc(salah(H)) + '</div>'; };
      var isi = function () {
        var p = document.getElementById('ikProduk'); if (!p || !hs) return; p.innerHTML = produk(hs);
        var w = document.getElementById('ikAtur'); w.innerHTML = aturHtml(); w.hidden = !w.innerHTML;
        var g = document.getElementById('ikIngat'); g.innerHTML = ingatHtml(PG, hs); g.hidden = !g.innerHTML;
        document.querySelectorAll('#ikIngat [data-ik-atur], #ikProduk [data-ik-atur], #ikAtur [data-ik-atur]').forEach(function (b) { b.onclick = function () { tanyaAtur(b.getAttribute('data-ik-atur'), b.getAttribute('data-a'), hs, kirimAtur); }; });
        p.querySelectorAll('[data-ik-k]').forEach(function (b) { b.onclick = function () { KL = b.getAttribute('data-ik-k'); isi(); }; });
        p.querySelectorAll('[data-ik-g]').forEach(function (b) { b.ontoggle = function () { BKA[b.getAttribute('data-ik-g')] = b.open; }; });
        document.getElementById('ikBulan').onchange = async function () { var s = this; s.disabled = true; var z = await Promise.resolve(sb.rpc('iklan_hasil', { p_bulan: s.value })).catch(function () { return { error: { message: 'Internet terputus.' } }; }); if (salah(z)) { s.disabled = false; s.value = hs.bulan; return; } hs = z.data; atas(); isi(); };
      };
      var isiTetap = function () { isi(); };
      var bacaAtur = async function () { var z = await tanya(sb, 'iklan_aksi_daftar'); if (!z.salah) { AT.r = z; if (document.getElementById('ikAtur')) isiTetap(); } };
      var fungsi = async function (b) { try { var z = await sb.functions.invoke('iklan-atur', { body: b }), d = z.data; if (!d) { try { d = await z.error.context.json(); } catch (e) { d = { ok: false, putus: true }; } } return d; } catch (e) { return { ok: false, putus: true }; } };
      var kirimAtur = async function (id, aksi, nama) {
        if (AT.jalan) return; AT.jalan = id; AT.pesan = null; isiTetap();
        var d = await fungsi({ aksi: aksi, id_produk: id, token: 'I' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 12) }); AT.jalan = '';
        AT.pesan = d.ok && d.hasil === 'ok' ? { t: nama + (aksi === 'keluar' || aksi === 'jeda' ? ': iklannya sudah nonaktif di Shopee.' : ': iklannya sudah aktif di Shopee.') } : { buruk: true, t: nama + ': ' + (d.putus ? 'internet terputus. Lihat Perubahan iklan sebelum mengulang.' : d.hasil === 'periksa' ? d.pesan : 'tidak diubah. ' + (d.pesan || 'Coba lagi.')) };
        await bacaAtur(); isiTetap(); var a = document.getElementById('ikAtur'); if (a && !a.hidden) a.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      };
      atas(); isi();
      tanya(sb, 'iklan_peringatan').then(function (z) { if (!z.salah) { PG = z; if (document.getElementById('ikIngat')) isiTetap(); } });
      bacaAtur().then(function () { if (AT.r && AT.r.boleh && Date.now() - AT.segar > 10 * 60000) { AT.segar = Date.now(); fungsi({ aksi: 'baca' }).then(function (d) { if (d.ok) bacaAtur(); }); } });
      hidup(el, sb, function (K, st) { var k = document.getElementById('ikKini'); if (k && K) { k.hidden = false; k.innerHTML = kiniHtml(K, st); } }, async function () {
        if (!hs) return; var z = await tanya(sb, 'iklan_hasil', { p_bulan: hs.bulan }); if (z.salah || z.bulan !== hs.bulan || !document.getElementById('ikProduk')) return;
        hs = z; atas(); isi();
      });
    },
    // Ringkasan di Beranda aplikasi Mike: angka hari ini + kesimpulan, tekan untuk membuka halaman lengkap.
    ringkas: async function (el, sb, buka) {
      var gb = function (K, st) {
        if (!document.body.contains(el) || !K) return; el.hidden = false; var H = HD.hasil, R = H ? saran(H, null) : null;
        el.innerHTML = '<style>' + CSS + '</style><div class="cd ik">' + kiniHtml(K, st).replace('<h3>Hari ini</h3>', '<h3>Iklan hari ini</h3>') + (R ? '<div class="ik-pt"><b>' + esc(R.putusan) + '</b><span>Bulan ini biaya iklan Shopee ' + jt(R.B.ini.b) + ', ' + persen(R.rasio * 100) + ' dari penjualan toko</span></div>' : '') + pgSingkat() + '<button type="button" class="tbl pri" style="align-self:flex-start">Lihat hasil iklan</button></div>';
        el.querySelector('button').onclick = buka;
      };
      gb(HD.kini, 'jalan'); var kini = null, stk = 'jalan'; hidup(el, sb, function (K, st) { kini = K; stk = st; gb(K, st); });
      tanya(sb, 'iklan_peringatan').then(function (z) { if (!z.salah) { PG = z; gb(kini || HD.kini, stk); } });
      var h = await tanya(sb, 'iklan_hasil'); if (!h.salah) { HD.hasil = h; gb(kini || HD.kini, stk); }
    }
  };
})();
