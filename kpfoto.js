/* =====================================================================
   GANTI FOTO (Kantor Packing › Produk & harga) - 24 Des 2026
   Tabel foto produk lama di Shopee, Tokopedia, Lazada, dan ganti sekali untuk semua toko lewat Edge Function foto-produk (sql/379).
   Hanya foto utama. Foto tiap warna/ukuran tidak ikut diganti. Foto lama dicatat, jadi bisa dikembalikan dari Riwayat.
   ===================================================================== */
(function () {
  var TOKO = [['shopee', 'Shopee', '#EE4D2D', 9], ['tiktok', 'Tokopedia', '#03AC0E', 9], ['lazada', 'Lazada', '#1A3FD6', 8]], MAKS = 8, AK = ' style="background:var(--navy,#172434);color:#fff;border-color:var(--navy,#172434)"';
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function $(i) { return document.getElementById(i); }
  function tk(p) { return TOKO.filter(function (t) { return t[0] === p; })[0]; }
  function titik(p) { return '<span aria-hidden="true" style="display:inline-block;width:9px;height:9px;border-radius:50%;margin-right:6px;background:' + tk(p)[2] + '"></span>'; }
  function jam(w) { var d = new Date(Date.parse(w) + 8 * 3600e3).toISOString(); return d.slice(8, 10) + '/' + d.slice(5, 7) + ' ' + d.slice(11, 16); }
  var A = { el: null, sb: null, d: null, r: null, cari: '', lihat: 'daftar', B: [], u: null, pesan: null, jalan: false };
  var HS = { ok: 'Berhasil diganti', menunggu: 'Terkirim, sedang diperiksa toko', gagal: 'Belum diganti', periksa: 'Perlu dicek di toko', proses: 'Belum selesai' };

  function mini(u, s, alt) { s = s || 52; if (u && /shopee/.test(u) && s < 80) u += '_tn'; return u ? '<img src="' + esc(u) + '" alt="' + esc(alt || '') + '" loading="lazy" referrerpolicy="no-referrer" width="' + s + '" height="' + s + '" style="width:' + s + 'px;height:' + s + 'px;object-fit:cover;border-radius:8px;border:1px solid var(--garis);background:#fff">' : '<span style="display:inline-flex;width:' + s + 'px;height:' + s + 'px;align-items:center;justify-content:center;border-radius:8px;border:1px dashed var(--garis);color:var(--abu);font-size:11px">belum ada</span>'; }
  function foto(p, i) { return (A.r && A.r.foto[p + '|' + i]) || []; }
  function olah() {   // satu baris = satu kode barang, berisi semua produk toko yang memuat kode itu
    var M = {}, K = {}, U = []; A.d.baris.forEach(function (x) { if (!M[x.k]) { M[x.k] = { k: x.k, n: x.n || '', kat: x.kat || '', P: [], ada: {} }; U.push(x.k); } x.l.forEach(function (y) { var i = y.p + '|' + y.ip; (K[i] = K[i] || {})[x.k] = 1; if (!M[x.k].ada[i]) { M[x.k].ada[i] = 1; M[x.k].P.push({ p: y.p, ip: y.ip, n: y.n }); } }); });
    A.B = U.map(function (k) { M[k].P.forEach(function (y) { y.lain = Object.keys(K[y.p + '|' + y.ip]).filter(function (z) { return z !== k; }); }); return M[k]; });
  }
  async function muat() {
    var r; try { r = await A.sb.rpc('kp_foto_daftar'); } catch (e) { r = { error: { message: 'Internet terputus.' } }; }
    if (r.error) { A.pesan = { buruk: true, t: 'Foto gagal dimuat: ' + r.error.message }; } else A.r = r.data; gambar();
  }

  // ---------- Tabel ----------
  function sel(x, p) {
    var L = x.P.filter(function (y) { return y.p === p; }); if (!L.length) return '<td style="color:var(--abu)">–</td>';
    return '<td><div style="display:flex;gap:6px;flex-wrap:wrap">' + L.slice(0, 3).map(function (y) { var f = foto(p, y.ip); return '<span title="' + esc(y.n) + '">' + mini(f[0], 52, y.n) + '</span>'; }).join('') + '</div><small style="color:var(--abu)">' + (L.length > 1 ? L.length + ' produk' : foto(p, L[0].ip).length + ' foto') + '</small></td>';
  }
  function tabel() {
    var q = A.cari.trim().toLowerCase().split(/\s+/).filter(Boolean), L = A.B.filter(function (x) { var t = (x.k + ' ' + x.n + ' ' + x.kat + ' ' + x.P.map(function (y) { return y.n; }).join(' ')).toLowerCase(); return q.every(function (z) { return t.indexOf(z) > -1; }); });
    if (!L.length) return '<div class="ksg">Tidak ada barang yang cocok.</div>';
    return '<div style="max-height:620px;overflow:auto"><table class="tabel"><thead><tr><th>Barang</th>' + TOKO.map(function (t) { return '<th>' + t[1] + '</th>'; }).join('') + '</tr></thead><tbody>' + L.map(function (x) {
      return '<tr><td style="min-width:170px"><b>' + esc(x.k) + '</b> ' + esc(x.n) + (A.r.boleh ? '<br><button type="button" class="tbl" style="margin-top:4px" data-kf-buka="' + esc(x.k) + '">Ganti foto</button>' : '') + '</td>' + TOKO.map(function (t) { return sel(x, t[0]); }).join('') + '</tr>'; }).join('') + '</tbody></table></div>';
  }
  function riwayat() {
    var L = A.r.riwayat; if (!L.length) return '<div class="ksg">Belum ada foto yang diganti dari sini.</div>';
    return '<div style="max-height:620px;overflow:auto"><table class="tabel"><thead><tr><th>Waktu</th><th>Produk</th><th>Lama</th><th>Baru</th><th>Hasil</th></tr></thead><tbody>' + L.map(function (x) {
      return '<tr><td style="white-space:nowrap">' + jam(x.w) + '<small style="display:block;color:var(--abu)">' + esc(x.oleh || '') + '</small></td><td>' + titik(x.p) + esc(x.n || '') + '<small style="display:block;color:var(--abu)">' + (x.cara === 'depan' ? 'Foto depan saja' : x.cara === 'semua' ? 'Semua foto utama' : 'Foto lama dikembalikan') + '</small></td><td>' + mini(x.lama) + '</td><td>' + (x.hasil === 'gagal' ? '–' : mini(x.baru)) + '</td><td' + (/ok|menunggu/.test(x.hasil) ? '' : ' style="color:var(--merah)"') + '>' + (HS[x.hasil] || esc(x.hasil)) + (x.pesan ? '<small style="display:block">' + esc(x.pesan) + '</small>' : '') + (x.bisa && A.r.boleh ? '<br><button type="button" class="tbl" style="margin-top:4px" data-kf-kembali="' + x.id + '"' + (A.jalan ? ' disabled' : '') + '>Kembalikan foto lama</button>' : '') + '</td></tr>'; }).join('') + '</tbody></table></div>';
  }
  async function panggil(b) { try { var z = await A.sb.functions.invoke('foto-produk', { body: b }), d = z.data; if (!d) { try { d = await z.error.context.json(); } catch (e) { d = { ok: false, putus: true, pesan: 'Internet terputus. Cek Riwayat sebelum mengulang.' }; } } return d; } catch (e) { return { ok: false, putus: true, pesan: 'Internet terputus. Cek Riwayat sebelum mengulang.' }; } }
  async function kembali(id) {
    if (A.jalan) return; A.jalan = true; A.pesan = { t: 'Mengembalikan foto lama…' }; gambar(); var r = await panggil({ aksi: 'kembali', id: id }); A.jalan = false;
    A.pesan = r.ok && /ok|menunggu/.test(r.hasil) ? { t: 'Foto lama sudah dikembalikan.' + (r.pesan ? ' ' + r.pesan : '') } : { buruk: true, t: 'Belum dikembalikan: ' + (r.pesan || 'coba lagi') }; await muat();
  }

  // ---------- Ganti ----------
  function buka(k) {
    var x = A.B.filter(function (y) { return y.k === k; })[0]; if (!x || A.u) return; var c = {};
    x.P.forEach(function (y) { c[y.p + '|' + y.ip] = !y.lain.length && !!foto(y.p, y.ip).length; });   // produk yang memuat barang lain tidak dicentang otomatis
    A.u = { x: x, c: c, foto: [], cara: 'depan', token: 'F' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 12), pesan: '', yakin: false }; dialog();
  }
  function tutup() { var U = A.u; if (!U || U.jalan) return; var e = $('kfUbah'); if (e) e.remove(); A.u = null; if (U.hasil) { A.pesan = null; muat(); } }
  function pilih() { var U = A.u; return U.x.P.filter(function (y) { return U.c[y.p + '|' + y.ip]; }); }
  function salah() { var U = A.u, n = pilih().length; return !U.foto.length ? 'Pilih foto barunya dulu.' : U.cara === 'depan' && U.foto.length > 1 ? 'Ganti foto depan hanya memakai 1 foto. Hapus yang lain, atau pilih Ganti semua foto.' : !n ? 'Centang produk yang mau diganti.' : ''; }
  function dialog() {
    var U = A.u, e = $('kfUbah'); if (!U) return; var y0 = e && e.firstChild ? e.firstChild.scrollTop : 0;
    if (!e) { e = document.createElement('div'); e.id = 'kfUbah'; e.setAttribute('role', 'dialog'); e.setAttribute('aria-modal', 'true'); e.setAttribute('aria-label', 'Ganti foto'); e.style.cssText = 'position:fixed;inset:0;z-index:999;background:rgba(12,31,64,.55);display:flex;align-items:center;justify-content:center;padding:16px'; document.body.appendChild(e); e.onclick = function (v) { if (v.target === e && !(A.u && A.u.foto.length && !A.u.hasil)) tutup(); }; }
    var isi = '<h3 style="margin:0">Ganti foto ' + esc(U.x.k) + ' <span style="font-weight:500">' + esc(U.x.n) + '</span></h3>';
    if (U.hasil) isi += '<div>' + U.hasil.map(function (r) { var ok = /ok|menunggu/.test(r.hasil); return '<div style="padding:8px 0;border-top:1px solid var(--garis)">' + titik(r.p) + '<b' + (ok ? '' : ' style="color:var(--merah)"') + '>' + (HS[r.hasil] || 'Belum diganti') + '</b><small style="display:block;color:var(--abu)">' + esc(r.n) + (r.pesan ? '. ' + esc(r.pesan) : '') + '</small></div>'; }).join('') + '</div><p class="sb" style="margin:0">Kalau salah, buka Riwayat foto lalu tekan Kembalikan foto lama.</p><div><button type="button" class="tbl pri" id="kfTutup">Selesai</button></div>';
    else if (U.jalan) isi += '<div class="ksg" role="status">Mengganti foto… ' + U.ke + ' dari ' + U.dari + ' produk. Jangan ditutup dulu.</div>';
    else {
      var s = salah(), n = pilih().length;
      isi += (U.pesan ? '<div class="msg bad" role="alert">' + esc(U.pesan) + '</div>' : '') +
        '<div><b>1. Foto baru</b><div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:6px">' + U.foto.map(function (f, i) { return '<div style="width:92px">' + '<img src="' + f + '" alt="Foto baru ' + (i + 1) + '" style="width:92px;height:92px;object-fit:cover;border-radius:8px;border:1px solid var(--garis);display:block"><div style="display:flex;gap:4px;margin-top:4px">' + (i ? '<button type="button" class="tbl" style="padding:4px 6px;font-size:12px" data-kf-depan="' + i + '">Ke depan</button>' : '') + '<button type="button" class="tbl" style="padding:4px 6px;font-size:12px" data-kf-buang="' + i + '">Hapus</button></div></div>'; }).join('') +
        (U.foto.length < MAKS ? '<label class="tbl" style="width:92px;height:92px;display:flex;align-items:center;justify-content:center;text-align:center;cursor:pointer">Tambah foto<input type="file" id="kfFoto" accept="image/*" multiple style="position:absolute;opacity:0;width:1px;height:1px"></label>' : '') + '</div></div>' +
        '<div><b>2. Cara mengganti</b>' + [['depan', 'Foto depan saja', 'Foto pertama diganti, foto lama lainnya tetap.'], ['semua', 'Semua foto utama', 'Semua foto lama hilang, diganti foto baru di atas.']].map(function (c) { return '<label style="display:flex;gap:10px;align-items:flex-start;padding:8px 0"><input type="radio" name="kfCara" value="' + c[0] + '"' + (U.cara === c[0] ? ' checked' : '') + '><span>' + c[1] + '<small style="display:block;color:var(--abu)">' + c[2] + '</small></span></label>'; }).join('') + '</div>' +
        '<div><b>3. Produk yang diganti</b>' + TOKO.map(function (t) { return U.x.P.filter(function (y) { return y.p === t[0]; }).map(function (y) { var i = y.p + '|' + y.ip, f = foto(y.p, y.ip); return '<label style="display:flex;gap:10px;align-items:center;padding:8px 0;border-top:1px solid var(--garis)"><input type="checkbox" data-kf-c="' + esc(i) + '"' + (U.c[i] ? ' checked' : '') + (f.length ? '' : ' disabled') + '>' + mini(f[0], 44, '') + '<span style="flex:1;min-width:0">' + titik(y.p) + esc(y.n) + '<small style="display:block;color:var(--abu)">' + (f.length ? f.length + ' foto sekarang' : 'foto lamanya belum terbaca') + (y.lain.length ? ' · <b style="color:#B45309">juga berisi ' + esc(y.lain.slice(0, 4).join(', ')) + (y.lain.length > 4 ? ' dan lainnya' : '') + '</b>' : '') + '</small></span></label>'; }).join(''); }).join('') + '</div>' +
        '<p class="sb" style="margin:0">' + (s ? esc(s) : 'Pembeli langsung melihat foto barunya. Foto tiap warna atau ukuran tidak ikut diganti.') + '</p>' +
        '<div style="display:flex;gap:8px;flex-wrap:wrap"><button type="button" class="tbl pri" id="kfKirim"' + (s ? ' disabled' : '') + '>' + (U.yakin ? 'Yakin, ganti sekarang' : 'Ganti foto' + (n ? ' di ' + n + ' produk' : '')) + '</button><button type="button" class="tbl" id="kfTutup">Batal</button></div>';
    }
    e.innerHTML = '<div style="background:#fff;border-radius:16px;padding:18px;width:min(620px,100%);max-height:100%;overflow:auto;display:flex;flex-direction:column;gap:12px">' + isi + '</div>'; e.firstChild.scrollTop = y0;
    if ($('kfTutup')) $('kfTutup').onclick = tutup;
    var ubah = function () { U.yakin = false; U.pesan = ''; dialog(); };
    if ($('kfFoto')) $('kfFoto').onchange = async function () { var L = [].slice.call(this.files), g = []; for (var i = 0; i < L.length && U.foto.length < MAKS; i++) { try { U.foto.push(await KpBaru.olahFoto(L[i])); } catch (x) { g.push(L[i].name); } } if (U.foto.length > 1 && U.cara === 'depan') U.cara = 'semua'; U.yakin = false; U.pesan = g.length ? 'Tidak bisa dipakai (terlalu kecil atau bukan foto): ' + g.join(', ') : ''; dialog(); };
    e.querySelectorAll('[data-kf-depan]').forEach(function (b) { b.onclick = function () { U.foto.unshift(U.foto.splice(+b.getAttribute('data-kf-depan'), 1)[0]); ubah(); }; });
    e.querySelectorAll('[data-kf-buang]').forEach(function (b) { b.onclick = function () { U.foto.splice(+b.getAttribute('data-kf-buang'), 1); ubah(); }; });
    e.querySelectorAll('[name=kfCara]').forEach(function (b) { b.onchange = function () { U.cara = b.value; ubah(); }; });
    e.querySelectorAll('[data-kf-c]').forEach(function (b) { b.onchange = function () { U.c[b.getAttribute('data-kf-c')] = b.checked; ubah(); }; });
    if ($('kfKirim')) $('kfKirim').onclick = function () { if (!U.yakin) { U.yakin = true; return dialog(); } kirim(); };
  }
  async function kirim() {
    var U = A.u, L = pilih(); if (!U || U.jalan || salah()) return; U.jalan = true; U.dari = L.length; var H = [], F = U.foto.map(function (f) { return f.split(',')[1]; }), henti = false;
    for (var i = 0; i < L.length; i++) {
      var y = L[i]; U.ke = i + 1; dialog(); if (henti) { H.push({ p: y.p, n: y.n, hasil: 'gagal', pesan: 'Tidak dikirim karena yang sebelumnya belum berhasil.' }); continue; }
      var r = await panggil({ aksi: 'ganti', platform: y.p, id_produk: y.ip, token: U.token, cara: U.cara, foto: F });
      H.push({ p: y.p, n: y.n, hasil: r.ok ? r.hasil : r.putus ? 'periksa' : 'gagal', pesan: r.pesan }); if (!/ok|menunggu/.test(H[i].hasil)) henti = true;
    }
    U.jalan = false; U.hasil = H; dialog();
  }
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && A.u && !(A.u.foto.length && !A.u.hasil)) tutup(); });

  function isiTabel() { var w = $('kfTabel'); if (!w) return; w.innerHTML = A.lihat === 'riwayat' ? riwayat() : tabel();
    w.querySelectorAll('[data-kf-buka]').forEach(function (b) { b.onclick = function () { buka(b.getAttribute('data-kf-buka')); }; });
    w.querySelectorAll('[data-kf-kembali]').forEach(function (b) { b.onclick = function () { if (b.getAttribute('data-yakin') !== '1') { b.setAttribute('data-yakin', '1'); b.textContent = 'Yakin kembalikan?'; return; } kembali(+b.getAttribute('data-kf-kembali')); }; }); }
  function gambar() {
    if (!A.el || !document.body.contains(A.el)) return; if (!A.r) { A.el.innerHTML = A.pesan ? '<div class="msg bad">' + esc(A.pesan.t) + '</div>' : '<div class="ksg">Memuat foto produk…</div>'; return; }
    var W = A.r.ditarik || {}, w = Object.keys(W).map(function (p) { return W[p]; }).sort()[0];
    A.el.innerHTML = (A.pesan ? '<div class="msg ' + (A.pesan.buruk ? 'bad' : 'ok') + '" role="status">' + esc(A.pesan.t) + '</div>' : '') +
      (A.r.boleh ? '' : '<p class="sb" style="margin:0 0 8px">Untuk sekarang hanya manajemen yang bisa mengganti foto.</p>') +
      '<div style="display:flex;gap:8px;flex-wrap:wrap;margin:0 0 10px"><input class="isian" type="search" id="kfCari" placeholder="Cari kode atau nama" aria-label="Cari barang" value="' + esc(A.cari) + '" style="max-width:300px;margin:0;' + (A.lihat === 'riwayat' ? 'display:none' : '') + '">' + [['daftar', 'Daftar foto'], ['riwayat', 'Riwayat foto (' + A.r.riwayat.length + ')']].map(function (t) { return '<button type="button" class="tbl" data-kf-lihat="' + t[0] + '" aria-pressed="' + (A.lihat === t[0]) + '"' + (A.lihat === t[0] ? AK : '') + '>' + t[1] + '</button>'; }).join('') + '</div><div id="kfTabel"></div>' +
      (w ? '<p class="sb" style="margin:8px 0 0">Foto dibaca dari toko tiap pagi, terakhir ' + jam(w) + '. Produk yang belum dipasangkan ke kode barang tidak muncul di sini.</p>' : '');
    $('kfCari').oninput = function () { A.cari = this.value; isiTabel(); };
    A.el.querySelectorAll('[data-kf-lihat]').forEach(function (b) { b.onclick = function () { A.lihat = b.getAttribute('data-kf-lihat'); A.pesan = null; gambar(); }; });
    isiTabel();
  }
  window.KpFoto = { gambar: function (el, sb, d) { A.el = el; A.sb = sb; A.d = d; A.pesan = null; olah(); gambar(); muat(); }, _A: A };
})();
