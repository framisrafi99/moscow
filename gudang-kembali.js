/* =====================================================================
   PENGEMBALIAN DARI TOKO — Gudang Utama (5 Des 2026)
   Barang yang dikirim balik Toko Offline (salah ambil / tidak laku). Gudang Utama mengecek barangnya,
   mengisi jumlah yang benar-benar datang, lalu menekan Terima -> stok Gudang Utama bertambah (Masuk Retur Toko).
   Tolak (wajib alasan) -> stok kembali ke toko.
   ===================================================================== */
(function () {
  var S = { el: null, sb: null, nama: '', d: null, sibuk: false, pesan: '', bad: false };
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function fmt(n) { return Math.round(Number(n) || 0).toLocaleString('id-ID'); }
  var CSS = '.gk{max-width:860px;margin:0 auto;padding:16px;color:#0F1B2A}.gk .cd{background:#fff;border:1px solid #E2E8F0;border-radius:14px;padding:14px;margin-bottom:12px}.gk h3{margin:0 0 6px;font-size:16px}' +
    '.gk .sb{font-size:13px;color:#5A6677}.gk .br{display:flex;gap:8px;align-items:center;padding:7px 0;border-bottom:1px solid #EEF2F6}.gk .br span{flex:1}.gk .br input{width:90px;text-align:right}' +
    '.gk input{font:inherit;padding:9px 10px;border:1px solid #C9D6E2;border-radius:10px;box-sizing:border-box}.gk .akt{display:flex;gap:8px;margin-top:10px}' +
    '.gk button{flex:1;padding:11px;border-radius:12px;font:inherit;font-weight:700;cursor:pointer;border:0;background:#145C34;color:#fff}.gk button.tl{background:#fff;color:#7A1C12;border:1px solid #F3C1BA}.gk button:disabled{opacity:.6}' +
    '.gk .msg{border-radius:12px;padding:10px 12px;margin:0 0 12px}.gk .msg.ok{background:#EAF6EE;color:#145C34}.gk .msg.bad{background:#FDECEA;color:#7A1C12}.gk .rw{padding:7px 0;border-bottom:1px solid #EEF2F6;font-size:14px}.gk .rw small{color:#5A6677}';
  async function muat() {
    var r = await S.sb.rpc('toko_kembali_daftar', { p_toko: null });
    S.d = r.error ? { ok: false, pesan: r.error.message } : r.data; gambar();
  }
  function gambar() {
    var el = S.el; if (!el) return;
    var h = '<div class="gk">' + (S.pesan ? '<div class="msg ' + (S.bad ? 'bad' : 'ok') + '">' + esc(S.pesan) + '</div>' : '');
    if (!S.d) { el.innerHTML = h + '<div class="cd">Memuat…</div></div>'; return; }
    if (!S.d.ok) { el.innerHTML = h + '<div class="msg bad">' + esc(S.d.pesan) + '</div></div>'; return; }
    var L = S.d.list || [], T = L.filter(function (x) { return x.st === 'Dikirim'; }), R = L.filter(function (x) { return x.st !== 'Dikirim'; });
    h += T.length ? T.map(function (x) {
      return '<div class="cd"><h3>' + esc(x.no) + ' · dari ' + esc(x.toko) + '</h3><p class="sb" style="margin:0 0 6px">Dikirim ' + esc(x.t) + (x.oleh ? ' oleh ' + esc(x.oleh) : '') + ' · Alasan: <b>' + esc(x.alasan) + '</b>' + (x.catatan ? ' - ' + esc(x.catatan) : '') + '</p>' +
        '<p class="sb" style="margin:0">Cek barangnya. Isi jumlah yang benar-benar datang (kalau kurang, ubah angkanya).</p>' +
        x.items.map(function (i) {
          return '<div class="br"><span>' + esc(i.n) + (i.w ? ' (' + esc(i.w) + ')' : '') + '<br><small class="sb">dikirim ' + fmt(i.q) + ' pcs</small></span><input type="number" inputmode="numeric" min="0" max="' + Number(i.q) + '" data-id="' + i.id + '" data-no="' + esc(x.no) + '" value="' + Number(i.q) + '"></div>';
        }).join('') +
        '<input id="gkCat_' + esc(x.no) + '" maxlength="160" placeholder="Catatan (wajib kalau ditolak)" style="width:100%;margin-top:10px">' +
        '<div class="akt"><button data-gk="terima" data-no="' + esc(x.no) + '"' + (S.sibuk ? ' disabled' : '') + '>Terima masuk gudang</button><button class="tl" data-gk="tolak" data-no="' + esc(x.no) + '"' + (S.sibuk ? ' disabled' : '') + '>Tolak</button></div></div>';
    }).join('') : '<div class="cd"><b>Tidak ada pengembalian yang menunggu.</b><p class="sb" style="margin:6px 0 0">Kalau Toko Offline mengirim balik barang, daftarnya muncul di sini.</p></div>';
    if (R.length) h += '<div class="cd"><h3>Riwayat 60 hari</h3>' + R.map(function (x) {
      return '<div class="rw"><b>' + esc(x.no) + '</b> · ' + esc(x.st) + ' <small>' + esc(x.putus || x.t) + ' · ' + esc(x.alasan) + '</small><br><small>' + x.items.map(function (i) {
        return esc(i.n) + ': ' + fmt(i.q) + (i.qt != null && Number(i.qt) !== Number(i.q) ? ' (diterima ' + fmt(i.qt) + ')' : '') + ' pcs';
      }).join(' · ') + (x.cp ? ' · ' + esc(x.cp) : '') + '</small></div>';
    }).join('') + '</div>';
    el.innerHTML = h + '</div>';
  }
  async function putus(no, aksi) {
    if (S.sibuk) return;
    var ci = document.getElementById('gkCat_' + no), cat = ci ? ci.value.trim() : '';
    if (aksi === 'tolak' && cat.length < 3) { S.pesan = 'Tulis alasan penolakan di kolom catatan.'; S.bad = true; gambar(); return; }
    var terima = [], salah = '';
    S.el.querySelectorAll('input[data-no="' + no + '"]').forEach(function (x) {
      var q = Math.round(Number(x.value)), mx = Number(x.getAttribute('max'));
      if (!isFinite(q) || q < 0 || q > mx) salah = 'Jumlah diterima harus 0 sampai ' + mx + '.';
      terima.push({ id: Number(x.getAttribute('data-id')), q: q });
    });
    if (salah) { S.pesan = salah; S.bad = true; gambar(); return; }
    if (!confirm(aksi === 'terima' ? 'Terima pengembalian ' + no + ' masuk stok Gudang Utama?' : 'Tolak pengembalian ' + no + '? Stok kembali ke toko.')) return;
    S.sibuk = true; gambar();
    var r = await S.sb.rpc('toko_kembali_putus', { p: { no: no, aksi: aksi, terima: terima, catatan: cat, oleh: S.nama } });
    S.sibuk = false;
    var ok = !r.error && r.data && r.data.ok;
    S.pesan = r.error ? r.error.message : (r.data && r.data.pesan) || 'Gagal.'; S.bad = !ok;
    await muat();
  }
  window.GudangKembali = {
    gambar: function (el, sb, o) {
      if (!document.getElementById('gkCss')) { var st = document.createElement('style'); st.id = 'gkCss'; st.textContent = CSS; document.head.appendChild(st); }
      S.el = el; S.sb = sb; S.nama = (o && o.nama) || ''; S.d = null; S.pesan = '';
      if (!el.dataset.gk) {
        el.dataset.gk = '1';
        el.addEventListener('click', function (e) { var t = e.target.closest && e.target.closest('[data-gk]'); if (!t || t === el) return; e.preventDefault(); putus(t.getAttribute('data-no'), t.getAttribute('data-gk')); });
      }
      gambar(); muat();
    }
  };
})();
