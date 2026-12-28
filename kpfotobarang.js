/* =====================================================================
   FOTO BARANG (Kantor Packing › Produk & harga) - 28 Des 2026
   Foto yang tampil di Kemas paket saat scan benar. Barang yang belum punya foto khusus di toko bisa diupload di sini, tombolnya di sebelah nama barang.
   Foto ini hanya untuk aplikasi, tidak dikirim ke Shopee, Tokopedia, atau Lazada. Data: rpc kp_foto_kemas, kp_foto_simpan, bucket foto-barang (sql/395).
   ===================================================================== */
(function () {
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function $(i) { return document.getElementById(i); }
  var A = { el: null, sb: null, d: null, cari: '', lihat: 'kosong', pesan: null, u: null, sibuk: false }, AK = ' style="background:var(--navy,#172434);color:#fff;border-color:var(--navy,#172434)"';
  function kunci(x) { return x.k + '|' + x.w; }
  function mini(u, s) { return u ? '<img src="' + esc(/shopee/.test(u) ? u + '_tn' : u) + '" alt="" loading="lazy" referrerpolicy="no-referrer" width="' + s + '" height="' + s + '" style="width:' + s + 'px;height:' + s + 'px;object-fit:contain;border-radius:8px;border:1px solid var(--garis);background:#fff">' : '<span style="display:inline-flex;width:' + s + 'px;height:' + s + 'px;align-items:center;justify-content:center;border:1px dashed var(--abu);border-radius:8px;color:var(--abu);font-size:12px">kosong</span>'; }

  async function rpc(n, a) { try { return await A.sb.rpc(n, a); } catch (e) { return { error: { message: 'Internet terputus.' } }; } }
  async function muat() {
    var r = await rpc('kp_foto_kemas');
    if (r.error) A.pesan = { buruk: true, t: 'Daftar foto gagal dimuat: ' + r.error.message }; else A.d = r.data || []; gambar();
  }
  async function kecilkan(f) {   // persegi 600 px, tepi putih, supaya ringan saat scan
    var g = await createImageBitmap(f, { imageOrientation: 'from-image' }), S = 600, c = document.createElement('canvas'); c.width = c.height = S;
    var x = c.getContext('2d'), z = Math.min(S / g.width, S / g.height), w = g.width * z, h = g.height * z; x.fillStyle = '#fff'; x.fillRect(0, 0, S, S); x.drawImage(g, (S - w) / 2, (S - h) / 2, w, h); if (g.close) g.close();
    return await new Promise(function (ya) { c.toBlob(ya, 'image/jpeg', 0.82); });
  }
  async function pilih(k, f) {
    if (!f || A.sibuk) return; batal(true);
    try { var b = await kecilkan(f); if (!b) throw 0; A.u = { k: k, b: b, url: URL.createObjectURL(b) }; A.pesan = null; } catch (e) { A.pesan = { buruk: true, t: 'Foto itu tidak bisa dibaca. Pakai foto JPG atau PNG.' }; }
    gambar();
  }
  function batal(diam) { if (A.u) { URL.revokeObjectURL(A.u.url); A.u = null; } if (!diam) gambar(); }
  async function simpan() {
    var U = A.u; if (!U || A.sibuk) return; A.sibuk = true; gambar();
    var x = A.d.filter(function (y) { return kunci(y) === U.k; })[0];
    if (!U.nama) U.nama = (x.k + '-' + (x.w || 'x')).toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 50) + '-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7) + '.jpg';
    var salah = '';
    if (!U.naik) { try { var z = await A.sb.storage.from('foto-barang').upload(U.nama, U.b, { contentType: 'image/jpeg', upsert: false }); if (z.error && !/exist|duplicate/i.test(z.error.message)) salah = z.error.message; else U.naik = true; } catch (e) { salah = 'Internet terputus.'; } }
    if (!salah) { var r = await rpc('kp_foto_simpan', { p_kode: x.k, p_warna: x.w, p_berkas: U.nama }); if (r.error || !r.data.ok) salah = r.error ? r.error.message : r.data.pesan; }
    A.sibuk = false;
    if (salah) { A.pesan = { buruk: true, t: 'Foto belum tersimpan: ' + salah.replace(/[.\s]*$/, "") + '. Tekan Simpan lagi.' }; return gambar(); }
    batal(true); A.pesan = { t: 'Foto ' + x.k + (x.w ? ' ' + x.w : '') + ' tersimpan dan langsung dipakai di Kemas paket.' }; await muat();
  }
  async function lepas(k) {
    if (A.sibuk) return; var x = A.d.filter(function (y) { return kunci(y) === k; })[0]; if (!x || !confirm('Hapus foto upload ' + x.k + (x.w ? ' ' + x.w : '') + '? Aplikasi kembali memakai foto toko kalau ada.')) return;
    A.sibuk = true; var r = await rpc('kp_foto_simpan', { p_kode: x.k, p_warna: x.w, p_berkas: null }); A.sibuk = false;
    A.pesan = r.error || !r.data.ok ? { buruk: true, t: 'Belum terhapus: ' + (r.error ? r.error.message : r.data.pesan) } : { t: 'Foto upload dihapus.' }; await muat();
  }
  function baris(x) {
    var k = kunci(x), U = A.u && A.u.k === k ? A.u : null, tb;
    if (U) tb = '<button type="button" class="tbl pri" id="fbSimpan"' + (A.sibuk ? ' disabled' : '') + '>' + (A.sibuk ? 'Menyimpan…' : 'Simpan foto ini') + '</button> <button type="button" class="tbl" id="fbBatal"' + (A.sibuk ? ' disabled' : '') + '>Batal</button>';
    else tb = '<label class="tbl' + (x.f ? '' : ' pri') + '" style="display:inline-flex;align-items:center;justify-content:center;cursor:pointer;position:relative">' + (x.f ? 'Ganti foto' : 'Upload foto') + '<input type="file" accept="image/*" data-fb="' + esc(k) + '" style="position:absolute;width:1px;height:1px;opacity:0"' + (A.sibuk ? ' disabled' : '') + '></label>' + (x.s ? ' <button type="button" class="tbl" data-fb-x="' + esc(k) + '">Hapus</button>' : '');
    return '<li style="display:flex;gap:14px;align-items:center;flex-wrap:wrap;padding:10px 2px;border-top:1px solid var(--garis)">' + mini(U ? U.url : x.f, U ? 150 : 64) + '<span style="flex:1;min-width:150px"><b>' + esc(x.k + (x.w ? ' ' + x.w : '')) + '</b><small style="display:block;color:var(--abu)">' + esc(x.n || '') + '</small><small style="display:block;color:var(--abu)">' + (U ? 'Pastikan foto ini memang ' + esc(x.k + (x.w ? ' ' + x.w : '')) + '.' : (x.q ? 'terjual ' + x.q.toLocaleString('id-ID') + ' dalam 30 hari' : 'tidak terjual online 30 hari ini') + (x.s ? ' · diupload ' + esc(x.o || '') : '')) + '</small></span><span>' + tb + '</span></li>';
  }
  function daftar() {
    var q = A.cari.trim().toLowerCase().split(/\s+/).filter(Boolean), L = A.d.filter(function (x) { if (A.lihat === 'kosong' && x.f && !(A.u && A.u.k === kunci(x))) return false; var t = (x.k + ' ' + x.w + ' ' + (x.n || '')).toLowerCase(); return q.every(function (z) { return t.indexOf(z) > -1; }); });
    return L.length ? '<ul style="list-style:none;margin:0;padding:0;max-height:620px;overflow:auto">' + L.map(baris).join('') + '</ul>' : '<div class="ksg">' + (q.length ? 'Tidak ada barang yang cocok.' : 'Semua barang sudah punya foto.') + '</div>';
  }
  function isi() {
    var e = $('fbDaftar'); if (!e) return; var u = e.firstChild, y = u && u.scrollTop || 0; e.innerHTML = daftar(); if (e.firstChild) e.firstChild.scrollTop = y;
    e.querySelectorAll('[data-fb]').forEach(function (i) { i.onchange = function () { pilih(i.getAttribute('data-fb'), i.files[0]); }; });
    e.querySelectorAll('[data-fb-x]').forEach(function (b) { b.onclick = function () { lepas(b.getAttribute('data-fb-x')); }; });
    if ($('fbSimpan')) $('fbSimpan').onclick = simpan; if ($('fbBatal')) $('fbBatal').onclick = function () { batal(); };
  }
  function gambar() {
    if (!A.el || !A.el.isConnected) return;
    var ps = A.pesan ? '<div class="msg ' + (A.pesan.buruk ? 'bad' : 'ok') + '" role="status">' + esc(A.pesan.t) + '</div>' : '';
    if (!A.d) { A.el.innerHTML = ps || '<div class="ksg">Memuat foto barang…</div>'; return; }
    var ks = A.d.filter(function (x) { return !x.f; }), lk = ks.filter(function (x) { return x.q; }).length;
    A.el.innerHTML = ps + '<p class="sb" style="margin:0 0 10px">Foto ini muncul di Kemas paket saat barangnya discan benar. Hanya untuk aplikasi, tidak mengubah foto di toko. ' + (lk ? '<b>' + lk + ' barang yang sedang laku belum ada fotonya</b>, kerjakan dari atas.' : ks.length ? 'Semua barang yang laku sudah ada fotonya.' : '') + '</p>' +
      '<div style="display:flex;gap:8px;flex-wrap:wrap;margin:0 0 10px"><button type="button" class="tbl" data-fb-l="kosong" aria-pressed="' + (A.lihat === 'kosong') + '"' + (A.lihat === 'kosong' ? AK : '') + '>Belum ada foto (' + ks.length + ')</button><button type="button" class="tbl" data-fb-l="semua" aria-pressed="' + (A.lihat === 'semua') + '"' + (A.lihat === 'semua' ? AK : '') + '>Semua barang (' + A.d.length + ')</button><input class="isian" type="search" id="fbCari" placeholder="Cari kode, nama, atau warna" aria-label="Cari barang" value="' + esc(A.cari) + '" style="max-width:280px;margin:0"></div><div id="fbDaftar"></div>';
    A.el.querySelectorAll('[data-fb-l]').forEach(function (b) { b.onclick = function () { if (A.sibuk) return; A.lihat = b.getAttribute('data-fb-l'); A.pesan = null; batal(true); gambar(); }; });
    $('fbCari').oninput = function () { A.cari = this.value; isi(); }; isi();
  }
  window.KpFotoBarang = { gambar: function (el, sb) { A.el = el; A.sb = sb; A.pesan = null; gambar(); muat(); }, _A: A };
})();
