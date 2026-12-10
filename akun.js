/*
 * Moscow Supplies - Form accounting manajemen dibaca dari Supabase (rpc akunting_baca).
 * Rumus sama dengan Apps Script file 8 (akuntingData, akuntingLaporan) + file 67 (metode bayar Toko Offline, mbDaftar).
 * Penjualan otomatis selain Toko Offline datang dari potret 'acc:oto' (dihitung Apps Script SBM_accOto_);
 * penjualan & ongkir Toko Offline per nota (bulan yang belum ditutup) dihitung di sini dari nota kasir.
 */
(function () {
  'use strict';
  var KEL = ['Pendapatan', 'Pembelian barang & bahan', 'Biaya operasional', 'Di luar laba rugi'];
  var RESELLER = 'Reseller', TANPA = 'TANPA-NOTA|';
  function rapi(v, n) { return String(v === null || v === undefined ? '' : v).replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n || 200); }
  function num(v) { var n = Number(v); return isFinite(n) ? n : 0; }
  function fmt(n) {
    n = Math.round(num(n) * 1000) / 1000;
    var b = String(Math.abs(n)).split('.');
    return (n < 0 ? '-' : '') + b[0].replace(/\B(?=(\d{3})+(?!\d))/g, '.') + (b[1] ? ',' + b[1] : '');
  }
  function geser(tgl, hari) { var p = tgl.split('-'); return new Date(Date.UTC(+p[0], +p[1] - 1, +p[2] + hari)).toISOString().slice(0, 10); }
  function sekarang() {
    var d = new Date(Date.now() + 8 * 3600e3), z = function (x) { return ('0' + x).slice(-2); };
    return z(d.getUTCDate()) + '/' + z(d.getUTCMonth() + 1) + '/' + d.getUTCFullYear() + ' ' + z(d.getUTCHours()) + ':' + z(d.getUTCMinutes());
  }
  function rapiMetode(v) { var s = String(v || '').trim().toLowerCase(); return s === 'tunai' || s === 'cash' ? 'Tunai' : (s === 'qris' ? 'QRIS' : ''); }
  function offline(n) { return /offline/i.test(String(n || '')); }

  // Penjualan otomatis dihitung langsung (accOto); kalau gagal (mis. belum punya izin baca), pakai potret 'acc:oto'.
  var memo = null, memoWaktu = 0;
  function baca(sb) {
    if (memo && Date.now() - memoWaktu < 5000) return memo;
    memoWaktu = Date.now();
    memo = (async function () {
      var r = await sb.rpc('akunting_baca');
      if (r.error) throw new Error(r.error.message);
      var d = r.data;
      if (!d || !d.ok) return null;
      try { var o = await accOto(sb, d); if (o && o.ok) { d.oto = o; d.otoLangsung = true; } } catch (e) { }
      if (!d.oto || !d.oto.ok) return null;
      return d;
    })();
    memo.catch(function () { memo = null; });
    return memo;
  }
  // ACC_siap_ (bagian membaca pengaturan).
  function siap(d) {
    var akun = [], idxAkun = {}, kat = [], idxKat = {}, sumber = {};
    d.akun.forEach(function (r) {
      var n = rapi(r[0], 60);
      if (!n || idxAkun[n]) return;
      idxAkun[n] = { n: n, j: rapi(r[1], 30), awal: num(r[2]), per: r[3] || '' };
      akun.push(idxAkun[n]);
    });
    d.kat.forEach(function (r) {
      var j = /keluar/i.test(rapi(r[0], 20)) ? 'Keluar' : 'Masuk', n = rapi(r[1], 80);
      if (!n || idxKat[j + '|' + n]) return;
      var kel = rapi(r[2], 40);
      if (KEL.indexOf(kel) === -1) kel = j === 'Masuk' ? 'Pendapatan' : 'Biaya operasional';
      idxKat[j + '|' + n] = { j: j, n: n, kel: kel };
      kat.push(idxKat[j + '|' + n]);
    });
    d.sumber.forEach(function (r) {
      var n = rapi(r[0], 80);
      if (n) sumber[n] = { akun: rapi(r[1], 60), aktif: !/^tidak$/i.test(rapi(r[2], 10)) };
    });
    return { akun: akun, idxAkun: idxAkun, kat: kat, idxKat: idxKat, sumber: sumber, hariIni: d.hari };
  }
  // ACC_log_
  function logManual(d) {
    var out = [];
    d.log.forEach(function (r) {
      var no = rapi(r[0], 30), t = r[1] || '';
      if (!no || !t) return;
      out.push({
        no: no, t: t, j: rapi(r[2], 10), a: rapi(r[3], 60), a2: rapi(r[4], 60), k: rapi(r[5], 80), ket: rapi(r[6], 200), v: num(r[7]),
        w: r[8] || '', ms: num(r[9]), p: rapi(r[10], 60), batal: /^batal$/i.test(rapi(r[11], 10)),
        qs: num(r[12]) ? fmt(r[12]) + (rapi(r[13], 20) ? ' ' + rapi(r[13], 20) : '') + (num(r[14]) ? ' x Rp ' + fmt(r[14]) : '') : ''
      });
    });
    return out;
  }
  // MB_nota_ dan MB_baca_ (file 67).
  function notaOffline(d) {
    var out = [], idx = {};
    d.jual.forEach(function (r) {
      var toko = String(r[1] || '').trim(), t = r[0];
      if (!offline(toko) || !t) return;
      var no = String(r[4] || '').trim(), tanpa = !no;
      if (tanpa) no = TANPA + toko + '|' + t;
      if (!(no in idx)) {
        idx[no] = out.length;
        out.push({ no: no, toko: toko, t: t, total: 0, ongkir: 0, tanpa: tanpa, kasir: String(r[3] || '').replace(/^kasir:\s*/i, ''), pembeli: String(r[5] || '') });
      }
      var n = out[idx[no]];
      n.total += num(r[2]);
      var o = num(r[6]);
      if (o > n.ongkir) n.ongkir = o;
    });
    return out;
  }
  function metode(d) {
    var out = {};
    d.metode.forEach(function (r) { var no = String(r[0] || '').trim(); if (no) out[no] = { m: rapiMetode(r[1]), oleh: String(r[2] || '') }; });
    return out;
  }
  // ACC_otomatis_ (potret Apps Script) + penjualan Toko Offline per nota untuk bulan yang belum ditutup.
  function otomatis(d) {
    var o = d.oto, hasil = (o.oto || []).slice(), mb = o.mb || {};
    if (!mb.aktif) return hasil;
    var tutup = {}; (o.ditutup || []).forEach(function (b) { tutup[b] = 1; });
    var mt = metode(d), jum = {};
    notaOffline(d).forEach(function (n) {
      if (!(n.toko in mb.off) || tutup[n.t.slice(0, 7)]) return;
      var m = mt[n.no] && mt[n.no].m;
      if (!m) return;
      var a = m === 'QRIS' ? mb.qris : mb.off[n.toko];
      var tambah = function (k, kel, v) {
        if (!n.t || !v || !a) return;
        var kunci = n.t + '|' + a + '|' + k;
        if (!jum[kunci]) { jum[kunci] = { t: n.t, a: a, k: k, kel: kel, v: 0, s: n.toko }; hasil.push(jum[kunci]); }
        jum[kunci].v += v;
      };
      tambah('Penjualan ' + n.toko, 'Pendapatan', n.total);
      if (n.ongkir > 0) tambah('Ongkir dari pembeli (' + n.toko + ')', 'Di luar laba rugi', n.ongkir);
    });
    return hasil;
  }
  // ACC_gerak_
  function gerak(d, cfg, log) {
    var out = [];
    var sah = function (akun, t) { var a = cfg.idxAkun[akun]; return !a || !a.per || t >= a.per; };
    log.forEach(function (x) {
      if (x.batal || !x.v) return;
      if (x.j === 'Pindah') {
        if (sah(x.a, x.t)) out.push({ t: x.t, a: x.a, d: -x.v, arah: 'Pindah', k: '', kel: '', ref: x });
        if (sah(x.a2, x.t)) out.push({ t: x.t, a: x.a2, d: x.v, arah: 'Pindah', k: '', kel: '', ref: x });
        return;
      }
      if (!sah(x.a, x.t)) return;
      var arah = x.j === 'Keluar' ? 'Keluar' : 'Masuk', kk = cfg.idxKat[arah + '|' + x.k];
      out.push({ t: x.t, a: x.a, d: arah === 'Keluar' ? -x.v : x.v, arah: arah, k: x.k || '(tanpa kategori)', kel: kk ? kk.kel : (arah === 'Masuk' ? 'Pendapatan' : 'Biaya operasional'), ref: x });
    });
    otomatis(d).forEach(function (x) {
      if (!sah(x.a, x.t)) return;
      out.push({ t: x.t, a: x.a, d: x.v, arah: 'Masuk', k: x.k, kel: x.kel, auto: x });
    });
    return out;
  }
  function ringkas(x) {
    return { no: x.no, t: x.t, j: x.j, a: x.a, a2: x.a2, k: x.k, ket: x.ket, qs: x.qs, v: x.v, w: x.w, p: x.p.replace(/^staf:\s*/i, ''), batal: x.batal ? 1 : 0, staf: /^staf:/i.test(x.p) ? 1 : 0 };
  }

  async function akuntingData(sb) {
    var d = await baca(sb); if (!d) return null;
    var cfg = siap(d), log = logManual(d);
    var daftar = log.slice().sort(function (a, b) { return b.ms - a.ms; });
    var s = {};
    cfg.akun.forEach(function (a) { s[a.n] = a.awal; });
    gerak(d, cfg, log).forEach(function (g) { if (g.t <= cfg.hariIni && (g.a in s)) s[g.a] += g.d; });
    return {
      ok: true, admin: true, tanggal: cfg.hariIni,
      akun: cfg.akun.map(function (a) { return { n: a.n, j: a.j }; }),
      kat: cfg.kat.map(function (k) { return { j: k.j, n: k.n }; }),
      riwayat: daftar.slice(0, 300).map(ringkas),
      diperbarui: sekarang(),
      saldo: cfg.akun.map(function (a) { return { n: a.n, j: a.j, v: s[a.n], awal: a.awal, per: a.per }; }),
      sumber: Object.keys(cfg.sumber).map(function (n) {
        var x = cfg.sumber[n];
        return { n: n, a: x.akun, aktif: x.aktif ? 1 : 0, salah: (x.aktif && !cfg.idxAkun[x.akun]) ? 1 : 0 };
      })
    };
  }

  async function akuntingLaporan(sb, p) {
    var bulan = String((p && p.bulan) || '');
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(bulan)) return null;
    var d = await baca(sb); if (!d) return null;
    var cfg = siap(d), log = logManual(d), g0 = gerak(d, cfg, log);
    var dari = bulan + '-01', sampai = bulan + '-31';
    var akun = cfg.akun.map(function (a) { return { n: a.n, j: a.j, awal: a.awal, masuk: 0, keluar: 0, pindah: 0, akhir: 0, per: a.per }; });
    var ia = {}; akun.forEach(function (a) { ia[a.n] = a; });
    var katIdx = {}, kat = [], rinci = [], pindahSudah = {}, tanpaAkun = 0;
    g0.forEach(function (g) {
      var a = ia[g.a];
      if (g.t < dari) { if (a) a.awal += g.d; return; }
      if (g.t > sampai) return;
      if (a) {
        if (g.arah === 'Pindah') a.pindah += g.d;
        else if (g.arah === 'Masuk') a.masuk += g.d; else a.keluar += -g.d;
      } else if (g.arah !== 'Pindah') tanpaAkun += g.d;
      if (g.arah === 'Pindah') {
        if (!pindahSudah[g.ref.no]) {
          pindahSudah[g.ref.no] = true;
          rinci.push({ t: g.t, no: g.ref.no, j: 'Pindah', a: g.ref.a, a2: g.ref.a2, k: '', ket: g.ref.ket, v: g.ref.v, p: g.ref.p.replace(/^staf:\s*/i, '') });
        }
        return;
      }
      var kk = g.arah + '|' + g.k;
      if (!katIdx[kk]) { katIdx[kk] = { arah: g.arah, n: g.k, kel: g.kel, v: 0, auto: g.auto ? 1 : 0 }; kat.push(katIdx[kk]); }
      katIdx[kk].v += g.arah === 'Keluar' ? -g.d : g.d;
      if (g.auto) rinci.push({ t: g.t, no: 'otomatis', j: 'Masuk', a: g.a, a2: '', k: g.k, ket: 'Otomatis dari sistem', v: g.d, p: 'sistem' });
      else rinci.push({ t: g.t, no: g.ref.no, j: g.arah, a: g.a, a2: '', k: g.k, ket: g.ref.ket, qs: g.ref.qs, v: g.ref.v, p: g.ref.p.replace(/^staf:\s*/i, '') });
    });
    akun.forEach(function (a) { a.akhir = a.awal + a.masuk - a.keluar + a.pindah; });
    kat.sort(function (a, b) { return b.v - a.v; });
    rinci.sort(function (a, b) { return a.t < b.t ? -1 : (a.t > b.t ? 1 : 0); });
    var jumlah = function (arah, kel) { var s = 0; kat.forEach(function (k) { if ((!arah || k.arah === arah) && (!kel || k.kel === kel)) s += k.v; }); return s; };
    var pend = jumlah('Masuk', 'Pendapatan') - jumlah('Keluar', 'Pendapatan');
    var beli = jumlah('Keluar', KEL[1]) - jumlah('Masuk', KEL[1]);
    var biaya = jumlah('Keluar', KEL[2]) - jumlah('Masuk', KEL[2]);
    var peringatan = [];
    Object.keys(cfg.sumber).forEach(function (n) {
      if (cfg.sumber[n].aktif && !cfg.idxAkun[cfg.sumber[n].akun]) peringatan.push('Sumber "' + n + '" di sheet ACC_SUMBER menunjuk akun yang tidak ada ("' + cfg.sumber[n].akun + '"), jadi penjualannya tidak masuk ke saldo akun mana pun.');
    });
    // File 67: peringatan nota Toko Offline bulan ini yang belum punya metode bayar.
    var aktifMb = d.sumber.some(function (x) { return offline(x[0]) && !/^tidak$/i.test(rapi(x[2], 10)); });
    if (aktifMb) {
      var mt = metode(d), bn = 0, bv = 0;
      notaOffline(d).forEach(function (x) { if (x.t.slice(0, 7) !== bulan || (mt[x.no] && mt[x.no].m)) return; bn++; bv += x.total + x.ongkir; });
      if (bn) peringatan.push(bn + ' nota toko offline bulan ini (Rp ' + fmt(bv) + ') belum ditentukan metode bayarnya (Tunai/QRIS), jadi belum masuk saldo. Tentukan di Accounting > Saldo > Metode bayar nota toko offline.');
    }
    return {
      ok: true, bulan: bulan, akun: akun, kat: kat, rinci: rinci.slice(0, 3000), rinciLebih: Math.max(0, rinci.length - 3000),
      totalMasuk: jumlah('Masuk', ''), totalKeluar: jumlah('Keluar', ''),
      lr: { pend: pend, beli: beli, kotor: pend - beli, biaya: biaya, bersih: pend - beli - biaya },
      tanpaAkun: tanpaAkun, peringatan: peringatan, diperbarui: sekarang()
    };
  }

  // mbDaftar (file 67): daftar nota Toko Offline untuk menentukan metode bayar.
  async function mbDaftar(sb) {
    var d = await baca(sb); if (!d) return null;
    var cfg = siap(d), mt = metode(d), batas = geser(cfg.hariIni, -45), aktif = false, tunai = '';
    Object.keys(cfg.sumber).forEach(function (n) { if (offline(n)) { tunai = cfg.sumber[n].akun; if (cfg.sumber[n].aktif) aktif = true; } });
    var semua = notaOffline(d).map(function (n) {
      var x = mt[n.no] || {};
      return { no: n.no, t: n.t, total: n.total, ongkir: n.ongkir, tanpa: n.tanpa ? 1 : 0, kasir: n.kasir, pembeli: n.pembeli, m: x.m || '', oleh: x.oleh || '' };
    });
    semua.sort(function (a, b) { return a.t < b.t ? 1 : (a.t > b.t ? -1 : (a.no < b.no ? 1 : -1)); });
    return {
      ok: true, aktif: aktif ? 1 : 0, tunai: tunai, qris: (d.oto.mb && d.oto.mb.qris) || '',
      belum: semua.filter(function (n) { return !n.m; }).slice(0, 300),
      sudah: semua.filter(function (n) { return n.m && n.t >= batas; }).slice(0, 300)
    };
  }

  // tbBeranda (Apps Script file 68): saldo akun hari ini, uang keluar/masuk bulan berjalan, grafik harian, nota offline tanpa metode.
  async function berandaData(sb) {
    var d = await baca(sb); if (!d) return null;
    var cfg = siap(d), log = logManual(d), g0 = gerak(d, cfg, log);
    var hari = cfg.hariIni, bulan = hari.slice(0, 7), awal = bulan + '-01';
    var saldo = function (sampai) { var s = {}; cfg.akun.forEach(function (a) { s[a.n] = a.awal; }); g0.forEach(function (g) { if (g.t <= sampai && (g.a in s)) s[g.a] += g.d; }); return s; };
    var s0 = saldo(geser(awal, -1)), sNow = saldo(hari), ada = {}, total0 = 0;
    cfg.akun.forEach(function (a) { ada[a.n] = true; total0 += s0[a.n] || 0; });
    var perHari = {}, kat = {}, keluar = 0, masukJual = 0, masukLain = 0;
    g0.forEach(function (g) {
      if (!ada[g.a] || g.t < awal || g.t > hari) return;
      var h = perHari[g.t] || (perHari[g.t] = { d: 0, k: 0, m: 0 });
      h.d += g.d;
      if (g.arah === 'Keluar') { h.k += -g.d; keluar += -g.d; kat[g.k] = (kat[g.k] || 0) + (-g.d); }
      else if (g.arah === 'Masuk') { if (g.kel === 'Pendapatan') masukJual += g.d; else { masukLain += g.d; h.m += g.d; } }
    });
    var harian = [], s = total0, t = awal, jaga = 0;
    while (t <= hari && jaga < 40) {
      var h = perHari[t] || { d: 0, k: 0, m: 0 };
      s += h.d;
      harian.push({ t: t, k: Math.round(h.k), m: Math.round(h.m), s: Math.round(s) });
      t = geser(t, 1); jaga++;
    }
    var kategori = Object.keys(kat).map(function (n) { return { n: n, v: Math.round(kat[n]) }; }).sort(function (a, b) { return b.v - a.v; });
    var jmlKeluar = 0;
    log.forEach(function (x) { if (!x.batal && x.j === 'Keluar' && x.t >= awal && x.t <= hari) jmlKeluar++; });
    var nota = null;
    var off = Object.keys(cfg.sumber).filter(function (n) { return offline(n) && cfg.sumber[n].aktif; });
    if (off.length) {
      var mt = metode(d); nota = { n: 0, v: 0 };
      notaOffline(d).forEach(function (x) { if (mt[x.no] && mt[x.no].m) return; nota.n++; nota.v += x.total + x.ongkir; });
    }
    var w = new Date(Date.now() + 8 * 3600e3), z = function (x) { return ('0' + x).slice(-2); };
    return {
      ok: true, hari: hari, bulan: bulan,
      akun: cfg.akun.map(function (a) { return { n: a.n, j: a.j, v: Math.round(sNow[a.n] || 0) }; }),
      total0: Math.round(total0), keluar: Math.round(keluar), masukJual: Math.round(masukJual), masukLain: Math.round(masukLain),
      jmlKeluar: jmlKeluar, harian: harian, kategori: kategori, nota: nota,
      diperbarui: z(w.getUTCHours()) + '.' + z(w.getUTCMinutes())
    };
  }

  // Potret 'acc:oto' (Apps Script SBM_accOto_) dihitung langsung: ACC_otomatis_ file 7 dengan bungkus file 36 (marketplace
  // Official), 67 (Toko Offline per nota), 75 (bulan ditutup dibekukan), 78 (bagi hasil yang sudah terbit invoice).
  // 2 Nov 2026: Renon ikut (invoice terbit = laporan bulan Renon ditutup). Setoran = Pindah akun setoran -> Rekening PT (bukti transfer).
  var BHI_MULAI = '2026-10', BHI_TOKO = ['Consignment Medan', 'Consignment Sidoarjo', 'Consignment Renon'];
  var MP_SUMBER = { Shopee: 'Official Shopee', Tokopedia: 'Official Tokopedia/TikTok', Lazada: 'Official Lazada' };
  async function semuaBaris(sb, tabel, kolom) {
    var out = [], dari = 0;
    for (;;) {
      var r = await sb.from(tabel).select(kolom).order('baris_sheet', { ascending: true, nullsFirst: false }).order('id').range(dari, dari + 999);
      if (r.error) throw new Error(r.error.message);
      out = out.concat(r.data || []);
      if (!r.data || r.data.length < 1000) return out;
      dari += 1000;
    }
  }
  function akunQris(cfg) {
    var bank = cfg.akun.filter(function (a) { return /bank/i.test(a.j); });
    var pt = bank.filter(function (a) { return /\bPT\b/.test(a.n); })[0]; if (pt) return pt.n;
    var rek = bank.filter(function (a) { return /rekening/i.test(a.n); })[0]; if (rek) return rek.n;
    if (bank[0]) return bank[0].n;
    var r = cfg.sumber[RESELLER]; return r ? r.akun : '';
  }
  function bulanBerikut(x) { var a = x.split('-'), y = Number(a[0]), m = Number(a[1]) + 1; if (m > 12) { m = 1; y++; } return y + '-' + (m < 10 ? '0' : '') + m; }
  function akhirBulan(b) { var a = b.split('-'), d = new Date(Date.UTC(Number(a[0]), Number(a[1]), 0)).getUTCDate(); return b + '-' + (d < 10 ? '0' : '') + d; }
  async function accOto(sb, dSiap) {
    var h = await Promise.all([
      dSiap ? { data: dSiap } : sb.rpc('akunting_baca'),
      sb.from('pelanggan').select('nama_pelanggan,tipe,baris_sheet,id').order('baris_sheet', { ascending: true, nullsFirst: false }).order('id'),
      semuaBaris(sb, 'toko_jual_log', 'id,baris_sheet,tanggal,toko,total,no_nota,ongkir'),
      semuaBaris(sb, 'toko_retur_log', 'id,baris_sheet,tanggal,toko,nilai'),
      window.Lembar.muat(sb, ['order_log']),
      window.MdLama.mpPsn(sb),
      semuaBaris(sb, 'tutup_buku', 'id,baris_sheet,bulan,status,oto'),
      sb.from('order_kuitansi').select('no_order,data')
    ]);
    if (h[0].error) throw new Error(h[0].error.message);
    var d = h[0].data; if (!d || !d.ok) throw new Error('akunting_baca gagal');
    var cfg = siap(d), hariIni = cfg.hariIni, toko = [], adaT = {};
    ((h[1] && h[1].data) || []).forEach(function (r) { var n = rapi(r.nama_pelanggan, 200); if (n && rapi(r.tipe, 50) === 'Consignment' && !adaT[n]) { adaT[n] = 1; toko.push(n); } });
    var tokoAda = {}; toko.forEach(function (n) { tokoAda[n] = true; });
    var tgl = function (v) { var x = rapi(v, 20).slice(0, 10); return /^\d{4}-\d{2}-\d{2}$/.test(x) ? x : ''; };
    // ACC_otomatis_ dasar
    var jum = {}, hasil = [];
    var tambah = function (t, sumber, kat, kel, v) {
      var x = cfg.sumber[sumber];
      if (!t || !v || !x || !x.aktif) return;
      var k = t + '|' + sumber + '|' + kat;
      if (!jum[k]) { jum[k] = { t: t, a: x.akun, k: kat, kel: kel, v: 0, s: sumber }; hasil.push(jum[k]); }
      jum[k].v += v;
    };
    var ongkir = {};
    h[2].forEach(function (r) {
      var t = tgl(r.tanggal), tk = rapi(r.toko, 80);
      if (!t || !tokoAda[tk]) return;
      tambah(t, tk, 'Penjualan ' + tk, 'Pendapatan', num(r.total));
      var nota = rapi(r.no_nota, 40), o = num(r.ongkir);
      if (nota && o > 0) { var k = tk + '|' + nota; if (!ongkir[k] || o > ongkir[k].v) ongkir[k] = { t: t, toko: tk, v: o }; }
    });
    Object.keys(ongkir).forEach(function (k) { tambah(ongkir[k].t, ongkir[k].toko, 'Ongkir dari pembeli (' + ongkir[k].toko + ')', 'Di luar laba rugi', ongkir[k].v); });
    h[3].forEach(function (r) { var t = tgl(r.tanggal), tk = rapi(r.toko, 80); if (!t || !tokoAda[tk]) return; tambah(t, tk, 'Return barang ' + tk, 'Pendapatan', -num(r.nilai)); });
    // 10 Des 2026: uang reseller masuk ke rekening mengikuti PEMBAYARAN yang tercatat di kuitansi order (order_kuitansi,
    // diisi dari bukti transfer Telegram / menu invoice), bukan saat order dikirim. Order dikirim yang belum dibayar tidak
    // lagi dianggap sudah masuk Rekening PT; order yang dibayar sebelum dikirim langsung tercatat saat uangnya masuk.
    // Laporan konsultan pajak tetap menghitung penjualan reseller dari order Dikirim/Selesai (laporan_pajak).
    var roHidup = {};
    window.Lembar.baca(h[4], 'order_log', 13).forEach(function (r) {
      var no = rapi(r[0], 30); if (!no || rapi(r[3], 20) !== RESELLER) return;
      if (/^batal$/i.test(rapi(r[12], 20))) { if (!(no in roHidup)) roHidup[no] = false; return; }
      roHidup[no] = true;
    });
    if (h[7] && h[7].error) throw new Error(h[7].error.message);
    ((h[7] && h[7].data) || []).forEach(function (k) {
      var no = rapi(k.no_order, 30); if (!roHidup[no]) return;
      var by = (k.data && Array.isArray(k.data.bayar)) ? k.data.bayar : [];
      by.forEach(function (b) { var t = tgl(b && b.t), v = num(b && b.v); if (t && v > 0) tambah(t, RESELLER, 'Penjualan reseller', 'Pendapatan', v); });
    });
    // File 36: penjualan marketplace Official per hari.
    var mj = {}, mo = [];
    h[5].forEach(function (x) {
      if (x.toko !== 'Official' || x.batal || x.belum) return;
      var q = x.q - x.ret; if (!(q > 0)) return;
      var t = String(x.dibuat || '').slice(0, 10); if (!/^\d{4}-\d{2}-\d{2}$/.test(t)) return;
      var k = t + '|' + x.pf;
      if (!mj[k]) { mj[k] = { t: t, pf: x.pf, v: 0 }; mo.push(mj[k]); }
      mj[k].v += (x.hd || x.ha) * q;
    });
    mo.forEach(function (x) {
      x.v = Math.round(x.v);
      var n = MP_SUMBER[x.pf], s2 = n ? cfg.sumber[n] : null;
      if (!s2 || !s2.aktif || !s2.akun || !x.v) return;
      hasil.push({ t: x.t, a: s2.akun, k: 'Penjualan ' + n, kel: 'Pendapatan', v: x.v, s: n });
    });
    // File 67: penjualan Toko Offline dipindah ke hitungan per nota (dihitung aplikasi, tidak ikut potret).
    var off = {}, mbAktif = false;
    Object.keys(cfg.sumber).forEach(function (n) { if (offline(n) && cfg.sumber[n].aktif) { off[n] = cfg.sumber[n].akun; mbAktif = true; } });
    var jualOff = function (x) { return (x.s in off) && (x.k === 'Penjualan ' + x.s || x.k === 'Ongkir dari pembeli (' + x.s + ')'); };
    if (mbAktif) hasil = hasil.filter(function (x) { return !jualOff(x); });
    // File 75: bulan ditutup dibekukan.
    var beku = {}, ditutup = [], tutup = {};
    h[6].forEach(function (r) {
      var b = rapi(r.bulan, 7); if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(b)) return;
      var oto = r.oto; if (typeof oto === 'string') { try { oto = oto ? JSON.parse(oto) : null; } catch (e) { oto = null; } }
      var st = rapi(r.status, 20);
      tutup[b] = st === 'Ditutup';
      // Baris terakhir per bulan yang menentukan: bulan yang dibuka lagi tidak boleh tetap memakai potret lama
      // (dulu potret lama + hitungan langsung bagi hasil terjumlah dua kali saat tutup ulang).
      if (st === 'Ditutup' && Array.isArray(oto)) beku[b] = oto; else delete beku[b];
    });
    var bln = Object.keys(beku);
    if (bln.length) {
      hasil = hasil.filter(function (x) { return !beku[String(x.t).slice(0, 7)]; });
      bln.forEach(function (b) { beku[b].forEach(function (x) { hasil.push({ t: x.t, a: x.a, k: x.k, kel: x.kel, v: x.v, s: x.s }); }); });
    }
    Object.keys(beku).forEach(function (b) { ditutup.push(b); });
    // File 78: bagi hasil yang invoicenya sudah terbit = pendapatan (akun setoran belum disetor).
    var kini = hariIni.slice(0, 7), minta = [];
    for (var b = BHI_MULAI; b <= kini; b = bulanBerikut(b)) { if (tutup[b]) continue; BHI_TOKO.forEach(function (tk) { minta.push([tk, b]); }); }
    var bh = await Promise.all(minta.map(function (m) { return sb.rpc('toko_bahan_bagi_hasil', { p_toko: m[0], p_bulan: m[1] }); }));
    minta.forEach(function (m, i) {
      var r = bh[i]; if (r.error || !r.data) return;
      var x = window.BagiHasil.hitung(m[0], m[1], r.data);
      if (x && x.bhi && x.bhi.terbit && Math.round(x.moscow || 0)) {
        var a = 'Setoran ' + m[0] + ' (belum disetor)';
        if (cfg.idxAkun && !cfg.idxAkun[a]) return;
        hasil.push({ t: akhirBulan(m[1]), a: a, k: 'Penjualan ' + m[0], kel: 'Pendapatan', v: Math.round(x.moscow), s: m[0] });
      }
    });
    // SBM_accOto_
    var outO = hasil.filter(function (x) {
      if (!mbAktif || !(x.s in off) || ditutup.indexOf(String(x.t).slice(0, 7)) !== -1) return true;
      return !(x.k === 'Penjualan ' + x.s || x.k === 'Ongkir dari pembeli (' + x.s + ')');
    }).map(function (x) { return { t: x.t, a: x.a, k: x.k, kel: x.kel, v: x.v, s: x.s || '' }; });
    return { ok: true, oto: outO, ditutup: ditutup, tz: 'Asia/Makassar', mb: { aktif: mbAktif ? 1 : 0, off: off, qris: akunQris(cfg) }, dibuat: sekarang() };
  }

  window.Akunting = { akuntingData: akuntingData, akuntingLaporan: akuntingLaporan, mbDaftar: mbDaftar, berandaData: berandaData, accOto: accOto,
    // Bahan hitungan dasbor (file 13): pengaturan, catatan manual, dan semua gerak uang.
    inti: async function (sb) { var d = await baca(sb); if (!d) return null; var cfg = siap(d), log = logManual(d); return { cfg: cfg, log: log, gerak: gerak(d, cfg, log) }; } };
})();
