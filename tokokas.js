/* Menu "Kas tunai" aplikasi Toko Offline (7 Nov 2026): uang tunai yang seharusnya dipegang kasir, dihitung sama dengan
 * Accounting (akun Kas Toko Offline): penjualan tunai per nota, dikurangi biaya / ongkir yang dibayar dari uang toko,
 * setoran ke Rekening PT, dan penyesuaian dari manajemen. Data: rpc toko_kas.
 */
(function () {
  var S = { el: null, sb: null, toko: '', d: null, galat: '', hitung: '', tab: 'ringkas', f: { jenis: 'mike', nom: '', nama: '', cara: 'qris', cat: '' }, token: '', simpan: false, pesan: '', bad: false };
  function tokenBaru() { S.token = Date.now().toString(36) + Math.random().toString(36).slice(2, 10); }
  tokenBaru();
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function f(n) { n = Math.round(Number(n) || 0); return (n < 0 ? '-' : '') + String(Math.abs(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.'); }
  function rp(n) { return 'Rp ' + f(n); }
  var HARI = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'], BLN = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
  function tgl(t) { var d = new Date(String(t).slice(0, 10) + 'T00:00:00'); return isNaN(d) ? t : HARI[d.getDay()] + ', ' + d.getDate() + ' ' + BLN[d.getMonth()]; }
  var CSS = '.kk{max-width:860px;margin:0 auto;padding:16px 16px 40px}.kk .kk-besar{border-radius:16px;padding:18px;background:#EAF6EE;border:1px solid #BFE3CB;color:#145C34}' +
    '.kk .kk-besar.min{background:#FDECEA;border-color:#F3C1BA;color:#7A1C12}.kk .kk-besar b{display:block;font-size:30px;line-height:1.15;margin:4px 0}' +
    '.kk .kk-r{display:flex;justify-content:space-between;gap:10px;padding:9px 0;border-top:1px solid #E6EBF0}.kk .kk-r:first-child{border-top:0}' +
    '.kk .kk-r .n{flex:1;min-width:0}.kk .kk-r small{display:block;color:#5A6677;font-size:12.5px}.kk .p{color:#146C43;font-weight:700;white-space:nowrap}.kk .m{color:#B42318;font-weight:700;white-space:nowrap}' +
    '.kk .kk-cd{background:#fff;border:1px solid #E3E8EE;border-radius:14px;padding:14px 16px;margin-top:12px}.kk h3{margin:0 0 6px;font-size:16px}' +
    '.kk .kk-tab{display:flex;gap:6px;margin-bottom:12px}.kk .kk-tab a{flex:1;text-align:center;padding:10px;border-radius:12px;border:1px solid #D5DEE8;color:#334;text-decoration:none;font-weight:600;background:#fff}' +
    '.kk .kk-tab a.on{background:#145C34;border-color:#145C34;color:#fff}.kk .kk-pil{display:flex;gap:8px;flex-wrap:wrap;margin:6px 0 10px}.kk .kk-pil label{flex:1;min-width:140px;border:1px solid #D5DEE8;border-radius:12px;padding:10px;cursor:pointer}' +
    '.kk .kk-pil input{width:auto;margin-right:6px}.kk label.lb{display:block;font-size:13px;font-weight:600;margin:10px 0 4px}.kk button.kk-btn{margin-top:14px;width:100%;padding:12px;border:0;border-radius:12px;background:#145C34;color:#fff;font:inherit;font-weight:700}' +
    '.kk button.kk-btn:disabled{opacity:.6}.kk .sb{font-size:13px;color:#5A6677}.kk input{border:1px solid #C9D6E2;border-radius:10px;padding:10px 12px;font:inherit;width:100%;box-sizing:border-box}';

  async function muat() {
    S.d = null; S.galat = ''; gambar();
    var r = await S.sb.rpc('toko_kas', { p_toko: S.toko });
    if (r.error) S.galat = r.error.message; else if (!r.data || !r.data.ok) S.galat = (r.data && r.data.pesan) || 'Data kas tidak terbaca.'; else S.d = r.data;
    gambar();
  }
  function ringkas(G) {
    var j = 0, k = 0, s = 0, l = 0, m = 0, t = 0;
    G.forEach(function (x) {
      if (x.j === 'jual') j += x.v; else if (x.j === 'mike') m += x.v; else if (x.j === 'tukar') t += x.v;
      else if (x.j === 'pindah' && x.v < 0) s += x.v; else if (x.v < 0) k += x.v; else l += x.v;
    });
    return { jual: j, keluar: k, setor: s, lain: l, mike: m, tukar: t };
  }
  function gambar() {
    var el = S.el; if (!el) return;
    if (!document.getElementById('kkCss')) { var st = document.createElement('style'); st.id = 'kkCss'; st.textContent = CSS; document.head.appendChild(st); }
    var h = '<div class="kk">';
    if (S.galat) { el.innerHTML = h + '<div class="msg bad">Kas tunai gagal dimuat: ' + esc(S.galat) + '</div><p><a href="#" data-kk="muat">Coba lagi</a></p></div>'; return; }
    if (!S.d) { el.innerHTML = h + '<div class="ksg">Menghitung kas tunai…</div></div>'; return; }
    var d = S.d, G = d.gerak || [], R = ringkas(G), min = d.saldo < 0;
    h += '<div class="kk-tab"><a href="#" data-kk="tab" data-t="ringkas" class="' + (S.tab === 'ringkas' ? 'on' : '') + '">Ringkasan</a>' +
      '<a href="#" data-kk="tab" data-t="ambil" class="' + (S.tab === 'ambil' ? 'on' : '') + '">Ambil / tukar uang</a></div>';
    if (S.tab === 'ambil') { el.innerHTML = h + formAmbil(d, G) + '</div>'; return; }
    h += '<div class="kk-besar' + (min ? ' min' : '') + '">Uang tunai yang seharusnya ada di laci kasir<b>' + rp(d.saldo) + '</b><span class="sb" style="color:inherit">Dihitung ' + esc(d.waktu) + ' · <a href="#" data-kk="muat">Muat ulang</a></span></div>';
    h += '<div class="kk-cd"><h3>Cocokkan dengan uang di laci</h3><p class="sb" style="margin:0 0 8px">Hitung uang tunai di laci, lalu ketik jumlahnya di sini untuk melihat selisihnya.</p>' +
      '<input type="number" inputmode="numeric" min="0" id="kkHitung" placeholder="Jumlah uang di laci" value="' + esc(S.hitung) + '"><div id="kkSelisih">' + selisih() + '</div></div>';
    h += '<div class="kk-cd"><h3>Bulan ini</h3>' +
      '<div class="kk-r"><span class="n">Uang tunai awal bulan</span><b>' + rp(d.awalBulan) + '</b></div>' +
      '<div class="kk-r"><span class="n">+ Penjualan tunai</span><span class="p">' + rp(R.jual) + '</span></div>' +
      (R.lain ? '<div class="kk-r"><span class="n">+ Uang masuk lain / penyesuaian</span><span class="p">' + rp(R.lain) + '</span></div>' : '') +
      '<div class="kk-r"><span class="n">− Biaya &amp; ongkir dibayar dari uang toko</span><span class="m">' + rp(-R.keluar) + '</span></div>' +
      '<div class="kk-r"><span class="n">− Disetor ke rekening</span><span class="m">' + rp(-R.setor) + '</span></div>' +
      (R.mike ? '<div class="kk-r"><span class="n">− Diambil Mike</span><span class="m">' + rp(-R.mike) + '</span></div>' : '') +
      (R.tukar ? '<div class="kk-r"><span class="n">− Tukar uang (diganti QRIS/transfer)</span><span class="m">' + rp(-R.tukar) + '</span></div>' : '') +
      '<div class="kk-r"><span class="n"><b>Uang tunai sekarang</b></span><b>' + rp(d.saldo) + '</b></div></div>';
    h += '<div class="kk-cd"><h3>Riwayat uang tunai bulan ini</h3>' + (G.length ? G.map(function (x) {
      return '<div class="kk-r"><span class="n">' + esc(x.ket) + '<small>' + esc(tgl(x.t)) + '</small></span><span class="' + (x.v < 0 ? 'm' : 'p') + '">' + (x.v < 0 ? '−' : '+') + rp(Math.abs(x.v)) + '</span></div>';
    }).join('') : '<div class="ksg">Belum ada gerak uang tunai bulan ini.</div>') + '</div>';
    h += '<p class="sb" style="margin-top:12px">Penjualan tunai dihitung dari nota kasir dengan metode bayar <b>Tunai</b>. Biaya yang kamu catat di menu <b>Biaya</b> otomatis mengurangi uang tunai. Kalau uang di laci berbeda dengan angka di atas, kabari manajemen Moscow Supplies.</p>';
    el.innerHTML = h + '</div>';
  }
  function formAmbil(d, G) {
    var f = S.f, tk = f.jenis === 'tukar';
    var h = '<div class="kk-besar' + (d.saldo < 0 ? ' min' : '') + '">Uang tunai tercatat sekarang<b>' + rp(d.saldo) + '</b></div>';
    h += '<div class="kk-cd"><h3>Catat uang tunai yang diambil dari laci</h3>' +
      '<div class="kk-pil"><label><input type="radio" name="kkJenis" value="mike"' + (tk ? '' : ' checked') + '><b>Diambil Mike</b><div class="sb">Mike mengambil uang tunai untuk pribadi.</div></label>' +
      '<label><input type="radio" name="kkJenis" value="tukar"' + (tk ? ' checked' : '') + '><b>Tukar uang</b><div class="sb">Seseorang ambil tunai, lalu menggantinya lewat QRIS / transfer ke Rekening PT.</div></label></div>' +
      '<label class="lb" for="kkNom">Jumlah uang tunai yang diambil</label><input type="number" inputmode="numeric" min="1" id="kkNom" placeholder="Contoh: 200000" value="' + esc(f.nom) + '">' +
      (tk ? '<label class="lb" for="kkNama">Nama yang mengambil</label><input id="kkNama" maxlength="60" placeholder="Nama orangnya" value="' + esc(f.nama) + '">' +
        '<label class="lb">Diganti lewat</label><div class="kk-pil"><label><input type="radio" name="kkCara" value="qris"' + (f.cara === 'qris' ? ' checked' : '') + '>QRIS</label>' +
        '<label><input type="radio" name="kkCara" value="transfer"' + (f.cara === 'transfer' ? ' checked' : '') + '>Transfer</label></div>' +
        '<p class="sb" style="margin:4px 0 0">Pastikan uang penggantinya sudah masuk (cek notifikasi QRIS / bukti transfer) sebelum menyerahkan uang tunai.</p>' : '') +
      '<label class="lb" for="kkCat">Catatan (boleh kosong)</label><input id="kkCat" maxlength="120" placeholder="Misalnya: untuk bensin, kembalian, dll." value="' + esc(f.cat) + '">' +
      '<button class="kk-btn" data-kk="simpan"' + (S.simpan ? ' disabled' : '') + '>' + (S.simpan ? 'Menyimpan…' : 'Simpan') + '</button>' +
      (S.pesan ? '<div class="msg ' + (S.bad ? 'bad' : 'ok') + '" style="margin-top:10px">' + esc(S.pesan) + '</div>' : '') +
      '<p class="sb" style="margin:10px 0 0">Setelah disimpan, uang tunai tercatat langsung berkurang dan manajemen Moscow Supplies dapat kabar di Telegram.</p></div>';
    var L = G.filter(function (x) { return x.j === 'mike' || x.j === 'tukar'; });
    h += '<div class="kk-cd"><h3>Riwayat bulan ini</h3>' + (L.length ? L.map(function (x) {
      return '<div class="kk-r"><span class="n">' + esc(x.ket) + '<small>' + esc(tgl(x.t)) + '</small></span><span class="m">−' + rp(Math.abs(x.v)) + '</span></div>';
    }).join('') : '<div class="ksg">Belum ada uang tunai yang diambil atau ditukar bulan ini.</div>') + '</div>';
    return h;
  }
  function bacaForm() {
    var g = function (id) { var x = document.getElementById(id); return x ? x.value : null; };
    var j = document.querySelector('input[name="kkJenis"]:checked'), c = document.querySelector('input[name="kkCara"]:checked');
    if (j) S.f.jenis = j.value; if (c) S.f.cara = c.value;
    if (g('kkNom') !== null) S.f.nom = g('kkNom'); if (g('kkNama') !== null) S.f.nama = g('kkNama'); if (g('kkCat') !== null) S.f.cat = g('kkCat');
  }
  async function simpan() {
    if (S.simpan) return;
    bacaForm();
    var f = S.f, nom = Math.round(Number(f.nom) || 0);
    if (!(nom > 0)) { S.pesan = 'Isi jumlah uang tunai yang diambil.'; S.bad = true; gambar(); return; }
    if (f.jenis === 'tukar' && String(f.nama).trim().length < 2) { S.pesan = 'Tulis nama orang yang mengambil uang tunai.'; S.bad = true; gambar(); return; }
    var kal = f.jenis === 'mike' ? 'Catat: Mike mengambil uang tunai ' + rp(nom) + '?' : 'Catat: ' + f.nama.trim() + ' menukar ' + rp(nom) + ' (diganti ' + (f.cara === 'qris' ? 'QRIS' : 'transfer') + ' ke Rekening PT)?';
    if (!window.confirm(kal)) return;
    S.simpan = true; S.pesan = ''; gambar();
    var r = await S.sb.rpc('toko_kas_ambil', { p: { toko: S.toko, jenis: f.jenis, nominal: String(nom), nama: f.nama, cara: f.cara, catatan: f.cat, token: S.token } });
    S.simpan = false;
    if (r.error) { S.pesan = r.error.message; S.bad = true; gambar(); return; }
    if (!r.data || !r.data.ok) { S.pesan = (r.data && r.data.pesan) || 'Gagal menyimpan. Coba lagi.'; S.bad = true; gambar(); return; }
    S.pesan = r.data.pesan; S.bad = false; tokenBaru();
    S.f = { jenis: f.jenis, nom: '', nama: '', cara: 'qris', cat: '' };
    var p = S.pesan; await muat(); S.pesan = p; S.bad = false; gambar();
  }
  function selisih() {
    if (S.hitung === '' || !S.d) return '';
    var s = Number(S.hitung) - S.d.saldo;
    if (!isFinite(s)) return '';
    if (Math.round(s) === 0) return '<p class="p" style="margin:8px 0 0;white-space:normal">✓ Cocok, uang di laci sama dengan catatan.</p>';
    return '<p class="' + (s < 0 ? 'm' : 'p') + '" style="margin:8px 0 0;white-space:normal">' + (s < 0 ? 'Kurang ' : 'Lebih ') + rp(Math.abs(s)) + ' dari catatan. Periksa lagi nota tunai, biaya yang belum dicatat, atau kembalian.</p>';
  }
  function pasang(el) {
    if (el.dataset.kk) return; el.dataset.kk = '1';
    el.addEventListener('click', function (e) {
      var t = e.target.closest && e.target.closest('[data-kk]'); if (!t) return;
      var a = t.getAttribute('data-kk');
      if (a === 'muat') { e.preventDefault(); muat(); }
      else if (a === 'tab') { e.preventDefault(); bacaForm(); S.tab = t.getAttribute('data-t'); S.pesan = ''; gambar(); }
      else if (a === 'simpan') { e.preventDefault(); simpan(); }
    });
    el.addEventListener('change', function (e) { if (e.target.name === 'kkJenis') { bacaForm(); S.pesan = ''; gambar(); } });
    el.addEventListener('input', function (e) { if (e.target.id === 'kkHitung') { S.hitung = e.target.value; var x = document.getElementById('kkSelisih'); if (x) x.innerHTML = selisih(); } });
  }
  window.TokoKas = { buka: function (el, sb, toko) { S.el = el; S.sb = sb; S.toko = toko; pasang(el); muat(); } };
})();
