/* =====================================================================
   BOTOL & STIKER BARU (aplikasi Produksi > Botol, stiker & packaging > Tambah botol / stiker) - 21 Des 2026, SQL 346
   Staf produksi / manajemen menambah botol atau stiker baru ke daftar. Kode dibuat otomatis (BT.. / ST..),
   nama yang sudah ada ditolak, setiap penambahan tercatat (siapa, kapan). Stok awal selalu 0.
   Data: rpc bahan_kemasan_daftar, bahan_kemasan_tambah.
   ===================================================================== */
(function () {
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  var CSS = '.bsb{max-width:760px}.bsb .kt{background:#fff;border:1px solid #e3e7ee;border-radius:14px;padding:14px 16px;margin-bottom:12px}.bsb h3{margin:0 0 6px;font-size:16px}' +
    '.bsb .kc{font-size:13px;color:#5b6777;line-height:1.45}.bsb .f{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:8px}.bsb label{font-size:12.5px;color:#5b6777;display:block}' +
    '.bsb input,.bsb select{width:100%;box-sizing:border-box;padding:9px 10px;border:1px solid #cfd8e3;border-radius:9px;font:inherit;font-size:15px;margin-top:3px}' +
    '.bsb .pen{grid-column:1/-1}.bsb .jn{display:flex;gap:8px;margin-top:3px}.bsb .jn button{flex:1;padding:10px;border:1px solid #cfd8e3;border-radius:9px;background:#fff;font:inherit;font-weight:700;color:#33415c;cursor:pointer}' +
    '.bsb .jn button[aria-pressed="true"]{background:#0C1F40;border-color:#0C1F40;color:#fff}' +
    '.bsb .bt{margin-top:10px;width:100%;padding:12px;border:0;border-radius:10px;background:#1a78a0;color:#fff;font:inherit;font-weight:700;cursor:pointer}' +
    '.bsb .bt[disabled]{opacity:.6}.bsb .ms{margin-top:8px;padding:9px 11px;border-radius:9px;font-size:14px;line-height:1.45}.bsb .ms.ok{background:#e6f4ea;color:#14532d}.bsb .ms.bad{background:#fde8e6;color:#a12b1f}' +
    '.bsb .rw{display:flex;gap:10px;justify-content:space-between;padding:7px 0;border-top:1px solid #eef1f5;font-size:14px}.bsb .rw:first-child{border-top:0}' +
    '.bsb .grp{margin-top:10px;font-weight:700;font-size:13px;color:#1c2430}.bsb .mirip{margin-top:6px;padding:8px 10px;border-radius:9px;background:#fff8ec;border:1px solid #f3c98b;color:#5c3b00;font-size:13px}' +
    '@media (max-width:560px){.bsb .f{grid-template-columns:1fr}}';
  var S = { cari: '', pesan: null, jenis: 'Botol', nama: '', sat: 'lembar', min: '', cat: '' };
  function kunci(s) { return String(s || '').replace(/^\s*(BT|ST|PG)\s*\d+\s*-\s*/i, '').toLowerCase().replace(/[^a-z0-9]/g, ''); }

  async function gambar(el, sb, opsi) {
    opsi = opsi || {};
    if (!document.getElementById('bsbCss')) { var s = document.createElement('style'); s.id = 'bsbCss'; s.textContent = CSS; document.head.appendChild(s); }
    el.innerHTML = '<div class="bsb"><div class="kt">Memuat daftar botol &amp; stiker…</div></div>';
    var r = await sb.rpc('bahan_kemasan_daftar');
    var d = r && r.data;
    if (r.error || !d || !d.ok) { el.innerHTML = '<div class="bsb"><div class="kt"><div class="ms bad">' + esc((d && d.pesan) || (r.error && r.error.message) || 'Gagal memuat.') + '</div></div></div>'; return; }
    var oleh = opsi.nama || ''; try { oleh = oleh || localStorage.getItem('bsbNama') || ''; } catch (e) { }
    var rows = d.rows || [];
    var h = '<div class="bsb"><div class="kt"><h3>Tambah botol atau stiker baru</h3>' +
      '<div class="kc">Untuk botol atau stiker yang belum ada di daftar. Kode dibuat otomatis. Setelah ditambahkan, langsung bisa dipilih di stok masuk, pengajuan pembelian, dan penyesuaian stok.</div>' +
      '<div class="f"><div class="pen"><label>Jenis</label><div class="jn"><button type="button" data-jn="Botol" aria-pressed="' + (S.jenis === 'Botol') + '">Botol</button><button type="button" data-jn="Stiker" aria-pressed="' + (S.jenis === 'Stiker') + '">Stiker</button></div></div>' +
      '<div class="pen"><label>Nama (tanpa kode)<input id="bsbNama" maxlength="70" value="' + esc(S.nama) + '" placeholder="' + (S.jenis === 'Botol' ? 'mis. Botol Suede 30ml' : 'mis. Kenka Klin 250 Ml') + '"></label><div id="bsbMirip"></div></div>' +
      (S.jenis === 'Stiker'
        ? '<div><label>Satuan<select id="bsbSat"><option value="lembar"' + (S.sat === 'lembar' ? ' selected' : '') + '>lembar</option><option value="roll"' + (S.sat === 'roll' ? ' selected' : '') + '>roll</option></select></label></div>'
        : '<div><label>Satuan<input value="pcs" disabled></label></div>') +
      '<div><label>Stok minimum (boleh kosong)<input id="bsbMin" inputmode="numeric" maxlength="9" value="' + esc(S.min) + '" placeholder="mis. 100"></label></div>' +
      '<div class="pen"><label>Catatan (boleh kosong)<input id="bsbCat" maxlength="200" value="' + esc(S.cat) + '" placeholder="mis. untuk produk apa, supplier"></label></div>' +
      '<div class="pen"><label>Nama kamu<input id="bsbOleh" maxlength="40" value="' + esc(oleh) + '"></label></div></div>' +
      '<button type="button" class="bt" id="bsbSimpan">Tambah ke daftar</button>' +
      (S.pesan ? '<div class="ms ' + S.pesan[0] + '">' + esc(S.pesan[1]) + '</div>' : '') +
      '<div class="kc" style="margin-top:8px">Stok awalnya 0. Stok bertambah saat barang datang dicatat. Kalau barangnya sudah ada di rak, isi jumlahnya lewat Penyesuaian stok produksi.</div></div>';
    if ((d.baru || []).length) h += '<div class="kt"><h3>Baru ditambahkan</h3>' + d.baru.map(function (x) {
      return '<div class="rw"><span>' + esc(x.n) + '<div class="kc">' + esc(x.j) + ' · ' + esc(x.s) + '</div></span><span class="kc">' + esc(x.w) + ' · ' + esc(x.o) + '</span></div>';
    }).join('') + '</div>';
    h += '<div class="kt"><h3>Daftar botol &amp; stiker (' + rows.length + ')</h3><input id="bsbCari" placeholder="Cari kode atau nama" value="' + esc(S.cari) + '"><div id="bsbDaftar"></div></div></div>';
    el.innerHTML = h;
    var q = function (i) { return el.querySelector('#' + i); };
    var simpanIsi = function () { S.nama = q('bsbNama').value; S.min = q('bsbMin').value; S.cat = q('bsbCat').value; if (q('bsbSat')) S.sat = q('bsbSat').value; };
    var daftar = function () {
      var c = S.cari.toLowerCase(), L = rows.filter(function (x) { return !c || x.n.toLowerCase().indexOf(c) >= 0; }), out = '', g = null;
      L.forEach(function (x) { if (x.j !== g) { g = x.j; out += '<div class="grp">' + esc(g) + '</div>'; } out += '<div class="rw"><span>' + esc(x.n) + '</span><span class="kc">' + esc(x.s || '') + '</span></div>'; });
      q('bsbDaftar').innerHTML = out || '<div class="kc" style="margin-top:8px">Tidak ada yang cocok.</div>';
    };
    // Saat mengetik: tunjukkan nama yang mirip, supaya tidak menambah barang yang sebenarnya sudah ada.
    var mirip = function () {
      var k = kunci(q('bsbNama').value), kotak = q('bsbMirip');
      if (k.length < 3) { kotak.innerHTML = ''; return; }
      var L = rows.filter(function (x) { var y = kunci(x.n); return x.j === S.jenis && (y.indexOf(k) >= 0 || k.indexOf(y) >= 0); }).slice(0, 5);
      kotak.innerHTML = L.length ? '<div class="mirip">Sudah ada yang mirip: ' + L.map(function (x) { return '<b>' + esc(x.n) + '</b>'; }).join(', ') + '. Kalau itu barang yang sama, tidak perlu ditambahkan lagi.</div>' : '';
    };
    daftar(); mirip();
    q('bsbCari').oninput = function () { S.cari = this.value; daftar(); };
    q('bsbNama').oninput = mirip;
    el.querySelectorAll('[data-jn]').forEach(function (b) { b.onclick = function () { simpanIsi(); S.jenis = b.getAttribute('data-jn'); S.pesan = null; gambar(el, sb, opsi); }; });
    var sibuk = false;
    q('bsbSimpan').onclick = async function () {
      if (sibuk) return;
      simpanIsi();
      var p = { p_jenis: S.jenis, p_nama: S.nama.trim(), p_satuan: S.jenis === 'Botol' ? 'pcs' : S.sat, p_minimum: S.min.trim(), p_catatan: S.cat.trim(), p_pengisi: q('bsbOleh').value.trim() };
      if (p.p_nama.length < 3 || p.p_pengisi.length < 2) { S.pesan = ['bad', 'Isi nama ' + S.jenis.toLowerCase() + ' dan nama kamu.']; gambar(el, sb, opsi); return; }
      if (!confirm('Tambah ' + S.jenis.toLowerCase() + ' "' + p.p_nama + '" (' + p.p_satuan + ') ke daftar?')) return;
      sibuk = true; this.disabled = true; this.textContent = 'Menyimpan…';
      try { localStorage.setItem('bsbNama', p.p_pengisi); } catch (e) { }
      var r2 = await sb.rpc('bahan_kemasan_tambah', p);
      var ok = !r2.error && r2.data && r2.data.ok;
      S.pesan = r2.error ? ['bad', 'Gagal menyimpan: ' + r2.error.message + '. Tekan Tambah sekali lagi; aman, tidak akan tercatat dua kali.'] : [ok ? 'ok' : 'bad', (r2.data && r2.data.pesan) || 'Gagal.'];
      if (ok) { S.nama = ''; S.min = ''; S.cat = ''; if (window.Lembar && window.Lembar.lupakan) window.Lembar.lupakan(); if (opsi.tersimpan) opsi.tersimpan(); }
      sibuk = false; gambar(el, sb, opsi);
    };
  }
  window.BotolBaru = { gambar: gambar };
})();
