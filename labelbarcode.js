/* =====================================================================
   LABEL BARCODE (Master Data › Label barcode, dan aplikasi staf produksi › Label barcode) - 22 Des 2026
   Barang belum punya barcode di kemasan. Tiap kode barang + warna mendapat nomor barcode 6 angka (tabel barang_barcode,
   sql/338) yang tetap dan tidak dipakai ulang. Halaman ini mencetak labelnya di printer termal (Code 128).
   Butuh: jsbarcode128.js. Data: rpc barang_barcode_daftar().
   ===================================================================== */
(function () {
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function simpan(k, v) { try { localStorage.setItem(k, v); } catch (e) { } }
  function ambil(k, d) { try { var v = localStorage.getItem(k); return v == null ? d : v; } catch (e) { return d; } }

  var A = { el: null, sb: null, data: null, cari: '', kat: '', pilih: {}, lebar: Number(ambil('lbLebar', 40)) || 40, tinggi: Number(ambil('lbTinggi', 30)) || 30 };

  async function muat() {
    var r = await A.sb.rpc('barang_barcode_daftar');
    if (r.error) { A.el.innerHTML = '<div class="msg bad">Data gagal dimuat: ' + esc(r.error.message) + '</div>'; return; }
    A.data = r.data || []; gambar();
  }
  function tampil() {
    var q = A.cari.trim().toLowerCase();
    return A.data.filter(function (x) { return (!A.kat || x.kat === A.kat) && (!q || (x.k + ' ' + x.n + ' ' + x.w + ' ' + x.bc).toLowerCase().indexOf(q) > -1); });
  }
  function jumlahLabel() { var n = 0; Object.keys(A.pilih).forEach(function (k) { n += A.pilih[k]; }); return n; }

  function tabel() {
    var B = tampil();
    if (!B.length) return '<div class="ksg">Tidak ada barang untuk pilihan ini.</div>';
    return '<div class="gulir" style="max-height:520px;overflow:auto"><table class="tabel"><thead><tr><th>Barang</th><th>Warna</th><th>No. barcode</th><th class="r">Jumlah label</th></tr></thead><tbody>' +
      B.map(function (x) {
        return '<tr><td><b>' + esc(x.k) + '</b> ' + esc(x.n) + '</td><td>' + (x.w ? esc(x.w) + (x.off ? ' <small>(nonaktif)</small>' : '') : '–') + '</td><td>' + esc(x.bc) + '</td>' +
          '<td class="r"><input class="isian" type="number" min="0" max="500" step="1" inputmode="numeric" data-lb="' + esc(x.bc) + '" value="' + (A.pilih[x.bc] || '') + '" placeholder="0" style="width:84px;text-align:right" aria-label="Jumlah label ' + esc(x.k + ' ' + x.w) + '"></td></tr>';
      }).join('') + '</tbody></table></div>';
  }
  function pasangTabel() {
    A.el.querySelectorAll('[data-lb]').forEach(function (i) {
      i.oninput = function () {
        var n = Math.max(0, Math.min(500, Math.floor(Number(i.value) || 0))), k = i.getAttribute('data-lb');
        if (n) A.pilih[k] = n; else delete A.pilih[k];
        ringkas();
      };
    });
  }
  function ringkas() {
    var n = jumlahLabel(), b = document.getElementById('lbCetak');
    if (b) { b.disabled = !n; b.textContent = n ? 'Cetak ' + n + ' label' : 'Cetak label'; }
  }

  function gambar() {
    if (!document.getElementById('lbCss')) { var st = document.createElement('style'); st.id = 'lbCss';
      st.textContent = '.lb-atur{display:flex;flex-wrap:wrap;gap:10px;align-items:flex-end}.lb-atur label{font-size:12.5px;font-weight:600;display:flex;flex-direction:column;gap:4px}.lb-atur .isian{width:auto;min-width:120px;margin:0}';
      document.head.appendChild(st); }
    var kat = []; A.data.forEach(function (x) { if (x.kat && kat.indexOf(x.kat) === -1) kat.push(x.kat); });
    var h = '<div id="lbPesan"></div><div class="cd"><div class="kpl"><h3>Label barcode</h3><span class="sb">' + A.data.length + ' label (per barang dan warna)</span></div>' +
      '<p class="sb" style="margin:0 0 10px">Tiap barang dan warna punya nomor barcode sendiri yang tidak berubah. Isi jumlah label yang mau dicetak, lalu tekan Cetak. ' +
      'Di jendela cetak pilih printer termal dan ukuran kertas yang sama dengan ukuran label di bawah, margin "Tidak ada".</p>' +
      '<div class="lb-atur"><label>Lebar label (mm)<input class="isian" type="number" id="lbLebar" min="20" max="110" value="' + A.lebar + '" style="width:90px"></label>' +
      '<label>Tinggi label (mm)<input class="isian" type="number" id="lbTinggi" min="10" max="110" value="' + A.tinggi + '" style="width:90px"></label>' +
      '<label>Kategori<select class="isian" id="lbKat"><option value="">Semua</option>' + kat.map(function (k) { return '<option' + (k === A.kat ? ' selected' : '') + '>' + esc(k) + '</option>'; }).join('') + '</select></label>' +
      '<label>Cari<input class="isian" type="search" id="lbCari" placeholder="Kode, nama, warna" value="' + esc(A.cari) + '"></label></div>' +
      '<div style="display:flex;gap:8px;flex-wrap:wrap;margin:10px 0"><button type="button" class="tbl pri" id="lbCetak" disabled>Cetak label</button>' +
      '<button type="button" class="tbl" id="lbSatu">Isi 1 untuk semua yang tampil</button><button type="button" class="tbl" id="lbKosong">Kosongkan</button></div>' +
      '<div id="lbTabel">' + tabel() + '</div></div>';
    A.el.innerHTML = h;
    var ulang = function () { document.getElementById('lbTabel').innerHTML = tabel(); pasangTabel(); ringkas(); };
    pasangTabel(); ringkas();
    document.getElementById('lbCari').oninput = function () { A.cari = this.value; ulang(); };
    document.getElementById('lbKat').onchange = function () { A.kat = this.value; ulang(); };
    document.getElementById('lbLebar').onchange = function () { A.lebar = Math.max(20, Math.min(110, Number(this.value) || 40)); this.value = A.lebar; simpan('lbLebar', A.lebar); };
    document.getElementById('lbTinggi').onchange = function () { A.tinggi = Math.max(10, Math.min(110, Number(this.value) || 30)); this.value = A.tinggi; simpan('lbTinggi', A.tinggi); };
    document.getElementById('lbSatu').onclick = function () { tampil().forEach(function (x) { if (!A.pilih[x.bc]) A.pilih[x.bc] = 1; }); ulang(); };
    document.getElementById('lbKosong').onclick = function () { A.pilih = {}; ulang(); };
    document.getElementById('lbCetak').onclick = cetak;
  }

  // Satu label = satu halaman seukuran stiker. Barcode digambar sebagai SVG supaya tajam di printer termal.
  function halamanCetak() {
    var W = A.lebar, H = A.tinggi, peta = {}, isi = '';
    A.data.forEach(function (x) { peta[x.bc] = x; });
    var hBar = Math.max(5, H - 14);
    Object.keys(A.pilih).sort().forEach(function (bc) {
      var x = peta[bc]; if (!x) return;
      var svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      window.JsBarcode(svg, bc, { format: 'CODE128', displayValue: false, margin: 0, width: 2, height: 60 });
      svg.setAttribute('preserveAspectRatio', 'none'); svg.removeAttribute('width'); svg.removeAttribute('height'); svg.removeAttribute('style');
      var satu = '<div class="lb"><div class="a">' + esc(x.k) + (x.w ? ' · ' + esc(x.w) : '') + '</div><div class="n">' + esc(x.n) + '</div>' +
        '<div class="b">' + svg.outerHTML + '</div><div class="c">' + esc(bc) + '</div></div>';
      for (var i = 0; i < A.pilih[bc]; i++) isi += satu;
    });
    return '<!doctype html><html lang="id"><head><meta charset="utf-8"><title>Label barcode</title><style>' +
      '@page{size:' + W + 'mm ' + H + 'mm;margin:0}*{box-sizing:border-box}html,body{margin:0;padding:0;font-family:Arial,Helvetica,sans-serif;color:#000}' +
      '.lb{width:' + W + 'mm;height:' + H + 'mm;padding:1.2mm 2mm;overflow:hidden;page-break-after:always;break-after:page;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center}' +
      '.a{font-size:' + (W >= 40 ? 9 : 7.5) + 'pt;font-weight:700;line-height:1.05;white-space:nowrap;overflow:hidden;max-width:100%}' +
      '.n{font-size:6pt;line-height:1.05;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%}' +
      '.b{width:' + Math.min(W - 6, 46) + 'mm;height:' + hBar + 'mm;margin:.6mm 0 .3mm}.b svg{width:100%;height:100%;display:block}' +
      '.c{font-size:7pt;letter-spacing:.5px;line-height:1}' +
      '@media screen{body{background:#ddd;padding:12px}.lb{background:#fff;margin:0 auto 8px}}' +
      '</style></head><body>' + isi + '<script>window.onload=function(){setTimeout(function(){window.print()},200)}<\/script></body></html>';
  }
  function cetak() {
    if (!window.JsBarcode) { alertTeks('Pembuat barcode belum termuat. Muat ulang halaman lalu coba lagi.'); return; }
    var w = window.open('', '_blank');
    if (!w) { alertTeks('Jendela cetak diblokir browser. Izinkan pop-up untuk halaman ini lalu coba lagi.'); return; }
    w.document.open(); w.document.write(halamanCetak()); w.document.close();
  }
  function alertTeks(t) { var m = document.getElementById('lbPesan'); if (m) m.innerHTML = '<div class="msg bad">' + esc(t) + '</div>'; }

  window.LabelBarcode = { gambar: function (el, sb) { A.el = el; A.sb = sb; if (A.data) gambar(); else { el.innerHTML = '<div class="ksg">Memuat daftar barcode…</div>'; muat(); } }, _html: halamanCetak, _A: A };
})();
