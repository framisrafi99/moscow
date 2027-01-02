/* =====================================================================
   LABEL BARCODE (Master Data › Label barcode, dan aplikasi staf produksi › Label barcode) - 22 Des 2026
   Barang belum punya barcode di kemasan. Tiap kode barang + warna mendapat nomor barcode 4 angka (tabel barang_barcode,
   sql/338) yang tetap dan tidak dipakai ulang. Halaman ini mencetak labelnya di printer termal (Code 128).
   Butuh: jsbarcode128.js. Data: rpc barang_barcode_daftar().
   ===================================================================== */
(function () {
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function simpan(k, v) { try { localStorage.setItem(k, v); } catch (e) { } }
  function ambil(k, d) { try { var v = localStorage.getItem(k); return v == null ? d : v; } catch (e) { return d; } }

  // 29 Des 2026: setelan DIKUNCI. Angkanya diukur dari 5 hasil cetak di komputer packing (XP-420B, kertas driver '86x94' yang lebar aslinya
  // sekitar 90 mm, stiker 20 x 10 mm, 4 kolom berjarak 2 mm) dan sudah dipakai mencetak. Setelan lama yang tersimpan di browser tidak dibaca lagi.
  // Hanya akun manajemen yang bisa membuka kunci, dan ubahannya hilang saat halaman dibuka ulang. Ganti stiker/printer = ubah angka TETAP di sini.
  // 2 Jan 2027: dua stiker. 33 x 15 mm, 3 kolom = kertas baru (bawaan); jarak kolom 3 mm diperkirakan dari foto rol, BELUM diukur dari hasil cetak.
  // Yang diingat browser hanya pilihan stikernya (tiap komputer bisa memasang rol berbeda), bukan angkanya.
  var STIKER = {
    // bt = geseran (mm) khusus cetak Bluetooth, diukur dari foto hasil cetak Panda PRJ-1015DL 2 Jan 2027 (32 label).
    '33x15': { kertas: '107x117', uji: true, bt: { gx: -1.5, gy: -0.75 }, v: { lebar: 33, tinggi: 15, kolom: 3, jarak: 3, jb: 2, tepi: 1, gx: 0, gy: 0.65, tx: 0, ty: 0, bx: 0, by: 0 } },
    '20x10': { kertas: '86x94', openlabel: true, v: { lebar: 20, tinggi: 10, kolom: 4, jarak: 2, jb: 2, tepi: 1.5, gx: 2.1, gy: 0.65, tx: 0, ty: 0, bx: 0, by: 0 } }
  }, stiker, TETAP, KERTAS;
  function pakaiStiker(k) { stiker = STIKER[k] ? k : '33x15'; TETAP = STIKER[stiker].v; KERTAS = STIKER[stiker].kertas; }
  pakaiStiker(ambil('lbStiker', '33x15'));
  var A = { el: null, sb: null, data: null, cari: '', kat: '', pilih: {}, kunci: true };
  function kunciUlang() { Object.keys(TETAP).forEach(function (k) { A[k] = TETAP[k]; }); A.kunci = true; }
  kunciUlang();
  // 28 Des 2026: panel Atur posisi. Geseran tambahan untuk tulisan (tx, ty) dan barcode (bx, by) sendiri-sendiri, di atas geseran semua (gx, gy).
  var POS = { semua: ['gx', 'gy'], tulisan: ['tx', 'ty'], barcode: ['bx', 'by'] }, GESERAN = ['gx', 'gy', 'tx', 'ty', 'bx', 'by'];
  A.jml = Math.max(1, Math.min(500, Math.floor(Number(ambil('lbJml', 1))) || 1));
  A.fotoSatu = ambil('lbFotoSatu', '1') === '1'; A.bagian = 'semua'; A.langkah = Number(ambil('lbLangkah', 0.5)) || 0.5;

  async function muat() {
    var r = await A.sb.rpc('barang_barcode_daftar');
    if (r.error) { A.el.innerHTML = '<div class="msg bad">Data gagal dimuat: ' + esc(r.error.message) + '</div>'; return; }
    A.data = r.data || []; gambar();
  }
  function tulisan(x) { var d = duaBaris(x); return d ? d.join(' · ') : x.k + (x.w ? ' ' + x.w : ''); }
  function tampil() {
    var q = A.cari.trim().toLowerCase();
    return A.data.filter(function (x) { return (!A.kat || x.kat === A.kat) && (!q || (x.k + ' ' + x.n + ' ' + x.w + ' ' + x.bc + ' ' + tulisan(x)).toLowerCase().indexOf(q) > -1); });
  }
  function jumlahLabel() { var n = 0; Object.keys(A.pilih).forEach(function (k) { n += A.pilih[k]; }); return n; }

  function tabel() {
    var B = tampil();
    if (!B.length) return '<div class="ksg">Tidak ada barang untuk pilihan ini.</div>';
    return '<div class="gulir" style="max-height:520px;overflow:auto"><table class="tabel"><thead><tr><th>Barang</th><th>Warna</th><th>Tulisan di label</th><th>No. barcode</th><th class="r">Jumlah label</th><th>OpenLabel+</th></tr></thead><tbody>' +
      B.map(function (x) {
        return '<tr><td><b>' + esc(x.k) + '</b> ' + esc(x.n) + '</td><td>' + (x.w ? esc(x.w) + (x.off ? ' <small>(nonaktif)</small>' : '') : '–') + '</td><td>' + esc(tulisan(x)) + '</td><td>' + esc(x.bc) + '</td>' +
          '<td class="r"><input class="isian" type="number" min="0" max="500" step="1" inputmode="numeric" data-lb="' + esc(x.bc) + '" value="' + (A.pilih[x.bc] || '') + '" placeholder="0" style="width:84px;text-align:right" aria-label="Jumlah label ' + esc(x.k + ' ' + x.w) + '"></td><td><button type="button" class="tbl" data-foto="' + esc(x.bc) + '" aria-label="Unduh foto label ' + esc(tulisan(x)) + '">Foto</button></td></tr>';
      }).join('') + '</tbody></table></div>';
  }
  function pasangTabel() {
    A.el.querySelectorAll('[data-foto]').forEach(function (b) { b.onclick = function () { b.disabled = true; unduhFoto(b.getAttribute('data-foto')).catch(function (e) { alertTeks(e.message); }).then(function () { setTimeout(function () { b.disabled = false; }, 800); }); }; });
    A.el.querySelectorAll('[data-lb]').forEach(function (i) {
      i.oninput = function () {
        var n = Math.max(0, Math.min(500, Math.floor(Number(i.value) || 0))), k = i.getAttribute('data-lb');
        if (n) A.pilih[k] = n; else delete A.pilih[k];
        ringkas();
      };
    });
  }
  function ringkas() {
    if (A.contohBc !== barangContoh()) { A.contohBc = barangContoh(); contoh(); }
    var n = jumlahLabel(), b = document.getElementById('lbCetak');
    if (b) { b.disabled = !n; b.textContent = n ? 'Cetak ' + n + ' label' : 'Cetak label'; }
    var bt = document.getElementById('lbBt'); if (bt && !A.btJalan) { bt.disabled = !n; bt.textContent = n ? 'Cetak ' + n + ' label lewat Bluetooth' : 'Cetak lewat Bluetooth'; }
    var f = document.getElementById('lbBerkas'); if (f && !A.buat) { f.disabled = !n; f.textContent = n ? 'Simpan ' + n + ' label jadi 1 file' : 'Simpan 1 file'; }
    var ol = document.getElementById('lbKirimOl'); if (ol) { ol.disabled = !n; ol.textContent = n ? 'Kirim ' + n + ' label ke OpenLabel+' : 'Kirim ke OpenLabel+'; }
    var q = document.getElementById('lbSisa'), per = barisHal() * A.kolom; if (q) q.textContent = n ? Math.ceil(n / per) + ' lembar' + (n % per ? '. Lembar terakhir tidak penuh, ' + (per - n % per) + ' stiker lewat kosong. Tambah ' + (per - n % per) + ' label supaya tidak terbuang.' : ', semua stiker terpakai.') : '';
    var t = document.getElementById('lbSatu'); if (t) t.textContent = 'Isi ' + A.jml + ' untuk ' + tampil().length + ' barang yang tampil';
  }

  function gambar() {
    if (!document.getElementById('lbCss')) { var st = document.createElement('style'); st.id = 'lbCss';
      st.textContent = '.lb-atur{display:flex;flex-wrap:wrap;gap:10px;align-items:flex-end}.lb-atur label{font-size:12.5px;font-weight:600;display:flex;flex-direction:column;gap:4px}.lb-atur .isian{width:auto;min-width:120px;margin:0}';
      st.textContent += '.lb-pos{border:1px solid var(--garis,#d9e0ea);border-radius:12px;padding:12px;margin:12px 0}.lb-pos h4{margin:0 0 4px;font-size:15px}.lb-pos .isi{display:flex;flex-wrap:wrap;gap:16px;align-items:center;margin-top:10px}' +
        '.lb-pos iframe{border:0;border-radius:8px;background:#dfe5ec;display:block;max-width:100%}.lb-pil{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:8px}.lb-pil .tbl[aria-pressed="true"]{background:#0C1F40;border-color:#0C1F40;color:#fff}' +
        '.lb-arah{display:grid;grid-template-columns:repeat(3,56px);grid-auto-rows:48px;gap:6px}.lb-arah .tbl{padding:0;font-size:20px;min-width:0;justify-content:center;text-align:center}';
      document.head.appendChild(st); }
    var kat = []; A.data.forEach(function (x) { if (x.kat && kat.indexOf(x.kat) === -1) kat.push(x.kat); });
    var h = '<div id="lbPesan"></div><div class="cd"><div class="kpl"><h3>Label barcode</h3><span class="sb">' + A.data.length + ' label (per barang dan warna)</span></div>' +
      '<p class="sb" style="margin:0 0 10px">Tiap barang dan warna punya nomor barcode sendiri yang tidak berubah. Isi jumlah label yang mau dicetak, lalu tekan Cetak. Untuk disimpan dan dicetak nanti, tekan Simpan 1 file. ' +
      'Di jendela cetak: Paper size "' + KERTAS + '", Layout "Portrait", Margins "None", Scale 100, Headers and footers tidak dicentang.</p>' +
      '<div style="font-size:12.5px;font-weight:600;margin:0 0 4px">Stiker yang terpasang di printer</div><div class="lb-pil" role="group" aria-label="Stiker yang terpasang di printer" style="margin-bottom:12px">' + Object.keys(STIKER).map(function (k) { var v = STIKER[k].v; return '<button type="button" class="tbl" data-stiker="' + k + '" aria-pressed="' + (k === stiker) + '">' + v.lebar + ' × ' + v.tinggi + ' mm, ' + v.kolom + ' kolom</button>'; }).join('') + '</div>' +
      '<div class="lb-atur">' + (A.kunci ? '' : '<label>Lebar label (mm)<input class="isian" type="number" id="lbLebar" min="15" max="110" step="0.5" value="' + A.lebar + '" style="width:90px"></label>' +
      '<label>Tinggi label (mm)<input class="isian" type="number" id="lbTinggi" min="8" max="110" step="0.5" value="' + A.tinggi + '" style="width:90px"></label>' +
      '<label>Label per baris<input class="isian" type="number" id="lbKolom" min="1" max="6" value="' + A.kolom + '" style="width:90px"></label>' +
      '<label>Jarak antar label (mm)<input class="isian" type="number" id="lbJarak" min="0" max="10" step="0.05" value="' + A.jarak + '" style="width:90px"></label>' +
      '<label>Jarak antar baris (mm)<input class="isian" type="number" id="lbJarakBaris" min="0" max="10" step="0.1" value="' + A.jb + '" style="width:90px"></label>' +
      '<label>Tepi kiri &amp; kanan (mm)<input class="isian" type="number" id="lbTepi" min="0" max="10" step="0.5" value="' + A.tepi + '" style="width:90px"></label>') +
      '<label>Kategori<select class="isian" id="lbKat"><option value="">Semua</option>' + kat.map(function (k) { return '<option' + (k === A.kat ? ' selected' : '') + '>' + esc(k) + '</option>'; }).join('') + '</select></label>' +
      '<label>Cari<input class="isian" type="search" id="lbCari" placeholder="Kode, nama, warna" value="' + esc(A.cari) + '"></label></div>' +
      '<p class="sb" id="lbKertas" style="margin:8px 0 0"></p>' + (A.kunci ? panelKunci() : '<div class="msg w" style="margin-top:10px">Kunci sedang dibuka. Perubahan hanya berlaku sampai halaman ini ditutup atau dikunci lagi. <button type="button" class="tbl" id="lbKunciLagi">Kunci lagi</button></div>' + panelPosisi()) +
      '<div class="lb-atur" style="margin:12px 0"><label>Jumlah tiap barang<input class="isian" type="number" id="lbJml" min="1" max="500" step="1" inputmode="numeric" value="' + A.jml + '" style="width:110px;min-width:0"></label>' +
      '<button type="button" class="tbl" id="lbSatu"></button><button type="button" class="tbl" id="lbKosong">Kosongkan</button></div>' +
      '<div style="display:flex;gap:8px;flex-wrap:wrap;margin:0 0 12px"><button type="button" class="tbl pri" id="lbCetak" disabled>Cetak label</button>' + (STIKER[stiker].openlabel ? '<button type="button" class="tbl" id="lbKirimOl" disabled>Kirim ke OpenLabel+</button>' : '') + '<button type="button" class="tbl" id="lbBerkas" disabled>Simpan 1 file</button></div>' + panelBt() + '<p class="sb" id="lbSisa" style="margin:0 0 12px"></p><div id="lbHasil"></div>' +
      '<details class="lb-pos" id="lbOl"' + (A.bukaOl ? ' open' : '') + '><summary style="cursor:pointer;font-weight:700">Cetak lewat OpenLabel+</summary>' +
      '<p class="sb" style="margin:8px 0 10px">Tekan <b>Foto</b> di baris barang pada tabel bawah. Foto labelnya terunduh, lengkap dengan tulisan dan barcode. Buka foto itu di OpenLabel+ dan cetak. Berapa banyak yang dicetak diisi di OpenLabel+.</p>' +
      '<div class="lb-atur"><label>Isi satu foto<select class="isian" id="lbFotoIsi" style="max-width:100%"></select></label><button type="button" class="tbl" id="lbFotoBanyak" style="white-space:normal;max-width:100%">Unduh foto semua barang yang jumlahnya diisi</button></div>' +
      '<p class="sb" id="lbFotoUk" style="margin:8px 0 0"></p><div id="lbFotoLihat"></div></details>' +
      '<div id="lbTabel">' + tabel() + '</div></div>';
    A.el.innerHTML = h;
    var ulang = function () { document.getElementById('lbTabel').innerHTML = tabel(); pasangTabel(); ringkas(); };
    pasangTabel(); ringkas();
    A.el.querySelectorAll('[data-stiker]').forEach(function (b) { b.onclick = function () { var k = b.getAttribute('data-stiker'); if (k === stiker) return; pakaiStiker(k); simpan('lbStiker', k); kunciUlang(); gambar(); }; });
    document.getElementById('lbCari').oninput = function () { A.cari = this.value; ulang(); };
    document.getElementById('lbKat').onchange = function () { A.kat = this.value; ulang(); };
    var atur = function (id, kunci, min, max, awal, bulat) {
      document.getElementById(id).onchange = function () { var v = Number(this.value); if (!isFinite(v) || this.value === '') v = awal; v = Math.max(min, Math.min(max, bulat ? Math.round(v) : v)); A[kunci] = v; this.value = v; ukuranKertas(); contoh(); };
    };
    if (!A.kunci) { atur('lbLebar', 'lebar', 15, 110, TETAP.lebar); atur('lbTinggi', 'tinggi', 8, 110, TETAP.tinggi); atur('lbKolom', 'kolom', 1, 6, TETAP.kolom, true); atur('lbJarak', 'jarak', 0, 10, TETAP.jarak); atur('lbTepi', 'tepi', 0, 10, TETAP.tepi); atur('lbJarakBaris', 'jb', 0, 10, TETAP.jb); pasangPosisi(); document.getElementById('lbKunciLagi').onclick = function () { kunciUlang(); gambar(); }; }
    else { document.getElementById('lbCoba').onclick = cetakContoh; document.getElementById('lbBuka').onclick = bukaKunci; }
    ukuranKertas();
    document.getElementById('lbSatu').onclick = function () { tampil().forEach(function (x) { A.pilih[x.bc] = A.jml; }); ulang(); };
    document.getElementById('lbJml').oninput = function () { A.jml = Math.max(1, Math.min(500, Math.floor(Number(this.value)) || 1)); simpan('lbJml', A.jml); ringkas(); };
    document.getElementById('lbBerkas').onclick = simpanBerkas;
    if (document.getElementById('lbKirimOl')) document.getElementById('lbKirimOl').onclick = kirimOpenLabel;
    document.getElementById('lbKosong').onclick = function () { A.pilih = {}; ulang(); };
    document.getElementById('lbCetak').onclick = cetak;
    pasangBt();
    document.getElementById('lbOl').ontoggle = function () { A.bukaOl = this.open; };
    document.getElementById('lbFotoIsi').onchange = function () { A.fotoSatu = this.value === '1'; simpan('lbFotoSatu', A.fotoSatu ? 1 : 0); ukuranKertas(); };
    document.getElementById('lbFotoBanyak').onclick = fotoBanyak;
  }

  // ----- Atur posisi cetakan (28 Des 2026) -----
  function mm(v) { return String(Math.round(Math.abs(v) * 1000) / 1000).replace('.', ','); }
  function letak(k) { var x = A[POS[k][0]], y = A[POS[k][1]]; return (x ? (x > 0 ? 'kanan ' : 'kiri ') + mm(x) + ' mm' : '') + (x && y ? ', ' : '') + (y ? (y > 0 ? 'bawah ' : 'atas ') + mm(y) + ' mm' : '') || 'tidak digeser'; }
  function panelPosisi() {
    var B = [['semua', 'Semua'], ['tulisan', 'Tulisan saja'], ['barcode', 'Barcode saja']];
    return '<details class="lb-pos" id="lbPos"' + (A.buka ? ' open' : '') + '><summary style="cursor:pointer;font-weight:700">Atur posisi cetakan</summary>' +
      '<p class="sb" style="margin:8px 0 0">Pilih yang mau digeser, lalu tekan panah atau tarik gambarnya. Kotak putih = satu label. Printer bisa sedikit bergeser dari gambar ini, jadi cek dengan Cetak contoh. Berlaku untuk semua label selama kunci terbuka.</p>' +
      '<div class="isi"><iframe id="lbContoh" title="Contoh label" scrolling="no"></iframe><div>' +
      '<div class="lb-pil" role="group" aria-label="Yang digeser">' + B.map(function (b) { return '<button type="button" class="tbl" data-bagianlb="' + b[0] + '" aria-pressed="' + (A.bagian === b[0]) + '">' + b[1] + '</button>'; }).join('') + '</div>' +
      '<div class="lb-arah"><span></span><button type="button" class="tbl" data-arah="0,-1" aria-label="Geser ke atas">▲</button><span></span>' +
      '<button type="button" class="tbl" data-arah="-1,0" aria-label="Geser ke kiri">◀</button><button type="button" class="tbl" data-arah="0,0" aria-label="Kembalikan bagian ini ke posisi awal" title="Kembalikan ke posisi awal" style="font-size:12px">Awal</button><button type="button" class="tbl" data-arah="1,0" aria-label="Geser ke kanan">▶</button>' +
      '<span></span><button type="button" class="tbl" data-arah="0,1" aria-label="Geser ke bawah">▼</button><span></span></div>' +
      '<label style="font-size:12.5px;font-weight:600;display:block;margin-top:8px">Sekali tekan <select class="isian" id="lbLangkah" style="width:auto;margin:0 0 0 6px">' +
      [0.25, 0.5, 1].map(function (v) { return '<option value="' + v + '"' + (v === A.langkah ? ' selected' : '') + '>' + mm(v) + ' mm</option>'; }).join('') + '</select></label></div></div>' +
      '<p class="sb" id="lbLetak" style="margin:10px 0 0"></p><div id="lbAwas"></div>' +
      '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px"><button type="button" class="tbl" id="lbCoba">Cetak contoh 1 lembar</button><button type="button" class="tbl" id="lbAwal">Kembalikan semua ke awal</button></div></details>';
  }
  function panelKunci() {
    return '<div class="lb-pos"><b>Pengaturan cetak terkunci</b><p class="sb" style="margin:4px 0 10px">Stiker ' + TETAP.lebar + ' × ' + TETAP.tinggi + ' mm, ' + TETAP.kolom + ' per baris. ' + (STIKER[stiker].uji ? 'Stiker baru: cetak contoh 1 lembar dulu dan cek posisinya sebelum mencetak banyak.' : 'Posisinya sudah pas dan sama di semua komputer.') + '</p>' +
      '<div style="display:flex;gap:8px;flex-wrap:wrap"><button type="button" class="tbl" id="lbCoba">Cetak contoh 1 lembar</button><button type="button" class="tbl" id="lbBuka">Buka kunci (manajemen)</button></div></div>';
  }
  async function bukaKunci() {
    var b = this; b.disabled = true; var r = null; try { r = await A.sb.rpc('peran_saya'); } catch (e) { }
    b.disabled = false;
    if (!r || r.error) { alertTeks('Kunci belum bisa dibuka karena akun gagal dicek. Periksa internet, lalu coba lagi.'); return; }
    if (r.data !== 'manajemen') { alertTeks('Hanya akun manajemen yang bisa membuka kunci pengaturan cetak.'); return; }
    A.kunci = false; A.buka = true; gambar();
  }
  function cetakContoh() { var bc = barangContoh(), p = {}; if (!bc) return; p[bc] = A.kolom * barisHal(); cetak(p); }
  function barangContoh() { var k = Object.keys(A.pilih).sort()[0] || (tampil()[0] || A.data[0] || {}).bc; return k; }
  function geser(bg, dx, dy) {
    [dx, dy].forEach(function (d, i) { var k = POS[bg][i]; A[k] = Math.max(-10, Math.min(10, Math.round((A[k] + d) * 1000) / 1000)); });
  }
  function contoh() {
    var f = document.getElementById('lbContoh'), bc = barangContoh(); if (!f || !A.buka || !bc || !window.JsBarcode) return;
    // Lebar label dibesarkan sampai mudah dilihat; sisa 4 mm di sekelilingnya supaya kelihatan kalau cetakan keluar dari label.
    var tepi = 4, px = 96 / 25.4, lebar = Math.min(420, Math.max(240, (document.getElementById('lbPos').clientWidth || 300) - 30)), z = Math.min(lebar / ((A.lebar + tepi * 2) * px), 300 / ((A.tinggi + tepi * 2) * px));
    f.style.width = Math.round((A.lebar + tepi * 2) * px * z) + 'px'; f.style.height = Math.round((A.tinggi + tepi * 2) * px * z) + 'px';
    var d = f.contentDocument; d.open(); d.write(halamanCetak({ contoh: bc, tepi: tepi, z: z })); d.close();
    var L = document.getElementById('lbLetak'); if (L) L.innerHTML = 'Semua: <b>' + letak('semua') + '</b> · Tulisan: <b>' + letak('tulisan') + '</b> · Barcode: <b>' + letak('barcode') + '</b>';
    var kt = d.querySelector('.lb').getBoundingClientRect(), t = 0.3 * px * z, luar = [];
    var keluar = function (e) { var q = e.getBoundingClientRect(); return q.left < kt.left - t || q.right > kt.right + t || q.top < kt.top - t || q.bottom > kt.bottom + t; };
    var bar = d.querySelector('.b'), T = [].slice.call(d.querySelectorAll('.a,.n,.c')), qb = bar.getBoundingClientRect();
    if (keluar(bar)) luar.push('Barcode keluar dari label, scanner tidak akan bisa membacanya.');
    if (T.some(keluar)) luar.push('Tulisan keluar dari label dan akan terpotong.');
    if (T.some(function (e) { var q = e.getBoundingClientRect(); return Math.min(q.bottom, qb.bottom) - Math.max(q.top, qb.top) > 0.5 * px * z && q.left < qb.right && q.right > qb.left; })) luar.push('Tulisan menimpa barcode, scanner bisa gagal membaca.');
    document.getElementById('lbAwas').innerHTML = luar.length ? '<div class="msg bad" style="margin-top:8px">' + luar.map(esc).join('<br>') + '</div>' : '';
    // Tarik gambar dengan mouse / jari.
    d.onpointerdown = function (e) {
      e.preventDefault(); var x0 = e.clientX, y0 = e.clientY, K = POS[A.bagian], a0 = [A[K[0]], A[K[1]]], E = [].slice.call(d.querySelectorAll('.lb>*')), dx = 0, dy = 0;
      var kena = E.filter(function (n) { return A.bagian === 'semua' || (A.bagian === 'barcode') === n.classList.contains('b'); }), asal = kena.map(function (n) { return getComputedStyle(n).transform; });
      try { d.documentElement.setPointerCapture(e.pointerId); } catch (x) { }
      d.onpointermove = function (m) { var s = function (v) { return Math.round(v / (px * z) / 0.25) * 0.25; }; dx = s(m.clientX - x0); dy = s(m.clientY - y0);
        kena.forEach(function (n, i) { n.style.transform = 'translate(' + dx + 'mm,' + dy + 'mm) ' + (asal[i] === 'none' ? '' : asal[i]); }); };
      d.onpointerup = d.onpointercancel = function () { d.onpointermove = d.onpointerup = d.onpointercancel = null; A[K[0]] = a0[0]; A[K[1]] = a0[1]; if (dx || dy) geser(A.bagian, dx, dy); contoh(); };
    };
  }
  function pasangPosisi() {
    var P = document.getElementById('lbPos');
    P.ontoggle = function () { A.buka = P.open; contoh(); };
    P.querySelectorAll('[data-bagianlb]').forEach(function (b) { b.onclick = function () { A.bagian = b.getAttribute('data-bagianlb'); P.querySelectorAll('[data-bagianlb]').forEach(function (c) { c.setAttribute('aria-pressed', String(c === b)); }); }; });
    P.querySelectorAll('[data-arah]').forEach(function (b) { b.onclick = function () {
      var a = b.getAttribute('data-arah').split(',').map(Number), K = POS[A.bagian];
      if (!a[0] && !a[1]) K.forEach(function (k) { A[k] = TETAP[k]; }); else geser(A.bagian, a[0] * A.langkah, a[1] * A.langkah);
      contoh();
    }; });
    document.getElementById('lbLangkah').onchange = function () { A.langkah = Number(this.value) || 0.5; simpan('lbLangkah', A.langkah); };
    document.getElementById('lbAwal').onclick = function () { GESERAN.forEach(function (k) { A[k] = TETAP[k]; }); contoh(); };
    document.getElementById('lbCoba').onclick = cetakContoh;
    contoh();
  }

  // Ukuran kertas = satu baris label: tepi + (lebar x jumlah per baris) + jarak di antaranya; tinggi = tinggi satu label.
  function lebarKertas() { return Math.round((A.tepi * 2 + A.kolom * A.lebar + (A.kolom - 1) * A.jarak) * 10) / 10; }
  // Tulisan disisakan 1,1 mm di kiri dan kanan supaya tetap utuh kalau kertasnya bergeser sedikit.
  // Printer berhenti mencetak sekitar 1 mm sebelum tepi kanan kertas (terukur 29 Des 2026: huruf terakhir kolom 4 terpotong di 88 mm).
  function lebarTulisan() { var t = A.tinggi < 20 && A.lebar < 30 ? 1.1 : 2, tengah = A.tepi + (A.kolom - 1) * (A.lebar + A.jarak) + A.lebar / 2; return Math.min(A.lebar - 2 * t, 2 * (lebarKertas() - tengah - Math.max(0, A.gx + A.tx) - (A.tinggi < 20 ? 1 : 0.2))); }
  // 29 Des 2026: Chrome membalik kertas yang lebih lebar daripada tingginya (86 x 10 mm), lalu printer memutar cetakannya 90 derajat.
  // Karena itu satu halaman = beberapa baris label sekaligus (86 x 94 mm = 8 baris), paling sedikit sampai tingginya melebihi lebarnya. Printer mencari jarak antar stiker lagi di akhir tiap halaman.
  function barisHal() { var n = 1; while (n < 40 && n * A.tinggi + (n - 1) * A.jb < lebarKertas() + 3) n++; return n; }
  function tinggiKertas() { var n = barisHal(); return Math.round((n * A.tinggi + (n - 1) * A.jb) * 10) / 10; }
  function teksKertas() { return String(lebarKertas()).replace('.', ',') + ' × ' + String(tinggiKertas()).replace('.', ',') + ' mm'; }
  function ukuranKertas() { var o = document.getElementById('lbFotoIsi'), u = document.getElementById('lbFotoUk');
    if (o) { o.innerHTML = '<option value="0">1 baris kertas (' + A.kolom + ' label yang sama)</option><option value="1">1 label saja</option>'; o.value = A.fotoSatu ? '1' : '0'; }
    if (u) u.innerHTML = 'Ukuran label di OpenLabel+: <b>' + ukuranFoto().map(function (v) { return String(v).replace('.', ','); }).join(' × ') + ' mm</b>. Foto harus memenuhi label itu, jangan ditarik gepeng.';
    var e = document.getElementById('lbKertas'); if (e) e.textContent = 'Ukuran kertas (Paper size) di driver printer: ' + (A.kunci ? '"' + KERTAS + '"' : teksKertas()) + '. Satu lembar berisi ' + barisHal() + ' baris × ' + A.kolom + ' = ' + barisHal() * A.kolom + ' label.'; ringkas(); }
  // Judul label (kode + warna) dimuatkan ke lebar label: huruf dikecilkan dulu (paling kecil 4,5pt), lalu kata terpanjang disingkat 3 huruf.
  function muatkan(kode, warna, lebarMm, f) {
    var kata = String(warna || '').split(' ').filter(Boolean), min = Math.min(f, 4.5);
    var teks = function () { return kode + (kata.length ? ' ' + kata.join(' ') : ''); };
    var muat = function (fs) { return teks().length * fs * 0.235 <= lebarMm; };
    while (f > min && !muat(f)) f = Math.round((f - 0.5) * 10) / 10;
    for (var i = 0; i < 8 && !muat(f); i++) {
      var p = -1, pj = 3;
      kata.forEach(function (k, n) { if (k.length > pj) { pj = k.length; p = n; } });
      if (p < 0) break;
      kata[p] = kata[p].slice(0, 3);
    }
    return { t: teks(), f: f };
  }
  // Singkatan barang selain cat, per nama barang. Nama yang belum ada di sini (barang baru, nama diubah) dibagi dua baris otomatis.
  var SINGKAT = {
    'HAIRDRYER LIPAT 400 W': 'HAIRDRYER|LIPAT 400W',
    'MINI HEAT GUN': 'HEAT GUN|MINI',
    'PENCUKUR SERAT KAIN ELEKTRIK': 'PENCUKUR|SERAT KAIN',
    'SHOE DRYER HITAM': 'SHOE DRYER|HITAM',
    'SHOE DRYER MODEL BELALAI': 'SHOE DRYER|BELALAI',
    'SHOE DRYER PUTIH': 'SHOE DRYER|PUTIH',
    'SHOE DRYER BESAR': 'SHOE DRYER|BESAR',
    'DEO FRESH LINEN 100ML': 'DEO|LINEN 100ML',
    'DEO FRESH LINEN 1 LITER': 'DEO|LINEN 1L',
    'DEO LAVENDER 100ML': 'DEO|LAVENDER 100ML',
    'DEO LAVENDER 1 LITER': 'DEO|LAVENDER 1L',
    'SOLE PROTECTOR (M)': 'SOLE PROTECT|UKURAN M',
    'SOLE PROTECTOR (L)': 'SOLE PROTECT|UKURAN L',
    'KUAS DETAILING 3 PCS': 'KUAS|DETAILING 3PCS',
    'KUAS FLAT ISI 3 L': 'KUAS FLAT|ISI 3 UKURAN L',
    'KUAS FLAT ISI 3 M': 'KUAS FLAT|ISI 3 UKURAN M',
    'KUAS FLAT V-TEC VT 818 SET 5 PCS': 'KUAS FLAT|VT 818 5PCS',
    'KUAS LINER V-TEC SET 6 PCS': 'KUAS LINER|V-TEC 6PCS',
    'KUAS LINER ZHU TING SET 3 PCS': 'KUAS LINER|ZHU TING 3PCS',
    'KUAS LUKIS FLAT BESAR 6 PCS': 'KUAS FLAT|BESAR 6PCS',
    'KUAS LUKIS SET 10 PCS BIRU': 'KUAS LUKIS|10PCS BIRU',
    'KUAS LUKIS SET 10 PCS HITAM': 'KUAS LUKIS|10PCS HITAM',
    'KUAS ROUND NO 00': 'KUAS ROUND|NO 00',
    'KUAS SET 10 PCS JOYKO': 'KUAS JOYKO|10PCS',
    'KUAS V-TEC A0107 SET 6 PCS': 'KUAS V-TEC|A0107 6PCS',
    'KUAS V-TEC A0270 SET 4 PCS': 'KUAS V-TEC|A0270 4PCS',
    'KUAS V-TEC A520 SET 6 PCS': 'KUAS V-TEC|A520 6PCS',
    'KUAS WOOL DAUBER': 'KUAS|WOOL DAUBER',
    'KUAS XIN BOWEN SET 12 PCS': 'KUAS|XIN BOWEN 12PCS',
    'KUAS XIN BOWEN SET 5 PCS': 'KUAS|XIN BOWEN 5PCS',
    'KUAS ZHU TING SET 6 PCS': 'KUAS|ZHU TING 6PCS',
    'KUAS SET 4 BIRU': 'KUAS|SET 4 BIRU',
    'ADJUSTABLE SHOE TREE L': 'SHOE TREE|ADJUSTABLE L',
    'ADJUSTABLE SHOE TREE S': 'SHOE TREE|ADJUSTABLE S',
    'ALAT BANTU CAMPUR WARNA': 'ALAT BANTU|CAMPUR WARNA',
    'ALAT GORES SOL SEPATU': 'ALAT GORES|SOL SEPATU',
    'ALAT JARUM CONGKEL SOL': 'ALAT JARUM|CONGKEL SOL',
    'ALAT PENCONGKEL OUTSOLE SEPATU': 'PENCONGKEL|OUTSOLE',
    'ANTI CREASE / ANTI KERUT SEPATU F': 'ANTI CREASE|UKURAN F',
    'ANTI CREASE / ANTI KERUT SEPATU M': 'ANTI CREASE|UKURAN M',
    'BOTOL JARUM 10 ML': 'BOTOL JARUM|10ML',
    'GUNTING BENANG CEKRIS': 'GUNTING|BENANG CEKRIS',
    'INSOLE DATAR SEPATU POTONG HITAM': 'INSOLE DATAR|HITAM',
    'INSOLE DATAR SEPATU POTONG PUTIH': 'INSOLE DATAR|PUTIH',
    'INSOLE SEPATU LARGE (41 - 46)': 'INSOLE|LARGE 41-46',
    'INSOLE SEPATU MEDIUM (35 - 40)': 'INSOLE|MEDIUM 35-40',
    'JARUM SOL SEPATU SET 3 PCS': 'JARUM SOL|SET 3PCS',
    'JAS HUJAN SEPATU HITAM L': 'JAS HUJAN|HITAM L',
    'JAS HUJAN SEPATU HITAM M': 'JAS HUJAN|HITAM M',
    'JAS HUJAN SEPATU PUTIH L': 'JAS HUJAN|PUTIH L',
    'KERTAS AMPLAS 180 (KASAR)': 'AMPLAS|180 KASAR',
    'KERTAS AMPLAS 400 (SEDANG)': 'AMPLAS|400 SEDANG',
    'KERTAS AMPLAS 600 (HALUS)': 'AMPLAS|600 HALUS',
    'KOTAK SEPATU ACRYLIC TRANSPARAN': 'KOTAK SEPATU|ACRYLIC',
    'KOTAK SEPATU PLASTIK TRANSPARAN': 'KOTAK SEPATU|PLASTIK',
    'LAP POLES SEPATU': 'LAP|POLES SEPATU',
    'LEM SEPATU KUNING DEXTONE': 'LEM KUNING|DEXTONE',
    'LEM SUPER GLUE INSTANT DEXTONE': 'SUPER GLUE|DEXTONE',
    'MASKING TAPE 1 INCH': 'MASKING TAPE|1 INCH',
    'MASKING TAPE 2 INCH': 'MASKING TAPE|2 INCH',
    'MASKING TAPE 6 MM': 'MASKING TAPE|6 MM',
    'MIXING JAR 4 PCS': 'MIXING JAR|4PCS',
    'PEMBERSIH KUAS / BRUSH RINSER': 'PEMBERSIH|KUAS',
    'PENSIL KAIN (HITAM)': 'PENSIL KAIN|HITAM',
    'PENSIL KAIN (PUTIH)': 'PENSIL KAIN|PUTIH',
    'SPATULA LEATHER FILLER': 'SPATULA|LEATHER FILLER',
    'SHOE SADDLE / SHOE TREE': 'SHOE TREE|SADDLE',
    'SPIDOL LUKIS KAIN HITAM': 'SPIDOL KAIN|HITAM',
    'SPIDOL LUKIS KAIN PUTIH': 'SPIDOL KAIN|PUTIH',
    'SPRAY GUN PISTOL': 'SPRAY GUN|PISTOL',
    'STAND HOLDER KUAS': 'STAND|HOLDER KUAS',
    'SUEDE ERASER / KARET SUEDE': 'SUEDE ERASER|KARET',
    'SUEDE ERASER PUTIH': 'SUEDE ERASER|PUTIH',
    'WADAH CAT / PALET PLASTIK PUTIH': 'PALET CAT|PLASTIK PUTIH',
    'WATER REPELLENT SPRAY': 'SPRAY|WATER REPELLENT',
    'WADAH BILAS KUAS': 'WADAH|BILAS KUAS',
    'HANGER SEPATU STAINLESS': 'HANGER|STAINLESS',
    'EDGE ROLLER PEN': 'EDGE ROLLER|PEN',
    'SET CLEANING KIT 3 PCS': 'CLEANING KIT|SET 3PCS',
    'SIKAT INSOLE MICROBRISTLE': 'SIKAT INSOLE|MICROBRISTLE',
    'SIKAT INSOLE MULTIPURPOSE': 'SIKAT INSOLE|MULTIPURPOSE',
    'SIKAT INSOLE SEGALA ARAH (PUTIH)': 'SIKAT INSOLE|SGL ARAH PUTIH',
    'SIKAT INSOLE SEGALA ARAH (RANDOM)': 'SIKAT INSOLE|SGL ARAH RANDOM',
    'SIKAT KAWAT KUNING': 'SIKAT KAWAT|KUNING',
    'SIKAT KAWAT SET 3 WARNA': 'SIKAT KAWAT|SET 3 WARNA',
    'SIKAT KAWAT STAINLESS 3 PCS': 'SIKAT KAWAT|STAINLESS 3PCS',
    'SIKAT KAYU HARD HITAM': 'SIKAT KAYU|HARD HITAM',
    'SIKAT KAYU KAWAT': 'SIKAT KAYU|KAWAT',
    'SIKAT KAYU MEDIUM': 'SIKAT KAYU|MEDIUM',
    'SIKAT KAYU PREMIUM': 'SIKAT KAYU|PREMIUM',
    'SIKAT KAYU SOFT': 'SIKAT KAYU|SOFT',
    'SIKAT KAYU NYLON SOFT HITAM': 'SIKAT KAYU|NYLON HITAM',
    'SIKAT OUTSOLE CLEAN UP': 'SIKAT OUTSOLE|CLEAN UP',
    'SIKAT SEMIR/POLISHING (BULU KUDA)': 'SIKAT SEMIR|BULU KUDA',
    'SIKAT SEMIR/POLISHING BULU PUTIH L': 'SIKAT SEMIR|BULU PUTIH L',
    'SIKAT SEMIR/POLISHING BULU PUTIH M': 'SIKAT SEMIR|BULU PUTIH M',
    'SIKAT SEPATU BULU KUDA BULAT': 'SIKAT BULAT|BULU KUDA',
    'SIKAT SUEDE 2 SISI KUNING': 'SIKAT SUEDE|2 SISI KUNING',
    'SIKAT SUEDE KARET': 'SIKAT SUEDE|KARET',
    'SIKAT SUEDE PUTIH': 'SIKAT SUEDE|PUTIH',
    'SIKAT STAINLESS MERAH (STAINLESS LEBAR)': 'SIKAT MERAH|STAINLESS LEBAR',
    'SIKAT HANDLE ABU': 'SIKAT HANDLE|ABU',
    'SIKAT GAGANG PANJANG ABU': 'SIKAT GAGANG|PANJANG ABU',
    'SIKAT SOFT HANDLE PUTIH': 'SIKAT HANDLE|SOFT PUTIH'
  };
  // 23 Des 2026: semua barang ditulis dua baris (kode + singkatan, lalu warna / ukuran / jenisnya). Untuk cat, supaya tim produksi tidak salah tempel (M02 dan M03 hanya beda ukuran):
  //   baris 1 = kode + singkatan + ukuran, baris 2 = warna. Contoh: "M02 LEATHER 30ML" / "RED BLOOD". Diambil dari nama barang, jadi ukuran baru ikut sendiri.
  function duaBaris(x) {
    var n = String(x.n || '').toUpperCase().replace(/\s+/g, ' '), u = n.match(/(\d+)\s*(ML|LITER|L)\b/), uk = u ? u[1] + (u[2] === 'ML' ? 'ML' : 'L') : '', w = String(x.w || '').toUpperCase(), m;
    if (/^LEATHER PAINT NEON/.test(n)) return [x.k + ' NEON ' + uk, w.replace(/^NEON /, '')];
    if (/^LEATHER PAINT PASTEL/.test(n)) return [x.k + ' PASTEL ' + uk, w];
    if (/^LEATHER PAINT/.test(n)) return [x.k + ' LEATHER ' + uk, w];
    if (/^WATER ?BASED/.test(n)) return [x.k + ' WATER ' + uk, w];
    if (/^SUEDE DYE/.test(n)) return [x.k + ' SUEDE ' + uk, w];
    if ((m = n.match(/^FINISHER (DOFF|GLOSS)/))) return [x.k + ' FINISHER', m[1] + ' ' + uk];
    if (/^PAKET 5 WARNA DASAR/.test(n)) return [x.k + ' PAKET ' + uk, '5 WARNA DASAR'];
    if ((m = n.match(/^BENANG SOL SEPATU (.+)/))) return [x.k + ' BENANG SOL', m[1]];
    if ((m = n.match(/^TALI SEPATU (.+) (\d+) CM$/))) return [x.k + ' TALI ' + m[2] + 'CM', m[1]];
    if (SINGKAT[n]) { m = SINGKAT[n].split('|'); return [x.k + ' ' + m[0], m[1] + (w ? ' ' + w : '')]; }
    // otomatis: ukuran dirapatkan, lalu dibagi dua sedekat mungkin panjangnya; warna (kalau ada) selalu di baris bawah
    n = n.replace(/\b(\d+)\s*(ML|PCS|CM|MM|GSM)\b/g, '$1$2').replace(/\b(\d+)\s*LITER\b/g, '$1L').trim(); if (!n) return null;
    if (w) return [x.k + ' ' + n, w];
    var K = n.split(' '), t = 0, sel = 1e9;
    if (n.length <= 14) return [x.k, n];
    for (var i = 1; i < K.length; i++) { var d = Math.abs((x.k + ' ' + K.slice(0, i).join(' ')).length - K.slice(i).join(' ').length); if (d < sel) { sel = d; t = i; } }
    return t ? [x.k + ' ' + K.slice(0, t).join(' '), K.slice(t).join(' ')] : [x.k, n];
  }
  function hurufDasar() { return A.tinggi < 14 ? 5.5 : A.tinggi < 20 ? 6.5 : A.lebar >= 40 ? 9 : 7.5; }
  // Ukuran huruf terbesar (pt) yang muat di lebar label, diukur dari huruf aslinya. Teks tidak pernah dipotong.
  var ukur = null;
  function hurufMuat(teks, lebarMm, maks) {
    ukur = ukur || document.createElement('canvas').getContext('2d'); ukur.font = 'bold 100px Arial, Helvetica, sans-serif';
    var pt = lebarMm / (ukur.measureText(teks).width / 100 * 0.3528); return Math.min(maks, Math.floor(pt * 10) / 10);
  }
  // 22 Des 2026: @page TIDAK lagi menyebut ukuran. Kalau ukurannya disebut (lebar > tinggi), Chrome mengirimnya sebagai "landscape" dan
  // driver printer label memutar cetakan 90 derajat. Ukuran diambil dari Paper size di jendela cetak (stock di driver), Layout: Portrait.
  // Satu halaman = satu baris label. Barcode digambar sebagai SVG; lebar tiap garis dibuat kelipatan titik printer (203 dpi = 0,125 mm)
  // supaya garisnya tajam dan terbaca scanner.
  // o.pilih = daftar lain (cetak contoh); o.contoh = satu label untuk panel Atur posisi (dibesarkan z kali, tidak dicetak).
  function halamanCetak(o) {
    o = o || {}; var pilih = o.pilih || A.pilih; if (o.contoh) { pilih = {}; pilih[o.contoh] = 1; }
    var W = A.lebar, H = A.tinggi, peta = {}, sel = [], isi = '';
    A.data.forEach(function (x) { peta[x.bc] = x; });
    var kecil = H < 20, adaNama = H >= 22, adaNo = H >= 12;   // label 10 mm: baris nomor dibuang supaya barcode cukup tinggi
    var hTeks = (kecil ? 2.2 : 3.4) + (adaNama ? 2.4 : 0) + (adaNo ? (kecil ? 2.2 : 2.8) : 0);
    var hBar = Math.max(4, H - hTeks - (kecil ? 1.4 : 3));
    var fA = hurufDasar();
    Object.keys(pilih).sort().forEach(function (bc) {
      var x = peta[bc]; if (!x) return;
      var svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      window.JsBarcode(svg, bc, { format: 'CODE128', displayValue: false, margin: 0, width: 1, height: 40 });
      var modul = parseFloat(svg.getAttribute('width')) || 68;
      var titik = [3, 2, 1].filter(function (k) { return (modul + 20) * k * 0.125 <= W; })[0] || 1;   // + ruang kosong 10 garis di kiri & kanan
      var lb = Math.round(modul * titik * 0.125 * 1000) / 1000;
      svg.setAttribute('preserveAspectRatio', 'none'); svg.setAttribute('shape-rendering', 'crispEdges'); svg.removeAttribute('width'); svg.removeAttribute('height'); svg.removeAttribute('style');
      var dua = duaBaris(x), judul, tb = hBar;
      if (dua) {
        var lt = lebarTulisan(), f1 = hurufMuat(dua[0], lt, fA), f2 = hurufMuat(dua[1], lt, fA + (kecil ? 1 : 2));
        judul = '<div class="a" style="font-size:' + f1 + 'pt;line-height:1">' + esc(dua[0]) + '</div><div class="a" style="font-size:' + f2 + 'pt;line-height:1">' + esc(dua[1]) + '</div>';
        tb = Math.round(Math.max(kecil ? 3.4 : 4, H - (f1 + f2) * 0.3528 - (adaNo ? (kecil ? 2.2 : 2.8) : 0) - (kecil ? 2.8 : 3.3)) * 10) / 10;   // label 10 mm: sisa 1,4 mm di atas dan bawah untuk pergeseran kertas
      }
      var jd = muatkan(x.k, x.w, W - (kecil ? 1.2 : 4), fA);
      var satu = '<div class="lb">' + (dua ? judul : '<div class="a"' + (jd.f !== fA ? ' style="font-size:' + jd.f + 'pt"' : '') + '>' + esc(jd.t) + '</div>' + (adaNama ? '<div class="n">' + esc(x.n) + '</div>' : '')) +
        '<div class="b" style="width:' + lb + 'mm;height:' + tb + 'mm">' + svg.outerHTML + '</div>' + (adaNo ? '<div class="c">' + esc(bc) + '</div>' : '') + '</div>';
      for (var i = 0; i < pilih[bc]; i++) sel.push(satu);
    });
    var per = o.contoh ? 1 : barisHal() * A.kolom;
    for (var h = 0; h < sel.length; h += per) { isi += '<div class="hal">'; for (var r = h; r < Math.min(sel.length, h + per); r += A.kolom) isi += '<div class="br">' + sel.slice(r, Math.min(r + A.kolom, h + per)).join('') + '</div>'; isi += '</div>'; }
    return '<!doctype html><html lang="id"><head><meta charset="utf-8"><title>Label barcode</title><style>' +
      '@page{margin:0}*{box-sizing:border-box}html,body{margin:0;padding:0;font-family:Arial,Helvetica,sans-serif;color:#000}' +
      '.br{width:' + lebarKertas() + 'mm;height:' + H + 'mm;padding:0 ' + A.tepi + 'mm;display:flex;gap:' + A.jarak + 'mm;overflow:hidden;margin-bottom:' + A.jb + 'mm}.br:last-child{margin-bottom:0}.hal{height:' + (tinggiKertas() - 0.3) + 'mm;overflow:hidden;page-break-after:always;break-after:page}.hal:last-child{page-break-after:auto;break-after:auto}' +
      '.lb>*{transform:translate(' + (A.gx + A.tx) + 'mm,' + (A.gy + A.ty) + 'mm)}.lb>.b{transform:translate(' + (A.gx + A.bx) + 'mm,' + (A.gy + A.by) + 'mm)}' +
      '.lb{flex:0 0 ' + W + 'mm;width:' + W + 'mm;height:' + H + 'mm;padding:' + (kecil ? '.5mm 0' : '1.2mm 2mm') + ';overflow:visible;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center}' +
      '.a{font-size:' + fA + 'pt;font-weight:700;line-height:1.05;white-space:nowrap;overflow:hidden;max-width:100%}' +
      '.n{font-size:6pt;line-height:1.05;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%}' +
      '.b{height:' + hBar + 'mm;margin:' + (kecil ? '.3mm 0 .2mm' : '.6mm 0 .3mm') + '}.b svg{width:100%;height:100%;display:block}' +
      '.c{font-size:' + (kecil ? 5 : 7) + 'pt;letter-spacing:.5px;line-height:1}' +
      '@media screen{body{background:#ddd;padding:12px}.hal{height:auto;margin-bottom:16px}.br{margin:0 auto ' + A.jb + 'mm}.lb{background:#fff}}' +
      (o.contoh ? '' : cekKertas().css) + (o.contoh ? 'html{zoom:' + o.z + ';overflow:hidden;touch-action:none;cursor:move;user-select:none}body{padding:' + o.tepi + 'mm!important;background:#dfe5ec!important}.hal{height:auto!important;margin:0!important;overflow:visible!important}.br{width:' + W + 'mm;padding:0;margin:0!important;overflow:visible}' : '') +
      '</style></head><body>' + (o.contoh ? '' : cekKertas().html) + isi + (o.contoh ? '</body></html>' : '<script>window.onload=function(){setTimeout(function(){window.print()},200)}<\/script></body></html>');
  }
  // 29 Des 2026: ukuran kertas dicek di pratinjau cetak. Kalau Paper size yang dipilih bukan ukuran baris label, labelnya disembunyikan dan diganti petunjuk, supaya stiker tidak terbuang.
  function cekKertas() {
    var L = lebarKertas(), H = tinggiKertas(), u = A.kunci ? KERTAS : teksKertas(), S = ['(max-width:' + (L - 2.5) + 'mm)', '(min-width:' + (L + 2.5) + 'mm)', '(max-height:' + (H - 1.5) + 'mm)', '(min-height:' + (H + 1.5) + 'mm)'];
    return { css: '.salah{display:none}@media ' + S.map(function (q) { return 'print and ' + q; }).join(',') + '{.hal{display:none!important}.salah{display:block;box-sizing:border-box;width:100vw;padding:3vw;font-weight:700;font-size:5vw;line-height:1.25}.salah small{display:block;font-size:3.6vw;font-weight:400;margin-top:2vw}}',
      html: '<div class="salah">JANGAN DICETAK. Ukuran atau arah kertas salah.<small>Pilih Paper size ' + u + '. Margins: None. Scale: 100. Layout: Portrait. Setelah benar, tulisan ini hilang dan labelnya muncul.</small></div>' };
  }
  function cetak(contohPilih) {
    if (!window.JsBarcode) { alertTeks('Pembuat barcode belum termuat. Muat ulang halaman lalu coba lagi.'); return; }
    var w = window.open('', '_blank');
    if (!w) { alertTeks('Jendela cetak diblokir browser. Izinkan pop-up untuk halaman ini lalu coba lagi.'); return; }
    w.document.open(); w.document.write(halamanCetak(contohPilih && !contohPilih.type ? { pilih: contohPilih } : {})); w.document.close();
  }
  // ----- Cetak lewat Bluetooth (2 Jan 2027, labelbt.js): dari HP Android atau laptop, tanpa driver. Masih uji coba. -----
  function panelBt() {
    if (!window.LabelBT) return '';
    return '<div class="lb-pos"><b>Cetak lewat Bluetooth (uji coba)</b>' + (window.LabelBT.ada() ?
      '<p class="sb" style="margin:4px 0 10px">Bisa dari HP Android. Nyalakan printer label, lalu tes 1 baris dulu. Saat daftar Bluetooth muncul, pilih nama printer labelnya.</p><div style="display:flex;gap:8px;flex-wrap:wrap">' +
      '<button type="button" class="tbl" id="lbBtTes">Tes 1 baris</button><button type="button" class="tbl pri" id="lbBt" disabled>Cetak lewat Bluetooth</button><button type="button" class="tbl" id="lbBtGanti">Ganti printer &amp; tes</button><button type="button" class="tbl" id="lbBtKal">Kalibrasi kertas</button></div><p class="sb" style="margin:8px 0 0">Tekan Kalibrasi kertas setelah mengganti rol, atau kalau ada baris stiker yang terlewat kosong. Beberapa stiker akan keluar kosong.</p><div id="lbBtInfo" role="status" style="margin-top:10px"></div>' :
      '<p class="sb" style="margin:4px 0 0">Browser ini belum mendukung. Buka aplikasi ini di Chrome pada HP Android, atau Chrome / Edge di laptop. iPhone tidak bisa.</p>') + '</div>';
  }
  // Satu label jadi titik printer (8 titik per mm, 0 = hitam). Gambarnya sama dengan "Simpan 1 file", tanpa geseran driver Windows.
  function bitLabel(bc) {
    var lama = GESERAN.map(function (k) { return A[k]; }), c; GESERAN.forEach(function (k) { A[k] = (STIKER[stiker].bt || {})[k] || 0; });
    try { c = kanvasLabel(bc, { berkas: true }).c; } finally { GESERAN.forEach(function (k, i) { A[k] = lama[i]; }); }
    var q = c.getContext('2d').getImageData(0, 0, c.width, c.height).data, W = Math.floor(c.width / 4), H = Math.floor(c.height / 4), w = Math.ceil(W / 8), b = new Uint8Array(w * H).fill(255);
    for (var y = 0; y < H; y++) for (var x = 0; x < W; x++) { var n = 0; for (var j = 0; j < 4; j++) for (var i = 0; i < 4; i++) if (q[((y * 4 + j) * c.width + x * 4 + i) * 4] < 128) n++; if (n >= 8) b[y * w + (x >> 3)] &= ~(128 >> (x & 7)); }
    return { w: w, h: H, bit: b };
  }
  function dataBt(pilih) {
    var L = [], g = {}, B = []; Object.keys(pilih).sort().forEach(function (bc) { for (var i = 0; i < pilih[bc]; i++) L.push(bc); });
    for (var i = 0; i < L.length; i += A.kolom) { var r = L.slice(i, i + A.kolom), k = r.join(), akhir = B[B.length - 1];
      if (akhir && akhir.k === k) { akhir.kali++; continue; }
      B.push({ k: k, kali: 1, isi: r.map(function (bc, n) { g[bc] = g[bc] || bitLabel(bc); return { x: Math.round((A.tepi + n * (A.lebar + A.jarak)) * 8), w: g[bc].w, h: g[bc].h, bit: g[bc].bit }; }) }); }
    return { lebar: lebarKertas(), tinggi: A.tinggi, jb: A.jb, baris: B, label: L.length };
  }
  function pasangBt() {
    var tes = document.getElementById('lbBtTes'), b = document.getElementById('lbBt'), gt = document.getElementById('lbBtGanti'), kal = document.getElementById('lbBtKal'); if (!tes) return;
    var info = function (t, k) { var e = document.getElementById('lbBtInfo'); if (e) e.innerHTML = t ? '<div class="msg ' + (k || '') + '">' + esc(t) + '</div>' : ''; };
    var jalan = async function (pilih, ganti) {
      if (A.btJalan) return; A.btJalan = true; [tes, b, gt, kal].forEach(function (x) { x.disabled = true; });
      try { var d = dataBt(pilih); d.ganti = ganti; var nm = await window.LabelBT.cetak(d, function (t) { info(t); });
        info(d.label + ' label terkirim ke ' + nm + '. Cek hasilnya: barcode harus terbaca scanner dan pas di dalam stiker. Kalau tidak ada yang keluar, tekan Ganti printer dan pilih nama lain.', 'ok'); }
      catch (e) { info(e.message, 'bad'); }
      await new Promise(function (ok) { setTimeout(ok, 1500); });   // klik dua kali tidak mencetak dua kali
      A.btJalan = false; tes.disabled = gt.disabled = kal.disabled = false; ringkas();
    };
    kal.onclick = async function () {
      if (A.btJalan) return; A.btJalan = true; [tes, b, gt, kal].forEach(function (x) { x.disabled = true; });
      try { var nm = await window.LabelBT.kalibrasi({ lebar: lebarKertas(), tinggi: A.tinggi, jb: A.jb }, function (t) { info(t); }); info('Perintah kalibrasi terkirim ke ' + nm + '. Tunggu kertas berhenti, lalu tekan Tes 1 baris.', 'ok'); }
      catch (e) { info(e.message, 'bad'); }
      await new Promise(function (ok) { setTimeout(ok, 1500); });   // klik dua kali tidak mencetak dua kali
      A.btJalan = false; tes.disabled = gt.disabled = kal.disabled = false; ringkas();
    };
    var satu = function () { var p = {}, bc = barangContoh(); if (bc) p[bc] = A.kolom; return p; };
    tes.onclick = function () { jalan(satu()); }; gt.onclick = function () { jalan(satu(), true); };
    b.onclick = function () { if (jumlahLabel()) jalan(Object.assign({}, A.pilih)); };
  }
  // ----- Foto label (PNG) untuk aplikasi OpenLabel+ (28 Des 2026) -----
  // OpenLabel+ yang dipakai meminta gambar. Satu foto = satu barang. 32 titik gambar per mm = tepat 4 x titik printer (203 dpi, 8 titik per mm), supaya garis barcode tetap tajam.
  // Geseran "Atur posisi cetakan" sengaja tidak ikut; posisi diatur di OpenLabel+.
  function ukuranFoto() { return A.fotoSatu ? [A.lebar, A.tinggi] : [Math.round((A.kolom * A.lebar + (A.kolom - 1) * A.jarak) * 10) / 10, A.tinggi]; }
  // o.berkas: satu label untuk file PDF; geseran "Atur posisi cetakan" ikut, karena filenya dicetak langsung ke printer label.
  function kanvasLabel(bc, o1) {
    var berkas = !!(o1 && o1.berkas), satu = berkas || A.fotoSatu, P = 32, W = A.lebar, H = A.tinggi, x = A.data.filter(function (d) { return d.bc === bc; })[0], uk = berkas ? [W, H] : ukuranFoto();
    var gT = berkas ? [A.gx + A.tx, A.gy + A.ty] : [0, 0], gB = (berkas ? [A.gx + A.bx, A.gy + A.by] : [0, 0]).map(function (v) { return Math.round(v * 8) * 4; });   // barcode digeser per titik printer supaya garisnya tetap tajam
    if (!x) throw new Error('Barang tidak ditemukan.');
    if (!window.JsBarcode) throw new Error('Pembuat barcode belum termuat. Muat ulang halaman lalu coba lagi.');
    var c = document.createElement('canvas'); c.width = Math.round(uk[0] * P); c.height = Math.round(uk[1] * P);
    var g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.fillStyle = '#000'; g.textAlign = 'center'; g.textBaseline = 'middle';
    var o = {}; window.JsBarcode(o, bc, { format: 'CODE128' }); var garis = o.encodings.map(function (e) { return e.data; }).join('');
    var titik = [3, 2, 1].filter(function (k) { return (garis.length + 20) * k * 0.125 <= W; })[0] || 1, lg = titik * P / 8;
    var kecil = H < 20, adaNo = H >= 12, lt = berkas ? lebarTulisan() : W - (kecil ? 1.6 : 4), d = duaBaris(x) || [x.k, String(x.w || '')], m = hurufDasar();
    var f = [hurufMuat(d[0], lt, m), d[1] ? hurufMuat(d[1], lt, m + (kecil ? 1 : 2)) : 0].map(function (v) { return v * 0.3528; }), hNo = adaNo ? (kecil ? 2.2 : 2.8) : 0, tepi = kecil ? (berkas ? 1.3 : 0.6) : 1.4;
    var hBar = Math.max(3, H - 2 * tepi - f[0] - f[1] - hNo - 0.4);
    for (var n = 0; n < (satu ? 1 : A.kolom); n++) {
      var x0 = Math.round(n * (W + A.jarak) * P), cx = x0 + W * P / 2, y = tepi;
      [0, 1].forEach(function (i) { if (!d[i]) return; g.font = 'bold ' + f[i] * P + 'px Arial, Helvetica, sans-serif'; g.fillText(d[i], cx + gT[0] * P, (y + f[i] / 2 + gT[1]) * P); y += f[i]; });
      y += 0.4; var kiri = Math.round((cx - garis.length * lg / 2) / 4) * 4;
      for (var b = 0; b < garis.length; b++) if (garis[b] === '1') g.fillRect(kiri + gB[0] + b * lg, Math.round(y * P) + gB[1], lg, Math.round(hBar * P));
      if (adaNo) { g.font = (hNo - 0.6) * P + 'px Arial, Helvetica, sans-serif'; g.fillText(bc, cx + gT[0] * P, (y + hBar + hNo / 2 + gT[1]) * P); }
    }
    // hitam putih murni: printer termal tidak punya abu-abu
    var im = g.getImageData(0, 0, c.width, c.height), q = im.data; for (var i = 0; i < q.length; i += 4) q[i] = q[i + 1] = q[i + 2] = q[i] < 140 ? 0 : 255; g.putImageData(im, 0, 0);
    return { c: c, x: x, tulis: d };
  }
  // Ukuran asli (mm) dititipkan di PNG (pHYs, 32000 titik per meter), supaya aplikasi yang membacanya langsung memakai ukuran yang benar.
  async function pngUkuran(c) {
    var blob = await new Promise(function (ok) { c.toBlob(ok, 'image/png'); }), a = new Uint8Array(await blob.arrayBuffer()), k = new Uint8Array(21), v = new DataView(k.buffer), crc = -1;
    v.setUint32(0, 9); k.set([112, 72, 89, 115], 4); v.setUint32(8, 32000); v.setUint32(12, 32000); k[16] = 1;
    for (var i = 4; i < 17; i++) { crc ^= k[i]; for (var j = 0; j < 8; j++) crc = (crc >>> 1) ^ (crc & 1 ? 0xEDB88320 : 0); }
    v.setUint32(17, (crc ^ -1) >>> 0);
    return new Blob([a.slice(0, 33), k, a.slice(33)], { type: 'image/png' });
  }
  async function unduhFoto(bc) {
    var r = kanvasLabel(bc), blob = await pngUkuran(r.c), url = URL.createObjectURL(blob), a = document.createElement('a'), L = document.getElementById('lbFotoLihat');
    a.href = url; a.download = ('Label ' + r.tulis.join(' ') + ' ' + bc + (A.fotoSatu ? '' : ' isi ' + A.kolom)).replace(/[^\w .-]+/g, ' ').replace(/ +/g, ' ').trim() + '.png';
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(url); }, 60000);
    document.getElementById('lbPesan').innerHTML = '<div class="msg ok">Foto terunduh: ' + esc(a.download) + '</div>';
    if (L) L.innerHTML = '<img alt="Foto label ' + esc(r.tulis.join(' ')) + '" src="' + r.c.toDataURL() + '" style="display:block;margin-top:10px;max-width:100%;width:' + (A.fotoSatu ? 260 : 760) + 'px;border:1px solid var(--garis,#d9e0ea)">';
  }
  async function fotoBanyak() {
    var K = Object.keys(A.pilih).sort(), tb = this;
    if (!K.length) { alertTeks('Isi dulu jumlah label pada barang yang mau diunduh fotonya.'); return; }
    if (K.length > 20) { alertTeks('Paling banyak 20 foto sekali unduh. Sekarang terisi ' + K.length + ' barang.'); return; }
    tb.disabled = true;
    try { for (var i = 0; i < K.length; i++) { await unduhFoto(K[i]); await new Promise(function (ok) { setTimeout(ok, 400); }); }
      document.getElementById('lbPesan').innerHTML = '<div class="msg ok">' + K.length + ' foto diunduh. Kalau browser bertanya soal unduhan banyak file, pilih Izinkan.</div>'; } catch (e) { alertTeks(e.message); }
    tb.disabled = false;
  }
  // ----- Kirim ke OpenLabel+ (29 Des 2026) -----
  // Template "Label Moscow 20x10" di OpenLabel+ membaca satu berkas tetap: Label Moscow.csv (Baris 1, Baris 2, Barcode; satu baris = satu label).
  // Aplikasi menimpa berkas itu, lalu di OpenLabel+ cukup Refresh dan Print. Lokasi berkas dipilih sekali dan diingat browser (IndexedDB); browser yang tidak mendukung: unduhan biasa.
  function isiCsv(pilih) {
    var P = {}, ck = function (t) { t = String(t == null ? '' : t); return /[",\r\n]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t; }, B = ['Baris 1,Baris 2,Barcode']; A.data.forEach(function (x) { P[x.bc] = x; });
    Object.keys(pilih).sort().forEach(function (bc) { var x = P[bc]; if (!x) return; var d = duaBaris(x) || [x.k, String(x.w || '')], b = [d[0], d[1], bc].map(ck).join(','); for (var i = 0; i < pilih[bc]; i++) B.push(b); });
    return B.join('\r\n') + '\r\n';
  }
  function simpanan(mode, kerja) {
    return new Promise(function (ok, gagal) { var r = indexedDB.open('labelMoscow', 1); r.onupgradeneeded = function () { r.result.createObjectStore('berkas'); }; r.onerror = function () { gagal(r.error); };
      r.onsuccess = function () { var q = kerja(r.result.transaction('berkas', mode).objectStore('berkas')); q.onsuccess = function () { ok(q.result); r.result.close(); }; q.onerror = function () { gagal(q.error); r.result.close(); }; }; });
  }
  async function kirimOpenLabel(e) {
    var n = jumlahLabel(), tb = document.getElementById('lbKirimOl'), H = document.getElementById('lbHasil'), isi = isiCsv(A.pilih), lama = null, h = null, ganti = e && e.pilihUlang; if (!n || tb.disabled) return;
    tb.disabled = true; document.getElementById('lbPesan').innerHTML = '';
    try {
      if (window.showSaveFilePicker) {
        if (!ganti) try { lama = await simpanan('readonly', function (s) { return s.get('csv'); }); } catch (x) { }
        if (lama && (await lama.queryPermission({ mode: 'readwrite' }) === 'granted' || await lama.requestPermission({ mode: 'readwrite' }) === 'granted')) h = lama;
        if (!h) { h = await window.showSaveFilePicker({ suggestedName: 'Label Moscow.csv', startIn: 'downloads', types: [{ description: 'Data label', accept: { 'text/csv': ['.csv'] } }] }); try { await simpanan('readwrite', function (s) { return s.put(h, 'csv'); }); } catch (x) { } }
        var w = await h.createWritable(); await w.write(isi); await w.close();
      } else { var a = document.createElement('a'), u = URL.createObjectURL(new Blob([isi], { type: 'text/csv' })); a.href = u; a.download = 'Label Moscow.csv'; document.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(u); }, 60000); }
      var s4 = n % A.kolom;
      H.innerHTML = '<div class="msg ok" style="margin:0 0 12px"><b>' + n.toLocaleString('id-ID') + ' label terkirim ke ' + esc(h ? h.name : 'Label Moscow.csv') + '.</b><br>Sekarang di OpenLabel+: buka template Label Moscow 20x10, tekan <b>Refresh</b> dua kali, lalu <b>Print</b>. Pilih printer Xprinter XP-420B dan isi Print range <b>1 sampai ' + n + '</b>.' +
        (s4 ? '<br>Baris terakhir tidak penuh, ' + (A.kolom - s4) + ' stiker kosong.' : '') + (h ? '<div style="margin-top:8px"><button type="button" class="tbl" id="lbOlGanti">Ganti lokasi berkas</button></div>' : '') + '</div>';
      var gb = document.getElementById('lbOlGanti'); if (gb) gb.onclick = function () { kirimOpenLabel({ pilihUlang: true }); };
    } catch (x) { if (x && x.name !== 'AbortError') alertTeks(/NoModificationAllowed|locked|InvalidState/i.test(x.name + x.message) ? 'Berkas Label Moscow.csv sedang terbuka di Excel. Tutup dulu, lalu coba lagi.' : 'Belum terkirim: ' + x.message); }
    tb.disabled = false; ringkas();
  }
  // ----- Satu file PDF berisi semua label (29 Des 2026) -----
  // Satu halaman = beberapa baris label (barisHal), ukurannya sama dengan Paper size di driver. Tiap barang digambar sekali lalu dipakai berulang, jadi file tetap kecil walau labelnya ribuan.
  function muatPdf() {
    if (window.PDFLib) return Promise.resolve();
    return new Promise(function (ok, gagal) { var s = document.createElement('script'); s.src = 'pdf-lib.min.js?v=1'; s.onload = ok; s.onerror = function () { s.remove(); gagal(new Error('Pembuat PDF gagal dimuat. Periksa internet lalu coba lagi.')); }; document.head.appendChild(s); });
  }
  async function buatBerkas(pilih, kabar) {
    await muatPdf(); var K = Object.keys(pilih).sort(), doc = await PDFLib.PDFDocument.create(), mm2 = 72 / 25.4, urut = [], W = A.lebar, H = A.tinggi, kol = A.kolom;
    for (var i = 0; i < K.length; i++) {
      var r = kanvasLabel(K[i], { berkas: true }), b = await new Promise(function (ok) { r.c.toBlob(ok, 'image/png'); }), im = await doc.embedPng(await b.arrayBuffer());
      for (var n = 0; n < pilih[K[i]]; n++) urut.push(im);
      if (kabar) kabar(i + 1, K.length); if (i % 10 === 9) await new Promise(function (ok) { setTimeout(ok, 0); });
    }
    var LK = lebarKertas(), TH = tinggiKertas(), bh = barisHal(), hal = null;
    urut.forEach(function (im, i) { var k = i % kol, b1 = Math.floor(i / kol) % bh; if (!k && !b1) hal = doc.addPage([LK * mm2, TH * mm2]); hal.drawImage(im, { x: (A.tepi + k * (W + A.jarak)) * mm2, y: (TH - (b1 + 1) * H - b1 * A.jb) * mm2, width: W * mm2, height: H * mm2 }); });
    doc.setTitle('Label barcode'); return { isi: await doc.save(), label: urut.length, barang: K.length, baris: doc.getPageCount() };
  }
  async function simpanBerkas() {
    if (A.buat) return; var tb = document.getElementById('lbBerkas'), n = jumlahLabel(), H = document.getElementById('lbHasil'); if (!n) return;
    if (n > 8000) { alertTeks('Paling banyak 8.000 label dalam satu file. Sekarang terisi ' + n.toLocaleString('id-ID') + '. Bagi jadi beberapa file.'); return; }
    A.buat = true; tb.disabled = true; tb.textContent = 'Menyiapkan file…'; document.getElementById('lbPesan').innerHTML = '';
    try {
      var r = await buatBerkas(Object.assign({}, A.pilih), function (a, b) { tb.textContent = 'Menyiapkan ' + a + ' dari ' + b + ' barang…'; });
      if (A.urlBerkas) URL.revokeObjectURL(A.urlBerkas); A.urlBerkas = URL.createObjectURL(new Blob([r.isi], { type: 'application/pdf' }));
      var t = new Date(Date.now() + 8 * 3600e3).toISOString(), nama = 'Label barcode ' + t.slice(0, 10) + ' ' + t.slice(11, 16).replace(':', '.') + ' - ' + r.label + ' label.pdf', a = document.createElement('a');
      a.href = A.urlBerkas; a.download = nama; document.body.appendChild(a); a.click(); a.remove();
      if (H) H.innerHTML = '<div class="msg ok" style="margin:0 0 12px"><b>File tersimpan: ' + esc(nama) + '</b><br>' + r.barang + ' barang, ' + r.label.toLocaleString('id-ID') + ' label, ' + r.baris.toLocaleString('id-ID') + ' lembar. Saat mencetak: Paper size ' + teksKertas() + ', skala 100% (Actual size). Cetak halaman 1 dulu, cek posisinya, baru sisanya.' +
        '<div style="margin-top:8px"><a class="tbl" href="' + A.urlBerkas + '" target="_blank" rel="noopener" style="text-decoration:none">Buka file</a></div><small style="display:block;margin-top:8px">Mau dicetak sekarang? Lebih aman pakai tombol Cetak di atas: kalau ukuran kertasnya salah, pratinjaunya memberi tahu. File PDF tidak bisa mengecek itu.</small></div>';
    } catch (e) { alertTeks('File gagal dibuat: ' + e.message); }
    A.buat = false; ringkas();
  }
  function alertTeks(t) { var m = document.getElementById('lbPesan'); if (m) m.innerHTML = '<div class="msg bad">' + esc(t) + '</div>'; }

  window.LabelBarcode = { gambar: function (el, sb) { A.el = el; A.sb = sb; if (A.data) gambar(); else { el.innerHTML = '<div class="ksg">Memuat daftar barcode…</div>'; muat(); } }, _html: halamanCetak, _foto: kanvasLabel, _berkas: buatBerkas, _csv: isiCsv, _bt: dataBt, _A: A };
})();
