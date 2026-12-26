/* =====================================================================
   STOK TOKO (Kantor Packing) - 27 Des 2026
   Kirim stok ke Shopee, Tokopedia, Lazada dari satu layar, pengganti kirim stok Master Online. Data: rpc kp_stok_daftar; kirim: Edge Function stok-kirim (sql/390).
   Terkunci per toko (mp_api_atur kp_stok_<toko>). Jangan dibuka selama Master Online masih mengirim stok ke toko itu.
   Hanya barang yang sudah dihitung yang bisa dikirim, dan angkanya tidak boleh lebih dari yang bisa dijual. Server memeriksa ulang semuanya.
   ===================================================================== */
(function () {
  var TOKO = [['shopee', 'Shopee', '#EE4D2D'], ['tiktok', 'Tokopedia', '#03AC0E'], ['lazada', 'Lazada', '#1A3FD6']];
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function fmt(n) { return Math.round(Number(n) || 0).toLocaleString('id-ID'); }
  function $(i) { return document.getElementById(i); }
  function jam(w) { var d = new Date(Date.parse(w) + 8 * 3600e3).toISOString(); return d.slice(8, 10) + '/' + d.slice(5, 7) + ' ' + d.slice(11, 16); }
  function titik(p) { var t = TOKO.filter(function (x) { return x[0] === p; })[0]; return '<span aria-hidden="true" style="display:inline-block;width:9px;height:9px;border-radius:50%;margin-right:6px;background:' + t[2] + '"></span>'; }
  var A = { el: null, sb: null, d: null, tab: 'kirim', cari: '', u: null };
  function mode(p) { return (A.d.mode || {})[p] || ''; }
  function terbuka() { return TOKO.filter(function (t) { return mode(t[0]); }); }
  function nama(x) { return x.k + (x.w ? ' ' + x.w : ''); }
  // Perlu dikirim: toko menjual lebih dari yang ada (berapa pun), atau kurang lebih dari 2. Stok angka tetap tidak ikut.
  function perlu(y, kr) { return !y.t && (y.s > kr || kr - y.s > 2); }
  function lebih(x) { return Math.max.apply(0, [0].concat(x.l.filter(function (y) { return !y.t; }).map(function (y) { return y.s - x.kr; }))); }
  function kelompok(x) { return x.al ? 'belum' : x.l.some(function (y) { return perlu(y, x.kr); }) ? 'kirim' : 'cocok'; }

  async function muat() {
    var r; try { r = await A.sb.rpc('kp_stok_daftar'); } catch (e) { r = { error: { message: 'Internet terputus.' } }; }
    if (!A.el) return;
    if (r.error) { A.el.innerHTML = '<div class="msg bad">Data gagal dimuat: ' + esc(r.error.message) + '</div>'; return; }
    A.d = r.data; gambar();
  }

  function sel(x, p) {
    var L = x.l.filter(function (y) { return y.p === p; }); if (!L.length) return '<td class="r" style="color:var(--abu)">–</td>';
    var B = L.filter(function (y) { return !y.t; }); if (!B.length) return '<td class="r"><small style="color:var(--abu)">angka tetap</small></td>';
    var S = B.map(function (y) { return +y.s || 0; }), a = Math.min.apply(0, S), z = Math.max.apply(0, S), over = !x.al && z > x.kr;
    return '<td class="r" style="white-space:nowrap"><b' + (over ? ' style="color:var(--merah)"' : '') + '>' + fmt(a) + (z > a ? '–' + fmt(z) : '') + '</b>' + (L.length > 1 ? '<small style="display:block;color:var(--abu)">' + L.length + ' produk</small>' : '') + '</td>';
  }
  function tabel() {
    if (A.tab === 'riwayat') return riwayat();
    var q = A.cari.trim().toLowerCase(), L = A.d.baris.filter(function (x) { return kelompok(x) === A.tab && (!q || q.split(/\s+/).every(function (k) { return (x.k + ' ' + x.w + ' ' + x.n).toLowerCase().indexOf(k) > -1; })); });
    if (!L.length) return '<div class="ksg">' + (q ? 'Tidak ada barang untuk pencarian ini.' : A.tab === 'kirim' ? 'Tidak ada stok yang perlu dikirim. Hitung barang dulu di menu Hitung stok supaya muncul di sini.' : 'Tidak ada barang.') + '</div>';
    if (A.tab === 'kirim') L.sort(function (a, b) { return lebih(b) - lebih(a) || (a.k < b.k ? -1 : 1); });
    var bk = terbuka().length > 0;
    return '<div style="max-height:620px;overflow:auto"><table class="tabel"><thead><tr><th>Barang</th><th class="r">Bisa dijual</th>' + TOKO.map(function (t) { return '<th class="r">' + t[1] + '</th>'; }).join('') + (A.tab === 'belum' ? '<th>Kenapa belum bisa</th>' : '<th></th>') + '</tr></thead><tbody>' + L.map(function (x) {
      var kurang = +x.d - x.kp - x.g;
      return '<tr><td><b>' + esc(nama(x)) + '</b> ' + esc(x.n) + '</td><td class="r">' + (x.al && x.al !== 'stok tokonya angka tetap' ? '<b>–</b>' : '<b style="font-size:17px">' + fmt(x.kr) + '</b>') +
        '<small style="display:block;color:var(--abu);white-space:nowrap">packing ' + fmt(x.kp) + ' + gudang ' + fmt(x.g) + (+x.d ? '<br>dipesan ' + fmt(x.d) : '') + '</small>' + (!x.al && kurang > 0 ? '<small style="display:block;color:var(--merah);font-weight:700">kurang ' + fmt(kurang) + ' untuk pesanan</small>' : '') + '</td>' +
        TOKO.map(function (t) { return sel(x, t[0]); }).join('') + '<td>' + (A.tab === 'belum' ? '<small>' + esc(x.al.charAt(0).toUpperCase() + x.al.slice(1)) + '</small>' : bk ? '<button type="button" class="tbl" data-kps="' + esc(x.k + '|' + x.w) + '">Kirim stok</button>' : '') + '</td></tr>'; }).join('') + '</tbody></table></div>';
  }
  function riwayat() {
    var q = A.cari.trim().toLowerCase(), L = A.d.riwayat.filter(function (x) { return !q || (x.k + ' ' + (x.wr || '') + ' ' + x.n + ' ' + (x.oleh || '')).toLowerCase().indexOf(q) > -1; }), HS = { ok: 'Berhasil', gagal: 'Gagal', proses: 'Belum selesai', belum_terbaca: 'Perlu dicek di toko' };
    if (!L.length) return '<div class="ksg">Belum ada stok yang dikirim dari sini.</div>';
    return '<div style="max-height:620px;overflow:auto"><table class="tabel"><thead><tr><th>Waktu</th><th>Barang</th><th class="r">Lama</th><th class="r">Baru</th><th>Hasil</th></tr></thead><tbody>' + L.map(function (x) {
      return '<tr><td style="white-space:nowrap">' + jam(x.w) + '<small style="display:block;color:var(--abu)">' + esc(x.oleh || '') + '</small></td><td>' + titik(x.p) + '<b>' + esc(x.k + (x.wr ? ' ' + x.wr : '')) + '</b><small style="display:block;color:var(--abu)">' + esc(x.n + (x.v ? ' · ' + x.v : '')) + '</small></td><td class="r">' + fmt(x.lama) + '</td><td class="r"><b>' + fmt(x.baru) + '</b></td><td' + (x.hasil === 'ok' ? '' : ' style="color:var(--merah)"') + '>' + (HS[x.hasil] || esc(x.hasil)) + (x.pesan ? '<small style="display:block">' + esc(x.pesan) + '</small>' : '') + '</td></tr>'; }).join('') + '</tbody></table></div>';
  }

  // ---------- Kirim ----------
  function buka(kw) {
    if (A.u) return; var x = A.d.baris.filter(function (y) { return y.k + '|' + y.w === kw; })[0]; if (!x || x.al) return;
    var U = A.u = { x: x, stok: String(x.kr), toko: {}, yakin: false, token: 'S' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 12) };
    TOKO.forEach(function (t) { var L = x.l.filter(function (y) { return y.p === t[0] && !y.t; }); U.toko[t[0]] = { L: L, m: mode(t[0]), c: !!(L.length && mode(t[0])) }; });
    dialog();
  }
  function tutup() { if (A.u && A.u.jalan) return; var e = $('kpsD'), s = A.u && A.u.hasil; if (e) e.remove(); A.u = null; if (s) muat(); }
  function rencana() {   // satu kiriman = satu produk di satu toko
    var U = A.u, n = +U.stok, K = {}; TOKO.forEach(function (t) { var o = U.toko[t[0]]; if (o.c) o.L.forEach(function (y) { if (+y.s !== n) { var k = t[0] + '|' + y.ip; (K[k] = K[k] || { p: t[0], ip: y.ip, n: y.n, sku: [] }).sku.push({ id: y.id, stok: n }); } }); }); return Object.keys(K).map(function (k) { return K[k]; });
  }
  function nilai() {
    var U = A.u, kosong = U.stok === '', n = +U.stok, R = kosong ? [] : rencana();
    return { R: R, nol: !kosong && n === 0 && R.length > 0, salah: kosong ? 'Isi jumlah stoknya dulu.' : n > U.x.kr ? 'Paling banyak ' + fmt(U.x.kr) + ', sesuai yang bisa dijual.' : !TOKO.some(function (t) { return U.toko[t[0]].c; }) ? 'Pilih tokonya dulu.' : !R.length ? 'Stok di toko yang dipilih sudah sama.' : '' };
  }
  function ringkas() {
    var U = A.u, v = nilai(), e = $('kpsR'); if (!e) return;
    e.innerHTML = v.salah ? '<p class="sb" style="margin:0' + (/Paling/.test(v.salah) ? ';color:var(--merah);font-weight:700' : '') + '">' + esc(v.salah) + '</p>' : '<p style="margin:0">Stok di toko yang dicentang menjadi <b>' + fmt(U.stok) + '</b>. Pembeli langsung melihatnya.</p>' +
      (v.nol ? '<label style="display:flex;gap:8px;align-items:center;margin-top:8px;color:var(--merah);font-weight:700"><input type="checkbox" id="kpsY"' + (U.yakin ? ' checked' : '') + '> Stok jadi 0, produknya tidak bisa dibeli. Memang kosong.</label>' : '');
    if ($('kpsY')) $('kpsY').onchange = function () { U.yakin = this.checked; ringkas(); };
    $('kpsK').disabled = !!v.salah || (v.nol && !U.yakin);
  }
  function dialog() {
    var U = A.u, e = $('kpsD'); if (!U) return; var x = U.x;
    if (!e) { e = document.createElement('div'); e.id = 'kpsD'; e.setAttribute('role', 'dialog'); e.setAttribute('aria-modal', 'true'); e.setAttribute('aria-label', 'Kirim stok'); e.style.cssText = 'position:fixed;inset:0;z-index:999;background:rgba(12,31,64,.55);display:flex;align-items:center;justify-content:center;padding:16px'; document.body.appendChild(e); e.onclick = function (v) { if (v.target === e) tutup(); }; }
    var isi = '<h3 style="margin:0">' + esc(nama(x)) + ' <span style="font-weight:500">' + esc(x.n) + '</span></h3>';
    if (U.hasil) isi += '<div>' + U.hasil.map(function (r) { var ok = r.hasil === 'ok' || r.hasil === 'sama'; return '<div style="padding:8px 0;border-top:1px solid var(--garis)">' + titik(r.p) + '<b' + (ok ? '' : ' style="color:var(--merah)"') + '>' + (r.hasil === 'ok' ? 'Stok berhasil diubah' : r.hasil === 'sama' ? 'Stoknya sudah sama' : r.hasil === 'belum_terbaca' ? 'Terkirim, cek lagi di toko' : 'Belum diubah') + '</b><small style="display:block;color:var(--abu)">' + esc(r.nama) + (r.pesan && r.hasil !== 'sama' ? '. ' + esc(r.pesan) : '') + '</small></div>'; }).join('') + '</div><div><button type="button" class="tbl pri" id="kpsT">Selesai</button></div>';
    else if (U.jalan) isi += '<div class="ksg" role="status">Mengirim stok… <span id="kpsN">0</span> dari ' + fmt(U.dari) + ' produk. Jangan ditutup dulu.</div>';
    else isi += '<p class="sb" style="margin:0">Packing ' + fmt(x.kp) + ' + gudang ' + fmt(x.g) + (+x.d ? ' − dipesan ' + fmt(x.d) : '') + ' = <b>' + fmt(x.kr) + ' bisa dijual</b> · dihitung ' + jam(x.h) + '</p>' +
      '<label style="font-weight:700">Stok di toko<input class="isian" id="kpsS" type="text" inputmode="numeric" autocomplete="off" value="' + esc(U.stok) + '" style="font-size:22px;font-weight:800;margin:4px 0 0"></label><div>' + TOKO.map(function (t) {
        var o = U.toko[t[0]], ada = o.L.length, S = o.L.map(function (y) { return +y.s || 0; }), a = Math.min.apply(0, S), z = Math.max.apply(0, S);
        return '<label style="display:flex;gap:10px;align-items:center;padding:8px 0;border-top:1px solid var(--garis)' + (ada && o.m ? '' : ';color:var(--abu)') + '"><input type="checkbox" data-kps-t="' + t[0] + '"' + (o.c ? ' checked' : '') + (ada && o.m ? '' : ' disabled') + '><span style="flex:1">' + titik(t[0]) + t[1] + '<small style="display:block;color:var(--abu)">' + (!ada ? 'tidak dijual, belum dipasangkan, atau angka tetap' : !o.m ? 'masih diatur Master Online' : ada > 1 ? ada + ' produk' : 'sekarang di toko') + '</small></span>' + (ada ? '<b>' + fmt(a) + (z > a ? '–' + fmt(z) : '') + '</b>' : '') + '</label>'; }).join('') + '</div>' +
      '<div id="kpsR"></div><div style="display:flex;gap:8px;flex-wrap:wrap"><button type="button" class="tbl pri" id="kpsK" disabled>Kirim ke toko</button><button type="button" class="tbl" id="kpsT">Batal</button></div>';
    e.innerHTML = '<div style="background:#fff;border-radius:16px;padding:18px;width:min(520px,100%);max-height:100%;overflow:auto;display:flex;flex-direction:column;gap:12px">' + isi + '</div>';
    if ($('kpsT')) $('kpsT').onclick = tutup;
    if ($('kpsS')) { var i = $('kpsS'); i.focus(); i.select(); i.oninput = function () { i.value = U.stok = i.value.replace(/\D/g, '').slice(0, 4).replace(/^0+(?=\d)/, ''); U.yakin = false; ringkas(); }; }
    e.querySelectorAll('[data-kps-t]').forEach(function (b) { b.onchange = function () { U.toko[b.getAttribute('data-kps-t')].c = b.checked; U.yakin = false; ringkas(); }; });
    if ($('kpsK')) { $('kpsK').onclick = kirim; ringkas(); }
  }
  async function kirim() {
    var U = A.u, v = nilai(); if (!U || U.jalan || v.salah || (v.nol && !U.yakin)) return; U.jalan = true; U.dari = v.R.length; dialog(); var H = [], putus = 'Internet terputus. Cek Riwayat sebelum mengulang.';
    for (var i = 0; i < v.R.length; i++) {
      var r = v.R[i], d;
      try { var z = await A.sb.functions.invoke('stok-kirim', { body: { aksi: 'kirim', platform: r.p, id_produk: r.ip, token: U.token, yakin: U.yakin, sku: r.sku } }); d = z.data; if (!d) { try { d = await z.error.context.json(); } catch (e) { d = { pesan: putus }; } } } catch (e) { d = { pesan: putus }; }
      H.push({ p: r.p, nama: r.n, hasil: d.ok ? d.hasil : 'gagal', pesan: d.pesan }); var e = $('kpsN'); if (e) e.textContent = fmt(i + 1);
      if (!/^(ok|sama)$/.test(H[H.length - 1].hasil)) { v.R.slice(i + 1).forEach(function (y) { H.push({ p: y.p, nama: y.n, hasil: 'gagal', pesan: 'Tidak dikirim karena yang sebelumnya belum berhasil.' }); }); break; }
    }
    U.jalan = false; U.hasil = H; dialog();
  }
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && A.u) tutup(); });

  function isi() { $('kpsTb').innerHTML = tabel(); A.el.querySelectorAll('[data-kps]').forEach(function (b) { b.onclick = function () { buka(b.getAttribute('data-kps')); }; }); }
  function gambar() {
    var D = A.d, N = { kirim: 0, cocok: 0, belum: 0 }, bk = terbuka(), tk = TOKO.filter(function (t) { return !mode(t[0]); }); D.baris.forEach(function (x) { N[kelompok(x)]++; });
    var T = [['kirim', 'Perlu dikirim', N.kirim], ['cocok', 'Sudah cocok', N.cocok], ['belum', 'Belum bisa dikirim', N.belum], ['riwayat', 'Riwayat', D.riwayat.length]];
    A.el.innerHTML = (tk.length ? '<div class="msg tunggu"><b>' + (bk.length ? tk.map(function (t) { return t[1]; }).join(' dan ') + ' masih terkunci.' : 'Masih terkunci, hanya untuk dilihat.') + '</b> Stok' + (bk.length ? ' toko itu' : ' toko') + ' masih dikirim Master Online.</div>' : '') +
      '<div class="cd"><div class="kpl"><h3>Stok toko</h3><span class="sb">bisa dijual = packing + gudang − yang sudah dipesan</span></div><div role="group" aria-label="Pilih daftar" style="display:flex;gap:8px;flex-wrap:wrap;margin:0 0 10px">' + T.map(function (t) { var on = A.tab === t[0]; return '<button type="button" class="tbl" data-kps-tab="' + t[0] + '" aria-pressed="' + on + '"' + (on ? ' style="background:var(--navy,#172434);color:#fff;border-color:var(--navy,#172434)"' : '') + '>' + t[1] + ' (' + fmt(t[2]) + ')</button>'; }).join('') + '</div>' +
      '<input class="isian" type="search" id="kpsC" placeholder="Cari kode, nama, atau warna" aria-label="Cari barang" value="' + esc(A.cari) + '" style="max-width:340px;margin:0 0 10px"><div id="kpsTb"></div></div>' +
      '<p class="sb">Stok kita dihitung ' + (D.stok ? jam(D.stok) : '–') + '. Stok toko ditarik ' + TOKO.filter(function (t) { return D.ditarik[t[0]]; }).map(function (t) { return t[1] + ' ' + jam(D.ditarik[t[0]]); }).join(', ') + ', dan dibaca lagi langsung dari toko sebelum dikirim.</p>';
    A.el.querySelectorAll('[data-kps-tab]').forEach(function (b) { b.onclick = function () { A.tab = b.getAttribute('data-kps-tab'); gambar(); }; });
    $('kpsC').oninput = function () { A.cari = this.value; isi(); }; isi();
  }
  window.KpStok = { gambar: function (el, sb) { A.el = el; A.sb = sb; if (A.d) gambar(); else el.innerHTML = '<div class="ksg">Memuat stok toko…</div>'; muat(); }, _A: A };
})();
