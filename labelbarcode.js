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

  var A = { el: null, sb: null, data: null, cari: '', kat: '', pilih: {}, lebar: Number(ambil('lbLebar', 20)) || 20, tinggi: Number(ambil('lbTinggi', 10)) || 10,
    kolom: Number(ambil('lbKolom', 4)) || 4, jarak: Number(ambil('lbJarak', 2)), tepi: Number(ambil('lbTepi2', 0)),
    gx: Number(ambil('lbGeserX2', -0.5)), gy: Number(ambil('lbGeserY2', 0)) };   // geser cetakan (mm): diukur dari hasil cetak 22 Des di XP-420B dengan stock 86 x 10 mm (sisa kertas kiri & kanan 2 mm)
  if (!isFinite(A.gx)) A.gx = -0.5; if (!isFinite(A.gy)) A.gy = 0;
  if (!isFinite(A.jarak)) A.jarak = 2; if (!isFinite(A.tepi)) A.tepi = 0;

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
    return '<div class="gulir" style="max-height:520px;overflow:auto"><table class="tabel"><thead><tr><th>Barang</th><th>Warna</th><th>Tulisan di label</th><th>No. barcode</th><th class="r">Jumlah label</th></tr></thead><tbody>' +
      B.map(function (x) {
        return '<tr><td><b>' + esc(x.k) + '</b> ' + esc(x.n) + '</td><td>' + (x.w ? esc(x.w) + (x.off ? ' <small>(nonaktif)</small>' : '') : '–') + '</td><td>' + esc(tulisan(x)) + '</td><td>' + esc(x.bc) + '</td>' +
          '<td class="r"><input class="isian" type="number" min="0" max="500" step="1" inputmode="numeric" data-lb="' + esc(x.bc) + '" value="' + (A.pilih[x.bc] || '') + '" placeholder="0" style="width:84px;text-align:right" aria-label="Jumlah label ' + esc(x.k + ' ' + x.w) + '"></td></tr>';
      }).join('') + '</tbody></table></div>';
  }
  function pasangTabel() {
    A.el.querySelectorAll('[data-lb]').forEach(function (i) {
      i.oninput = function () {
        var n = Math.max(0, Math.min(500, Math.floor(Number(i.value) || 0))), k = i.getAttribute('data-lb');
        if (n) A.pilih[k] = n; else delete A.pilih[k];
        ringkas();
      };
    });
  }
  function ringkas() {
    var n = jumlahLabel(), b = document.getElementById('lbCetak');
    if (b) { b.disabled = !n; b.textContent = n ? 'Cetak ' + n + ' label' : 'Cetak label'; }
  }

  function gambar() {
    if (!document.getElementById('lbCss')) { var st = document.createElement('style'); st.id = 'lbCss';
      st.textContent = '.lb-atur{display:flex;flex-wrap:wrap;gap:10px;align-items:flex-end}.lb-atur label{font-size:12.5px;font-weight:600;display:flex;flex-direction:column;gap:4px}.lb-atur .isian{width:auto;min-width:120px;margin:0}';
      document.head.appendChild(st); }
    var kat = []; A.data.forEach(function (x) { if (x.kat && kat.indexOf(x.kat) === -1) kat.push(x.kat); });
    var h = '<div id="lbPesan"></div><div class="cd"><div class="kpl"><h3>Label barcode</h3><span class="sb">' + A.data.length + ' label (per barang dan warna)</span></div>' +
      '<p class="sb" style="margin:0 0 10px">Tiap barang dan warna punya nomor barcode sendiri yang tidak berubah. Isi jumlah label yang mau dicetak, lalu tekan Cetak. ' +
      'Kalau cetakan kurang ke tengah, ubah "Geser ke kanan" / "Geser ke bawah" (angka minus = ke kiri / ke atas). Di jendela cetak: Layout "Portrait", Paper size = ukuran label yang dibuat di driver printer (sama dengan "Ukuran kertas" di bawah), Margins "None", Scale 100, Headers and footers tidak dicentang.</p>' +
      '<div class="lb-atur"><label>Lebar label (mm)<input class="isian" type="number" id="lbLebar" min="15" max="110" step="0.5" value="' + A.lebar + '" style="width:90px"></label>' +
      '<label>Tinggi label (mm)<input class="isian" type="number" id="lbTinggi" min="8" max="110" step="0.5" value="' + A.tinggi + '" style="width:90px"></label>' +
      '<label>Label per baris<input class="isian" type="number" id="lbKolom" min="1" max="6" value="' + A.kolom + '" style="width:90px"></label>' +
      '<label>Jarak antar label (mm)<input class="isian" type="number" id="lbJarak" min="0" max="10" step="0.5" value="' + A.jarak + '" style="width:90px"></label>' +
      '<label>Tepi kiri &amp; kanan (mm)<input class="isian" type="number" id="lbTepi" min="0" max="10" step="0.5" value="' + A.tepi + '" style="width:90px"></label>' +
      '<label>Geser ke kanan (mm)<input class="isian" type="number" id="lbGeserX" min="-6" max="6" step="0.5" value="' + A.gx + '" style="width:90px"></label>' +
      '<label>Geser ke bawah (mm)<input class="isian" type="number" id="lbGeserY" min="-6" max="6" step="0.5" value="' + A.gy + '" style="width:90px"></label>' +
      '<label>Kategori<select class="isian" id="lbKat"><option value="">Semua</option>' + kat.map(function (k) { return '<option' + (k === A.kat ? ' selected' : '') + '>' + esc(k) + '</option>'; }).join('') + '</select></label>' +
      '<label>Cari<input class="isian" type="search" id="lbCari" placeholder="Kode, nama, warna" value="' + esc(A.cari) + '"></label></div>' +
      '<p class="sb" id="lbKertas" style="margin:8px 0 0"></p>' +
      '<div style="display:flex;gap:8px;flex-wrap:wrap;margin:10px 0"><button type="button" class="tbl pri" id="lbCetak" disabled>Cetak label</button>' +
      '<button type="button" class="tbl" id="lbSatu">Isi 1 untuk semua yang tampil</button><button type="button" class="tbl" id="lbKosong">Kosongkan</button></div>' +
      '<div id="lbTabel">' + tabel() + '</div></div>';
    A.el.innerHTML = h;
    var ulang = function () { document.getElementById('lbTabel').innerHTML = tabel(); pasangTabel(); ringkas(); };
    pasangTabel(); ringkas();
    document.getElementById('lbCari').oninput = function () { A.cari = this.value; ulang(); };
    document.getElementById('lbKat').onchange = function () { A.kat = this.value; ulang(); };
    var atur = function (id, kunci, min, max, awal, bulat) {
      document.getElementById(id).onchange = function () { var v = Number(this.value); if (!isFinite(v) || this.value === '') v = awal; v = Math.max(min, Math.min(max, bulat ? Math.round(v) : v)); A[kunci] = v; this.value = v; simpan(/^lb(Tepi|Geser[XY])$/.test(id) ? id + '2' : id, v); ukuranKertas(); };
    };
    atur('lbLebar', 'lebar', 15, 110, 20); atur('lbTinggi', 'tinggi', 8, 110, 10); atur('lbKolom', 'kolom', 1, 6, 4, true); atur('lbJarak', 'jarak', 0, 10, 2); atur('lbTepi', 'tepi', 0, 10, 0); atur('lbGeserX', 'gx', -6, 6, -0.5); atur('lbGeserY', 'gy', -6, 6, 0);
    ukuranKertas();
    document.getElementById('lbSatu').onclick = function () { tampil().forEach(function (x) { if (!A.pilih[x.bc]) A.pilih[x.bc] = 1; }); ulang(); };
    document.getElementById('lbKosong').onclick = function () { A.pilih = {}; ulang(); };
    document.getElementById('lbCetak').onclick = cetak;
  }

  // Ukuran kertas = satu baris label: tepi + (lebar x jumlah per baris) + jarak di antaranya; tinggi = tinggi satu label.
  function lebarKertas() { return Math.round((A.tepi * 2 + A.kolom * A.lebar + (A.kolom - 1) * A.jarak) * 10) / 10; }
  function ukuranKertas() { var e = document.getElementById('lbKertas'); if (e) e.textContent = 'Ukuran kertas (Paper size) di driver printer: ' + String(lebarKertas()).replace('.', ',') + ' × ' + String(A.tinggi).replace('.', ',') + ' mm (satu baris berisi ' + A.kolom + ' label).'; }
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
  function halamanCetak() {
    var W = A.lebar, H = A.tinggi, peta = {}, sel = [], isi = '';
    A.data.forEach(function (x) { peta[x.bc] = x; });
    var kecil = H < 20, adaNama = H >= 22, adaNo = H >= 12;   // label 10 mm: baris nomor dibuang supaya barcode cukup tinggi
    var hTeks = (kecil ? 2.2 : 3.4) + (adaNama ? 2.4 : 0) + (adaNo ? (kecil ? 2.2 : 2.8) : 0);
    var hBar = Math.max(4, H - hTeks - (kecil ? 1.4 : 3));
    var fA = kecil ? 5.5 : W >= 40 ? 9 : 7.5;
    Object.keys(A.pilih).sort().forEach(function (bc) {
      var x = peta[bc]; if (!x) return;
      var svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      window.JsBarcode(svg, bc, { format: 'CODE128', displayValue: false, margin: 0, width: 1, height: 40 });
      var modul = parseFloat(svg.getAttribute('width')) || 68;
      var titik = [3, 2, 1].filter(function (k) { return (modul + 20) * k * 0.125 <= W; })[0] || 1;   // + ruang kosong 10 garis di kiri & kanan
      var lb = Math.round(modul * titik * 0.125 * 1000) / 1000;
      svg.setAttribute('preserveAspectRatio', 'none'); svg.setAttribute('shape-rendering', 'crispEdges'); svg.removeAttribute('width'); svg.removeAttribute('height'); svg.removeAttribute('style');
      var dua = duaBaris(x), judul, tb = hBar;
      if (dua) {
        var lt = W - (kecil ? 1.6 : 4), f1 = hurufMuat(dua[0], lt, kecil ? 5.5 : fA), f2 = hurufMuat(dua[1], lt, kecil ? 6.5 : fA + 2);
        judul = '<div class="a" style="font-size:' + f1 + 'pt;line-height:1">' + esc(dua[0]) + '</div><div class="a" style="font-size:' + f2 + 'pt;line-height:1">' + esc(dua[1]) + '</div>';
        tb = Math.round(Math.max(4, H - (f1 + f2) * 0.3528 - (adaNo ? (kecil ? 2.2 : 2.8) : 0) - (kecil ? 1.4 : 3.3)) * 10) / 10;
      }
      var jd = muatkan(x.k, x.w, W - (kecil ? 1.2 : 4), fA);
      var satu = '<div class="lb">' + (dua ? judul : '<div class="a"' + (jd.f !== fA ? ' style="font-size:' + jd.f + 'pt"' : '') + '>' + esc(jd.t) + '</div>' + (adaNama ? '<div class="n">' + esc(x.n) + '</div>' : '')) +
        '<div class="b" style="width:' + lb + 'mm;height:' + tb + 'mm">' + svg.outerHTML + '</div>' + (adaNo ? '<div class="c">' + esc(bc) + '</div>' : '') + '</div>';
      for (var i = 0; i < A.pilih[bc]; i++) sel.push(satu);
    });
    for (var r = 0; r < sel.length; r += A.kolom) isi += '<div class="br">' + sel.slice(r, r + A.kolom).join('') + '</div>';
    return '<!doctype html><html lang="id"><head><meta charset="utf-8"><title>Label barcode</title><style>' +
      '@page{margin:0}*{box-sizing:border-box}html,body{margin:0;padding:0;font-family:Arial,Helvetica,sans-serif;color:#000}' +
      '.br{width:' + lebarKertas() + 'mm;height:' + H + 'mm;padding:0 ' + A.tepi + 'mm;display:flex;gap:' + A.jarak + 'mm;overflow:hidden;page-break-after:always;break-after:page}' +
      '.lb>*{transform:translate(' + A.gx + 'mm,' + A.gy + 'mm)}' +
      '.lb{flex:0 0 ' + W + 'mm;width:' + W + 'mm;height:' + H + 'mm;padding:' + (kecil ? '.5mm 0' : '1.2mm 2mm') + ';overflow:visible;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center}' +
      '.a{font-size:' + fA + 'pt;font-weight:700;line-height:1.05;white-space:nowrap;overflow:hidden;max-width:100%}' +
      '.n{font-size:6pt;line-height:1.05;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%}' +
      '.b{height:' + hBar + 'mm;margin:' + (kecil ? '.3mm 0 .2mm' : '.6mm 0 .3mm') + '}.b svg{width:100%;height:100%;display:block}' +
      '.c{font-size:' + (kecil ? 5 : 7) + 'pt;letter-spacing:.5px;line-height:1}' +
      '@media screen{body{background:#ddd;padding:12px}.br{margin:0 auto 8px}.lb{background:#fff}}' +
      '</style></head><body>' + isi + '<script>window.onload=function(){setTimeout(function(){window.print()},200)}<\/script></body></html>';
  }
  function cetak() {
    if (!window.JsBarcode) { alertTeks('Pembuat barcode belum termuat. Muat ulang halaman lalu coba lagi.'); return; }
    var w = window.open('', '_blank');
    if (!w) { alertTeks('Jendela cetak diblokir browser. Izinkan pop-up untuk halaman ini lalu coba lagi.'); return; }
    w.document.open(); w.document.write(halamanCetak()); w.document.close();
  }
  function alertTeks(t) { var m = document.getElementById('lbPesan'); if (m) m.innerHTML = '<div class="msg bad">' + esc(t) + '</div>'; }

  window.LabelBarcode = { gambar: function (el, sb) { A.el = el; A.sb = sb; if (A.data) gambar(); else { el.innerHTML = '<div class="ksg">Memuat daftar barcode…</div>'; muat(); } }, _html: halamanCetak, _A: A };
})();
