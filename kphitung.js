/* =====================================================================
   HITUNG STOK KANTOR PACKING - 25 Des 2026
   Hitung fisik 10 barang sekali jalan, urut dari yang paling penting. Data: rpc kp_hitung_daftar, kp_hitung_simpan (sql/386).
   Angka sistem sengaja tidak ditampilkan supaya hitungannya tidak ikut-ikutan. Yang berbeda menunggu persetujuan manajemen; stok tidak langsung berubah.
   Isian tersimpan di komputer ini sampai berhasil dikirim, dan token-nya tetap sama, jadi tidak tercatat dua kali.
   ===================================================================== */
(function () {
  'use strict';
  var KUNCI = 'kpHitungDraf', SEKALI = 10;
  var A = { el: null, sb: null, d: null, isi: {}, tok: '', cari: '', kirim: false, pesan: null, galat: '', semua: false };
  var CSS = '.kh-r{display:flex;align-items:center;gap:12px;padding:10px 0;border-top:1px solid var(--garis2)}.kh-r .n{flex:1;min-width:0}.kh-r .n b{font-size:15.5px}.kh-r small{display:block;color:var(--abu)}.kh-r input{width:104px;height:48px;font-size:19px!important;font-weight:700;text-align:center;margin:0}.kh-r .st{font-size:13px;color:var(--abu);text-align:right;max-width:150px}' +
    '.kh-p{height:10px;border-radius:99px;background:var(--garis2);overflow:hidden;margin:8px 0 4px}.kh-p i{display:block;height:100%;background:#146C43;border-radius:99px}.kh-b{position:sticky;bottom:0;background:var(--kartu,#fff);padding:12px 0 4px;display:flex;gap:10px;align-items:center;justify-content:space-between;border-top:1px solid var(--garis2)}@media (max-width:900px){.kh-b{bottom:64px}}';
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function fmt(n) { return Math.round(Number(n) || 0).toLocaleString('id-ID'); }
  function $(i) { return document.getElementById(i); }
  function kw(b) { return b.k + '|' + b.w; }
  function acak() { return 'KH' + Date.now().toString(36) + Math.random().toString(36).slice(2, 12); }
  function tgl(w) { return new Date(Date.parse(w) + 8 * 36e5).toISOString().slice(0, 10).split('-').reverse().slice(0, 2).join('/'); }
  function simpanDraf() { try { if (Object.keys(A.isi).length) localStorage.setItem(KUNCI, JSON.stringify({ i: A.isi, t: A.tok })); else localStorage.removeItem(KUNCI); } catch (e) { } }
  function bacaDraf() { try { var x = JSON.parse(localStorage.getItem(KUNCI) || 'null'); if (x && x.i && x.t) { A.isi = x.i; A.tok = x.t; } } catch (e) { } if (!A.tok) A.tok = acak(); }
  function bisa(b) { return !b.kl && !b.tg; }
  function terisi() { return A.d ? A.d.baris.filter(function (b) { return bisa(b) && /^\d{1,6}$/.test(A.isi[kw(b)] || ''); }) : []; }
  function daftar() {
    var B = A.d.baris, q = A.cari.trim().toLowerCase();
    if (q) { var K = q.split(/\s+/); return B.filter(function (b) { if (q === String(b.bc)) return true; var s = (b.k + ' ' + b.n + ' ' + b.w).toLowerCase(); return K.every(function (k) { return s.indexOf(k) > -1; }); }).slice(0, 60); }
    var belum = B.filter(function (b) { return !b.hit && bisa(b); }), awal = A.semua ? belum : belum.slice(0, SEKALI), ada = {}; awal.forEach(function (b) { ada[kw(b)] = 1; });
    return B.filter(function (b) { return !ada[kw(b)] && bisa(b) && (A.isi[kw(b)] || '') !== ''; }).concat(awal);
  }
  function baris(b) {
    var t = b.kl ? 'Tunggu: stok paket Kilat belum dipotong' : b.tg ? 'Menunggu persetujuan' : '', k = [];
    if (b.hit) k.push('Terakhir dihitung ' + tgl(b.hit.w)); else if (b.mn) k.push('Stoknya minus di sistem'); else if (b.bd) k.push('Stoknya berbeda dengan toko');
    return '<div class="kh-r"><div class="n"><b>' + esc(b.n + (b.w ? ' ' + b.w : '')) + '</b><small>' + esc(b.k) + (k.length ? ' · ' + k.join(' · ') : '') + '</small></div>' +
      (t ? '<span class="st">' + t + '</span>' : '<input class="isian" inputmode="numeric" maxlength="6" data-kh="' + esc(kw(b)) + '" aria-label="Jumlah ' + esc(b.n + ' ' + b.w) + '" placeholder="–" value="' + esc(A.isi[kw(b)] || '') + '"' + (A.kirim ? ' disabled' : '') + '>') + '</div>';
  }
  function bawah() { var n = terisi().length; return '<span><b>' + fmt(n) + ' barang terisi</b></span><button type="button" class="tbl pri lebar" id="khSimpan"' + (n && !A.kirim ? '' : ' disabled') + '>' + (A.kirim ? 'Menyimpan…' : 'Simpan hitungan') + '</button>'; }
  function gambar() {
    if (!A.el) return;
    if (!A.d) { A.el.innerHTML = A.galat ? '<div class="msg bad">Data gagal dimuat: ' + esc(A.galat) + '</div><button type="button" class="tbl" id="khUlang">Coba lagi</button>' : '<div class="ksg">Memuat barang…</div>'; if ($('khUlang')) $('khUlang').onclick = muat; return; }
    var B = A.d.baris, sd = B.filter(function (b) { return b.hit; }).length, L = daftar(), sisa = B.filter(function (b) { return !b.hit && bisa(b); }).length;
    A.el.innerHTML = '<div class="cd"><div class="kpl"><h3>Hitung barang di Kantor Packing</h3><span class="sb">' + fmt(A.d.hari) + ' dihitung hari ini</span></div><div class="kh-p" role="img" aria-label="' + sd + ' dari ' + B.length + ' barang sudah dihitung"><i style="width:' + (B.length ? sd / B.length * 100 : 0).toFixed(1) + '%"></i></div><p class="sb" style="margin:0">' + fmt(sd) + ' dari ' + fmt(B.length) + ' barang sudah dihitung dalam 30 hari terakhir.</p>' +
      '<p style="margin:10px 0 0">Hitung yang ada di <b>Kantor Packing saja</b>, termasuk yang <b>sudah dikemas tapi belum diambil kurir</b>. Barang di Gudang Utama tidak ikut. Kalau kosong, isi 0.</p></div>' +
      (A.pesan ? '<div class="msg ' + (A.pesan.j) + '" role="status">' + esc(A.pesan.t) + '</div>' : '') +
      '<div class="cd"><input class="isian" id="khCari" type="search" placeholder="Scan label atau cari nama barang" value="' + esc(A.cari) + '" style="margin:0 0 8px"><h4 style="margin:6px 0">' + (A.cari ? 'Hasil pencarian' : A.semua ? 'Semua yang belum dihitung' : 'Hitung yang ini dulu') + '</h4>' +
      (L.length ? L.map(baris).join('') : '<div class="ksg">' + (A.cari ? 'Tidak ada barang dengan nama itu.' : 'Semua barang sudah dihitung.') + '</div>') +
      (!A.cari && sisa > SEKALI ? '<button type="button" class="tbl" id="khSemua" style="margin-top:10px">' + (A.semua ? 'Tampilkan ' + SEKALI + ' saja' : 'Lihat semua (' + fmt(sisa) + ')') + '</button>' : '') + '<div class="kh-b" id="khBawah">' + bawah() + '</div></div>';
    pasang();
  }
  function pasang() {
    var c = $('khCari'); c.onchange = c.onsearch = function () { A.cari = c.value.trim(); gambar(); }; c.onkeydown = function (e) { if (e.key !== 'Enter') return; e.preventDefault(); A.cari = c.value.trim(); gambar(); var i = A.el.querySelector('[data-kh]'); if (i && A.cari) i.focus(); };
    if ($('khSemua')) $('khSemua').onclick = function () { A.semua = !A.semua; gambar(); };
    var tb = function () { $('khBawah').innerHTML = bawah(); $('khSimpan').onclick = kirim; };
    A.el.querySelectorAll('[data-kh]').forEach(function (i, n, S) {
      i.oninput = function () { var v = i.value.replace(/\D/g, ''); if (v !== i.value) i.value = v; if (v) A.isi[i.getAttribute('data-kh')] = v; else delete A.isi[i.getAttribute('data-kh')]; simpanDraf(); tb(); };
      i.onkeydown = function (e) { if (e.key === 'Enter') { e.preventDefault(); if (S[n + 1]) S[n + 1].focus(); else $('khSimpan').focus(); } };
    });
    $('khSimpan').onclick = kirim;
  }
  async function kirim() {
    var T = terisi(); if (!T.length || A.kirim) return; A.kirim = true; A.pesan = null; gambar(); var r;
    try { r = await A.sb.rpc('kp_hitung_simpan', { p_items: T.slice(0, 100).map(function (b) { return { k: b.k, w: b.w, q: Number(A.isi[kw(b)]) }; }), p_token: A.tok }); } catch (e) { r = { error: { message: 'Internet terputus.' } }; }
    A.kirim = false; var d = r.data;
    if (r.error || !d || !d.ok) { A.pesan = { j: 'bad', t: 'Belum tersimpan. ' + ((r.error && r.error.message) || (d && d.pesan) || 'Coba lagi.') }; gambar(); return; }
    T.slice(0, 100).forEach(function (b) { delete A.isi[kw(b)]; }); A.tok = acak(); A.cari = ''; simpanDraf(); A.pesan = { j: 'ok', t: d.pesan }; await muat(); window.scrollTo(0, 0);
  }
  async function muat() {
    A.galat = ''; if (!A.d) gambar(); var r; try { r = await A.sb.rpc('kp_hitung_daftar'); } catch (e) { r = { error: { message: 'Internet terputus.' } }; }
    if (r.error || !r.data || !r.data.ok) { A.galat = (r.error && r.error.message) || (r.data && r.data.pesan) || 'coba lagi'; if (!A.d) gambar(); return; }
    A.d = r.data; if (A.el && !A.el.contains(document.activeElement)) gambar(); else if (A.pesan) gambar();
  }
  window.KpHitung = { gambar: function (el, sb) { if (!$('khCss')) { var s = document.createElement('style'); s.id = 'khCss'; s.textContent = CSS; document.head.appendChild(s); } A.el = el; A.sb = sb; A.pesan = null; if (!A.tok) bacaDraf(); gambar(); muat(); } };
})();
