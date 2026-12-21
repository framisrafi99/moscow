/*
 * Moscow Supplies - Gudang Utama: Ubah varian produk (21 Des 2026).
 * Tambah warna baru, nonaktifkan warna lama (tidak dihapus: sisa stoknya tetap bisa dijual dan dihitung), atau aktifkan lagi.
 * Bisa untuk beberapa produk sekaligus (mis. M01, M02, M03, M04). Data: rpc produk_varian_daftar, simpan: rpc produk_varian_ubah.
 */
(function () {
  'use strict';
  var AKSI = [
    ['tambah', 'Tambah warna baru', 'Warna baru langsung muncul di semua form (produksi, order, kasir, toko).'],
    ['nonaktif', 'Nonaktifkan warna', 'Warna tidak diproduksi dan tidak bisa dipesan lagi. Sisa stoknya tetap bisa dijual, dikirim, dan dihitung sampai habis. Tidak dihapus.'],
    ['aktif', 'Aktifkan lagi', 'Warna yang pernah dinonaktifkan dipakai lagi seperti biasa.']
  ];
  var S = { el: null, sb: null, d: null, aksi: 'tambah', pilih: {}, warna: '', alasan: '', staf: '', kat: '', cari: '', cek: false, sibuk: false, pesan: null, tok: '', memuat: false };
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function f(n) { return Math.round(Number(n) || 0).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.'); }
  function token() { return 'vrgu-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }
  function rapi(w) { return String(w || '').replace(/-/g, ' ').replace(/\s+/g, ' ').trim().toUpperCase(); }
  var CSS = '.vrg{max-width:900px;margin:0 auto;padding:16px 16px 40px}.vrg h2{margin:0 0 4px;font-size:19px;font-weight:800}.vrg .sb{font-size:13px;color:var(--abu)}' +
    '.vrg .lgk{border:1px solid var(--garis2);border-radius:14px;padding:12px;margin:12px 0;background:#F8FAFC;display:grid;gap:10px}' +
    '.vrg .lgk h3{margin:0;font-size:14px}.vrg .lgk label{display:grid;gap:4px;font-size:13px;color:var(--abu)}' +
    '.vrg .pil{display:flex;gap:6px;flex-wrap:wrap}.vrg .pil button{border:1px solid var(--garis2);background:#fff;border-radius:999px;padding:7px 12px;font:inherit;font-size:14px;cursor:pointer}' +
    '.vrg .pil button.on{background:var(--biru,#1F4E8C);border-color:var(--biru,#1F4E8C);color:#fff}' +
    '.vrg .alat{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin:4px 0 8px}.vrg .alat input{flex:1 1 180px}.vrg .alat select{flex:0 0 auto}' +
    '.vrg .lgk .brg{display:flex;gap:10px;align-items:flex-start;border-top:1px solid var(--garis2);padding:10px 0;cursor:pointer;color:inherit;font-size:14px}.vrg .brg:first-child{border-top:0}' +
    '.vrg .brg input{margin-top:3px;width:18px;height:18px;flex:0 0 auto}.vrg .brg .n{flex:1;min-width:0}.vrg .brg .n b{font-size:14px}.vrg .brg .n .kd{color:var(--abu);font-size:13px;margin-right:6px}' +
    '.vrg .chip{display:inline-block;font-size:11.5px;border-radius:999px;padding:2px 8px;margin:4px 4px 0 0;background:#EEF2F7;color:#334155}' +
    '.vrg .chip.x{background:#fff;border:1px dashed #C4CDD8;color:#8A96A6;text-decoration:line-through}.vrg .chip.x i{font-style:normal;text-decoration:none;display:inline-block;margin-left:3px}' +
    '.vrg .chip.cocok{background:#FFF4D6;color:#7A5300}' +
    '.vrg .ring{border:1px solid #F3D27A;background:#FFFBEF;border-radius:12px;padding:10px 12px;font-size:14px}.vrg .ring ul{margin:6px 0 0 18px;padding:0}' +
    '.vrg .log{font-size:13px}.vrg .log div{border-top:1px solid var(--garis2);padding:7px 0}.vrg .log small{color:var(--abu)}';

  async function muat() {
    if (S.memuat) return; S.memuat = true; gambar();
    try {
      var r = await S.sb.rpc('produk_varian_daftar');
      if (r.error) throw new Error(r.error.message);
      if (!r.data || !r.data.ok) throw new Error((r.data && r.data.pesan) || 'Data tidak terbaca.');
      S.d = r.data;
      if (!S.kat) { var k0 = (S.d.produk[0] || {}).kat; S.kat = S.d.produk.some(function (p) { return p.kat === 'Produk Cat Moscow'; }) ? 'Produk Cat Moscow' : (k0 || ''); }
    } catch (e) { S.pesan = { ok: false, t: 'Gagal memuat daftar: ' + e.message }; }
    S.memuat = false; gambar();
  }
  function produk() { return (S.d && S.d.produk) || []; }
  function dipilih() { return produk().filter(function (p) { return S.pilih[p.k]; }); }
  // ringkasan apa yang akan terjadi per produk (sama dengan aturan di server)
  function rencana() {
    var w = rapi(S.warna), out = { ubah: [], lewat: [] };
    if (!w) return out;
    dipilih().forEach(function (p) {
      var a = p.a || [], x = p.x || [];
      if (S.aksi === 'tambah') {
        if (a.indexOf(w) !== -1) out.lewat.push(p.k + ': ' + w + ' sudah ada');
        else if (x.indexOf(w) !== -1) out.lewat.push(p.k + ': ' + w + ' nonaktif, pakai "Aktifkan lagi"');
        else out.ubah.push(p);
      } else if (S.aksi === 'nonaktif') {
        if (x.indexOf(w) !== -1) out.lewat.push(p.k + ': sudah nonaktif');
        else if (a.indexOf(w) === -1) out.lewat.push(p.k + ': tidak punya warna ' + w);
        else if (a.length <= 1) out.lewat.push(p.k + ': harus tersisa minimal 1 warna aktif');
        else out.ubah.push(p);
      } else {
        if (x.indexOf(w) === -1) out.lewat.push(p.k + ': ' + w + ' tidak sedang nonaktif');
        else out.ubah.push(p);
      }
    });
    return out;
  }
  function pilihanWarna() {
    // untuk nonaktif / aktif: warna yang dimiliki produk yang dicentang
    var ada = {}, list = [];
    dipilih().forEach(function (p) { (S.aksi === 'aktif' ? (p.x || []) : (p.a || [])).forEach(function (w) { if (!ada[w]) { ada[w] = 1; list.push(w); } }); });
    return list.sort();
  }
  function gambar() {
    var el = S.el; if (!el) return;
    var semua = produk(), katList = [];
    semua.forEach(function (p) { if (katList.indexOf(p.kat) === -1) katList.push(p.kat); });
    var q = S.cari.trim().toLowerCase(), w = rapi(S.warna);
    var tampil = semua.filter(function (p) { return (!S.kat || p.kat === S.kat) && (!q || (p.k + ' ' + p.n).toLowerCase().indexOf(q) !== -1); });
    var pil = dipilih(), ax = AKSI.filter(function (a) { return a[0] === S.aksi; })[0];
    var h = '<div class="vrg"><h2>Ubah varian produk</h2><div class="sb">Tambah warna baru, nonaktifkan warna yang diganti, atau aktifkan lagi. Bisa beberapa produk sekaligus.</div>';
    if (S.pesan) h += '<div class="msg ' + (S.pesan.ok ? 'ok' : 'bad') + '" style="margin-top:10px">' + esc(S.pesan.t) + '</div>';

    // langkah 1: mau apa
    h += '<div class="lgk"><h3>1. Mau apa?</h3><div class="pil">' + AKSI.map(function (a) {
      return '<button type="button" data-aksi="' + a[0] + '" class="' + (a[0] === S.aksi ? 'on' : '') + '">' + esc(a[1]) + '</button>'; }).join('') + '</div>' +
      '<div class="sb">' + esc(ax[2]) + '</div></div>';

    // langkah 2: centang produk
    h += '<div class="lgk"><h3>2. Centang produknya <span class="sb">(' + pil.length + ' dipilih)</span></h3>' +
      '<div class="alat"><select class="isian" data-a="kat">' + katList.map(function (k) { return '<option value="' + esc(k) + '"' + (k === S.kat ? ' selected' : '') + '>' + esc(k.replace(/^Produk /, '')) + '</option>'; }).join('') + '</select>' +
      '<input class="isian" data-a="cari" placeholder="Cari kode atau nama…" value="' + esc(S.cari) + '"></div>';
    if (S.memuat && !S.d) h += '<div class="sb">Memuat…</div>';
    else if (!tampil.length) h += '<div class="sb">Tidak ada produk berwarna yang cocok.</div>';
    else h += '<div>' + tampil.map(function (p) {
      var stok = p.s || {};
      return '<label class="brg"><input type="checkbox" data-k="' + esc(p.k) + '"' + (S.pilih[p.k] ? ' checked' : '') + '><div class="n"><span class="kd">' + esc(p.k) + '</span><b>' + esc(p.n) + '</b><div>' +
        (p.a || []).map(function (x) { return '<span class="chip' + (w && x === w ? ' cocok' : '') + '">' + esc(x) + '</span>'; }).join('') +
        (p.x || []).map(function (x) { return '<span class="chip x' + (w && x === w ? ' cocok' : '') + '" title="Nonaktif">' + esc(x) + '<i>nonaktif' + (stok[x] ? ' · stok GU ' + f(stok[x]) : '') + '</i></span>'; }).join('') +
        '</div></div></label>';
    }).join('') + '</div>';
    h += '</div>';

    // langkah 3: warna + alasan
    var opsi = S.aksi === 'tambah' ? [] : pilihanWarna();
    h += '<div class="lgk"><h3>3. Warnanya</h3>' +
      (S.aksi === 'tambah'
        ? '<label>Nama warna baru<input class="isian" data-p="warna" maxlength="40" value="' + esc(S.warna) + '" placeholder="Contoh: Ochre"></label>'
        : (pil.length
            ? '<label>Pilih warna<select class="isian" data-p="warna"><option value="">– pilih –</option>' + opsi.map(function (x) { return '<option' + (x === w ? ' selected' : '') + '>' + esc(x) + '</option>'; }).join('') + '</select></label>'
            : '<div class="sb">Centang produknya dulu, pilihan warnanya muncul di sini.</div>')) +
      '<label>Alasan<input class="isian" data-p="alasan" maxlength="200" value="' + esc(S.alasan) + '" placeholder="' + (S.aksi === 'nonaktif' ? 'Contoh: diganti warna Ochre' : 'Contoh: warna baru pengganti Gold Yellow') + '"></label>' +
      '<label>Nama staf<input class="isian" data-p="staf" maxlength="40" value="' + esc(S.staf) + '"></label></div>';

    // ringkasan sebelum simpan
    var rc = rencana();
    if (w && pil.length) {
      h += '<div class="ring"><b>' + (rc.ubah.length ? esc(ax[1]) + ' ' + esc(w) + ' di ' + rc.ubah.length + ' produk:' : 'Tidak ada yang akan berubah.') + '</b>' +
        (rc.ubah.length ? '<ul>' + rc.ubah.map(function (p) { return '<li>' + esc(p.k) + ' · ' + esc(p.n) + '</li>'; }).join('') + '</ul>' : '') +
        (rc.lewat.length ? '<div class="sb" style="margin-top:6px">Dilewati: ' + rc.lewat.map(esc).join('; ') + '</div>' : '') + '</div>';
    }
    var siap = rc.ubah.length > 0 && S.alasan.trim().length >= 5 && S.staf.trim().length >= 2;
    h += '<div class="aksi-baris" style="margin-top:12px"><button type="button" class="tbl pri" data-a="simpan"' + (!siap || S.sibuk ? ' disabled' : '') + '>' +
      (S.sibuk ? 'Menyimpan…' : (S.cek ? 'Ya, simpan sekarang' : 'Simpan')) + '</button>' + (S.cek ? '<button type="button" class="tbl" data-a="batal">Batal</button>' : '') + '</div>' +
      (S.cek ? '<div class="sb" style="margin-top:6px">Cek lagi ringkasan di atas. Perubahan langsung berlaku di semua aplikasi.</div>' : '') +
      (!siap && w && rc.ubah.length ? '<div class="sb" style="margin-top:6px">Isi alasan (minimal 5 huruf) dan nama staf.</div>' : '');

    // riwayat
    var log = (S.d && S.d.log) || [];
    h += '<h3 style="margin:22px 0 4px;font-size:15px">Riwayat perubahan</h3>' + (log.length ? '<div class="log">' + log.slice(0, 20).map(function (x) {
      var nm = x.a === 'tambah' ? 'Tambah' : (x.a === 'nonaktif' ? 'Nonaktifkan' : 'Aktifkan lagi');
      return '<div><b>' + esc(nm) + ' ' + esc(x.w) + '</b> · ' + esc(x.k) + '<br><small>' + esc(x.t) + ' · ' + esc(x.o) + ' · ' + esc(x.al) + '</small></div>'; }).join('') + '</div>' : '<div class="sb">Belum ada perubahan.</div>');
    el.innerHTML = h + '</div>';

    el.querySelectorAll('[data-aksi]').forEach(function (b) { b.onclick = function () { S.aksi = b.getAttribute('data-aksi'); S.warna = ''; S.cek = false; S.pesan = null; gambar(); }; });
    el.querySelectorAll('[data-k]').forEach(function (c) { c.onchange = function () { S.pilih[c.getAttribute('data-k')] = c.checked; S.cek = false; if (S.aksi !== 'tambah' && pilihanWarna().indexOf(rapi(S.warna)) === -1) S.warna = ''; gambar(); }; });
    var kt = el.querySelector('[data-a="kat"]'); if (kt) kt.onchange = function () { S.kat = kt.value; gambar(); };
    var c = el.querySelector('[data-a="cari"]');
    if (c) c.oninput = function () { var p = c.selectionStart; S.cari = c.value; gambar(); var c2 = el.querySelector('[data-a="cari"]'); if (c2) { c2.focus(); try { c2.setSelectionRange(p, p); } catch (e) { } } };
    el.querySelectorAll('[data-p]').forEach(function (i) {
      var ev = i.tagName === 'SELECT' ? 'onchange' : 'oninput';
      i[ev] = function () {
        var k = i.getAttribute('data-p'), pos = i.selectionStart;
        S[k] = i.value; S.cek = false; gambar();
        if (i.tagName !== 'SELECT') { var i2 = el.querySelector('[data-p="' + k + '"]'); if (i2) { i2.focus(); try { i2.setSelectionRange(pos, pos); } catch (e) { } } }
      };
    });
    var sv = el.querySelector('[data-a="simpan"]'); if (sv) sv.onclick = simpan;
    var bt = el.querySelector('[data-a="batal"]'); if (bt) bt.onclick = function () { S.cek = false; gambar(); };
  }
  async function simpan() {
    if (S.sibuk) return;
    if (!S.cek) { S.cek = true; S.tok = token(); gambar(); return; }   // klik pertama: tampilkan konfirmasi
    var rc = rencana();
    S.sibuk = true; S.pesan = null; gambar();
    var r; try {
      r = await S.sb.rpc('produk_varian_ubah', { p_kode: rc.ubah.map(function (p) { return p.k; }), p_aksi: S.aksi, p_warna: S.warna, p_alasan: S.alasan, p_staf: S.staf, p_token: S.tok });
    } catch (e) { r = { error: e }; }
    S.sibuk = false; S.cek = false;
    var d = r && r.data;
    if (r.error || !d) { S.pesan = { ok: false, t: 'Gagal menyimpan: ' + ((r.error && r.error.message) || 'coba lagi.') }; gambar(); return; }
    S.pesan = { ok: !!d.ok, t: d.pesan };
    if (d.ok) { S.pilih = {}; S.warna = ''; S.alasan = ''; S.d = null; try { if (window.Lembar && Lembar.lupakan) Lembar.lupakan(); } catch (e) { } await muat(); }
    else gambar();
  }
  window.VarianGU = {
    gambar: function (el, sb, opsi) {
      S.el = el; S.sb = sb; if (!S.staf) S.staf = (opsi && opsi.nama) || '';
      if (!document.getElementById('vrgCss')) { var st = document.createElement('style'); st.id = 'vrgCss'; st.textContent = CSS; document.head.appendChild(st); }
      gambar(); muat();
    }
  };
})();
