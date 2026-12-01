/* =====================================================================
   PROFIT BULANAN (Kendali Bisnis › Profit bulanan) — 1 Des 2026, SQL 249
   Ringkasan singkat untuk Mike dan Junior: omzet, biaya, profit bersih per bulan, plus catatan.
   Angka = laba bersih sebelum pajak dari laporan konsultan (laporan.js), disimpan tiap laporan dibuka manajemen.
   ===================================================================== */
(function () {
  var BLN = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function rp(n) { n = Math.round(Number(n) || 0); return (n < 0 ? '−' : '') + 'Rp ' + Math.abs(n).toLocaleString('id-ID'); }
  function jt(n) { var v = Math.round((Number(n) || 0) / 1e5) / 10; return (v < 0 ? '−' : '') + Math.abs(v).toLocaleString('id-ID', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + ' jt'; }
  function pr(a, b) { return b ? (Math.round(a / b * 1000) / 10).toLocaleString('id-ID') + '%' : '–'; }
  function nmBln(b) { var p = String(b).split('-'); return (BLN[Number(p[1]) - 1] || b) + ' ' + p[0]; }
  function biaya(d) { return (Number(d.potongan) || 0) + (Number(d.hpp) || 0) + (Number(d.gaji) || 0) + (Number(d.operasional) || 0); }
  var CSS = '.pf{max-width:760px;margin:0 auto}.pf .kt{background:#fff;border:1px solid #e3e7ee;border-radius:14px;padding:14px 16px;margin-bottom:12px}' +
    '.pf h3{margin:0 0 4px;font-size:16px}.pf .sb{font-size:13px;color:#5b6777;margin:0}.pf .nav{display:flex;align-items:center;gap:8px;justify-content:space-between;margin-bottom:10px}' +
    '.pf .nav b{font-size:18px}.pf .nav button{border:1px solid #cfd8e3;background:#fff;border-radius:9px;padding:6px 12px;font:inherit;cursor:pointer}.pf .nav button[disabled]{opacity:.35}' +
    '.pf .tiga{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}.pf .tiga div{background:#f5f7fa;border-radius:12px;padding:10px 12px}' +
    '.pf .tiga span{display:block;font-size:12.5px;color:#5b6777}.pf .tiga b{display:block;font-size:20px;margin-top:2px;font-variant-numeric:tabular-nums}' +
    '.pf .tiga .lb{background:#0C1F40;color:#fff}.pf .tiga .lb span{color:#c9d4e6}.pf .tiga .mn b{color:#B42318}.pf .tiga .lb.mn{background:#B42318}.pf .tiga .lb.mn b{color:#fff}' +
    '.pf .tiga small{display:block;font-size:12px;margin-top:2px}.pf .st{display:inline-block;font-size:12px;font-weight:700;border-radius:20px;padding:2px 10px;margin-left:6px}' +
    '.pf .st.ok{background:#e6f4ea;color:#14532d}.pf .st.w{background:#fff4d6;color:#7a5200}.pf .rw{display:flex;justify-content:space-between;gap:10px;padding:7px 0;border-top:1px solid #eef1f5;font-size:14px}' +
    '.pf .rw:first-child{border-top:0}.pf .rw span:last-child{font-variant-numeric:tabular-nums;white-space:nowrap}.pf .rw.tot{font-weight:800;border-top:2px solid #0C1F40}' +
    '.pf .ms{padding:9px 11px;border-radius:9px;font-size:13.5px;margin-top:8px}.pf .ms.w{background:#fff4d6;color:#7a5200}.pf .ms.ok{background:#e6f4ea;color:#14532d}.pf .ms.bad{background:#fde8e6;color:#a12b1f}' +
    '.pf textarea{width:100%;box-sizing:border-box;border:1px solid #cfd8e3;border-radius:9px;padding:9px 10px;font:inherit;font-size:14.5px;margin-top:6px}' +
    '.pf .bt{margin-top:8px;padding:9px 16px;border:0;border-radius:10px;background:#1a78a0;color:#fff;font:inherit;font-weight:700;cursor:pointer}.pf .bt[disabled]{opacity:.6}' +
    '.pf table{width:100%;border-collapse:collapse;font-size:13.5px}.pf th{text-align:left;font-size:12px;color:#5b6777;padding:6px 4px;border-bottom:1px solid #e3e7ee}' +
    '.pf td{padding:8px 4px;border-bottom:1px solid #eef1f5;font-variant-numeric:tabular-nums}.pf td.r,.pf th.r{text-align:right}.pf tr.pil td{background:#eef6fb}.pf tr[data-i]{cursor:pointer}' +
    '@media (max-width:520px){.pf .tiga{grid-template-columns:1fr}.pf .hp{display:none}}';
  var S = { rows: [], i: 0, pesan: null };

  async function muat(el, sb, opsi) {
    opsi = opsi || {};
    if (!document.getElementById('pfCss')) { var s = document.createElement('style'); s.id = 'pfCss'; s.textContent = CSS; document.head.appendChild(s); }
    el.innerHTML = '<div class="pf"><div class="kt">Memuat…</div></div>';
    var r = await sb.rpc('laporan_profit_baca');
    if (r.error || !r.data || !r.data.ok) { el.innerHTML = '<div class="pf"><div class="kt"><div class="ms bad">' + esc((r.data && r.data.pesan) || (r.error && r.error.message) || 'Gagal memuat.') + '</div></div></div>'; return; }
    S.rows = r.data.rows || [];
    // default: bulan terakhir yang sudah selesai (bukan bulan berjalan), kalau ada
    S.i = 0; for (var k = 0; k < S.rows.length; k++) { if (!(S.rows[k].data || {}).berjalan) { S.i = k; break; } }
    gambar(el, sb, opsi);
  }

  function gambar(el, sb, opsi) {
    var R = S.rows;
    if (!R.length) { el.innerHTML = '<div class="pf"><div class="kt"><h3>Profit bulanan</h3><p class="sb">Belum ada data. Angka muncul setelah manajemen Moscow Supplies membuka laporan bulanan di Master Data.</p></div></div>'; return; }
    var x = R[S.i], d = x.data || {}, b = biaya(d), lalu = R[S.i + 1] && !((R[S.i + 1].data || {}).berjalan) ? R[S.i + 1] : null;
    var st = x.final ? '<span class="st ok">Final ' + esc(x.final_waktu || '') + '</span>' : '<span class="st w">' + (d.berjalan ? 'Bulan berjalan' : 'Sementara') + '</span>';
    var banding = '';
    if (lalu) {
      var dl = Number(d.laba) - Number(lalu.data.laba || 0);
      banding = '<small>' + (dl >= 0 ? '▲ naik ' : '▼ turun ') + jt(Math.abs(dl)) + ' dari ' + esc(nmBln(lalu.bulan).split(' ')[0]) + '</small>';
    }
    var h = '<div class="pf"><div class="kt">' +
      '<div class="nav"><button type="button" id="pfLama"' + (S.i >= R.length - 1 ? ' disabled' : '') + '>‹</button><div style="text-align:center"><b>' + esc(nmBln(x.bulan)) + '</b>' + st + '</div>' +
      '<button type="button" id="pfBaru"' + (S.i <= 0 ? ' disabled' : '') + '>›</button></div>' +
      '<div class="tiga"><div><span>Omzet</span><b>' + jt(d.omzet) + '</b><small>' + rp(d.omzet) + '</small></div>' +
      '<div><span>Total biaya</span><b>' + jt(b) + '</b><small>' + rp(b) + '</small></div>' +
      '<div class="lb' + (d.laba < 0 ? ' mn' : '') + '"><span>Profit bersih</span><b>' + jt(d.laba) + '</b><small>' + (d.berjalan ? 'bulan belum selesai' : pr(d.laba, d.omzet) + ' dari omzet') + '</small>' + banding + '</div></div>';
    if (!x.final) {
      var k = d.kurang || [];
      h += '<div class="ms w">' + (d.berjalan ? 'Bulan masih berjalan, angka terus berubah.' : 'Angka sementara, belum ditutup buku.') + (k.length ? ' Belum lengkap: ' + k.map(esc).join(' ') : '') + '</div>';
    }
    h += '</div>';
    // rincian biaya
    var rw = function (n, v, kelas) { return '<div class="rw' + (kelas ? ' ' + kelas : '') + '"><span>' + n + '</span><span>' + rp(v) + '</span></div>'; };
    h += '<div class="kt"><h3>Dari omzet ke profit</h3>' +
      rw('Omzet (penjualan semua saluran)', d.omzet) +
      rw('− Potongan marketplace &amp; bagian toko consignment', -d.potongan) +
      rw('− Harga pokok barang yang terjual (HPP)', -d.hpp) +
      rw('− Gaji, BPJS &amp; bonus', -d.gaji) +
      rw('− Biaya operasional', -d.operasional) +
      (Number(d.lain) ? rw('+ Pendapatan lain', d.lain) : '') +
      rw('Profit bersih (sebelum pajak)', d.laba, 'tot') +
      (Number(d.beli) ? '<p class="sb" style="margin-top:8px">Belanja barang &amp; bahan bulan ini ' + rp(d.beli) + ' tidak dihitung sebagai biaya, karena masuk stok. Yang dihitung biaya hanya HPP barang yang sudah terjual.</p>' : '') +
      '</div>';
    // catatan
    h += '<div class="kt"><h3>Catatan ' + esc(nmBln(x.bulan)) + '</h3>' +
      (x.catatan ? '<p style="margin:4px 0;white-space:pre-wrap;font-size:14.5px">' + esc(x.catatan) + '</p><p class="sb">' + esc(x.catatan_oleh || '') + (x.catatan_waktu ? ' · ' + esc(x.catatan_waktu) : '') + '</p>' : '<p class="sb">Belum ada catatan.</p>') +
      '<textarea id="pfCat" rows="3" maxlength="1000" placeholder="mis. profit turun karena iklan naik; target bulan depan…">' + esc(x.catatan || '') + '</textarea>' +
      '<button type="button" class="bt" id="pfSimpan">Simpan catatan</button>' + (S.pesan ? '<div class="ms ' + S.pesan[0] + '">' + esc(S.pesan[1]) + '</div>' : '') + '</div>';
    // riwayat
    h += '<div class="kt"><h3>Riwayat per bulan</h3><table><thead><tr><th>Bulan</th><th class="r">Omzet</th><th class="r hp">Biaya</th><th class="r">Profit</th><th class="r hp">%</th></tr></thead><tbody>' +
      R.map(function (y, i) { var e = y.data || {};
        return '<tr data-i="' + i + '"' + (i === S.i ? ' class="pil"' : '') + '><td>' + esc(nmBln(y.bulan)) + (y.final ? ' ✓' : '') + (e.berjalan ? ' <small style="color:#7a5200">berjalan</small>' : '') + '</td><td class="r">' + jt(e.omzet) + '</td><td class="r hp">' + jt(biaya(e)) + '</td><td class="r"' + (e.laba < 0 ? ' style="color:#B42318"' : '') + '><b>' + jt(e.laba) + '</b></td><td class="r hp">' + (e.berjalan ? '–' : pr(e.laba, e.omzet)) + '</td></tr>'; }).join('') +
      '</tbody></table><p class="sb" style="margin-top:8px">✓ = sudah final (tutup buku). Profit bersih = laba bersih sebelum pajak, sama dengan laporan untuk konsultan pajak. Terakhir dihitung ' + esc(x.diperbarui || '') + '.</p></div></div>';
    el.innerHTML = h;
    var q = function (i) { return el.querySelector('#' + i); };
    q('pfLama').onclick = function () { if (S.i < R.length - 1) { S.i++; S.pesan = null; gambar(el, sb, opsi); } };
    q('pfBaru').onclick = function () { if (S.i > 0) { S.i--; S.pesan = null; gambar(el, sb, opsi); } };
    el.querySelectorAll('tr[data-i]').forEach(function (t) { t.onclick = function () { S.i = +t.getAttribute('data-i'); S.pesan = null; gambar(el, sb, opsi); window.scrollTo(0, 0); }; });
    var sibuk = false;
    q('pfSimpan').onclick = async function () {
      if (sibuk) return; sibuk = true; this.disabled = true;
      var r = await sb.rpc('laporan_profit_catatan', { p_bulan: x.bulan, p_catatan: q('pfCat').value, p_oleh: opsi.nama || '' });
      S.pesan = r.error ? ['bad', r.error.message] : [r.data && r.data.ok ? 'ok' : 'bad', (r.data && r.data.pesan) || 'Gagal.'];
      if (!r.error && r.data && r.data.ok) { x.catatan = q('pfCat').value.trim() || null; x.catatan_oleh = opsi.nama || ''; x.catatan_waktu = 'hari ini'; }
      gambar(el, sb, opsi);
    };
  }
  window.ProfitBulanan = { muat: muat };
})();
