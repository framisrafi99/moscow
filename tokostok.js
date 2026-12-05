/* =====================================================================
   PENGEMBALIAN & PENYESUAIAN STOK — Toko Offline (5 Des 2026)
   Tab 1 "Pengembalian ke gudang": barang salah ambil / tidak laku dikirim balik ke Gudang Utama.
     Stok toko langsung berkurang; stok Gudang Utama bertambah setelah Gudang Utama menekan Terima.
   Tab 2 "Penyesuaian stok": betulkan stok toko dari hitungan fisik; berlaku setelah di-ACC di Master Data.
   Server: toko_stok_daftar, toko_kembali_kirim/_putus/_daftar, toko_sesuai_ajukan_kasir, toko_sesuai_daftar_kasir.
   ===================================================================== */
(function () {
  var S = { el: null, sb: null, toko: '', nama: '', tab: 'kembali', brg: null, kb: null, ss: null, cari: '', isi: {}, warna: {},
    alasan: 'Tidak laku', cat: '', ssAlasan: '', sibuk: false, pesan: '', bad: false, tokKb: '', tokSs: '' };
  function tok() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 10); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function fmt(n) { return Math.round(Number(n) || 0).toLocaleString('id-ID'); }
  var CSS = '.ts{max-width:860px;margin:0 auto;padding:16px;color:#0F1B2A}.ts h3{margin:0 0 8px;font-size:16px}.ts .sb{font-size:13px;color:#5A6677}' +
    '.ts .ts-tab{display:flex;gap:6px;margin-bottom:12px}.ts .ts-tab a{flex:1;text-align:center;padding:10px 6px;border-radius:12px;border:1px solid #D5DEE8;color:#334;text-decoration:none;font-weight:600;background:#fff;font-size:14px}' +
    '.ts .ts-tab a.on{background:#145C34;border-color:#145C34;color:#fff}.ts .cd{background:#fff;border:1px solid #E2E8F0;border-radius:14px;padding:14px;margin-bottom:12px}' +
    '.ts input,.ts select{font:inherit;padding:9px 10px;border:1px solid #C9D6E2;border-radius:10px;width:100%;box-sizing:border-box;background:#fff}' +
    '.ts .pil{display:flex;gap:8px;flex-wrap:wrap;margin:4px 0 8px}.ts .pil label{flex:1;min-width:110px;border:1px solid #D5DEE8;border-radius:12px;padding:9px;cursor:pointer;font-weight:600}.ts .pil input{width:auto;margin-right:6px}' +
    '.ts .br{display:flex;gap:8px;align-items:center;padding:8px 0;border-bottom:1px solid #EEF2F6}.ts .br .n{flex:1;min-width:0}.ts .br .n small{display:block;color:#5A6677;font-size:12px}' +
    '.ts .br input{width:84px;text-align:right}.ts .br select{width:110px}.ts .daftar{max-height:420px;overflow:auto;margin-top:6px}' +
    '.ts .btn{margin-top:12px;width:100%;padding:12px;border:0;border-radius:12px;background:#145C34;color:#fff;font:inherit;font-weight:700;cursor:pointer}.ts .btn:disabled{opacity:.6}' +
    '.ts .btn2{padding:7px 12px;border-radius:10px;border:1px solid #F3C1BA;background:#fff;color:#7A1C12;font:inherit;font-weight:600;cursor:pointer}' +
    '.ts .msg{border-radius:12px;padding:10px 12px;margin:10px 0;font-size:14px}.ts .msg.ok{background:#EAF6EE;color:#145C34}.ts .msg.bad{background:#FDECEA;color:#7A1C12}' +
    '.ts .lb{display:inline-block;border-radius:999px;padding:2px 10px;font-size:12px;font-weight:700}.ts .ksg{color:#5A6677;font-size:14px;padding:6px 0}' +
    '.ts .rw{padding:8px 0;border-bottom:1px solid #EEF2F6;font-size:14px}.ts .rw small{color:#5A6677}.ts .ring{background:#F6F8FA;border-radius:10px;padding:8px 10px;margin-top:8px;font-size:13px}';
  var WARNA = { 'Dikirim': ['#FFF4D6', '#7A5200'], 'Menunggu': ['#FFF4D6', '#7A5200'], 'Diterima': ['#EAF6EE', '#145C34'], 'Disetujui': ['#EAF6EE', '#145C34'], 'Ditolak': ['#FDECEA', '#7A1C12'], 'Dibatalkan': ['#EEF2F6', '#4A5566'] };
  function label(st) { var w = WARNA[st] || WARNA.Dibatalkan; return '<span class="lb" style="background:' + w[0] + ';color:' + w[1] + '">' + esc(st) + '</span>'; }

  async function rpc(f, a) {
    var r = await S.sb.rpc(f, a);
    if (r.error) return { ok: false, pesan: /does not exist|Could not find the function/i.test(r.error.message) ? 'Fitur belum terpasang. Hubungi manajemen Moscow Supplies.' : r.error.message };
    return r.data || { ok: false, pesan: 'Tidak ada jawaban dari server.' };
  }
  async function muat() {
    var r = await Promise.all([rpc('toko_stok_daftar', { p_toko: S.toko }), rpc('toko_kembali_daftar', { p_toko: S.toko }), rpc('toko_sesuai_daftar_kasir', { p_toko: S.toko })]);
    S.brg = r[0]; S.kb = r[1]; S.ss = r[2]; gambar();
  }
  function bacaIsi() {
    if (!S.el) return;
    S.el.querySelectorAll('[data-q]').forEach(function (x) { S.isi[S.tab + '|' + x.getAttribute('data-q')] = x.value; });
    S.el.querySelectorAll('[data-w]').forEach(function (x) { S.warna[x.getAttribute('data-w')] = x.value; });
    var a = S.el.querySelector('input[name="tsAlasan"]:checked'); if (a) S.alasan = a.value;
    var c = S.el.querySelector('#tsCat'); if (c) S.cat = c.value;
    var s = S.el.querySelector('#tsSsAlasan'); if (s) S.ssAlasan = s.value;
  }
  function daftarBarang(semua) {
    var L = (S.brg && S.brg.list) || [], c = S.cari.trim().toLowerCase();
    L = L.filter(function (b) { return (semua || b.q > 0) && (!c || (b.n + ' ' + b.k).toLowerCase().indexOf(c) >= 0); });
    if (!L.length) return '<div class="ksg">' + (c ? 'Barang tidak ditemukan.' : semua ? 'Belum ada barang.' : 'Tidak ada barang dengan stok di toko.') + '</div>';
    return L.slice(0, 200).map(function (b) {
      var key = S.tab + '|' + b.k, v = S.isi[key] == null ? '' : S.isi[key], pw = S.tab === 'kembali' && b.w && b.w.length;
      return '<div class="br"><span class="n">' + esc(b.n) + '<small>' + esc(b.k) + ' · stok sistem ' + fmt(b.q) + '</small></span>' +
        (pw ? '<select data-w="' + esc(b.k) + '"><option value="">Warna…</option>' + b.w.map(function (w) { return '<option' + (S.warna[b.k] === w ? ' selected' : '') + '>' + esc(w) + '</option>'; }).join('') + '</select>' : '') +
        '<input type="number" inputmode="numeric" min="0" data-q="' + esc(b.k) + '" placeholder="' + (S.tab === 'kembali' ? 'jumlah' : 'fisik') + '" value="' + esc(v) + '"></div>';
    }).join('') + (L.length > 200 ? '<div class="ksg">Ketik nama barang untuk mencari yang lain.</div>' : '');
  }
  function terisi() {
    var out = [];
    Object.keys(S.isi).forEach(function (key) {
      var p = key.split('|'); if (p[0] !== S.tab || S.isi[key] === '' || S.isi[key] == null) return;
      var b = ((S.brg && S.brg.list) || []).filter(function (x) { return x.k === p[1]; })[0]; if (!b) return;
      out.push({ k: b.k, n: b.n, sis: b.q, v: Math.round(Number(S.isi[key])), w: S.warna[b.k] || '', pw: b.w && b.w.length });
    });
    return out;
  }
  function gambar() {
    var el = S.el; if (!el) return;
    var h = '<div class="ts"><div class="ts-tab"><a href="#" data-ts="tab" data-t="kembali" class="' + (S.tab === 'kembali' ? 'on' : '') + '">Pengembalian ke gudang</a>' +
      '<a href="#" data-ts="tab" data-t="sesuai" class="' + (S.tab === 'sesuai' ? 'on' : '') + '">Penyesuaian stok</a></div>';
    if (!S.brg) { el.innerHTML = h + '<div class="cd"><div class="ksg">Memuat…</div></div></div>'; return; }
    if (!S.brg.ok) { el.innerHTML = h + '<div class="msg bad">' + esc(S.brg.pesan) + '</div></div>'; return; }
    var dipilih = terisi();
    if (S.tab === 'kembali') {
      h += '<div class="cd"><h3>Kirim barang kembali ke Gudang Utama</h3><p class="sb" style="margin:0 0 8px">Untuk barang yang salah ambil atau tidak laku. Stok toko langsung berkurang; stok Gudang Utama bertambah setelah Gudang Utama menerima barangnya.</p>' +
        '<div class="pil">' + ['Salah ambil', 'Tidak laku', 'Lainnya'].map(function (a) { return '<label><input type="radio" name="tsAlasan" value="' + a + '"' + (S.alasan === a ? ' checked' : '') + '>' + a + '</label>'; }).join('') + '</div>' +
        '<input id="tsCat" maxlength="160" placeholder="' + (S.alasan === 'Lainnya' ? 'Tulis alasannya (wajib)' : 'Catatan (boleh kosong)') + '" value="' + esc(S.cat) + '">' +
        '<input id="tsCari" style="margin-top:10px" placeholder="Cari barang…" value="' + esc(S.cari) + '"><div class="daftar" id="tsDaftar">' + daftarBarang(false) + '</div>' +
        '<div class="ring" id="tsRing">' + ringkas(dipilih) + '</div>' +
        '<button class="btn" data-ts="kirim"' + (S.sibuk ? ' disabled' : '') + '>' + (S.sibuk ? 'Mengirim…' : 'Kirim ke Gudang Utama') + '</button>' +
        (S.pesan ? '<div class="msg ' + (S.bad ? 'bad' : 'ok') + '">' + esc(S.pesan) + '</div>' : '') + '</div>';
      var K = (S.kb && S.kb.list) || [];
      h += '<div class="cd"><h3>Pengembalian 60 hari terakhir</h3>' + (K.length ? K.map(function (x) {
        return '<div class="rw"><b>' + esc(x.no) + '</b> ' + label(x.st) + ' <small>' + esc(x.t) + ' · ' + esc(x.alasan) + (x.catatan ? ' - ' + esc(x.catatan) : '') + '</small><br>' +
          x.items.map(function (i) { return esc(i.n) + (i.w ? ' (' + esc(i.w) + ')' : '') + ': ' + fmt(i.q) + (x.st === 'Diterima' && i.qt != null && Number(i.qt) !== Number(i.q) ? ' <b style="color:#B42318">(diterima ' + fmt(i.qt) + ')</b>' : '') + ' pcs'; }).join(' · ') +
          (x.cp ? '<br><small>Gudang: ' + esc(x.cp) + '</small>' : '') +
          (x.st === 'Dikirim' ? '<div style="margin-top:6px"><button class="btn2" data-ts="batal" data-no="' + esc(x.no) + '"' + (S.sibuk ? ' disabled' : '') + '>Batalkan (barang belum dibawa ke gudang)</button></div>' : '') + '</div>';
      }).join('') : '<div class="ksg">Belum ada pengembalian.</div>') + '</div>';
    } else {
      h += '<div class="cd"><h3>Ajukan penyesuaian stok</h3><p class="sb" style="margin:0 0 8px">Isi jumlah fisik barang yang stoknya beda dengan sistem. Stok baru berubah setelah di-ACC manajemen Moscow Supplies. Barang yang datang dari Gudang Utama dicatat lewat pengajuan/Terima barang, bukan di sini.</p>' +
        '<input id="tsCari" placeholder="Cari barang…" value="' + esc(S.cari) + '"><div class="daftar" id="tsDaftar">' + daftarBarang(true) + '</div>' +
        '<div class="ring" id="tsRing">' + ringkas(dipilih) + '</div>' +
        '<input id="tsSsAlasan" style="margin-top:10px" maxlength="140" placeholder="Alasan selisih (wajib), contoh: barang rusak dibuang" value="' + esc(S.ssAlasan) + '">' +
        '<button class="btn" data-ts="ajukan"' + (S.sibuk ? ' disabled' : '') + '>' + (S.sibuk ? 'Mengirim…' : 'Kirim ajuan penyesuaian') + '</button>' +
        (S.pesan ? '<div class="msg ' + (S.bad ? 'bad' : 'ok') + '">' + esc(S.pesan) + '</div>' : '') + '</div>';
      var A = (S.ss && S.ss.list) || [];
      h += '<div class="cd"><h3>Ajuan penyesuaian 45 hari terakhir</h3>' + (A.length ? A.map(function (x) {
        return '<div class="rw"><b>' + esc(x.n) + '</b> ' + label(x.st) + '<br><small>' + esc(x.no) + ' · ' + esc(x.t) + ' · sistem ' + fmt(x.sis) + ' → fisik ' + fmt(x.fis) + ' (' + (x.sel > 0 ? '+' : '') + fmt(x.sel) + ') · ' + esc(x.alasan) + (x.cm ? ' · Manajemen: ' + esc(x.cm) : '') + '</small></div>';
      }).join('') : '<div class="ksg">Belum ada ajuan.</div>') + '</div>';
    }
    el.innerHTML = h + '</div>';
  }
  function ringkas(L) {
    if (!L.length) return S.tab === 'kembali' ? 'Belum ada barang yang diisi jumlahnya.' : 'Belum ada jumlah fisik yang diisi.';
    return L.map(function (x) {
      if (S.tab === 'kembali') return esc(x.n) + (x.w ? ' (' + esc(x.w) + ')' : '') + ': <b>' + fmt(x.v) + '</b> pcs';
      var s = x.v - x.sis; return esc(x.n) + ': ' + fmt(x.sis) + ' → <b>' + fmt(x.v) + '</b> (' + (s > 0 ? '+' : '') + fmt(s) + ')';
    }).join('<br>');
  }
  async function kirim() {
    bacaIsi(); if (S.sibuk) return;
    var L = terisi().filter(function (x) { return x.v > 0; });
    if (!L.length) return pesan('Isi jumlah barang yang dikembalikan.', true);
    for (var i = 0; i < L.length; i++) {
      if (L[i].v > L[i].sis) return pesan('Stok ' + L[i].n + ' di sistem hanya ' + fmt(L[i].sis) + ' pcs.', true);
      if (L[i].pw && !L[i].w) return pesan('Pilih warna untuk ' + L[i].n + '.', true);
    }
    if (S.alasan === 'Lainnya' && S.cat.trim().length < 3) return pesan('Tulis alasan pengembaliannya.', true);
    if (!confirm('Kirim ke Gudang Utama (' + S.alasan + '):\n' + L.map(function (x) { return '• ' + x.n + (x.w ? ' (' + x.w + ')' : '') + ': ' + x.v + ' pcs'; }).join('\n') + '\n\nStok toko langsung berkurang.')) return;
    if (!S.tokKb) S.tokKb = tok();
    S.sibuk = true; S.pesan = ''; gambar();
    var r = await rpc('toko_kembali_kirim', { p: { toko: S.toko, alasan: S.alasan, catatan: S.cat, oleh: S.nama, token: S.tokKb, items: L.map(function (x) { return { k: x.k, w: x.w, q: x.v }; }) } });
    S.sibuk = false;
    if (!r.ok) return pesan(r.pesan, true);
    S.tokKb = ''; S.cat = ''; bersihkan(); S.pesan = r.pesan; S.bad = false; await muat();
  }
  async function ajukan() {
    bacaIsi(); if (S.sibuk) return;
    var L = terisi().filter(function (x) { return isFinite(x.v) && x.v >= 0; });
    if (!L.length) return pesan('Isi jumlah fisik barang yang mau disesuaikan.', true);
    var beda = L.filter(function (x) { return x.v !== Math.round(x.sis); });
    if (!beda.length) return pesan('Semua jumlah sudah sama dengan stok sistem.', true);
    if (S.ssAlasan.trim().length < 5) return pesan('Tulis alasan selisihnya.', true);
    if (!confirm('Kirim ajuan penyesuaian:\n' + beda.map(function (x) { var s = x.v - x.sis; return '• ' + x.n + ': ' + x.sis + ' → ' + x.v + ' (' + (s > 0 ? '+' : '') + s + ')'; }).join('\n'))) return;
    if (!S.tokSs) S.tokSs = tok();
    S.sibuk = true; S.pesan = ''; gambar();
    var r = await rpc('toko_sesuai_ajukan_kasir', { p: { toko: S.toko, alasan: S.ssAlasan, nama: S.nama, token: S.tokSs, items: beda.map(function (x) { return { k: x.k, fisik: x.v }; }) } });
    S.sibuk = false;
    if (!r.ok) return pesan(r.pesan, true);
    S.tokSs = ''; S.ssAlasan = ''; bersihkan(); S.pesan = r.pesan; S.bad = false; await muat();
  }
  async function batal(no) {
    if (S.sibuk || !confirm('Batalkan pengembalian ' + no + '? Stok kembali ke toko.')) return;
    S.sibuk = true; gambar();
    var r = await rpc('toko_kembali_putus', { p: { no: no, aksi: 'batal', toko: S.toko } });
    S.sibuk = false; S.pesan = r.pesan || ''; S.bad = !r.ok; await muat();
  }
  function bersihkan() { var t = S.tab; Object.keys(S.isi).forEach(function (k) { if (k.indexOf(t + '|') === 0) delete S.isi[k]; }); if (t === 'kembali') S.warna = {}; }
  function pesan(t, bad) { S.pesan = t; S.bad = !!bad; gambar(); }

  function pasang(el) {
    if (el.dataset.ts) return; el.dataset.ts = '1';
    el.addEventListener('click', function (e) {
      var t = e.target.closest && e.target.closest('[data-ts]'); if (!t || t === el) return;
      var a = t.getAttribute('data-ts'); e.preventDefault();
      if (a === 'tab') { bacaIsi(); S.tab = t.getAttribute('data-t'); S.cari = ''; S.pesan = ''; gambar(); }
      else if (a === 'kirim') kirim(); else if (a === 'ajukan') ajukan(); else if (a === 'batal') batal(t.getAttribute('data-no'));
    });
    el.addEventListener('input', function (e) {
      var x = e.target;
      if (x.id === 'tsCari') { bacaIsi(); S.cari = x.value; var d = document.getElementById('tsDaftar'); if (d) d.innerHTML = daftarBarang(S.tab === 'sesuai'); return; }
      if (x.hasAttribute('data-q')) { S.isi[S.tab + '|' + x.getAttribute('data-q')] = x.value; var r = document.getElementById('tsRing'); if (r) r.innerHTML = ringkas(terisi()); }
      if (x.id === 'tsCat') S.cat = x.value; if (x.id === 'tsSsAlasan') S.ssAlasan = x.value;
    });
    el.addEventListener('change', function (e) {
      var x = e.target;
      if (x.name === 'tsAlasan') { bacaIsi(); S.pesan = ''; gambar(); }
      if (x.hasAttribute('data-w')) { S.warna[x.getAttribute('data-w')] = x.value; var r = document.getElementById('tsRing'); if (r) r.innerHTML = ringkas(terisi()); }
    });
  }
  window.TokoStok = {
    buka: function (el, sb, toko, nama) {
      if (!document.getElementById('tsCss')) { var st = document.createElement('style'); st.id = 'tsCss'; st.textContent = CSS; document.head.appendChild(st); }
      S.el = el; S.sb = sb; S.nama = nama || '';
      if (S.toko !== toko) { S.toko = toko; S.isi = {}; S.warna = {}; }
      S.brg = null; S.pesan = ''; pasang(el); gambar(); muat();
    }
  };
})();
