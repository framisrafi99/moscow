/* Moscow Supplies - Perubahan harga toko online untuk Mike (23 Des 2026, sql/361). Hanya melihat; data dari kp_harga_log lewat kp_harga_riwayat(). */
(function () {
  'use strict';
  var TOKO = { shopee: ['Shopee', '#EE4D2D'], tiktok: ['Tokopedia', '#03AC0E'], lazada: ['Lazada', '#1A3FD6'] };
  var HS = { gagal: 'Gagal, harga tidak berubah', proses: 'Belum selesai', belum_terbaca: 'Perlu dicek di toko' };
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function f(v) { return Math.round(Number(v) || 0).toLocaleString('id-ID'); }
  function jam(w) { var d = new Date(Date.parse(w) + 8 * 3600e3).toISOString(); return d.slice(8, 10) + '/' + d.slice(5, 7) + '/' + d.slice(0, 4) + ' ' + d.slice(11, 16); }
  function kartu(x) {
    var t = TOKO[x.p] || [x.p, '#888'], ok = x.hasil === 'ok', beda = x.lama > 0 ? Math.round((x.baru / x.lama - 1) * 100) : null, rugi = x.hpp > 0 && x.baru < x.hpp;
    return '<div style="background:#fff;border:1px solid #e3e7ee;border-radius:14px;padding:12px 14px;margin-top:10px">' +
      '<div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap;font-size:12.5px;color:#5b6777"><span><i aria-hidden="true" style="display:inline-block;width:9px;height:9px;border-radius:50%;margin-right:6px;background:' + t[1] + '"></i>' + esc(t[0]) + '</span><span>' + jam(x.w) + ' · ' + esc(x.oleh || '-') + '</span></div>' +
      '<div style="margin-top:4px"><b>' + esc(x.n || x.k) + '</b>' + (x.jml > 1 ? ' · ' + f(x.jml) + ' varian' : x.v ? ' · ' + esc(x.v) : '') + '</div>' +
      '<div style="margin-top:4px;font-size:16px"><span style="color:#5b6777">Rp ' + f(x.lama) + '</span> → <b>Rp ' + f(x.baru) + '</b>' + (beda ? ' <span style="font-size:13px;color:#5b6777">(' + (beda > 0 ? 'naik ' : 'turun ') + Math.abs(beda) + '%)</span>' : '') + '</div>' +
      (x.hpp > 0 ? '<div style="font-size:12.5px;color:' + (rugi ? '#b3261e' : '#5b6777') + '">HPP Rp ' + f(x.hpp) + (rugi ? ', harga di bawah HPP' : ', selisih Rp ' + f(x.baru - x.hpp)) + '</div>' : '') +
      (ok ? '' : '<div style="font-size:13px;color:#b3261e;margin-top:4px">' + esc(HS[x.hasil] || x.hasil) + (x.pesan ? ': ' + esc(x.pesan) : '') + '</div>') + '</div>';
  }
  async function gambar(el, sb) {
    var B = function (s) { return '<div style="max-width:860px;margin:0 auto;padding:10px 16px 40px;color:#1c2430;font-size:14.5px;line-height:1.45">' + s + '</div>'; };
    el.innerHTML = B('Memuat…');
    var r; try { r = await sb.rpc('kp_harga_riwayat'); } catch (e) { r = { error: e }; }
    if (r.error) { el.innerHTML = B('<div style="color:#b3261e">Gagal memuat. Periksa internet lalu buka lagi menu ini.</div>'); return; }
    var L = r.data || [];
    el.innerHTML = B(L.length ? L.map(kartu).join('') : 'Belum ada harga yang diubah dari Kantor Packing atau Master Data.') ;
  }
  window.HargaToko = { gambar: gambar };
})();
