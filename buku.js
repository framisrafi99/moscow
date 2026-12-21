/* =====================================================================
   PEMBUKUAN PER FORM (Master Data > Pembukuan per form) - 21 Des 2026
   Tahap 1: Kantor Packing & retur. Data: rpc buku_kp(dari, sampai) (sql/344). Hanya membaca.
   Barang masuk dari Gudang Utama, barang keluar terjual (pesanan Official yang sudah dikirim), retur / refund marketplace,
   dan selisih hitung stok; dinilai dengan HPP dan harga jual. Unduh Excel dan PDF.
   Tahap berikutnya (menyusul): Gudang Utama, Produksi, Bahan Baku, Consignment.
   ===================================================================== */
(function () {
  'use strict';
  var BLN = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
  var BLS = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
  var PT = 'PT. Toentoenan Langkah Elohim (Moscow Supplies)';
  var FORM = [['kp', 'Kantor Packing & retur'], ['gudang', 'Gudang Utama'], ['produksi', 'Produksi'], ['bahan', 'Bahan Baku'], ['toko', 'Consignment']];
  var S = { el: null, sb: null, d: null, dari: '', sampai: '', memuat: false, pesan: '', cari: '', semua: false, bukaRetur: false, bukaSes: false, sibuk: '' };

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function n0(v) { return Number(v) || 0; }
  function angka(n) { return (Math.round(n0(n) * 100) / 100).toLocaleString('id-ID'); }
  function rp(n) { n = Math.round(n0(n)); return (n < 0 ? '-Rp ' : 'Rp ') + Math.abs(n).toLocaleString('id-ID'); }
  function nol(n) { return n0(n) ? angka(n) : ''; }
  function rpNol(n) { return Math.round(n0(n)) ? rp(n) : ''; }
  function hariIni() { return new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10); }
  function tgl(t) { var p = String(t || '').slice(0, 10).split('-'); return p.length < 3 ? '' : Number(p[2]) + ' ' + BLS[Number(p[1]) - 1] + ' ' + p[0]; }
  function nmBulan(b) { var p = String(b || '').split('-'); return (BLN[Number(p[1]) - 1] || b) + ' ' + p[0]; }
  function persen(a, b) { return b ? (Math.round(a / b * 1000) / 10).toLocaleString('id-ID') + '%' : ''; }
  function akhirBulan(b) { var p = b.split('-'); return new Date(Date.UTC(Number(p[0]), Number(p[1]), 0)).toISOString().slice(0, 10); }

  var CSS = '.bk{max-width:1040px}.bk .seg{display:flex;flex-wrap:wrap;gap:6px;margin:0 0 12px}' +
    '.bk .seg button{border:1px solid #d7dde8;background:#fff;border-radius:999px;padding:7px 13px;font:inherit;font-size:13.5px;font-weight:600;color:#33415c;cursor:pointer}' +
    '.bk .seg button.on{background:#0C1F40;border-color:#0C1F40;color:#fff}.bk .seg button[disabled]{opacity:.5;cursor:default}' +
    '.bk .alat{display:flex;flex-wrap:wrap;gap:8px;align-items:flex-end;margin-bottom:6px}.bk .alat label{font-size:12.5px;font-weight:600;color:#5b6577;display:flex;flex-direction:column;gap:4px}' +
    '.bk .alat input{border:1px solid #d7dde8;border-radius:10px;padding:8px 10px;font:inherit;font-size:14px}' +
    '.bk .tb{border:1px solid #d7dde8;background:#fff;border-radius:10px;padding:9px 13px;font:inherit;font-size:13.5px;font-weight:600;color:#0C1F40;cursor:pointer}' +
    '.bk .tb.pri{background:#0C1F40;border-color:#0C1F40;color:#fff}.bk .tb[disabled]{opacity:.55}' +
    '.bk .cepat{display:flex;flex-wrap:wrap;gap:6px;margin:4px 0 14px}.bk .cepat button{border:0;background:#eef2f8;border-radius:8px;padding:6px 10px;font:inherit;font-size:12.5px;color:#33415c;cursor:pointer}' +
    '.bk .kpi{display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:10px;margin-bottom:14px}' +
    '.bk .kpi > div{background:#fff;border:1px solid #e3e7ee;border-radius:14px;padding:13px 15px}.bk .kpi small{display:block;font-size:12.5px;color:#5b6577;font-weight:600}' +
    '.bk .kpi b{display:block;font-size:20px;margin:3px 0 2px;color:#0C1F40;font-variant-numeric:tabular-nums}.bk .kpi span{font-size:12.5px;color:#5b6577}' +
    '.bk .kpi .rugi b{color:#B42318}' +
    '.bk .kt{background:#fff;border:1px solid #e3e7ee;border-radius:14px;padding:14px 16px;margin-bottom:12px}.bk .kt h3{margin:0 0 4px;font-size:16px}' +
    '.bk .ket{font-size:12.5px;color:#5b6577;margin:0 0 10px;line-height:1.45}' +
    '.bk .gs{overflow-x:auto}.bk table{width:100%;border-collapse:collapse;font-size:13.5px}.bk th{text-align:left;font-size:12px;color:#5b6577;font-weight:700;padding:7px 8px;border-bottom:1px solid #e3e7ee;white-space:nowrap}' +
    '.bk td{padding:7px 8px;border-bottom:1px solid #f0f2f6;vertical-align:top}.bk td.r,.bk th.r{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}' +
    '.bk tr.tot td{font-weight:700;border-top:1px solid #cfd6e2;border-bottom:0}.bk td small{display:block;color:#7a8496;font-size:12px}' +
    '.bk .min{color:#B42318}.bk .plus{color:#146C43}.bk .lk{border:0;background:none;color:#1E5FA8;text-decoration:underline;padding:0;font:inherit;font-size:13px;cursor:pointer}' +
    '.bk .wr{background:#fff8ec;border:1px solid #f3c98b;color:#5c3b00;border-radius:12px;padding:11px 14px;font-size:13px;line-height:1.5;margin-bottom:12px}.bk .wr b{display:block;margin-bottom:2px}' +
    '.bk .cr{border:1px solid #d7dde8;border-radius:10px;padding:8px 10px;font:inherit;font-size:14px;width:100%;max-width:320px;margin-bottom:8px}';

  // ---------- hitungan dari data rpc ----------
  function hitung(d) {
    var T = { mq: 0, mh: 0, jq: 0, jv: 0, jh: 0, tq: 0, tv: 0 };
    (d.bulan || []).forEach(function (b) { Object.keys(T).forEach(function (k) { T[k] += n0(b[k]); }); });
    var R = {}, urutKel = ['Barang kembali', 'Barang rusak', 'Uang dikembalikan, barang tidak kembali'];
    urutKel.forEach(function (k) { R[k] = { n: 0, q: 0, v: 0, h: 0, tk: 0 }; });
    var noRetur = {}, lain = { tolak: 0, proses: 0 };
    (d.retur || []).forEach(function (r) {
      if (r.st !== 'Disetujui') { if (!noRetur[r.no]) { noRetur[r.no] = 1; if (r.st === 'Masih diproses') lain.proses++; else lain.tolak++; } return; }
      var x = R[r.kel] || (R[r.kel] = { n: 0, q: 0, v: 0, h: 0, tk: 0 });
      x.n++; x.q += n0(r.q); x.v += n0(r.v); x.h += n0(r.q) * n0(r.hp); if (!r.k || !n0(r.hp)) x.tk += n0(r.q);
    });
    var rt = { n: 0, q: 0, v: 0, h: 0 };
    Object.keys(R).forEach(function (k) { rt.n += R[k].n; rt.q += R[k].q; rt.v += R[k].v; rt.h += R[k].h; });
    var K = {}, awal = { n: 0, q: 0 };
    (d.sesuai || []).forEach(function (s) {
      if (s.kat === 'Penetapan stok awal') { awal.n++; awal.q += n0(s.sel); return; }
      var x = K[s.kat] || (K[s.kat] = { n: 0, pq: 0, ph: 0, mq: 0, mh: 0 });
      x.n++;
      if (n0(s.sel) > 0) { x.pq += n0(s.sel); x.ph += n0(s.sel) * n0(s.hp); } else { x.mq += n0(s.sel); x.mh += n0(s.sel) * n0(s.hp); }
    });
    var sk = { mq: 0, mh: 0, pq: 0, ph: 0 };
    Object.keys(K).forEach(function (k) { if (/sampel|salah input/i.test(k)) return; sk.mq += K[k].mq; sk.mh += K[k].mh; sk.pq += K[k].pq; sk.ph += K[k].ph; });
    var rugiRusak = (R['Barang rusak'] || {}).h || 0;
    return { T: T, R: R, urutKel: urutKel, rt: rt, lain: lain, K: K, awal: awal, sk: sk, rugiRusak: rugiRusak, rugi: rugiRusak + Math.abs(sk.mh) };
  }
  function barangTampil(d) {
    var q = S.cari.trim().toLowerCase();
    var L = (d.barang || []).filter(function (b) { return !q || (b.k + ' ' + b.n).toLowerCase().indexOf(q) !== -1; });
    return L;
  }

  // ---------- tampilan ----------
  function gambar() {
    var el = S.el; if (!el) return;
    if (!document.getElementById('bkCss')) { var st = document.createElement('style'); st.id = 'bkCss'; st.textContent = CSS; document.head.appendChild(st); }
    var h = '<div class="bk"><div class="seg">' + FORM.map(function (f, i) {
      return '<button type="button"' + (i === 0 ? ' class="on"' : ' disabled title="Menyusul di tahap berikutnya"') + '>' + esc(f[1]) + (i === 0 ? '' : ' (menyusul)') + '</button>';
    }).join('') + '</div>';
    h += '<div class="alat"><label>Dari<input type="date" id="bkDari" value="' + esc(S.dari) + '"></label><label>Sampai<input type="date" id="bkSampai" value="' + esc(S.sampai) + '"></label>' +
      '<button type="button" class="tb pri" data-bk="muat">Tampilkan</button>' +
      '<button type="button" class="tb" data-bk="excel"' + (S.d && !S.sibuk ? '' : ' disabled') + '>' + (S.sibuk === 'excel' ? 'Menyiapkan...' : 'Unduh Excel') + '</button>' +
      '<button type="button" class="tb" data-bk="pdf"' + (S.d && !S.sibuk ? '' : ' disabled') + '>' + (S.sibuk === 'pdf' ? 'Menyiapkan...' : 'Unduh PDF') + '</button></div>';
    h += '<div class="cepat"><button type="button" data-bkc="bulan">Bulan ini</button><button type="button" data-bkc="lalu">Bulan lalu</button><button type="button" data-bkc="tiga">3 bulan terakhir</button><button type="button" data-bkc="tahun">Tahun ini</button></div>';
    if (S.pesan) h += '<div class="wr">' + esc(S.pesan) + '</div>';
    if (S.memuat) h += '<div class="kt">Menghitung laporan...</div>';
    else if (S.d) h += isi(S.d);
    el.innerHTML = h + '</div>';
  }

  function isi(d) {
    var H = hitung(d), T = H.T, laba = T.jv - T.jh, h = '';
    var mulai = d.data_mulai ? String(d.data_mulai).slice(0, 10) : '';
    if (mulai && String(d.dari) < mulai) h += '<div class="wr"><b>Data baru ada sejak ' + esc(tgl(mulai)) + '.</b>Sebelum tanggal itu penjualan dan stok belum dicatat di sistem, jadi periode sebelumnya kosong.</div>';
    h += '<div class="kpi">' +
      '<div><small>Barang masuk dari Gudang Utama</small><b>' + angka(T.mq) + ' pcs</b><span>Nilai HPP ' + rp(T.mh) + '</span></div>' +
      '<div><small>Barang keluar terjual</small><b>' + angka(T.jq) + ' pcs</b><span>Nilai jual ' + rp(T.jv) + '</span></div>' +
      '<div><small>HPP barang terjual</small><b>' + rp(T.jh) + '</b><span>Laba kotor ' + rp(laba) + ' (' + persen(laba, T.jv) + ')</span></div>' +
      '<div><small>Retur &amp; refund disetujui</small><b>' + angka(H.rt.q) + ' pcs</b><span>Uang dikembalikan ' + rp(H.rt.v) + '</span></div>' +
      '<div class="rugi"><small>Kerugian barang (nilai HPP)</small><b>' + rp(H.rugi) + '</b><span>Retur rusak ' + rp(H.rugiRusak) + ' + selisih kurang ' + rp(Math.abs(H.sk.mh)) + '</span></div></div>';

    // per bulan
    h += '<div class="kt"><h3>Per bulan</h3><p class="ket">Barang keluar dihitung dari pesanan toko Official yang sudah dikirim (tidak termasuk batal), dikurangi jumlah retur di file pesanan.</p><div class="gs"><table>' +
      '<tr><th>Bulan</th><th class="r">Masuk (pcs)</th><th class="r">Nilai HPP masuk</th><th class="r">Terjual (pcs)</th><th class="r">Nilai jual</th><th class="r">HPP terjual</th><th class="r">Laba kotor</th></tr>' +
      (d.bulan || []).map(function (b) {
        return '<tr><td>' + esc(nmBulan(b.b)) + '</td><td class="r">' + nol(b.mq) + '</td><td class="r">' + rpNol(b.mh) + '</td><td class="r">' + nol(b.jq) + '</td><td class="r">' + rpNol(b.jv) + '</td><td class="r">' + rpNol(b.jh) + '</td><td class="r">' + rpNol(n0(b.jv) - n0(b.jh)) + '</td></tr>';
      }).join('') +
      '<tr class="tot"><td>Total</td><td class="r">' + nol(T.mq) + '</td><td class="r">' + rpNol(T.mh) + '</td><td class="r">' + nol(T.jq) + '</td><td class="r">' + rpNol(T.jv) + '</td><td class="r">' + rpNol(T.jh) + '</td><td class="r">' + rpNol(laba) + '</td></tr></table></div></div>';

    // per marketplace
    h += '<div class="kt"><h3>Barang keluar per marketplace</h3><div class="gs"><table><tr><th>Marketplace</th><th class="r">Terjual (pcs)</th><th class="r">Nilai jual</th><th class="r">HPP</th><th class="r">Laba kotor</th></tr>' +
      (d.saluran || []).map(function (s) {
        return '<tr><td>' + esc(s.pf) + '</td><td class="r">' + nol(s.q) + '</td><td class="r">' + rpNol(s.v) + '</td><td class="r">' + rpNol(s.h) + '</td><td class="r">' + rpNol(n0(s.v) - n0(s.h)) + '</td></tr>';
      }).join('') + '</table></div></div>';

    // per barang
    var L = barangTampil(d), tampil = S.semua || S.cari ? L : L.slice(0, 25);
    h += '<div class="kt"><h3>Per barang</h3><p class="ket">HPP dan harga jual memakai angka master saat ini. Nilai jual = harga setelah diskon di marketplace.</p>' +
      '<input class="cr" id="bkCari" placeholder="Cari kode atau nama barang" value="' + esc(S.cari) + '">' +
      '<div class="gs"><table><tr><th>Barang</th><th class="r">Harga jual</th><th class="r">HPP</th><th class="r">Masuk</th><th class="r">Terjual</th><th class="r">Nilai jual</th><th class="r">HPP terjual</th><th class="r">Laba kotor</th><th class="r">Retur</th><th class="r">Selisih stok</th></tr>' +
      tampil.map(function (b) {
        var hj = n0(b.jq) * n0(b.hp), sel = n0(b.sp) + n0(b.sm);
        return '<tr><td><b>' + esc(b.k) + '</b><small>' + esc(b.n) + '</small></td><td class="r">' + rpNol(b.hj) + '</td><td class="r">' + (n0(b.hp) ? rp(b.hp) : '<span class="min">belum ada</span>') + '</td><td class="r">' + nol(b.mq) + '</td><td class="r">' + nol(b.jq) + '</td><td class="r">' + rpNol(b.jv) + '</td><td class="r">' + rpNol(hj) + '</td><td class="r">' + (n0(b.hp) ? rpNol(n0(b.jv) - hj) : '') + '</td><td class="r">' + nol(b.rq) + '</td><td class="r' + (sel < 0 ? ' min' : sel > 0 ? ' plus' : '') + '">' + (sel ? (sel > 0 ? '+' : '') + angka(sel) : '') + '</td></tr>';
      }).join('') + '</table></div>' +
      (!S.cari && L.length > 25 ? '<p style="margin:10px 0 0"><button type="button" class="lk" data-bk="semua">' + (S.semua ? 'Tampilkan 25 teratas saja' : 'Tampilkan semua ' + L.length + ' barang') + '</button></p>' : '') + '</div>';

    // retur
    h += '<div class="kt"><h3>Retur &amp; refund marketplace</h3><p class="ket">Dikelompokkan dari alasan pembeli di marketplace, bukan dari pemeriksaan fisik barang. Kondisi barang yang kembali belum dicatat di sistem.</p><div class="gs"><table>' +
      '<tr><th>Kelompok (yang disetujui)</th><th class="r">Barang</th><th class="r">Uang dikembalikan</th><th class="r">Nilai HPP</th></tr>' +
      H.urutKel.concat(Object.keys(H.R).filter(function (k) { return H.urutKel.indexOf(k) === -1; })).map(function (k) {
        var x = H.R[k];
        return '<tr><td>' + esc(k) + (x.tk ? '<small>' + angka(x.tk) + ' pcs belum bisa dinilai HPP-nya (produk tidak dikenali)</small>' : '') + '</td><td class="r">' + nol(x.q) + '</td><td class="r">' + rpNol(x.v) + '</td><td class="r">' + rpNol(x.h) + '</td></tr>';
      }).join('') +
      '<tr class="tot"><td>Total disetujui</td><td class="r">' + nol(H.rt.q) + '</td><td class="r">' + rpNol(H.rt.v) + '</td><td class="r">' + rpNol(H.rt.h) + '</td></tr></table></div>' +
      '<p class="ket" style="margin:10px 0 0">Di luar itu: ' + angka(H.lain.tolak) + ' pengajuan ditolak atau dibatalkan, ' + angka(H.lain.proses) + ' masih diproses. ' +
      '<button type="button" class="lk" data-bk="retur">' + (S.bukaRetur ? 'Sembunyikan rincian' : 'Lihat rincian per retur') + '</button></p>';
    if (S.bukaRetur) h += '<div class="gs" style="margin-top:8px"><table><tr><th>Tanggal</th><th>Marketplace</th><th>Barang</th><th>Alasan</th><th>Status</th><th class="r">Jml</th><th class="r">Refund</th><th class="r">HPP</th></tr>' +
      (d.retur || []).map(function (r) {
        return '<tr><td>' + esc(tgl(r.t)) + '</td><td>' + esc(r.pf) + '<small>' + esc(r.no) + '</small></td><td>' + esc(r.k || '') + '<small>' + esc(String(r.n || '').slice(0, 60)) + '</small></td><td>' + esc(r.al) + '<small>' + esc(r.kel) + '</small></td><td>' + esc(r.st) + '</td><td class="r">' + nol(r.q) + '</td><td class="r">' + rpNol(r.v) + '</td><td class="r">' + rpNol(n0(r.q) * n0(r.hp)) + '</td></tr>';
      }).join('') + '</table></div>';
    h += '</div>';

    // selisih stok
    var kat = Object.keys(H.K);
    h += '<div class="kt"><h3>Selisih hitung stok &amp; penyesuaian</h3><p class="ket">Penyesuaian stok Kantor Packing yang sudah disetujui, dinilai dengan HPP. Selisih kurang dihitung sebagai kerugian barang.</p>';
    if (kat.length) {
      h += '<div class="gs"><table><tr><th>Alasan</th><th class="r">Baris</th><th class="r">Lebih (pcs)</th><th class="r">Nilai lebih</th><th class="r">Kurang (pcs)</th><th class="r">Nilai kurang</th></tr>' +
        kat.map(function (k) { var x = H.K[k]; return '<tr><td>' + esc(k) + '</td><td class="r">' + nol(x.n) + '</td><td class="r plus">' + nol(x.pq) + '</td><td class="r">' + rpNol(x.ph) + '</td><td class="r min">' + nol(x.mq) + '</td><td class="r">' + rpNol(x.mh) + '</td></tr>'; }).join('') + '</table></div>' +
        '<p style="margin:10px 0 0"><button type="button" class="lk" data-bk="ses">' + (S.bukaSes ? 'Sembunyikan rincian' : 'Lihat rincian per barang') + '</button></p>';
      if (S.bukaSes) h += '<div class="gs" style="margin-top:8px"><table><tr><th>Tanggal</th><th>Barang</th><th>Alasan</th><th class="r">Selisih</th><th class="r">Nilai HPP</th></tr>' +
        (d.sesuai || []).filter(function (s) { return s.kat !== 'Penetapan stok awal'; }).map(function (s) {
          return '<tr><td>' + esc(tgl(s.t)) + '</td><td><b>' + esc(s.k) + '</b>' + (s.w ? ' ' + esc(s.w) : '') + '<small>' + esc(s.n) + '</small></td><td>' + esc(s.kat) + '<small>' + esc(s.al) + '</small></td><td class="r ' + (n0(s.sel) < 0 ? 'min' : 'plus') + '">' + (n0(s.sel) > 0 ? '+' : '') + angka(s.sel) + '</td><td class="r">' + rp(n0(s.sel) * n0(s.hp)) + '</td></tr>';
        }).join('') + '</table></div>';
    } else h += '<p class="ket" style="margin:0">Tidak ada penyesuaian stok pada periode ini.</p>';
    if (H.awal.n) h += '<p class="ket" style="margin:10px 0 0">Tidak dihitung sebagai rugi: ' + angka(H.awal.n) + ' baris penetapan stok awal 31 Oktober 2026 (hitung fisik pertama saat sistem mulai dipakai).</p>';
    h += '</div>';

    // catatan keterbatasan
    var cat = [];
    if (T.tq) cat.push(angka(T.tq) + ' pcs terjual senilai ' + rp(T.tv) + ' belum punya HPP atau belum dipadankan ke kode barang, jadi HPP dan laba kotor di atas belum memuatnya.');
    cat.push('Belum ada penyesuaian Kantor Packing yang dicatat dengan alasan "Barang rusak" atau "Barang hilang". Kerugian di sini berasal dari selisih kurang saat hitung stok dan retur yang alasannya menandakan rusak.');
    cat.push('Laba kotor = nilai jual dikurangi HPP. Belum dikurangi potongan marketplace, iklan, ongkir, dan biaya lain.');
    cat.push('HPP memakai angka master per ' + tgl(String(d.hpp_per || '').slice(0, 10)) + ', bukan HPP pada saat barang terjual.');
    h += '<div class="wr"><b>Yang perlu diketahui saat membaca laporan ini</b>' + cat.map(function (c) { return '&bull; ' + esc(c); }).join('<br>') + '</div>';
    if ((d.tanpa || []).length) h += '<div class="kt"><h3>Produk terjual yang belum punya HPP</h3><div class="gs"><table><tr><th>Produk di marketplace</th><th>Variasi</th><th class="r">Terjual</th><th class="r">Nilai jual</th></tr>' +
      d.tanpa.map(function (t) { return '<tr><td>' + esc(t.n) + (t.k ? '<small>kode ' + esc(t.k) + ', HPP belum diisi</small>' : '<small>belum dipadankan ke kode barang</small>') + '</td><td>' + esc(t.vr) + '</td><td class="r">' + nol(t.q) + '</td><td class="r">' + rpNol(t.v) + '</td></tr>'; }).join('') + '</table></div></div>';
    return h;
  }

  // ---------- muat ----------
  async function muat() {
    var a = document.getElementById('bkDari'), b = document.getElementById('bkSampai');
    if (a && a.value) S.dari = a.value; if (b && b.value) S.sampai = b.value;
    if (S.sampai < S.dari) { S.pesan = 'Tanggal "Sampai" lebih awal dari "Dari".'; gambar(); return; }
    S.memuat = true; S.pesan = ''; gambar();
    try {
      var r = await S.sb.rpc('buku_kp', { p_dari: S.dari, p_sampai: S.sampai });
      if (r.error) throw new Error(r.error.message);
      if (!r.data || !r.data.ok) { S.d = null; S.pesan = (r.data && r.data.pesan) || 'Laporan gagal dimuat.'; }
      else S.d = r.data;
    } catch (e) { S.d = null; S.pesan = 'Laporan gagal dimuat: ' + e.message + '. Coba tekan Tampilkan sekali lagi.'; }
    S.memuat = false; gambar();
  }
  function cepat(k) {
    var h = hariIni(), y = Number(h.slice(0, 4)), m = Number(h.slice(5, 7));
    var bln = function (yy, mm) { while (mm < 1) { mm += 12; yy--; } return yy + '-' + ('0' + mm).slice(-2); };
    if (k === 'bulan') { S.dari = bln(y, m) + '-01'; S.sampai = h; }
    else if (k === 'lalu') { S.dari = bln(y, m - 1) + '-01'; S.sampai = akhirBulan(bln(y, m - 1)); }
    else if (k === 'tiga') { S.dari = bln(y, m - 2) + '-01'; S.sampai = h; }
    else { S.dari = y + '-01-01'; S.sampai = h; }
    gambar(); muat();
  }

  // ---------- unduh ----------
  function muatSkrip(urls) {
    return new Promise(function (ok, gagal) {
      var i = 0;
      (function coba() {
        if (i >= urls.length) return gagal(new Error('Pustaka unduhan gagal dimuat. Periksa internet lalu coba lagi.'));
        var s = document.createElement('script'); s.src = urls[i++]; s.onload = function () { ok(); }; s.onerror = coba; document.head.appendChild(s);
      })();
    });
  }
  function unduhBlob(blob, nama) {
    var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = nama; document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
  }
  function namaFile(ext) { return 'Pembukuan Kantor Packing ' + S.d.dari + ' sd ' + S.d.sampai + '.' + ext; }
  function periodeTeks() { return 'Periode ' + tgl(S.d.dari) + ' s/d ' + tgl(S.d.sampai) + ' - dibuat ' + tgl(hariIni()); }

  async function excel() {
    var d = S.d, H = hitung(d), T = H.T;
    if (!window.ExcelJS) await muatSkrip(['https://cdnjs.cloudflare.com/ajax/libs/exceljs/4.4.0/exceljs.min.js', 'https://cdn.jsdelivr.net/npm/exceljs@4.4.0/dist/exceljs.min.js']);
    var wb = new ExcelJS.Workbook(), NAVY = 'FF0C1F40', FMT = '#,##0;-#,##0;';
    wb.creator = 'manajemen Moscow Supplies'; wb.created = new Date();
    var judul = function (ws, teks, lebar) {
      ws.addRow([PT]).font = { bold: true, size: 12 }; ws.addRow([teks]).font = { bold: true, size: 11 };
      ws.addRow([periodeTeks()]).font = { color: { argb: 'FF6B7380' }, size: 9 }; ws.addRow([]);
      ws.columns = lebar.map(function (w) { return { width: w }; });
    };
    var kepala = function (ws, isiK) {
      var r = ws.addRow(isiK); r.height = 30;
      r.eachCell(function (c) { c.font = { bold: true, color: { argb: 'FFFFFFFF' } }; c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: NAVY } }; c.alignment = { vertical: 'middle', wrapText: true }; });
      ws.views = [{ state: 'frozen', ySplit: r.number }];
    };
    var fmtKol = function (ws, kol) { kol.forEach(function (i) { ws.getColumn(i).numFmt = FMT; }); };
    var tebal = function (r) { r.font = { bold: true }; };

    var s1 = wb.addWorksheet('Ringkasan');
    judul(s1, 'Pembukuan Kantor Packing & retur', [44, 16, 20, 20, 20, 20, 20]);
    [['Barang masuk dari Gudang Utama (pcs)', T.mq], ['Nilai HPP barang masuk', Math.round(T.mh)], ['Barang keluar terjual (pcs)', T.jq], ['Nilai jual', Math.round(T.jv)],
      ['HPP barang terjual', Math.round(T.jh)], ['Laba kotor', Math.round(T.jv - T.jh)], ['Retur & refund disetujui (pcs)', H.rt.q], ['Uang dikembalikan ke pembeli', Math.round(H.rt.v)],
      ['Kerugian barang: retur rusak (HPP)', Math.round(H.rugiRusak)], ['Kerugian barang: selisih kurang hitung stok (HPP)', Math.round(Math.abs(H.sk.mh))], ['Total kerugian barang (HPP)', Math.round(H.rugi)]]
      .forEach(function (x, i) { var r = s1.addRow(x); if (i === 5 || i === 10) tebal(r); });
    s1.getColumn(2).numFmt = FMT;
    s1.addRow([]);
    kepala(s1, ['Bulan', 'Masuk (pcs)', 'Nilai HPP masuk', 'Terjual (pcs)', 'Nilai jual', 'HPP terjual', 'Laba kotor']);
    (d.bulan || []).forEach(function (b) { s1.addRow([nmBulan(b.b), n0(b.mq), n0(b.mh), n0(b.jq), n0(b.jv), n0(b.jh), n0(b.jv) - n0(b.jh)]); });
    tebal(s1.addRow(['Total', T.mq, T.mh, T.jq, T.jv, T.jh, T.jv - T.jh]));
    s1.views = [];
    fmtKol(s1, [3, 4, 5, 6, 7]);
    s1.addRow([]);
    s1.addRow(['Catatan: barang keluar = pesanan toko Official yang sudah dikirim (tidak termasuk batal). HPP memakai angka master per ' + tgl(String(d.hpp_per || '').slice(0, 10)) + '.']).font = { italic: true, size: 9, color: { argb: 'FF6B7380' } };
    if (T.tq) s1.addRow([angka(T.tq) + ' pcs terjual senilai ' + rp(T.tv) + ' belum punya HPP; belum termasuk di HPP dan laba kotor.']).font = { italic: true, size: 9, color: { argb: 'FF6B7380' } };
    s1.addRow(['Retur dikelompokkan dari alasan pembeli di marketplace, bukan pemeriksaan fisik. Belum ada penyesuaian yang dicatat dengan alasan rusak atau hilang.']).font = { italic: true, size: 9, color: { argb: 'FF6B7380' } };

    var s2 = wb.addWorksheet('Per marketplace');
    judul(s2, 'Barang keluar per marketplace', [22, 16, 20, 20, 20]);
    kepala(s2, ['Marketplace', 'Terjual (pcs)', 'Nilai jual', 'HPP', 'Laba kotor']);
    (d.saluran || []).forEach(function (s) { s2.addRow([s.pf, n0(s.q), n0(s.v), n0(s.h), n0(s.v) - n0(s.h)]); });
    fmtKol(s2, [2, 3, 4, 5]);

    var s3 = wb.addWorksheet('Per barang');
    judul(s3, 'Barang masuk, keluar, retur, dan selisih per barang', [11, 40, 14, 12, 12, 12, 18, 18, 18, 10, 12, 12]);
    kepala(s3, ['Kode', 'Nama barang', 'Harga jual', 'HPP', 'Masuk (pcs)', 'Terjual (pcs)', 'Nilai jual', 'HPP terjual', 'Laba kotor', 'Retur (pcs)', 'Selisih lebih', 'Selisih kurang']);
    (d.barang || []).forEach(function (b) { var hj = n0(b.jq) * n0(b.hp); s3.addRow([b.k, b.n, n0(b.hj), n0(b.hp), n0(b.mq), n0(b.jq), n0(b.jv), hj, n0(b.hp) ? n0(b.jv) - hj : 0, n0(b.rq), n0(b.sp), n0(b.sm)]); });
    fmtKol(s3, [3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);

    var s4 = wb.addWorksheet('Retur & refund');
    judul(s4, 'Retur dan refund marketplace', [13, 12, 20, 20, 11, 44, 26, 34, 20, 8, 16, 16]);
    kepala(s4, ['Tanggal', 'Marketplace', 'No retur', 'No pesanan', 'Kode', 'Produk', 'Alasan pembeli', 'Kelompok', 'Status', 'Jml', 'Uang dikembalikan', 'Nilai HPP']);
    (d.retur || []).forEach(function (r) { s4.addRow([r.t, r.pf, r.no, r.psn, r.k || '', r.n, r.al, r.kel, r.st, n0(r.q), n0(r.v), n0(r.q) * n0(r.hp)]); });
    fmtKol(s4, [10, 11, 12]);

    var s5 = wb.addWorksheet('Selisih stok');
    judul(s5, 'Penyesuaian stok Kantor Packing yang disetujui', [13, 11, 36, 16, 24, 40, 10, 14, 16]);
    kepala(s5, ['Tanggal', 'Kode', 'Nama barang', 'Warna', 'Kelompok alasan', 'Alasan', 'Selisih', 'HPP', 'Nilai HPP']);
    (d.sesuai || []).forEach(function (s) { s5.addRow([s.t, s.k, s.n, s.w, s.kat, s.al, n0(s.sel), n0(s.hp), n0(s.sel) * n0(s.hp)]); });
    fmtKol(s5, [7, 8, 9]);

    if ((d.tanpa || []).length) {
      var s6 = wb.addWorksheet('Belum ada HPP');
      judul(s6, 'Produk terjual yang belum punya HPP atau padanan', [60, 34, 12, 12, 18]);
      kepala(s6, ['Produk di marketplace', 'Variasi', 'Kode', 'Terjual (pcs)', 'Nilai jual']);
      d.tanpa.forEach(function (t) { s6.addRow([t.n, t.vr, t.k || '', n0(t.q), n0(t.v)]); });
      fmtKol(s6, [4, 5]);
    }
    var buf = await wb.xlsx.writeBuffer();
    unduhBlob(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), namaFile('xlsx'));
  }

  async function pdf() {
    var d = S.d, H = hitung(d), T = H.T;
    if (!(window.jspdf && window.jspdf.jsPDF)) await muatSkrip(['https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js', 'https://cdn.jsdelivr.net/npm/jspdf@2.5.1/dist/jspdf.umd.min.js']);
    if (!(window.jspdf.jsPDF.API && window.jspdf.jsPDF.API.autoTable))
      await muatSkrip(['https://cdnjs.cloudflare.com/ajax/libs/jspdf-autotable/3.8.2/jspdf.plugin.autotable.min.js', 'https://cdn.jsdelivr.net/npm/jspdf-autotable@3.8.2/dist/jspdf.plugin.autotable.min.js']);
    var doc = new window.jspdf.jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' }), NAVY = [12, 31, 64];
    doc.setFont('helvetica', 'bold'); doc.setFontSize(14); doc.text('Pembukuan Kantor Packing & retur', 14, 14);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.setTextColor(107, 115, 128); doc.text(PT + ' - ' + periodeTeks(), 14, 19); doc.setTextColor(0);
    var gaya = { styles: { fontSize: 8.5, cellPadding: 1.6 }, headStyles: { fillColor: NAVY, textColor: 255 }, margin: { left: 14, right: 14 } };
    var kanan = function (cols) { var o = {}; cols.forEach(function (c) { o[c] = { halign: 'right' }; }); return o; };
    doc.autoTable(Object.assign({}, gaya, { startY: 24, tableWidth: 150, head: [['Ringkasan', 'Jumlah']], columnStyles: kanan([1]),
      body: [['Barang masuk dari Gudang Utama', angka(T.mq) + ' pcs (HPP ' + rp(T.mh) + ')'], ['Barang keluar terjual', angka(T.jq) + ' pcs'], ['Nilai jual', rp(T.jv)], ['HPP barang terjual', rp(T.jh)],
        ['Laba kotor', rp(T.jv - T.jh) + ' (' + persen(T.jv - T.jh, T.jv) + ')'], ['Retur & refund disetujui', angka(H.rt.q) + ' pcs, ' + rp(H.rt.v)],
        ['Kerugian barang (HPP)', rp(H.rugi) + ' = retur rusak ' + rp(H.rugiRusak) + ' + selisih kurang ' + rp(Math.abs(H.sk.mh))]] }));
    doc.autoTable(Object.assign({}, gaya, { startY: doc.lastAutoTable.finalY + 6, head: [['Bulan', 'Masuk (pcs)', 'Nilai HPP masuk', 'Terjual (pcs)', 'Nilai jual', 'HPP terjual', 'Laba kotor']], columnStyles: kanan([1, 2, 3, 4, 5, 6]),
      body: (d.bulan || []).map(function (b) { return [nmBulan(b.b), nol(b.mq), rpNol(b.mh), nol(b.jq), rpNol(b.jv), rpNol(b.jh), rpNol(n0(b.jv) - n0(b.jh))]; })
        .concat([['Total', nol(T.mq), rpNol(T.mh), nol(T.jq), rpNol(T.jv), rpNol(T.jh), rpNol(T.jv - T.jh)]]),
      didParseCell: function (c) { if (c.section === 'body' && c.row.index === (d.bulan || []).length) c.cell.styles.fontStyle = 'bold'; } }));
    doc.autoTable(Object.assign({}, gaya, { startY: doc.lastAutoTable.finalY + 6, tableWidth: 200, head: [['Retur & refund disetujui', 'Barang', 'Uang dikembalikan', 'Nilai HPP']], columnStyles: kanan([1, 2, 3]),
      body: Object.keys(H.R).map(function (k) { var x = H.R[k]; return [k, nol(x.q), rpNol(x.v), rpNol(x.h)]; }) }));
    doc.setFontSize(8); doc.setTextColor(107, 115, 128);
    var y = doc.lastAutoTable.finalY + 6;
    ['Barang keluar = pesanan toko Official yang sudah dikirim (tidak termasuk batal). HPP memakai angka master per ' + tgl(String(d.hpp_per || '').slice(0, 10)) + '.',
      'Retur dikelompokkan dari alasan pembeli di marketplace, bukan pemeriksaan fisik. Belum ada penyesuaian yang dicatat dengan alasan rusak atau hilang.',
      T.tq ? angka(T.tq) + ' pcs terjual senilai ' + rp(T.tv) + ' belum punya HPP; belum termasuk di HPP dan laba kotor.' : '']
      .filter(Boolean).forEach(function (t) { doc.text(t, 14, y); y += 4; });
    doc.setTextColor(0);
    doc.addPage(); doc.setFont('helvetica', 'bold'); doc.setFontSize(11); doc.text('Per barang', 14, 14);
    doc.autoTable(Object.assign({}, gaya, { startY: 18, head: [['Kode', 'Nama barang', 'Harga jual', 'HPP', 'Masuk', 'Terjual', 'Nilai jual', 'HPP terjual', 'Laba kotor', 'Retur', 'Selisih stok']], columnStyles: kanan([2, 3, 4, 5, 6, 7, 8, 9, 10]),
      body: (d.barang || []).map(function (b) { var hj = n0(b.jq) * n0(b.hp), sel = n0(b.sp) + n0(b.sm); return [b.k, b.n, rpNol(b.hj), rpNol(b.hp), nol(b.mq), nol(b.jq), rpNol(b.jv), rpNol(hj), n0(b.hp) ? rpNol(n0(b.jv) - hj) : '', nol(b.rq), sel ? angka(sel) : '']; }) }));
    doc.save(namaFile('pdf'));
  }
  async function unduh(jenis) {
    if (!S.d || S.sibuk) return;
    S.sibuk = jenis; S.pesan = ''; gambar();
    try { if (jenis === 'excel') await excel(); else await pdf(); }
    catch (e) { S.pesan = 'Unduhan gagal: ' + e.message; }
    S.sibuk = ''; gambar();
  }

  function pasang(el) {
    if (el.__bk) return; el.__bk = true;
    el.addEventListener('click', function (e) {
      var c = e.target.closest('[data-bkc]'); if (c) { cepat(c.getAttribute('data-bkc')); return; }
      var b = e.target.closest('[data-bk]'); if (!b || b.disabled) return;
      var a = b.getAttribute('data-bk');
      if (a === 'muat') muat(); else if (a === 'excel' || a === 'pdf') unduh(a);
      else if (a === 'semua') { S.semua = !S.semua; gambar(); } else if (a === 'retur') { S.bukaRetur = !S.bukaRetur; gambar(); } else if (a === 'ses') { S.bukaSes = !S.bukaSes; gambar(); }
    });
    el.addEventListener('input', function (e) {
      if (e.target.id !== 'bkCari') return;
      S.cari = e.target.value; var pos = e.target.selectionStart; gambar();
      var c = document.getElementById('bkCari'); if (c) { c.focus(); try { c.setSelectionRange(pos, pos); } catch (x) { } }
    });
  }
  window.Buku = {
    hitung: hitung,
    gambar: function (el, opsi) {
      S.el = el; S.sb = opsi.sb; pasang(el);
      if (!S.dari) { var h = hariIni(); S.dari = h.slice(0, 4) + '-01-01'; S.sampai = h; }
      gambar(); if (!S.d && !S.memuat) muat();
    }
  };
})();
