/* =====================================================================
   PRODUK & HARGA (Kantor Packing, dan Master Data › Penjualan) - 23 Des 2026
   Pengganti Master Online: harga dan stok tiap barang di Shopee, Tokopedia, Lazada dalam satu layar, dan ubah harga sekali untuk semua toko.
   Harga dikirim per produk lewat Edge Function harga-kirim (sql/360); stok TIDAK dikirim dari sini. Semua perubahan tercatat di tab Riwayat harga.
   Data: rpc kp_produk_daftar, kp_produk_pasang (sql/359, 360).
   ===================================================================== */
(function () {
  var TOKO = [['shopee', 'Shopee', '#EE4D2D'], ['tiktok', 'Tokopedia', '#03AC0E'], ['lazada', 'Lazada', '#1A3FD6']];
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function fmt(n) { return Math.round(Number(n) || 0).toLocaleString('id-ID'); }
  function $(i) { return document.getElementById(i); }
  function jam(w) { var d = new Date(Date.parse(w) + 8 * 3600e3).toISOString(); return d.slice(8, 10) + '/' + d.slice(5, 7) + ' ' + d.slice(11, 16); }
  function titik(p) { var t = TOKO.filter(function (x) { return x[0] === p; })[0]; return '<span aria-hidden="true" style="display:inline-block;width:9px;height:9px;border-radius:50%;margin-right:6px;background:' + t[2] + '"></span>'; }
  var A = { el: null, sb: null, d: null, tab: 'semua', cari: '', buka: {}, isi: {}, pesan: null, sibuk: false, u: null };
  function mode(p) { return (A.d.ubah || {})[p] || ''; }   // '' = belum dibuka | uji = berhenti di toko pertama yang gagal | ya
  function bisaUbah() { return TOKO.some(function (t) { return mode(t[0]); }); }

  async function muat() {
    var r; try { r = await A.sb.rpc('kp_produk_daftar'); } catch (e) { r = { error: { message: 'Internet terputus.' } }; }
    if (r.error) { A.el.innerHTML = '<div class="msg bad">Data gagal dimuat: ' + esc(r.error.message) + '</div>'; return; }
    A.d = r.data; olah(); gambar();
  }

  // Tanda per barang + warna. beda: harga antar toko selisih > 5%. janggal: lain sendiri dari warna lain di toko yang sama, atau kurang dari separuh harga di toko lain.
  function olah() {
    var modus = {};
    A.d.baris.forEach(function (x) {
      x.h = {}; TOKO.forEach(function (t) { var L = x.l.filter(function (y) { return y.p === t[0]; }); if (L.length) { var H = L.map(function (y) { return +y.h || 0; }).filter(Boolean); x.h[t[0]] = { a: H.length ? Math.min.apply(0, H) : 0, z: H.length ? Math.max.apply(0, H) : 0, s: Math.max.apply(0, L.map(function (y) { return +y.s || 0; })), n: L.length }; } });
      Object.keys(x.h).forEach(function (p) { if (x.w) { var k = x.k + '|' + p, m = modus[k] = modus[k] || {}, v = x.h[p].a; m[v] = (m[v] || 0) + 1; } });
    });
    A.d.baris.forEach(function (x) {
      var P = Object.keys(x.h).filter(function (p) { return x.h[p].a; }), H = P.map(function (p) { return x.h[p].a; });
      x.min = H.length ? Math.min.apply(0, H) : 0; x.max = H.length ? Math.max.apply(0, H) : 0; x.janggal = {};
      x.beda = H.length > 1 && x.max > x.min * 1.05;
      x.rugi = x.hpp > 0 && x.min > 0 && x.min < x.hpp;
      P.forEach(function (p) {
        var v = x.h[p].a, m = modus[x.k + '|' + p], lain = H.filter(function (y, i) { return P[i] !== p; }).sort(function (a, b) { return a - b; }), t = lain[Math.floor(lain.length / 2)];
        if (m) { var K = Object.keys(m).sort(function (a, b) { return m[b] - m[a]; }), jm = 0; K.forEach(function (y) { jm += m[y]; }); if (jm >= 4 && m[K[0]] / jm >= 0.6 && Math.abs(v - K[0]) > K[0] * 0.1) x.janggal[p] = 'warna lain ' + fmt(K[0]); }
        if (t && v < t * 0.5) x.janggal[p] = 'di toko lain ' + fmt(t);
      });
      x.aneh = Object.keys(x.janggal).length > 0;
    });
  }

  function cocok(x) { var q = A.cari.trim().toLowerCase(); return !q || q.split(/\s+/).every(function (k) { return (x.k + ' ' + x.w + ' ' + x.n + ' ' + (x.kat || '')).toLowerCase().indexOf(k) > -1; }); }
  function sel(h, tanda) {
    if (!h) return '<td class="r" style="color:var(--abu)">–</td>';
    return '<td class="r" style="white-space:nowrap"><b' + (tanda ? ' style="color:var(--merah)"' : '') + '>' + (h.a ? fmt(h.a) + (h.z > h.a ? '–' + fmt(h.z) : '') : '–') + '</b><small style="display:block;color:var(--abu)">stok ' + (h.s >= 10000 ? 'angka tetap' : fmt(h.s)) + (h.n > 1 ? ' · ' + h.n + ' produk' : '') + '</small>' + (tanda ? '<small style="display:block;color:var(--merah)">' + esc(tanda) + '</small>' : '') + '</td>';
  }
  function kepala() { return '<thead><tr><th>Barang</th><th class="r">Stok asli</th>' + (A.d.hpp ? '<th class="r">HPP</th>' : '') + TOKO.map(function (t) { return '<th class="r">' + t[1] + '</th>'; }).join('') + '</tr></thead>'; }
  function uang(x) { return A.d.hpp ? '<td class="r">' + (x.hpp ? fmt(x.hpp) + (x.min ? '<small style="display:block;white-space:nowrap;color:' + (x.min < x.hpp ? 'var(--merah);font-weight:700' : 'var(--abu)') + '">selisih ' + fmt(x.min - x.hpp) + '</small>' : '') : '–') + '</td>' : ''; }
  function tbUbah(k, w) { return bisaUbah() ? '<button type="button" class="tbl" style="margin:4px 6px 0 0" data-kpp-ubah="' + esc(k + '|' + (w == null ? '*' : w)) + '">Ubah harga</button>' : ''; }
  function baris(x, anak) {
    return '<tr' + (anak ? ' style="background:var(--latar2,#f6f7f9)"' : '') + '><td' + (anak ? ' style="padding-left:24px"' : '') + '>' + (anak ? esc(x.w) : '<b>' + esc(x.k + (x.w ? ' ' + x.w : '')) + '</b> ' + esc(x.n)) + (x.induk ? '' : '<br>' + tbUbah(x.k, x.w)) + '</td><td class="r"' + (x.stok < 0 ? ' style="color:var(--merah)"' : '') + '>' + (x.stok == null ? '–' : fmt(x.stok)) + '</td>' + uang(x) +
      TOKO.map(function (t) { return sel(x.h[t[0]], x.janggal[t[0]]); }).join('') + '</tr>';
  }
  function induk(k, L) {
    if (L.length === 1) return baris(L[0]);
    var g = { induk: true, k: k, w: '', n: L[0].n, hpp: L[0].hpp, stok: 0, h: {}, janggal: {} }; L.forEach(function (x) { g.stok += x.stok || 0; });
    TOKO.forEach(function (t) { var H = L.map(function (x) { return x.h[t[0]]; }).filter(Boolean); if (H.length) g.h[t[0]] = { a: Math.min.apply(0, H.map(function (y) { return y.a || 1e12; })), z: Math.max.apply(0, H.map(function (y) { return y.z; })), s: Math.max.apply(0, H.map(function (y) { return y.s; })), n: 1 }; });
    g.min = Math.min.apply(0, L.map(function (x) { return x.min || 1e12; })); if (g.min === 1e12) g.min = 0;
    var b = !!A.buka[k];
    return baris(g).replace('</td>', '<br>' + tbUbah(k) + '<button type="button" class="tbl" style="margin-top:4px" data-kpp-buka="' + esc(k) + '" aria-expanded="' + b + '">' + (b ? 'Tutup' : 'Lihat') + ' ' + L.length + ' warna</button></td>') + (b ? L.map(function (x) { return baris(x, true); }).join('') : '');
  }
  function saring(t) { return A.d.baris.filter(function (x) { return t === 'beda' ? x.beda : t === 'janggal' ? x.aneh || x.rugi : true; }); }
  function tabel() {
    if (A.tab === 'belum') return tabelBelum();
    if (A.tab === 'riwayat') return tabelRiwayat();
    var L = saring(A.tab).filter(cocok), G = {}, U = [];
    if (!L.length) return '<div class="ksg">Tidak ada barang untuk pilihan ini.</div>';
    L.forEach(function (x) { if (!G[x.k]) { G[x.k] = []; U.push(x.k); } G[x.k].push(x); });
    return '<div style="max-height:620px;overflow:auto"><table class="tabel">' + kepala() + '<tbody>' + (A.tab === 'semua' ? U.map(function (k) { return induk(k, G[k]); }) : L.map(function (x) { return baris(x); })).join('') + '</tbody></table></div>';
  }

  // ---------- Riwayat ----------
  function tabelRiwayat() {
    var L = A.d.riwayat.filter(function (x) { var q = A.cari.trim().toLowerCase(); return !q || (x.k + ' ' + (x.wr || '') + ' ' + x.n + ' ' + (x.oleh || '')).toLowerCase().indexOf(q) > -1; });
    if (!L.length) return '<div class="ksg">Belum ada harga yang diubah dari sini.</div>';
    var HS = { ok: 'Berhasil', gagal: 'Gagal', proses: 'Belum selesai', belum_terbaca: 'Perlu dicek di toko' };
    return '<div style="max-height:620px;overflow:auto"><table class="tabel"><thead><tr><th>Waktu</th><th>Barang</th><th class="r">Lama</th><th class="r">Baru</th><th>Hasil</th></tr></thead><tbody>' + L.map(function (x) {
      return '<tr><td style="white-space:nowrap">' + jam(x.w) + '<small style="display:block;color:var(--abu)">' + esc(x.oleh || '') + '</small></td><td>' + titik(x.p) + '<b>' + esc(x.k + (x.wr ? ' ' + x.wr : '')) + '</b><small style="display:block;color:var(--abu)">' + esc(x.n + (x.v ? ' · ' + x.v : '')) + '</small></td><td class="r">' + fmt(x.lama) + '</td><td class="r"><b>' + fmt(x.baru) + '</b></td><td' + (x.hasil === 'ok' ? '' : ' style="color:var(--merah)"') + '>' + (HS[x.hasil] || esc(x.hasil)) + (x.pesan ? '<small style="display:block">' + esc(x.pesan) + '</small>' : '') + '</td></tr>'; }).join('') + '</tbody></table></div>';
  }

  // ---------- Ubah harga ----------
  function bukaUbah(kw) {
    if (A.u) return; var i = kw.lastIndexOf('|'), k = kw.slice(0, i), w = kw.slice(i + 1), L = A.d.baris.filter(function (x) { return x.k === k && (w === '*' || x.w === w); }); if (!L.length) return;
    var U = A.u = { k: k, w: w === '*' ? '' : w, semua: w === '*' && L.length > 1, L: L, n: L[0].n, hpp: +L[0].hpp || 0, hj: +L[0].hj || 0, harga: '', toko: {}, yakin: false, token: 'H' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 12) };
    TOKO.forEach(function (t) { var ada = L.some(function (x) { return x.h[t[0]]; }), m = mode(t[0]); U.toko[t[0]] = { ada: ada, m: m, c: !!(ada && m) }; });
    gambarUbah();
  }
  function tutupUbah() { if (A.u && A.u.jalan) return; var e = $('kppUbah'), segar = A.u && A.u.hasil; if (e) e.remove(); A.u = null; if (segar) muat(); }
  function varian(p) { var R = []; A.u.L.forEach(function (x) { x.l.forEach(function (y) { if (y.p === p) R.push(y); }); }); return R; }
  function rencana() {   // satu kiriman = satu produk di satu toko
    var U = A.u, h = +U.harga, K = {}; TOKO.forEach(function (t) { if (U.toko[t[0]].c) varian(t[0]).forEach(function (y) { if (+y.h !== h) { var k = t[0] + '|' + y.ip; (K[k] = K[k] || { p: t[0], ip: y.ip, n: y.n, sku: [] }).sku.push({ id: y.id, harga: h, lama: +y.h }); } }); }); return Object.keys(K).map(function (k) { return K[k]; });
  }
  function nilaiUbah() {
    var U = A.u, h = +U.harga, R = h ? rencana() : [], jauh = false; R.forEach(function (r) { r.sku.forEach(function (s) { if (s.lama && Math.abs(h - s.lama) / s.lama > 0.3) jauh = true; }); });
    var salah = !h ? 'Isi harga baru dulu.' : h < 100 ? 'Harga terlalu kecil.' : U.hpp && h < U.hpp ? 'Harga di bawah HPP ' + fmt(U.hpp) + ', tidak bisa dikirim.' : !TOKO.some(function (t) { return U.toko[t[0]].c; }) ? 'Pilih tokonya dulu.' : !R.length ? 'Harga di toko yang dipilih sudah sama.' : '';
    return { salah: salah, R: R, jauh: jauh, n: R.reduce(function (a, r) { return a + r.sku.length; }, 0) };
  }
  function ringkasUbah() {
    var U = A.u, v = nilaiUbah(), e = $('kppURingkas'), b = $('kppUKirim'); if (!e) return;
    e.innerHTML = v.salah ? '<p class="sb" style="margin:0' + (/HPP|kecil/.test(v.salah) ? ';color:var(--merah);font-weight:700' : '') + '">' + esc(v.salah) + '</p>' :
      '<p style="margin:0"><b>' + fmt(v.n) + ' varian</b> diubah menjadi <b>Rp ' + fmt(U.harga) + '</b>' + (U.hpp ? ', selisih dari HPP Rp ' + fmt(U.harga - U.hpp) : '') + '. Pembeli langsung melihat harga baru.</p>' +
      (v.jauh ? '<label style="display:flex;gap:8px;align-items:center;margin-top:8px;color:var(--merah);font-weight:700"><input type="checkbox" id="kppUYakin"' + (U.yakin ? ' checked' : '') + '> Berubah lebih dari 30%. Angkanya sudah saya periksa.</label>' : '');
    if ($('kppUYakin')) $('kppUYakin').onchange = function () { U.yakin = this.checked; ringkasUbah(); };
    b.disabled = !!v.salah || (v.jauh && !U.yakin);
  }
  function gambarUbah() {
    var U = A.u, e = $('kppUbah'); if (!U) return;
    if (!e) { e = document.createElement('div'); e.id = 'kppUbah'; e.setAttribute('role', 'dialog'); e.setAttribute('aria-modal', 'true'); e.setAttribute('aria-label', 'Ubah harga'); e.style.cssText = 'position:fixed;inset:0;z-index:999;background:rgba(12,31,64,.55);display:flex;align-items:center;justify-content:center;padding:16px'; document.body.appendChild(e); e.onclick = function (v) { if (v.target === e) tutupUbah(); }; }
    var isi = '<h3 style="margin:0">' + esc(U.k + (U.w ? ' ' + U.w : '')) + ' <span style="font-weight:500">' + esc(U.n) + (U.semua ? ', semua warna' : '') + '</span></h3>';
    if (U.hasil) {
      isi += '<div>' + U.hasil.map(function (r) { var ok = r.hasil === 'ok' || r.hasil === 'sama'; return '<div style="padding:8px 0;border-top:1px solid var(--garis)">' + titik(r.p) + '<b' + (ok ? '' : ' style="color:var(--merah)"') + '>' + (r.hasil === 'ok' ? fmt(r.n) + ' varian berhasil diubah' : r.hasil === 'sama' ? 'Harganya sudah sama' : r.hasil === 'belum_terbaca' ? 'Terkirim, cek lagi di toko' : 'Belum diubah') + '</b><small style="display:block;color:var(--abu)">' + esc(r.nama) + (r.pesan && r.hasil !== 'sama' ? '. ' + esc(r.pesan) : '') + '</small></div>'; }).join('') + '</div><div><button type="button" class="tbl pri" id="kppUTutup">Selesai</button></div>';
    } else if (U.jalan) isi += '<div class="ksg" role="status">Mengirim harga… <span id="kppUN">0</span> dari ' + fmt(U.dari) + ' produk. Jangan ditutup dulu.</div>';
    else {
      isi += '<p class="sb" style="margin:0">HPP ' + (U.hpp ? 'Rp ' + fmt(U.hpp) : 'belum ada') + ' · harga di Master Data ' + (U.hj ? 'Rp ' + fmt(U.hj) : '–') + '</p>' +
        '<label style="font-weight:700">Harga baru (Rp)<input class="isian" id="kppUHarga" type="text" inputmode="numeric" autocomplete="off" value="' + (U.harga ? fmt(U.harga) : '') + '" style="font-size:22px;font-weight:800;margin:4px 0 0"></label>' +
        '<div>' + TOKO.map(function (t) { var o = U.toko[t[0]], V = varian(t[0]), H = V.map(function (y) { return +y.h; }), a = Math.min.apply(0, H), z = Math.max.apply(0, H); return '<label style="display:flex;gap:10px;align-items:center;padding:8px 0;border-top:1px solid var(--garis)' + (o.ada && o.m ? '' : ';color:var(--abu)') + '"><input type="checkbox" data-kpp-utoko="' + t[0] + '"' + (o.c ? ' checked' : '') + (o.ada && o.m ? '' : ' disabled') + '><span style="flex:1">' + titik(t[0]) + t[1] + '<small style="display:block;color:var(--abu)">' + (!o.ada ? 'tidak dijual atau belum dipasangkan' : !o.m ? 'belum dibuka, ubah di Master Online' : fmt(V.length) + ' varian') + '</small></span>' + (o.ada ? '<b>' + fmt(a) + (z > a ? '–' + fmt(z) : '') + '</b>' : '') + '</label>'; }).join('') + '</div>' +
        (Object.keys(U.toko).some(function (p) { return U.toko[p].m === 'uji'; }) ? '<p class="sb" style="margin:0">Kalau satu toko gagal, toko berikutnya tidak dikirim.</p>' : '') +
        '<div id="kppURingkas"></div><div style="display:flex;gap:8px;flex-wrap:wrap"><button type="button" class="tbl pri" id="kppUKirim" disabled>Ubah harga di toko</button><button type="button" class="tbl" id="kppUTutup">Batal</button></div>';
    }
    e.innerHTML = '<div style="background:#fff;border-radius:16px;padding:18px;width:min(520px,100%);max-height:100%;overflow:auto;display:flex;flex-direction:column;gap:12px">' + isi + '</div>';
    if ($('kppUTutup')) $('kppUTutup').onclick = tutupUbah;
    if ($('kppUHarga')) { var i = $('kppUHarga'); i.focus(); i.oninput = function () { U.harga = +i.value.replace(/\D/g, '').slice(0, 9) || ''; i.value = U.harga ? fmt(U.harga) : ''; U.yakin = false; ringkasUbah(); }; }
    e.querySelectorAll('[data-kpp-utoko]').forEach(function (b) { b.onchange = function () { var p = b.getAttribute('data-kpp-utoko'); U.toko[p].c = b.checked; e.querySelectorAll('[data-kpp-utoko]').forEach(function (x) { x.checked = U.toko[x.getAttribute('data-kpp-utoko')].c; }); U.yakin = false; ringkasUbah(); }; });
    if ($('kppUKirim')) { $('kppUKirim').onclick = kirimUbah; ringkasUbah(); }
  }
  async function kirimUbah() {
    var U = A.u, v = nilaiUbah(); if (!U || U.jalan || v.salah || (v.jauh && !U.yakin)) return;
    U.jalan = true; U.dari = v.R.length; gambarUbah(); var H = [];
    for (var i = 0; i < v.R.length; i++) {
      var r = v.R[i], d;
      try { var z = await A.sb.functions.invoke('harga-kirim', { body: { aksi: 'ubah', platform: r.p, id_produk: r.ip, token: U.token, yakin: U.yakin, sku: r.sku.map(function (s) { return { id: s.id, harga: s.harga }; }) } }); d = z.data; if (!d) { try { d = await z.error.context.json(); } catch (e) { d = { pesan: 'Internet terputus. Cek Riwayat harga sebelum mengulang.' }; } } } catch (e) { d = { pesan: 'Internet terputus. Cek Riwayat harga sebelum mengulang.' }; }
      H.push({ p: r.p, nama: r.n, n: d.jumlah || r.sku.length, hasil: d.ok ? d.hasil : 'gagal', pesan: d.pesan }); var e = $('kppUN'); if (e) e.textContent = fmt(i + 1);
      if (mode(r.p) === 'uji' && !/^(ok|sama)$/.test(H[H.length - 1].hasil)) { v.R.slice(i + 1).forEach(function (x) { H.push({ p: x.p, nama: x.n, n: x.sku.length, hasil: 'gagal', pesan: 'Tidak dikirim karena yang sebelumnya belum berhasil.' }); }); break; }
    }
    U.jalan = false; U.hasil = H; gambarUbah();
  }
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && A.u) tutupUbah(); });

  // ---------- Belum dipasangkan ----------
  function kunci(x) { return x.p + '|' + x.id; }
  function pilihan() { var m = {}; A.d.barang.forEach(function (b) { if (b.w.length) b.w.forEach(function (w) { m[(b.k + ' ' + w).toUpperCase()] = { k: b.k, w: w, n: b.n }; }); else m[b.k.toUpperCase()] = { k: b.k, w: '', n: b.n }; }); return m; }
  function nilai(x) { var k = kunci(x); return A.isi[k] != null ? A.isi[k].t : x.saran ? (x.saran.k + ' ' + x.saran.w).trim() : ''; }
  function tabelBelum() {
    var L = A.d.belum.filter(function (x) { var q = A.cari.trim().toLowerCase(); return !q || (x.n + ' ' + x.v).toLowerCase().indexOf(q) > -1; }), P = pilihan();
    if (!L.length) return '<div class="ksg">Semua produk toko sudah dipasangkan ke kode barang.</div>';
    var ns = L.filter(function (x) { return x.saran; }).length;
    return '<p class="sb" style="margin:0 0 8px">Produk di bawah ini dijual di toko, tapi sistem belum tahu itu barang yang mana. Periksa kode barangnya, centang, lalu simpan. Produk custom boleh dibiarkan.</p>' +
      '<div style="display:flex;gap:8px;flex-wrap:wrap;margin:0 0 8px"><button type="button" class="tbl pri" id="kppSimpan" disabled>Simpan pasangan</button>' + (ns ? '<button type="button" class="tbl" id="kppSemua">Centang ' + fmt(ns) + ' yang ada sarannya</button>' : '') + '</div>' +
      '<datalist id="kppDaftar">' + Object.keys(P).map(function (k) { return '<option value="' + esc(k) + '">' + esc(P[k].n) + '</option>'; }).join('') + '</datalist>' +
      '<div style="max-height:620px;overflow:auto"><table class="tabel"><thead><tr><th></th><th>Produk di toko</th><th class="r">Harga</th><th>Kode barang</th></tr></thead><tbody>' + L.map(function (x) {
        var k = esc(kunci(x)), c = (A.isi[kunci(x)] || {}).c;
        return '<tr><td style="width:34px"><input type="checkbox" data-kpp-c="' + k + '"' + (c ? ' checked' : '') + ' aria-label="Pasangkan ' + esc(x.n) + '"></td><td>' + titik(x.p) + esc(x.n) + (x.v ? '<b style="display:block">' + esc(x.v) + '</b>' : '') + '</td><td class="r">' + fmt(x.h) + '</td><td><input class="isian" list="kppDaftar" data-kpp-t="' + k + '" value="' + esc(nilai(x)) + '" placeholder="Ketik kode / warna" style="margin:0;min-width:190px"><small style="display:block;color:var(--abu)" data-kpp-n="' + k + '">' + namaIsi(nilai(x), P) + '</small></td></tr>';
      }).join('') + '</tbody></table></div>';
  }
  function namaIsi(t, P) { var o = P[String(t).trim().toUpperCase()]; return o ? esc(o.n) : t ? '<b style="color:var(--merah)">kode ini tidak ada di daftar</b>' : 'belum ada saran'; }
  function terpilih() { var P = pilihan(); return A.d.belum.filter(function (x) { return (A.isi[kunci(x)] || {}).c; }).map(function (x) { return { x: x, o: P[nilai(x).trim().toUpperCase()] }; }); }
  function tombol() { var b = $('kppSimpan'); if (!b) return; var L = terpilih(), s = L.filter(function (y) { return !y.o; }).length; b.disabled = !L.length || !!s || A.sibuk; b.textContent = s ? fmt(s) + ' yang dicentang kodenya belum benar' : 'Simpan ' + (L.length ? fmt(L.length) + ' ' : '') + 'pasangan'; }
  async function simpan() {
    var L = terpilih().filter(function (y) { return y.o; }).slice(0, 300); if (A.sibuk || !L.length) return; A.sibuk = true; tombol();
    var r; try { r = await A.sb.rpc('kp_produk_pasang', { p_pasang: L.map(function (y) { return { p: y.x.p, id: y.x.id, k: y.o.k, w: y.o.w }; }) }); } catch (e) { r = { error: { message: 'Internet terputus.' } }; }
    A.sibuk = false; if (r.error) { A.pesan = { buruk: true, t: 'Belum tersimpan: ' + r.error.message }; return gambar(); }
    A.pesan = { t: fmt(r.data.jumlah) + ' produk sudah dipasangkan ke kode barang.' }; A.isi = {}; await muat();
  }

  function isiTabel() { $('kppTabel').innerHTML = tabel(); pasang(); }
  function pasang() {
    A.el.querySelectorAll('[data-kpp-ubah]').forEach(function (b) { b.onclick = function () { bukaUbah(b.getAttribute('data-kpp-ubah')); }; });
    A.el.querySelectorAll('[data-kpp-buka]').forEach(function (b) { b.onclick = function () { var k = b.getAttribute('data-kpp-buka'), g = b.closest('div'), y = g.scrollTop; A.buka[k] = !A.buka[k]; isiTabel(); $('kppTabel').querySelector('div').scrollTop = y; }; });
    var P = A.tab === 'belum' ? pilihan() : null, catat = function (k, o) { A.isi[k] = Object.assign({ t: nilai(A.d.belum.filter(function (x) { return kunci(x) === k; })[0]) }, A.isi[k], o); };
    A.el.querySelectorAll('[data-kpp-c]').forEach(function (b) { b.onchange = function () { catat(b.getAttribute('data-kpp-c'), { c: b.checked }); tombol(); }; });
    A.el.querySelectorAll('[data-kpp-t]').forEach(function (b) { b.oninput = function () { var k = b.getAttribute('data-kpp-t'), ok = !!P[b.value.trim().toUpperCase()]; catat(k, { t: b.value, c: ok }); b.closest('tr').querySelector('[data-kpp-c]').checked = ok; b.parentNode.querySelector('small').innerHTML = namaIsi(b.value, P); tombol(); }; });
    if ($('kppSemua')) $('kppSemua').onclick = function () { A.el.querySelectorAll('[data-kpp-c]').forEach(function (b) { var k = b.getAttribute('data-kpp-c'), x = A.d.belum.filter(function (y) { return kunci(y) === k; })[0]; if (x.saran) { catat(k, { c: true }); b.checked = true; } }); tombol(); };
    if ($('kppSimpan')) $('kppSimpan').onclick = simpan; tombol();
  }
  function gambar() {
    var D = A.d, T = [['semua', 'Semua barang', Object.keys(D.baris.reduce(function (m, x) { m[x.k] = 1; return m; }, {})).length], ['janggal', 'Harga janggal', saring('janggal').length], ['beda', 'Beda antar toko', saring('beda').length], ['belum', 'Belum dipasangkan', D.belum.length], ['riwayat', 'Riwayat harga', D.riwayat.length]].concat(window.KpBaru && bisaUbah() ? [['baru', 'Produk baru']] : [], window.KpFotoBarang ? [['fotobarang', 'Foto barang']] : [], window.KpFoto ? [['foto', 'Ganti foto toko']] : []);
    A.el.innerHTML = (A.pesan ? '<div class="msg ' + (A.pesan.buruk ? 'bad' : 'ok') + '">' + esc(A.pesan.t) + '</div>' : '') +
      '<div class="cd"><div class="kpl"><h3>Produk & harga</h3><span class="sb">satu pintu untuk 3 toko</span></div><div role="group" aria-label="Pilih daftar" style="display:flex;gap:8px;flex-wrap:wrap;margin:0 0 10px">' + T.map(function (t) { var on = A.tab === t[0]; return '<button type="button" class="tbl" data-kpp-tab="' + t[0] + '" aria-pressed="' + on + '"' + (on ? ' style="background:var(--navy,#172434);color:#fff;border-color:var(--navy,#172434)"' : '') + '>' + t[1] + (t[2] == null ? '' : ' (' + fmt(t[2]) + ')') + '</button>'; }).join('') + '</div>' +
      (A.tab === 'baru' || A.tab === 'foto' || A.tab === 'fotobarang' ? '<div id="kppBaru"></div></div>' : '<input class="isian" type="search" id="kppCari" placeholder="Cari kode, nama, atau warna" aria-label="Cari barang" value="' + esc(A.cari) + '" style="max-width:340px;margin:0 0 10px"><div id="kppTabel"></div></div>') +
      '<p class="sb">Harga dan stok toko ditarik tiap pagi: ' + TOKO.filter(function (t) { return D.ditarik[t[0]]; }).map(function (t) { return t[1] + ' ' + jam(D.ditarik[t[0]]); }).join(', ') + '. Stok asli = Kantor Packing + Gudang utama.' + (D.hpp ? ' Selisih = harga toko terendah dikurangi HPP, belum dikurangi potongan toko dan iklan.' : '') + ' Stok toko masih diatur Master Online.</p>';
    A.el.querySelectorAll('[data-kpp-tab]').forEach(function (b) { b.onclick = function () { A.tab = b.getAttribute('data-kpp-tab'); A.pesan = null; gambar(); }; });
    if (A.tab === 'fotobarang') return KpFotoBarang.gambar($('kppBaru'), A.sb);
    if (A.tab === 'foto') return KpFoto.gambar($('kppBaru'), A.sb, A.d);
    if (A.tab === 'baru') return KpBaru.gambar($('kppBaru'), A.sb, A.d);
    $('kppCari').oninput = function () { A.cari = this.value; isiTabel(); };
    isiTabel();
  }
  window.KpProduk = { gambar: function (el, sb) { A.el = el; A.sb = sb; A.pesan = null; if (A.d) gambar(); else el.innerHTML = '<div class="ksg">Memuat produk dan harga…</div>'; muat(); }, _A: A };
})();
