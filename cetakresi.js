/* =====================================================================
   CETAK RESI (Kantor Packing) - 22 Des 2026
   Pesanan yang sudah punya resi -> pilih -> file resi diambil langsung dari marketplace (Edge Function resi-cetak) -> digabung jadi satu PDF -> cetak.
   Mengatur pengiriman (membuat resi) tetap di Master Online. File resi tidak disimpan; hanya nomor pesanan yang dicatat sudah dicetak (kp_cetak, sql/352).
   ===================================================================== */
(function () {
  var TOKO = ['shopee', 'tiktok', 'lazada'], NP = { shopee: 'Shopee', tiktok: 'Tokopedia', lazada: 'Lazada' }, MAKS = 100, POTONG = 10;
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function fmt(n) { return Math.round(Number(n) || 0).toLocaleString('id-ID'); }
  function $(i) { return document.getElementById(i); }
  function wita(w) { var j = new Date(Date.parse(w) + 8 * 3600e3).toISOString(); return j.slice(8, 10) + '/' + j.slice(5, 7) + ' ' + j.slice(11, 16); }

  var A = { el: null, sb: null, d: null, c: null, toko: 'shopee', tab: 'belum', lepas: {}, pilih: {}, galat: '', jalan: null, hasil: null, pesan: null };
  async function rpc(n, a) { try { return await A.sb.rpc(n, a); } catch (e) { return { error: { message: 'Internet terputus.' } }; } }
  async function muat() {
    var r = await Promise.all([rpc('kp_cek_daftar'), rpc('kp_cetak_baca')]), g = r[0].error || r[1].error;
    A.galat = g ? g.message : ''; if (!r[0].error) A.d = r[0].data; if (!r[1].error) A.c = r[1].data; gambar();
  }

  function cetakan(x) { return A.c.cetak.filter(function (c) { return c.p === x.p && c.no === x.no; })[0]; }
  function urutan(x) { var b = x.b || []; return (b.length > 1 ? 'z' : 'a') + '|' + (b[0] ? (b[0].k || b[0].n) + '|' + (b[0].w || '') : ''); }   // pesanan 1 jenis barang dulu, yang barangnya sama berurutan
  function daftar(p, tab) { return A.d.belum.filter(function (x) { return x.p === p && !!cetakan(x) === (tab === 'sudah'); }).sort(function (a, b) { var u = urutan(a), v = urutan(b); return u < v ? -1 : u > v ? 1 : 0; }); }
  // Belum dicetak: semua terpilih kecuali yang dilepas. Sudah dicetak: tidak ada yang terpilih kecuali dicentang (cetak ulang harus disengaja).
  function terpilih(x) { var k = x.p + '|' + x.no; return A.tab === 'belum' ? !A.lepas[k] : !!A.pilih[k]; }
  function bisa(p) { return p !== 'tiktok' || (A.c && A.c.tiktok); }

  function alasan(t) {
    if (/105005|access scope|permission/i.test(t)) return 'marketplace belum memberi izin cetak resi ke aplikasi ini';
    if (/print|package_can_not_print|not ready/i.test(t)) return 'marketplace belum menyiapkan file resinya, coba lagi beberapa menit lagi';
    return t;
  }
  function muatPdf() {
    if (window.PDFLib) return Promise.resolve();
    return new Promise(function (ok, gagal) { var s = document.createElement('script'); s.src = 'pdf-lib.min.js?v=1'; s.onload = ok; s.onerror = function () { s.remove(); gagal(new Error('Pembuat PDF gagal dimuat. Periksa internet.')); }; document.head.appendChild(s); });
  }
  async function siapkan() {
    if (A.jalan) return;
    var p = A.toko, L = daftar(p, A.tab).filter(terpilih).slice(0, MAKS); if (!L.length) return;
    A.jalan = { n: 0, dari: L.length }; A.pesan = null; buang(); gambar();
    var file = {}, gagal = [], potong = [], galat = '';
    for (var i = 0; i < L.length; i += POTONG) potong.push(L.slice(i, i + POTONG));
    var kerja = async function () {
      while (potong.length) {
        var g = potong.shift(), minta = g.map(function (x) { return x.no; }), r, sisa = [];
        // Resi yang gagal dicoba lagi otomatis (paling banyak 4 kali): marketplace kadang menolak sesaat atau filenya belum siap.
        for (var u = 0; u < 4 && minta.length; u++) {
          if (u) await new Promise(function (x) { setTimeout(x, 1500 * u); });
          try { r = await A.sb.functions.invoke('resi-cetak', { body: { platform: p, no: minta } }); } catch (e) { r = { error: e }; }
          if (r.error || !r.data || !r.data.ok) { galat = (r.data && r.data.pesan) || 'Internet terputus.'; sisa = minta.map(function (n) { return { no: n, alasan: galat }; }); continue; }
          r.data.file.forEach(function (f) { file[f.no[0]] = file[f.no[0]] || []; file[f.no[0]].push(f); });
          var tetap = function (x) { return /dibatalkan|belum punya resi|tidak ditemukan/.test(x.alasan) || !!file[x.no]; };
          r.data.gagal.filter(tetap).forEach(function (x) { gagal.push({ no: x.no, alasan: alasan(x.alasan) }); });
          sisa = r.data.gagal.filter(function (x) { return !tetap(x); }); minta = sisa.map(function (x) { return x.no; });
        }
        sisa.forEach(function (x) { gagal.push({ no: x.no, alasan: alasan(x.alasan) }); });
        A.jalan.n += g.length; var e = $('crJalan'); if (e) e.textContent = teksJalan();
      }
    };
    try {
      await Promise.all([muatPdf(), kerja(), kerja()]);
      var hasil = await PDFLib.PDFDocument.create(), jadi = {};
      for (var k = 0; k < L.length; k++) for (var m = 0; m < (file[L[k].no] || []).length; m++) {
        var f = file[L[k].no][m];
        try { var s = await PDFLib.PDFDocument.load(f.pdf, { ignoreEncryption: true }), h = await hasil.copyPages(s, s.getPageIndices()); h.forEach(function (x) { hasil.addPage(x); }); f.no.forEach(function (n) { jadi[n] = 1; }); }
        catch (e) { gagal.push({ no: L[k].no, alasan: 'file resi rusak' }); }
      }
      var no = Object.keys(jadi).filter(function (n) { return !gagal.some(function (g) { return g.no === n; }); });
      if (no.length) A.hasil = { p: p, no: no, url: URL.createObjectURL(new Blob([await hasil.save()], { type: 'application/pdf' })), gagal: gagal };
      else A.pesan = { buruk: true, t: 'Resi gagal diambil. ' + (gagal[0] ? 'Alasan: ' + gagal[0].alasan + '.' : '') };
    } catch (e) { A.pesan = { buruk: true, t: 'Resi gagal disiapkan: ' + e.message }; }
    A.jalan = null; gambar(); if (A.hasil) cetak();
  }
  function buang() { if (A.hasil) { var u = A.hasil.url; setTimeout(function () { URL.revokeObjectURL(u); }, 60000); A.hasil = null; } var f = $('crBingkai'); if (f) f.remove(); }
  function cetak() {
    var f = $('crBingkai'); if (f) f.remove();
    f = document.createElement('iframe'); f.id = 'crBingkai'; f.title = 'Resi'; f.style.cssText = 'position:fixed;right:0;bottom:0;width:1px;height:1px;border:0;opacity:0';
    f.onload = function () { setTimeout(function () { try { f.contentWindow.focus(); f.contentWindow.print(); } catch (e) { } }, 400); };
    f.src = A.hasil.url; document.body.appendChild(f);
  }
  async function catat(no, luar, p) {
    var r = await rpc('kp_cetak_catat', { p_platform: p, p_no: no, p_luar: luar });
    if (r.error) { A.pesan = { buruk: true, t: 'Gagal mencatat: ' + r.error.message }; gambar(); return false; }
    A.pesan = { t: fmt(no.length) + ' resi ' + NP[p] + (luar ? ' ditandai sudah dicetak.' : ' tercatat sudah dicetak. Lanjut ke menu Isi paket.') }; await muat(); return true;
  }
  function teksJalan() { return 'Mengambil resi dari ' + NP[A.toko] + '… ' + fmt(A.jalan.n) + ' dari ' + fmt(A.jalan.dari); }

  function kotakHasil() {
    var h = A.hasil; if (!h) return '';
    return '<div class="cd" style="border:2px solid #2e9e5b"><h3 style="margin:0 0 4px">' + fmt(h.no.length) + ' resi ' + NP[h.p] + ' siap dicetak</h3><p style="margin:0 0 10px">Di jendela cetak, pilih printer resi dan ukuran kertas resinya. Setelah keluar semua, tekan tombol hijau.</p>' +
      '<div style="display:flex;gap:8px;flex-wrap:wrap"><button type="button" class="tbl pri" id="crSelesai" style="background:#1c7a41;border-color:#1c7a41">Sudah keluar semua</button><button type="button" class="tbl" id="crLagi">Buka jendela cetak lagi</button><a class="tbl" href="' + h.url + '" target="_blank" rel="noopener" style="text-decoration:none">Buka file PDF</a><button type="button" class="tbl" id="crBatal">Batal</button></div>' +
      (h.gagal.length ? '<p style="margin:12px 0 0;color:var(--merah)"><b>' + fmt(h.gagal.length) + ' resi gagal diambil</b> dan tetap ada di Belum dicetak:</p><ul style="margin:4px 0 0;padding-left:18px">' + h.gagal.slice(0, 10).map(function (g) { return '<li>' + esc(g.no) + ': ' + esc(g.alasan) + '</li>'; }).join('') + '</ul>' : '') + '</div>';
  }
  function gambar() {
    if (!A.el) return;
    if (!A.d || !A.c) { A.el.innerHTML = A.galat ? '<div class="msg bad">Data gagal dimuat: ' + esc(A.galat) + '</div>' : '<div class="ksg">Memuat resi…</div>'; return; }
    var L = daftar(A.toko, A.tab), n = L.filter(terpilih).length, R = A.d.ringkas || {}, kunci = !!(A.jalan || A.hasil), ak = 'background:var(--navy,#172434);color:#fff;border-color:var(--navy,#172434)', mati = kunci ? ' disabled' : '';
    var h = (A.galat ? '<div class="msg bad">Data belum diperbarui: ' + esc(A.galat) + '</div>' : '') + (A.pesan ? '<div class="msg ' + (A.pesan.buruk ? 'bad' : 'ok') + '">' + esc(A.pesan.t) + '</div>' : '') +
      '<div class="kp" style="margin:0 0 12px" role="group" aria-label="Pilih toko">' + TOKO.map(function (p) {
        var on = A.toko === p; return '<button type="button" class="kt" data-cr-toko="' + p + '" aria-pressed="' + on + '"' + mati + ' style="font:inherit;text-align:left;cursor:pointer' + (on ? ';border-color:var(--navy,#172434);box-shadow:inset 0 0 0 1px var(--navy,#172434)' : '') + '"><span class="l">' + KpSisa.titik(p) + NP[p] + '</span><span class="v angka">' + fmt(daftar(p, 'belum').length) + '</span><span class="k">' + (bisa(p) ? 'belum dicetak' : 'cetak lewat Master Online dulu') + '</span></button>';
      }).join('') + '</div>' +
      '<p class="sb" style="margin:0 0 12px">' + (R.belumDiatur ? '<b>' + fmt(R.belumDiatur) + ' pesanan belum diatur pengirimannya.</b> Atur dulu di Master Online, resinya muncul di sini setelah itu. ' : '') + '<button type="button" class="tbl" id="crSegar" style="margin-left:4px">Ambil resi terbaru</button></p>' + kotakHasil() +
      '<div class="cd"><div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px">' + [['belum', 'Belum dicetak'], ['sudah', 'Sudah dicetak']].map(function (t) { return '<button type="button" class="tbl" data-cr-tab="' + t[0] + '" aria-pressed="' + (A.tab === t[0]) + '"' + mati + (A.tab === t[0] ? ' style="' + ak + '"' : '') + '>' + t[1] + ' (' + fmt(daftar(A.toko, t[0]).length) + ')</button>'; }).join('') + '</div>';
    if (!bisa(A.toko)) h += '<div class="msg tunggu">Resi Tokopedia belum bisa dicetak dari sini karena izinnya belum aktif. Sementara cetak lewat Master Online, lalu tekan "Tandai sudah dicetak".</div>';
    if (!L.length) h += '<div class="ksg">' + (A.tab === 'belum' ? 'Semua resi ' + NP[A.toko] + ' sudah dicetak.' : 'Belum ada resi yang dicetak.') + '</div>';
    else {
      h += '<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:8px">' + (A.jalan ? '<b id="crJalan" role="status">' + esc(teksJalan()) + '</b>' :
        (bisa(A.toko) ? '<button type="button" class="tbl pri" id="crCetak"' + (n && !kunci ? '' : ' disabled') + '>' + (A.tab === 'sudah' ? 'Cetak ulang ' : 'Cetak ') + fmt(Math.min(n, MAKS)) + ' resi</button>' : '') +
        (A.tab === 'belum' ? '<button type="button" class="tbl" id="crTandai"' + (n && !kunci ? '' : ' disabled') + '>Tandai sudah dicetak</button>' : '') + '<label style="display:flex;gap:6px;align-items:center;font-weight:600"><input type="checkbox" id="crSemua"' + (n === L.length ? ' checked' : '') + mati + '> Pilih semua</label>' + (n > MAKS ? '<span class="sb">paling banyak ' + MAKS + ' sekali cetak</span>' : '')) + '</div>' +
        '<div style="max-height:560px;overflow:auto"><table class="tabel"><tbody>' + L.map(function (x) {
          var c = cetakan(x), k = esc(x.p + '|' + x.no);
          return '<tr><td style="width:34px;vertical-align:top"><input type="checkbox" data-cr-p="' + k + '"' + (terpilih(x) ? ' checked' : '') + mati + ' aria-label="Pilih resi ' + esc(x.resi) + '"></td><td><b>' + esc((x.b || []).map(function (y) { return (y.k ? y.k + (y.w ? ' ' + y.w : '') : y.n) + ' ×' + fmt(y.q); }).join(', ')) + '</b><small style="display:block;color:var(--abu)">resi ' + esc(x.resi) + ' · ' + wita(x.w) + (x.lewat ? ' · <b style="color:var(--merah)">dari hari sebelumnya</b>' : '') + (c ? ' · ' + (c.kali ? 'dicetak ' + (c.kali > 1 ? fmt(c.kali) + ' kali, terakhir ' : '') : 'ditandai ') + wita(c.w) + (c.oleh ? ' ' + esc(c.oleh) : '') : '') + '</small></td></tr>';
        }).join('') + '</tbody></table></div>';
    }
    A.el.innerHTML = h + '</div>';
    A.el.querySelectorAll('[data-cr-toko]').forEach(function (b) { b.onclick = function () { A.toko = b.getAttribute('data-cr-toko'); A.pesan = null; gambar(); }; });
    A.el.querySelectorAll('[data-cr-tab]').forEach(function (b) { b.onclick = function () { A.tab = b.getAttribute('data-cr-tab'); A.pesan = null; gambar(); }; });
    var ubah = function (k, v) { if (A.tab === 'belum') { if (v) delete A.lepas[k]; else A.lepas[k] = 1; } else if (v) A.pilih[k] = 1; else delete A.pilih[k]; };
    var ringkas = function () { var m = L.filter(terpilih).length, t = $('crCetak'); if (t) { t.disabled = !m; t.textContent = (A.tab === 'sudah' ? 'Cetak ulang ' : 'Cetak ') + fmt(Math.min(m, MAKS)) + ' resi'; } if ($('crTandai')) $('crTandai').disabled = !m; if ($('crSemua')) $('crSemua').checked = m === L.length; };
    A.el.querySelectorAll('[data-cr-p]').forEach(function (b) { b.onchange = function () { ubah(b.getAttribute('data-cr-p'), b.checked); ringkas(); }; });
    if ($('crSemua')) $('crSemua').onchange = function () { var v = this.checked; L.forEach(function (x) { ubah(x.p + '|' + x.no, v); }); gambar(); };
    if ($('crCetak')) $('crCetak').onclick = siapkan;
    if ($('crTandai')) $('crTandai').onclick = function () {
      var b = this, no = L.filter(terpilih).map(function (x) { return x.no; }).slice(0, 300);
      if (b.getAttribute('data-yakin') !== '1') { b.setAttribute('data-yakin', '1'); b.textContent = 'Yakin? ' + fmt(no.length) + ' resi sudah dicetak di Master Online'; return; }
      b.disabled = true; catat(no, true, A.toko);
    };
    if ($('crSelesai')) $('crSelesai').onclick = async function () { this.disabled = true; var x = A.hasil; if (await catat(x.no, false, x.p)) { x.no.forEach(function (n) { delete A.pilih[x.p + '|' + n]; }); buang(); gambar(); } };
    if ($('crLagi')) $('crLagi').onclick = cetak;
    if ($('crBatal')) $('crBatal').onclick = function () { buang(); gambar(); };
    if ($('crSegar')) $('crSegar').onclick = async function () { var b = this; b.disabled = true; b.textContent = 'Mengambil…'; var r = await rpc('kp_resi_cari'); if (r.error) { A.pesan = { buruk: true, t: r.error.message }; gambar(); return; } setTimeout(muat, 9000); };
  }

  window.CetakResi = { gambar: function (el, sb) { A.el = el; A.sb = sb; gambar(); muat(); }, _A: A };
})();
