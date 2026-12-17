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


  // Stok Gudang Utama memakai rumus aplikasi Gudang (gudang.js GD_stok_): stok awal + masuk - keluar + penyesuaian disetujui.
  async function bacaData(dari, sampai) {
    var L = await window.Lembar.muat(sb(), window.Gudang.TABEL), G = window.Gudang.buat(L), fmt = window.Lembar.format;
    var log = G.log(), ses = G.sesuai().filter(function (x) { return x.st === 'Disetujui' && x.wk && x.sel; })
      .map(function (x) { return { t: fmt(x.wk, 'yyyy-MM-dd'), k: x.k, w: x.w || '', n: x.n, q: x.sel, no: x.no, al: x.al, pg: x.pg }; });
    return { log: log, ses: ses, stokKini: G.stok(log) };
  }
  async function bacaJalan() {
    var r = await sb().from('pengadaan_ajuan').select('no,kode,nama,warna,qty,qty_disetujui,satuan,asal_barang,waktu_pesan,perkiraan_datang,ref_po_supplier')
      .eq('bagian', 'Gudang').eq('status', 'Dipesan').order('waktu_pesan');
    if (r.error) return null;
    return r.data || [];
  }

  function olah(D, dari, sampai) {
    var per = {}, tujuan = {}, tot = { aw: 0, mp: 0, mb: 0, k: 0, adj: 0, ak: 0, rs: 0, n: 0 };
    var ambil = function (k, w, n) {
      var key = k + '|' + (w || '');
      if (!per[key]) per[key] = { k: k, w: w || '', n: '', aw: 0, mp: 0, mb: 0, k2: 0, adj: 0 };
      if (n && !per[key].n) per[key].n = n;
      return per[key];
    };
    var rinci = [];
    D.log.forEach(function (x) {
      var masuk = /^masuk/i.test(x.j), keluar = /^keluar/i.test(x.j);
      if (!masuk && !keluar) return;
      if (x.t > sampai) return;
      var p = ambil(x.k, x.w, x.n), q = Number(x.q) || 0;
      if (x.t < dari) { p.aw += masuk ? q : -q; return; }
      tot.n++;
      rinci.push({ t: x.t, j: x.j, k: x.k, n: x.n, w: x.w, q: q, rs: x.rs, st: x.st, p: x.p, ref: x.ref, c: x.c, ms: x.ms });
      if (x.j === 'Masuk Produksi') p.mp += q;
      else if (masuk) { p.mb += q; tot.rs += Number(x.rs) || 0; }
      else {
        p.k2 += q;
        var t = String(x.st || '(tanpa tujuan)').trim();
        if (!tujuan[t]) tujuan[t] = { t: t, n: 0, q: 0 };
        tujuan[t].n++; tujuan[t].q += q;
      }
    });
    D.ses.forEach(function (x) {
      if (x.t > sampai) return;
      var p = ambil(x.k, x.w, x.n);
      if (x.t < dari) { p.aw += x.q; return; }
      p.adj += x.q; tot.n++;
      rinci.push({ t: x.t, j: 'Penyesuaian stok', k: x.k, n: x.n, w: x.w, q: x.q, rs: 0, st: '', p: x.pg, ref: x.no, c: x.al, ms: 0 });
    });
    var barang = Object.keys(per).map(function (key) { var b = per[key]; b.ak = b.aw + b.mp + b.mb - b.k2 + b.adj; return b; })
      .filter(function (b) { return b.aw || b.mp || b.mb || b.k2 || b.adj || b.ak; })
      .sort(function (a, b) { return a.k < b.k ? -1 : a.k > b.k ? 1 : (a.w < b.w ? -1 : 1); });
    barang.forEach(function (b) { tot.aw += b.aw; tot.mp += b.mp; tot.mb += b.mb; tot.k += b.k2; tot.adj += b.adj; tot.ak += b.ak; });
    rinci.sort(function (a, b) { return a.t < b.t ? -1 : a.t > b.t ? 1 : a.ms - b.ms; });
    var tj = Object.keys(tujuan).map(function (t) { return tujuan[t]; }).sort(function (a, b) { return b.q - a.q; });
    return { barang: barang, tujuan: tj, tot: tot, rinci: rinci };
  }
  function olahJalan(J, log) {
    if (!J) return null;
    var kini = hariIni();
    return J.map(function (a) {
      var wp = a.waktu_pesan ? window.Lembar.format(new Date(a.waktu_pesan), 'yyyy-MM-dd') : '', k = String(a.kode || '').toUpperCase();
      var sudah = 0;
      log.forEach(function (x) { if (x.k === k && /^masuk/i.test(x.j) && x.j !== 'Masuk Produksi' && wp && x.t >= wp) sudah += Number(x.q) || 0; });
      var hari = wp ? Math.round((new Date(kini) - new Date(wp)) / 864e5) : '';
      var po = (String(a.ref_po_supplier || '').match(/PO-\d{6}-\d+/) || [''])[0];
      return { no: a.no, k: k, n: a.nama || k, w: a.warna || '', q: Number(a.qty_disetujui || a.qty) || 0, s: a.satuan || 'pcs', asal: a.asal_barang || '',
        wp: wp, est: a.perkiraan_datang ? String(a.perkiraan_datang).slice(0, 10) : '', hari: hari, po: po, sudah: sudah };
    });
  }

  var KOL = ['Kode', 'Nama barang', 'Warna', 'Stok awal', 'Diterima dari produksi', 'Diterima dari supplier', 'Dikirim keluar', 'Penyesuaian', 'Stok akhir'];
  var NOTE = 'Stok akhir = stok awal + diterima dari produksi + diterima dari supplier - dikirim keluar + penyesuaian (opname yang disetujui). Angka kosong = 0.';
  function labelRinci(j) { return j === 'Masuk Impor' ? 'Diterima dari supplier' : (j === 'Masuk Produksi' ? 'Diterima dari produksi' : (j === 'Keluar' ? 'Dikirim keluar' : j)); }
  function nol(n) { return n ? angka(n) : ''; }

  async function excel(O, J, dari, sampai) {
    if (!window.ExcelJS) await muatSkrip(['https://cdnjs.cloudflare.com/ajax/libs/exceljs/4.4.0/exceljs.min.js', 'https://cdn.jsdelivr.net/npm/exceljs@4.4.0/dist/exceljs.min.js']);
    var wb = new ExcelJS.Workbook(), NAVY = 'FF1F3A5F', FMT = '#,##0;-#,##0;';
    var judul = function (ws, teks, lebar) {
      ws.addRow(['PT. Toentoenan Langkah Elohim (Moscow Supplies)']).font = { bold: true, size: 12 };
      ws.addRow([teks]).font = { bold: true, size: 11 };
      ws.addRow(['Periode ' + tglId(dari) + ' s/d ' + tglId(sampai) + ' · dibuat ' + tglId(hariIni())]).font = { color: { argb: 'FF6B7380' }, size: 9 };
      ws.addRow([]);
      ws.columns = lebar.map(function (w) { return { width: w }; });
    };
    var kepala = function (ws, isi) {
      var r = ws.addRow(isi);
      r.height = 30;
      r.eachCell(function (c) { c.font = { bold: true, color: { argb: 'FFFFFFFF' } }; c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: NAVY } }; c.alignment = { vertical: 'middle', wrapText: true }; });
      ws.views = [{ state: 'frozen', ySplit: r.number }];
    };
    var angkaKolom = function (ws, kol) { kol.forEach(function (i) { ws.getColumn(i).numFmt = FMT; }); };
    var catatan = function (ws, teks) { ws.addRow([]); ws.addRow([teks]).font = { italic: true, size: 9, color: { argb: 'FF6B7380' } }; };

    var s1 = wb.addWorksheet('Stok & pergerakan');
    judul(s1, 'Rekap stok dan barang keluar-masuk Gudang Utama', [11, 38, 14, 11, 13, 13, 12, 12, 11]);
    kepala(s1, KOL);
    O.barang.forEach(function (b) { s1.addRow([b.k, b.n, b.w, b.aw, b.mp, b.mb, b.k2, b.adj, b.ak]); });
    s1.addRow(['', 'Total', '', O.tot.aw, O.tot.mp, O.tot.mb, O.tot.k, O.tot.adj, O.tot.ak]).font = { bold: true };
    angkaKolom(s1, [4, 5, 6, 7, 8, 9]);
    s1.getColumn(9).font = { bold: true };
    catatan(s1, NOTE);
    if (O.tot.rs) s1.addRow(['Barang rusak saat diterima dari supplier: ' + angka(O.tot.rs) + ' pcs (tidak masuk stok).']).font = { italic: true, size: 9, color: { argb: 'FF6B7380' } };

    var s2 = wb.addWorksheet('Dikirim per tujuan');
    judul(s2, 'Barang dikirim keluar per tujuan', [36, 16, 14]);
    kepala(s2, ['Tujuan', 'Jumlah pengiriman', 'Total pcs']);
    O.tujuan.forEach(function (t) { s2.addRow([t.t, t.n, t.q]); });
    s2.addRow(['Total', O.tujuan.reduce(function (a, t) { return a + t.n; }, 0), O.tot.k]).font = { bold: true };
    angkaKolom(s2, [2, 3]);

    var s3 = wb.addWorksheet('Dalam perjalanan');
    judul(s3, 'Barang dipesan, belum diterima Gudang Utama (per hari ini)', [15, 10, 34, 12, 10, 8, 9, 13, 14, 12, 15, 14]);
    kepala(s3, ['No pengajuan', 'Kode', 'Nama barang', 'Warna', 'Jumlah', 'Satuan', 'Asal', 'Tanggal pesan', 'Sudah menunggu (hari)', 'Perkiraan datang', 'PO', 'Sudah ada yang diterima sejak dipesan']);
    if (J === null) s3.addRow(['Data pesanan tidak bisa dibaca dengan akun ini.']);
    else if (!J.length) s3.addRow(['Tidak ada barang dalam perjalanan.']);
    else J.forEach(function (a) { s3.addRow([a.no, a.k, a.n, a.w, a.q, a.s, a.asal, tglId(a.wp), a.hari, a.est ? tglId(a.est) : '', a.po, a.sudah]); });
    angkaKolom(s3, [5, 9, 12]);
    catatan(s3, 'Kolom terakhir: jumlah barang dengan kode yang sama yang sudah diterima dari supplier sejak tanggal pesan. Kalau sudah sama atau lebih, kemungkinan barangnya sudah datang tapi pengajuannya belum ditandai diterima.');

    var s4 = wb.addWorksheet('Rincian transaksi');
    judul(s4, 'Rincian transaksi gudang', [12, 20, 10, 36, 14, 9, 8, 30, 16, 18, 36]);
    kepala(s4, ['Tanggal', 'Jenis', 'Kode', 'Nama barang', 'Warna', 'Jumlah', 'Rusak', 'Dari / tujuan', 'Dicatat oleh', 'Referensi', 'Catatan']);
    O.rinci.forEach(function (x) {
      s4.addRow([tglId(x.t), labelRinci(x.j), x.k, x.n, x.w, x.q, Number(x.rs) || 0, x.st || '', String(x.p || '').replace(/^form:?\s*/i, ''), String(x.ref || '').split('|')[0], x.c || '']);
    });
    angkaKolom(s4, [6, 7]);
    s4.autoFilter = { from: { row: 5, column: 1 }, to: { row: 5, column: 11 } };

    var buf = await wb.xlsx.writeBuffer();
    unduhBlob(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), 'Rekap Gudang Utama ' + dari + ' sd ' + sampai + '.xlsx');
  }

  async function pdf(O, J, dari, sampai) {
    if (!(window.jspdf && window.jspdf.jsPDF)) await muatSkrip(['https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js', 'https://cdn.jsdelivr.net/npm/jspdf@2.5.1/dist/jspdf.umd.min.js']);
    if (!(window.jspdf && window.jspdf.jsPDF && window.jspdf.jsPDF.API && window.jspdf.jsPDF.API.autoTable))
      await muatSkrip(['https://cdnjs.cloudflare.com/ajax/libs/jspdf-autotable/3.8.2/jspdf.plugin.autotable.min.js', 'https://cdn.jsdelivr.net/npm/jspdf-autotable@3.8.2/dist/jspdf.plugin.autotable.min.js']);
    var doc = new window.jspdf.jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' }), NAVY = [31, 58, 95];
    doc.setFont('helvetica', 'bold'); doc.setFontSize(13); doc.text('Rekap stok dan barang keluar-masuk Gudang Utama', 14, 14);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.setTextColor(107, 115, 128);
    doc.text('PT. Toentoenan Langkah Elohim (Moscow Supplies) · Periode ' + tglId(dari) + ' s/d ' + tglId(sampai) + ' · dibuat ' + tglId(hariIni()), 14, 19);
    doc.setTextColor(0); doc.setFontSize(10);
    doc.text('Diterima dari produksi: ' + angka(O.tot.mp) + ' pcs   ·   Diterima dari supplier: ' + angka(O.tot.mb) + ' pcs   ·   Dikirim keluar: ' + angka(O.tot.k) + ' pcs   ·   Penyesuaian: ' + angka(O.tot.adj) + ' pcs', 14, 26);
    doc.setFontSize(8); doc.setTextColor(107, 115, 128); doc.text(NOTE, 14, 31); doc.setTextColor(0);
    var gaya = { styles: { fontSize: 8, cellPadding: 1.5 }, headStyles: { fillColor: NAVY, textColor: 255 }, margin: { left: 14, right: 14 } };
    var kanan = function (cols) { var o = {}; cols.forEach(function (c) { o[c] = { halign: 'right' }; }); return o; };
    var ks = kanan([3, 4, 5, 6, 7, 8]); ks[8].fontStyle = 'bold';
    doc.autoTable(Object.assign({}, gaya, {
      startY: 35, head: [KOL],
      body: O.barang.map(function (b) { return [b.k, b.n, b.w, nol(b.aw), nol(b.mp), nol(b.mb), nol(b.k2), nol(b.adj), nol(b.ak)]; })
        .concat([['', 'Total', '', nol(O.tot.aw), nol(O.tot.mp), nol(O.tot.mb), nol(O.tot.k), nol(O.tot.adj), nol(O.tot.ak)]]),
      columnStyles: ks,
      didParseCell: function (d) { if (d.section === 'body' && d.row.index === O.barang.length) d.cell.styles.fontStyle = 'bold'; }
    }));
    doc.autoTable(Object.assign({}, gaya, {
      startY: doc.lastAutoTable.finalY + 8,
      head: [['Dikirim keluar per tujuan', 'Pengiriman', 'Total pcs']],
      body: O.tujuan.map(function (t) { return [t.t, angka(t.n), angka(t.q)]; }),
      columnStyles: kanan([1, 2]), tableWidth: 140
    }));
    if (J && J.length) {
      doc.addPage();
      doc.setFont('helvetica', 'bold'); doc.setFontSize(11); doc.text('Dalam perjalanan: dipesan, belum diterima Gudang Utama (per hari ini)', 14, 14);
      doc.autoTable(Object.assign({}, gaya, {
        startY: 18,
        head: [['No pengajuan', 'Kode', 'Nama barang', 'Jumlah', 'Asal', 'Tanggal pesan', 'Menunggu', 'PO', 'Sudah diterima sejak dipesan']],
        body: J.map(function (a) { return [a.no, a.k, a.n + (a.w ? ' ' + a.w : ''), angka(a.q) + ' ' + a.s, a.asal, tglId(a.wp), a.hari + ' hari', a.po, nol(a.sudah)]; }),
        columnStyles: kanan([3, 6, 8])
      }));
    }
    doc.addPage();
    doc.setFont('helvetica', 'bold'); doc.setFontSize(11); doc.text('Rincian transaksi', 14, 14);
    doc.autoTable(Object.assign({}, gaya, {
      startY: 18,
      head: [['Tanggal', 'Jenis', 'Kode', 'Nama barang', 'Warna', 'Jumlah', 'Dari / tujuan', 'Oleh', 'Referensi']],
      body: O.rinci.map(function (x) {
        return [tglId(x.t), labelRinci(x.j), x.k, x.n, x.w, angka(x.q) + (Number(x.rs) ? ' (rusak ' + angka(x.rs) + ')' : ''),
          x.st || '', String(x.p || '').replace(/^form:?\s*/i, ''), String(x.ref || '').split('|')[0]];
      }),
      columnStyles: kanan([5])
    }));
    var n = doc.getNumberOfPages();
    for (var i = 1; i <= n; i++) { doc.setPage(i); doc.setFontSize(8); doc.setTextColor(107, 115, 128); doc.text('Halaman ' + i + ' dari ' + n, 283, 203, { align: 'right' }); }
    unduhBlob(doc.output('blob'), 'Rekap Gudang Utama ' + dari + ' sd ' + sampai + '.pdf');
  }

  window.__gdRekapPanel = function () {
    var h = hariIni(), a = awalBulan();
    return '<details style="margin-top:8px;border:1px solid #d5dbe3;border-radius:10px;padding:4px 10px 10px"><summary style="cursor:pointer;font-weight:700;padding:6px 0">Unduh rekap stok &amp; keluar-masuk (Excel / PDF)</summary>' +
      '<div class="ks" style="margin-bottom:6px">Stok awal dan akhir per barang, barang dikirim per tujuan, barang dalam perjalanan, dan rincian semua transaksi pada tanggal yang dipilih.</div>' +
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
      var D = await bacaData(dari, sampai), O = olah(D, dari, sampai), J = olahJalan(await bacaJalan(), D.log);
      tulis('Membuat file (' + angka(O.tot.n) + ' transaksi)...');
      if (jenis === 'pdf') await pdf(O, J, dari, sampai); else await excel(O, J, dari, sampai);
      tulis('Selesai. File tersimpan di folder unduhan HP/laptop.');
    } catch (e) {
      tulis((e && e.message) || 'Gagal membuat file. Coba lagi.', true);
    } finally {
      JALAN = false; bt.disabled = false; bt.textContent = asli;
    }
  };
})();
