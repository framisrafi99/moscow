/*
 * Moscow Supplies - halaman Mike (Kendali Bisnis), 28 Nov 2026.
 *   KendaliImpor.keputusan(el, sb, opsi) : menu "Perlu keputusan" (halaman pertama): hanya hal yang menunggu Mike, dengan tombol ke menunya.
 *   KendaliImpor.impor(el, sb, opsi)     : menu "Impor" satu alur: 1 Perlu ACC -> 2 Belum dibayar -> 3 Sudah dibayar, dalam perjalanan -> 4 Diterima.
 *     Bagian 2 memakai impor-tg.js (bukti Telegram -> sudah dibayar, biaya impor -> PO).
 *     Bayar manual / DP / pelunasan tetap ada di menu "Bayar manual, DP & pelunasan" (tampilan lama).
 * Data: RPC kendali_ringkas + impor_bukti_calon; ACC: pengadaan_aksi (sama dengan tombol ACC lama).
 */
(function () {
  'use strict';
  var CSS = '.ki{max-width:860px;margin:0 auto;padding:10px 16px 40px;color:#1c2430;font-size:14.5px;line-height:1.45}' +
    '.ki h2{font-size:18px;margin:4px 0 2px}.ki .kc{font-size:12.5px;color:#5b6777}' +
    '.ki .kt{background:#fff;border:1px solid #e3e7ee;border-radius:14px;padding:12px 14px;margin-top:12px}' +
    '.ki .kt h3{margin:0 0 4px;font-size:15.5px;display:flex;gap:8px;align-items:center}.ki .nr{display:inline-flex;width:24px;height:24px;border-radius:50%;background:#1a78a0;color:#fff;font-size:13px;align-items:center;justify-content:center;flex:none}' +
    '.ki .row{display:flex;gap:10px;align-items:flex-start;padding:9px 0;border-top:1px solid #eef1f5}.ki .row:first-of-type{border-top:0}.ki .row .n{flex:1;min-width:0}' +
    '.ki input[type=checkbox]{width:20px;height:20px;margin-top:2px;flex:none}.ki input.q{width:84px;padding:7px 8px;border:1px solid #cfd8e3;border-radius:8px;font:inherit;text-align:right}' +
    '.ki input.tx{width:100%;box-sizing:border-box;padding:8px 10px;border:1px solid #cfd8e3;border-radius:8px;font:inherit;margin-top:8px}' +
    '.ki .g2{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:8px}.ki .bt{padding:11px;border:0;border-radius:10px;background:#1a78a0;color:#fff;font:inherit;font-weight:600;cursor:pointer}' +
    '.ki .bt.no{background:#fff;color:#b3261e;border:1px solid #b3261e}.ki .bt[disabled]{opacity:.55;cursor:default}' +
    '.ki .lk{border:0;background:none;color:#1a78a0;text-decoration:underline;padding:0;font:inherit;cursor:pointer}' +
    '.ki .chip{display:inline-block;border-radius:999px;padding:1px 9px;font-size:12px;font-weight:600;background:#eef1f5;color:#334155;white-space:nowrap}' +
    '.ki .chip.warn{background:#fde8d4;color:#8a3d00}.ki .chip.bad{background:#fdecea;color:#9b1c1c}.ki .chip.ok{background:#d9f2e1;color:#14532d}' +
    '.ki .ms{margin-top:10px;padding:9px 11px;border-radius:9px;font-size:13.5px}.ki .ms.ok{background:#e3f6e9;color:#14532d}.ki .ms.bad{background:#fdecea;color:#9b1c1c}' +
    '.ki .kp{display:flex;align-items:center;gap:12px;width:100%;text-align:left;background:#fff;border:1px solid #e3e7ee;border-radius:14px;padding:12px 14px;margin-top:10px;font:inherit;color:inherit;cursor:pointer}' +
    '.ki .kp b.a{font-size:22px;min-width:38px;text-align:center}.ki .kp .t{flex:1}.ki .kp.nol{opacity:.6}.ki .kp.pen b.a{color:#b45309}.ki .kp.mer b.a{color:#b3261e}' +
    '.ki .robot{margin-top:4px;font-size:12px;color:#5b6777;background:#f6f8fb;border-radius:8px;padding:6px 8px}' +
    '.ki #ipKotak{max-width:none;margin:0;padding:0}' +
    '@media (max-width:560px){.ki .g2{grid-template-columns:1fr}}';
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function rp(v) { return 'Rp ' + Math.round(Number(v) || 0).toLocaleString('id-ID'); }
  function f(v) { return Number(v || 0).toLocaleString('id-ID'); }
  function tgl(t) { var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(t || '')); return m ? m[3] + '/' + m[2] + '/' + m[1] : String(t || ''); }
  function css() { if (!document.getElementById('kiCss')) { var s = document.createElement('style'); s.id = 'kiCss'; s.textContent = CSS; document.head.appendChild(s); } }
  async function rpc(sb, n, a) { var r = await sb.rpc(n, a || {}); if (r.error) throw new Error(r.error.message); return r.data; }

  // ---------- Perlu keputusan ----------
  async function keputusan(el, sb, opsi) {
    css();
    el.innerHTML = '<div class="ki"><h2>Perlu keputusan</h2><div class="kc">Memuat…</div></div>';
    var R, C;
    try { var h = await Promise.all([rpc(sb, 'kendali_ringkas'), rpc(sb, 'impor_bukti_calon')]); R = h[0]; C = h[1]; }
    catch (e) { el.innerHTML = '<div class="ki"><h2>Perlu keputusan</h2><div class="ms bad">Gagal memuat. Periksa internet lalu buka lagi menu ini.</div></div>'; return; }
    if (!R || !R.ok || !C || !C.ok) { el.innerHTML = '<div class="ki"><div class="ms bad">' + esc((R && R.pesan) || (C && C.pesan) || 'Gagal memuat.') + '</div></div>'; return; }
    var bukti = (C.bukti || []), bb = bukti.filter(function (b) { return b.jenis !== 'biaya'; }).length, by = bukti.length - bb;
    var item = [
      { n: R.acc.length, t: 'Pengajuan impor menunggu ACC', k: 'impor', c: 'pen', s: R.acc.length ? 'Tertua: ' + tgl(R.acc[0].t) : '' },
      { n: (C.tunggu || []).length, t: 'Pengajuan impor sudah di-ACC, belum dibayar', k: 'impor', c: 'pen', s: bb ? bb + ' bukti bayar Telegram siap disambungkan' : 'Setelah bayar, kirim bukti + invoice ke Telegram Admin Accounting' },
      { n: by, t: 'Biaya impor dari Telegram belum masuk ke PO', k: 'impor', c: 'pen', s: 'Ongkir cargo, bill kedua, bea masuk: belum ikut dihitung ke HPP' },
      { n: (C.telat || []).length, t: 'PO impor sudah dibayar > 30 hari, belum diterima', k: 'impor', c: 'mer', s: (C.telat || []).map(function (o) { return o.no + ' (' + o.hari + ' hari)'; }).join(', ') },
      { n: R.hppNaik || 0, t: 'HPP naik menunggu ACC', k: 'naik', c: 'pen', s: 'Dari barang yang baru diterima gudang' },
      { n: R.barangBaru || 0, t: 'Barang baru belum punya harga jual', k: 'hpp', c: 'pen', s: 'Belum bisa dijual sebelum harga jualnya diisi' }
    ];
    var asal = R.asal || [];
    var total = item.reduce(function (a, x) { return a + (x.n ? 1 : 0); }, 0) + (asal.length ? 1 : 0);
    // 28 Nov 2026: bukti Telegram yang ditanya Admin Accounting "Impor atau Lokal?" bisa dijawab di sini juga.
    var hAsal = asal.length ? '<div class="kt"><h3>🧾 Bukti Telegram: impor atau lokal? (' + asal.length + ')</h3><div class="kc">Admin Accounting tidak bisa memastikan. Pilih salah satu; setelah itu selesaikan di kartu Telegram (centang pengajuan atau ✅ Catat).</div>' +
      asal.map(function (b) {
        return '<div class="row"><div class="n"><b>' + rp(b.nom) + (b.ke ? ' · ' + esc(b.ke) : '') + '</b><div class="kc">#' + b.id + ' · ' + esc(b.w) + (b.kat ? ' · ' + esc(b.kat) : '') + (b.ket ? ' · ' + esc(b.ket) : '') + '</div>' +
          (b.bk ? '<button type="button" class="lk" data-lihat="' + esc(b.bk) + '">Lihat bukti</button>' : '') +
          '<div class="g2"><button type="button" class="bt" data-asal="impor" data-id="' + b.id + '">🌏 Impor</button><button type="button" class="bt" data-asal="lokal" data-id="' + b.id + '">🏠 Lokal</button></div><div class="ms" hidden></div></div></div>';
      }).join('') + '</div>' : '';
    el.innerHTML = '<div class="ki"><div class="kc">' + (total ? total + ' hal menunggu keputusan Mike. Tekan salah satu untuk membukanya.' : 'Tidak ada yang menunggu keputusan saat ini.') + '</div>' + hAsal +
      item.map(function (x, i) {
        return '<button type="button" class="kp ' + (x.n ? x.c : 'nol') + '" data-ke="' + x.k + '"><b class="a">' + x.n + '</b><span class="t"><b>' + esc(x.t) + '</b>' +
          (x.n && x.s ? '<div class="kc">' + esc(x.s) + '</div>' : '') + '</span><span aria-hidden="true">›</span></button>';
      }).join('') +
      '<div class="kc" style="margin-top:14px">Omzet dan profit per bulan ada di menu Profit bulanan. Barang impor dari ACC sampai diterima ada di menu Impor.</div></div>';
    el.onclick = async function (e) {
      var lh = e.target.closest('[data-lihat]');
      if (lh) { var w = window.open('', '_blank'); var u = await sb.storage.from('bukti-bayar').createSignedUrl(lh.getAttribute('data-lihat'), 600);
        if (u.error || !u.data) { if (w) w.close(); alert('Bukti tidak bisa dibuka.'); } else if (w) w.location = u.data.signedUrl; else location.href = u.data.signedUrl; return; }
      var ba = e.target.closest('[data-asal]');
      if (ba) {
        if (ba.disabled) return;
        var row = ba.closest('.row'), bts = row.querySelectorAll('[data-asal]'), ms = row.querySelector('.ms');
        bts.forEach(function (x) { x.disabled = true; });   // cegah klik ganda
        try {
          var r = await rpc(sb, 'bukti_asal_pilih', { p_id: Number(ba.getAttribute('data-id')), p_asal: ba.getAttribute('data-asal') });
          ms.hidden = false; ms.className = 'ms ' + (r && r.ok ? 'ok' : 'bad'); ms.textContent = (r && r.pesan) || 'Gagal menyimpan.';
          if (!(r && r.ok)) bts.forEach(function (x) { x.disabled = false; });
        } catch (er) { ms.hidden = false; ms.className = 'ms bad'; ms.textContent = 'Gagal menyimpan. Periksa internet lalu coba lagi.'; bts.forEach(function (x) { x.disabled = false; }); }
        return;
      }
      var b = e.target.closest('[data-ke]'); if (b && opsi && opsi.buka) opsi.buka(b.getAttribute('data-ke'));
    };
  }

  // ---------- Impor: satu alur ----------
  var S = { pil: {}, qty: {}, cat: '', msg: '', sibuk: false, tok: '' };
  async function impor(el, sb, opsi) {
    css();
    S = { pil: {}, qty: {}, cat: '', msg: '', sibuk: false, tok: '' };
    el.innerHTML = '<div class="ki">' +
      '<div class="kt" id="kiAcc" style="margin-top:0"><div class="kc">Memuat…</div></div>' +
      '<div class="kt"><h3><span class="nr">2</span>Belum dibayar</h3><div class="kc">Bayar supplier, kirim bukti transfer + invoice ke Telegram Admin Accounting, lalu sambungkan di sini.</div><div id="kiBayar" style="margin-top:8px"></div></div>' +
      '<div class="kt" id="kiJalan"><div class="kc">Memuat…</div></div>' +
      '<div class="kt" id="kiSelesai"></div>' +
      '<div class="kc" style="margin-top:12px">Bayar tanpa bukti Telegram, DP, pelunasan, atau biaya PO manual: <button type="button" class="lk" data-ke="imporlama">menu Bayar manual, DP &amp; pelunasan</button>.</div></div>';
    el.onclick = function (e) {
      var k = e.target.closest('[data-ke]'); if (k && opsi && opsi.buka) return opsi.buka(k.getAttribute('data-ke'));
      var c = e.target.closest('input[data-pil]'); if (c) { S.pil[c.getAttribute('data-pil')] = c.checked; return; }
      var a = e.target.closest('[data-acc]'); if (a) return putus(el, sb, a.getAttribute('data-acc'), opsi);
    };
    el.oninput = function (e) {
      var q = e.target.closest('input[data-q]'); if (q) S.qty[q.getAttribute('data-q')] = q.value;
      if (e.target.id === 'kiCat') S.cat = e.target.value;
    };
    if (window.ImporTg) window.ImporTg.pasang({ sb: sb, app: 'mike', wadah: el.querySelector('#kiBayar'), selesai: function () { muatAlur(el, sb); } });
    try { window.scrollTo(0, 0); } catch (e) { }
    jagaAtas();
    await muatAlur(el, sb);
  }
  // 28 Nov 2026: sekali terlihat halaman Impor terlompat ke tengah saat dibuka (belum bisa diulang).
  // Pengaman: selama 4 detik pertama, kalau Mike belum menggulir sendiri dan halaman bergeser, kembalikan ke atas.
  function jagaAtas() {
    var sendiri = false, mulai = Date.now();
    function tandai() { sendiri = true; }
    ['wheel', 'touchstart', 'keydown', 'mousedown'].forEach(function (ev) { window.addEventListener(ev, tandai, { once: true, passive: true }); });
    function cek() {
      if (sendiri || Date.now() - mulai > 4000) return;
      if (window.scrollY > 0) { try { console.warn('[KendaliImpor] halaman bergeser sendiri ke', window.scrollY, '- dikembalikan ke atas'); window.scrollTo(0, 0); } catch (e) { } }
      setTimeout(cek, 250);
    }
    setTimeout(cek, 250);
  }
  async function muatAlur(el, sb) {
    var R;
    try { R = await rpc(sb, 'kendali_ringkas'); } catch (e) { R = null; }
    var A = el.querySelector('#kiAcc'), J = el.querySelector('#kiJalan'), Z = el.querySelector('#kiSelesai');
    if (!A) return;
    if (!R || !R.ok) { A.innerHTML = '<div class="ms bad">Gagal memuat. Coba buka lagi menu ini.</div>'; return; }
    S.R = R; gambarAcc(el);
    var jl = R.dalamJalan || [];
    J.innerHTML = '<h3><span class="nr">3</span>Sudah dibayar, dalam perjalanan (' + jl.length + ')</h3><div class="kc">PO impor yang belum diterima penuh oleh Gudang Utama. Resi dan penerimaan diisi Daffa di aplikasi Gudang Utama.</div>' +
      (jl.length ? jl.map(function (o) {
        var tel = o.hari > 30 && o.st !== 'Disetujui';
        return '<div class="row"><div class="n"><b>' + esc(o.no) + ' · ' + esc(o.sup) + '</b><div class="kc">' + tgl(o.t) + ' · ' + rp(o.tot) + (o.resi ? ' · resi ' + esc(o.resi) : ' · belum ada resi') + '</div></div>' +
          '<div style="text-align:right"><span class="chip ' + (tel ? 'bad' : o.st === 'Disetujui' ? 'warn' : '') + '">' + esc(o.st === 'Disetujui' ? 'DP, belum lunas' : o.st) + '</span>' +
          (tel ? '<div class="kc" style="color:#9b1c1c">' + o.hari + ' hari</div>' : '') + '</div></div>';
      }).join('') : '<div class="kc" style="margin-top:6px">Tidak ada.</div>');
    var sl = R.selesai || [];
    Z.innerHTML = '<h3><span class="nr">4</span>Diterima gudang (terakhir)</h3>' +
      (sl.length ? sl.map(function (o) { return '<div class="row"><div class="n"><b>' + esc(o.no) + ' · ' + esc(o.sup) + '</b><div class="kc">' + tgl(o.t) + ' · ' + rp(o.tot) + '</div></div><span class="chip ok">Selesai</span></div>'; }).join('')
        : '<div class="kc">Belum ada.</div>');
  }
  function gambarAcc(el) {
    var A = el.querySelector('#kiAcc'), acc = (S.R && S.R.acc) || [];
    var h = '<h3><span class="nr">1</span>Perlu ACC (' + acc.length + ')</h3>';
    if (!acc.length) h += '<div class="kc">Tidak ada pengajuan impor yang menunggu ACC.</div>';
    else {
      h += '<div class="kc">Centang pengajuan, ubah qty kalau perlu, lalu Setujui atau Tolak.</div>' + acc.map(function (a) {
        var q = S.qty[a.no] != null ? S.qty[a.no] : f(a.q);
        return '<div class="row"><input type="checkbox" data-pil="' + esc(a.no) + '"' + (S.pil[a.no] ? ' checked' : '') + ' aria-label="' + esc(a.n) + '">' +
          '<div class="n"><b>' + esc(a.n) + (a.w ? ' · ' + esc(a.w) : '') + '</b><div class="kc">' + esc(a.no) + ' · ' + tgl(a.t) + ' · ' + esc(a.pg || a.bg) +
          (a.h ? ' · perkiraan ' + rp(a.h * a.q) : '') + (a.al ? ' · alasan: ' + esc(a.al) : '') + '</div>' +
          (a.ar ? '<div class="robot">' + (a.sr ? '<b>' + esc(a.sr) + '</b> · ' : '') + esc(a.ar) + '</div>' : '') + '</div>' +
          '<div style="text-align:right"><input class="q" inputmode="numeric" data-q="' + esc(a.no) + '" value="' + esc(q) + '"><div class="kc">' + esc(a.s) + '</div></div></div>';
      }).join('') +
        '<input class="tx" id="kiCat" maxlength="300" placeholder="Catatan (wajib kalau menolak)" value="' + esc(S.cat) + '">' +
        '<div class="g2"><button type="button" class="bt" data-acc="setuju"' + (S.sibuk ? ' disabled' : '') + '>Setujui terpilih</button><button type="button" class="bt no" data-acc="tolak"' + (S.sibuk ? ' disabled' : '') + '>Tolak terpilih</button></div>';
    }
    A.innerHTML = h + S.msg;
  }
  async function putus(el, sb, aksi, opsi) {
    if (S.sibuk) return;
    var nos = Object.keys(S.pil).filter(function (k) { return S.pil[k]; }), qty = {};
    if (!nos.length) { S.msg = '<div class="ms bad">Centang dulu pengajuan yang mau diputuskan.</div>'; return gambarAcc(el); }
    if (aksi === 'tolak' && String(S.cat).trim().length < 3) { S.msg = '<div class="ms bad">Tulis alasan ditolak di catatan.</div>'; return gambarAcc(el); }
    nos.forEach(function (no) { if (S.qty[no] != null) qty[no] = String(S.qty[no]).replace(/[^0-9]/g, ''); });
    S.sibuk = true; S.msg = ''; gambarAcc(el);
    try {
      var d = await rpc(sb, 'pengadaan_aksi', { p_aksi: aksi, p_nos: nos, p_qty: Object.keys(qty).length ? qty : null, p_catatan: S.cat || '', p_ref: '', p_eta: '', p_nama: '' });
      S.msg = d && d.ok ? '<div class="ms ok">✓ ' + esc(d.pesan || 'Tersimpan.') + '</div>' : '<div class="ms bad">' + esc((d && d.pesan) || 'Gagal menyimpan.') + '</div>';
      if (d && d.ok) { S.pil = {}; S.qty = {}; S.cat = ''; }
    } catch (e) { S.msg = '<div class="ms bad">Gagal terhubung. Coba lagi.</div>'; }
    S.sibuk = false;
    await muatAlur(el, sb);
    if (window.ImporTg && aksi === 'setuju') window.ImporTg.pasang({ sb: sb, app: 'mike', wadah: el.querySelector('#kiBayar'), selesai: function () { muatAlur(el, sb); } });
  }

  // ---------- Payroll (30 Nov 2026, SQL 235 / 238 / 239) ----------
  // Satu halaman untuk Mike: Langkah gajian (cek otomatis) -> Isi gaji -> ACC -> Daftar transfer -> Kirim slip WA -> Data staf -> Riwayat.
  // Periode bawaan: tanggal 1-24 = bulan lalu (gaji dibayar awal bulan), tanggal 25 ke atas = bulan ini.
  var CSS_GJ = '.ki .lg{display:flex;gap:10px;align-items:flex-start;padding:8px 0;border-top:1px solid #eef1f5}.ki .lg:first-of-type{border-top:0}' +
    '.ki .lg .bl{flex:none;width:26px;height:26px;border-radius:50%;display:inline-flex;align-items:center;justify-content:center;font-weight:700;font-size:13px;background:#eef1f5;color:#5b6777}' +
    '.ki .lg.ok .bl{background:#d9f2e1;color:#14532d}.ki .lg.kini .bl{background:#1a78a0;color:#fff}.ki .lg.kini{background:#f3f9fc;border-radius:10px;padding:8px}' +
    '.ki .gjr{border-top:1px solid #eef1f5;padding:10px 0}.ki .gjr:first-of-type{border-top:0}' +
    '.ki .gi{display:grid;grid-template-columns:repeat(5,1fr);gap:6px;margin-top:6px}.ki .gi label{font-size:11.5px;color:#5b6777;display:block}' +
    '.ki .gi input,.ki .sf input,.ki .sf select{width:100%;box-sizing:border-box;padding:7px 8px;border:1px solid #cfd8e3;border-radius:8px;font:inherit;font-size:14px}' +
    '.ki .gi input{text-align:right}.ki .gi input.ubah{border-color:#1a78a0;background:#f3f9fc}' +
    '.ki .sf{display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-top:8px}.ki .sf label{font-size:11.5px;color:#5b6777}' +
    '.ki .pn{display:flex;align-items:center;gap:8px;margin-top:6px}.ki .pn b{flex:1;text-align:center;font-size:16px}.ki .pn button{padding:8px 12px;border:1px solid #cfd8e3;background:#fff;border-radius:9px;font:inherit;cursor:pointer}' +
    '@media (max-width:560px){.ki .gi{grid-template-columns:1fr 1fr}.ki .sf{grid-template-columns:1fr}}';
  function bulanKini() { try { return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Makassar' }).format(new Date()); } catch (e) { return new Date().toISOString().slice(0, 10); } }
  function perGeser(p, k) { var y = +p.slice(0, 4), m = +p.slice(5, 7) + k; while (m < 1) { m += 12; y--; } while (m > 12) { m -= 12; y++; } return y + '-' + ('0' + m).slice(-2); }
  function perTarget() { var s = bulanKini(); return +s.slice(8, 10) >= 25 ? s.slice(0, 7) : perGeser(s.slice(0, 7), -1); }
  var KEL_URUT = ['Direksi', 'Karyawan', 'Magang', 'DW'];
  function urutKel(a, b) { var x = KEL_URUT.indexOf(a.kel), y = KEL_URUT.indexOf(b.kel); x = x < 0 ? 9 : x; y = y < 0 ? 9 : y; return x - y || String(a.n).localeCompare(String(b.n)); }
  var n0 = function (v) { return Math.round(Number(v) || 0); };

  async function gaji(el, sb, opsi) {
    opsi = opsi || {};
    css(); if (!document.getElementById('kiCssGj')) { var s = document.createElement('style'); s.id = 'kiCssGj'; s.textContent = CSS_GJ; document.head.appendChild(s); }
    var per = opsi.per || perTarget();
    // 2 Des 2026: muat ulang diam (setelah centang) tidak mengosongkan halaman dan menjaga posisi gulir.
    var gulir = [];
    if (opsi.diam) { for (var pg = el; pg; pg = pg.parentElement) if (pg.scrollTop) gulir.push([pg, pg.scrollTop]); gulir.push([null, window.scrollY]); }
    else el.innerHTML = '<div class="ki"><h2>Payroll</h2><div class="kc">Memuat…</div></div>';
    var R;
    try {
      R = await Promise.all([rpc(sb, 'gaji_data', { p_per: per }), rpc(sb, 'gaji_cek', { p_per: per }), rpc(sb, 'gaji_transfer_baca', { p_per: per }),
        rpc(sb, 'gaji_staf_daftar').catch(function () { return null; }), rpc(sb, 'gaji_staf_riwayat_baca').catch(function () { return null; })]);
    } catch (e) { el.innerHTML = '<div class="ki"><h2>Payroll</h2><div class="ms bad">Gagal memuat. Periksa internet lalu buka lagi menu ini.</div></div>'; return; }
    var d = R[0] || {}, c = R[1] || {}, TFr = R[2] || {}, SF = R[3], RW = R[4];
    if (d.ok === false || c.ok === false) { el.innerHTML = '<div class="ki"><h2>Payroll</h2><div class="ms bad">' + esc(d.pesan || c.pesan || 'Akses ditolak.') + '</div></div>'; return; }
    var nmBl = d.nama || per, st = c.status || 'Kosong', ACC = st === 'Disetujui';
    var rows = (d.rows || []).filter(function (x) { return !(ACC && x.baru); }).sort(urutKel);
    var tf = {}; (TFr.rows || []).forEach(function (r) { tf[r.n] = r; });
    var waS = {}; (c.wa || []).forEach(function (w) { waS[w.n] = w; });
    var kirim = rows.filter(function (x) { return n0(x.thp) > 0; });
    // 1 Des 2026 (SQL 244): staf yang slipnya tidak dikirim lewat WA (penanda di data staf, atas permintaan Mike).
    var tanpaWa = {}, ditahan = {}; ((SF && SF.rows) || []).forEach(function (s) { if (s.tw) tanpaWa[s.n] = 1; if (s.th) ditahan[s.n] = 1; });
    var kirimWa = kirim.filter(function (x) { return !tanpaWa[x.n]; });
    var belumTf = kirim.filter(function (x) { return !tf[x.n] && !ditahan[x.n]; });
    var antre = kirimWa.filter(function (x) { return tf[x.n] && x.wa && x.slip && !waS[x.n]; });
    var nTf = kirim.filter(function (x) { return tf[x.n]; }).length, nWa = kirimWa.filter(function (x) { return waS[x.n]; }).length;
    var LBL = { Disetujui: ['ok', 'Disetujui'], Menunggu: ['warn', 'Menunggu ACC'], Draft: ['', 'Draft'], Kosong: ['', 'Belum diisi'] };
    var lb = LBL[st] || ['', st];

    // 1) Langkah gajian
    var dataOk = c.log > 0 && !(c.baru || []).length && !(c.gp0 || []).length;
    var L = [
      { ok: c.log > 0, t: 'Hitung absensi', k: c.log > 0 ? 'Lembur, telat, dan uang makan sudah masuk dari absen.' : 'Lembur, telat, dan uang makan dihitung dari absen staf.',
        b: !ACC ? '<a class="lk" href="form.html?f=payroll#absen">Buka Hitung absensi</a>' : '' },
      { ok: !!c.kenka, t: 'Bagi hasil Kenka', k: c.kenka ? esc(c.kenka.no) + ' sudah terbit. Bonus Jun ' + rp(c.kenka.junior) + ' dan Mike ' + rp(c.kenka.mike) + ' otomatis masuk.' :
        'Belum terbit. Terbitkan di Master Data › Bagi hasil Kenka supaya bonus Jun dan Mike ikut masuk. Lakukan sebelum ACC.' },
      { ok: dataOk, t: 'Periksa dan simpan data gaji', k: dataOk ? 'Data gaji semua staf aktif sudah tersimpan.' : (c.stop || []).map(esc).join(' ') || 'Isi di bagian "Isi gaji" di bawah, lalu tekan Simpan.' },
      { ok: ACC, t: 'ACC gaji', k: ACC ? 'Sudah disetujui. Angka dikunci dan slip gaji sudah dibuat.' : 'Setelah ACC, angka dikunci dan slip gaji dibuat.' },
      { ok: ACC && kirim.length > 0 && nTf >= kirim.length, t: 'Transfer gaji', k: nTf + ' dari ' + kirim.length + ' orang sudah ditransfer.' },
      { ok: ACC && kirimWa.length > 0 && nWa >= kirimWa.length, t: 'Kirim slip lewat WA', k: nWa + ' dari ' + kirimWa.length + ' slip sudah dikirim.' }
    ];
    var kini = -1; L.forEach(function (x, i) { if (kini < 0 && !x.ok && !(i === 1 && ACC)) kini = i; });
    var h = '<div class="ki"><h2>Payroll</h2>' +
      '<div class="pn"><button type="button" data-gper="-1">‹</button><b>Gaji ' + esc(nmBl) + ' <span class="chip ' + lb[0] + '">' + esc(lb[1]) + '</span></b><button type="button" data-gper="1">›</button></div>' +
      '<div class="kt"><h3>Langkah gajian ' + esc(nmBl) + '</h3>' + (kini < 0 ? '<div class="ms ok">Semua langkah gajian ' + esc(nmBl) + ' sudah selesai.</div>' : '') +
      L.map(function (x, i) {
        var lewat = i === 1 && ACC && !x.ok;
        return '<div class="lg' + (x.ok ? ' ok' : '') + (i === kini ? ' kini' : '') + '"><span class="bl">' + (x.ok ? '✓' : i + 1) + '</span><div class="n"><b>' + x.t + '</b>' +
          (i === kini ? ' <span class="chip warn">Sekarang</span>' : '') + (lewat ? ' <span class="chip">Dilewati</span>' : '') + '<div class="kc">' + x.k + '</div>' + (x.b ? '<div style="margin-top:4px">' + x.b + '</div>' : '') + '</div></div>';
      }).join('') +
      ((c.warn || []).length ? '<div class="ms" style="background:#fff4e5;color:#8a3d00">Perlu dicek: ' + c.warn.map(esc).join(' ') + '</div>' : '') +
      '<div class="g2"><button type="button" class="bt" data-gpdf="1" style="background:#fff;color:#1a78a0;border:1px solid #1a78a0">Simpan PDF laporan</button>' +
      (ACC ? '<button type="button" class="bt no" data-gbuka="1">Buka kembali (koreksi)</button>' : '<span></span>') + '</div><div class="ms" id="gjMs" hidden></div></div>';

    // 2) Isi gaji (selama belum ACC)
    if (!ACC) {
      h += '<div class="kt"><h3>Isi gaji ' + esc(nmBl) + '</h3><div class="kc">Ubah angka yang perlu, lalu tekan <b>Simpan data gaji</b>. Gaji pokok di sini hanya untuk bulan ini; untuk mengubah gaji tetap, pakai <b>Data staf</b> di bawah. ' +
        'Uang makan dan BPJS mengikuti data staf dan absensi.</div>' +
        KEL_URUT.concat(rows.map(function (x) { return x.kel; })).filter(function (k, i, A) { return k && A.indexOf(k) === i; }).map(function (k) {
          var rr = rows.filter(function (x) { return x.kel === k; }); if (!rr.length) return '';
          return '<div class="kc" style="margin-top:10px;font-weight:700;color:#1c2430">' + esc(k) + '</div>' + rr.map(function (x) {
            var inp = function (f, nm, v) { return '<div><label>' + nm + '</label><input type="number" inputmode="numeric" min="0" step="1000" data-f="' + f + '" value="' + n0(v) + '"></div>'; };
            return '<div class="gjr" data-n="' + esc(x.n) + '" data-um="' + n0(x.um) + '" data-bk="' + n0(x.bk) + '" data-bp="' + n0(x.bp) + '"><b>' + esc(x.n) + '</b> <span class="kc">' + esc(x.div || '') + '</span>' +
              (x.baru ? ' <span class="chip warn">belum disimpan</span>' : '') +
              '<div class="gi">' + inp('gpu', 'Gaji pokok', x.gp) + inp('lb', 'Lembur', x.lb) + inp('bn', 'Bonus', x.bn) + inp('tl', 'Telat / alpa', x.tl) + inp('ks', 'Kasbon', x.ks) + '</div>' +
              '<div class="kc" style="margin-top:4px">Uang makan ' + rp(x.um) + ' · BPJS ' + rp(x.bk) + ' · <b style="color:#1c2430">Diterima <span data-thp>' + rp(x.thp) + '</span></b></div>' +
              '<input class="tx" data-f="cat" placeholder="Catatan (boleh kosong)" value="' + esc(x.cat || '') + '"></div>';
          }).join('');
        }).join('') +
        '<div class="row"><div class="n"><b>Total diterima semua staf</b></div><b id="gjTot">' + rp(rows.reduce(function (a, x) { return a + n0(x.thp); }, 0)) + '</b></div>' +
        '<div class="g2"><button type="button" class="bt" data-gsim="1" style="background:#fff;color:#1a78a0;border:1px solid #1a78a0">Simpan data gaji</button>' +
        '<button type="button" class="bt" data-gacc="1">Simpan &amp; ACC gaji</button></div><div class="ms" id="gjMs2" hidden></div></div>';
    }

    // 3) Bayar & kirim slip (1 Des 2026: daftar transfer dan daftar WA digabung, satu baris per orang:
    //    centang setelah transfer -> tombol Kirim WA muncul -> slip terkirim. Urutan ini mencegah slip terkirim sebelum gaji ditransfer.)
    if (kirim.length) {
      var sisa = kirim.reduce(function (a, x) { return a + (tf[x.n] ? 0 : n0(x.thp)); }, 0);
      var belum = nTf < kirim.length || nWa < kirimWa.length;
      h += '<details class="kt"' + (ACC && belum ? ' open' : '') + '><summary style="cursor:pointer;font-weight:700;font-size:15.5px">Transfer &amp; kirim slip · ' + nTf + ' / ' + kirim.length + ' ditransfer · ' + nWa + ' / ' + kirimWa.length + ' slip terkirim</summary>' +
        (!ACC ? '<div class="ms bad">Gaji ' + esc(nmBl) + ' belum di-ACC. Angka masih bisa berubah; transfer setelah ACC.</div>' :
          '<div class="kc" style="margin:6px 0">Untuk setiap orang: <b>1.</b> transfer gajinya, <b>2.</b> centang kotaknya, <b>3.</b> tekan <b>Kirim WA</b> (WA terbuka dengan pesan dan link slip, tinggal kirim). Tanda centang terlihat di semua HP, jadi tidak ada yang ditransfer dua kali.' +
          (sisa ? ' Sisa belum ditransfer <b>' + rp(sisa) + '</b>.' : ' Semua sudah ditransfer.') + '</div>' +
          // 2 Des 2026: tombol massal untuk Mike (centang semua, lalu kirim semua slip berurutan tanpa dobel)
          '<div class="g2" style="margin:8px 0">' + (belumTf.length ? '<button type="button" class="bt" data-gtfall="1" style="background:#fff;color:#1a78a0;border:1px solid #1a78a0">Centang semua sudah ditransfer (' + belumTf.length + ')</button>' : '<span class="chip">✓ Semua sudah dicentang</span>') +
          (antre.length ? '<button type="button" class="bt" data-gwaall="1">Kirim slip ke semua (' + antre.length + ')</button>' : '<span class="chip">' + (nWa ? '✓ Semua slip WA sudah dikirim' : 'Centang transfer dulu, lalu kirim slip') + '</span>') + '</div>') +
        KEL_URUT.concat(kirim.map(function (x) { return x.kel; })).filter(function (k, i, A) { return k && A.indexOf(k) === i; }).map(function (k) {
          var rr = kirim.filter(function (x) { return x.kel === k; }); if (!rr.length) return '';
          return '<div class="kc" style="margin-top:8px;font-weight:700">' + esc(k) + '</div>' + rr.map(function (x) {
            var j = n0(x.thp), t = tf[x.n], w = waS[x.n], pesan = 'Halo ' + x.n + ', berikut slip gaji ' + nmBl + ' dari Moscow Supplies: ' + x.slip;
            var aksi;
            if (!ACC) aksi = '';
            else if (ditahan[x.n] && !t) aksi = '<span class="chip warn">Ditahan dulu: menunggu keputusan manajemen</span>';
            else if (tanpaWa[x.n]) aksi = '<span class="chip">Slip tidak lewat WA</span>';
            else if (!x.slip) aksi = '<span class="chip">Slip belum ada</span>';
            else if (!t) aksi = '<span class="chip">Kirim WA setelah dicentang</span>';
            else if (!x.wa) aksi = '<span class="chip warn">No. WA kosong</span>';
            else aksi = '<a class="bt" data-gwa="' + esc(x.n) + '" style="text-decoration:none;padding:7px 12px' + (w ? ';background:#5b6777' : '') + '" target="_blank" rel="noopener" href="https://wa.me/' + esc(x.wa) + '?text=' + encodeURIComponent(pesan) + '">' + (w ? 'Kirim lagi' : 'Kirim WA') + '</a>';
            return '<div class="row"><input type="checkbox" data-gtf="1" data-nm="' + esc(x.n) + '" data-j="' + j + '"' + (t ? ' checked' : '') + (ACC && !(ditahan[x.n] && !t) ? '' : ' disabled') + ' aria-label="Sudah ditransfer"><div class="n"><b>' + esc(x.n) + '</b>' +
              '<div class="kc">' + esc(x.div || '') + (t ? ' · <span style="color:#14532d">✓ ditransfer ' + esc(t.w) + '</span>' : '') + (w ? ' · <span style="color:#14532d">✓ slip dikirim ' + esc(w.w) + '</span>' : '') + '</div>' +
              (ACC ? '<div style="margin-top:6px;display:flex;gap:10px;align-items:center;flex-wrap:wrap">' + aksi + (x.slip ? ' <a class="lk" target="_blank" rel="noopener" href="' + esc(x.slip) + '">Lihat slip</a>' : '') + '</div>' : '') + '</div>' +
              '<div style="text-align:right;white-space:nowrap"><b' + (t ? ' style="text-decoration:line-through;color:#5b6777"' : '') + '>' + rp(j) + '</b><div><button type="button" class="lk" data-salin="' + j + '">Salin</button></div></div></div>';
          }).join('');
        }).join('') +
        '<div class="row"><div class="n"><b>Total transfer</b></div><b>' + rp(kirim.reduce(function (a, x) { return a + n0(x.thp); }, 0)) + '</b></div><div class="ms" id="gjTfMs" hidden></div></details>';
    }

    // 5) Data staf
    if (SF && SF.ok) {
      var sr = SF.rows || [], akt = sr.filter(function (x) { return x.aktif; });
      var opsiKel = function (v) { return ['Karyawan', 'Magang', 'Direksi', 'DW'].map(function (k) { return '<option' + (k === v ? ' selected' : '') + '>' + k + '</option>'; }).join(''); };
      var form = function (x, baru) {
        x = x || {};
        return '<div class="sf" data-sf="' + (baru ? '' : esc(x.n)) + '">' + (baru ? '<div style="grid-column:1/-1"><label>Nama lengkap</label><input data-s="nama"></div>' : '') +
          '<div><label>Jabatan</label><input data-s="divisi" value="' + esc(x.div || '') + '"></div><div><label>Kelompok</label><select data-s="kelompok">' + opsiKel(x.kel || 'Karyawan') + '</select></div>' +
          '<div><label>Gaji pokok per bulan</label><input type="number" inputmode="numeric" min="0" step="50000" data-s="gp" value="' + (baru ? '' : n0(x.gp)) + '"></div>' +
          '<div><label>Uang makan per bulan</label><input type="number" inputmode="numeric" min="0" step="10000" data-s="um" value="' + (baru ? '0' : n0(x.um)) + '"></div>' +
          '<div><label>BPJS dipotong dari gaji</label><input type="number" inputmode="numeric" min="0" data-s="bk" value="' + (baru ? '0' : n0(x.bk)) + '"></div>' +
          '<div><label>BPJS ditanggung PT</label><input type="number" inputmode="numeric" min="0" data-s="bp" value="' + (baru ? '0' : n0(x.bp)) + '"></div>' +
          '<div style="grid-column:1/-1"><label>Nomor WA (contoh 0812…)</label><input inputmode="tel" data-s="wa" value="' + esc(x.wa || '') + '"></div>' +
          '<div style="grid-column:1/-1;display:flex;gap:8px;flex-wrap:wrap"><button type="button" class="bt" data-ssim="' + (baru ? 'tambah' : 'ubah') + '">' + (baru ? 'Tambah staf' : 'Simpan perubahan') + '</button>' +
          (baru ? '' : x.aktif ? '<button type="button" class="bt no" data-sres="1">Resign / berhenti</button>' : '<button type="button" class="bt" data-sakt="1" style="background:#14532d">Aktifkan lagi</button>') + '</div></div>';
      };
      h += '<details class="kt"><summary style="cursor:pointer;font-weight:700;font-size:15.5px">Data staf · ' + akt.length + ' aktif</summary>' +
        '<div class="kc" style="margin:6px 0">Ubah gaji pokok tetap, jabatan, BPJS, dan nomor WA; tambah staf baru; atau tandai staf yang resign. Staf yang resign tidak dihapus, riwayat gajinya tetap tersimpan untuk pajak. ' +
        'Staf baru juga perlu didaftarkan di <a class="lk" href="form.html?f=payroll#absensi">Absensi staf</a> supaya absennya terhitung.</div>' +
        '<details style="margin:8px 0"><summary class="lk" style="cursor:pointer">+ Tambah staf baru</summary>' + form(null, true) + '</details>' +
        sr.map(function (x) {
          return '<details class="row" style="display:block"><summary style="cursor:pointer;list-style:none"><b>' + esc(x.n) + '</b> ' + (x.aktif ? '' : '<span class="chip">resign</span> ') +
            '<span class="kc">' + esc(x.div || '') + ' · ' + esc(x.kel || '') + ' · ' + rp(x.gp) + (x.aktif && !x.wa ? ' · <span style="color:#8a3d00">WA kosong</span>' : '') + '</span> <span class="lk">Ubah</span></summary>' + form(x, false) + '</details>';
        }).join('') + '<div class="ms" id="gjSfMs" hidden></div></details>';
    }

    // 6) Riwayat perubahan
    var NK = { gaji_pokok: 'Gaji pokok', uang_makan: 'Uang makan', bpjs_karyawan: 'BPJS karyawan', bpjs_ditanggung_pt: 'BPJS ditanggung PT', divisi: 'Jabatan', kelompok: 'Kelompok', aktif: 'Aktif' };
    var angka = function (k, v) { return /^(gaji_pokok|uang_makan|bpjs)/.test(k) && v != null && v !== '' ? rp(v) : esc(v == null ? '-' : v); };
    if (RW && RW.ok) h += '<details class="kt"><summary style="cursor:pointer;font-weight:700;font-size:15.5px">Riwayat perubahan data staf</summary><div class="kc" style="margin:6px 0">Setiap perubahan gaji pokok, uang makan, BPJS, jabatan, dan status staf tercatat otomatis.</div>' +
      (RW.rows.length ? RW.rows.map(function (r) { return '<div class="row"><div class="n"><b>' + esc(r.n) + '</b> · ' + esc(NK[r.k] || r.k) + ': ' + angka(r.k, r.a) + ' → <b>' + angka(r.k, r.b) + '</b><div class="kc">' + esc(r.w) + ' · oleh ' + esc(r.o) + '</div></div></div>'; }).join('') : '<div class="kc">Belum ada perubahan.</div>') + '</details>';
    el.innerHTML = h + '</div>';
    gulir.forEach(function (g) { if (g[0]) g[0].scrollTop = g[1]; else window.scrollTo(0, g[1]); });

    // ---------- aksi ----------
    var ulang = function () { return gaji(el, sb, Object.assign({}, opsi, { per: per, diam: false })); };
    var tUlang = null, jalan = 0;
    var ulangDiam = function () { clearTimeout(tUlang); tUlang = setTimeout(function () { if (jalan) return ulangDiam(); gaji(el, sb, Object.assign({}, opsi, { per: per, diam: true })); }, 2500); };
    var pesan = function (id, t, ok) { var m = el.querySelector('#' + id); if (!m) return; m.hidden = false; m.className = 'ms ' + (ok ? 'ok' : 'bad'); m.textContent = t; m.scrollIntoView({ block: 'nearest' }); };
    var kotor = false;
    var hitung = function () {
      var tot = 0;
      el.querySelectorAll('.gjr').forEach(function (r) {
        var g = function (f) { var i = r.querySelector('[data-f="' + f + '"]'); return i ? n0(i.value) : 0; };
        var t = g('gpu') + n0(r.dataset.um) + g('lb') + g('bn') - n0(r.dataset.bk) - g('tl') - g('ks');
        r.querySelector('[data-thp]').textContent = rp(t); r.querySelector('[data-thp]').style.color = t < 0 ? '#b3261e' : ''; tot += t;
      });
      var T = el.querySelector('#gjTot'); if (T) T.textContent = rp(tot);
    };
    el.oninput = function (e) { if (e.target.closest('.gjr')) { kotor = true; e.target.classList.add('ubah'); hitung(); } };
    var sibuk = false;
    var simpan = async function () {
      var items = [], salah = '';
      el.querySelectorAll('.gjr').forEach(function (r) {
        var g = function (f) { var i = r.querySelector('[data-f="' + f + '"]'); return i ? n0(i.value) : 0; };
        var it = { n: r.dataset.n, gpu: g('gpu'), um: n0(r.dataset.um), lb: g('lb'), bn: g('bn'), bk: n0(r.dataset.bk), bp: n0(r.dataset.bp), tl: g('tl'), ks: g('ks'),
          cat: (r.querySelector('[data-f="cat"]') || {}).value || '' };
        if (it.gpu + it.um + it.lb + it.bn - it.bk - it.tl - it.ks < 0) salah = salah || it.n;
        items.push(it);
      });
      if (salah) throw new Error('Gaji ' + salah + ' jadi minus. Periksa kasbon atau potongannya.');
      var r = await rpc(sb, 'gaji_simpan', { p_per: per, p_oleh: '', p_kirim: false, p_yakin: true, p_tarik: false, p_items: items,
        p_token: 'kb-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8) });
      if (!r || !r.ok) throw new Error((r && r.pesan) || 'Gagal menyimpan.');
      kotor = false; return r;
    };
    var acc = async function (tanpaKenka) {
      var r = await rpc(sb, 'gaji_putus', { p_per: per, p_aksi: 'setuju', p_catatan: tanpaKenka ? 'ACC tanpa bonus Kenka' : '' });
      return r || {};
    };
    // Kirim slip berurutan: satu layar, satu tombol per orang. Ketuk -> WA terbuka dengan pesan siap kirim -> tandai terkirim -> orang berikutnya.
    // Yang sudah terkirim tidak masuk antrean, tombol dikunci sesaat supaya ketukan ganda tidak membuka dua kali.
    var kirimBeruntun = function () {
      var Q = antre.slice(), i = 0, kunci = false, lama = document.getElementById('gjQ'); if (lama) lama.remove();
      var ov = document.createElement('div'); ov.id = 'gjQ';
      ov.style.cssText = 'position:fixed;inset:0;z-index:9999;background:rgba(12,31,64,.55);display:flex;align-items:flex-end;justify-content:center;padding:16px';
      document.body.appendChild(ov);
      var tutup = function () { ov.remove(); ulang(); };
      var gambarQ = function () {
        if (i >= Q.length) {
          ov.innerHTML = '<div class="kt" style="width:100%;max-width:440px;margin:0"><h3>Selesai ✓</h3><div class="kc">' + Q.length + ' slip sudah dibuka di WhatsApp. Pastikan setiap pesan sudah benar-benar terkirim di WhatsApp.</div><div style="margin-top:12px"><button type="button" class="bt" data-qt="1" style="width:100%">Tutup</button></div></div>';
          ov.querySelector('[data-qt]').onclick = tutup; return;
        }
        var x = Q[i], psn = 'Halo ' + x.n + ', berikut slip gaji ' + nmBl + ' dari Moscow Supplies: ' + x.slip;
        ov.innerHTML = '<div class="kt" style="width:100%;max-width:440px;margin:0"><div class="kc">Kirim slip ' + (i + 1) + ' dari ' + Q.length + '</div><h3 style="margin:4px 0">' + esc(x.n) + '</h3>' +
          '<div class="kc">' + esc(x.div || '') + ' · ' + rp(x.thp) + '</div><div class="kc" style="margin-top:8px">Ketuk tombol di bawah, tekan <b>Kirim</b> di WhatsApp, lalu kembali ke sini untuk orang berikutnya.</div>' +
          '<a class="bt" data-qk="1" target="_blank" rel="noopener" href="https://wa.me/' + esc(x.wa) + '?text=' + encodeURIComponent(psn) + '" style="display:block;text-align:center;text-decoration:none;margin-top:12px;padding:13px">Buka WhatsApp ' + esc(x.n.split(' ')[0]) + '</a>' +
          '<div style="display:flex;justify-content:space-between;margin-top:10px"><button type="button" class="lk" data-ql="1">Lewati orang ini</button><button type="button" class="lk" data-qb="1">Berhenti</button></div></div>';
        ov.querySelector('[data-qk]').onclick = function (ev) {
          if (kunci) { ev.preventDefault(); return; } kunci = true;
          rpc(sb, 'gaji_wa_tandai', { p_per: per, p_nama: x.n }).catch(function () { });
          setTimeout(function () { kunci = false; i++; gambarQ(); }, 1200);
        };
        ov.querySelector('[data-ql]').onclick = function () { i++; gambarQ(); };
        ov.querySelector('[data-qb]').onclick = tutup;
      };
      gambarQ();
    };
    el.onclick = async function (e) {
      var t;
      if ((t = e.target.closest('[data-gper]'))) { opsi.per = perGeser(per, +t.getAttribute('data-gper')); gaji(el, sb, opsi); return; }
      if ((t = e.target.closest('[data-salin]'))) { var v = t.getAttribute('data-salin'); try { await navigator.clipboard.writeText(v); t.textContent = 'Tersalin'; } catch (er) { prompt('Salin angka ini:', v); } setTimeout(function () { t.textContent = 'Salin'; }, 1500); return; }
      if ((t = e.target.closest('[data-gtfall]'))) {
        if (sibuk) return;
        var tot2 = belumTf.reduce(function (a, x) { return a + n0(x.thp); }, 0);
        if (!confirm('Tandai ' + belumTf.length + ' orang SUDAH ditransfer, total ' + rp(tot2) + '?\n\n' + belumTf.map(function (x) { return '• ' + x.n + '  ' + rp(x.thp); }).join('\n') + '\n\nPastikan semuanya benar-benar sudah ditransfer.')) return;
        sibuk = true; t.disabled = true; var gagal2 = [];
        for (var i2 = 0; i2 < belumTf.length; i2++) {
          var x2 = belumTf[i2]; t.textContent = 'Mencentang ' + (i2 + 1) + ' / ' + belumTf.length + '…';
          try { var r2 = await rpc(sb, 'gaji_transfer_tandai', { p_per: per, p_nama: x2.n, p_jumlah: n0(x2.thp), p_sudah: true }); if (!r2 || !r2.ok) gagal2.push(x2.n); } catch (er) { gagal2.push(x2.n); }
        }
        sibuk = false;
        if (gagal2.length) { pesan('gjTfMs', 'Gagal dicentang: ' + gagal2.join(', ') + '. Coba centang manual.'); setTimeout(ulang, 2500); } else ulang();
        return;
      }
      if ((t = e.target.closest('[data-gwaall]'))) { kirimBeruntun(); return; }
      if ((t = e.target.closest('[data-gwa]'))) { rpc(sb, 'gaji_wa_tandai', { p_per: per, p_nama: t.getAttribute('data-gwa') }).then(function () { setTimeout(ulang, 1500); }).catch(function () { }); return; }
      if ((t = e.target.closest('[data-gtf]'))) {
        // 2 Des 2026: centang langsung tersimpan tanpa memuat ulang halaman, jadi beberapa orang bisa dicentang berturut-turut.
        var nm = t.getAttribute('data-nm'), j = Number(t.getAttribute('data-j')), on = t.checked;
        if (!on && !confirm('Batalkan tanda transfer ' + nm + '?')) { t.checked = true; return; }
        t.disabled = true; jalan++;
        var ket = t.closest('.row').querySelector('.n .kc');
        try {
          var r = await rpc(sb, 'gaji_transfer_tandai', { p_per: per, p_nama: nm, p_jumlah: j, p_sudah: on }); if (!r || !r.ok) throw new Error((r && r.pesan) || 'gagal');
          if (ket) { var tn = ket.querySelector('[data-tfbaru]'); if (tn) tn.remove(); if (on) ket.insertAdjacentHTML('beforeend', '<span data-tfbaru="1" style="color:#14532d"> · ✓ ditransfer barusan</span>'); }
        } catch (er) { t.checked = !on; pesan('gjTfMs', 'Gagal menyimpan ' + nm + ': ' + er.message); }
        t.disabled = false; jalan--; ulangDiam();
        return;
      }
      if (sibuk) return;
      if ((t = e.target.closest('[data-gpdf]'))) {
        sibuk = true; t.disabled = true; t.textContent = 'Membuat PDF…';
        try { await pdfGaji(d); } catch (er) { pesan('gjMs', 'PDF gagal dibuat: ' + (er && er.message || er) + '. Periksa internet lalu coba lagi.'); }
        sibuk = false; t.disabled = false; t.textContent = 'Simpan PDF laporan'; return;
      }
      if ((t = e.target.closest('[data-gsim]'))) {
        if (!c.log && !confirm('Absensi ' + nmBl + ' belum dihitung, jadi lembur dan telat masih 0. Simpan tetap?')) return;
        sibuk = true; t.disabled = true; t.textContent = 'Menyimpan…';
        try { var r1 = await simpan(); pesan('gjMs2', r1.pesan, true); setTimeout(ulang, 1200); }
        catch (er) { pesan('gjMs2', er.message); t.disabled = false; t.textContent = 'Simpan data gaji'; }
        sibuk = false; return;
      }
      if ((t = e.target.closest('[data-gacc]'))) {
        if (!c.log && !confirm('Absensi ' + nmBl + ' belum dihitung, jadi lembur dan telat masih 0. Lanjut?')) return;
        var tot = el.querySelector('#gjTot') ? el.querySelector('#gjTot').textContent : '';
        if (!confirm('ACC gaji ' + nmBl + '? Total diterima semua staf ' + tot + '. Setelah ACC angka dikunci dan slip gaji dibuat.')) return;
        sibuk = true; t.disabled = true; t.textContent = 'Memproses…';
        try {
          await simpan();
          var r2 = await acc(false);
          if (!r2.ok && r2.kenka) {
            if (confirm(r2.pesan + '\n\nTekan OK untuk ACC TANPA bonus Kenka. Tekan Batal untuk menerbitkan bagi hasil Kenka dulu.')) r2 = await acc(true);
            else { pesan('gjMs2', 'Belum di-ACC. Terbitkan bagi hasil Kenka dulu, lalu tekan Simpan & ACC lagi.'); sibuk = false; t.disabled = false; t.textContent = 'Simpan & ACC gaji'; return; }
          }
          if (!r2.ok) throw new Error(r2.pesan || 'ACC gagal.');
          pesan('gjMs2', r2.pesan, true); setTimeout(ulang, 1500);
        } catch (er) { pesan('gjMs2', er.message); t.disabled = false; t.textContent = 'Simpan & ACC gaji'; }
        sibuk = false; return;
      }
      if ((t = e.target.closest('[data-gbuka]'))) {
        var al = prompt('Buka kembali gaji ' + nmBl + ' untuk dikoreksi?\nSlip yang sudah dikirim jadi tidak berlaku dan harus dikirim ulang setelah ACC lagi.\n\nTulis alasannya:');
        if (al == null) return; if (al.trim().length < 3) { pesan('gjMs', 'Tulis alasan membuka kembali (minimal 3 huruf).'); return; }
        sibuk = true; t.disabled = true;
        try { var r3 = await rpc(sb, 'gaji_putus', { p_per: per, p_aksi: 'buka', p_catatan: al.trim() }); if (!r3 || !r3.ok) throw new Error((r3 && r3.pesan) || 'Gagal.'); pesan('gjMs', r3.pesan, true); setTimeout(ulang, 1200); }
        catch (er) { pesan('gjMs', er.message); t.disabled = false; }
        sibuk = false; return;
      }
      var sf = e.target.closest('[data-sf]');
      if (sf && (t = e.target.closest('[data-ssim],[data-sres],[data-sakt]'))) {
        var g = function (k) { var i = sf.querySelector('[data-s="' + k + '"]'); return i ? String(i.value || '').trim() : ''; };
        var p, nama = sf.getAttribute('data-sf') || g('nama');
        if (t.hasAttribute('data-sres')) {
          var tg = prompt('Tandai ' + nama + ' resign / berhenti.\nData dan riwayat gajinya tetap tersimpan.\n\nTanggal terakhir kerja (contoh 31 Okt 2026):');
          if (tg == null) return; p = { aksi: 'resign', nama: nama, tanggal: tg.trim() };
        } else if (t.hasAttribute('data-sakt')) {
          if (!confirm('Aktifkan lagi ' + nama + '?')) return; p = { aksi: 'aktif', nama: nama };
        } else {
          p = { aksi: t.getAttribute('data-ssim'), nama: nama, divisi: g('divisi'), kelompok: g('kelompok'), gp: g('gp'), um: g('um'), bk: g('bk'), bp: g('bp'), wa: g('wa') };
          if (p.aksi === 'tambah' && (!p.nama || !p.divisi || p.gp === '')) { pesan('gjSfMs', 'Isi nama, jabatan, dan gaji pokok staf baru.'); return; }
          if (p.aksi === 'ubah' && !confirm('Simpan perubahan data ' + nama + '?')) return;
        }
        sibuk = true; t.disabled = true;
        try { var r4 = await rpc(sb, 'gaji_staf_ubah', { p: p }); if (!r4 || !r4.ok) throw new Error((r4 && r4.pesan) || 'Gagal.'); alert(r4.pesan); ulang(); }
        catch (er) { pesan('gjSfMs', er.message); t.disabled = false; }
        sibuk = false; return;
      }
    };
    window.onbeforeunload = function () { return kotor ? 'Ada perubahan gaji yang belum disimpan.' : undefined; };
  }

  // PDF laporan payroll resmi (logo, kop PT, per kelompok, tanda tangan). Pola sama dengan ajuan-pdf.js (jsPDF + autoTable).
  function skrip(src) { return new Promise(function (ok, no) { var s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = function () { no(new Error('gagal memuat ' + src)); }; document.head.appendChild(s); }); }
  function logoPng() {
    return new Promise(function (ok) {
      var im = new Image(); im.onload = function () { var c = document.createElement('canvas'); c.width = im.width; c.height = im.height; c.getContext('2d').drawImage(im, 0, 0); ok({ data: c.toDataURL('image/png'), w: im.width, h: im.height }); };
      im.onerror = function () { ok(null); }; im.src = 'logo-warna.png';
    });
  }
  async function pdfGaji(d) {
    if (!d) throw new Error('data gaji tidak ada');
    if (!(window.jspdf && window.jspdf.jsPDF)) await skrip('https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js');
    if (!window.jspdf.jsPDF.API.autoTable) await skrip('https://cdnjs.cloudflare.com/ajax/libs/jspdf-autotable/3.8.2/jspdf.plugin.autotable.min.js');
    var lg = await logoPng(), doc = new window.jspdf.jsPDF({ unit: 'mm', format: 'a4', orientation: 'landscape' });
    var W = 297, L = 12, R = W - 12, NAVY = [12, 31, 64], st = d.status || 'Draft', final = st === 'Disetujui';
    var n0 = function (v) { return Math.round(Number(v) || 0); }, f = function (v) { v = n0(v); return v ? v.toLocaleString('id-ID') : '-'; };
    if (lg) doc.addImage(lg.data, 'PNG', L, 9, 34, 34 * lg.h / lg.w);
    doc.setFont('helvetica', 'bold'); doc.setFontSize(15); doc.setTextColor.apply(doc, NAVY);
    doc.text('LAPORAN PAYROLL', R, 14, { align: 'right' });
    doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.setTextColor(90, 102, 119);
    doc.text('PT. Toentoenan Langkah Elohim (Moscow Supplies)', R, 19.5, { align: 'right' });
    doc.text('Jl. Raya Kerobokan No. 8, Kuta Utara, Badung, Bali', R, 24, { align: 'right' });
    doc.setDrawColor.apply(doc, NAVY); doc.setLineWidth(0.8); doc.line(L, 29, R, 29);
    doc.setFontSize(9.5); doc.setTextColor(15, 27, 42);
    doc.setFont('helvetica', 'bold'); doc.text('Periode: ' + (d.nama || d.per), L, 35.5);
    doc.text('Status: ' + (final ? 'Disetujui' : st.toUpperCase() + ' (belum final)'), L + 90, 35.5);
    var KEL = ['Direksi', 'Karyawan', 'Magang'], rows = (d.rows || []).filter(function (x) { return !(final && x.baru); }), body = [], T = { gp: 0, um: 0, lb: 0, bn: 0, br: 0, bk: 0, tl: 0, ks: 0, thp: 0, bp: 0 }, no = 0;
    rows.forEach(function (x) { if (KEL.indexOf(x.kel) < 0) KEL.push(x.kel || 'Lainnya'); });
    KEL.forEach(function (k) {
      var rr = rows.filter(function (x) { return (x.kel || 'Lainnya') === k; }).sort(function (a, b) { return String(a.n).localeCompare(String(b.n)); });
      if (!rr.length) return;
      body.push([{ content: k.toUpperCase(), colSpan: 12, styles: { fillColor: [231, 243, 249], textColor: NAVY, fontStyle: 'bold' } }]);
      rr.forEach(function (x) {
        var br = n0(x.gp) + n0(x.um) + n0(x.lb) + n0(x.bn);
        ['gp', 'um', 'lb', 'bn', 'bk', 'tl', 'ks', 'thp', 'bp'].forEach(function (c) { T[c] += n0(x[c]); }); T.br += br;
        body.push([String(++no), x.n + (x.baru ? '\n(angka bawaan, belum disimpan)' : ''), x.div || '-', f(x.gp), f(x.um), f(x.lb), f(x.bn), f(br), f(x.bk), f(x.tl), f(x.ks), f(x.thp)]);
      });
    });
    doc.autoTable({
      startY: 40, head: [['No', 'Nama', 'Jabatan', 'Gaji pokok', 'Uang makan', 'Lembur', 'Bonus', 'Bruto', 'BPJS karyawan', 'Telat / alpa', 'Kasbon', 'Take home pay']],
      body: body, foot: [['', 'TOTAL', '', f(T.gp), f(T.um), f(T.lb), f(T.bn), f(T.br), f(T.bk), f(T.tl), f(T.ks), f(T.thp)]],
      margin: { left: L, right: 12 }, styles: { font: 'helvetica', fontSize: 7.6, cellPadding: 1.2, textColor: [15, 27, 42], lineColor: [226, 231, 238], lineWidth: 0.2, valign: 'top' },
      headStyles: { fillColor: NAVY, textColor: 255, fontStyle: 'bold', halign: 'center' }, footStyles: { fillColor: [231, 243, 249], textColor: NAVY, fontStyle: 'bold', halign: 'right' },
      columnStyles: { 0: { cellWidth: 8, halign: 'center' }, 1: { cellWidth: 52 }, 2: { cellWidth: 30 }, 3: { halign: 'right' }, 4: { halign: 'right' }, 5: { halign: 'right' }, 6: { halign: 'right' }, 7: { halign: 'right' }, 8: { halign: 'right' }, 9: { halign: 'right' }, 10: { halign: 'right' }, 11: { halign: 'right', fontStyle: 'bold' } }
    });
    var y = doc.lastAutoTable.finalY + 6; if (y > 165) { doc.addPage(); y = 18; }
    doc.setFont('helvetica', 'normal'); doc.setFontSize(8); doc.setTextColor(90, 102, 119);
    doc.text(doc.splitTextToSize('Bruto = gaji pokok + uang makan + lembur + bonus. Take home pay = bruto - BPJS karyawan - potongan telat/alpa - kasbon. BPJS ditanggung perusahaan (di luar take home pay): Rp ' + f(T.bp) + '. Kasbon adalah pelunasan pinjaman yang dipotong dari gaji.' + (final ? '' : ' Laporan ini BELUM FINAL: angka bisa berubah sampai gaji periode ini disetujui.'), 175), L, y);
    doc.setTextColor(15, 27, 42); doc.setFontSize(9);
    doc.text('Badung, ' + new Date().toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' }), R - 32, y, { align: 'center' });
    doc.text('Disetujui oleh,', R - 32, y + 5, { align: 'center' });
    doc.setDrawColor(15, 27, 42); doc.setLineWidth(0.2); doc.line(R - 60, y + 25, R - 4, y + 25);
    doc.setFont('helvetica', 'bold'); doc.text('Michael Bogaard', R - 32, y + 29.5, { align: 'center' });
    doc.setFont('helvetica', 'normal'); doc.text('Komisaris', R - 32, y + 34, { align: 'center' });
    var np = doc.getNumberOfPages();
    for (var i = 1; i <= np; i++) {
      doc.setPage(i); doc.setFontSize(7.5); doc.setTextColor(90, 102, 119);
      doc.text('Moscow Supplies · Laporan payroll ' + (d.nama || d.per) + ' · dicetak ' + new Date().toLocaleString('id-ID'), L, 203);
      doc.text('Halaman ' + i + ' / ' + np, R, 203, { align: 'right' });
      // 1 Des 2026: watermark transparan supaya angka di bawahnya tetap terbaca (dulu menutupi angka).
      if (!final) { try { doc.saveGraphicsState(); doc.setGState(new doc.GState({ opacity: 0.12 })); } catch (e) { } doc.setFontSize(60); doc.setTextColor(200, 40, 40); doc.text('DRAFT', W / 2, 125, { align: 'center', angle: 20 }); try { doc.restoreGraphicsState(); } catch (e) { } }
    }
    doc.save('Payroll Moscow Supplies ' + (d.nama || d.per) + (final ? '' : ' (draft)') + '.pdf');
  }

  window.KendaliImpor = { keputusan: keputusan, impor: impor, gaji: gaji };
})();
