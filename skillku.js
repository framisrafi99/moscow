/* =====================================================================
   SKILL CLAUDE (Master Data > Skill Claude) - 2 Jan 2027
   Daftar skill yang sudah dibuat, contoh kalimatnya, dan aturan yang dibaca skill setiap kali dipakai.
   Data: rpc skill_baca, skill_aturan_tambah, skill_aturan_henti (sql/412, hanya manajemen).
   ===================================================================== */
(function () {
  'use strict';
  var S = { el: null, sb: null, D: null, buka: {}, draf: {}, yakin: 0, sibuk: false, pesan: '', galat: '', salin: '' };
  var CSS = '.sk-c{display:flex;justify-content:space-between;align-items:center;gap:12px;padding:10px 0;border-top:1px solid var(--garis2)}.sk-c span{min-width:0;overflow-wrap:anywhere}.sk-c .tbl{flex:none}' +
    '.sk-d{margin-top:12px;border-top:1px solid var(--garis2)}.sk-d summary{cursor:pointer;font-weight:700;padding:12px 0 8px}.sk-t{display:grid;gap:8px;margin-top:10px}.sk-t textarea{width:100%;min-height:76px;margin:0;box-sizing:border-box;resize:vertical}.sk-t .tbl{justify-self:start}';
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function tgl(w) { var d = new Date(Date.parse(w) + 8 * 36e5); return isNaN(d) ? '–' : d.toISOString().slice(0, 10).split('-').reverse().join('/'); }

  function kartu(x) {
    var A = x.aturan || [];
    return '<div class="cd"><h3 style="margin:0">' + esc(x.judul) + '</h3><p style="margin:4px 0 2px">' + esc(x.guna) + '</p>' +
      '<p class="sb" style="margin:0 0 10px">Nama skill: ' + esc(x.nama) + '. Terakhir diperbarui ' + tgl(x.diubah) + '.</p>' +
      '<b>Tulis ke Claude</b>' + (x.contoh || []).map(function (c, i) { var k = x.nama + i;
        return '<div class="sk-c"><span>' + esc(c) + '</span><button type="button" class="tbl kcl" data-sk-salin="' + esc(c) + '" data-k="' + esc(k) + '">' + (S.salin === k ? 'Tersalin' : 'Salin') + '</button></div>'; }).join('') +
      '<details class="sk-d" data-sk-d="' + esc(x.nama) + '"' + (S.buka[x.nama] ? ' open' : '') + '><summary>Aturan yang berlaku (' + A.length + ')</summary>' +
      (A.length ? A.map(function (a) { return '<div class="sk-c"><span>' + esc(a.isi) + '<small class="sb" style="display:block">Sejak ' + tgl(a.waktu) + '</small></span><button type="button" class="tbl kcl" data-sk-henti="' + a.id + '"' + (S.sibuk ? ' disabled' : '') + '>' + (S.yakin === a.id ? 'Yakin hentikan?' : 'Hentikan') + '</button></div>'; }).join('') : '<p class="sb">Belum ada aturan.</p>') +
      '<div class="sk-t"><label for="sk-' + esc(x.nama) + '"><b>Tambah aturan</b></label><textarea class="isian" id="sk-' + esc(x.nama) + '" maxlength="600" data-sk-isi="' + esc(x.nama) + '" placeholder="Tulis satu aturan, dengan tanggal mulai berlakunya">' + esc(S.draf[x.nama] || '') + '</textarea>' +
      '<button type="button" class="tbl pri kcl" data-sk-tambah="' + esc(x.nama) + '"' + (S.sibuk ? ' disabled' : '') + '>Simpan aturan</button></div></details></div>';
  }
  function gambar() {
    if (!S.el) return;
    var h = '<div class="cd"><h3 style="margin:0">Skill Claude</h3><p class="sb" style="margin:6px 0 0">Skill adalah panduan kerja yang dipakai Claude saat kamu memintanya. Aturan di bawah dibaca setiap kali skill dipakai, jadi perubahan di sini langsung diikuti.</p></div>';
    if (S.galat) h += '<div class="msg bad" role="alert">' + esc(S.galat) + '</div>'; else if (S.pesan) h += '<div class="msg ok" role="status">' + esc(S.pesan) + '</div>';
    if (!S.D) h += S.galat ? '<button type="button" class="tbl" data-sk-muat>Coba lagi</button>' : '<div class="ksg">Memuat daftar skill…</div>';
    else h += S.D.length ? S.D.map(kartu).join('') : '<div class="cd"><div class="ksg">Belum ada skill.</div></div>';
    S.el.innerHTML = h;
  }
  async function panggil(n, a) { try { return await S.sb.rpc(n, a || {}); } catch (e) { return { error: { message: 'Internet terputus.' } }; } }
  async function muat() {
    var r = await panggil('skill_baca');
    if (r.error) S.galat = 'Daftar skill gagal dimuat: ' + r.error.message; else S.D = r.data || [];
    gambar();
  }
  async function simpan(n, a, teks, beres) {
    if (S.sibuk) return; S.sibuk = true; S.galat = ''; S.pesan = ''; gambar();
    var r = await panggil(n, a); S.sibuk = false; S.yakin = 0;
    if (r.error || !r.data || !r.data.ok) { S.galat = 'Belum tersimpan: ' + (r.error ? r.error.message : (r.data && r.data.pesan) || 'coba lagi.'); gambar(); return; }
    if (beres) beres(); S.pesan = teks; await muat();
  }
  function klik(e) {
    var sm = e.target.closest('summary'); if (sm) { var dt = sm.parentNode; S.buka[dt.getAttribute('data-sk-d')] = !dt.open; return; }
    var b = e.target.closest('button'); if (!b) return; var d = b.dataset;
    if ('skMuat' in d) { S.galat = ''; gambar(); muat(); }
    else if (d.skSalin) { var k = d.k; (navigator.clipboard ? navigator.clipboard.writeText(d.skSalin) : Promise.reject()).then(function () { S.salin = k; S.galat = ''; gambar(); }, function () { S.galat = 'Tidak bisa menyalin otomatis. Tekan lama kalimatnya lalu salin.'; gambar(); }); }
    else if (d.skTambah) { var n = d.skTambah; simpan('skill_aturan_tambah', { p_skill: n, p_isi: S.draf[n] || '' }, 'Aturan tersimpan. Skill memakainya mulai permintaan berikutnya.', function () { S.draf[n] = ''; }); }
    else if (d.skHenti) { var id = Number(d.skHenti); if (S.yakin !== id) { S.yakin = id; gambar(); return; } simpan('skill_aturan_henti', { p_id: id }, 'Aturan dihentikan.'); }
  }
  window.SkillKu = { gambar: function (el, sb) {
    if (!document.getElementById('skCss')) { var s = document.createElement('style'); s.id = 'skCss'; s.textContent = CSS; document.head.appendChild(s); }
    if (S.el !== el) {
      S.el = el; el.addEventListener('click', klik);
      el.addEventListener('input', function (e) { var n = e.target.dataset && e.target.dataset.skIsi; if (n) S.draf[n] = e.target.value; });
    }
    S.sb = sb; S.pesan = ''; S.galat = ''; S.yakin = 0; gambar(); muat();
  } };
})();
