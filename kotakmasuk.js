/*
 * Moscow Supplies - Kotak masuk per bagian (25 Des 2026, sql/387).
 * Dipasang otomatis oleh moscow.js di semua aplikasi yang memakai Moscow.mulai (Gudang Utama, Produksi, Bahan baku,
 * Kantor Packing, Purchasing, Kendali Bisnis, toko, Master Data).
 *  - Ikon 🔔 di kepala aplikasi dengan jumlah pesan baru.
 *  - Pita "Ada pesan baru" di atas halaman, berisi judul pesan terpenting.
 *  - Jendela kotak masuk: tab "Perlu dikerjakan" dan "Selesai". Tiap pesan: tingkat (Penting / Perhatian / Info), judul,
 *    penjelasan, "Yang perlu dilakukan", daftar barang, dan tombol "Sudah dikerjakan".
 *  - Manajemen Moscow Supplies & Mike: tab "Kirim pengumuman" dan daftar siapa yang sudah membaca.
 * Data dari RPC km_saya / km_tandai_baca / km_tandai_selesai / km_kirim / km_tarik. Server yang menentukan pesan mana yang boleh dilihat.
 */
(function () {
  'use strict';
  var S = { sb: null, app: '', d: null, tab: 'buka', buka: {}, sibuk: false, pesan: null, tutupPita: '' };
  var TJ = { semua: 'Semua staf', gudang: 'Gudang Utama', purchasing: 'Purchasing', produksi: 'Produksi', bahan_baku: 'Bahan baku',
    kantor_packing: 'Kantor Packing', kendali_bisnis: 'Kendali Bisnis (Mike)', toko: 'Semua toko' };
  var TK = { penting: { ik: '🔴', nm: 'PENTING', c: 'km-pt' }, perhatian: { ik: '🟡', nm: 'PERHATIAN', c: 'km-ph' }, info: { ik: '🔵', nm: 'INFO', c: 'km-in' } };
  var BLN = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];

  var CSS = '' +
    '#kmBtn{position:relative;flex:none;width:44px;height:44px;border-radius:12px;border:1px solid var(--garis,#E2E7EE);background:#fff;font-size:21px;line-height:1;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;padding:0}' +
    'html.m-m #kmBtn{background:rgba(255,255,255,.1);border-color:rgba(255,255,255,.25)}' +
    '#kmBtn .km-n{position:absolute;top:-6px;right:-6px;min-width:22px;height:22px;padding:0 6px;border-radius:999px;background:#E5484D;color:#fff;font-size:12.5px;font-weight:800;line-height:22px;text-align:center;box-shadow:0 0 0 2px #fff}' +
    '#kmPita{display:flex;align-items:center;gap:12px;margin:12px 16px 0;padding:12px 14px;border-radius:14px;cursor:pointer;border:1px solid #F4C7C3;background:#FDECEA;color:#7A1C12;font-size:14.5px;line-height:1.4}' +
    '#kmPita.km-ph{border-color:#F3D7A6;background:#FFF6E6;color:#6B4100}#kmPita.km-in{border-color:#BFDDF0;background:#E7F3F9;color:#0F4C6E}' +
    '#kmPita .km-ik{font-size:24px;flex:none}#kmPita .km-tx{flex:1;min-width:0}#kmPita b{display:block}#kmPita .km-bk{flex:none;font-weight:800;white-space:nowrap}' +
    '#kmPita .km-x{flex:none;border:0;background:transparent;font-size:18px;width:34px;height:34px;border-radius:10px;cursor:pointer;opacity:.6;color:inherit}#kmPita .km-x:hover{opacity:1;background:rgba(0,0,0,.06)}' +
    '#kmLatar{position:fixed;inset:0;background:rgba(15,27,42,.5);z-index:9100;display:flex;align-items:flex-end;justify-content:center}' +
    '@media(min-width:760px){#kmLatar{align-items:center}}' +
    '#kmKotak{background:#F4F7FA;width:100%;max-width:720px;max-height:92vh;display:flex;flex-direction:column;border-radius:18px 18px 0 0;box-shadow:0 -8px 30px rgba(0,0,0,.2);overflow:hidden}' +
    '@media(min-width:760px){#kmKotak{border-radius:18px;max-height:88vh}}' +
    '#kmKotak .km-kp{display:flex;align-items:center;gap:10px;padding:16px 18px 10px;background:#fff}' +
    '#kmKotak .km-kp h3{margin:0;flex:1;font-size:20px;font-weight:800}#kmKotak .km-kp .km-sb{font-size:13px;color:#5A6677;font-weight:500}' +
    '#kmKotak .km-xx{border:0;background:#EEF2F6;border-radius:999px;width:38px;height:38px;font-size:18px;cursor:pointer;flex:none}' +
    '#kmKotak .km-tb{display:flex;gap:6px;padding:0 18px 12px;background:#fff;border-bottom:1px solid #E2E7EE;flex-wrap:wrap}' +
    '#kmKotak .km-tb button{height:38px;padding:0 14px;border-radius:999px;border:1px solid #E2E7EE;background:#fff;font-weight:700;font-size:14px;cursor:pointer;color:#344154}' +
    '#kmKotak .km-tb button[aria-pressed="true"]{background:#0C1F40;border-color:#0C1F40;color:#fff}' +
    '#kmKotak .km-bd{overflow:auto;padding:14px 14px 28px;-webkit-overflow-scrolling:touch}' +
    '#kmKotak .km-ksg{padding:30px 10px;text-align:center;color:#5A6677;font-size:15px}#kmKotak .km-ksg b{display:block;font-size:30px;margin-bottom:6px}' +
    '.kmP{background:#fff;border:1px solid #E2E7EE;border-left:6px solid #1E78A8;border-radius:14px;padding:14px 14px 12px;margin-bottom:12px}' +
    '.kmP.km-pt{border-left-color:#E5484D}.kmP.km-ph{border-left-color:#E8A23A}.kmP.km-sl{opacity:.78;border-left-color:#9AA5B4}' +
    '.kmP .km-mt{display:flex;flex-wrap:wrap;gap:6px 10px;align-items:center;font-size:12.5px;color:#5A6677;margin-bottom:6px}' +
    '.kmP .km-tg{font-weight:800;font-size:12px;letter-spacing:.04em;padding:3px 8px;border-radius:999px;background:#E7F3F9;color:#145A80}' +
    '.kmP.km-pt .km-tg{background:#FDECEA;color:#B42318}.kmP.km-ph .km-tg{background:#FFF6E6;color:#9A5B00}.kmP .km-br{font-weight:800;color:#E5484D}' +
    '.kmP h4{margin:0 0 6px;font-size:17.5px;line-height:1.3;font-weight:800;color:#0F1B2A}' +
    '.kmP .km-isi{margin:0 0 8px;font-size:14.5px;line-height:1.5;color:#344154;white-space:pre-line}' +
    '.kmP .km-lg{background:#F4F7FA;border-radius:10px;padding:9px 11px;font-size:14.5px;line-height:1.45;margin:0 0 10px}.kmP .km-lg b{display:block;font-size:12.5px;color:#5A6677;letter-spacing:.03em;margin-bottom:2px}' +
    '.kmP ol{margin:0 0 6px;padding:0;list-style:none;counter-reset:km}' +
    '.kmP li{counter-increment:km;display:grid;grid-template-columns:28px 1fr auto;gap:2px 8px;align-items:start;padding:8px 0;border-top:1px solid #EEF2F6;font-size:14px}' +
    '.kmP li::before{content:counter(km);grid-row:span 2;width:24px;height:24px;border-radius:999px;background:#EEF2F6;color:#344154;font-size:12px;font-weight:800;display:flex;align-items:center;justify-content:center;margin-top:1px}' +
    '.kmP li.km-pt::before{background:#FDECEA;color:#B42318}.kmP li.km-ph::before{background:#FFF6E6;color:#9A5B00}' +
    '.kmP li .km-nm{font-weight:700;color:#0F1B2A;min-width:0}.kmP li .km-nm small{font-weight:600;color:#5A6677;margin-right:4px}' +
    '.kmP li .km-sr{font-weight:800;color:#145A80;text-align:right;white-space:nowrap}.kmP li.km-pt .km-sr{color:#B42318}' +
    '.kmP li .km-kt{grid-column:2 / 4;color:#5A6677;font-size:13px}' +
    '.kmP .km-lb{border:0;background:none;color:#145A80;font-weight:700;padding:4px 0;cursor:pointer;font-size:14px;text-decoration:underline}' +
    '.kmP .km-ak{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-top:8px}' +
    '.kmP .km-ak .km-ok{height:42px;padding:0 16px;border-radius:12px;border:0;background:#146C43;color:#fff;font-weight:800;font-size:14.5px;cursor:pointer}' +
    '.kmP .km-ak .km-ok:disabled{opacity:.55}.kmP .km-ak input{flex:1 1 200px;height:42px;border:1px solid #D5DCE5;border-radius:12px;padding:0 12px;font-size:14px}' +
    '.kmP .km-ak .km-tr{height:38px;padding:0 12px;border-radius:10px;border:1px solid #F0C6C0;background:#fff;color:#B42318;font-weight:700;cursor:pointer}' +
    '.kmP .km-sd{background:#E7F5EC;color:#146C43;border-radius:10px;padding:8px 11px;font-size:13.5px;margin-top:6px}' +
    '.kmP .km-pb{font-size:12.5px;color:#5A6677;margin-top:6px}' +
    '.kmF{background:#fff;border:1px solid #E2E7EE;border-radius:14px;padding:14px}.kmF label{display:block;font-weight:700;font-size:14px;margin:12px 0 6px}.kmF label:first-child{margin-top:0}' +
    '.kmF .km-cx{display:flex;flex-wrap:wrap;gap:8px}.kmF .km-cx label{margin:0;font-weight:600;display:inline-flex;align-items:center;gap:6px;border:1px solid #E2E7EE;border-radius:999px;padding:7px 12px;cursor:pointer}' +
    '.kmF .km-cx input{width:18px;height:18px}.kmF input[type=text],.kmF textarea,.kmF select{width:100%;border:1px solid #D5DCE5;border-radius:12px;padding:10px 12px;font-size:15px;background:#fff}' +
    '.kmF textarea{min-height:110px;resize:vertical}.kmF .km-rw{display:flex;gap:10px;flex-wrap:wrap}.kmF .km-rw > div{flex:1 1 160px}' +
    '.kmF .km-kr{margin-top:14px;height:46px;width:100%;border:0;border-radius:12px;background:#1E78A8;color:#fff;font-weight:800;font-size:15.5px;cursor:pointer}.kmF .km-kr:disabled{opacity:.55}' +
    '.kmF .km-sb{font-size:12.5px;color:#5A6677;margin-top:4px}' +
    '#kmKotak .km-ms{margin:0 0 12px;padding:10px 12px;border-radius:12px;font-size:14px}#kmKotak .km-ms.km-ok{background:#E7F5EC;color:#146C43}#kmKotak .km-ms.km-bad{background:#FDECEA;color:#B42318}';

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function $(id) { return document.getElementById(id); }
  function wita(t) { var d = new Date(new Date(t).getTime() + 8 * 3600e3); return d; }
  function kapan(t) {
    if (!t) return '';
    var d = wita(t), k = wita(Date.now()), jam = String(d.getUTCHours()).padStart(2, '0') + '.' + String(d.getUTCMinutes()).padStart(2, '0');
    var hari = Math.round((Date.UTC(k.getUTCFullYear(), k.getUTCMonth(), k.getUTCDate()) - Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate())) / 864e5);
    if (hari === 0) return 'Hari ini ' + jam;
    if (hari === 1) return 'Kemarin ' + jam;
    return d.getUTCDate() + ' ' + BLN[d.getUTCMonth()] + ' ' + jam;
  }
  function namaTujuan(t) { return TJ[t] || (String(t).indexOf('toko:') === 0 ? String(t).slice(5) : t); }

  // Aplikasi yang sedang dibuka (menentukan pesan bagian mana yang tampil).
  function cariApp() {
    var p = location.pathname, f = '';
    try { f = new URLSearchParams(location.search).get('f') || localStorage.getItem('formApp') || ''; } catch (e) { }
    if (/kantorpacking\.html$/.test(p)) return 'packing';
    if (/master\.html$/.test(p)) return 'master';
    if (/kendali\.html$/.test(p)) return 'kendali';
    if (/(consignment|kasir|toko|medan|renon|sidoarjo)\.html$/.test(p)) return 'toko';
    if (/form\.html$/.test(p)) return f === 'purchasing' ? 'purchasing' : f === 'mike' || f === 'mikelama' ? 'kendali' : f || 'form';
    return 'lain';
  }

  async function rpc(nm, arg) {
    var r = await S.sb.rpc(nm, arg);
    if (r.error) throw new Error(r.error.message || 'Gagal menghubungi server.');
    return r.data || {};
  }
  async function muat() {
    try {
      var d = await rpc('km_saya', { p_app: S.app });
      var baru = {}; ((S.d && S.d.items) || []).forEach(function (x) { if (x.baru) baru[x.id] = 1; });
      S.d = d && d.ok ? d : null;
      if (S.d && $('kmLatar')) (S.d.items || []).forEach(function (x) { if (baru[x.id]) x.baru = true; });
    } catch (e) { /* diam: coba lagi nanti */ }
    gambarTombol(); gambarPita(); if ($('kmLatar')) gambarIsi();
  }

  function belum() { return ((S.d && S.d.items) || []).filter(function (x) { return !x.s && !x.baca; }); }
  function terbuka() { return ((S.d && S.d.items) || []).filter(function (x) { return !x.s; }); }

  function gambarTombol() {
    if (!S.d) return;
    var b = $('kmBtn');
    if (!b) {
      var aksi = $('mAksi'), head = $('mHead'); if (!head) return;
      b = document.createElement('button'); b.type = 'button'; b.id = 'kmBtn';
      b.addEventListener('click', bukaKotak);
      if (aksi) head.insertBefore(b, aksi); else head.appendChild(b);
    }
    var n = belum().length;
    b.innerHTML = '<span aria-hidden="true">🔔</span>' + (n ? '<span class="km-n">' + (n > 99 ? '99+' : n) + '</span>' : '');
    b.setAttribute('aria-label', 'Kotak masuk' + (n ? ', ' + n + ' pesan baru' : ''));
    b.title = 'Kotak masuk' + (n ? ' (' + n + ' pesan baru)' : '');
  }

  function gambarPita() {
    var b = belum(), el = $('kmPita');
    var kunci = b.map(function (x) { return x.id + ':' + x.u; }).join(',');
    if (!b.length || S.tutupPita === kunci) { if (el) { el.remove(); ukurUlang(); } return; }
    var a = b[0], t = TK[a.tk] || TK.info;
    if (!el) {
      var isi = $('mIsi'); if (!isi) return;
      el = document.createElement('div'); el.id = 'kmPita'; el.setAttribute('role', 'status');
      el.addEventListener('click', function (e) { if (e.target.closest('.km-x')) { S.tutupPita = el.getAttribute('data-k'); el.remove(); ukurUlang(); return; } bukaKotak(); });
      isi.insertBefore(el, isi.firstChild);
    }
    el.className = t.c; el.setAttribute('data-k', kunci);
    el.innerHTML = '<span class="km-ik" aria-hidden="true">' + (a.tk === 'penting' ? '🔴' : '📬') + '</span><span class="km-tx"><b>' +
      (b.length === 1 ? 'Ada 1 pesan baru untuk bagianmu' : 'Ada ' + b.length + ' pesan baru untuk bagianmu') + '</b>' + esc(a.jd) +
      (b.length > 1 ? ' <span style="opacity:.75">dan ' + (b.length - 1) + ' lainnya</span>' : '') + '</span><span class="km-bk">Baca ›</span>' +
      '<button type="button" class="km-x" aria-label="Sembunyikan pemberitahuan">✕</button>';
    ukurUlang();
  }
  function ukurUlang() { setTimeout(function () { try { window.dispatchEvent(new Event('resize')); } catch (e) { } }, 0); }

  function bukaKotak() {
    if (!$('kmCss')) { var s = document.createElement('style'); s.id = 'kmCss'; s.textContent = CSS; document.head.appendChild(s); }
    var l = $('kmLatar');
    if (!l) {
      l = document.createElement('div'); l.id = 'kmLatar';
      l.innerHTML = '<div id="kmKotak" role="dialog" aria-modal="true" aria-labelledby="kmJdl"><div class="km-kp"><h3 id="kmJdl">Kotak masuk <span class="km-sb" id="kmSub"></span></h3>' +
        '<button type="button" class="km-xx" data-km="tutup" aria-label="Tutup">✕</button></div><div class="km-tb" id="kmTab" role="group" aria-label="Pilih daftar"></div><div class="km-bd" id="kmBd"></div></div>';
      document.body.appendChild(l);
      l.addEventListener('click', klik);
      document.addEventListener('keydown', escKey);
    }
    S.tab = 'buka'; S.pesan = null;
    // Pesan yang tampil di "Perlu dikerjakan" dianggap sudah dibaca; tanda BARU tetap tampil selama jendela ini terbuka.
    var ids = belum().map(function (x) { return x.id; });
    (S.d.items || []).forEach(function (x) { x.baru = ids.indexOf(x.id) > -1; });
    gambarIsi();
    if (ids.length) rpc('km_tandai_baca', { p_id: ids, p_app: S.app }).then(function () {
      (S.d.items || []).forEach(function (x) { if (ids.indexOf(x.id) > -1) x.baca = true; });
      gambarTombol(); gambarPita();
    }, function () { });
  }
  function tutup() { var l = $('kmLatar'); if (l) l.remove(); document.removeEventListener('keydown', escKey); }
  function escKey(e) { if (e.key === 'Escape') tutup(); }

  function kartu(x) {
    var t = TK[x.tk] || TK.info, r = Array.isArray(x.r) ? x.r : [], semua = !!S.buka[x.id], tampil = semua ? r : r.slice(0, 8);
    var h = '<article class="kmP ' + (x.s ? 'km-sl' : t.c) + '" data-id="' + x.id + '">' +
      '<div class="km-mt"><span class="km-tg">' + t.ik + ' ' + t.nm + '</span>' + (x.baru ? '<span class="km-br">BARU</span>' : '') +
      '<span>' + esc(namaTujuan(x.tj)) + '</span><span>·</span><span>' + esc(kapan(x.u || x.t)) + (x.u && x.t && x.u !== x.t && !x.s ? ' (diperbarui)' : '') + '</span><span>·</span><span>dari ' + esc(x.dari || '') + '</span></div>' +
      '<h4>' + esc(x.jd) + '</h4>' + (x.isi ? '<p class="km-isi">' + esc(x.isi) + '</p>' : '') +
      (x.lg && !x.s ? '<div class="km-lg"><b>YANG PERLU DILAKUKAN</b>' + esc(x.lg) + '</div>' : '');
    if (r.length) {
      h += '<ol>' + tampil.map(function (b) {
        return '<li class="' + esc(b.tk === 'penting' ? 'km-pt' : b.tk === 'perhatian' ? 'km-ph' : '') + '"><span class="km-nm">' + (b.k ? '<small>' + esc(b.k) + '</small>' : '') + esc(b.n || '') + '</span>' +
          '<span class="km-sr">' + esc(b.saran || '') + '</span>' + (b.ket ? '<span class="km-kt">' + esc(b.ket) + '</span>' : '') + '</li>';
      }).join('') + '</ol>';
      if (r.length > 8) h += '<button type="button" class="km-lb" data-km="semua" data-id="' + x.id + '">' + (semua ? 'Tampilkan lebih sedikit' : 'Tampilkan semua ' + r.length + ' barang') + '</button>';
    }
    if (x.s) h += '<div class="km-sd">✓ ' + (x.so === 'Penjaga bisnis' ? 'Ditutup otomatis' : 'Dikerjakan oleh ' + esc(x.so || '')) + ' · ' + esc(kapan(x.s)) + (x.sc ? ' — ' + esc(x.sc) : '') + '</div>';
    else h += '<div class="km-ak"><input type="text" maxlength="300" placeholder="Catatan (boleh kosong), mis. sudah dikirim 14 barang" data-cat="' + x.id + '" aria-label="Catatan pengerjaan">' +
      '<button type="button" class="km-ok" data-km="selesai" data-id="' + x.id + '">✓ Sudah dikerjakan</button>' +
      (S.d.mgmt && x.j === 'pengumuman' ? '<button type="button" class="km-tr" data-km="tarik" data-id="' + x.id + '">Tarik</button>' : '') + '</div>';
    if (S.d.mgmt && Array.isArray(x.pembaca)) h += '<div class="km-pb">' + (x.pembaca.length ? 'Sudah dibaca: ' + esc(x.pembaca.join(', ')) : 'Belum dibaca siapa pun') + '</div>';
    return h + '</article>';
  }

  function formKirim() {
    var toko = (S.d.toko || []).map(function (t) { return ['toko:' + t, t]; });
    var cek = [['semua', TJ.semua], ['gudang', TJ.gudang], ['kantor_packing', TJ.kantor_packing], ['produksi', TJ.produksi], ['bahan_baku', TJ.bahan_baku],
      ['purchasing', TJ.purchasing], ['kendali_bisnis', TJ.kendali_bisnis], ['toko', TJ.toko]].concat(toko);
    return '<div class="kmF"><label>Kirim ke</label><div class="km-cx">' + cek.map(function (c) {
      return '<label><input type="checkbox" name="kmTj" value="' + esc(c[0]) + '">' + esc(c[1]) + '</label>';
    }).join('') + '</div><div class="km-sb">Tiap bagian mendapat pesannya sendiri dan menandai "Sudah dikerjakan" sendiri.</div>' +
      '<label for="kmJd">Judul (singkat dan jelas)</label><input type="text" id="kmJd" maxlength="140" placeholder="Contoh: Mulai 2 Jan, kiriman ke Kantor Packing jam 10.00 dan 15.00">' +
      '<label for="kmIsi">Isi pengumuman</label><textarea id="kmIsi" maxlength="4000" placeholder="Tulis dengan kalimat pendek: apa yang berubah, siapa yang mengerjakan, mulai kapan."></textarea>' +
      '<div class="km-rw"><div><label for="kmTk">Tingkat</label><select id="kmTk"><option value="info">🔵 Info</option><option value="perhatian">🟡 Perhatian</option><option value="penting">🔴 Penting</option></select></div>' +
      '<div><label for="kmHr">Tampil selama</label><select id="kmHr"><option value="3">3 hari</option><option value="7" selected>7 hari</option><option value="14">14 hari</option><option value="30">30 hari</option></select></div></div>' +
      '<button type="button" class="km-kr" data-km="kirim"' + (S.sibuk ? ' disabled' : '') + '>' + (S.sibuk ? 'Mengirim…' : 'Kirim pengumuman') + '</button></div>';
  }

  function gambarIsi() {
    var bd = $('kmBd'), tb = $('kmTab'); if (!bd || !tb) return;
    if (!S.d) { bd.innerHTML = '<div class="km-ksg">Memuat…</div>'; return; }
    var it = S.d.items || [], ob = it.filter(function (x) { return !x.s; }), sl = it.filter(function (x) { return x.s; });
    $('kmSub').textContent = S.d.mgmt ? '· semua bagian' : '';
    var tabs = [['buka', 'Perlu dikerjakan (' + ob.length + ')'], ['selesai', 'Selesai (' + sl.length + ')']];
    if (S.d.kirim) tabs.push(['kirim', '✉️ Kirim pengumuman']);
    tb.innerHTML = tabs.map(function (t) { return '<button type="button" data-km="tab" data-tab="' + t[0] + '" aria-pressed="' + (S.tab === t[0]) + '">' + esc(t[1]) + '</button>'; }).join('');
    var h = S.pesan ? '<div class="km-ms ' + (S.pesan.ok ? 'km-ok' : 'km-bad') + '">' + esc(S.pesan.t) + '</div>' : '';
    if (S.tab === 'kirim') h += formKirim();
    else {
      var l = S.tab === 'buka' ? ob : sl;
      h += l.length ? l.map(kartu).join('') : '<div class="km-ksg"><b>' + (S.tab === 'buka' ? '✅' : '📭') + '</b>' +
        (S.tab === 'buka' ? 'Tidak ada yang perlu dikerjakan. Pesan baru dari manajemen Moscow Supplies dan pemberitahuan stok akan muncul di sini.' : 'Belum ada pesan yang selesai dalam 7 hari terakhir.') + '</div>';
    }
    var atas = bd.scrollTop; bd.innerHTML = h; bd.scrollTop = atas;
  }

  async function klik(e) {
    var l = $('kmLatar');
    if (e.target === l) { tutup(); return; }
    var b = e.target.closest('[data-km]'); if (!b) return;
    var a = b.getAttribute('data-km'), id = Number(b.getAttribute('data-id'));
    if (a === 'tutup') { tutup(); return; }
    if (a === 'tab') { S.tab = b.getAttribute('data-tab'); S.pesan = null; gambarIsi(); $('kmBd').scrollTop = 0; return; }
    if (a === 'semua') { S.buka[id] = !S.buka[id]; gambarIsi(); return; }
    if (a === 'selesai') {
      var inp = document.querySelector('[data-cat="' + id + '"]');
      b.disabled = true; b.textContent = 'Menyimpan…';
      try { var r = await rpc('km_tandai_selesai', { p_id: id, p_catatan: inp ? inp.value : '', p_app: S.app }); S.pesan = { ok: r.ok !== false, t: r.pesan || 'Tersimpan.' }; }
      catch (x) { S.pesan = { ok: false, t: x.message }; }
      await muat(); return;
    }
    if (a === 'tarik') {
      if (!confirm('Tarik pengumuman ini? Pengumuman tidak tampil lagi di aplikasi staf.')) return;
      try { var r2 = await rpc('km_tarik', { p_id: id }); S.pesan = { ok: r2.ok !== false, t: r2.pesan || '' }; } catch (x) { S.pesan = { ok: false, t: x.message }; }
      await muat(); return;
    }
    if (a === 'kirim') {
      var tj = [].slice.call(document.querySelectorAll('input[name="kmTj"]:checked')).map(function (c) { return c.value; });
      var jd = ($('kmJd').value || '').trim(), isi = ($('kmIsi').value || '').trim();
      if (!tj.length) { S.pesan = { ok: false, t: 'Pilih minimal satu bagian penerima.' }; gambarIsi(); return; }
      if (jd.length < 3) { S.pesan = { ok: false, t: 'Tulis judul pengumuman.' }; gambarIsi(); return; }
      var simpan = { jd: jd, isi: isi, tk: $('kmTk').value, hr: $('kmHr').value };
      S.sibuk = true; gambarIsi();
      try {
        var r3 = await rpc('km_kirim', { p_tujuan: tj, p_judul: simpan.jd, p_isi: simpan.isi, p_tingkat: simpan.tk, p_hari: Number(simpan.hr) });
        S.pesan = { ok: r3.ok !== false, t: r3.pesan || '' }; if (r3.ok !== false) S.tab = 'buka';
      } catch (x) { S.pesan = { ok: false, t: x.message }; }
      S.sibuk = false;
      await muat();
      if (S.tab === 'kirim') { $('kmJd').value = simpan.jd; $('kmIsi').value = simpan.isi; $('kmTk').value = simpan.tk; $('kmHr').value = simpan.hr; tj.forEach(function (v) { var c = document.querySelector('input[name="kmTj"][value="' + v + '"]'); if (c) c.checked = true; }); }
    }
  }

  window.KotakMasuk = {
    pasang: function (ctx) {
      if (S.sb) return;
      if (!ctx || !ctx.peran || ctx.peran === 'konsultan_pajak') return;
      S.sb = ctx.sb; S.app = cariApp();
      if (!$('kmCss')) { var s = document.createElement('style'); s.id = 'kmCss'; s.textContent = CSS; document.head.appendChild(s); }
      muat();
      setInterval(muat, 5 * 60000);
      document.addEventListener('visibilitychange', function () { if (!document.hidden) muat(); });
    },
    buka: function () { if (S.d) bukaKotak(); },
    muat: muat
  };
})();
