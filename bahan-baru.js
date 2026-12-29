/* =====================================================================
   BAHAN BAKU: tambah baru & aktif/nonaktif (aplikasi Staf Bahan Baku › Bahan baku) — 1 Des 2026, SQL 245; 29 Des 2026, SQL 403
   Staf bahan baku / manajemen menambah bahan mentah baru ke daftar bahan. Kode dibuat otomatis,
   nama yang sudah ada ditolak, setiap penambahan tercatat (siapa, kapan, menggantikan bahan apa).
   ===================================================================== */
(function () {
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  var SATUAN = ['kg', 'gram', 'liter', 'ml', 'pcs'];
  var CSS = '.bbn .kt{background:#fff;border:1px solid #e3e7ee;border-radius:14px;padding:14px 16px;margin-bottom:12px}.bbn h3{margin:0 0 6px;font-size:16px}' +
    '.bbn .kc{font-size:13px;color:#5b6777}.bbn .f{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:8px}.bbn label{font-size:12.5px;color:#5b6777;display:block}' +
    '.bbn input,.bbn select{width:100%;box-sizing:border-box;padding:9px 10px;border:1px solid #cfd8e3;border-radius:9px;font:inherit;font-size:15px;margin-top:3px}' +
    '.bbn .pen{grid-column:1/-1}.bbn .bt{margin-top:10px;width:100%;padding:12px;border:0;border-radius:10px;background:#1a78a0;color:#fff;font:inherit;font-weight:700;cursor:pointer}' +
    '.bbn .bt[disabled]{opacity:.6}.bbn .ms{margin-top:8px;padding:9px 11px;border-radius:9px;font-size:14px}.bbn .ms.ok{background:#e6f4ea;color:#14532d}.bbn .ms.bad{background:#fde8e6;color:#a12b1f}' +
    '.bbn .rw{display:flex;gap:10px;justify-content:space-between;padding:7px 0;border-top:1px solid #eef1f5;font-size:14px}.bbn .rw:first-child{border-top:0}' +
    '.bbn .kd{font-weight:700;min-width:52px}.bbn .grp{margin-top:10px;font-weight:700;font-size:13px;color:#1c2430}' +
    '.bbn .st{flex:none;padding:8px 12px;border:1px solid #cfd8e3;border-radius:9px;background:#fff;font:inherit;font-size:13px;font-weight:700;color:#33415c;cursor:pointer}' +
    '@media (max-width:560px){.bbn .f{grid-template-columns:1fr}}';
  var S = { cari: '', pesan: null, saring: 'aktif' };

  async function gambar(el, sb, opsi) {
    opsi = opsi || {};
    if (!document.getElementById('bbnCss')) { var s = document.createElement('style'); s.id = 'bbnCss'; s.textContent = CSS; document.head.appendChild(s); }
    el.innerHTML = '<div class="bbn"><div class="kt">Memuat daftar bahan…</div></div>';
    var r = await sb.rpc('bbk_bahan_daftar');
    var d = r && r.data;
    if (r.error || !d || !d.ok) { el.innerHTML = '<div class="bbn"><div class="kt"><div class="ms bad">' + esc((d && d.pesan) || (r.error && r.error.message) || 'Gagal memuat.') + '</div></div></div>'; return; }
    var nama = opsi.nama || ''; try { nama = nama || localStorage.getItem('bbnNama') || ''; } catch (e) { }
    var rows = d.rows || [], kel = (d.kelompok || []).slice().sort();
    var h = '<div class="bbn"><div class="kt"><h3>Tambah bahan baru</h3>' +
      '<div class="kc">Untuk bahan mentah yang belum ada di daftar, misalnya bahan pengganti dari supplier baru. Kode dibuat otomatis. Setelah ditambahkan, bahan langsung bisa dipilih di Pembelian, Pakai / rusak, dan Stok bahan.</div>' +
      '<div class="f"><div class="pen"><label>Nama bahan<input id="bbnNama" maxlength="80" placeholder="mis. Acrylic Binder AB-200"></label></div>' +
      '<div><label>Satuan<select id="bbnSat"><option value="">— pilih —</option>' + SATUAN.map(function (x) { return '<option>' + x + '</option>'; }).join('') + '</select></label></div>' +
      '<div><label>Kelompok<select id="bbnKel"><option value="">— pilih —</option>' + kel.map(function (x) { return '<option>' + esc(x) + '</option>'; }).join('') + '</select></label></div>' +
      '<div class="pen"><label>Menggantikan bahan (kalau ada)<select id="bbnGanti"><option value="">— bukan pengganti —</option>' +
        rows.filter(function (x) { return !x.off; }).map(function (x) { return '<option value="' + esc(x.k + ' ' + x.n) + '">' + esc(x.k + ' · ' + x.n) + '</option>'; }).join('') + '</select></label></div>' +
      '<div class="pen"><label>Catatan (boleh kosong)<input id="bbnCat" maxlength="200" placeholder="mis. supplier, merek, alasan ganti"></label></div>' +
      '<div class="pen"><label>Nama kamu<input id="bbnOleh" maxlength="40" value="' + esc(nama) + '"></label></div></div>' +
      '<button type="button" class="bt" id="bbnSimpan">Tambah ke daftar bahan</button>' +
      (S.pesan ? '<div class="ms ' + S.pesan[0] + '">' + esc(S.pesan[1]) + '</div>' : '') +
      '<div class="kc" style="margin-top:8px">Kalau bahan ini menggantikan bahan lain di resep, ganti juga resepnya di menu Ubah resep.</div></div>';
    if ((d.baru || []).length) h += '<div class="kt"><h3>Baru ditambahkan</h3>' + d.baru.map(function (x) {
      return '<div class="rw"><span><span class="kd">' + esc(x.k) + '</span> ' + esc(x.n) + (x.p ? '<div class="kc">pengganti ' + esc(x.p) + '</div>' : '') + '</span><span class="kc">' + esc(x.w) + ' · ' + esc(x.o) + '</span></div>';
    }).join('') + '</div>';
    var nOff = rows.filter(function (x) { return x.off; }).length;
    h += '<div class="kt"><h3>Daftar bahan</h3><div class="kc">Nonaktifkan bahan yang tidak dipakai lagi supaya tidak muncul di pilihan. Datanya tidak dihapus dan bisa diaktifkan lagi kapan saja.</div>' +
      '<div class="f"><input id="bbnCari" placeholder="Cari kode atau nama bahan" value="' + esc(S.cari) + '"><select id="bbnSaring">' + [['aktif', 'Aktif (' + (rows.length - nOff) + ')'], ['off', 'Nonaktif (' + nOff + ')'], ['bebas', 'Aktif, tidak ada di resep'], ['semua', 'Semua (' + rows.length + ')']].map(function (a) { return '<option value="' + a[0] + '"' + (S.saring === a[0] ? ' selected' : '') + '>' + a[1] + '</option>'; }).join('') + '</select></div><div id="bbnDaftar"></div></div></div>';
    el.innerHTML = h;
    var daftar = function () {
      var q = S.cari.toLowerCase(), out = '', g = null, L = rows.filter(function (x) { return (S.saring === 'semua' || (S.saring === 'off') === !!x.off) && (S.saring !== 'bebas' || !(x.rs || []).length) && (!q || (x.k + ' ' + x.n).toLowerCase().indexOf(q) >= 0); });
      L.forEach(function (x) {
        if (x.kel !== g) { g = x.kel; out += '<div class="grp">' + esc(g || 'Tanpa kelompok') + '</div>'; }
        var rs = x.rs || [];
        out += '<div class="rw" style="align-items:center"><span><span class="kd">' + esc(x.k) + '</span> ' + esc(x.n) + (x.off ? ' <b style="color:#a12b1f">nonaktif</b>' : '') +
          '<div class="kc">stok ' + esc(String(x.ss == null ? 0 : x.ss).replace('.', ',')) + ' ' + esc(x.s || '') + ' · terakhir tercatat ' + esc(x.pk || 'belum pernah') + (rs.length ? ' · dipakai di ' + rs.length + ' resep' : '') + '</div>' + (x.off && x.offKet ? '<div class="kc">' + esc(x.offKet) + '</div>' : '') + '</span>' +
          '<button type="button" class="st" data-st="' + esc(x.k) + '" data-ke="' + (x.off ? 1 : 0) + '">' + (x.off ? 'Aktifkan' : 'Nonaktifkan') + '</button></div>';
      });
      el.querySelector('#bbnDaftar').innerHTML = out || '<div class="kc" style="margin-top:8px">Tidak ada bahan yang cocok.</div>';
    };
    daftar();
    el.querySelector('#bbnCari').oninput = function () { S.cari = this.value; daftar(); };
    el.querySelector('#bbnSaring').onchange = function () { S.saring = this.value; daftar(); };
    var sibuk = false;
    el.querySelector('#bbnDaftar').onclick = async function (e) {
      var t = e.target.closest('[data-st]'); if (!t || sibuk) return;
      var x = rows.filter(function (z) { return z.k === t.getAttribute('data-st'); })[0], ke = t.getAttribute('data-ke') === '1', nm = String(el.querySelector('#bbnOleh').value || '').trim(), al = '';
      var tampil = function (j, p) { S.pesan = null; var m = el.querySelector('#bbnMs') || document.createElement('div'); m.id = 'bbnMs'; m.className = 'ms ' + j; m.textContent = p; t.closest('.rw').after(m); };
      if (!ke && (x.rs || []).length) return tampil('bad', x.n + ' masih dipakai di resep: ' + x.rs.slice(0, 8).join(', ') + (x.rs.length > 8 ? ', dan ' + (x.rs.length - 8) + ' lainnya' : '') + '. Ganti dulu bahannya di menu Ubah resep.');
      if (nm.length < 2) return tampil('bad', 'Isi dulu "Nama kamu" di bagian atas.');
      if (!ke) { al = prompt('Nonaktifkan ' + x.n + '?\nTulis alasannya (boleh kosong):', ''); if (al === null) return; } else if (!confirm('Aktifkan lagi ' + x.n + '?')) return;
      sibuk = true; t.disabled = true; try { localStorage.setItem('bbnNama', nm); } catch (z) { }
      var r3; try { r3 = await sb.rpc('bbk_bahan_status', { p_kode: x.k, p_aktif: ke, p_alasan: al, p_oleh: nm }); } catch (z) { r3 = { error: { message: 'Internet terputus. Coba lagi.' } }; }
      sibuk = false; t.disabled = false;
      if (r3.error || !r3.data || !r3.data.ok) return tampil('bad', r3.error ? r3.error.message : (r3.data && r3.data.pesan) || 'Gagal.');
      if (window.Lembar && window.Lembar.lupakan) window.Lembar.lupakan();
      x.off = !ke; x.offKet = al; daftar(); var d2 = el.querySelector('#bbnDaftar'), m2 = document.createElement('div'); m2.className = 'ms ok'; m2.id = 'bbnMs'; m2.textContent = r3.data.pesan; d2.prepend(m2); m2.scrollIntoView({ block: 'nearest' });
      var o = el.querySelector('#bbnSaring').options, n0 = rows.filter(function (z) { return z.off; }).length; o[0].textContent = 'Aktif (' + (rows.length - n0) + ')'; o[1].textContent = 'Nonaktif (' + n0 + ')';
    };
    el.querySelector('#bbnSimpan').onclick = async function () {
      if (sibuk) return;
      var g = function (i) { return String(el.querySelector('#' + i).value || '').trim(); };
      var p = { p_nama: g('bbnNama'), p_satuan: g('bbnSat'), p_kelompok: g('bbnKel'), p_pengganti: g('bbnGanti'), p_catatan: g('bbnCat'), p_pengisi: g('bbnOleh') };
      if (p.p_nama.length < 3 || !p.p_satuan || !p.p_kelompok || p.p_pengisi.length < 2) { S.pesan = ['bad', 'Isi nama bahan, satuan, kelompok, dan nama kamu.']; gambar(el, sb, opsi); return; }
      if (!confirm('Tambah "' + p.p_nama + '" (' + p.p_satuan + ', ' + p.p_kelompok + ') ke daftar bahan?' + (p.p_pengganti ? '\nMenggantikan: ' + p.p_pengganti : ''))) return;
      sibuk = true; this.disabled = true; this.textContent = 'Menyimpan…';
      try { localStorage.setItem('bbnNama', p.p_pengisi); } catch (e) { }
      var r2 = await sb.rpc('bbk_bahan_tambah', p);
      S.pesan = r2.error ? ['bad', r2.error.message] : [r2.data && r2.data.ok ? 'ok' : 'bad', (r2.data && r2.data.pesan) || 'Gagal.'];
      sibuk = false; gambar(el, sb, opsi);
    };
  }
  window.BahanBaru = { gambar: gambar };
})();
