/* =====================================================================
   STOK OPNAME (aplikasi Gudang Utama) - 28 Des 2026
   Satu layar untuk menghitung barang Gudang Utama dan Kantor Packing: scan label barcode (barang_barcode) atau isi manual.
   Hitungan disimpan dulu di perangkat ini. Saat dikirim, selisihnya memakai jalur yang sudah ada:
     Gudang Utama   -> rpc gudang_opname (maks 300 baris, jadi dipecah per kode barang)
     Kantor Packing -> KantorPacking.gdxKpHitungW (rpc kp_ajuan)
   Stok baru berubah setelah disetujui manajemen Moscow Supplies. Barang yang tidak dihitung tidak pernah dianggap 0.
   Stok sistem sengaja tidak ditampilkan saat menghitung supaya hasilnya jujur; baru muncul di layar Periksa.
   Opname.gambar(el, sb, { nama })
   ===================================================================== */
(function () {
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function f(n) { return String(Math.round(Number(n) || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, '.'); }
  function jam(t) { return new Date(t + 8 * 3600e3).toISOString().slice(11, 16); }
  function $(i) { return document.getElementById(i); }
  function acak() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 9); }
  function sidik(s) { var h = 5381; for (var i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0; return h.toString(36); }

  var CSS = '.so{max-width:820px}.so .kt{background:#fff;border:1px solid #e3e7ee;border-radius:14px;padding:14px 16px;margin-bottom:12px}.so h3{margin:0 0 6px;font-size:16px}.so .kc{font-size:13px;color:#5b6777;line-height:1.45}' +
    '.so input,.so select{box-sizing:border-box;padding:11px 12px;border:1px solid #cfd8e3;border-radius:9px;font:inherit;font-size:16px;background:#fff;max-width:100%}' +
    '.so .bt{padding:12px 16px;border:1px solid #1a78a0;border-radius:10px;background:#1a78a0;color:#fff;font:inherit;font-weight:700;cursor:pointer}.so .b2{padding:11px 14px;border:1px solid #cfd8e3;border-radius:9px;background:#fff;font:inherit;font-weight:700;font-size:14px;color:#33415c;cursor:pointer}' +
    '.so button[disabled]{opacity:.55}.so .b2[aria-pressed="true"]{background:#0C1F40;border-color:#0C1F40;color:#fff}.so .ak{display:flex;flex-wrap:wrap;gap:8px;align-items:center}' +
    '.so .hs{border:2px solid #8793a3;background:#eef1f5;border-radius:12px;padding:12px 14px;margin-top:10px}.so .hs.ok{background:#e8f7ee;border-color:#2e9e5b}.so .hs.bad{background:#fde8e8;border-color:#d43b3b}.so .hs b{font-size:18px}' +
    '.so .rw{display:flex;gap:10px;align-items:center;border-top:1px solid #eef1f5;padding:9px 0}.so .rw .i{flex:1;min-width:0;overflow-wrap:anywhere}.so .rw input{width:92px;text-align:right;font-weight:700}.so .rw.sd{background:#f2faf5}' +
    '.so .ms{margin:0 0 12px;padding:11px 13px;border-radius:9px;line-height:1.45}.so .ms.ok{background:#e6f4ea;color:#14532d}.so .ms.bad{background:#fde8e6;color:#8c1d13}.so .ms.wr{background:#fff3dc;color:#6b4200}' +
    '.so table{width:100%;border-collapse:collapse;font-size:14px}.so th,.so td{padding:8px 6px;border-top:1px solid #eef1f5;text-align:left;vertical-align:top}.so .r{text-align:right;white-space:nowrap}.so .mn{color:#b3261e;font-weight:700}.so .pl{color:#14532d;font-weight:700}' +
    '.so video{display:block;width:100%;max-height:300px;object-fit:cover;border-radius:12px;background:#000;margin-top:10px}';
  var NL = { gu: 'Gudang Utama', kp: 'Kantor Packing' }, LS = 'opnameDraf1', HARI = 86400e3;
  function kosong() { return { h: {}, s: {}, tok: acak() }; }   // h: hitungan belum dikirim {kunci:{j,t}}; s: sudah selesai (dikirim / cocok)
  var S = { lok: 'gu', d: { gu: kosong(), kp: kosong() }, nama: '', cara: 'ketik', kat: '', cari: '', saring: 'semua', brg: null, bc: {}, stok: {}, tunggu: {}, pilih: null, hasil: null, pesan: null, periksa: false, sibuk: false, batas: 60 };
  try { var dr = JSON.parse(localStorage.getItem(LS) || 'null'); if (dr && dr.d && dr.d.gu && dr.d.kp) { S.d = dr.d; S.lok = NL[dr.lok] ? dr.lok : 'gu'; S.nama = dr.nama || ''; S.cara = dr.cara === 'satu' ? 'satu' : 'ketik'; } } catch (e) { }
  ['gu', 'kp'].forEach(function (l) { Object.keys(S.d[l].s).forEach(function (k) { if (Date.now() - S.d[l].s[k].t > 7 * HARI) delete S.d[l].s[k]; }); });
  function draf() { try { localStorage.setItem(LS, JSON.stringify({ lok: S.lok, d: S.d, nama: S.nama, cara: S.cara })); } catch (e) { S.pesan = ['bad', 'Penyimpanan di perangkat ini penuh. Kirim hitungan sekarang supaya tidak hilang.']; } }
  function D() { return S.d[S.lok]; }

  var suara = null;
  function bunyi(ok) { try { suara = suara || new (window.AudioContext || window.webkitAudioContext)(); var o = suara.createOscillator(), g = suara.createGain(), t = suara.currentTime; o.type = 'square'; o.frequency.value = ok ? 1250 : 240; g.gain.value = 0.08; o.connect(g); g.connect(suara.destination); o.start(t); o.stop(t + (ok ? 0.08 : 0.45)); } catch (e) { } }

  async function muatStok(lok) {
    var m = {}, tg = {};
    if (lok === 'gu') {
      window.Gudang.lupakan(); var g = await window.Gudang.gdData(S.sb);
      Object.keys(g.stok).forEach(function (k) { m[k] = Number(g.stok[k]) || 0; });
      (g.ajuan || []).forEach(function (a) { tg[a.k + '|' + (a.w || '')] = a.no; });
    } else {
      window.KantorPacking.lupakan(); var r = await window.KantorPacking.gdxKpW(S.sb, {}), st = await window.KantorPacking.siap(S.sb);
      r.list.forEach(function (x) { if (x.r) m[x.k + '|'] = x.r; x.w.forEach(function (w) { m[x.k + '|' + w[0]] = w[1]; }); });
      st.A.pss.forEach(function (a) { if (a.bg === 'Kantor Packing' && a.st === 'Menunggu') tg[a.k + '|' + (a.w || '')] = a.no; });
    }
    S.stok[lok] = m; S.tunggu[lok] = tg;
  }
  async function muat() {
    try {
      var r = await S.sb.rpc('barang_barcode_daftar'); if (r.error) throw new Error(r.error.message);
      S.brg = (r.data || []).map(function (x) { return { id: x.k + '|' + (x.w || ''), k: x.k, w: x.w || '', n: x.n, kat: x.kat || 'Lainnya', bc: String(x.bc), off: x.off }; });
      S.bc = {}; S.ada = {}; S.info = {}; S.brg.forEach(function (x) { S.bc[x.bc] = x; S.ada[x.id] = x; S.info[x.k] = x; });
      await muatStok(S.lok); S.gagal = '';
    } catch (e) { S.gagal = e.message || 'internet terputus'; }
    gambar();
  }
  // Daftar per lokasi: semua barang aktif + warna nonaktif / "belum terbagi warna" yang di sistem masih ada angkanya.
  function daftar() {
    var m = S.stok[S.lok] || {}, h = D(), L = [], per = {};
    Object.keys(m).forEach(function (id) { if (m[id] && !S.ada[id]) { var k = id.split('|')[0], b = S.info[k]; if (b) (per[k] = per[k] || []).push({ id: id, k: k, w: id.slice(k.length + 1), n: b.n, kat: b.kat, sisa: true }); } });
    S.brg.forEach(function (x, i) {
      if (!x.off || m[x.id] || h.h[x.id] || h.s[x.id]) L.push(x);
      if (per[x.k] && (!S.brg[i + 1] || S.brg[i + 1].k !== x.k)) { L = L.concat(per[x.k]); delete per[x.k]; }
    });
    return L;
  }
  function cariId(id) { return S.ada[id] || daftar().filter(function (x) { return x.id === id; })[0]; }
  function nm(x) { return '<b>' + esc(x.k) + '</b> ' + esc(x.n) + (x.w ? ' · <b>' + esc(x.w) + '</b>' : x.sisa ? ' · <b>belum terbagi warna</b>' : ''); }
  function nmT(x) { return x.k + ' ' + x.n + (x.w ? ' ' + x.w : x.sisa ? ' (belum terbagi warna)' : ''); }
  function catat(id, j) { var d = D(); if (j === null) delete d.h[id]; else d.h[id] = { j: j, t: Date.now() }; draf(); }
  function bilangan(v) { v = String(v).trim(); return /^\d{1,6}$/.test(v) ? Number(v) : NaN; }

  function kode(v) {
    v = String(v || '').trim(); if (!v) return;
    var x = S.bc[v] || S.bc[v.replace(/^0+(?=\d{4}$)/, '')];
    if (!x) { S.pilih = null; S.hasil = ['bad', 'Barcode ' + esc(v) + ' tidak dikenal', 'Yang dibaca hanya label barcode Moscow (4 angka). Untuk barang tanpa label, cari di daftar bawah lalu isi jumlahnya.']; bunyi(false); lukisScan(); return; }
    if (S.cara === 'satu') {
      var j = ((D().h[x.id] || {}).j || 0) + 1; catat(x.id, j); S.pilih = null; S.hasil = ['ok', nm(x), 'Terhitung <b>' + f(j) + '</b>']; bunyi(true); lukisScan(); lukisDaftar(); return;
    }
    S.pilih = x.id; S.hasil = null; bunyi(true); lukisScan();
  }
  function isiPilih(tambah) {
    var x = cariId(S.pilih), i = $('soJml'), v = i ? i.value : '', j = bilangan(v), lama = D().h[S.pilih];
    if (isNaN(j)) { $('soSalah').textContent = 'Isi jumlah dengan angka bulat, minimal 0.'; bunyi(false); return; }
    if (S.cepat && S.bc[v.trim()]) { i.value = ''; S.cepat = false; $('soSalah').textContent = 'Yang masuk tadi nomor barcode, bukan jumlah. Ketik dulu jumlah ' + x.k + ' ' + x.w + ', lalu scan barang berikutnya.'; bunyi(false); return; }
    if (tambah && lama) j += lama.j;
    if (j > 1000000) { $('soSalah').textContent = 'Jumlah terlalu besar.'; return; }
    catat(S.pilih, j); S.pilih = null; S.hasil = ['ok', nm(x), 'Tersimpan: <b>' + f(j) + '</b>']; lukisScan(); lukisDaftar();
  }

  function lukisScan() {
    var el = $('soScan'); if (!el) return; var x = S.pilih && cariId(S.pilih), lama = x && D().h[x.id], h = '';
    if (x) h = '<div class="hs ok"><div>' + nm(x) + '</div>' + (lama ? '<div class="kc">Tadi sudah dihitung <b>' + f(lama.j) + '</b> (jam ' + jam(lama.t) + '). Tambah kalau ini barang di tempat lain, Ganti kalau mau menghitung ulang.</div>' : '') +
      '<div class="ak" style="margin-top:8px"><input id="soJml" inputmode="numeric" maxlength="6" autocomplete="off" placeholder="Jumlah" aria-label="Jumlah" style="width:120px;font-weight:700">' +
      (lama ? '<button type="button" class="bt" data-tambah>Tambah</button><button type="button" class="b2" data-ganti>Ganti</button>' : '<button type="button" class="bt" data-ganti>Simpan</button>') + '<button type="button" class="b2" data-tutup>Batal</button></div><div id="soSalah" class="mn" style="margin-top:6px"></div></div>';
    else if (S.hasil) h = '<div class="hs ' + S.hasil[0] + '"><div>' + (S.hasil[0] === 'bad' ? '<b>' + S.hasil[1] + '</b>' : S.hasil[1]) + '</div><div>' + S.hasil[2] + '</div></div>';
    el.innerHTML = h;
    var i = $('soJml'), wk = [];
    if (i) {
      i.oninput = function () { wk.push(Date.now()); var n = wk.length; S.cepat = i.value.length >= 4 && n >= 4 && wk[n - 1] - wk[n - 4] < 120; };   // scanner mengetik jauh lebih cepat dari jari
      i.onkeydown = function (e) { if (e.key === 'Enter') { e.preventDefault(); isiPilih(!!lama); } };
      i.focus();
    } else if (!S.kamera && matchMedia('(pointer:fine)').matches) { var c = $('soKode'); if (c) c.focus(); }
    var g = $('soMaju'); if (g) g.innerHTML = maju();
    var p = $('soPeriksa'); if (p) p.disabled = !Object.keys(D().h).length;
  }
  function maju() { var L = daftar(), d = D(), a = L.filter(function (x) { return d.h[x.id]; }).length, b = L.filter(function (x) { return !d.h[x.id] && d.s[x.id]; }).length; return '<b>' + f(a) + '</b> barang dihitung dan belum dikirim · <b>' + f(b) + '</b> sudah selesai · <b>' + f(L.length - a - b) + '</b> belum dihitung'; }
  function lukisDaftar() {
    var el = $('soDaftar'); if (!el) return; var q = S.cari.trim().toLowerCase().split(/\s+/).filter(Boolean), d = D();
    var L = daftar().filter(function (x) {
      var t = (nmT(x) + ' ' + (x.bc || '')).toLowerCase(), sd = !!(d.h[x.id] || d.s[x.id]);
      return (!S.kat || x.kat === S.kat) && q.every(function (z) { return t.indexOf(z) > -1; }) && (S.saring === 'semua' || (S.saring === 'sudah') === sd);
    });
    el.innerHTML = (L.length ? L.slice(0, S.batas).map(function (x) {
      var h = d.h[x.id], s = d.s[x.id];
      return '<div class="rw' + (h || s ? ' sd' : '') + '"><div class="i">' + nm(x) + (x.sisa && !x.w ? '<div class="kc">Catatan lama tanpa warna. Kalau semua warnanya sudah dihitung, isi 0.</div>' : '') +
        (h ? '<div class="kc">dihitung jam ' + jam(h.t) + '</div>' : s ? '<div class="kc">selesai: ' + f(s.j) + (s.c ? ' (cocok)' : ' (dikirim)') + '</div>' : '') + '</div>' +
        '<input data-isi="' + esc(x.id) + '" inputmode="numeric" maxlength="6" autocomplete="off" placeholder="–" aria-label="Jumlah ' + esc(nmT(x)) + '" value="' + (h ? h.j : '') + '"></div>';
    }).join('') : '<div class="kc" style="padding:12px 0">Tidak ada barang untuk pilihan ini.</div>') + (L.length > S.batas ? '<button type="button" class="b2" data-lagi style="margin-top:10px">Tampilkan ' + f(Math.min(60, L.length - S.batas)) + ' lagi dari ' + f(L.length - S.batas) + '</button>' : '');
  }

  function layarHitung() {
    var kat = []; S.brg.forEach(function (x) { if (kat.indexOf(x.kat) < 0) kat.push(x.kat); });
    var kam = 'BarcodeDetector' in window && navigator.mediaDevices && navigator.mediaDevices.getUserMedia;
    return '<div class="kt"><h3>Lokasi yang dihitung</h3><div class="ak">' + ['gu', 'kp'].map(function (l) { return '<button type="button" class="b2" data-lok="' + l + '" aria-pressed="' + (S.lok === l) + '">' + NL[l] + '</button>'; }).join('') + '</div>' +
      '<div class="kc" id="soMaju" style="margin-top:8px"></div>' + (S.lok === 'kp' ? '<div class="ms wr" style="margin:10px 0 0">Hitung setelah kurir mengambil semua paket. Kalau masih ada paket yang belum diambil, stok sistem untuk sebagian pesanan belum terpotong dan selisihnya bisa keliru.</div>' : '') + '</div>' +
      '<div class="kt"><h3>Scan label barcode</h3><div class="ak"><input id="soKode" inputmode="numeric" autocomplete="off" placeholder="Scan atau ketik nomor barcode" style="flex:1;min-width:180px">' + (kam ? '<button type="button" class="b2" data-kamera>' + (S.kamera ? 'Tutup kamera' : 'Pakai kamera HP') + '</button>' : '') + '</div>' +
      '<div class="ak" style="margin-top:8px"><button type="button" class="b2" data-cara="ketik" aria-pressed="' + (S.cara === 'ketik') + '">Scan sekali, ketik jumlahnya</button><button type="button" class="b2" data-cara="satu" aria-pressed="' + (S.cara === 'satu') + '">Tiap scan tambah 1</button></div>' +
      '<video id="soVideo" playsinline muted hidden></video><div id="soScan"></div></div>' +
      '<div class="kt"><h3>Isi manual</h3><div class="kc">Ketik jumlah fisiknya di kotak kanan. Kalau barangnya habis, isi 0. Yang dikosongkan dianggap belum dihitung.</div>' +
      '<div class="ak" style="margin:10px 0"><input id="soCari" type="search" placeholder="Cari kode, nama, warna" value="' + esc(S.cari) + '" style="flex:1;min-width:180px"><select id="soKat"><option value="">Semua kategori</option>' + kat.map(function (k) { return '<option' + (k === S.kat ? ' selected' : '') + '>' + esc(k) + '</option>'; }).join('') + '</select>' +
      '<select id="soSaring">' + [['semua', 'Semua'], ['belum', 'Belum dihitung'], ['sudah', 'Sudah dihitung']].map(function (a) { return '<option value="' + a[0] + '"' + (a[0] === S.saring ? ' selected' : '') + '>' + a[1] + '</option>'; }).join('') + '</select></div><div id="soDaftar"></div></div>' +
      '<div class="kt"><button type="button" class="bt" id="soPeriksa" style="width:100%">Periksa selisih dan kirim</button><div class="kc" style="margin-top:8px">Hitungan tersimpan di perangkat ini saja sampai dikirim. Selesai satu kategori, langsung periksa dan kirim, jangan ditumpuk sampai besok.</div>' +
      '<button type="button" class="b2" data-baru style="margin-top:10px">' + (S.yakin ? 'Tekan sekali lagi: hapus semua hitungan ' + NL[S.lok] : 'Mulai hitung dari awal') + '</button></div>';
  }
  function banding() {
    var d = D(), m = S.stok[S.lok] || {}, tg = S.tunggu[S.lok] || {}, r = { beda: [], sama: [], tunda: [] };
    daftar().forEach(function (x) { var h = d.h[x.id]; if (!h) return; var o = { x: x, j: h.j, t: h.t, s: m[x.id] || 0 }; o.d = o.j - o.s; (tg[x.id] ? r.tunda : o.d ? r.beda : r.sama).push(o); });
    return r;
  }
  function layarPeriksa() {
    var b = banding(), L = daftar(), d = D(), belum = L.filter(function (x) { return !d.h[x.id] && !d.s[x.id]; }).length, tua = b.beda.filter(function (o) { return Date.now() - o.t > 2 * 3600e3; }).length;
    var plus = 0, minus = 0; b.beda.forEach(function (o) { if (o.d > 0) plus += o.d; else minus -= o.d; });
    return '<div class="kt"><h3>Periksa hasil hitung ' + NL[S.lok] + '</h3><div>' + f(b.beda.length) + ' barang selisih (lebih ' + f(plus) + ' pcs, kurang ' + f(minus) + ' pcs) · ' + f(b.sama.length) + ' barang cocok</div>' +
      '<div class="kc" style="margin-top:4px">' + f(belum) + ' barang belum dihitung. Stoknya tidak berubah.</div>' +
      (tua ? '<div class="ms wr" style="margin:10px 0 0">' + f(tua) + ' barang selisih dihitung lebih dari 2 jam lalu. Kalau sejak itu ada barang masuk atau keluar, hitung ulang dulu.</div>' : '') +
      (b.tunda.length ? '<div class="ms wr" style="margin:10px 0 0">Tidak dikirim karena ajuan sebelumnya masih menunggu persetujuan: ' + b.tunda.map(function (o) { return esc(nmT(o.x)); }).join(', ') + '.</div>' : '') +
      (b.beda.length ? '<div style="overflow-x:auto;margin-top:10px"><table><thead><tr><th>Barang</th><th class="r">Sistem</th><th class="r">Hitung</th><th class="r">Selisih</th></tr></thead><tbody>' + b.beda.slice().sort(function (p, q) { return Math.abs(q.d) - Math.abs(p.d); }).map(function (o) {
        return '<tr><td>' + nm(o.x) + '</td><td class="r">' + f(o.s) + '</td><td class="r">' + f(o.j) + '</td><td class="r ' + (o.d < 0 ? 'mn' : 'pl') + '">' + (o.d > 0 ? '+' : '') + f(o.d) + '</td></tr>'; }).join('') + '</tbody></table></div><div class="kc" style="margin-top:8px">Selisih terbesar ada di atas. Kalau ada yang janggal, tekan Kembali dan hitung ulang barang itu.</div>' : '') + '</div>' +
      '<div class="kt"><label class="kc">Nama yang menghitung<br><input id="soNama" maxlength="40" value="' + esc(S.nama) + '" style="width:100%"></label><label class="kc" style="display:block;margin-top:10px">Keterangan<br><input id="soKet" maxlength="150" value="' + esc(S.ket || 'Stok opname ' + NL[S.lok]) + '" style="width:100%"></label>' +
      '<div class="ak" style="margin-top:12px"><button type="button" class="bt" id="soKirim"' + (S.sibuk || !(b.beda.length || b.sama.length) ? ' disabled' : '') + '>' + (S.sibuk ? 'Mengirim…' : b.beda.length ? 'Kirim ' + f(b.beda.length) + ' selisih' : 'Tandai selesai') + '</button><button type="button" class="b2" data-kembali' + (S.sibuk ? ' disabled' : '') + '>Kembali</button></div>' +
      '<div class="kc" style="margin-top:8px">Stok berubah setelah disetujui manajemen Moscow Supplies.</div></div>';
  }

  function gambar() {
    var el = S.el; if (!el || !el.isConnected) return; matiKamera(true);
    if (!$('soCss')) { var c = document.createElement('style'); c.id = 'soCss'; c.textContent = CSS; document.head.appendChild(c); }
    if (S.gagal) { el.innerHTML = '<div class="so"><div class="ms bad">Data gagal dimuat: ' + esc(S.gagal) + '. Hitungan yang sudah diisi tetap aman.</div><button type="button" class="b2" data-muat>Coba lagi</button></div>'; pasang(); return; }
    if (!S.brg || !S.stok[S.lok]) { el.innerHTML = '<div class="so"><div class="kc">Memuat daftar barang…</div></div>'; return; }
    el.innerHTML = '<div class="so">' + (S.pesan ? '<div class="ms ' + S.pesan[0] + '" role="status">' + esc(S.pesan[1]) + '</div>' : '') + (S.periksa ? layarPeriksa() : layarHitung()) + '</div>';
    pasang(); if (!S.periksa) { lukisDaftar(); lukisScan(); if (S.kamera) nyalaKamera(); }
  }
  async function keLokasi(l) { S.lok = l; S.ket = ''; S.pilih = S.hasil = S.pesan = null; S.yakin = false; S.batas = 60; draf(); if (!S.stok[l]) { S.sibuk = true; gambar(); try { await muatStok(l); } catch (e) { S.gagal = e.message; } S.sibuk = false; } gambar(); }
  async function periksa() {
    var b = $('soPeriksa'); if (S.sibuk) return; S.sibuk = true; if (b) { b.disabled = true; b.textContent = 'Mengambil stok terbaru…'; }
    try { await muatStok(S.lok); S.periksa = true; S.pesan = null; } catch (e) { S.pesan = ['bad', 'Stok terbaru gagal diambil: ' + e.message + '. Coba lagi.']; }
    S.sibuk = false; S.kamera = false; gambar(); try { window.scrollTo(0, 0); } catch (e) { }
  }
  async function kirim() {
    if (S.sibuk) return; S.nama = $('soNama').value.trim(); S.ket = $('soKet').value.trim();
    if (S.nama.length < 2) { S.pesan = ['bad', 'Isi nama yang menghitung.']; gambar(); return; }
    if (S.ket.length < 3) { S.pesan = ['bad', 'Isi keterangannya.']; gambar(); return; }
    var lok = S.lok, d = D(), b = banding(), kel = [], ini = [];
    b.beda.forEach(function (o, i) { ini.push(o); var n = b.beda[i + 1]; if (!n || (n.x.k !== o.x.k && lok === 'gu' && ini.length >= 220)) { kel.push(ini); ini = []; } });
    S.sibuk = true; S.pesan = null; draf(); gambar();
    var selesai = function (o, cocok) { d.s[o.x.id] = { j: o.j, t: Date.now(), c: cocok ? 1 : 0 }; delete d.h[o.x.id]; }, kata = [];
    try {
      for (var i = 0; i < kel.length; i++) {
        var it = kel[i].map(function (o) { return { k: o.x.k, w: o.x.w, hitung: o.j }; }), tok = 'so-' + d.tok + '-' + sidik(JSON.stringify([lok, it])), r;
        if (lok === 'gu') { var q = await S.sb.rpc('gudang_opname', { p_nama: S.nama, p_alasan: S.ket, p_items: it, p_token: tok, p_tanggal: null }); if (q.error) throw new Error(q.error.message); r = q.data; window.Gudang.lupakan(); }
        else r = await window.KantorPacking.gdxKpHitungW(S.sb, { nama: S.nama, alasan: S.ket, items: it, token: tok });
        if (!r || !r.ok) throw new Error((r && r.pesan) || 'Tidak ada jawaban.');
        kel[i].forEach(function (o) { selesai(o, false); }); draf(); kata.push(r.pesan);
      }
      b.sama.forEach(function (o) { selesai(o, true); }); if (!Object.keys(d.h).length) d.tok = acak(); draf();
      S.periksa = false; S.ket = ''; S.pesan = ['ok', kata.length ? kata.join(' ') : f(b.sama.length) + ' barang cocok dengan stok sistem. Tidak ada yang perlu disetujui.'];
    } catch (e) { S.pesan = ['bad', 'Belum terkirim semua: ' + e.message + ' Hitungan tetap tersimpan, coba kirim lagi.']; }
    S.sibuk = false; try { await muatStok(lok); } catch (e) { } gambar(); try { window.scrollTo(0, 0); } catch (e) { }
  }

  // Kamera HP (Chrome Android: BarcodeDetector). Barcode yang sama dibaca lagi setelah kamera sempat tidak melihatnya 1,2 detik.
  var strim = null, putar = 0;
  function matiKamera(diam) { putar++; if (strim) { strim.getTracks().forEach(function (t) { t.stop(); }); strim = null; } if (!diam) { S.kamera = false; } }
  async function nyalaKamera() {
    var v = $('soVideo'), giliran = ++putar, akhir = '', lihat = 0;
    try {
      var s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false });
      if (giliran !== putar || !v.isConnected) { s.getTracks().forEach(function (t) { t.stop(); }); return; }
      strim = s; v.srcObject = s; v.hidden = false; await v.play(); var det = new window.BarcodeDetector({ formats: ['code_128'] });
      while (giliran === putar && v.isConnected) {
        var z = []; try { z = await det.detect(v); } catch (e) { }
        var c = z.length === 1 ? z[0].rawValue : '';   // lebih dari satu barcode terlihat: tidak ditebak
        if (z.length && akhir && z.some(function (q) { return q.rawValue === akhir; })) lihat = Date.now();
        else if (Date.now() - lihat > 1200) akhir = '';
        if (c && c !== akhir && !S.pilih) { akhir = c; lihat = Date.now(); kode(c); }
        await new Promise(function (ok) { setTimeout(ok, 150); });
      }
    } catch (e) { S.kamera = false; S.pesan = ['bad', 'Kamera tidak bisa dibuka. Izinkan kamera di browser, atau pakai alat scan / isi manual.']; gambar(); }
  }

  function pasang() {
    var w = S.el.firstChild, ket = {}; if (!w) return;
    w.onclick = function (e) {
      var t = e.target.closest('button'); if (!t || t.disabled) return; var a = function (n) { return t.getAttribute(n); };
      if (t.id === 'soPeriksa') return periksa(); if (t.id === 'soKirim') return kirim();
      if (a('data-muat') !== null) { S.gagal = ''; S.brg = null; gambar(); return muat(); }
      if (a('data-lok')) return a('data-lok') === S.lok || S.sibuk ? null : keLokasi(a('data-lok'));
      if (a('data-cara')) { S.cara = a('data-cara'); draf(); w.querySelectorAll('[data-cara]').forEach(function (b) { b.setAttribute('aria-pressed', String(b === t)); }); return lukisScan(); }
      if (a('data-kamera') !== null) { S.kamera = !S.kamera; return gambar(); }
      if (a('data-tambah') !== null) return isiPilih(true); if (a('data-ganti') !== null) return isiPilih(false);
      if (a('data-tutup') !== null) { S.pilih = null; return lukisScan(); }
      if (a('data-lagi') !== null) { S.batas += 60; return lukisDaftar(); }
      if (a('data-kembali') !== null) { S.periksa = false; S.pesan = null; return gambar(); }
      if (a('data-baru') !== null) { if (!S.yakin) { S.yakin = true; t.textContent = 'Tekan sekali lagi: hapus semua hitungan ' + NL[S.lok]; return; } S.yakin = false; S.d[S.lok] = kosong(); S.pilih = S.hasil = null; S.pesan = ['ok', 'Hitungan ' + NL[S.lok] + ' dikosongkan.']; draf(); gambar(); }
    };
    w.onkeydown = function (e) { if (e.key === 'Enter' && e.target.id === 'soKode') { e.preventDefault(); var v = e.target.value; e.target.value = ''; kode(v); } else if (e.key === 'Enter' && e.target.getAttribute('data-isi')) { e.preventDefault(); var L = [].slice.call(w.querySelectorAll('[data-isi]')), n = L[L.indexOf(e.target) + 1]; if (n) n.focus(); else e.target.blur(); } };
    w.oninput = function (e) { if (e.target.id === 'soCari') { S.cari = e.target.value; S.batas = 60; lukisDaftar(); }
      else if (e.target.getAttribute('data-isi')) { if (ket.el !== e.target) ket = { el: e.target, w: [] }; ket.w.push(Date.now()); var n = ket.w.length; ket.cepat = e.target.value.length >= 4 && n >= 4 && ket.w[n - 1] - ket.w[n - 4] < 120; } };
    w.onchange = function (e) {
      var t = e.target, id = t.getAttribute('data-isi');
      if (t.id === 'soKat') { S.kat = t.value; S.batas = 60; lukisDaftar(); } else if (t.id === 'soSaring') { S.saring = t.value; S.batas = 60; lukisDaftar(); }
      else if (id) {
        if (ket.el === t && ket.cepat && S.bc[t.value.trim()]) { var sc = t.value; t.value = (D().h[id] || {}).j == null ? '' : D().h[id].j; ket = {}; kode(sc); return; }   // scanner menembak saat kursor di kotak jumlah: itu scan, bukan jumlah
        var k = t.value.trim() === '', j = bilangan(t.value);
        if (!k && isNaN(j)) { t.style.borderColor = '#d43b3b'; t.value = (D().h[id] || {}).j == null ? '' : D().h[id].j; bunyi(false); return; }
        t.style.borderColor = ''; catat(id, k ? null : j); t.closest('.rw').classList.toggle('sd', !k); var g = $('soMaju'); if (g) g.innerHTML = maju(); $('soPeriksa').disabled = !Object.keys(D().h).length;
      }
    };
  }

  window.Opname = { gambar: function (el, sb, o) { S.el = el; S.sb = sb; if (!S.nama && o && o.nama) S.nama = o.nama; S.pesan = null; S.periksa = false; S.kamera = false; S.stok = {}; S.brg = null; gambar(); muat(); }, _S: S };
})();
