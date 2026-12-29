/* =====================================================================
   KEMAS PAKET (Kantor Packing) - 22 Des 2026, dulu bernama Isi paket
   Scan resi -> daftar barang yang harus masuk paket -> scan label tiap barang (barang_barcode, 4 angka).
   Salah barang / salah warna / kelebihan ditolak dengan bunyi dan warna merah. Lengkap -> tersimpan otomatis.
   23 Des 2026: produk yang jumlahnya lebih dari 1 dihitung dan diketik dulu sebelum selesai (label sama = nomor sama, jadi botol yang discan dua kali
   tidak bisa dibedakan). 10 pcs ke atas cukup scan labelnya sekali lalu dihitung. Aturannya dijaga server (sql/358).
   Data: rpc kp_isi_buka, kp_isi_selesai, kp_isi_catat_salah, kp_isi_hari (sql/349), kp_isi_ulang (sql/358), barang_barcode_daftar (sql/338), kp_foto_barang (sql/394).
   28 Des 2026: barang BENAR -> kotak hijau + foto warnanya. Barang salah -> kotak merah, tulisan saja, tanpa foto (supaya foto tidak pernah dikira cocok).
   ===================================================================== */
(function () {
  var NP = { tiktok: 'Tokopedia', shopee: 'Shopee', kilat: 'Shopee Kilat', lazada: 'Lazada' };
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function fmt(n) { return Math.round(Number(n) || 0).toLocaleString('id-ID'); }
  function jam(ts) { var d = new Date(ts); return isNaN(d) ? '–' : new Date(d.getTime() + 8 * 3600e3).toISOString().slice(11, 16); }
  function $(i) { return document.getElementById(i); }

  var CSS = '.ip-scan{display:flex;gap:10px}.ip-scan input{flex:1;min-width:0;font-size:20px;padding:14px 16px;font-weight:700}' +
    '.ip-h{border-radius:14px;padding:14px 18px;margin-top:12px;border:2px solid #8793a3;background:#eef1f5}.ip-h h4{margin:0 0 4px;font-size:21px;font-weight:800}.ip-h p{margin:0}' +
    '.ip-h.ok{background:#e8f7ee;border-color:#2e9e5b}.ip-h.ok h4{color:#1c7a41}.ip-h.bad{background:#fde8e8;border-color:#d43b3b}.ip-h.bad h4{color:#b01f1f}' +
    '.ip-h.pf{display:flex;gap:18px;align-items:center;flex-wrap:wrap}.ip-h.pf>div:first-child{flex:1;min-width:220px}.ip-f{width:190px;text-align:center}.ip-f img{display:block;width:190px;height:190px;object-fit:contain;background:#fff;border-radius:12px}.ip-f b{display:block;margin-top:6px;font-size:13.5px;line-height:1.35}.ip-f small{display:block;margin-top:4px;color:var(--abu)}' +
    '.ip-l{list-style:none;margin:12px 0 0;padding:0}.ip-l li{display:flex;gap:14px;align-items:center;padding:12px 4px;border-top:1px solid var(--garis)}' +
    '.ip-l .q{font-size:24px;font-weight:800;min-width:82px;text-align:center;white-space:nowrap}.ip-l .i{flex:1;min-width:0}.ip-l .i b{font-size:17px}.ip-l small{display:block;color:var(--abu);overflow-wrap:anywhere}' +
    '.ip-l li.beres{background:#e8f7ee}.ip-l li.beres .q{color:#1c7a41}.ip-t{display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end}.ip-t button{white-space:nowrap}';

  var BANYAK = 10, JEDA = 1000;   // BANYAK: mulai jumlah ini cukup scan sekali + hitung. JEDA: label yang sama terbaca lagi secepat ini dianggap bacaan dobel.
  var A = { ulang: '', akhir: null, el: null, sb: null, peta: null, foto: null, hari: null, paket: null, hitung: {}, salah: 0, info: null, sisa: null, antre: [], sibuk: false, gagalSimpan: false, suara: null };

  function bunyi(jenis) {   // ok: satu bip tinggi; lengkap: dua bip; salah: bunyi rendah panjang
    try {
      A.suara = A.suara || new (window.AudioContext || window.webkitAudioContext)();
      var nada = jenis === 'salah' ? [[240, 0, 0.5]] : jenis === 'lengkap' ? [[1250, 0, 0.09], [1650, 0.12, 0.16]] : [[1250, 0, 0.08]];
      nada.forEach(function (n) {
        var o = A.suara.createOscillator(), g = A.suara.createGain(), t = A.suara.currentTime + n[1];
        o.type = 'square'; o.frequency.value = n[0]; g.gain.value = 0.08; o.connect(g); g.connect(A.suara.destination); o.start(t); o.stop(t + n[2]);
      });
    } catch (e) { }
  }
  function info(jenis, judul, teks, b) { A.ulang = ''; A.info = { j: jenis, h: judul, t: teks || '', b: jenis === 'bad' ? null : b || null }; }
  function fotonya(b) { return b && A.foto ? A.foto[(b.k || '') + '|' + (b.w || '')] || null : null; }
  function alamat(f) { return /shopee/.test(f.f) ? f.f + '_tn' : f.f; }   // _tn = ukuran kecil Shopee
  function siapkanFoto(P) { P.barang.forEach(function (b) { var f = fotonya(b); if (f) { var i = new Image(); i.referrerPolicy = 'no-referrer'; i.src = alamat(f); } }); }
  function kotakFoto(b) {
    if (!b || !A.foto) return ''; var f = fotonya(b);
    var ket = [b.nama || b.n, b.v].filter(Boolean).join(' · ');   // nama lengkap: foto beda ukuran sering mirip
    return '<div class="ip-f">' + (f && !f.x ? '<img src="' + esc(alamat(f)) + '" alt="Foto ' + esc(nama(b)) + '" referrerpolicy="no-referrer" width="190" height="190">' + (f.u ? '<small>Foto ini sama untuk ukuran lain. Cek ukurannya di label.</small>' : '') : '<small>Belum ada foto barang ini. Bisa diupload di Produk &amp; harga › Foto barang.</small>') + (ket ? '<b>' + esc(ket.length > 90 ? ket.slice(0, 88) + '…' : ket) + '</b>' : '') + '</div>';
  }
  function fokus() { var i = $('ipKode'); if (i) try { i.focus(); } catch (e) { } }
  function nama(b) { return (b.k ? b.k + (b.w ? ' ' + b.w : '') : b.n) || 'Barang'; }
  function ada(b) { var h = A.hitung[b.id]; return h ? h.s + h.m : 0; }
  function insPaket(P) { return P.pesanan.map(function (x) { return KpSisa.instan(x.platform, x.no); }).filter(Boolean)[0] || null; }
  function beres(b) { return b.q >= BANYAK ? ada(b) >= 1 : ada(b) === b.q; }   // bagian scan sudah cukup
  function scanBeres() { return !!A.paket && A.paket.barang.every(beres); }
  function perluHitung() { return scanBeres() ? A.paket.barang.filter(function (b) { return b.q > 1 && (A.hitung[b.id] || {}).h !== b.q; }) : []; }
  function lengkap() { return scanBeres() && !perluHitung().length; }

  async function rpc(n, a) { try { return await A.sb.rpc(n, a); } catch (e) { return { error: { message: 'Internet terputus.' } }; } }
  async function muat() {
    rpc('kp_foto_barang').then(function (z) { if (!z.error) A.foto = z.data || {}; });   // foto gagal dimuat tidak menghalangi scan
    var r = await Promise.all([A.peta ? null : rpc('barang_barcode_daftar'), rpc('kp_isi_hari'), rpc('kp_cek_daftar')]);
    if (!r[2].error) { A.sisa = r[2].data; KpSisa.ingat(A.sisa); }
    if (r[0] && !r[0].error) { A.peta = {}; (r[0].data || []).forEach(function (x) { A.peta[x.bc] = x; }); }
    if (r[1].error) { if (!A.hari) info('bad', 'Data gagal dimuat', r[1].error.message); } else A.hari = r[1].data;
    gambar();
  }

  // Aturan 22 Des 2026: resi belum dikenali -> langsung dicari ke marketplace, paket terbuka sendiri begitu ketemu (paling lama 45 detik).
  function tunggu(ms) { return new Promise(function (x) { setTimeout(x, ms); }); }
  async function cariLangsung(kode, r) {
    A.batal = false; var mulai = Date.now(), minta = 0, lama = 0;
    while (lama < 45 && !A.batal) {
      info('', 'Resi baru, sedang dicari ke marketplace… ' + lama + ' detik', kode + ' · paket terbuka sendiri begitu ketemu, tidak perlu scan ulang.'); A.cari = true; gambar();
      if (lama >= minta) { rpc('kp_resi_cari'); minta = lama + 17; }
      await tunggu(3000);
      var z = await rpc('kp_isi_buka', { p_kode: kode }); if (!z.error) { r = z; if (z.data.hasil !== 'tidak_ada') break; }
      lama = Math.round((Date.now() - mulai) / 1000);
    }
    A.cari = false; return r;
  }
  function segar() {
    Promise.all([rpc('kp_isi_hari'), rpc('kp_cek_daftar')]).then(function (z) { if (!z[0].error) A.hari = z[0].data; if (!z[1].error) { A.sisa = z[1].data; KpSisa.ingat(A.sisa); } gambar(); });
  }
  async function bukaResi(kode) {
    var r = await rpc('kp_isi_buka', { p_kode: kode });
    if (!r.error && r.data.hasil === 'tidak_ada') r = await cariLangsung(kode, r);
    if (r.error) { info('bad', 'Resi gagal dibuka, scan ulang', r.error.message); return bunyi('salah'); }
    var d = r.data, p = (d.pesanan || [])[0] || {};
    if (d.hasil === 'ok') {
      A.paket = d; A.paket.pesanan = d.pesanan.filter(function (x) { return x.tahap !== 'batal'; }); A.hitung = {}; A.salah = 0; A.gagalSimpan = false; A.akhir = null; A.fb = null; siapkanFoto(A.paket);
      if (!insPaket(A.paket)) { var s2 = await rpc('kp_cek_daftar'); if (!s2.error) { A.sisa = s2.data; KpSisa.ingat(A.sisa); } }
      info('', 'Sekarang scan barangnya', 'Scan label tiap barang yang dimasukkan ke paket.'); return bunyi('ok');
    }
    if (d.hasil === 'batal') info('bad', 'PESANAN DIBATALKAN, jangan dikirim', (NP[p.platform] || '') + ' · pesanan ' + p.no);
    else if (d.hasil === 'sudah') { info('', 'Isi paket ini sudah pernah dicek', 'Pukul ' + jam(p.cek) + (p.cek_oleh ? ' oleh ' + p.cek_oleh : '') + '. Kalau isinya perlu dicek lagi, tekan tombol di bawah.'), A.ulang = kode; }
    else if (d.hasil === 'resi_lama') info('bad', 'RESI LAMA, cetak ulang dulu', 'Resi pesanan ' + d.no + ' sudah diganti ' + (NP[d.platform] || 'Shopee') + '. Buka Pesanan & resi, cetak ulang resinya, tempel, lalu scan resi yang baru.');
    else if (d.hasil === 'tidak_ada') info('bad', 'Resi tidak ditemukan', d.kode + (A.batal ? ' belum selesai dicari.' : ' sudah dicari langsung ke Shopee, Tokopedia, dan Lazada toko Official, tapi tidak ada. Kemungkinan paket lama atau dari toko lain.'));
    else info('bad', 'Kode tidak dikenali', kode + ' bukan resi atau nomor pesanan.');
    bunyi('salah');
  }

  function catatSalah(jenis, kode) { A.salah++; rpc('kp_isi_catat_salah', { p_resi: A.paket.kode, p_jenis: jenis, p_barcode: kode }); bunyi('salah'); }
  async function scanBarang(kode) {
    var P = A.paket, x = (A.peta || {})[kode];
    var b = P.barang.filter(function (y) { return y.bc === kode; })[0];
    if (!b) {
      var sama = x && P.barang.filter(function (y) { return y.k === x.k; })[0];
      if (!x) info('bad', 'Label tidak dikenal', 'Nomor ' + kode + ' tidak ada di daftar label.');
      else if (sama) info('bad', 'SALAH WARNA', 'Yang discan ' + nama({ k: x.k, w: x.w }) + ', yang dipesan ' + P.barang.filter(function (y) { return y.k === x.k; }).map(nama).join(', ') + '.');
      else info('bad', 'SALAH BARANG', nama({ k: x.k, w: x.w }) + ' (' + x.n + ') tidak ada di pesanan ini.');
      return catatSalah('salah', kode);
    }
    if (b.q >= BANYAK && ada(b)) { info('ok', nama(b) + ' benar', scanBeres() ? 'Sekarang hitung dan ketik jumlahnya.' : 'Tidak perlu discan satu per satu, nanti dihitung.', b); return bunyi('ok'); }
    if (ada(b) >= b.q) { info('bad', 'KELEBIHAN', nama(b) + (scanBeres() ? ' sudah cukup' : ' cukup ' + fmt(b.q)) + '. Keluarkan yang barusan.'); return catatSalah('lebih', kode); }
    tambah(b, 's', 1); await cekLengkap();
  }
  function tambah(b, jenis, n) {
    var h = A.hitung[b.id] = A.hitung[b.id] || { s: 0, m: 0 }; h[jenis] += n;
    var juml = b.q >= BANYAK ? 'Masukkan ' + fmt(b.q) + ' pcs, nanti jumlahnya dihitung.' : fmt(ada(b)) + ' dari ' + fmt(b.q); A.fb = b;
    if (jenis === 'm') info('', nama(b) + ' dicatat tanpa scan', juml + '. ' + (fotonya(b) && !fotonya(b).x ? 'Cocokkan barangnya dengan foto ini.' : 'Baca lagi nama dan ukurannya di kemasan.'), b); else info('ok', nama(b) + ' benar', juml, b);
    bunyi('ok');
    if (perluHitung().length) info(jenis === 'm' ? '' : 'ok', nama(b) + (jenis === 'm' ? ' dicatat tanpa scan' : ' benar') + '. Sekarang hitung isi paketnya', 'Hitung barang yang benar-benar ada di paket, lalu ketik jumlahnya di bawah.', b);
  }
  async function cekLengkap() {
    if (!lengkap()) return;
    var P = A.paket, r = await rpc('kp_isi_selesai', { p_kode: P.kode, p_hitung: A.hitung, p_salah: A.salah });
    if (r.error) { A.gagalSimpan = true; info('bad', 'Isi sudah lengkap, tapi belum tersimpan', r.error.message + ' Tekan "Simpan ulang".'); return bunyi('salah'); }
    var h = r.data.hasil;
    if (h === 'ok' || h === 'sudah') { var it = insPaket(P); A.paket = null; info('ok', it ? 'PAKET INSTAN LENGKAP, taruh di tempat instan' : 'PAKET LENGKAP, taruh di tumpukan kirim', (it ? KpSisa.namaIns(it) + ' · ' : '') + (NP[P.pesanan[0].platform] || '') + ' · ' + P.kode + ' · ' + fmt(r.data.jumlah) + ' barang. Scan resi berikutnya.', A.fb); bunyi('lengkap'); segar(); return; }
    if (h === 'batal') { A.paket = null; info('bad', 'PESANAN DIBATALKAN, jangan dikirim', P.kode); }
    else { A.gagalSimpan = true; info('bad', 'Belum tersimpan', r.data.pesan || 'Coba simpan ulang.'); }
    bunyi('salah');
  }

  // Hitungan tangan: angka yang benar tidak ditampilkan. Angka 4 digit = label yang discan ke kotak ini, bukan hitungan.
  async function simpanHitung() {
    if (A.sibuk || !A.paket) return; A.sibuk = true;
    var L = perluHitung(), salah = [], kosong = false, label = '';
    L.forEach(function (b) {
      var i = document.querySelector('[data-ip-h="' + b.id + '"]'), v = i ? i.value.trim() : '';
      if (/^\d{4,}$/.test(v)) label = v.slice(-4); else if (!/^\d+$/.test(v)) kosong = true; else if (+v === b.q) A.hitung[b.id].h = b.q; else salah.push(b);
    });
    if (salah.length) { info('bad', 'HITUNGAN BELUM COCOK', salah.map(nama).join(', ') + '. Keluarkan isinya, hitung lagi, lalu ketik jumlahnya.'); salah.forEach(function (b) { catatSalah('hitung', b.bc || ''); }); }
    else if (label) await scanBarang(label);
    else if (kosong) { info('', 'Masih ada yang belum dihitung', 'Ketik jumlah tiap barang di bawah.'); }
    else await cekLengkap();
    A.sibuk = false; gambar(); fokusHitung(); scan();
  }
  function fokusHitung() { var i = document.querySelector('[data-ip-h]'); if (i) try { i.focus(); } catch (e) { } else fokus(); }

  async function proses(kode, w) {
    var label = /^\d{4}$/.test(kode);
    if (!A.paket) {
      if (label) { info('bad', 'Scan resinya dulu', 'Yang discan label barang' + (A.peta && A.peta[kode] ? ' ' + nama(A.peta[kode]) : '') + '.'); return bunyi('salah'); }
      return bukaResi(kode);
    }
    if (label) {
      // Scanner kadang membaca label yang sama dua kali sekaligus.
      if (A.akhir && A.akhir.k === kode && w - A.akhir.t < JEDA) { A.akhir.t = w; info('', 'Label terbaca dua kali, dihitung satu', 'Kalau memang barang berikutnya, scan lagi.'); return; }
      A.akhir = { k: kode, t: w }; return scanBarang(kode);
    }
    if (kode.toUpperCase() === A.paket.kode) { info('', 'Resi ini sedang dikerjakan', 'Lanjutkan scan barangnya.'); return; }
    info('bad', 'Paket ini belum lengkap', 'Lengkapi dulu, atau tekan "Tinggalkan paket ini" sebelum scan resi lain.'); bunyi('salah');
  }
  async function scan(kode) {
    if (kode) A.antre.push({ k: kode, w: Date.now() });
    if (A.sibuk) return;
    A.sibuk = true;
    var h0 = perluHitung().length; while (A.antre.length) { var x = A.antre.shift(); await proses(x.k, x.w); gambar(); }
    A.sibuk = false; if (!h0 && perluHitung().length) fokusHitung();
  }

  function kotakHitung(H) {
    return '<div style="border-top:1px solid var(--garis);margin-top:10px;padding-top:6px"><p style="margin:6px 0 4px;font-weight:700">Berapa yang benar-benar ada di dalam paket?</p>' + H.map(function (b) {
      return '<label style="display:flex;gap:14px;align-items:center;padding:10px 0;border-top:1px solid var(--garis)"><span style="flex:1;min-width:0"><b style="font-size:18px">' + esc(nama(b)) + '</b><small style="display:block;color:var(--abu)">' + esc(b.nama || b.n) + (b.v ? ' · di toko: ' + esc(b.v) : '') + '</small></span><input class="isian" type="text" inputmode="numeric" autocomplete="off" data-ip-h="' + esc(b.id) + '" style="width:110px;margin:0;font-size:24px;font-weight:800;text-align:center" placeholder="…"></label>';
    }).join('') + '<button type="button" class="tbl pri" id="ipHitung" style="margin-top:6px">Selesai hitung</button></div>';
  }
  function isiPaket() {
    var P = A.paket; if (!P) return '';
    var tot = 0, su = 0, H = perluHitung(); P.barang.forEach(function (b) { tot += b.q; su += Math.min(ada(b), b.q); });
    var it = insPaket(P);
    return '<div class="cd"' + (it ? ' style="border:2px solid #d97706"' : '') + '>' + (it ? '<div style="background:#fff4e0;color:#8a4b00;border-radius:10px;padding:10px 14px;margin-bottom:10px;font-weight:800;font-size:18px">' + esc(KpSisa.namaIns(it)) + '<span style="display:block;font-weight:600;font-size:14px">Diambil ojek online di lokasi. Jangan dicampur dengan paket kurir biasa.</span></div>' : '') + '<div class="kpl"><h3>' + KpSisa.titik(P.pesanan[0].platform) + esc(P.pesanan.map(function (p) { return (NP[p.platform] || p.platform) + ' · ' + p.no; }).join(', ')) + '</h3><span class="sb">resi ' + esc(P.pesanan[0].resi || '–') + ' ' + (H.length ? '' : '· ' + (P.barang.some(function (b) { return b.q >= BANYAK; }) ? fmt(tot) : fmt(su) + ' dari ' + fmt(tot)) + ' barang') + '</span></div>' +
      (H.length ? kotakHitung(H) : '<ul class="ip-l">' + P.barang.map(function (b) {
        var a = ada(b), ok = beres(b), byk = b.q >= BANYAK;
        return '<li' + (ok ? ' class="beres"' : '') + '><span class="q">' + (byk ? fmt(b.q) + ' pcs' : fmt(a) + ' / ' + fmt(b.q)) + '</span><span class="i"><b>' + esc(nama(b)) + '</b><small>' + esc(b.nama || b.n) + (b.v ? ' · di toko: ' + esc(b.v) : '') + '</small>' + (byk ? '<small>' + (b.bc ? 'Scan labelnya sekali saja, lalu hitung.' : 'Belum punya label, tekan tombol lalu hitung.') + '</small>' : b.q > 1 ? '<small>Scan satu per satu, lalu hitung.</small>' : '') + (b.bc || byk ? '' : '<small>Belum punya label, tandai dengan tombol.</small>') + '</span>' +
          '<span class="ip-t">' + (ok ? '<b>' + (b.q > 1 ? 'Nanti dihitung' : 'Lengkap') + '</b>' : '<button type="button" class="tbl" data-ip-m="' + esc(b.id) + '">' + (byk ? 'Tidak bisa discan' : '+1 tanpa scan') + '</button>') + '</span></li>';
      }).join('') + '</ul>') + '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px">' + (A.gagalSimpan ? '<button type="button" class="tbl pri" id="ipSimpan">Simpan ulang</button>' : '') + '<button type="button" class="tbl" id="ipTinggal">Tinggalkan paket ini</button></div></div>';
  }
  function ringkas() {
    var H = A.hari; if (!H || A.paket) return '';
    return (A.sisa ? KpSisa.kotak(A.sisa) : '') + '<p class="sb" style="margin:0 0 12px">Hari ini: ' + fmt(H.paket) + ' paket lengkap (' + fmt(H.pcs) + ' barang), ' + fmt(H.salah) + ' salah scan, ' + fmt(H.manual) + ' barang tanpa scan.</p>' +
      (A.sisa ? '<div class="cd"><div class="kpl"><h3>Belum discan</h3></div>' + KpSisa.daftar(A.sisa) + '</div>' : '') +
      (H.daftar.length ? '<div class="cd"><div class="kpl"><h3>Paket yang sudah dicek</h3></div><div style="max-height:420px;overflow:auto"><table class="tabel"><tbody>' + H.daftar.map(function (x) {
        return '<tr><td><b>' + esc(x.resi || x.no) + '</b> <span class="label abu">' + esc(NP[x.p] || x.p) + '</span></td><td>' + jam(x.w) + (x.oleh ? ' · ' + esc(x.oleh) : '') + '</td><td class="r">' + fmt(x.n) + ' barang' + (x.m ? ', ' + fmt(x.m) + ' tanpa scan' : '') + '</td></tr>'; }).join('') + '</tbody></table></div></div>' : '');
  }
  function gambar() {
    if (!A.el) return;
    if (!$('ipCss')) { var st = document.createElement('style'); st.id = 'ipCss'; st.textContent = CSS; document.head.appendChild(st); }
    if (!$('ipKode')) {
      A.el.innerHTML = '<div class="cd"><div class="ip-scan"><input class="isian" id="ipKode" data-scan type="text" autocomplete="off" spellcheck="false" aria-label="Scan resi atau label barang"><button type="button" class="tbl pri" id="ipCatat">Catat</button></div><div id="ipInfo" aria-live="assertive"></div></div><div id="ipPaket"></div><div id="ipHari"></div>';
      var kirim = function () { var i = $('ipKode'), v = i.value.trim(); i.value = ''; fokus(); if (v) scan(v); };
      $('ipKode').onkeydown = function (e) { if (e.key === 'Enter') { e.preventDefault(); kirim(); } }; $('ipCatat').onclick = kirim;
    }
    $('ipKode').placeholder = A.paket ? 'Scan label barang' : 'Scan resi paket';
    $('ipInfo').innerHTML = A.info ? '<div class="ip-h ' + A.info.j + (A.info.b && A.foto ? ' pf' : '') + '"><div><h4>' + esc(A.info.h) + '</h4><p>' + esc(A.info.t) + '</p>' + (!A.paket && !A.cari && A.sisa ? '<p style="margin-top:6px;font-weight:700">' + esc(KpSisa.kalimat(A.sisa)) + '</p>' : '') + (A.ulang && !A.paket ? '<button type="button" class="tbl" id="ipUlang" style="margin-top:8px">Cek ulang paket ini</button>' : '') + (A.cari ? '<button type="button" class="tbl" id="ipBatalCari" style="margin-top:8px">Berhenti mencari</button>' : '') + '</div>' + kotakFoto(A.info.b) + '</div>' : '';
    var im = $('ipInfo').querySelector('.ip-f img'); if (im) im.onerror = function () { var f = fotonya(A.info && A.info.b); if (f) f.x = 1; this.parentNode.innerHTML = '<small>Fotonya tidak bisa dimuat.</small>'; };
    if ($('ipBatalCari')) $('ipBatalCari').onclick = function () { A.batal = true; this.disabled = true; fokus(); };
    $('ipPaket').innerHTML = isiPaket(); $('ipHari').innerHTML = ringkas(); KpSisa.pasang($('ipHari'), function () { gambar(); fokus(); });
    var tanpa = function (id) { return async function () {
      if (A.sibuk || !A.paket) return; A.sibuk = true;
      var b = A.paket.barang.filter(function (x) { return x.id === id; })[0], sisa = b ? b.q - ada(b) : 0;
      if (sisa > 0) { tambah(b, 'm', 1); gambar(); await cekLengkap(); }
      A.sibuk = false; gambar(); fokusHitung(); scan();
    }; };
    A.el.querySelectorAll('[data-ip-m]').forEach(function (t) { t.onclick = tanpa(t.getAttribute('data-ip-m')); });
    if ($('ipHitung')) $('ipHitung').onclick = simpanHitung;
    var K = A.el.querySelectorAll('[data-ip-h]'); K.forEach(function (i, n) { i.onkeydown = function (e) { if (e.key !== 'Enter') return; e.preventDefault(); if (K[n + 1] && i.value.trim() && !/^\d{4,}$/.test(i.value.trim())) K[n + 1].focus(); else simpanHitung(); }; });
    if ($('ipUlang')) $('ipUlang').onclick = async function () { if (A.sibuk) return; A.sibuk = true; this.disabled = true; var k = A.ulang, r = await rpc('kp_isi_ulang', { p_kode: k }); if (r.error || !r.data.ok) { info('bad', 'Tidak bisa dicek ulang', r.error ? r.error.message : r.data.pesan); bunyi('salah'); } else { await bukaResi(k); segar(); } A.sibuk = false; gambar(); fokus(); scan(); };
    if ($('ipTinggal')) $('ipTinggal').onclick = function () { if (A.sibuk) return; A.paket = null; A.hitung = {}; info('', 'Paket ditinggalkan, belum tercatat', 'Scan resi berikutnya.'); gambar(); fokus(); };
    if ($('ipSimpan')) $('ipSimpan').onclick = async function () { if (A.sibuk) return; A.sibuk = true; this.disabled = true; A.gagalSimpan = false; await cekLengkap(); A.sibuk = false; gambar(); fokus(); };
  }

  // Kursor hilang dari kotak scan: ketikan scanner tetap diarahkan ke kotak scan.
  document.addEventListener('keydown', function (e) {
    var i = $('ipKode'); if (!i || i.offsetParent === null || e.ctrlKey || e.altKey || e.metaKey || e.key.length !== 1 || e.key === ' ') return;
    if (e.target && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
    (document.querySelector('[data-ip-h]') || i).focus();
  }, true);

  window.IsiPaket = { gambar: function (el, sb) { A.el = el; A.sb = sb; if (!$('ipKode')) el.innerHTML = '<div class="ksg">Memuat kemas paket…</div>'; muat().then(fokus); }, _A: A };
})();
