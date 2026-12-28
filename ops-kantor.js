/* =====================================================================
   KEBUTUHAN OPERASIONAL KANTOR - 28 Des 2026, SQL 393
   Staf produksi mengisi sendiri daftar barang kebutuhan kantor (ATK, kebersihan, dll); Purchasing yang ACC.
   Setelah di-ACC barang masuk menu Belanja Purchasing; bayar tetap lewat bukti di Telegram; tidak menambah stok.
   Data: rpc ops_daftar, ops_ajukan, ops_putus, ptr_tandai_terima. OpsKantor.gambar(el, sb, { mode: 'staf' | 'acc', nama })
   ===================================================================== */
(function () {
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function f(n) { n = Math.round((Number(n) || 0) * 100) / 100; var p = String(n).split('.'); return p[0].replace(/\B(?=(\d{3})+(?!\d))/g, '.') + (p[1] ? ',' + p[1] : ''); }
  function angka(v) { var s = String(v == null ? '' : v).trim().replace(/\s/g, ''); if (s.indexOf(',') > -1) s = s.replace(/\./g, '').replace(',', '.'); else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, ''); return s === '' ? NaN : Number(s); }
  var CSS = '.opk{max-width:760px}.opk .kt{background:#fff;border:1px solid #e3e7ee;border-radius:14px;padding:14px 16px;margin-bottom:12px}.opk h3{margin:0 0 6px;font-size:16px}' +
    '.opk .kc{font-size:13px;color:#5b6777;line-height:1.45}.opk label{font-size:12.5px;color:#5b6777;display:block}' +
    '.opk input,.opk select{width:100%;box-sizing:border-box;padding:9px 10px;border:1px solid #cfd8e3;border-radius:9px;font:inherit;font-size:15px;margin-top:3px;background:#fff}' +
    '.opk .br{border-top:1px solid #eef1f5;padding:12px 0;display:grid;grid-template-columns:repeat(3,1fr);gap:8px}.opk .br:first-of-type{border-top:0}.opk .pen{grid-column:1/-1}' +
    '.opk .kpl{display:flex;justify-content:space-between;align-items:center;gap:8px}' +
    '.opk .bt{margin-top:10px;width:100%;padding:12px;border:0;border-radius:10px;background:#1a78a0;color:#fff;font:inherit;font-weight:700;cursor:pointer}.opk .bt[disabled],.opk .b2[disabled]{opacity:.6}' +
    '.opk .b2{padding:9px 14px;border:1px solid #cfd8e3;border-radius:9px;background:#fff;font:inherit;font-weight:700;font-size:14px;color:#33415c;cursor:pointer}.opk .b2.ya{background:#1a78a0;border-color:#1a78a0;color:#fff}.opk .b2.no{color:#a12b1f;border-color:#efc4bf}' +
    '.opk .ak{display:flex;flex-wrap:wrap;gap:8px;margin-top:8px}.opk .ms{margin:0 0 12px;padding:10px 12px;border-radius:9px;font-size:14px;line-height:1.45;white-space:pre-line}.opk .ms.ok{background:#e6f4ea;color:#14532d}.opk .ms.bad{background:#fde8e6;color:#a12b1f}' +
    '.opk .rw{padding:11px 0;border-top:1px solid #eef1f5}.opk .rw:first-of-type{border-top:0}.opk .cp{font-size:12px;font-weight:700;padding:3px 9px;border-radius:99px;background:#eef1f5;color:#33415c;white-space:nowrap}' +
    '.opk .cp.w{background:#fff3dc;color:#7a4b00}.opk .cp.b{background:#e3f0f8;color:#125a7b}.opk .cp.k{background:#e6f4ea;color:#14532d}.opk .cp.x{background:#fde8e6;color:#a12b1f}' +
    '.opk .g2{display:grid;grid-template-columns:110px 1fr;gap:8px;margin-top:8px}';
  var WR = { Menunggu: 'w', Disetujui: 'b', Dipesan: 'b', Dibayar: 'b', Diterima: 'k', Ditolak: 'x', Batal: 'x' };
  var KET = { Menunggu: 'Menunggu ACC Purchasing', Disetujui: 'Disetujui, akan dibeli', Dibayar: 'Sudah dibayar, tunggu datang', Dipesan: 'Sudah dipesan' };
  function kosong() { return { n: '', q: '', s: 'pcs', h: '', al: '' }; }
  function token() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 10); }
  var S = { brs: [kosong()], nama: '', pesan: null, tok: token(), sibuk: false, saring: 'jalan', IN: {} }, LS = 'opsKantorDraf';
  try { var dr = JSON.parse(localStorage.getItem(LS) || 'null'); if (dr && Array.isArray(dr.brs) && dr.brs.length) { S.brs = dr.brs; S.nama = dr.nama || ''; S.tok = dr.tok || S.tok; } } catch (e) { }
  function draf() { try { localStorage.setItem(LS, JSON.stringify({ brs: S.brs, nama: S.nama, tok: S.tok })); } catch (e) { } }

  function rincian(x) {
    var beda = x.qs != null && Number(x.qs) !== Number(x.q), q = x.qs != null ? x.qs : x.q;
    return '<div class="kpl"><b>' + esc(x.n) + '</b><span class="cp ' + (WR[x.st] || '') + '">' + esc(x.st) + '</span></div>' +
      '<div>' + f(q) + ' ' + esc(x.s) + (beda ? ' <span class="kc">(diminta ' + f(x.q) + ')</span>' : '') + (x.h > 0 ? ' · perkiraan Rp ' + f(x.h) + '/' + esc(x.s) + ' = Rp ' + f(x.h * q) : '') + '</div>' +
      '<div class="kc">Untuk: ' + esc(x.al || '-') + '</div><div class="kc">' + esc(x.no) + ' · ' + esc(x.wk) + ' · ' + esc(x.pg) + (x.oleh ? ' · diputus ' + esc(x.oleh) : '') + '</div>' +
      (x.cp ? '<div class="kc"><b>Catatan:</b> ' + esc(x.cp) + '</div>' : '');
  }
  function kartuIsi() {
    return '<div class="kt"><h3>Ajukan kebutuhan kantor</h3><div class="kc">Untuk barang keperluan kantor yang bukan barang jualan, bahan baku, botol, stiker, atau packaging. Contoh: tisu, sabun cuci tangan, galon, lampu, alat kebersihan. Tulis sendiri nama barangnya.</div>' +
      S.brs.map(function (b, i) {
        return '<div class="br"><div class="pen kpl"><b>Barang ' + (i + 1) + '</b>' + (S.brs.length > 1 ? '<button type="button" class="b2 no" data-hapus="' + i + '">Hapus</button>' : '') + '</div>' +
          '<label class="pen">Nama barang<input maxlength="120" data-i="' + i + '" data-f="n" value="' + esc(b.n) + '" placeholder="mis. Tisu gulung isi 10"></label>' +
          '<label>Jumlah<input inputmode="decimal" maxlength="8" data-i="' + i + '" data-f="q" value="' + esc(b.q) + '"></label>' +
          '<label>Satuan<input maxlength="15" data-i="' + i + '" data-f="s" value="' + esc(b.s) + '" list="opkSat"></label>' +
          '<label>Harga satuan (Rp)<input inputmode="numeric" maxlength="13" data-i="' + i + '" data-f="h" value="' + esc(b.h) + '" placeholder="boleh kosong"></label>' +
          '<label class="pen">Untuk keperluan apa<input maxlength="300" data-i="' + i + '" data-f="al" value="' + esc(b.al) + '" placeholder="mis. stok toilet kantor sudah habis"></label></div>';
      }).join('') + '<datalist id="opkSat">' + ['pcs', 'pack', 'dus', 'botol', 'rim', 'roll', 'set', 'kg', 'liter', 'galon'].map(function (x) { return '<option value="' + x + '">'; }).join('') + '</datalist>' +
      '<button type="button" class="b2" data-tambah>+ Tambah barang</button>' +
      '<label style="margin-top:12px">Nama kamu<input maxlength="40" data-nama value="' + esc(S.nama) + '"></label>' +
      '<button type="button" class="bt" data-kirim>Kirim ke Purchasing</button></div>';
  }
  function daftarStaf(L) {
    var jalan = S.saring === 'jalan', R = L.filter(function (x) { return !jalan || ['Menunggu', 'Disetujui', 'Dipesan', 'Dibayar'].indexOf(x.st) > -1; });
    return '<div class="kt"><div class="kpl"><h3>Status pengajuan</h3><select data-saring style="width:auto"><option value="jalan"' + (jalan ? ' selected' : '') + '>Yang berjalan</option><option value="semua"' + (jalan ? '' : ' selected') + '>Semua</option></select></div>' +
      (R.length ? R.map(function (x) {
        return '<div class="rw">' + rincian(x) + (KET[x.st] ? '<div class="kc">' + KET[x.st] + '</div>' : '') + '<div class="ak">' +
          (x.st === 'Disetujui' || x.st === 'Dibayar' ? '<button type="button" class="b2 ya" data-terima="' + esc(x.no) + '">Barang sudah diterima</button>' : '') +
          (x.st === 'Menunggu' ? '<button type="button" class="b2 no" data-batal="' + esc(x.no) + '">Batalkan</button>' : '') + '</div></div>';
      }).join('') : '<div class="kc">' + (jalan ? 'Tidak ada pengajuan yang berjalan.' : 'Belum ada pengajuan.') + '</div>') + '</div>';
  }
  function layarAcc(L) {
    var T = L.filter(function (x) { return x.st === 'Menunggu'; }), R = L.filter(function (x) { return x.st !== 'Menunggu'; }).slice(0, 60);
    return '<div class="kt"><h3>Menunggu ACC (' + T.length + ')</h3><div class="kc">Kebutuhan operasional kantor yang diajukan staf. Setelah disetujui, barangnya muncul di menu Belanja. Kalau jumlahnya diubah, tulis alasannya di catatan.</div>' +
      (T.length ? T.map(function (x) {
        var v = S.IN[x.no] || {};
        return '<div class="rw">' + rincian(x) + '<div class="g2"><label>Jumlah disetujui<input inputmode="decimal" maxlength="8" data-aq="' + esc(x.no) + '" value="' + esc(v.q !== undefined ? v.q : String(x.q).replace('.', ',')) + '"></label>' +
          '<label>Catatan (wajib kalau ditolak / diubah)<input maxlength="300" data-ac="' + esc(x.no) + '" value="' + esc(v.c || '') + '"></label></div>' +
          '<div class="ak"><button type="button" class="b2 ya" data-putus="setuju" data-no="' + esc(x.no) + '">Setujui</button><button type="button" class="b2 no" data-putus="tolak" data-no="' + esc(x.no) + '">Tolak</button></div></div>';
      }).join('') : '<div class="kc" style="margin-top:8px">Tidak ada yang menunggu.</div>') + '</div>' +
      '<div class="kt"><h3>Riwayat</h3>' + (R.length ? R.map(function (x) { return '<div class="rw">' + rincian(x) + '</div>'; }).join('') : '<div class="kc">Belum ada.</div>') + '</div>';
  }

  async function gambar(el, sb, opsi) {
    opsi = opsi || {}; var acc = opsi.mode === 'acc';
    if (!document.getElementById('opkCss')) { var st = document.createElement('style'); st.id = 'opkCss'; st.textContent = CSS; document.head.appendChild(st); }
    if (!S.nama && opsi.nama) S.nama = opsi.nama;
    // Kotak sendiri: wadah #asli dipakai bergantian dengan menu lain, jadi pendengar tidak dipasang di sana.
    if (!el.classList.contains('opk-kotak')) {
      var kt = el.querySelector(':scope > .opk-kotak'); if (!kt) { el.innerHTML = ''; kt = document.createElement('div'); kt.className = 'opk-kotak'; el.appendChild(kt); } el = kt;
    }
    var giliran = el._opk = (el._opk || 0) + 1;
    if (!el.querySelector('.opk')) el.innerHTML = '<div class="opk"><div class="kt">Memuat…</div></div>';
    var r; try { r = await sb.rpc('ops_daftar'); } catch (e) { r = { error: e }; }
    if (el._opk !== giliran) return;
    var ok = !r.error && r.data && r.data.ok, L = ok ? r.data.list : [], lagi = function () { return gambar(el, sb, opsi); };
    var isi = function () {
      el.innerHTML = '<div class="opk">' + (S.pesan ? '<div class="ms ' + S.pesan[0] + '" role="status">' + esc(S.pesan[1]) + '</div>' : '') +
        (ok ? '' : '<div class="ms bad">Daftar gagal dimuat. Periksa internet lalu buka lagi menu ini.</div>') + (acc ? layarAcc(L) : kartuIsi() + daftarStaf(L)) + '</div>';
    };
    var lapor = function (j, t) { S.pesan = [j, t]; isi(); el.scrollIntoView({ block: 'start' }); };
    isi();
    async function kirim(b, fn, arg) {
      if (S.sibuk) return null; S.sibuk = true; b.disabled = true; var x;
      try { x = await sb.rpc(fn, arg); } catch (e) { x = { error: e }; }
      S.sibuk = false; b.disabled = false;
      return x.error || !x.data ? { ok: false, pesan: 'Gagal terhubung. Periksa internet lalu tekan sekali lagi; aman, tidak akan tercatat dua kali.' } : x.data;
    }
    el.oninput = function (e) {
      var t = e.target, a = function (k) { return t.getAttribute(k); };
      if (a('data-f')) { S.brs[a('data-i')][a('data-f')] = t.value; draf(); }
      else if (t.hasAttribute('data-nama')) { S.nama = t.value; draf(); }
      else if (a('data-aq')) (S.IN[a('data-aq')] = S.IN[a('data-aq')] || {}).q = t.value;
      else if (a('data-ac')) (S.IN[a('data-ac')] = S.IN[a('data-ac')] || {}).c = t.value;
    };
    el.onchange = function (e) { if (e.target.hasAttribute('data-saring')) { S.saring = e.target.value; isi(); } };
    el.onclick = async function (e) {
      var b = e.target.closest ? e.target.closest('button') : null; if (!b || !el.querySelector('.opk')) return;
      var a = function (k) { return b.getAttribute(k); }, d, x, alasan;
      if (b.hasAttribute('data-tambah')) { if (S.brs.length < 30) S.brs.push(kosong()); S.pesan = null; draf(); isi(); var ib = el.querySelector('[data-i="' + (S.brs.length - 1) + '"][data-f="n"]'); if (ib) ib.focus(); return; }
      if (a('data-hapus') !== null) { S.brs.splice(Number(a('data-hapus')), 1); draf(); isi(); return; }
      if (b.hasAttribute('data-kirim')) {
        var items = [], salah = '';
        S.brs.forEach(function (v, i) {
          if (salah) return; var q = angka(v.q), h = String(v.h).trim() === '' ? 0 : angka(v.h), nm = v.n.trim() || 'barang ' + (i + 1);
          if (v.n.trim().length < 3) salah = 'Tulis nama barang ' + (i + 1) + '.'; else if (!(q > 0)) salah = 'Isi jumlah ' + nm + '.';
          else if (!(h >= 0)) salah = 'Harga ' + nm + ' harus angka.'; else if (v.al.trim().length < 3) salah = 'Tulis keperluan ' + nm + '.';
          items.push({ n: v.n.trim(), q: q, s: v.s.trim() || 'pcs', h: h || '', al: v.al.trim() });
        });
        if (!salah && S.nama.trim().length < 2) salah = 'Isi nama kamu.';
        if (salah) { lapor('bad', salah); return; }
        d = await kirim(b, 'ops_ajukan', { p_nama: S.nama.trim(), p_items: items, p_yakin: false, p_token: S.tok }); if (!d) return;
        if (d.tanya) { if (!confirm(d.pesan + '\n\nTetap ajukan lagi?')) return; d = await kirim(b, 'ops_ajukan', { p_nama: S.nama.trim(), p_items: items, p_yakin: true, p_token: S.tok }); if (!d) return; }
        if (!d.ok) { lapor('bad', d.pesan); return; }
        S.brs = [kosong()]; S.tok = token(); draf();
      } else if (a('data-putus')) {
        x = S.IN[a('data-no')] || {}; var aksi = a('data-putus');
        if (aksi === 'tolak' && String(x.c || '').trim().length < 3) { lapor('bad', 'Tulis alasan penolakan di kolom catatan.'); return; }
        d = await kirim(b, 'ops_putus', { p_no: a('data-no'), p_aksi: aksi, p_qty: aksi === 'setuju' && x.q !== undefined ? String(angka(x.q)) : '', p_catatan: String(x.c || ''), p_nama: opsi.nama || '' }); if (!d) return;
        if (!d.ok) { lapor('bad', d.pesan); return; }
        delete S.IN[a('data-no')]; if (opsi.tersimpan) opsi.tersimpan();
      } else if (a('data-batal')) {
        alasan = prompt('Kenapa dibatalkan?'); if (alasan === null) return;
        d = await kirim(b, 'ops_putus', { p_no: a('data-batal'), p_aksi: 'batal', p_qty: '', p_catatan: alasan, p_nama: S.nama.trim() }); if (!d) return;
      } else if (a('data-terima')) {
        x = L.filter(function (y) { return y.no === a('data-terima'); })[0]; if (!x) return;
        if (S.nama.trim().length < 2) { lapor('bad', 'Isi nama kamu dulu di kolom Nama kamu.'); return; }
        var qt = prompt('Berapa ' + x.s + ' ' + x.n + ' yang diterima?', String(x.qs != null ? x.qs : x.q).replace('.', ',')); if (qt === null) return;
        d = await kirim(b, 'ptr_tandai_terima', { p_app: 'produksi', p_no: x.no, p_qty: String(angka(qt)), p_ket: 'kebutuhan kantor', p_nama: S.nama.trim() }); if (!d) return;
      } else return;
      S.pesan = [d.ok ? 'ok' : 'bad', d.pesan]; await lagi(); el.scrollIntoView({ block: 'start' });
    };
  }
  window.OpsKantor = { gambar: gambar };
})();
