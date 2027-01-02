/* =====================================================================
   UBAH RESEP (aplikasi Staf Bahan Baku) - 29 Des 2026, SQL 403
   Ubah takaran / bahan di resep bahan jadi, mixing warna, dan mixing pigment. Resep lama selalu disimpan di riwayat dan bisa dipakai lagi.
   Perubahan dari staf menunggu ACC manajemen (sql/404): di sini dan di Master Data > Persetujuan > Perubahan resep.
   Data: rpc bbk_resep_data, bbk_resep_ubah, bbk_resep_ajuan, bbk_resep_putus. ResepBB.gambar(el, sb, { nama }); Master Data: muatSetuju, menunggu, gambarSetuju
   ===================================================================== */
(function () {
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function f(n) { n = Math.round((Number(n) || 0) * 10000) / 10000; var p = String(n).split('.'); return p[0].replace(/\B(?=(\d{3})+(?!\d))/g, '.') + (p[1] ? ',' + p[1] : ''); }
  function isian(n) { return n === '' || n == null ? '' : String(n).replace('.', ','); }
  // Koma = desimal. Titik ribuan (1.500) ditolak karena bisa terbaca 1,5.
  function angka(v) { var s = String(v == null ? '' : v).trim(); if (!/^\d+([.,]\d+)?$/.test(s) || /^\d{1,3}\.\d{3}$/.test(s)) return NaN; return Number(s.replace(',', '.')); }
  function gram(x) { return (x.s === 'kg' ? 1000 : 1) * (Number(x.q) || 0); }
  function berat(g) { return g >= 1000 ? f(g / 1000) + ' kg' : f(g) + ' gram'; }
  var CSS = '.rsb{max-width:820px}.rsb .kt{background:#fff;border:1px solid #e3e7ee;border-radius:14px;padding:14px 16px;margin-bottom:12px}.rsb h3{margin:0 0 6px;font-size:16px}.rsb .kc{font-size:13px;color:#5b6777;line-height:1.45}' +
    '.rsb input,.rsb select{box-sizing:border-box;padding:10px 11px;border:1px solid #cfd8e3;border-radius:9px;font:inherit;font-size:16px;background:#fff;max-width:100%;min-width:0}.rsb label{display:block;font-size:13px;color:#5b6777;margin-top:10px}.rsb label input{width:100%;margin-top:3px}' +
    '.rsb .bt{padding:12px 16px;border:1px solid #1a78a0;border-radius:10px;background:#1a78a0;color:#fff;font:inherit;font-weight:700;cursor:pointer}.rsb .b2{padding:10px 13px;border:1px solid #cfd8e3;border-radius:9px;background:#fff;font:inherit;font-weight:700;font-size:14px;color:#33415c;cursor:pointer}.rsb .b2.no{color:#a12b1f}' +
    '.rsb button[disabled]{opacity:.55}.rsb .b2[aria-pressed="true"]{background:#0C1F40;border-color:#0C1F40;color:#fff}.rsb .ak{display:flex;flex-wrap:wrap;gap:8px;align-items:center}' +
    '.rsb .ps{display:flex;justify-content:space-between;gap:10px;width:100%;text-align:left;padding:11px 2px;border:0;border-top:1px solid #eef1f5;background:none;font:inherit;cursor:pointer;color:inherit}.rsb .ps:hover{background:#f6f9fc}' +
    '.rsb .br{display:grid;grid-template-columns:minmax(0,1fr) 104px 92px auto;gap:8px;align-items:center;padding:8px 0;border-top:1px solid #eef1f5}.rsb .br input{text-align:right;font-weight:700}.rsb .br.sl select:first-child,.rsb .br.sl input{border-color:#d43b3b}' +
    '.rsb .ms{margin:0 0 12px;padding:11px 13px;border-radius:9px;line-height:1.45}.rsb .ms.ok{background:#e6f4ea;color:#14532d}.rsb .ms.bad{background:#fde8e6;color:#8c1d13}.rsb .ms.wr{background:#fff3dc;color:#6b4200}' +
    '.rsb table{width:100%;border-collapse:collapse;font-size:14px;margin-top:8px}.rsb th,.rsb td{padding:7px 6px;border-top:1px solid #eef1f5;text-align:left;vertical-align:top}.rsb .r{text-align:right;white-space:nowrap}.rsb tr.ub td{background:#fff8e8}.rsb tr.ub td:first-child{font-weight:700}.rsb details{border-top:1px solid #eef1f5;padding:9px 0}.rsb summary{cursor:pointer}' +
    '@media(max-width:560px){.rsb .br{grid-template-columns:1fr 84px auto}.rsb .br select:first-child{grid-column:1/-1}}';
  var NJ = { jadi: 'Bahan jadi', warna: 'Mixing warna', pigment: 'Mixing pigment' };
  var S = { d: null, jenis: 'jadi', cari: '', buka: null, isi: [], periksa: false, pesan: null, sibuk: false, al: '', nama: '', bNm: '', bKel: '' };
  function kelompok(x) { return x.j === 'resep' ? 'jadi' : /pigment|pigmen/i.test(x.kel) ? 'pigment' : 'warna'; }
  function satu() { if (S.buka === 'BARU') return { j: 'warna', id: '', n: S.bNm.trim() || 'Warna baru', kel: S.bKel, sid: 'baru', isi: [], baru: true }; return S.d.resep.filter(function (x) { return x.j + x.id === S.buka; })[0]; }
  function salin(L) { return L.map(function (x) { return { t: x.t, k: x.k, q: isian(x.q), s: x.s }; }); }
  function namaBahan(x) { var L = x.t === 'jadi' ? S.d.jadi : S.d.bahan, b = L.filter(function (z) { return z.k === x.k; })[0]; return b ? b.n : x.n || x.k; }
  function bersih() { return S.isi.map(function (x) { return { t: x.t, k: x.k, n: namaBahan(x), q: angka(x.q), s: x.s }; }); }

  async function muat() {
    var r, q; try { var h = await Promise.all([S.sb.rpc('bbk_resep_data'), S.sb.rpc('bbk_resep_ajuan')]); r = h[0]; q = h[1]; } catch (e) { r = { error: { message: 'internet terputus' } }; }
    if (!r.error && q && (q.error || !q.data || !q.data.ok)) r = { error: { message: 'Daftar ajuan resep gagal dimuat.' } };
    if (!r.error) S.aj = q.data;
    if (r.error || !r.data || !r.data.ok) { S.gagal = (r.data && r.data.pesan) || (r.error && r.error.message) || 'Gagal memuat.'; } else { S.gagal = ''; S.d = r.data; if (S.buka && S.buka !== 'BARU' && !satu()) S.buka = null; }
    gambar();
  }
  function layarDaftar() {
    var T = S.aj.rows.filter(function (x) { return x.st === 'Menunggu'; }), P = S.aj.rows.filter(function (x) { return x.st === 'Ditolak'; }).slice(0, 5);
    return (T.length ? '<div class="kt"><h3>Menunggu ACC manajemen Moscow Supplies</h3>' + T.map(function (x) { return kartuAjuan(x, S.aj.mgmt); }).join('') + '</div>' : '') + '<div class="kt"><h3>Pilih resep yang mau diubah</h3><div class="ak">' + Object.keys(NJ).map(function (k) { return '<button type="button" class="b2" data-jenis="' + k + '" aria-pressed="' + (S.jenis === k) + '">' + NJ[k] + '</button>'; }).join('') + '</div>' +
      (S.jenis !== 'jadi' ? '<button type="button" class="b2" data-baru style="margin-top:10px">+ Tambah ' + (S.jenis === 'warna' ? 'warna' : 'pigment campuran') + ' baru</button>' : '') +
      (S.jenis === 'warna' && (S.d.kosong || []).length ? '<div class="ms wr" style="margin:10px 0 0">Ada di produk tapi belum punya resep, jadi produksinya belum memotong stok bahan:<div class="ak" style="margin-top:8px">' + S.d.kosong.map(function (x, i) { return '<button type="button" class="b2" data-kosong="' + i + '">' + esc(x.w) + ' (' + esc(x.kel) + ')</button>'; }).join('') + '</div></div>' : '') +
      '<input id="rsbCari" type="search" placeholder="Cari nama resep atau bahan" value="' + esc(S.cari) + '" style="width:100%;margin:10px 0 4px"><div id="rsbDaftar"></div></div>' +
      '<div class="kt"><h3>Riwayat penggantian resep</h3>' + riwayat(S.d.riwayat.slice(0, 40), true) + '</div>' +
      (P.length ? '<div class="kt"><h3>Ajuan yang ditolak</h3>' + P.map(function (x) { return '<details><summary><b>' + esc(x.n) + '</b> · ' + esc(x.pw) + '<div class="kc">Alasan ditolak: ' + esc(x.cat || '-') + '</div></summary>' + banding(x.lama, x.baru) + '</details>'; }).join('') + '</div>' : '');
  }
  function kartuAjuan(x, mgmt) {
    return '<div style="border-top:1px solid #eef1f5;padding:10px 0"><b>' + esc(x.n) + '</b>' + (x.lama.length ? '' : ' · warna baru') + '<div class="kc">' + esc(x.w) + ' · ' + esc(x.o) + ' · alasan: ' + esc(x.al || '-') + '</div>' + banding(x.lama, x.baru) +
      (mgmt ? '<input data-cat="' + x.id + '" maxlength="200" placeholder="Catatan (wajib kalau ditolak)" style="width:100%;margin:8px 0"><div class="ak"><button type="button" class="bt" data-putus="setuju" data-id="' + x.id + '">Setujui</button><button type="button" class="b2 no" data-putus="tolak" data-id="' + x.id + '">Tolak</button></div>'
        : '<button type="button" class="b2 no" data-putus="batal" data-id="' + x.id + '" style="margin-top:8px">Batalkan ajuan</button>') + '</div>';
  }
  // Dipakai di sini dan di Master Data. wadah = elemen yang memuat kolom catatan. Hasil: ['ok'|'bad', pesan] atau null bila dibatalkan.
  var putusSibuk = false;
  async function putuskan(sb, wadah, t, nama) {
    if (putusSibuk) return null; var id = t.getAttribute('data-id'), ak = t.getAttribute('data-putus'), c = wadah.querySelector('[data-cat="' + id + '"]'), cat = c ? c.value.trim() : '';
    if (ak === 'tolak' && cat.length < 3) return ['bad', 'Tulis alasan ditolak di kolom catatan.', true];
    if (!confirm(ak === 'setuju' ? 'Setujui resep ini? Langsung berlaku untuk catatan berikutnya.' : ak === 'tolak' ? 'Tolak perubahan resep ini?' : 'Batalkan ajuan ini?')) return null;
    putusSibuk = true; t.disabled = true; var r;
    try { r = await sb.rpc('bbk_resep_putus', { p_id: Number(id), p_aksi: ak, p_catatan: cat, p_oleh: nama || '' }); } catch (e) { r = { error: { message: 'Internet terputus. Coba lagi, aman tidak tercatat dua kali.' } }; }
    putusSibuk = false; t.disabled = false; var ok = !r.error && r.data && r.data.ok; if (ok && window.Lembar && window.Lembar.lupakan) window.Lembar.lupakan();
    return [ok ? 'ok' : 'bad', r.error ? r.error.message : (r.data && r.data.pesan) || 'Gagal.'];
  }
  // Master Data > Persetujuan > Perubahan resep
  var MD = { d: null, pesan: null };
  async function muatSetuju(sb) { var r = await sb.rpc('bbk_resep_ajuan'); if (!r.error && r.data && r.data.ok) MD.d = r.data; }
  function menunggu() { return MD.d ? MD.d.rows.filter(function (x) { return x.st === 'Menunggu'; }).length : 0; }
  function gambarSetuju(el, sb, ubah) {
    if (!el) return; css(); var L = MD.d ? MD.d.rows : [], T = L.filter(function (x) { return x.st === 'Menunggu'; }), R = L.filter(function (x) { return x.st !== 'Menunggu'; }).slice(0, 15);
    el.innerHTML = '<div class="rsb">' + (MD.pesan ? '<div class="ms ' + MD.pesan[0] + '" role="status">' + esc(MD.pesan[1]) + '</div>' : '') + '<div class="kt">' + (!MD.d ? '<div class="kc">Memuat…</div>' : T.length ? '<h3>Perubahan resep menunggu ACC</h3>' + T.map(function (x) { return kartuAjuan(x, true); }).join('') : '<div class="kc">Tidak ada perubahan resep yang menunggu.</div>') + '</div>' +
      (R.length ? '<div class="kt"><h3>Riwayat ajuan resep</h3>' + R.map(function (x) { return '<details><summary><b>' + esc(x.n) + '</b> · ' + esc(x.st) + '<div class="kc">' + esc(x.o) + ' · ' + esc(x.w) + (x.cat ? ' · ' + esc(x.cat) : '') + '</div></summary>' + banding(x.lama, x.baru) + '</details>'; }).join('') + '</div>' : '') + '</div>';
    var w = el.firstChild; w.onclick = async function (e) { var t = e.target.closest('[data-putus]'); if (!t || t.disabled) return; var h = await putuskan(sb, w, t, ''); if (!h) return; MD.pesan = h; if (h[2]) { var m = w.querySelector('.ms') || w.insertBefore(document.createElement('div'), w.firstChild); m.className = 'ms bad'; m.textContent = h[1]; return; }
      try { await muatSetuju(sb); } catch (x) { } gambarSetuju(el, sb, ubah); if (ubah) ubah(); };
  }
  function lukisDaftar() {
    var q = S.cari.trim().toLowerCase(), L = S.d.resep.filter(function (x) { return kelompok(x) === S.jenis && (!q || (x.n + ' ' + x.kel + ' ' + x.isi.map(function (y) { return y.n; }).join(' ')).toLowerCase().indexOf(q) > -1); });
    document.getElementById('rsbDaftar').innerHTML = L.map(function (x) { return '<button type="button" class="ps" data-buka="' + esc(x.j + x.id) + '"><span><b>' + esc(x.n) + '</b>' + (x.j === 'warna' ? ' <span class="kc">' + esc(x.kel) + '</span>' : '') + '</span><span class="kc">' + x.isi.length + ' bahan</span></button>'; }).join('') || '<div class="kc" style="padding:10px 0">Tidak ada resep yang cocok.</div>';
  }
  function tabelIsi(L) { return '<table><tbody>' + L.map(function (x) { return '<tr><td>' + esc(x.n) + '</td><td class="r">' + f(x.q) + ' ' + esc(x.s) + '</td></tr>'; }).join('') + '</tbody></table>'; }
  function riwayat(L, nama) {
    return L.length ? L.map(function (h) {
      return '<details><summary>' + (nama ? '<b>' + esc(h.n) + '</b> · ' : '') + esc(h.w) + ' · ' + esc(h.o) + '<div class="kc">' + esc(h.al || '') + '</div></summary>' + banding(h.lama, h.baru) +
        (h.lama.length ? '<button type="button" class="b2" data-pakai="' + h.id + '" style="margin-top:8px">Pakai lagi resep lama ini</button>' : '<div class="kc">Warna baru, belum ada resep sebelumnya.</div>') + '</details>'; }).join('') : '<div class="kc">Belum ada resep yang diganti.</div>';
  }
  function banding(lama, baru) {
    var U = [], a = {}, b = {}; lama.forEach(function (x) { a[x.t + x.k] = x; U.push(x.t + x.k); }); baru.forEach(function (x) { b[x.t + x.k] = x; if (!a[x.t + x.k]) U.push(x.t + x.k); });
    return '<div style="overflow-x:auto"><table><thead><tr><th>Bahan</th><th class="r">Lama</th><th class="r">Baru</th></tr></thead><tbody>' + U.map(function (k) {
      var p = a[k], q = b[k], ubah = !p || !q || gram(p) !== gram(q);
      return '<tr' + (ubah ? ' class="ub"' : '') + '><td>' + esc((q || p).n) + '</td><td class="r">' + (p ? f(p.q) + ' ' + esc(p.s) : 'tidak ada') + '</td><td class="r">' + (q ? f(q.q) + ' ' + esc(q.s) : 'dihapus') + '</td></tr>';
    }).join('') + '<tr><td><b>Total</b></td><td class="r">' + berat(jumlah(lama)) + '</td><td class="r">' + berat(jumlah(baru)) + '</td></tr></tbody></table></div>';
  }
  function jumlah(L) { return L.reduce(function (s, x) { return s + gram(x); }, 0); }
  function pilihan(x, r) {
    var kel = {}, h = '<option value="">Pilih bahan</option>', ada = false, v = x.t + '|' + x.k;
    if (kelompok(r) === 'warna') h += '<optgroup label="Bahan jadi">' + S.d.jadi.map(function (b) { var z = 'jadi|' + b.k; if (z === v) ada = true; return '<option value="' + z + '"' + (z === v ? ' selected' : '') + '>' + esc(b.n) + '</option>'; }).join('') + '</optgroup>';
    S.d.bahan.forEach(function (b) { (kel[b.kel || 'Lainnya'] = kel[b.kel || 'Lainnya'] || []).push(b); });
    Object.keys(kel).forEach(function (g) { h += '<optgroup label="' + esc(g) + '">' + kel[g].map(function (b) { var z = 'bahan|' + b.k; if (z === v) ada = true; return '<option value="' + z + '"' + (z === v ? ' selected' : '') + '>' + esc(b.n) + '</option>'; }).join('') + '</optgroup>'; });
    return h + (x.k && !ada ? '<option value="' + esc(v) + '" selected>' + esc(x.k) + ' (nonaktif)</option>' : '');
  }
  function kelWarna() { var o = []; S.d.resep.forEach(function (x) { if (x.j === 'warna' && kelompok(x) === S.jenis && o.indexOf(x.kel) < 0) o.push(x.kel); }); return o; }
  function isianBaru() {
    var K = kelWarna();
    return '<label>Nama ' + (S.jenis === 'warna' ? 'warna' : 'pigment campuran') + '<input id="rsbBNm" maxlength="40" autocomplete="off" value="' + esc(S.bNm) + '" placeholder="mis. Ochre"></label>' +
      (K.length > 1 ? '<label>Untuk produk<br><select id="rsbBKel" style="width:100%;margin-top:3px"><option value="">Pilih kelompok</option>' + K.map(function (k) { return '<option' + (k === S.bKel ? ' selected' : '') + '>' + esc(k) + '</option>'; }).join('') + '</select></label>' : '') +
      '<div class="kc" style="margin:8px 0">' + (S.jenis === 'warna' ? 'Nama harus sama persis dengan nama warna di produk. Kalau berbeda, laporan produksi tidak akan memotong stok bahannya.' : 'Kalau namanya sudah ada di daftar pigment (mis. Navy Blue), hasilnya menambah stok pigment itu dan dipakai bersama untuk Leather dan Waterbased. Kalau belum ada, pigment ini punya stok baru dalam gram, mulai dari 0.') + '</div>';
  }
  function layarUbah() {
    var r = satu(), h = S.d.riwayat.filter(function (x) { return x.j === r.j && x.kunci === r.id; });
    if (S.periksa) {
      var baru = bersih(), besar = baru.filter(function (x) { var a = r.isi.filter(function (y) { return y.t + y.k === x.t + x.k; })[0]; return a && gram(a) && (gram(x) / gram(a) >= 3 || gram(x) / gram(a) <= 1 / 3); });
      return '<div class="kt"><h3>' + (r.baru ? 'Periksa warna baru: ' + esc(r.n) + (S.jenis === 'warna' ? ' (' + esc(r.kel) + ')' : '') : 'Periksa perubahan ' + esc(r.n)) + '</h3>' + (r.baru && S.jenis === 'warna' && !(S.d.kosong || []).some(function (x) { return x.kel === r.kel && x.w.toLowerCase() === r.n.toLowerCase(); }) ? '<div class="ms wr" style="margin-top:8px">Warna ' + esc(r.n) + ' belum ada di daftar produk ' + esc(r.kel) + '. Resepnya tetap bisa diajukan, tapi stok bahan baru terpotong setelah warna itu ditambahkan ke produknya.</div>' : '') + (besar.length ? '<div class="ms wr" style="margin-top:8px">Berubah 3 kali lipat atau lebih: ' + besar.map(function (x) { return esc(x.n); }).join(', ') + '. Pastikan angka dan satuannya benar.</div>' : '') + banding(r.isi, baru) +
        '<div class="kc" style="margin-top:10px">Alasan: ' + esc(S.al) + ' · oleh ' + esc(S.nama) + '</div><div class="ak" style="margin-top:12px"><button type="button" class="bt" data-simpan' + (S.sibuk ? ' disabled' : '') + '>' + (S.sibuk ? 'Mengirim…' : (S.aj.mgmt ? 'Simpan resep baru' : 'Kirim untuk di-ACC')) + '</button><button type="button" class="b2" data-balik' + (S.sibuk ? ' disabled' : '') + '>Kembali mengubah</button></div>' +
        '<div class="kc" style="margin-top:8px">' + (S.aj.mgmt ? 'Langsung berlaku' : (r.baru ? 'Bisa dipakai setelah di-ACC manajemen Moscow Supplies, berlaku' : 'Resep lama tetap dipakai sampai di-ACC manajemen Moscow Supplies. Setelah itu berlaku')) + ' untuk catatan berikutnya. Catatan yang sudah ada tidak berubah.</div></div>';
    }
    return '<div class="ak" style="margin-bottom:12px"><button type="button" class="b2" data-daftar>Kembali ke daftar</button></div>' + (S.aj.rows.some(function (x) { return x.st === 'Menunggu' && x.j === r.j && x.kunci === r.id; }) ? '<div class="ms wr">Resep ini masih punya ajuan yang menunggu ACC. Yang tampil di bawah adalah resep yang berlaku sekarang.</div>' : '') + '<div class="kt"><h3>' + (r.baru ? 'Tambah ' + (S.jenis === 'warna' ? 'warna' : 'pigment campuran') + ' baru' : esc(r.n)) + '</h3>' + (r.baru ? isianBaru() : '') + '<div class="kc">' + (r.baru ? 'Resep' : NJ[kelompok(r)]) + (r.j === 'warna' ? (r.baru ? '' : ' · ' + esc(r.kel)) + ' · semua takaran dalam gram' : ' · takaran untuk 1 kali produksi') + '. Untuk desimal pakai koma, misalnya 2,5. Jangan pakai titik ribuan: tulis 1500, bukan 1.500.</div><div style="margin-top:8px">' +
      S.isi.map(function (x, i) { return '<div class="br"><select data-i="' + i + '" data-f="k" aria-label="Bahan ' + (i + 1) + '">' + pilihan(x, r) + '</select><input data-i="' + i + '" data-f="q" inputmode="decimal" maxlength="10" autocomplete="off" aria-label="Takaran ' + (i + 1) + '" value="' + esc(x.q) + '">' +
        (r.j === 'resep' ? '<select data-i="' + i + '" data-f="s" aria-label="Satuan ' + (i + 1) + '"><option' + (x.s === 'gram' ? ' selected' : '') + '>gram</option><option' + (x.s === 'kg' ? ' selected' : '') + '>kg</option></select>' : '<span class="kc">gram</span>') + '<button type="button" class="b2 no" data-hapus="' + i + '" aria-label="Hapus baris ' + (i + 1) + '">Hapus</button></div>'; }).join('') +
      '</div><div class="ak" style="margin-top:8px;justify-content:space-between"><button type="button" class="b2" data-tambah>+ Tambah bahan</button><span id="rsbTot"></span></div>' +
      '<label>' + (r.baru ? 'Keterangan' : 'Alasan diganti') + '<input id="rsbAl" maxlength="200" value="' + esc(S.al) + '" placeholder="' + (r.baru ? 'mis. warna baru untuk produk M02' : 'mis. bahan diganti merek baru, warna kurang pekat') + '"></label><label>Nama kamu<input id="rsbNama" maxlength="40" value="' + esc(S.nama) + '"></label>' +
      '<div class="ak" style="margin-top:12px"><button type="button" class="bt" data-periksa>Periksa perubahan</button>' + (r.baru ? '' : '<button type="button" class="b2" data-ulang>Kembalikan ke resep sekarang</button>') + '</div></div>' +
      (r.baru ? '' : '<div class="kt"><h3>Riwayat resep ' + esc(r.n) + '</h3>' + riwayat(h, false) + '</div>');
  }
  function total() { var t = document.getElementById('rsbTot'); if (t) t.innerHTML = 'Total <b>' + berat(jumlah(bersih())) + '</b>' + (satu().baru ? '' : ' <span class="kc">(sekarang ' + berat(jumlah(satu().isi)) + ')</span>'); }
  function css() { if (!document.getElementById('rsbCss')) { var c = document.createElement('style'); c.id = 'rsbCss'; c.textContent = CSS; document.head.appendChild(c); } }
  function gambar() {
    var el = S.el; if (!el || !el.isConnected) return;
    css();
    var ps = S.pesan ? '<div class="ms ' + S.pesan[0] + '" role="status">' + esc(S.pesan[1]) + '</div>' : '';
    el.innerHTML = '<div class="rsb">' + (S.gagal ? '<div class="ms bad">' + esc(S.gagal) + '</div><button type="button" class="b2" data-muat>Coba lagi</button>' : !S.d ? '<div class="kc">Memuat resep…</div>' : ps + (S.buka ? layarUbah() : layarDaftar())) + '</div>';
    var w = el.firstChild; w.onclick = klik; w.oninput = w.onchange = isi;
    if (S.d && !S.gagal) { if (!S.buka) lukisDaftar(); else if (!S.periksa) total(); }
  }
  function isi(e) {
    var t = e.target, i = t.getAttribute('data-i');
    if (t.id === 'rsbCari') { S.cari = t.value; lukisDaftar(); } else if (t.id === 'rsbAl') S.al = t.value; else if (t.id === 'rsbBNm') S.bNm = t.value; else if (t.id === 'rsbBKel') S.bKel = t.value; else if (t.id === 'rsbNama') { S.nama = t.value; try { localStorage.setItem('bbnNama', S.nama.trim()); } catch (x) { } }
    else if (i !== null) { var x = S.isi[i], k = t.getAttribute('data-f'); if (k === 'k') { var p = t.value.split('|'); x.t = p[0] || 'bahan'; x.k = p[1] || ''; } else x[k] = t.value; total(); }
  }
  function atas() { try { window.scrollTo(0, 0); } catch (e) { } }
  function buka(r, L) { S.buka = r.j + r.id; S.isi = salin(L || r.isi); S.periksa = false; S.al = ''; S.pesan = null; }
  function periksa() {
    var L = bersih(), r = satu(), ada = {}, s = '';
    if (r.baru) { S.bNm = S.bNm.replace(/\s+/g, ' ').trim(); if (S.bNm.length < 3) s = 'Tulis nama warnanya.'; else if (!S.bKel) s = 'Pilih kelompok produknya.'; else if (S.d.resep.some(function (x) { return x.j === 'warna' && x.kel === S.bKel && x.n.toLowerCase() === S.bNm.toLowerCase(); })) s = 'Warna ' + S.bNm + ' sudah ada di ' + S.bKel + '. Ubah resepnya dari daftar.'; }
    if (!s && !L.length) s = 'Resep harus punya minimal satu bahan.';
    L.forEach(function (x, i) { if (s) return; if (!x.k) s = 'Baris ' + (i + 1) + ': pilih bahannya.'; else if (!(x.q > 0)) s = 'Takaran ' + x.n + ' belum benar. Pakai angka saja, koma untuk desimal, tanpa titik ribuan.'; else if (ada[x.t + x.k]) s = x.n + ' tertulis dua kali. Gabungkan jadi satu baris.'; ada[x.t + x.k] = 1; });
    if (!s && JSON.stringify(L.map(function (x) { return [x.t, x.k, x.q, x.s]; })) === JSON.stringify(r.isi.map(function (x) { return [x.t, x.k, Number(x.q), x.s]; }))) s = 'Belum ada yang diubah.';
    if (!s && S.al.trim().length < 3) s = 'Tulis alasan resepnya diganti.'; if (!s && S.nama.trim().length < 2) s = 'Isi nama kamu.';
    S.pesan = s ? ['bad', s] : null; S.periksa = !s; gambar(); atas();
  }
  async function simpan() {
    if (S.sibuk) return; S.sibuk = true; gambar(); var r = satu(), z;
    try { z = await S.sb.rpc('bbk_resep_ubah', { p_jenis: r.j, p_id: r.baru ? r.kel + '|' + S.bNm : r.id, p_isi: bersih().map(function (x) { return { t: x.t, k: x.k, q: x.q, s: x.s }; }), p_sidik: r.sid, p_alasan: S.al.trim(), p_oleh: S.nama.trim() }); } catch (e) { z = { error: { message: 'Internet terputus. Tekan simpan sekali lagi, aman tidak tersimpan dua kali.' } }; }
    S.sibuk = false; var ok = !z.error && z.data && z.data.ok; S.pesan = [ok ? 'ok' : 'bad', z.error ? z.error.message : (z.data && z.data.pesan) || 'Gagal.'];
    if (ok) { S.buka = null; S.periksa = false; S.al = ''; if (window.Lembar && window.Lembar.lupakan) window.Lembar.lupakan(); await muat(); } else { S.periksa = false; gambar(); } atas();
  }
  function klik(e) {
    var t = e.target.closest('button'); if (!t || t.disabled) return; var a = function (n) { return t.getAttribute(n); };
    if (a('data-putus')) { putuskan(S.sb, S.el, t, S.nama).then(function (h) { if (!h) return; S.pesan = h; if (h[2]) { var m = S.el.querySelector('.ms') || S.el.firstChild.insertBefore(document.createElement('div'), S.el.firstChild.firstChild); m.className = 'ms bad'; m.textContent = h[1]; return atas(); } muat().then(atas); }); return; }
    if (a('data-muat') !== null) { S.gagal = ''; S.d = null; gambar(); return muat(); }
    if (a('data-jenis')) { S.jenis = a('data-jenis'); S.pesan = null; return gambar(); }
    if (a('data-baru') !== null || a('data-kosong')) {
      var z = a('data-kosong') ? S.d.kosong[Number(a('data-kosong'))] : null, K = kelWarna(); S.buka = 'BARU'; S.bNm = z ? z.w : ''; S.bKel = z ? z.kel : K.length === 1 ? K[0] : ''; S.isi = [{ t: 'bahan', k: '', q: '', s: 'gram' }]; S.periksa = false; S.al = ''; S.pesan = null; gambar(); return atas();
    }
    if (a('data-buka')) { var id = a('data-buka'); buka(S.d.resep.filter(function (x) { return x.j + x.id === id; })[0]); gambar(); return atas(); }
    if (a('data-pakai')) {
      var h = S.d.riwayat.filter(function (x) { return String(x.id) === a('data-pakai'); })[0], r = S.d.resep.filter(function (x) { return x.j === h.j && x.id === h.kunci; })[0]; if (!r) return;
      buka(r, h.lama); S.al = 'Kembali ke resep sebelum ' + h.w; S.pesan = ['wr', 'Resep lama sudah dimasukkan ke isian, belum tersimpan. Periksa dulu, lalu simpan.']; gambar(); return atas();
    }
    if (a('data-daftar') !== null) { S.buka = null; S.pesan = null; gambar(); return atas(); }
    if (a('data-tambah') !== null) { S.isi.push({ t: 'bahan', k: '', q: '', s: 'gram' }); return gambar(); }
    if (a('data-hapus') !== null) { S.isi.splice(Number(a('data-hapus')), 1); return gambar(); }
    if (a('data-ulang') !== null) { S.isi = salin(satu().isi); S.pesan = null; return gambar(); }
    if (a('data-periksa') !== null) return periksa(); if (a('data-balik') !== null) { S.periksa = false; return gambar(); } if (a('data-simpan') !== null) return simpan();
  }
  window.ResepBB = { muatSetuju: muatSetuju, menunggu: menunggu, gambarSetuju: gambarSetuju, gambar: function (el, sb, o) { S.el = el; S.sb = sb; S.d = null; S.gagal = ''; S.buka = null; S.periksa = false; S.pesan = null; S.sibuk = false; S.nama = (o && o.nama) || ''; try { S.nama = S.nama || localStorage.getItem('bbnNama') || ''; } catch (e) { } gambar(); muat(); }, _angka: angka };
})();
