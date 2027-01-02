/* =====================================================================
   CETAK LABEL LEWAT BLUETOOTH (menu Label barcode) - 2 Jan 2027, UJI COBA
   Label dikirim langsung ke printer label (bahasa TSPL: Panda PRJ-1015DL, Xprinter XP-420B) dari Chrome di HP Android atau Chrome/Edge di
   laptop (Web Bluetooth). Tanpa driver dan tanpa Paper size. iPhone tidak mendukung Web Bluetooth.
   Satu "halaman" = satu baris stiker, jadi printer mencari celah stiker di tiap baris.
   LabelBT.ada(), LabelBT.cetak({ baris: [[bit,bit,bit]], ... }, info), LabelBT._susun(o) untuk uji.
   ===================================================================== */
(function () {
  function u(s) { return '0000' + s + '-0000-1000-8000-00805f9b34fb'; }
  // [layanan, saluran tulis] yang umum dipakai printer termal. Urutannya = yang dicoba dulu.
  var KENAL = [['49535343-fe7d-4ae5-8fa9-9fafd205e455', '49535343-8841-43f4-a8d4-ecbe34729bb3'], [u('18f0'), u('2af1')], [u('ff00'), u('ff02')], [u('ffe0'), u('ffe1')], [u('fff0'), u('fff2')],
    ['e7810a71-73ae-499d-8c15-faa9aef0c3f2', 'bef8d6c9-9c21-4c9e-b632-bd58c1009f9f'], [u('ae30'), u('ae01')], [u('ff80'), u('ff82')], [u('fee7'), u('fec7')], [u('ff10'), u('ff11')], [u('af30'), u('af31')]];
  var alat = null, saluran = null, sibuk = false;
  function ada() { return !!(navigator.bluetooth && navigator.bluetooth.requestDevice); }
  function galat(t) { var e = new Error(t); e.sendiri = true; return e; }
  async function cariSaluran(server) {
    var L = await server.getPrimaryServices(), semua = [];
    for (var i = 0; i < L.length; i++) { var C = []; try { C = await L[i].getCharacteristics(); } catch (e) { }
      C.forEach(function (c) { if (c.properties.write || c.properties.writeWithoutResponse) semua.push({ s: L[i].uuid, c: c }); }); }
    for (var k = 0; k < KENAL.length; k++) { var p = semua.filter(function (x) { return x.s === KENAL[k][0] && x.c.uuid === KENAL[k][1]; })[0]; if (p) return p.c; }
    return semua.length ? semua[0].c : null;
  }
  async function sambung(ganti) {
    if (ganti) putus();
    if (saluran && alat && alat.gatt.connected) return;
    if (!alat) {
      var d = await navigator.bluetooth.requestDevice({ acceptAllDevices: true, optionalServices: KENAL.map(function (x) { return x[0]; }) });
      alat = d;
    }
    saluran = null;
    try { saluran = await cariSaluran(await alat.gatt.connect()); } catch (e) { var n = alat.name; putus(); throw galat('"' + (n || 'Printer') + '" tidak bisa disambungkan. Pastikan printer menyala, dekat, dan tidak sedang dipakai HP lain, lalu coba lagi.'); }
    if (!saluran) { var m = alat.name; putus(); throw galat('"' + (m || 'Alat ini') + '" tersambung, tapi tidak menerima data cetak. Pilih nama lain di daftar.'); }
  }
  function putus() { try { if (alat && alat.gatt.connected) alat.gatt.disconnect(); } catch (e) { } alat = null; saluran = null; }

  // o = { lebar, tinggi, jb (mm), baris: [{ isi: [{ x (titik), w (byte), h (titik), bit: Uint8Array (0 = hitam) }], kali }] }
  function susun(o) {
    var P = [], tx = new TextEncoder(), t = function (s) { P.push(tx.encode(s + '\r\n')); };
    t(''); t('SIZE ' + o.lebar + ' mm,' + o.tinggi + ' mm'); t('GAP ' + o.jb + ' mm,0 mm'); t('DIRECTION 0,0'); t('REFERENCE 0,0'); t('DENSITY 8'); t('SPEED 2');   // pelan supaya sensor tidak melewatkan celah stiker pendek (15 mm)
   
    var kepala = P; P = [];
    var B = o.baris.map(function (b) {
      P = []; t('CLS');
      b.isi.forEach(function (g) { P.push(tx.encode('BITMAP ' + g.x + ',0,' + g.w + ',' + g.h + ',0,')); P.push(g.bit); t(''); });
      t('PRINT 1,' + b.kali); return satukan(P);
    });
    return { kepala: satukan(kepala), baris: B };
  }
  function satukan(P) { var n = 0, a; P.forEach(function (x) { n += x.length; }); a = new Uint8Array(n); n = 0; P.forEach(function (x) { a.set(x, n); n += x.length; }); return a; }
  async function kirim(a, pot) {
    for (var i = 0; i < a.length; i += pot) { var s = a.slice(i, i + pot);
      if (saluran.properties.write) await saluran.writeValueWithResponse(s);
      else { await saluran.writeValueWithoutResponse(s); await new Promise(function (ok) { setTimeout(ok, pot > 20 ? 15 : 4); }); } }
  }
  async function cetak(o, info) {
    if (!ada()) throw galat('Browser ini belum bisa mencetak lewat Bluetooth. Pakai Chrome di HP Android, atau Chrome / Edge di laptop. iPhone tidak bisa.');
    if (sibuk) throw galat('Masih mengirim label sebelumnya. Tunggu sampai selesai.');
    sibuk = true; var mulai = 0;
    try {
      info = info || function () { }; info('Menyambungkan ke printer…'); await sambung(o.ganti);
      var d = susun(o), pot = 180;
      // Perintah pembuka belum mencetak apa pun, jadi aman diulang dengan potongan kecil kalau printer menolak yang besar.
      try { await kirim(d.kepala, pot); } catch (e) { pot = 20; await sambung(); await kirim(d.kepala, pot); }
      for (var i = 0; i < d.baris.length; i++) { info('Mengirim ke ' + (alat.name || 'printer') + ': ' + (i + 1) + ' dari ' + d.baris.length + '…'); mulai = i + 1; await kirim(d.baris[i], pot); }
      return alat.name || 'printer';
    } catch (e) {
      if (e.name === 'NotFoundError') throw galat('Belum ada printer yang dipilih.');
      if (e.sendiri) throw e;
      saluran = null;
      throw galat(mulai ? 'Sambungan terputus saat mengirim bagian ' + mulai + ' dari ' + o.baris.length + '. Hitung dulu label yang sudah keluar sebelum mencetak ulang.' : 'Gagal mengirim ke printer (' + e.message + '). Belum ada label yang dicetak.');
    } finally { sibuk = false; }
  }
  // Printer mengukur ulang panjang stiker dan celahnya (TSPL GAPDETECT, satuan titik). Kertas maju beberapa stiker.
  function susunKalibrasi(o) { return new TextEncoder().encode('\r\nSIZE ' + o.lebar + ' mm,' + o.tinggi + ' mm\r\nGAP ' + o.jb + ' mm,0 mm\r\nGAPDETECT ' + Math.round(o.tinggi * 8) + ',' + Math.round(o.jb * 8) + '\r\n'); }
  async function kalibrasi(o, info) {
    if (!ada()) throw galat('Browser ini belum mendukung Bluetooth.');
    if (sibuk) throw galat('Masih mengirim label sebelumnya. Tunggu sampai selesai.');
    sibuk = true;
    try { info('Menyambungkan ke printer…'); await sambung(); await kirim(susunKalibrasi(o), 20); return alat.name || 'printer'; }
    catch (e) { if (e.name === 'NotFoundError') throw galat('Belum ada printer yang dipilih.'); if (e.sendiri) throw e; saluran = null; throw galat('Kalibrasi gagal dikirim (' + e.message + '). Coba lagi.'); }
    finally { sibuk = false; }
  }
  window.LabelBT = { ada: ada, cetak: cetak, kalibrasi: kalibrasi, _kalibrasi: susunKalibrasi, putus: putus, nama: function () { return alat ? alat.name || 'printer' : ''; }, _susun: susun };
})();
