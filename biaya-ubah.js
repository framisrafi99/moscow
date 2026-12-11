/* Menu Biaya form toko (11 Des 2026, sql/282): daftar biaya 3 hari terakhir + tombol Ubah untuk membetulkan salah ketik.
 * Dipasang ke dalam bingkai form (panel #v6). Data: rpc toko_biaya_terbaru / toko_biaya_ubah.
 */
(function () {
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function rp(n) { n = Math.round(Number(n) || 0); return 'Rp ' + String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '.'); }
  function tgl(t) { var p = String(t || '').split('-'); return p.length === 3 ? p[2] + '/' + p[1] : t; }
  var CSS = '#buKartu{margin-top:14px}#buKartu .bu-r{display:flex;gap:10px;align-items:center;padding:10px 0;border-top:1px solid #e6ebf0}#buKartu .bu-r:first-of-type{border-top:0}' +
    '#buKartu .bu-n{flex:1;min-width:0}#buKartu .bu-n small{display:block;color:#5a6677;font-size:12.5px}#buKartu .bu-v{font-weight:700;white-space:nowrap}' +
    '#buKartu .bu-u{border:1px solid #c9d6e2;background:#fff;border-radius:10px;padding:8px 12px;font:inherit;font-weight:600;cursor:pointer}' +
    '#buKartu .bu-f{padding:10px 0;border-top:1px solid #e6ebf0}#buKartu .bu-f input{width:100%;box-sizing:border-box;margin-bottom:8px}' +
    '#buKartu .bu-t{display:flex;gap:8px}#buKartu .bu-t button{flex:1}#buKartu .bu-b{border:1px solid #c9d6e2;background:#fff;border-radius:10px;padding:10px;font:inherit;cursor:pointer}' +
    '#buKartu .bu-p{margin-top:8px;font-size:13.5px}#buKartu .bu-p.bad{color:#b42318}#buKartu .bu-p.ok{color:#146c43}';

  function pasang(dok, sb, toko, nama) {
    var panel = dok && dok.getElementById('v6');
    if (!panel || !sb || !toko || dok.getElementById('buKartu')) return;
    var st = dok.createElement('style'); st.textContent = CSS; (dok.head || dok.body).appendChild(st);
    var el = dok.createElement('div'); el.id = 'buKartu'; el.className = 'card'; panel.appendChild(el);
    var S = { items: null, galat: '', ubah: null, pesan: '', bad: false, simpan: false };

    function gambar() {
      var h = '<b>Biaya 3 hari terakhir</b><div class="kecil">Salah ketik keterangan atau nominal? Tekan Ubah. Perubahan tercatat dan dikabarkan ke manajemen Moscow Supplies.</div>';
      if (S.galat) h += '<div class="bu-p bad">' + esc(S.galat) + '</div>';
      else if (!S.items) h += '<div class="kecil" style="margin-top:8px">Memuat…</div>';
      else if (!S.items.length) h += '<div class="kecil" style="margin-top:8px">Belum ada biaya dalam 3 hari terakhir.</div>';
      else S.items.forEach(function (x) {
        if (S.ubah && S.ubah.id === x.id) {
          h += '<div class="bu-f"><label class="t">Keterangan</label><input type="text" id="buKet" maxlength="100" value="' + esc(S.ubah.ket) + '">' +
            '<label class="t">Nominal (Rp)</label><input type="number" id="buNom" inputmode="numeric" min="1" step="1" value="' + esc(S.ubah.nom) + '">' +
            '<div class="bu-t"><button type="button" class="btn" data-bu="simpan"' + (S.simpan ? ' disabled' : '') + '>' + (S.simpan ? 'Menyimpan…' : 'Simpan perubahan') + '</button>' +
            '<button type="button" class="bu-b" data-bu="batal">Batal</button></div></div>';
        } else {
          h += '<div class="bu-r"><div class="bu-n">' + esc(x.ket) + '<small>' + esc(tgl(x.t)) + (x.oleh ? ' · ' + esc(x.oleh) : '') + '</small></div>' +
            '<div class="bu-v">' + rp(x.nom) + '</div><button type="button" class="bu-u" data-bu="ubah" data-id="' + esc(x.id) + '">Ubah</button></div>';
        }
      });
      if (S.pesan) h += '<div class="bu-p ' + (S.bad ? 'bad' : 'ok') + '">' + esc(S.pesan) + '</div>';
      el.innerHTML = h;
    }
    async function muat() {
      try {
        var r = await sb.rpc('toko_biaya_terbaru', { p_toko: toko });
        if (r.error) throw new Error(r.error.message);
        if (!r.data || !r.data.ok) throw new Error((r.data && r.data.pesan) || 'Daftar biaya tidak terbaca.');
        S.items = r.data.items || []; S.galat = '';
      } catch (e) { S.galat = 'Daftar biaya belum termuat: ' + e.message; }
      gambar();
    }
    async function simpan() {
      if (S.simpan || !S.ubah) return;
      var k = dok.getElementById('buKet'), n = dok.getElementById('buNom');
      S.ubah.ket = k ? k.value : S.ubah.ket; S.ubah.nom = n ? n.value : S.ubah.nom;
      var nm = String((typeof nama === 'function' ? nama() : nama) || '').trim() || String(((dok.getElementById('nama') || {}).value) || '').trim();
      S.simpan = true; S.pesan = ''; gambar();
      try {
        var r = await sb.rpc('toko_biaya_ubah', { p_toko: toko, p_id: S.ubah.id, p_keterangan: String(S.ubah.ket || ''), p_nominal: String(S.ubah.nom || ''), p_nama: nm });
        if (r.error) throw new Error(r.error.message);
        S.bad = !(r.data && r.data.ok); S.pesan = (r.data && r.data.pesan) || 'Gagal menyimpan.';
        if (!S.bad) { S.ubah = null; S.simpan = false; await muat(); return; }
      } catch (e) { S.bad = true; S.pesan = 'Gagal menyimpan: ' + e.message + '. Tekan simpan sekali lagi; aman, tidak akan tercatat dua kali.'; }
      S.simpan = false; gambar();
    }
    el.addEventListener('click', function (ev) {
      var t = ev.target && ev.target.closest ? ev.target.closest('[data-bu]') : null; if (!t) return;
      var a = t.getAttribute('data-bu');
      if (a === 'ubah') {
        var x = (S.items || []).filter(function (y) { return String(y.id) === t.getAttribute('data-id'); })[0];
        if (x) { S.ubah = { id: x.id, ket: x.ket, nom: x.nom }; S.pesan = ''; gambar(); }
      } else if (a === 'batal') { S.ubah = null; S.pesan = ''; gambar(); }
      else if (a === 'simpan') simpan();
    });
    // Muat ulang saat menu Biaya dibuka dan beberapa detik setelah biaya baru disimpan.
    var tab = dok.getElementById('tab6'), bs = dok.getElementById('bSimpan');
    if (tab) tab.addEventListener('click', function () { if (!S.ubah) muat(); });
    if (bs) bs.addEventListener('click', function () { setTimeout(function () { if (!S.ubah) muat(); }, 2500); setTimeout(function () { if (!S.ubah) muat(); }, 7000); });
    gambar(); muat();
  }
  window.BiayaUbah = { pasang: pasang };
})();
