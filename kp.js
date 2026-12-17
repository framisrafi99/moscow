/*
 * Moscow Supplies - Kantor Packing di form Gudang Utama, langsung dari Supabase.
 * Rumus sama dengan Apps Script: GD_online_ (stok awal online + kiriman gudang ke Kantor Packing
 * + penyesuaian Kantor Packing yang disetujui - penjualan marketplace Official yang padanannya dikonfirmasi),
 * KPW_rinci_ (rincian per warna), kpData / gdxKpW (tampilan), kpHitung / gdxKpHitungW / gdxKpSesuaiW (ajuan -> RPC kp_ajuan).
 */
(function () {
  'use strict';
  // 26 Nov 2026: mp_kirim (pesanan Official terkirim, kolom ringkas) menggantikan mp_pesanan utuh: jauh lebih ringan, hasil sama.
  var TABEL = ['barang_order', 'online_stok_awal', 'gudang_log', 'produksi_sesuai_log', 'mp_kirim', 'mp_padanan'];
  var KP = 'Kantor Packing';
  var ALASAN = ['Barang rusak', 'Barang hilang', 'Sampel / promosi', 'Salah input', 'Barang ditemukan', 'Retur dari pelanggan', 'Lainnya'];
  var PAKET = { M02D5: { k: 'M02', w: ['RED', 'YELLOW', 'BLUE', 'WHITE', 'BLACK'] }, M03D5: { k: 'M03', w: ['RED', 'YELLOW', 'BLUE', 'WHITE', 'BLACK'] } };
  // 17 Des 2026: paket 5 warna dikemas sendiri oleh produksi (plastik shrink) dan punya stok sendiri.
  // Paket yang dikirim SEBELUM kiriman paket pertama dari Gudang Utama ke Kantor Packing (sejak PAKET_SENDIRI_) tetap
  // memotong 5 botol satuan; sesudahnya memotong stok paket itu sendiri. Peralihan otomatis per kode, tanpa stok paket minus.
  var PAKET_SENDIRI_ = Date.UTC(2026, 11, 17) - 8 * 3600000;
  var AKTIF_CADANGAN = '2026-10-24 14:36'; // waktu potongan marketplace mulai berlaku (Asia/Jakarta), bila tidak terbaca

  function rapi(v, n) { return String(v === null || v === undefined ? '' : v).replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n || 200); }
  function warna(v) { return String(v === null || v === undefined ? '' : v).replace(/\s+/g, ' ').trim().toUpperCase(); }
  function bulat(v) { if (v === '' || v === null || v === undefined || typeof v === 'boolean') return NaN; var n = Number(v); return isFinite(n) && Math.floor(n) === n ? n : NaN; }
  function fmt(d, jam, pola) {
    var w = new Date(d.getTime() + jam * 3600000), p = function (x) { return (x < 10 ? '0' : '') + x; };
    return pola.replace('yyyy', w.getUTCFullYear()).replace('yy', String(w.getUTCFullYear()).slice(2)).replace('MM', p(w.getUTCMonth() + 1))
      .replace('dd', p(w.getUTCDate())).replace('HH', p(w.getUTCHours())).replace('mm', p(w.getUTCMinutes()));
  }
  var WITA = 8, WIB = 7; // zona sheet (Asia/Makassar) dan zona marketplace di Apps Script (Asia/Jakarta)

  function hitung(L, aktif) {
    var baca = function (t, w) { return window.Lembar.baca(L, t, w); };
    // GD_barang_
    var brg = { list: [], idx: {} };
    baca('barang_order', 5).forEach(function (r) {
      var kode = String(r[0]).trim().toUpperCase();
      if (!kode || kode.indexOf('-') !== -1 || brg.idx[kode] !== undefined) return;
      var h = Number(r[2]), w = [], ada = {};
      String(r[4] || '').split(',').forEach(function (x) {
        x = x.replace(/-/g, ' ').replace(/\s+/g, ' ').trim().toUpperCase();
        if (x && x !== 'LAINNYA' && !ada[x]) { ada[x] = true; w.push(x); }
      });
      brg.idx[kode] = brg.list.length;
      brg.list.push({ k: kode, n: String(r[1]).trim(), kat: String(r[3]).trim() || 'Lainnya', w: w, h: (r[2] === '' || !isFinite(h) || h < 0) ? 0 : h });
    });
    // GD_log_
    var log = [];
    baca('gudang_log', 12).forEach(function (r) {
      if (!(r[0] instanceof Date)) return;
      var q = Number(r[5]);
      log.push({ t: fmt(r[0], WITA, 'yyyy-MM-dd'), j: rapi(r[1], 30), k: rapi(r[2], 30).toUpperCase(), n: rapi(r[3], 120), w: warna(r[4]), q: isFinite(q) ? q : 0, st: rapi(r[6], 100) });
    });
    // PSS_baca_
    var pss = [];
    baca('produksi_sesuai_log', 14).forEach(function (r) {
      var no = String(r[0] || '').trim(); if (!no) return;
      var sel = Number(r[8]);
      pss.push({ no: no, wa: r[1] instanceof Date ? r[1] : null, bg: String(r[2] || '').trim(), k: String(r[3] || '').trim().toUpperCase(),
        n: String(r[4] || '').replace(/\s+/g, ' ').trim(), w: warna(r[5]), sis: Number(r[6]) || 0, hit: Number(r[7]) || 0, sel: isFinite(sel) ? sel : 0,
        al: String(r[9] || ''), pg: String(r[10] || ''), st: String(r[11] || '').trim(), wk: r[12] instanceof Date ? r[12] : null, cat: String(r[13] || '') });
    });
    // GD_online_ (dasar)
    var per = {}, urut = [];
    var isi = function (k) { if (!per[k]) { per[k] = { k: k, n: '', kat: '', awal: 0, kirim: 0, q: 0, t: '' }; urut.push(k); } return per[k]; };
    var awal = baca('online_stok_awal', 9);
    awal.forEach(function (r) {
      var k = rapi(r[0], 30).toUpperCase(); if (!k) return;
      var x = isi(k), q = Number(r[4]);
      var t = r[7] instanceof Date ? fmt(r[7], WITA, 'yyyy-MM-dd') : rapi(r[7], 10);
      if (!x.n) x.n = rapi(r[1], 120);
      if (!x.kat) x.kat = rapi(r[2], 60);
      if (isFinite(q)) x.awal += q;
      if (/^\d{4}-\d{2}-\d{2}$/.test(t) && (!x.t || t < x.t)) x.t = t;
    });
    var mulai = '';
    urut.forEach(function (k) { var t = per[k].t; if (t && (!mulai || t < mulai)) mulai = t; });
    var tujuan = KP.toLowerCase();
    log.forEach(function (x) {
      if (!/^keluar/i.test(x.j) || String(x.st).toLowerCase() !== tujuan || !x.k) return;
      var o = per[x.k], dari = o && o.t ? o.t : mulai;
      if (dari && x.t < dari) return;
      var y = o || isi(x.k);
      if (!y.n) y.n = x.n;
      y.kirim += x.q;
    });
    var list = urut.map(function (k) {
      var x = per[k], b = brg.idx[k] !== undefined ? brg.list[brg.idx[k]] : null;
      x.q = x.awal + x.kirim;
      if (b) { if (!x.n) x.n = b.n; if (!x.kat) x.kat = b.kat; }
      if (!x.kat) x.kat = 'Lainnya';
      return x;
    });
    var idx = {};
    var ambil = function (k) {
      if (idx[k] === undefined) { list.forEach(function (x, i) { idx[x.k] = i; }); }
      if (idx[k] !== undefined) return list[idx[k]];
      var b = brg.idx[k] !== undefined ? brg.list[brg.idx[k]] : null;
      var x = { k: k, n: b ? b.n : k, kat: b ? b.kat : 'Lainnya', awal: 0, kirim: 0, q: 0, t: '' };
      idx[k] = list.length; list.push(x); return x;
    };
    // Bungkus SL: penyesuaian / hitung stok Kantor Packing yang disetujui.
    var adj = {};
    pss.forEach(function (x) { if (x.bg === KP && x.st === 'Disetujui' && x.wk && x.sel && x.k) adj[x.k] = (adj[x.k] || 0) + x.sel; });
    Object.keys(adj).forEach(function (k) { var x = ambil(k); x.sesuai = (x.sesuai || 0) + adj[k]; x.q += adj[k]; });
    // Bungkus MP: penjualan marketplace Official (padanan dikonfirmasi) sejak stok awal / hitung stok terakhir.
    var mp = { per: {}, perW: [] }, hitW = {};
    // Peristiwa sesudah suatu waktu (hitung stok dengan tanggal mundur, 5 Nov 2026): kiriman gudang & penjualan, per barang dan per warna.
    var evKirim = [], evJual = [];
    var msWita = function (s) { var m = s.match(/^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2})/); return m ? Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]) - WITA * 3600000 : NaN; };
    baca('gudang_log', 12).forEach(function (r) {
      if (!(r[0] instanceof Date) || !/^keluar/i.test(rapi(r[1], 30)) || rapi(r[6], 100).toLowerCase() !== tujuan) return;
      var k = rapi(r[2], 30).toUpperCase(), q = Number(r[5]);
      if (k && isFinite(q)) evKirim.push({ k: k, w: warna(r[4]), ms: r[0].getTime(), q: q });
    });
    var mulaiPaket = {};
    evKirim.forEach(function (e) {
      if (PAKET[e.k] && e.q > 0 && e.ms >= PAKET_SENDIRI_ && (!mulaiPaket[e.k] || e.ms < mulaiPaket[e.k])) mulaiPaket[e.k] = e.ms;
    });
    if (aktif) {
      var pdn = {};
      baca('mp_padanan', 7).forEach(function (r) {
        var nm = rapi(r[0], 250); if (!nm) return;
        pdn[(nm + '|' + rapi(r[1], 120)).toUpperCase()] = { k: rapi(r[2], 30).toUpperCase(), w: warna(r[3]), st: rapi(r[4], 20) || 'Dikonfirmasi' };
      });
      var batas = {};
      list.forEach(function (x) { if (x.t) batas[x.k] = x.t + ' 00:00'; });
      var umum = mulai ? mulai + ' 00:00' : '';
      pss.forEach(function (x) {
        if (x.bg !== KP || x.st !== 'Disetujui' || !x.wk || !x.wa || !x.k) return;
        if (x.wk.getTime() >= aktif) return;
        var t = fmt(x.wa, WIB, 'yyyy-MM-dd HH:mm');
        if (!batas[x.k] || t > batas[x.k]) batas[x.k] = t;
      });
      // Hitung stok Kantor Packing sesudah potongan aktif (2 Nov 2026): hasil hitung = stok sebenarnya saat itu.
      // Stok = hasil hitung + kiriman gudang sesudah jam hitung - penjualan yang dikirim sesudah jam hitung.
      // (Sebelumnya pesanan yang sudah dikirim sebelum jam hitung tapi filenya diupload sesudahnya terpotong dua kali.)
      var jamHitung = {};
      pss.forEach(function (x) {
        if (x.bg !== KP || x.st !== 'Disetujui' || !x.wk || !x.wa || !x.k) return;
        if (x.wk.getTime() < aktif) return;
        var t = x.wa.getTime();
        if (!jamHitung[x.k] || t > jamHitung[x.k]) jamHitung[x.k] = t;
      });
      var jualSesudah = {};
      baca('mp_kirim', 17).forEach(function (r) {
        if (rapi(r[1], 40) !== 'Official' || !rapi(r[3], 40)) return;
        var st = rapi(r[4], 160);
        if (/batal|cancel/i.test(st) || /belum bayar|unpaid/i.test(st)) return;
        var kirim = r[6] instanceof Date ? fmt(r[6], WITA, 'yyyy-MM-dd HH:mm') : (/^\d{4}-\d{2}-\d{2}/.test(rapi(r[6], 20)) ? rapi(r[6], 20).slice(0, 16) : '');
        if (!kirim) return;
        var q = (Number(r[10]) || 0) - (Number(r[11]) || 0);
        if (!(q > 0)) return;
        var m = pdn[(rapi(r[8], 250) + '|' + rapi(r[9], 120)).toUpperCase()];
        if (!m || m.st !== 'Dikonfirmasi' || !m.k || m.k === '-') return;
        var pk = PAKET[m.k] && !(mulaiPaket[m.k] && msWita(kirim) >= mulaiPaket[m.k]) ? PAKET[m.k] : null, kk = pk ? pk.k : m.k;
        var c = batas[kk] || umum;
        if (c && kirim < c) return;
        evJual.push({ k: kk, ms: msWita(kirim), q: pk ? q * pk.w.length : q, w: pk ? pk.w.map(function (w) { return [w, q]; }) : (warna(m.w) ? [[warna(m.w), q]] : []) });
        if (jamHitung[kk] && msWita(kirim) >= jamHitung[kk]) jualSesudah[kk] = (jualSesudah[kk] || 0) + (pk ? q * pk.w.length : q);
        mp.per[kk] = (mp.per[kk] || 0) + (pk ? q * pk.w.length : q);
        if (pk) pk.w.forEach(function (w) { mp.perW.push([pk.k, w, -q]); });
        else if (warna(m.w)) mp.perW.push([m.k, warna(m.w), -q]);
      });
      Object.keys(mp.per).forEach(function (k) { var x = ambil(k); x.jualMp = (x.jualMp || 0) + mp.per[k]; x.q -= mp.per[k]; });
      var kirimSesudah = {};
      baca('gudang_log', 12).forEach(function (r) {
        if (!(r[0] instanceof Date) || !/^keluar/i.test(rapi(r[1], 30)) || rapi(r[6], 100).toLowerCase() !== tujuan) return;
        var k = rapi(r[2], 30).toUpperCase(), q = Number(r[5]);
        if (k && jamHitung[k] && r[0].getTime() >= jamHitung[k] && isFinite(q)) kirimSesudah[k] = (kirimSesudah[k] || 0) + q;
      });
      Object.keys(jamHitung).forEach(function (k) {
        var hit = 0, ada = false, rw = {}, adaW = false, lanjut = 0;
        pss.forEach(function (x) {
          if (x.bg !== KP || x.st !== 'Disetujui' || !x.wk || !x.wa || x.k !== k) return;
          if (x.wa.getTime() === jamHitung[k]) { hit += x.hit; ada = true; rw[x.w] = (rw[x.w] || 0) + x.hit; if (x.w) adaW = true; }
          else if (x.wa.getTime() > jamHitung[k]) lanjut += x.sel; // penyesuaian disetujui sesudah jam hitung tetap ikut
        });
        if (!ada) return;
        var x = ambil(k), q = hit + lanjut + (kirimSesudah[k] || 0) - (jualSesudah[k] || 0);
        x.qDasar = x.q; x.koreksiHitung = q - x.q; x.q = q;
        if (adaW) hitW[k] = { jam: jamHitung[k], rw: rw, lanjut: lanjut };
      });
    }
    // Pergerakan sesudah waktu T (ms): stok per T = stok sekarang - kirim + jual (total dan per warna).
    var geser = function (T) {
      var g = { kirim: {}, jual: {}, kirimW: {}, jualW: {} };
      evKirim.forEach(function (e) {
        if (e.ms < T) return;
        g.kirim[e.k] = (g.kirim[e.k] || 0) + e.q;
        if (e.w) g.kirimW[e.k + '|' + e.w] = (g.kirimW[e.k + '|' + e.w] || 0) + e.q;
      });
      evJual.forEach(function (e) {
        if (!(e.ms >= T)) return;
        g.jual[e.k] = (g.jual[e.k] || 0) + e.q;
        e.w.forEach(function (a) { g.jualW[e.k + '|' + a[0]] = (g.jualW[e.k + '|' + a[0]] || 0) + a[1]; });
      });
      return g;
    };
    var on = { list: list, mulai: mulai };
    // KPW_rinci_: rincian per warna
    var part = {}, tambah = function (k, w, q) { if (!k || !w || !q || !isFinite(q)) return;
      var bb = brg.idx[k] !== undefined ? brg.list[brg.idx[k]] : null; if (bb && !bb.w.length) return; /* barang tanpa varian warna: tidak dirinci */ var o = part[k] || (part[k] = {}); o[w] = (o[w] || 0) + q; };
    var mulaiK = {};
    list.forEach(function (x) { if (x.t) mulaiK[x.k] = x.t; });
    awal.forEach(function (r) { var k = rapi(r[0], 30).toUpperCase(), w = warna(r[3]), q = Number(r[4]); if (k && w && isFinite(q)) tambah(k, w, q); });
    log.forEach(function (x) {
      if (!/^keluar/i.test(x.j) || String(x.st).toLowerCase() !== tujuan || !x.k || !x.w) return;
      var dari = mulaiK[x.k] || mulai; if (dari && x.t < dari) return;
      tambah(x.k, x.w, x.q);
    });
    pss.forEach(function (x) { if (x.bg === KP && x.st === 'Disetujui' && x.wk && x.sel && x.k && x.w) tambah(x.k, x.w, x.sel); });
    mp.perW.forEach(function (a) { tambah(a[0], a[1], a[2]); });
    // Hitung stok per warna (5 Nov 2026): warna yang dihitung = hasil hitung + kiriman sesudahnya - penjualan sesudahnya
    // (sama seperti total; sebelumnya rincian warna tetap dijumlah dari seluruh riwayat sehingga penjualan yang diupload terlambat
    // memotongnya lagi). Warna yang tidak tercatat di hitungan itu (cocok / tidak diisi) memakai stok sistem saat itu.
    Object.keys(hitW).forEach(function (k) {
      var h = hitW[k], G = geser(h.jam), c = part[k] || (part[k] = {}), x = ambil(k), lanjutW = {}, ws = {}, cJam = 0, asliJam = 0;
      pss.forEach(function (y) { if (y.bg === KP && y.st === 'Disetujui' && y.wk && y.wa && y.k === k && y.w && y.wa.getTime() > h.jam) lanjutW[y.w] = (lanjutW[y.w] || 0) + y.sel; });
      Object.keys(c).forEach(function (w) { ws[w] = 1; });
      Object.keys(h.rw).forEach(function (w) { if (w) ws[w] = 1; });
      Object.keys(ws).forEach(function (w) {
        var kw = k + '|' + w, sesudah = (G.kirimW[kw] || 0) - (G.jualW[kw] || 0) + (lanjutW[w] || 0), lama = (c[w] || 0) - sesudah;
        asliJam += lama;
        if (h.rw[w] !== undefined) { cJam += h.rw[w]; c[w] = h.rw[w] + sesudah; } else cJam += lama;
      });
      var sisaJam = h.rw[''] !== undefined ? h.rw[''] : (x.qDasar - (G.kirim[k] || 0) + (G.jual[k] || 0) - h.lanjut) - asliJam;
      var q = cJam + sisaJam + h.lanjut + (G.kirim[k] || 0) - (G.jual[k] || 0);
      x.koreksiHitung = q - x.qDasar; x.q = q;
    });
    var rinci = {};
    list.forEach(function (x) {
      var c = part[x.k] || {}, s = 0;
      Object.keys(c).forEach(function (w) { if (!c[w]) delete c[w]; else s += c[w]; });
      rinci[x.k] = { tot: x.q, c: c, r: x.q - s };
    });
    Object.keys(part).forEach(function (k) {
      if (rinci[k]) return;
      var s = 0; Object.keys(part[k]).forEach(function (w) { s += part[k][w]; });
      rinci[k] = { tot: 0, c: part[k], r: -s };
    });
    return { brg: brg, on: on, rinci: rinci, pss: pss, geser: geser };
  }

  function daftarWarna(b, x) {
    var out = b && b.w ? b.w.slice() : [];
    if (x) Object.keys(x.c).forEach(function (w) { if (out.indexOf(w) === -1) out.push(w); });
    return out;
  }
  function urutkan(list, brg, ambilK) {
    var u = {};
    brg.list.forEach(function (b, i) { u[b.k] = i; if (u['#' + b.kat] === undefined) u['#' + b.kat] = i; });
    var v = function (key) { var x = u[key]; return x === undefined ? 1e6 : x; };
    list.sort(function (a, b) { return (v('#' + a.kat) - v('#' + b.kat)) || (v(a.k) - v(b.k)) || (a.k < b.k ? -1 : 1); });
  }
  function ajuanKP(pss, warnaJuga) {
    var out = [];
    pss.forEach(function (x) {
      if (x.bg !== KP) return;
      var a = { no: x.no, k: x.k, n: x.n, sis: x.sis, hit: x.hit, sel: x.sel, st: x.st, pg: x.pg, al: x.al, t: x.wa ? fmt(x.wa, WITA, 'dd/MM/yyyy HH:mm') : '' };
      if (warnaJuga) a.w = x.w; else a.cat = x.cat;
      out.push(a);
    });
    return out.reverse().slice(0, 80);
  }

  // Waktu aktif potongan marketplace: dari hasil hitung Master Data (md:gudang), cadangan bila tidak ada.
  function cariAktif(o) {
    if (!o || typeof o !== 'object') return '';
    if (typeof o.aktif === 'string' && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(o.aktif) && o.belumHari) return o.aktif;
    var ks = Object.keys(o);
    for (var i = 0; i < ks.length; i++) { var r = cariAktif(o[ks[i]]); if (r) return r; }
    return '';
  }
  function keMs(t) { var m = t.match(/^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2})$/); return Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]) - WIB * 3600000; }

  var muatan = null, waktuMuat = 0;
  function siap(sb) {
    if (muatan && Date.now() - waktuMuat < 3000) return muatan;
    waktuMuat = Date.now();
    muatan = Promise.all([
      window.Lembar.muat(sb, TABEL),
      sb.from('hasil_hitung').select('data').eq('kunci', 'md:gudang').maybeSingle().then(function (r) { return r && r.data ? r.data.data : null; }, function () { return null; }),
      sb.rpc('peran_saya').then(function (r) { return r && r.data; }, function () { return ''; })
    ]).then(function (h) {
      var d = h[1]; if (typeof d === 'string') { try { d = JSON.parse(d); } catch (e) { d = null; } }
      var t = cariAktif(d) || AKTIF_CADANGAN;
      return { A: hitung(h[0], keMs(t)), peran: h[2] || '' };
    });
    muatan.catch(function () { muatan = null; });
    return muatan;
  }
  function lupakan() { muatan = null; if (window.Lembar && window.Lembar.lupakan) window.Lembar.lupakan(); }

  async function gdxKp(sb) {
    var S = await siap(sb), A = S.A;
    var list = A.on.list.map(function (x) { return { k: x.k, n: x.n, kat: x.kat, q: x.q }; }), ada = {};
    list.forEach(function (x) { ada[x.k] = true; });
    A.brg.list.forEach(function (b) { if (!ada[b.k]) list.push({ k: b.k, n: b.n, kat: b.kat, q: 0, lain: true }); });
    urutkan(list, A.brg);
    return { ok: true, list: list, ajuan: ajuanKP(A.pss, false), hariIni: fmt(new Date(), WITA, 'yyyy-MM-dd') };
  }

  async function gdxKpW(sb, p) {
    var h = await Promise.all([siap(sb), sb.rpc('hpp_staf')]), S = h[0], A = S.A, r = h[1];
    var hpp = (r && !r.error && r.data && r.data.hpp) || {}, usul = {};
    ((r && r.data && r.data.usul) || []).forEach(function (u) {
      var j = rapi(u[3], 30) === 'HPP' ? 'hpp' : (rapi(u[3], 30) === 'Harga Jual' ? 'harga' : '');
      if (!j) return;
      var w = u[1] ? new Date(u[1]) : null;
      (usul[rapi(u[4], 30).toUpperCase()] = usul[rapi(u[4], 30).toUpperCase()] || {})[j] = { b: Number(u[5]) || 0, nm: rapi(u[2], 60), wk: w && !isNaN(w.getTime()) ? fmt(w, WITA, 'dd/MM/yyyy HH:mm') : '' };
    });
    var list = [], ada = {};
    var isi = function (k, n, kat) {
      if (ada[k]) return; ada[k] = true;
      var b = A.brg.idx[k] !== undefined ? A.brg.list[A.brg.idx[k]] : null, x = A.rinci[k] || { tot: 0, c: {}, r: 0 };
      list.push({ k: k, n: n || (b ? b.n : k), kat: kat || (b ? b.kat : 'Lainnya'), q: x.tot, r: x.r,
        w: daftarWarna(b, x).map(function (w) { return [w, x.c[w] || 0]; }), hpp: Math.round(hpp[k] || 0), hj: b ? (b.h || 0) : 0, u: usul[k] || null });
    };
    A.on.list.forEach(function (x) { isi(x.k, x.n, x.kat); });
    A.brg.list.forEach(function (b) { isi(b.k, b.n, b.kat); });
    urutkan(list, A.brg);
    return { ok: true, list: list, ajuan: ajuanKP(A.pss, true), alasan: ALASAN.slice(), mgmt: !!(p && p.mm) };
  }

  // Ajuan: stok sistem dihitung di sini (rumus di atas), lalu RPC kp_ajuan mencatat & memberi nomor.
  async function ajukan(sb, jenis, p) {
    lupakan();
    var A = (await siap(sb)).A, daftar = Array.isArray(p.items) ? p.items : [], items = [];
    var sis = {};
    A.on.list.forEach(function (x) { sis[x.k] = x.q; });
    // Tanggal hitung mundur: stok sistem pembanding = stok per akhir tanggal itu (23:59:59 WITA).
    var tgl = jenis === 'sesuaiW' ? '' : rapi(p.tanggal, 10), G = null, hariIni = fmt(new Date(), WITA, 'yyyy-MM-dd');
    if (/^\d{4}-\d{2}-\d{2}$/.test(tgl) && tgl < hariIni) {
      var tm = tgl.split('-');
      G = A.geser(Date.UTC(+tm[0], +tm[1] - 1, +tm[2], 23, 59, 59) - WITA * 3600000);
    } else if (tgl > hariIni) return { ok: false, pesan: 'Tanggal hitung stok tidak boleh sesudah hari ini.' };
    else tgl = '';
    var mundur = function (k) { return G ? -(G.kirim[k] || 0) + (G.jual[k] || 0) : 0; };
    for (var i = 0; i < daftar.length; i++) {
      var x = daftar[i] || {}, k = rapi(x.k, 30).toUpperCase(), w = jenis === 'hitung' ? '' : warna(x.w);
      var b = A.brg.idx[k] !== undefined ? A.brg.list[A.brg.idx[k]] : null;
      if (jenis === 'hitung') {
        var nm = b ? b.n : (A.on.list.filter(function (y) { return y.k === k; })[0] || {}).n;
        if (!nm) return { ok: false, pesan: 'Barang tidak dikenal: ' + k };
        items.push({ k: k, n: nm, sis: (sis[k] || 0) + mundur(k), hitung: x.hitung });
        continue;
      }
      var rc = A.rinci[k];
      if (!b && !rc) return { ok: false, pesan: jenis === 'sesuaiW' ? 'Pilih barang di baris ' + (i + 1) + '.' : 'Barang tidak dikenal: ' + k };
      var n2 = b ? b.n : k, wl = daftarWarna(b, rc);
      if (w && wl.indexOf(w) === -1) return { ok: false, pesan: 'Warna ' + w + ' tidak ada di daftar ' + n2 + '.' };
      if (jenis === 'sesuaiW' && !w && wl.length && !(rc && rc.r)) return { ok: false, pesan: 'Pilih warna untuk ' + n2 + '.' };
      var s = !rc ? 0 : (w ? (rc.c[w] || 0) : rc.r);
      if (G && jenis === 'hitungW') {
        var kw = 0, jw = 0;
        Object.keys(G.kirimW).forEach(function (z) { if (z.split('|')[0] === k) kw += G.kirimW[z]; });
        Object.keys(G.jualW).forEach(function (z) { if (z.split('|')[0] === k) jw += G.jualW[z]; });
        s += w ? -(G.kirimW[k + '|' + w] || 0) + (G.jualW[k + '|' + w] || 0)
               : -((G.kirim[k] || 0) - kw) + ((G.jual[k] || 0) - jw);
      }
      if (jenis === 'hitungW') items.push({ k: k, n: n2, w: w, sis: s, hitung: x.hitung });
      else items.push({ k: k, n: n2, w: w, sis: s, q: x.q, a: x.a, al: x.al });
    }
    var r = await sb.rpc('kp_ajuan', { p_jenis: jenis, p_nama: rapi(p.nama, 40), p_alasan: jenis === 'sesuaiW' ? rapi(p.catatan, 200) : rapi(p.alasan, 200), p_items: items, p_token: rapi(p.token, 80), p_tanggal: tgl || null });
    if (r.error) throw new Error('Gagal menyimpan: ' + r.error.message + '. Tekan kirim sekali lagi; aman, tidak akan tercatat dua kali.');
    lupakan();
    return r.data;
  }

  window.KantorPacking = {
    gdxKp: gdxKp, gdxKpW: function (sb, p) { return gdxKpW(sb, p); }, lupakan: lupakan, hitung: hitung, siap: siap,
    gdxKpHitung: function (sb, p) { return ajukan(sb, 'hitung', p); },
    gdxKpHitungW: function (sb, p) { return ajukan(sb, 'hitungW', p); },
    gdxKpSesuaiW: function (sb, p) { return ajukan(sb, 'sesuaiW', p); }
  };
})();
