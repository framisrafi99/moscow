/* =====================================================================
   PRODUK BARU (Kantor Packing › Produk & harga) - 24 Des 2026
   Sekali isi, produknya dibuat di Shopee, Tokopedia, dan Lazada lewat Edge Function produk-baru (sql/374). Selalu tersembunyi dulu; ditayangkan setelah diperiksa.
   Kategori, merek, atribut, dan kurir disalin dari produk lama yang mirip (produk contoh), jadi tidak diisi lagi.
   Foto dirapikan jadi persegi 1200 px di browser, lalu diteruskan ke toko; tidak disimpan di sistem.
   ===================================================================== */
(function () {
  var TOKO = [['shopee', 'Shopee', '#EE4D2D'], ['tiktok', 'Tokopedia', '#03AC0E'], ['lazada', 'Lazada', '#1A3FD6']], MAKS = 8;
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function fmt(n) { return Math.round(Number(n) || 0).toLocaleString('id-ID'); }
  function $(i) { return document.getElementById(i); }
  function np(p) { return TOKO.filter(function (t) { return t[0] === p; })[0][1]; }
  function titik(p) { return '<span aria-hidden="true" style="display:inline-block;width:9px;height:9px;border-radius:50%;margin-right:6px;background:' + TOKO.filter(function (t) { return t[0] === p; })[0][2] + '"></span>'; }
  function jam(w) { var d = new Date(Date.parse(w) + 8 * 3600e3).toISOString(); return d.slice(8, 10) + '/' + d.slice(5, 7) + ' ' + d.slice(11, 16); }
  function kosong() { return { token: 'P' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 12), mirip: '', contoh: {}, foto: [], nama: '', deskripsi: '', berat: '', p: '', l: '', t: '', namaVarian: 'Warna', varian: [{ barang: '', nama: '', harga: '', stok: '', foto: 0 }], toko: { shopee: true, tiktok: true, lazada: true }, hasil: null }; }
  var A = { el: null, sb: null, d: null, F: kosong(), r: null, jalan: '', pesan: '', P: null, prod: null };

  function siapData() {
    A.P = {}; A.d.barang.forEach(function (b) { (b.w.length ? b.w : ['']).forEach(function (w) { A.P[(b.k + (w ? ' ' + w : '')).toUpperCase()] = { k: b.k, w: w, n: b.n }; }); });
    A.prod = { shopee: {}, tiktok: {}, lazada: {} }; A.d.baris.forEach(function (x) { x.l.forEach(function (y) { var o = A.prod[y.p][y.ip] = A.prod[y.p][y.ip] || { n: y.n, k: {} }; o.k[x.k] = (o.k[x.k] || 0) + 1; }); });
  }
  function info(k) { var L = A.d.baris.filter(function (x) { return x.k === k; }); return { hpp: L[0] ? +L[0].hpp || 0 : 0, hj: L[0] ? +L[0].hj || 0 : 0, ada: TOKO.filter(function (t) { return L.some(function (x) { return x.l.some(function (y) { return y.p === t[0]; }); }); }).map(function (t) { return t[1]; }) }; }
  // Produk contoh untuk satu barang: yang isinya paling banyak barang itu.
  function cariContoh(k) { var h = {}; TOKO.forEach(function (t) { var P = A.prod[t[0]], L = Object.keys(P).filter(function (i) { return P[i].k[k]; }).sort(function (a, b) { return Object.keys(P[a].k).length - Object.keys(P[b].k).length || P[b].k[k] - P[a].k[k]; }); if (L[0]) h[t[0]] = L[0]; }); return h; }

  async function panggil(badan) {
    try { var z = await A.sb.functions.invoke('produk-baru', { body: badan }), d = z.data; if (!d) { try { d = await z.error.context.json(); } catch (e) { d = { ok: false, putus: true, pesan: 'Internet terputus.' }; } } return d; } catch (e) { return { ok: false, putus: true, pesan: 'Internet terputus.' }; }
  }
  async function pakaiContoh() {
    var F = A.F, o = A.P[F.mirip.trim().toUpperCase()] || A.P[Object.keys(A.P).filter(function (x) { return A.P[x].k === F.mirip.trim().toUpperCase(); })[0]]; if (!o) { A.pesan = 'Pilih barang dari daftar yang muncul.'; return gambar(); }
    F.contoh = cariContoh(o.k); TOKO.forEach(function (t) { F.toko[t[0]] = !!F.contoh[t[0]]; }); A.pesan = ''; var p = TOKO.map(function (t) { return t[0]; }).filter(function (q) { return F.contoh[q]; })[0];
    if (!p) { A.pesan = 'Barang itu belum dijual di toko mana pun. Pilih barang lain yang mirip.'; return gambar(); }
    A.jalan = 'Membaca produk contoh…'; gambar(); var r = await panggil({ aksi: 'contoh', platform: p, id_produk: F.contoh[p] }); A.jalan = '';
    if (!r.ok) A.pesan = r.pesan; else { if (!F.berat) F.berat = r.berat || ''; ['p', 'l', 't'].forEach(function (k) { if (!F[k]) F[k] = Math.ceil(r[k]) || ''; }); if (!F.deskripsi.trim()) F.deskripsi = r.deskripsi.slice(0, 3000); }
    gambar();
  }

  // ---------- Foto ----------
  function b64(b) { return new Promise(function (ok, x) { var r = new FileReader(); r.onload = function () { ok(String(r.result)); }; r.onerror = x; r.readAsDataURL(b); }); }
  async function olahFoto(f) {
    var g = await createImageBitmap(f, { imageOrientation: 'from-image' }), S = 1200, c = document.createElement('canvas'); c.width = c.height = S; var x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, S, S);
    if (Math.min(g.width, g.height) < 330) throw new Error('fotonya terlalu kecil');
    var s = Math.min(S / g.width, S / g.height); x.imageSmoothingQuality = 'high'; x.drawImage(g, (S - g.width * s) / 2, (S - g.height * s) / 2, g.width * s, g.height * s);
    for (var q = .9; ; q -= .12) { var b = await new Promise(function (ok) { c.toBlob(ok, 'image/jpeg', q); }); if (b.size < 900000 || q < .4) return b64(b); }
  }
  async function tambahFoto(L) {
    var g = []; for (var i = 0; i < L.length && A.F.foto.length < MAKS; i++) { try { A.F.foto.push(await olahFoto(L[i])); } catch (e) { g.push(L[i].name + ' (' + (/kecil/.test(e.message) ? e.message : 'bukan foto yang bisa dibaca') + ')'); } }
    A.pesan = g.length ? 'Foto tidak dipakai: ' + g.join(', ') : ''; gambar();
  }
  function geser(i, ke) { var F = A.F, x = F.foto.splice(i, 1)[0]; if (ke >= 0) F.foto.splice(ke, 0, x); F.varian.forEach(function (v) { var n = v.foto - 1; if (n < 0) return; if (n === i) n = ke; else { if (n > i) n--; if (ke >= 0 && n >= ke) n++; } v.foto = n + 1; }); gambar(); }

  // ---------- Periksa ----------
  function periksa() {
    var F = A.F, G = [], V = F.varian, T = TOKO.filter(function (t) { return F.toko[t[0]] && F.contoh[t[0]]; }), nm = F.nama.trim().replace(/\s+/g, ' '), ds = F.deskripsi.trim();
    if (!Object.keys(F.contoh).length) G.push('Pilih barang yang mirip.'); else if (!T.length) G.push('Pilih tokonya.');
    if (!F.foto.length) G.push('Tambahkan foto, minimal 1.');
    if (nm.length < 25) G.push('Nama produk minimal 25 huruf, sekarang ' + nm.length + '.'); if (nm.length > 255) G.push('Nama produk terlalu panjang.');
    if (ds.length < 20) G.push('Deskripsi minimal 20 huruf.'); if (ds.length > 3000) G.push('Deskripsi paling panjang 3.000 huruf, sekarang ' + fmt(ds.length) + '.');
    if (!(+F.berat >= 1) || !(+F.p >= 1) || !(+F.l >= 1) || !(+F.t >= 1)) G.push('Isi berat dan ukuran paket.');
    var ada = {}, nv = {}, nf = V.filter(function (v) { return v.foto; }).length;
    V.forEach(function (v, i) {
      var o = A.P[v.barang.trim().toUpperCase()], b = V.length > 1 ? 'Baris ' + (i + 1) + ': ' : ''; if (!o) return G.push(b + 'pilih kode barang dari daftar.');
      var k = o.k + '|' + o.w, h = info(o.k).hpp; if (ada[k]) G.push(b + 'barangnya sama dengan baris lain.'); ada[k] = 1;
      if (!(+v.harga >= 100)) G.push(b + 'isi harga.'); else if (h && +v.harga < h) G.push(b + 'harga di bawah HPP ' + fmt(h) + '.');
      if (!(+v.stok >= 1)) G.push(b + 'isi stok, minimal 1.');
      if (V.length > 1) { var n = v.nama.trim().toLowerCase(); if (!n || n.length > 20) G.push(b + 'nama pilihan 1 sampai 20 huruf.'); else if (nv[n]) G.push(b + 'nama pilihannya kembar.'); nv[n] = 1; }
    });
    if (V.length > 1 && nf && nf < V.length) G.push('Foto pilihan: isi untuk semua baris, atau kosongkan semua.');
    return { G: G, T: T };
  }
  function isiKirim() { var F = A.F; return { nama: F.nama, deskripsi: F.deskripsi, berat: +F.berat, p: +F.p, l: +F.l, t: +F.t, namaVarian: F.namaVarian, varian: F.varian.map(function (v) { var o = A.P[v.barang.trim().toUpperCase()]; return { nama: v.nama.trim(), kode: o.k, warna: o.w, harga: +v.harga, stok: +v.stok, foto: F.varian.length > 1 ? v.foto : 0 }; }) }; }
  async function kirim() {
    var F = A.F, q = periksa(); if (A.jalan || q.G.length) return; F.hasil = F.hasil || {}; var foto = F.foto.map(function (x) { return x.slice(x.indexOf(',') + 1); }), isi = isiKirim();
    for (var i = 0; i < q.T.length; i++) { var p = q.T[i][0], h = F.hasil[p]; if (h && /sembunyi|tayang|periksa/.test(h.hasil)) continue; A.jalan = 'Membuat produk di ' + np(p) + '… Jangan ditutup dulu.'; gambar();
      var r = await panggil({ aksi: 'kirim', platform: p, token: F.token, contoh: F.contoh[p], isi: isi, foto: foto });
      F.hasil[p] = r.ok ? { hasil: r.hasil === 'sudah' ? 'sembunyi' : r.hasil, pesan: r.pesan } : { hasil: r.putus ? 'periksa' : 'gagal', pesan: r.pesan + (r.putus ? ' Muat ulang daftar di bawah sebelum mengulang.' : '') }; }
    A.jalan = ''; await muat();
  }
  async function tayang(token, L) {
    if (A.jalan) return; var g = []; for (var i = 0; i < L.length; i++) { A.jalan = 'Menayangkan di ' + np(L[i]) + '…'; gambar(); var r = await panggil({ aksi: 'tayang', platform: L[i], token: token }); if (!r.ok) g.push(np(L[i]) + ': ' + r.pesan); else if (A.F.token === token && A.F.hasil) A.F.hasil[L[i]] = { hasil: 'tayang' }; }
    A.jalan = ''; A.pesan = g.length ? 'Belum tayang. ' + g.join(' ') + ' Bisa ditayangkan dari Seller Center.' : ''; await muat();
  }
  async function muat() { var r; try { r = await A.sb.rpc('kp_produk_baru_daftar'); } catch (e) { r = { error: { message: 'Internet terputus.' } }; } if (r.error) A.pesan = 'Daftar gagal dimuat: ' + r.error.message; else A.r = r.data; gambar(); }

  // ---------- Tampilan ----------
  var ARTI = { sembunyi: ['Sudah dibuat, masih tersembunyi', '#8a4b00'], tayang: ['Sudah tayang', '#1c7a41'], gagal: ['Belum dibuat', 'var(--merah)'], periksa: ['Perlu dicek di Seller Center', 'var(--merah)'], proses: ['Sedang dibuat', 'var(--abu)'] };
  function hasilToko(H) { return TOKO.filter(function (t) { return H[t[0]]; }).map(function (t) { var h = H[t[0]], a = ARTI[h.hasil] || [h.hasil, 'var(--abu)']; return '<div style="padding:6px 0">' + titik(t[0]) + t[1] + ': <b style="color:' + a[1] + '">' + esc(a[0]) + '</b>' + (h.pesan ? '<small style="display:block;color:var(--abu);overflow-wrap:anywhere">' + esc(h.pesan) + '</small>' : '') + '</div>'; }).join(''); }
  function siapTayang(H) { return TOKO.map(function (t) { return t[0]; }).filter(function (p) { return H[p] && H[p].hasil === 'sembunyi'; }); }
  function langkah(n, j, k, isi) { return '<section style="border-top:1px solid var(--garis);padding:16px 0"><h4 style="margin:0 0 2px;font-size:16px">' + n + '. ' + j + '</h4><p class="sb" style="margin:0 0 10px">' + k + '</p>' + isi + '</section>'; }
  function gambar() {
    if (!A.el || !A.el.isConnected) return; var F = A.F, mati = A.jalan ? ' disabled' : '', jadi = F.hasil && Object.keys(F.hasil).some(function (p) { return /sembunyi|tayang|periksa/.test(F.hasil[p].hasil); }), aw = document.activeElement && document.activeElement.getAttribute && document.activeElement.getAttribute('data-kb');
    var h = (A.pesan ? '<div class="msg bad">' + esc(A.pesan) + '</div>' : '') + (A.jalan ? '<div class="msg tunggu" role="status"><b>' + esc(A.jalan) + '</b></div>' : '');
    if (A.r && !A.r.boleh) { A.el.innerHTML = h + '<div class="ksg">Produk baru belum dibuka untuk akun ini.</div>'; return; }
    if (F.hasil) { var S = siapTayang(F.hasil), gg = Object.keys(F.hasil).filter(function (p) { return F.hasil[p].hasil === 'gagal'; });
      h += '<div style="border:2px solid var(--navy,#172434);border-radius:14px;padding:14px 16px;margin:0 0 14px"><b>' + esc(F.nama.trim()) + '</b>' + hasilToko(F.hasil) + (S.length ? '<p class="sb" style="margin:6px 0 10px">Periksa dulu di Seller Center: foto, harga, dan kategorinya. Pembeli belum bisa melihatnya.</p>' : '') + '<div style="display:flex;gap:8px;flex-wrap:wrap">' + (S.length ? '<button type="button" class="tbl pri" data-kb-tayang="' + esc(F.token) + '" data-l="' + S.join() + '"' + mati + '>Tayangkan di ' + S.length + ' toko</button>' : '') + (jadi ? '<button type="button" class="tbl" id="kbBaru"' + mati + '>Buat produk lain</button>' : '') + '</div>' + (gg.length ? '<p class="sb" style="margin:10px 0 0">Toko yang belum dibuat bisa diulang: perbaiki isiannya, lalu tekan tombol di bawah.</p>' : '') + '</div>'; }
    var brg = '<datalist id="kbBarang">' + Object.keys(A.P).map(function (k) { return '<option value="' + esc(k) + '">' + esc(A.P[k].n) + '</option>'; }).join('') + '</datalist>';
    var K = {}; A.d.baris.forEach(function (x) { K[x.k] = x.n; });
    h += brg + '<datalist id="kbMirip">' + Object.keys(K).map(function (k) { return '<option value="' + esc(k) + '">' + esc(K[k]) + '</option>'; }).join('') + '</datalist>' +
      langkah(1, 'Barang yang mirip', 'Pilih barang lama yang sejenis. Kategori, merek, dan kurirnya disalin dari situ.', '<div style="display:flex;gap:8px;flex-wrap:wrap"><input class="isian" list="kbMirip" data-kb="mirip" value="' + esc(F.mirip) + '" placeholder="Ketik kode, contoh K017" aria-label="Barang yang mirip" style="flex:1 1 220px;max-width:340px;margin:0"' + mati + '><button type="button" class="tbl" id="kbPakai"' + mati + '>Pakai</button></div>' +
        (Object.keys(F.contoh).length ? TOKO.map(function (t) { var i = F.contoh[t[0]]; return '<label style="display:flex;gap:10px;align-items:center;padding:8px 0"><input type="checkbox" data-kb-toko="' + t[0] + '"' + (F.toko[t[0]] && i ? ' checked' : '') + (i ? '' : ' disabled') + mati + '><span>' + titik(t[0]) + '<b>' + t[1] + '</b><small style="display:block;color:var(--abu)">' + (i ? 'contoh: ' + esc(A.prod[t[0]][i].n) : 'barang ini tidak dijual di ' + t[1] + ', pilih barang lain kalau mau dibuat di sini juga') + '</small></span></label>'; }).join('') : '')) +
      langkah(2, 'Foto', 'Paling banyak ' + MAKS + '. Foto pertama jadi foto utama. Bukan foto persegi akan diberi tepi putih.', '<div style="display:flex;gap:10px;flex-wrap:wrap">' + F.foto.map(function (x, i) { return '<div style="width:150px"><img src="' + x + '" alt="Foto ' + (i + 1) + '" style="width:150px;height:150px;object-fit:cover;border:1px solid var(--garis);border-radius:10px;display:block"><small style="display:block;text-align:center;margin:3px 0">' + (i ? 'Foto ' + (i + 1) : '<b>Utama</b>') + '</small><div style="display:flex;gap:4px;justify-content:center">' + (i ? '<button type="button" class="tbl" style="padding:4px 8px" data-kb-depan="' + i + '"' + mati + '>Utamakan</button>' : '') + '<button type="button" class="tbl" style="padding:4px 8px" data-kb-buang="' + i + '"' + mati + ' aria-label="Hapus foto ' + (i + 1) + '">Hapus</button></div></div>'; }).join('') + '</div>' + (F.foto.length < MAKS ? '<label class="tbl" style="display:inline-flex;align-items:center;margin-top:10px;cursor:pointer">Tambah foto<input type="file" id="kbFoto" accept="image/*" multiple style="position:absolute;opacity:0;width:1px;height:1px"' + mati + '></label>' : '')) +
      langkah(3, 'Nama dan deskripsi', 'Dipakai di semua toko. Deskripsi awalnya disalin dari barang contoh, jadi <b>ubah dulu</b>.', '<label style="font-weight:600">Nama produk<input class="isian" data-kb="nama" maxlength="255" value="' + esc(F.nama) + '" style="margin:4px 0 2px"' + mati + '></label><small id="kbNNama" class="sb"></small><label style="font-weight:600;display:block;margin-top:10px">Deskripsi<textarea class="isian" data-kb="deskripsi" rows="9" maxlength="3000" style="margin:4px 0 2px"' + mati + '>' + esc(F.deskripsi) + '</textarea></label><small id="kbNDes" class="sb"></small>') +
      langkah(4, 'Paket', 'Setelah dibungkus.', '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(120px,1fr));gap:10px">' + [['berat', 'Berat (gram)'], ['p', 'Panjang (cm)'], ['l', 'Lebar (cm)'], ['t', 'Tinggi (cm)']].map(function (x) { return '<label>' + x[1] + '<input class="isian" inputmode="numeric" data-kb="' + x[0] + '" data-angka="1" value="' + esc(F[x[0]]) + '" style="margin:4px 0 0"' + mati + '></label>'; }).join('') + '</div>') +
      langkah(5, 'Barang, harga, dan stok', 'Satu baris untuk produk tanpa pilihan. Kalau ada beberapa warna atau ukuran, tambah barisnya.', (F.varian.length > 1 ? '<label style="display:block;max-width:220px;margin:0 0 10px">Nama kelompok pilihan<input class="isian" data-kb="namaVarian" maxlength="14" value="' + esc(F.namaVarian) + '" placeholder="Warna / Ukuran" style="margin:4px 0 0"' + mati + '></label>' : '') +
        F.varian.map(function (v, i) { var o = A.P[v.barang.trim().toUpperCase()], q = o && info(o.k), f = function (k, n, a, w) { return '<label style="flex:1 1 ' + w + 'px">' + n + '<input class="isian" data-kb="v' + i + '.' + k + '"' + a + ' value="' + esc(k === 'harga' || k === 'stok' ? (v[k] ? fmt(v[k]) : '') : v[k]) + '" style="margin:4px 0 0"' + mati + '></label>'; };
          return '<div style="padding:10px 0;' + (i ? 'border-top:1px dashed var(--garis)' : '') + '"><div style="display:flex;gap:10px;flex-wrap:wrap;align-items:flex-end">' + f('barang', 'Kode barang', ' list="kbBarang" placeholder="Contoh: M03 OCHRE"', 190) + (F.varian.length > 1 ? f('nama', 'Nama pilihan', ' maxlength="20" placeholder="Yang dibaca pembeli"', 150) : '') + f('harga', 'Harga (Rp)', ' inputmode="numeric" data-angka="1"', 110) + f('stok', 'Stok', ' inputmode="numeric" data-angka="1"', 80) + (F.varian.length > 1 ? '<label style="flex:0 1 90px">Foto<select class="isian" data-kb="v' + i + '.foto" style="margin:4px 0 0"' + mati + '><option value="0">–</option>' + F.foto.map(function (_, n) { return '<option value="' + (n + 1) + '"' + (v.foto === n + 1 ? ' selected' : '') + '>' + (n + 1) + '</option>'; }).join('') + '</select></label><button type="button" class="tbl" data-kb-hapus="' + i + '"' + mati + '>Hapus</button>' : '') + '</div><small class="sb" data-kb-ket="' + i + '">' + ket(o, q) + '</small></div>'; }).join('') +
        '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:6px"><button type="button" class="tbl" id="kbTambah"' + mati + '>Tambah pilihan</button>' + (F.varian.length > 1 ? '<button type="button" class="tbl" id="kbSama"' + mati + '>Samakan harga dan stok dengan baris 1</button>' : '') + '</div>') +
      '<div style="border-top:1px solid var(--garis);padding:16px 0"><div id="kbCek"></div><button type="button" class="tbl pri" id="kbKirim" disabled></button><p class="sb" style="margin:8px 0 0">Produk dibuat tersembunyi dulu. Stok dikirim sekali ini saja; setelah itu hubungkan produknya di Master Online supaya stoknya ikut diatur.</p></div>';
    if (A.r && A.r.daftar.length) h += '<section style="border-top:1px solid var(--garis);padding:16px 0"><h4 style="margin:0 0 8px;font-size:16px">Yang sudah pernah dibuat</h4>' + A.r.daftar.map(function (x) { var S = siapTayang(x.toko); return '<div style="padding:10px 0;border-top:1px solid var(--garis)"><b>' + esc(x.nama) + '</b><small style="display:block;color:var(--abu)">' + jam(x.w) + ' · ' + esc(x.oleh || '') + '</small>' + hasilToko(x.toko) + (S.length && x.token !== F.token ? '<button type="button" class="tbl" data-kb-tayang="' + esc(x.token) + '" data-l="' + S.join() + '"' + mati + '>Tayangkan di ' + S.length + ' toko</button>' : '') + '</div>'; }).join('') + '</section>';
    A.el.innerHTML = h; pasang(); ringkas(); if (aw) { var e = A.el.querySelector('[data-kb="' + aw + '"]'); if (e) e.focus(); }
  }
  function ket(o, q) { return !o ? '' : esc(o.n) + ' · HPP ' + (q.hpp ? fmt(q.hpp) : 'belum ada') + (q.hj ? ' · harga Master Data ' + fmt(q.hj) : '') + (q.ada.length ? '<b style="color:#b45309"> · kode ini sudah dijual di ' + q.ada.join(', ') + '</b>' : ''); }
  function ringkas() {
    var F = A.F, q = periksa(), b = $('kbKirim'), c = $('kbCek'), n = q.T.filter(function (t) { var h = F.hasil && F.hasil[t[0]]; return !(h && /sembunyi|tayang|periksa/.test(h.hasil)); }); if (!b) return;
    $('kbNNama').textContent = F.nama.trim().length + ' huruf, minimal 25'; $('kbNDes').textContent = fmt(F.deskripsi.trim().length) + ' dari 3.000 huruf';
    c.innerHTML = q.G.length ? '<p style="margin:0 0 4px"><b>Yang masih perlu diisi:</b></p><ul style="margin:0 0 12px;padding-left:20px">' + q.G.slice(0, 6).map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + (q.G.length > 6 ? '<li>dan ' + (q.G.length - 6) + ' lagi</li>' : '') + '</ul>' : '';
    b.disabled = !!(A.jalan || q.G.length || !n.length); b.textContent = n.length ? 'Buat di ' + n.map(function (t) { return t[1]; }).join(', ') : F.hasil ? 'Sudah dibuat di toko yang dipilih' : 'Buat produk';
  }
  function pasang() {
    var F = A.F, el = A.el;
    el.querySelectorAll('[data-kb]').forEach(function (e) {
      var k = e.getAttribute('data-kb'), m = k.match(/^v(\d+)\.(.+)$/), o = m ? F.varian[+m[1]] : F, n = m ? m[2] : k;
      e[e.tagName === 'SELECT' ? 'onchange' : 'oninput'] = function () { var v = e.value; if (n === 'foto') v = +v; else if (e.getAttribute('data-angka')) { v = +v.replace(/\D/g, '').slice(0, 9) || ''; e.value = v && m ? fmt(v) : v; } o[n] = v;
        if (n === 'barang') { var x = A.P[v.trim().toUpperCase()]; el.querySelector('[data-kb-ket="' + m[1] + '"]').innerHTML = ket(x, x && info(x.k)); if (x && !o.harga && info(x.k).hj) { o.harga = info(x.k).hj; el.querySelector('[data-kb="v' + m[1] + '.harga"]').value = fmt(o.harga); } if (x && x.w && !o.nama) { o.nama = x.w.toLowerCase().replace(/(^|\s)\S/g, function (c) { return c.toUpperCase(); }).slice(0, 20); var y = el.querySelector('[data-kb="v' + m[1] + '.nama"]'); if (y) y.value = o.nama; } }
        ringkas(); };
      if (n === 'mirip') e.onkeydown = function (v) { if (v.key === 'Enter') { v.preventDefault(); pakaiContoh(); } };
    });
    el.querySelectorAll('[data-kb-toko]').forEach(function (b) { b.onchange = function () { F.toko[b.getAttribute('data-kb-toko')] = b.checked; ringkas(); }; });
    el.querySelectorAll('[data-kb-depan]').forEach(function (b) { b.onclick = function () { geser(+b.getAttribute('data-kb-depan'), 0); }; });
    el.querySelectorAll('[data-kb-buang]').forEach(function (b) { b.onclick = function () { geser(+b.getAttribute('data-kb-buang'), -1); }; });
    el.querySelectorAll('[data-kb-hapus]').forEach(function (b) { b.onclick = function () { F.varian.splice(+b.getAttribute('data-kb-hapus'), 1); gambar(); }; });
    el.querySelectorAll('[data-kb-tayang]').forEach(function (b) { b.onclick = function () { if (b.getAttribute('data-yakin') !== '1') { b.setAttribute('data-yakin', '1'); b.textContent = 'Yakin? Pembeli langsung bisa melihat dan membeli'; return; } tayang(b.getAttribute('data-kb-tayang'), b.getAttribute('data-l').split(',')); }; });
    if ($('kbPakai')) $('kbPakai').onclick = pakaiContoh; if ($('kbFoto')) $('kbFoto').onchange = function () { tambahFoto([].slice.call(this.files)); };
    $('kbTambah').onclick = function () { if (F.varian.length < 30) F.varian.push({ barang: '', nama: '', harga: '', stok: '', foto: 0 }); gambar(); };
    if ($('kbSama')) $('kbSama').onclick = function () { F.varian.forEach(function (v) { v.harga = F.varian[0].harga; v.stok = F.varian[0].stok; }); gambar(); };
    if ($('kbBaru')) $('kbBaru').onclick = function () { A.F = kosong(); A.pesan = ''; gambar(); };
    $('kbKirim').onclick = kirim;
  }
  window.KpBaru = { gambar: function (el, sb, d) { A.el = el; A.sb = sb; A.d = d; siapData(); gambar(); if (!A.jalan) muat(); }, _A: A };
})();
