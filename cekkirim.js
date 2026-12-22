/* =====================================================================
   CEK KIRIM (Kantor Packing, tahap 1) - 22 Des 2026
   Scan barcode resi (atau nomor pesanan) -> pesanan ditandai sudah dikemas. Daftar "Belum discan" = paket yang terlewat.
   Hanya mencatat di sistem sendiri (tabel kp_scan); tidak mengubah apa pun di marketplace.
   Data: rpc kp_cek_scan, kp_cek_daftar, kp_cek_urung, kp_cek_tunda_hapus, kp_cek_segarkan (sql/339).
   ===================================================================== */
(function () {
  var NP = { tiktok: 'Tokopedia', shopee: 'Shopee', lazada: 'Lazada' };
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function fmt(n) { return Math.round(Number(n) || 0).toLocaleString('id-ID'); }
  function jam(ts) { var d = new Date(ts); if (isNaN(d)) return '–'; return new Date(d.getTime() + 8 * 3600e3).toISOString().slice(11, 16); }
  function tglJam(ts) { var d = new Date(ts); if (isNaN(d)) return '–'; var w = new Date(d.getTime() + 8 * 3600e3).toISOString(); return w.slice(8, 10) + '/' + w.slice(5, 7) + ' ' + w.slice(11, 16); }

  var CSS = '' +
    '.ck-scan{display:flex;gap:10px;flex-wrap:wrap;align-items:stretch}.ck-scan input{flex:1 1 260px;font-size:20px;padding:14px 16px;font-weight:700;letter-spacing:.5px}' +
    '.ck-h{border-radius:14px;padding:16px 18px;margin-top:12px;border:2px solid transparent}.ck-h h4{margin:0 0 4px;font-size:20px;font-weight:800}.ck-h p{margin:0}' +
    '.ck-ok{background:#e8f7ee;border-color:#2e9e5b}.ck-ok h4{color:#1c7a41}' +
    '.ck-sudah{background:#fff6dd;border-color:#d39b00}.ck-sudah h4{color:#8a6400}' +
    '.ck-batal{background:#fde8e8;border-color:#d43b3b}.ck-batal h4{color:#b01f1f}' +
    '.ck-tunda{background:#eef1f5;border-color:#8793a3}.ck-tunda h4{color:#3d4a5c}' +
    '.ck-brg{margin:8px 0 0;padding:0;list-style:none}.ck-brg li{padding:5px 0;border-top:1px solid rgba(0,0,0,.08);display:flex;gap:10px;justify-content:space-between}' +
    '.ck-brg b.q{white-space:nowrap}.ck-t td{vertical-align:top}.ck-t small{display:block;color:var(--abu)}.ck-gulir{max-height:520px;overflow:auto}';

  var TAB = [['belum', 'Belum discan'], ['scan', 'Discan hari ini'], ['tarik', 'Perlu ditarik kembali'], ['tunda', 'Belum dikenali']];
  var A = { el: null, sb: null, data: null, tab: 'belum', hasil: null, sibuk: false, antre: [], suara: null, pesan: '' };

  function bunyi(baik) {
    try {
      A.suara = A.suara || new (window.AudioContext || window.webkitAudioContext)();
      var o = A.suara.createOscillator(), g = A.suara.createGain();
      o.type = 'square'; o.frequency.value = baik ? 1250 : 240; g.gain.value = 0.08;
      o.connect(g); g.connect(A.suara.destination); o.start(); o.stop(A.suara.currentTime + (baik ? 0.09 : 0.45));
    } catch (e) { }
  }
  function fokus() { var i = document.getElementById('ckKode'); if (i) { try { i.focus(); } catch (e) { } } }

  async function muat(diam) {
    var r = await A.sb.rpc('kp_cek_daftar');
    if (r.error) { if (!diam) A.el.innerHTML = '<div class="msg bad">Data gagal dimuat: ' + esc(r.error.message) + '</div>'; return; }
    A.data = r.data; if (diam) gambarBawah(); else gambar();
  }

  function barang(b) {
    if (!b || !b.length) return '';
    return '<ul class="ck-brg">' + b.map(function (x) {
      return '<li><span>' + (x.k ? '<b>' + esc(x.k) + (x.w ? ' ' + esc(x.w) : '') + '</b> · ' : '') + esc(x.n) + (x.v ? ' <span class="sb">(' + esc(x.v) + ')</span>' : '') + '</span><b class="q">× ' + fmt(x.q) + '</b></li>';
    }).join('') + '</ul>';
  }
  function kotakHasil() {
    var h = A.hasil; if (!h) return '';
    if (h.galat) return '<div class="ck-h ck-batal"><h4>Gagal mencatat</h4><p>' + esc(h.galat) + '</p></div>';
    if (h.hasil === 'tunda' || h.hasil === 'salah') return '<div class="ck-h ck-tunda"><h4>' + (h.hasil === 'salah' ? 'Kode tidak dikenali' : 'Belum dikenali, sedang dicari ke marketplace') + '</h4><p>' + esc(h.kode) + ' · ' + esc(h.pesan || '') + '</p></div>';
    return (h.pesanan || []).map(function (p) {
      var kls = p.hasil === 'ok' ? 'ck-ok' : p.hasil === 'sudah' ? 'ck-sudah' : 'ck-batal';
      var jdl = p.hasil === 'ok' ? 'Tercatat: sudah dikemas' : p.hasil === 'sudah' ? 'Sudah pernah discan (' + tglJam(p.waktu) + (p.oleh ? ', ' + esc(p.oleh) : '') + ')' : 'PESANAN DIBATALKAN, jangan dikirim';
      return '<div class="ck-h ' + kls + '"><h4>' + jdl + '</h4><p>' + esc(NP[p.platform] || p.platform) + ' · pesanan ' + esc(p.no) + (p.resi ? ' · resi ' + esc(p.resi) : '') + (p.ekspedisi ? ' · ' + esc(p.ekspedisi) : '') + '</p>' + barang(p.barang) + '</div>';
    }).join('');
  }

  function isiTab() {
    var D = A.data, t = A.tab, L = D[t] || [];
    if (!L.length) return '<div class="ksg">' + ({ belum: 'Semua paket yang sudah punya resi sudah discan.', scan: 'Belum ada yang discan hari ini.', tarik: 'Tidak ada paket yang perlu ditarik kembali.', tunda: 'Tidak ada kode yang belum dikenali.' })[t] + '</div>';
    if (t === 'tunda') return '<div class="ck-gulir"><table class="tabel ck-t"><tbody>' + L.map(function (x) {
      return '<tr><td><b>' + esc(x.kode) + '</b><small>discan ' + tglJam(x.w) + ' · menunggu data marketplace</small></td><td class="r"><button type="button" class="tbl" data-ck-hapus="' + esc(x.kode) + '">Hapus</button></td></tr>'; }).join('') + '</tbody></table></div>';
    return '<div class="ck-gulir"><table class="tabel ck-t"><tbody>' + L.map(function (x) {
      var isi = t === 'belum' ? (x.b || []).map(function (y) { return (y.k ? y.k + (y.w ? ' ' + y.w : '') : y.n) + ' ×' + fmt(y.q); }).join(', ') : '';
      var ket = t === 'belum' ? 'siap kirim ' + tglJam(x.w) : t === 'scan' ? 'discan ' + jam(x.w) + (x.oleh ? ' · ' + x.oleh : '') : 'discan ' + tglJam(x.w) + ' · lalu dibatalkan pembeli';
      return '<tr><td><b>' + esc(x.resi || x.no) + '</b> <span class="label abu">' + esc(NP[x.p] || x.p) + '</span><small>pesanan ' + esc(x.no) + (x.eks ? ' · ' + esc(x.eks) : '') + ' · ' + esc(ket) + '</small>' + (isi ? '<small>' + esc(isi) + '</small>' : '') + '</td>' +
        '<td class="r">' + (t === 'scan' ? '<button type="button" class="tbl" data-ck-urung="' + esc(x.p + '|' + x.no) + '">Batalkan scan</button>' : fmt(x.n) + ' barang') + '</td></tr>';
    }).join('') + '</tbody></table></div>';
  }

  function bawah() {
    var D = A.data, R = D.ringkas || {}, T = D.ditarik || {};
    var n = { belum: R.belum, scan: R.hariIni, tarik: R.tarik, tunda: R.tunda };
    var h = '<div class="kp" style="margin:14px 0 4px">' +
      '<div class="kt"><span class="l">Belum discan</span><span class="v angka' + (R.belum ? ' mn' : '') + '">' + fmt(R.belum) + '</span><span class="k">sudah punya resi, belum dikemas</span></div>' +
      '<div class="kt"><span class="l">Discan hari ini</span><span class="v angka">' + fmt(R.hariIni) + '</span><span class="k">paket sudah dikemas</span></div>' +
      '<div class="kt"><span class="l">Perlu ditarik kembali</span><span class="v angka' + (R.tarik ? ' mn' : '') + '">' + fmt(R.tarik) + '</span><span class="k">sudah discan, lalu dibatalkan</span></div>' +
      '<div class="kt"><span class="l">Belum diatur pengirimannya</span><span class="v angka">' + fmt(R.belumDiatur) + '</span><span class="k">belum ada resi (atur di Master Online)</span></div></div>' +
      '<p class="sb" style="margin:0 0 12px">Data pesanan terakhir ditarik: ' + ['shopee', 'tiktok', 'lazada'].filter(function (p) { return T[p]; }).map(function (p) { return NP[p] + ' ' + jam(T[p]); }).join(', ') +
      '. Resi ditarik otomatis tiap 10–15 menit.' + (R.tanpaResi ? ' ' + fmt(R.tanpaResi) + ' pesanan siap kirim belum terbaca resinya.' : '') + '</p>';
    h += '<div class="cd"><div role="group" aria-label="Pilih daftar" style="display:flex;gap:8px;flex-wrap:wrap;margin:0 0 10px">' + TAB.map(function (t) {
      return '<button type="button" class="tbl" data-ck-tab="' + t[0] + '" aria-pressed="' + (A.tab === t[0]) + '"' + (A.tab === t[0] ? ' style="background:var(--navy,#172434);color:#fff;border-color:var(--navy,#172434)"' : '') + '>' + t[1] + ' (' + fmt(n[t[0]]) + ')</button>'; }).join('') + '</div>' + isiTab() + '</div>';
    return h;
  }
  function gambarBawah() {
    var b = document.getElementById('ckBawah'); if (!b) return gambar();
    b.innerHTML = bawah(); pasangBawah();
  }
  function pasangBawah() {
    A.el.querySelectorAll('[data-ck-tab]').forEach(function (b) { b.onclick = function () { A.tab = b.getAttribute('data-ck-tab'); gambarBawah(); fokus(); }; });
    A.el.querySelectorAll('[data-ck-urung]').forEach(function (b) { b.onclick = async function () {
      if (b.disabled) return; b.disabled = true; var p = b.getAttribute('data-ck-urung').split('|');
      var r = await A.sb.rpc('kp_cek_urung', { p_platform: p[0], p_no: p.slice(1).join('|') });
      if (r.error) { b.disabled = false; pesan('Gagal membatalkan: ' + r.error.message, true); return; }
      await muat(true); fokus();
    }; });
    A.el.querySelectorAll('[data-ck-hapus]').forEach(function (b) { b.onclick = async function () {
      if (b.disabled) return; b.disabled = true;
      var r = await A.sb.rpc('kp_cek_tunda_hapus', { p_kode: b.getAttribute('data-ck-hapus') });
      if (r.error) { b.disabled = false; pesan('Gagal menghapus: ' + r.error.message, true); return; }
      await muat(true); fokus();
    }; });
  }
  function pesan(t, buruk) { var m = document.getElementById('ckPesan'); if (m) m.innerHTML = t ? '<div class="msg ' + (buruk ? 'bad' : 'ok') + '">' + esc(t) + '</div>' : ''; }

  async function scan() {
    var i = document.getElementById('ckKode'); if (!i) return;
    var kode = i.value.trim(); i.value = ''; fokus();
    // Scan beruntun: kode masuk antrean dan dicatat satu per satu, supaya scan cepat tidak hilang atau tergabung dengan kode berikutnya.
    if (kode) A.antre.push(kode);
    if (A.sibuk || !A.antre.length) return;
    A.sibuk = true; pesan('');
    var gagal = [], berhasil = false;
    while (A.antre.length) {
      var k = A.antre.shift(), r;
      if (/^\d{4}$/.test(k)) { A.hasil = { hasil: 'salah', kode: k, pesan: 'Ini label barang, bukan resi. Scan barcode resi di paketnya.' }; bunyi(false); var h4 = document.getElementById('ckHasil'); if (h4) h4.innerHTML = kotakHasil(); continue; }
      try { r = await A.sb.rpc('kp_cek_scan', { p_kode: k }); } catch (e) { r = { error: { message: 'internet terputus' } }; }
      if (r.error) gagal.push(k); else berhasil = true;
      A.hasil = r.error ? { galat: k + ' belum tercatat: ' + r.error.message } : r.data;
      bunyi(!r.error && r.data && r.data.hasil === 'ok');
      var hs = document.getElementById('ckHasil'); if (hs) hs.innerHTML = kotakHasil();
    }
    A.sibuk = false;
    if (gagal.length) pesan('Belum tercatat, scan ulang: ' + gagal.join(', '), true);
    if (berhasil) muat(true);
    if (A.hasil && A.hasil.hasil === 'tunda') cariLangsung();
  }
  // Aturan 22 Des 2026: resi belum dikenali -> langsung dicari ke marketplace. Kodenya sudah disimpan, jadi scan paket lain boleh jalan terus;
  // begitu pesanannya ketemu, kode dicocokkan sendiri (kp_cek_daftar) dan kotak hasil berubah hijau.
  async function cariLangsung() {
    if (A.mencari) { A.mencari = 3; return; }
    A.mencari = 3;
    while (A.mencari-- > 0) {
      try { await A.sb.rpc('kp_resi_cari'); } catch (e) { }
      await new Promise(function (x) { setTimeout(x, 8000); }); await muat(true); await new Promise(function (x) { setTimeout(x, 8000); }); await muat(true);
      var h = A.hasil, T = (A.data && A.data.tunda) || [];
      if (h && h.hasil === 'tunda' && !T.some(function (x) { return x.kode === h.kode; })) {
        var r = await A.sb.rpc('kp_cek_scan', { p_kode: h.kode });
        if (!r.error && A.hasil === h) {
          (r.data.pesanan || []).forEach(function (p) { if (p.hasil === 'sudah') p.hasil = 'ok'; });
          A.hasil = r.data; var e2 = document.getElementById('ckHasil'); if (e2) e2.innerHTML = kotakHasil(); bunyi((r.data.pesanan || []).every(function (p) { return p.hasil === 'ok'; }));
        }
      }
      if (!T.length) break;
    }
    A.mencari = 0;
  }

  function gambar() {
    if (!document.getElementById('ckCss')) { var st = document.createElement('style'); st.id = 'ckCss'; st.textContent = CSS; document.head.appendChild(st); }
    A.el.innerHTML = '<div id="ckPesan"></div><div class="cd"><div class="kpl"><h3>Cek kirim</h3><span class="sb">scan barcode resi tiap paket yang sudah dikemas</span></div>' +
      '<div class="ck-scan"><input class="isian" id="ckKode" type="text" inputmode="text" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="Scan resi di sini" aria-label="Scan nomor resi atau nomor pesanan">' +
      '<button type="button" class="tbl pri" id="ckCatat">Catat</button><button type="button" class="tbl" id="ckSegar">Tarik data terbaru</button></div>' +
      '<div id="ckHasil" aria-live="assertive">' + kotakHasil() + '</div></div><div id="ckBawah">' + bawah() + '</div>';
    var i = document.getElementById('ckKode');
    i.onkeydown = function (e) { if (e.key === 'Enter') { e.preventDefault(); scan(); } };
    document.getElementById('ckCatat').onclick = scan;
    document.getElementById('ckSegar').onclick = async function () {
      var b = this; if (b.disabled) return; b.disabled = true;
      var r = await A.sb.rpc('kp_cek_segarkan');
      pesan(r.error ? 'Gagal menarik data: ' + r.error.message : (r.data && r.data.pesan) || '', !!r.error || !(r.data && r.data.ok));
      setTimeout(function () { b.disabled = false; muat(true); }, 60000); fokus();
    };
    pasangBawah(); fokus();
  }

  // Kursor hilang dari kotak scan (mis. habis menekan tombol): ketikan scanner tetap diarahkan ke kotak scan.
  document.addEventListener('keydown', function (e) {
    var i = document.getElementById('ckKode'); if (!i || i.offsetParent === null || e.ctrlKey || e.altKey || e.metaKey || e.key.length !== 1 || e.key === ' ') return;
    var t = e.target; if (t && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) return;
    i.focus();
  }, true);

  window.CekKirim = { gambar: function (el, sb) { A.el = el; A.sb = sb; if (A.data) gambar(); else el.innerHTML = '<div class="ksg">Memuat cek kirim…</div>'; muat(); } };
})();
