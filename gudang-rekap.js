/* 17 Des 2026: Gudang Utama > Riwayat: unduh rekap barang keluar-masuk (Excel / PDF) per hari, bulan, atau rentang tanggal.
   Data dari gudang_log (dibaca langsung dari Supabase, hak baca: manajemen, kendali_bisnis, gudang, produksi, accounting).
   Panel digambar di dalam bingkai form (window.parent.__gdRekapPanel), tombol memanggil window.parent.__gdRekapUnduh. */
(function () {
  'use strict';
  var JALAN = false;
  function sb() { return window.Moscow && window.Moscow.sb; }
  function esc(s) { return String(s === null || s === undefined ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function dua(n) { return (n < 10 ? '0' : '') + n; }
  function hariIni() { var w = new Date(Date.now() + 8 * 3600e3); return w.getUTCFullYear() + '-' + dua(w.getUTCMonth() + 1) + '-' + dua(w.getUTCDate()); }
  function awalBulan() { return hariIni().slice(0, 8) + '01'; }
  function tglId(t) { var p = String(t || '').split('-'); return p.length === 3 ? p[2] + '/' + p[1] + '/' + p[0] : String(t || ''); }
  function angka(n) { return Number(n || 0).toLocaleString('id-ID'); }
  function labelJenis(j) { return j === 'Masuk Impor' ? 'Masuk pembelian' : (j === 'Masuk Produksi' ? 'Masuk produksi' : (j || '')); }

  function muatSkrip(srcs) {
    return new Promise(function (ok, gagal) {
      var i = 0;
      (function coba() {
        if (i >= srcs.length) { gagal(new Error('Pustaka unduhan gagal dimuat. Periksa internet lalu coba lagi.')); return; }
        var s = document.createElement('script'); s.src = srcs[i++]; s.onload = function () { ok(); }; s.onerror = function () { s.remove(); coba(); };
        document.head.appendChild(s);
      })();
    });
  }
  function unduhBlob(blob, nama) {
    var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = nama; document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
  }

  async function bacaData(dari, sampai) {
    var semua = [], i = 0, LANGKAH = 1000;
    for (;;) {
      var r = await sb().from('gudang_log')
        .select('id,tanggal,jenis,kode,nama_barang,warna,qty,qty_rusak,sumber_tujuan,pengisi,catatan,ref')
        .gte('tanggal', dari).lte('tanggal', sampai).order('tanggal').order('id').range(i, i + LANGKAH - 1);
      if (r.error) throw new Error('Data gudang gagal dibaca: ' + r.error.message);
      semua = semua.concat(r.data || []);
      if (!r.data || r.data.length < LANGKAH) break;
      i += LANGKAH;
      if (i > 50000) break;
    }
    return semua;
  }

  function olah(L) {
    var per = {}, urut = [], tujuan = {}, tot = { mp: 0, mb: 0, k: 0, rs: 0, n: L.length };
    L.forEach(function (x) {
      var k = String(x.kode || '').toUpperCase().trim(), w = String(x.warna || '').toUpperCase().trim(), q = Number(x.qty) || 0, key = k + '|' + w;
      if (!per[key]) { per[key] = { k: k, w: w, n: String(x.nama_barang || k).trim(), mp: 0, mb: 0, k2: 0 }; urut.push(key); }
      var p = per[key];
      if (x.jenis === 'Masuk Produksi') { p.mp += q; tot.mp += q; }
      else if (x.jenis === 'Masuk Impor') { p.mb += q; tot.mb += q; tot.rs += Number(x.qty_rusak) || 0; }
      else if (x.jenis === 'Keluar') {
        p.k2 += q; tot.k += q;
        var t = String(x.sumber_tujuan || '(tanpa tujuan)').trim();
        if (!tujuan[t]) tujuan[t] = { t: t, n: 0, q: 0 };
        tujuan[t].n++; tujuan[t].q += q;
      }
    });
    var barang = urut.map(function (key) { return per[key]; }).sort(function (a, b) { return a.k < b.k ? -1 : a.k > b.k ? 1 : (a.w < b.w ? -1 : 1); });
    var tj = Object.keys(tujuan).map(function (t) { return tujuan[t]; }).sort(function (a, b) { return b.q - a.q; });
    return { barang: barang, tujuan: tj, tot: tot };
  }

  async function excel(L, O, dari, sampai) {
    if (!window.ExcelJS) await muatSkrip(['https://cdnjs.cloudflare.com/ajax/libs/exceljs/4.4.0/exceljs.min.js', 'https://cdn.jsdelivr.net/npm/exceljs@4.4.0/dist/exceljs.min.js']);
    var wb = new ExcelJS.Workbook(), NAVY = 'FF1F3A5F';
    var judul = function (ws, teks, lebar) {
      ws.addRow(['PT. Toentoenan Langkah Elohim (Moscow Supplies)']).font = { bold: true, size: 12 };
      ws.addRow([teks]).font = { bold: true, size: 11 };
      ws.addRow(['Periode ' + tglId(dari) + ' s/d ' + tglId(sampai) + ' · dibuat ' + tglId(hariIni())]).font = { color: { argb: 'FF6B7380' }, size: 9 };
      ws.addRow([]);
      ws.columns = lebar.map(function (w) { return { width: w }; });
    };
    var kepala = function (ws, isi) {
      var r = ws.addRow(isi);
      r.eachCell(function (c) { c.font = { bold: true, color: { argb: 'FFFFFFFF' } }; c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: NAVY } }; c.alignment = { vertical: 'middle', wrapText: true }; });
      ws.views = [{ state: 'frozen', ySplit: r.number }];
    };
    var angkaKolom = function (ws, kol) { kol.forEach(function (i) { ws.getColumn(i).numFmt = '#,##0;-#,##0;-'; }); };

    var s1 = wb.addWorksheet('Ringkasan per barang');
    judul(s1, 'Rekap barang keluar-masuk Gudang Utama', [12, 40, 16, 14, 14, 13, 12, 13]);
    kepala(s1, ['Kode', 'Nama barang', 'Warna', 'Masuk produksi', 'Masuk pembelian', 'Total masuk', 'Keluar', 'Masuk - keluar']);
    O.barang.forEach(function (b) { s1.addRow([b.k, b.n, b.w, b.mp, b.mb, b.mp + b.mb, b.k2, b.mp + b.mb - b.k2]); });
    var rt = s1.addRow(['', 'Total', '', O.tot.mp, O.tot.mb, O.tot.mp + O.tot.mb, O.tot.k, O.tot.mp + O.tot.mb - O.tot.k]);
    rt.font = { bold: true };
    angkaKolom(s1, [4, 5, 6, 7, 8]);
    s1.addRow([]);
    s1.addRow(['', 'Masuk pembelian = barang datang dari supplier impor maupun lokal. Barang rusak saat diterima: ' + angka(O.tot.rs) + ' pcs (dicatat terpisah).']).font = { italic: true, size: 9, color: { argb: 'FF6B7380' } };

    var s2 = wb.addWorksheet('Keluar per tujuan');
    judul(s2, 'Barang keluar per tujuan', [36, 16, 14]);
    kepala(s2, ['Tujuan', 'Jumlah transaksi', 'Total pcs']);
    O.tujuan.forEach(function (t) { s2.addRow([t.t, t.n, t.q]); });
    s2.addRow(['Total', O.tujuan.reduce(function (a, t) { return a + t.n; }, 0), O.tot.k]).font = { bold: true };
    angkaKolom(s2, [2, 3]);

    var s3 = wb.addWorksheet('Rincian transaksi');
    judul(s3, 'Rincian transaksi gudang', [12, 17, 11, 36, 14, 9, 8, 30, 18, 28, 36]);
    kepala(s3, ['Tanggal', 'Jenis', 'Kode', 'Nama barang', 'Warna', 'Qty', 'Rusak', 'Dari / tujuan', 'Dicatat oleh', 'Referensi', 'Catatan']);
    L.forEach(function (x) {
      s3.addRow([tglId(x.tanggal), labelJenis(x.jenis), x.kode || '', x.nama_barang || '', x.warna || '', Number(x.qty) || 0, Number(x.qty_rusak) || 0,
        x.sumber_tujuan || '', String(x.pengisi || '').replace(/^form:?\s*/i, ''), String(x.ref || '').split('|')[0], x.catatan || '']);
    });
    angkaKolom(s3, [6, 7]);
    s3.autoFilter = { from: { row: 5, column: 1 }, to: { row: 5, column: 11 } };

    var buf = await wb.xlsx.writeBuffer();
    unduhBlob(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), 'Rekap Gudang Utama ' + dari + ' sd ' + sampai + '.xlsx');
  }

  async function pdf(L, O, dari, sampai) {
    if (!(window.jspdf && window.jspdf.jsPDF)) await muatSkrip(['https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js', 'https://cdn.jsdelivr.net/npm/jspdf@2.5.1/dist/jspdf.umd.min.js']);
    if (!(window.jspdf && window.jspdf.jsPDF && window.jspdf.jsPDF.API && window.jspdf.jsPDF.API.autoTable))
      await muatSkrip(['https://cdnjs.cloudflare.com/ajax/libs/jspdf-autotable/3.8.2/jspdf.plugin.autotable.min.js', 'https://cdn.jsdelivr.net/npm/jspdf-autotable@3.8.2/dist/jspdf.plugin.autotable.min.js']);
    var doc = new window.jspdf.jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' }), NAVY = [31, 58, 95];
    var y = 14;
    doc.setFont('helvetica', 'bold'); doc.setFontSize(13); doc.text('Rekap barang keluar-masuk Gudang Utama', 14, y);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.setTextColor(107, 115, 128);
    doc.text('PT. Toentoenan Langkah Elohim (Moscow Supplies) · Periode ' + tglId(dari) + ' s/d ' + tglId(sampai) + ' · dibuat ' + tglId(hariIni()), 14, y + 5);
    doc.setTextColor(0);
    doc.setFontSize(10);
    doc.text('Masuk produksi: ' + angka(O.tot.mp) + ' pcs   ·   Masuk pembelian: ' + angka(O.tot.mb) + ' pcs   ·   Keluar: ' + angka(O.tot.k) + ' pcs   ·   ' + angka(O.tot.n) + ' transaksi', 14, y + 12);
    var gaya = { styles: { fontSize: 8, cellPadding: 1.5 }, headStyles: { fillColor: NAVY, textColor: 255 }, margin: { left: 14, right: 14 } };
    var kanan = function (cols) { var o = {}; cols.forEach(function (c) { o[c] = { halign: 'right' }; }); return o; };
    doc.autoTable(Object.assign({}, gaya, {
      startY: y + 17,
      head: [['Kode', 'Nama barang', 'Warna', 'Masuk produksi', 'Masuk pembelian', 'Keluar', 'Masuk - keluar']],
      body: O.barang.map(function (b) { return [b.k, b.n, b.w, angka(b.mp), angka(b.mb), angka(b.k2), angka(b.mp + b.mb - b.k2)]; })
        .concat([['', 'Total', '', angka(O.tot.mp), angka(O.tot.mb), angka(O.tot.k), angka(O.tot.mp + O.tot.mb - O.tot.k)]]),
      columnStyles: kanan([3, 4, 5, 6]),
      didParseCell: function (d) { if (d.section === 'body' && d.row.index === O.barang.length) d.cell.styles.fontStyle = 'bold'; }
    }));
    doc.autoTable(Object.assign({}, gaya, {
      startY: doc.lastAutoTable.finalY + 8,
      head: [['Barang keluar per tujuan', 'Transaksi', 'Total pcs']],
      body: O.tujuan.map(function (t) { return [t.t, angka(t.n), angka(t.q)]; }),
      columnStyles: kanan([1, 2]), tableWidth: 140
    }));
    doc.addPage();
    doc.setFont('helvetica', 'bold'); doc.setFontSize(11); doc.text('Rincian transaksi', 14, 14);
    doc.autoTable(Object.assign({}, gaya, {
      startY: 18,
      head: [['Tanggal', 'Jenis', 'Kode', 'Nama barang', 'Warna', 'Qty', 'Dari / tujuan', 'Oleh', 'Referensi']],
      body: L.map(function (x) {
        return [tglId(x.tanggal), labelJenis(x.jenis), x.kode || '', x.nama_barang || '', x.warna || '', angka(x.qty) + (Number(x.qty_rusak) ? ' (rusak ' + angka(x.qty_rusak) + ')' : ''),
          x.sumber_tujuan || '', String(x.pengisi || '').replace(/^form:?\s*/i, ''), String(x.ref || '').split('|')[0]];
      }),
      columnStyles: kanan([5])
    }));
    var n = doc.getNumberOfPages();
    for (var i = 1; i <= n; i++) { doc.setPage(i); doc.setFontSize(8); doc.setTextColor(107, 115, 128); doc.text('Halaman ' + i + ' dari ' + n, 283, 203, { align: 'right' }); }
    unduhBlob(doc.output('blob'), 'Rekap Gudang Utama ' + dari + ' sd ' + sampai + '.pdf');
  }

  window.__gdRekapPanel = function () {
    var h = hariIni(), a = awalBulan();
    return '<details style="margin-top:8px;border:1px solid #d5dbe3;border-radius:10px;padding:4px 10px 10px"><summary style="cursor:pointer;font-weight:700;padding:6px 0">Unduh rekap keluar-masuk (Excel / PDF)</summary>' +
      '<div class="ks" style="margin-bottom:6px">Rekap per barang, barang keluar per tujuan, dan rincian semua transaksi gudang pada tanggal yang dipilih.</div>' +
      '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:6px">' +
      '<button type="button" class="bt s" onclick="window.parent.__gdRekapIsi(this,\'' + h + '\',\'' + h + '\')">Hari ini</button>' +
      '<button type="button" class="bt s" onclick="window.parent.__gdRekapIsi(this,\'' + a + '\',\'' + h + '\')">Bulan ini</button></div>' +
      '<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center"><label class="ks">Dari <input type="date" data-rk="dari" value="' + a + '"></label>' +
      '<label class="ks">Sampai <input type="date" data-rk="sampai" value="' + h + '"></label></div>' +
      '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px">' +
      '<button type="button" class="bt" onclick="window.parent.__gdRekapUnduh(this,\'xlsx\')">Unduh Excel</button>' +
      '<button type="button" class="bt" onclick="window.parent.__gdRekapUnduh(this,\'pdf\')">Unduh PDF</button></div>' +
      '<div class="ks" data-rk="pesan" style="margin-top:6px"></div></details>';
  };
  window.__gdRekapIsi = function (bt, dari, sampai) {
    var d = bt.ownerDocument;
    d.querySelector('[data-rk="dari"]').value = dari; d.querySelector('[data-rk="sampai"]').value = sampai;
  };
  window.__gdRekapUnduh = async function (bt, jenis) {
    var d = bt.ownerDocument, ps = d.querySelector('[data-rk="pesan"]');
    var tulis = function (t, merah) { if (ps) { ps.textContent = t; ps.style.color = merah ? '#b3261e' : ''; } };
    if (JALAN) return;
    var dari = d.querySelector('[data-rk="dari"]').value, sampai = d.querySelector('[data-rk="sampai"]').value;
    if (!dari || !sampai) { tulis('Isi tanggal dari dan sampai.', true); return; }
    if (dari > sampai) { tulis('Tanggal "dari" tidak boleh setelah tanggal "sampai".', true); return; }
    if ((new Date(sampai) - new Date(dari)) / 864e5 > 370) { tulis('Rentang terlalu panjang. Pilih maksimal 1 tahun.', true); return; }
    JALAN = true; var asli = bt.textContent; bt.disabled = true; bt.textContent = 'Menyiapkan...'; tulis('Membaca data gudang...');
    try {
      var L = await bacaData(dari, sampai);
      if (!L.length) { tulis('Tidak ada transaksi gudang pada tanggal itu.', true); return; }
      var O = olah(L);
      tulis('Membuat file (' + angka(L.length) + ' transaksi)...');
      if (jenis === 'pdf') await pdf(L, O, dari, sampai); else await excel(L, O, dari, sampai);
      tulis('Selesai. File tersimpan di folder unduhan HP/laptop.');
    } catch (e) {
      tulis((e && e.message) || 'Gagal membuat file. Coba lagi.', true);
    } finally {
      JALAN = false; bt.disabled = false; bt.textContent = asli;
    }
  };
})();
