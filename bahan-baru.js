/* =====================================================================
   BAHAN BARU (aplikasi Staf Bahan Baku › Bahan baru) — 1 Des 2026, SQL 245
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
    '@media (max-width:560px){.bbn .f{grid-template-columns:1fr}}';
  var S = { cari: '', pesan: null };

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
        rows.map(function (x) { return '<option value="' + esc(x.k + ' ' + x.n) + '">' + esc(x.k + ' · ' + x.n) + '</option>'; }).join('') + '</select></label></div>' +
      '<div class="pen"><label>Catatan (boleh kosong)<input id="bbnCat" maxlength="200" placeholder="mis. supplier, merek, alasan ganti"></label></div>' +
      '<div class="pen"><label>Nama kamu<input id="bbnOleh" maxlength="40" value="' + esc(nama) + '"></label></div></div>' +
      '<button type="button" class="bt" id="bbnSimpan">Tambah ke daftar bahan</button>' +
      (S.pesan ? '<div class="ms ' + S.pesan[0] + '">' + esc(S.pesan[1]) + '</div>' : '') +
      '<div class="kc" style="margin-top:8px">Kalau bahan ini menggantikan bahan lain di resep produksi (takaran per produksi), kabari manajemen Moscow Supplies supaya resepnya ikut diganti.</div></div>';
    if ((d.baru || []).length) h += '<div class="kt"><h3>Baru ditambahkan</h3>' + d.baru.map(function (x) {
      return '<div class="rw"><span><span class="kd">' + esc(x.k) + '</span> ' + esc(x.n) + (x.p ? '<div class="kc">pengganti ' + esc(x.p) + '</div>' : '') + '</span><span class="kc">' + esc(x.w) + ' · ' + esc(x.o) + '</span></div>';
    }).join('') + '</div>';
    h += '<div class="kt"><h3>Daftar bahan (' + rows.length + ')</h3><input id="bbnCari" placeholder="Cari kode atau nama bahan" value="' + esc(S.cari) + '"><div id="bbnDaftar"></div></div></div>';
    el.innerHTML = h;
    var daftar = function () {
      var q = S.cari.toLowerCase(), L = rows.filter(function (x) { return !q || (x.k + ' ' + x.n).toLowerCase().indexOf(q) >= 0; }), out = '', g = null;
      L.forEach(function (x) { if (x.kel !== g) { g = x.kel; out += '<div class="grp">' + esc(g || 'Tanpa kelompok') + '</div>'; } out += '<div class="rw"><span><span class="kd">' + esc(x.k) + '</span> ' + esc(x.n) + '</span><span class="kc">' + esc(x.s || '') + '</span></div>'; });
      el.querySelector('#bbnDaftar').innerHTML = out || '<div class="kc" style="margin-top:8px">Tidak ada bahan yang cocok.</div>';
    };
    daftar();
    el.querySelector('#bbnCari').oninput = function () { S.cari = this.value; daftar(); };
    var sibuk = false;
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
