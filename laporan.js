/* =====================================================================
   LAPORAN BULANAN UNTUK KONSULTAN PAJAK (Master Data › Laporan)
   Data: rpc laporan_pajak(bulan). Unduh Excel (satu bagian per sheet) dan Cetak / Simpan PDF.
   ===================================================================== */
(function () {
  var BLN = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
  var BLS = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
  var NAMA_PF = { Shopee: 'Shopee', Tokopedia: 'Tokopedia / TikTok Shop', Lazada: 'Lazada' };
  var URUT_LOK = ['kp', 'gudang', 't3', 't0', 't1', 't2', 'prod'];
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function fmt(n) { return (Math.round((Number(n) || 0) * 100) / 100).toLocaleString('id-ID'); }
  function rp(n) { n = Math.round(Number(n) || 0); return (n < 0 ? '−Rp' : 'Rp') + Math.abs(n).toLocaleString('id-ID'); }
  function tgl(d) { var p = String(d || '').slice(0, 10).split('-'); return p.length < 3 ? '' : Number(p[2]) + ' ' + BLS[Number(p[1]) - 1] + ' ' + p[0]; }
  function namaBulan(b) { var p = String(b || '').split('-'); return (BLN[Number(p[1]) - 1] || '') + ' ' + p[0]; }
  function oleh(o) { return String(o || '').replace(/^pemilik$/i, 'manajemen Moscow Supplies'); }
  function jml(arr, f) { return (arr || []).reduce(function (t, x) { return t + (Number(f(x)) || 0); }, 0); }

  var CSS = '' +
    '.lp-top{display:flex;flex-wrap:wrap;align-items:flex-end;justify-content:space-between;gap:12px;margin:0 0 14px}' +
    '.lp-top h2{margin:0;font-size:20px;font-weight:800}.lp-top p{margin:2px 0 0;font-size:13px;color:var(--abu)}' +
    '.lp-aksi{display:flex;flex-wrap:wrap;gap:8px;align-items:center}' +
    '.lp-aksi select{height:42px;padding:0 12px;border:1px solid var(--garis);border-radius:12px;background:#fff;font-weight:700}' +
    '.lp-kp{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:12px;margin-bottom:16px}' +
    '.lp-kp div{background:#fff;border:1px solid var(--garis);border-radius:14px;padding:14px 16px}' +
    '.lp-kp span{display:block;font-size:12.5px;color:var(--abu);font-weight:600}.lp-kp b{display:block;font-size:22px;font-weight:800;margin-top:4px;font-variant-numeric:tabular-nums}' +
    '.lp-kp small{display:block;font-size:12px;color:var(--abu);margin-top:2px}' +
    '.lp-alur{border:1px solid var(--garis);border-radius:14px;padding:12px 16px;margin:0 0 16px;background:#fff}.lp-alur h4{margin:0 0 6px;font-size:15px}' +
    '.lp-alur div{display:flex;justify-content:space-between;gap:12px;padding:6px 0;border-top:1px dashed var(--garis)}.lp-alur div:first-of-type{border-top:0}' +
    '.lp-alur span small{display:block;font-size:11.5px;color:var(--abu);font-weight:400}.lp-alur b{white-space:nowrap;font-variant-numeric:tabular-nums}' +
    '.lp-alur .t{border-top:2px solid #2A9D8F;margin-top:4px;padding-top:8px}.lp-alur .t b{font-size:19px;color:#16685c}' +
    '.lp-lamp{margin:22px 0 10px;padding:12px 16px;border-radius:12px;background:#f4f6f9;border-left:4px solid #8A94A6}.lp-lamp h3{margin:0 0 2px;font-size:16px}' +
    '.lp-kp .lp-utama{border:2px solid #2A9D8F;background:#f1faf8}.lp-kp .lp-utama b{font-size:25px;color:#16685c}' +
    '.lp-status{border-radius:14px;padding:12px 16px;margin:0 0 14px;border:1px solid}.lp-status.fin{background:#eef8f1;border-color:#9fd3ae;color:#14532d}' +
    '.lp-status.blm{background:#fff7e8;border-color:#f0c98a;color:#7a4300}.lp-status b{display:block;font-size:15px}.lp-status ul{margin:6px 0 4px 18px;padding:0}.lp-status button{margin-top:6px}' +
    '@media print{.lp-status.fin button,.lp-status button{display:none}}' +
    '.lp-sec h3 .no{display:inline-flex;align-items:center;justify-content:center;width:26px;height:26px;border-radius:8px;background:var(--biruMuda);color:var(--biruTua);font-size:13px;margin-right:8px}' +
    '.lp-t{width:100%;border-collapse:collapse;font-size:13.5px}' +
    '.lp-t th{text-align:left;font-size:12px;color:var(--abu);font-weight:700;padding:8px 8px 8px 0;border-bottom:1px solid var(--garis);white-space:nowrap}' +
    '.lp-t td{padding:8px 8px 8px 0;border-bottom:1px solid var(--garis2);vertical-align:top}' +
    '.lp-t .r{text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums}' +
    '.lp-t tr.sub td{font-weight:800;background:#F7F9FB}.lp-t tr.tot td{font-weight:800;border-top:2px solid var(--tinta);border-bottom:0;font-size:14.5px}' +
    '.lp-t tr.g td{font-weight:800;color:var(--teks2);padding-top:14px}' +
    '.lp-t small{display:block;color:var(--abu);font-size:12px}' +
    '.lp-gl{overflow-x:auto}' +
    '.lp-cat{font-size:12.5px;color:var(--abu);margin:6px 0 0;line-height:1.5}' +
    '.lp-w{background:var(--kuningMuda);color:#6B4300;border-radius:10px;padding:10px 12px;font-size:13px;margin:4px 0}' +
    '.lp-sec details summary{cursor:pointer;font-weight:700;color:var(--biru);font-size:13px;padding:6px 0;list-style:none}' +
    '.lp-sec details summary::-webkit-details-marker{display:none}' +
    '.lp-akun{border:1px solid var(--garis);border-radius:12px;padding:12px 14px;margin-top:10px}' +
    '.lp-akun h4{margin:0 0 6px;font-size:15px;display:flex;justify-content:space-between;gap:8px}' +
    '.lp-print-only{display:none}' +
    '.lp-sampul{background:#fff;border:1px solid var(--garis);border-radius:16px;padding:22px 24px;margin-bottom:16px}' +
    '.lp-kop{display:flex;align-items:center;justify-content:space-between;gap:16px;padding-bottom:12px;border-bottom:3px double #1F3A5F}' +
    '.lp-kop img{height:46px;width:auto}.lp-kop .pt{text-align:right;font-size:11.5px;line-height:1.45;color:#4A5563}' +
    '.lp-kop .pt b{display:block;font-size:14px;color:#1F3A5F;letter-spacing:.02em}' +
    '.lp-jdl{text-align:center;margin:18px 0 16px}.lp-jdl h1{margin:0;font-size:21px;font-weight:800;color:#1F3A5F}' +
    '.lp-jdl p{margin:4px 0 0;font-size:12.5px;color:#4A5563}' +
    '.lp-sampul .lp-kp{grid-template-columns:repeat(4,minmax(0,1fr))}.lp-sampul .lp-kp div{border-left:4px solid var(--w,#1F3A5F);min-width:0}.lp-sampul .lp-kp b{font-size:clamp(15px,1.7vw,21px)}' +
    '@media (max-width:900px){.lp-sampul .lp-kp{grid-template-columns:repeat(2,minmax(0,1fr))}}' +
    '.lp-pie{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px}' +
    '.lp-pie>div{border:1px solid var(--garis);border-radius:12px;padding:12px 14px;break-inside:avoid}' +
    '.lp-pie h4{margin:0 0 8px;font-size:13.5px;color:#1F3A5F}' +
    '.lp-pie .isi{display:flex;align-items:center;gap:14px}.lp-pie svg{flex:0 0 132px;width:132px;height:132px}' +
    '.lp-pie ul{list-style:none;margin:0;padding:0;flex:1;min-width:0;font-size:11.5px}' +
    '.lp-pie li{display:grid;grid-template-columns:10px 1fr auto;gap:6px;align-items:baseline;padding:2px 0;border-bottom:1px dotted #E1E5EA}' +
    '.lp-pie li i{width:10px;height:10px;border-radius:2px;display:block;align-self:center}' +
    '.lp-pie li span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.lp-pie li b{font-variant-numeric:tabular-nums;font-weight:700}' +
    '.lp-pie li em{font-style:normal;color:var(--abu);font-weight:400;margin-left:4px}' +
    '.lp-pie .ket{font-size:11px;color:var(--abu);margin:6px 0 0}' +
    '.lp-rk small{display:block;font-size:11px;color:#6B7380;font-weight:400;margin-top:1px}' +
    '.lp-ttp{display:grid;grid-template-columns:1.6fr 1fr;gap:16px;margin-top:14px;align-items:end}' +
    '.lp-rk{width:100%;border-collapse:collapse;font-size:12.5px}.lp-rk td{padding:4px 6px;border-bottom:1px solid var(--garis2)}.lp-rk td:last-child{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}' +
    '.lp-rk caption{text-align:left;font-weight:800;color:#1F3A5F;font-size:13px;padding:0 0 4px}.lp-rk tr.t td{font-weight:800;border-top:2px solid #1F3A5F;border-bottom:0;background:#F3F5F8}' +
    '.lp-ttd{text-align:center;font-size:12px;color:#4A5563}.lp-ttd .gs{height:56px}.lp-ttd b{display:block;border-top:1px solid #4A5563;padding-top:4px;color:#1F3A5F}' +
    '.lp-isi{display:grid;grid-template-columns:1fr 1fr;gap:2px 24px;font-size:12px;margin-top:14px;color:#4A5563}' +
    '.lp-isi h4{grid-column:1/-1;margin:0 0 4px;font-size:13px;color:#1F3A5F}' +
    '@media (max-width:700px){.lp-pie,.lp-ttp{grid-template-columns:1fr}.lp-kop img{height:34px}.lp-isi{grid-template-columns:1fr}}' +
    '.lp-tg{width:100%;border-collapse:collapse;font-size:12.5px;font-variant-numeric:tabular-nums}' +
    '.lp-tg th,.lp-tg td{border:1px solid #DCE2EA;padding:6px 8px;text-align:right;white-space:nowrap}' +
    '.lp-tg thead th{background:#EEF2F6;color:#1F3A5F;font-size:11.5px;font-weight:700;white-space:normal;line-height:1.25;vertical-align:bottom}' +
    '.lp-tg thead tr.grp th{text-align:center;background:#1F3A5F;color:#fff;vertical-align:middle}' +
    '.lp-tg .nm{text-align:left;min-width:170px;white-space:normal}.lp-tg td.nm small{display:block;color:var(--abu);font-size:11px}' +
    '.lp-tg tbody tr:nth-child(even) td{background:#FAFBFC}' +
    '.lp-tg td.ng{color:#9A3412}.lp-tg td.gk,.lp-tg td.tp,.lp-tg td.bp{font-weight:700}.lp-tg th.tp,.lp-tg td.tp{background:#EAF5EE!important}.lp-tg th.bp,.lp-tg td.bp{background:#EEF2F6!important}' +
    '.lp-tg tr.kel td{background:#F6F8FA!important;text-align:left;font-weight:800;color:#1F3A5F;padding-top:9px}' +
    '.lp-tg tr.sub td{font-weight:800;background:#F3F5F8!important}.lp-tg tr.tot td{font-weight:800;background:#E3E9F0!important;border-top:2px solid #1F3A5F;font-size:13px}' +
    '@media (max-width:600px){.lp-t{font-size:12px}.lp-t th,.lp-t td{padding:7px 6px 7px 0}.lp-t small{font-size:11px}.lp-kp{grid-template-columns:1fr 1fr;gap:8px}.lp-kp b{font-size:17px}.lp-aksi .tbl{flex:1 1 auto}}' +
    '@media print{' +
    '  @page{size:A4;margin:12mm}@page lanskap{size:A4 landscape;margin:10mm}' +
    '  body{background:#fff!important;padding:0!important}' +
    '  #mSide,#mHead,#mBawah,.lp-aksi,.msg-atas,#mMuat{display:none!important}' +
    '  main#mIsi{padding:0!important;max-width:none!important}' +
    '  main#mIsi>section{display:none!important}main#mIsi>section#bLaporan{display:block!important}' +
    '  .cd{break-inside:auto;border:0!important;padding:0!important;margin-bottom:14px!important}' +
    '  .lp-sec{break-before:page}.lp-sec:first-of-type{break-before:auto}' +
    '  .lp-gaji{page:lanskap}.lp-tg{font-size:8.5px}.lp-tg th,.lp-tg td{padding:3px 4px}.lp-tg thead th{font-size:8px}.lp-tg .nm{min-width:0;width:16%}.lp-tg td.nm small{font-size:7.5px}.lp-tg tr.tot td{font-size:9px}' +
    '  .lp-t{font-size:10.5px}.lp-t th,.lp-t td{padding:4px 6px 4px 0}' +
    '  .lp-gl{overflow:visible}.lp-print-only{display:block}' +
    '  .lp-kp div{border:1px solid #ccc}' +
    '  *{-webkit-print-color-adjust:exact;print-color-adjust:exact}' +
    '  .lp-top,.lp-layar{display:none!important}' +
    '  .lp-sampul{border:0;padding:0;margin:0;break-after:page}.lp-sampul .lp-kp{gap:8px}.lp-sampul .lp-kp{grid-template-columns:repeat(4,minmax(0,1fr))!important}.lp-sampul .lp-kp b{font-size:14px}.lp-sampul .lp-kp small{font-size:9.5px}.lp-sampul .lp-kp div{padding:8px 10px}' +
    '  .lp-pie{gap:10px}.lp-pie svg{flex-basis:112px;width:112px;height:112px}.lp-pie .isi{gap:10px}.lp-pie ul{font-size:9.5px}.lp-pie li span{white-space:normal;line-height:1.2}.lp-pie>div{padding:10px}' +
    '  .lp-rk{font-size:10.5px}.lp-isi{font-size:10.5px}.lp-ttd{font-size:10.5px}' +
    '  .lp-sec{break-before:auto!important}.lp-sec+.lp-sec{break-before:page!important}' +
    '  .lp-sec h3{font-size:15px;color:#1F3A5F;border-bottom:2px solid #1F3A5F;padding-bottom:6px;margin:0 0 10px}' +
    '  .lp-t th{background:#EEF2F6;color:#1F3A5F;padding-left:4px}.lp-t td:first-child,.lp-t th:first-child{padding-left:4px}' +
    '  .lp-t tr.tot td{background:#F3F5F8}' +
    '}';

  var S = { data: null, bulan: '', memuat: false };

  // Posisi stok / bagi hasil: dari hitungan terbaru (bulan berjalan) atau arsip bulan itu.
  function posisi(D) {
    var st = D.stok || (D.arsip && D.arsip.stok) || null, bh = D.bh || (D.arsip && D.arsip.bh) || null;
    return { stok: st, bh: bh, dariArsip: !D.stok && !!(D.arsip && D.arsip.stok) };
  }
  function nilaiLokasi(st) {
    var out = {};
    (st && st.barang || []).forEach(function (b) {
      Object.keys(b.q || {}).forEach(function (id) {
        var q = Number(b.q[id]) || 0; if (!q) return;
        if (!out[id]) out[id] = { q: 0, v: 0, n: 0, tanpa: 0, min: 0, minQ: 0 };
        if (q < 0) { out[id].min++; out[id].minQ += q; return; }
        out[id].q += q; out[id].n++;
        if (b.hpp > 0) out[id].v += q * b.hpp; else out[id].tanpa++;
      });
    });
    return out;
  }
  function namaLok(st, id) { var l = (st && st.lokasi || []).filter(function (x) { return x.id === id; })[0]; return l ? l.n : id; }

  function danaOff(D, pf) { return (D.dana || []).filter(function (x) { return x.toko === 'Official' && x.pf === pf; })[0] || null; }
  function hitung(D) {
    var O = D.omzet, P = posisi(D);
    var off = jml(O.official, function (x) { return x.v; });
    var tk = O.toko || [], cons = tk.filter(function (x) { return /^Consignment/.test(x.toko); }), offl = tk.filter(function (x) { return x.toko === 'Toko Offline'; })[0] || { jual: 0, retur: 0, bersih: 0 };
    var consB = jml(cons, function (x) { return x.bersih; }), res = jml(O.reseller, function (x) { return /^selesai$/i.test(x.st) ? x.v : 0; }), resBelum = jml(O.reseller, function (x) { return /^selesai$/i.test(x.st) ? 0 : x.v; });
    var keluar = jml(D.keluar, function (x) { return x.total; });
    var kel = {}; (D.kelompok || []).forEach(function (k) { kel[k.kel] = k.v; });
    var moscow = P.bh ? jml(P.bh, function (t) { return t.moscow; }) : null;
    // Official: bila laporan dana cair platform sudah diupload, yang diterima Moscow = dana cair (sudah dipotong biaya platform).
    var offTerima = jml(O.official, function (x) { var d = danaOff(D, x.pf); return d ? Number(d.cair) || 0 : x.v; });
    var terima = offTerima + offl.bersih + res + (moscow == null ? 0 : moscow);
    var op = kel['Biaya operasional'] || 0, beli = kel['Pembelian barang & bahan'] || 0;
    // Gaji: dari payroll (total biaya PT). Gaji yang juga tercatat di Accounting dikeluarkan dari biaya operasional supaya tidak terhitung dua kali.
    var gajiAcc = 0; (D.keluar || []).forEach(function (a) { (a.kat || []).forEach(function (k) { if (/gaji|payroll|bonus bagi hasil kenka/i.test(k.k)) gajiAcc += Number(k.v) || 0; }); });
    if (typeof D.gajiAcc === 'number') gajiAcc = D.gajiAcc; // semua akun (termasuk Rekening PT), SQL 136
    // Potongan platform yang dicatat di akun "(belum cair)" sudah terpotong dari dana cair: jangan dihitung lagi sebagai biaya (SQL 137).
    var semuaDana = O.official.every(function (x) { return !x.v || danaOff(D, x.pf); });
    var potAcc = semuaDana && typeof D.potAcc === 'number' ? D.potAcc : 0;
    // 1 Des 2026: potongan dikeluarkan per platform yang laporan dana cairnya sudah diunggah (dulu semua-atau-tidak sama sekali,
    // dan catatan "[DC Official ...]" dari unggahan dana cair tidak dikenali, sehingga potongan terhitung dua kali di Profit bersih).
    if (D.rinci) {
      var R0 = rinci(D), pfAkun = function (a) { return /shopee/i.test(a) ? 'Shopee' : /tokopedia|tiktok/i.test(a) ? 'Tokopedia' : /lazada/i.test(a) ? 'Lazada' : ''; };
      if (R0.ada) potAcc = jml((R0.potL || []).filter(function (x) { var pf = pfAkun(x.akun); return pf && danaOff(D, pf); }), function (x) { return x.v; });
    }
    var G = ringkasGaji(D.gaji || []), gaji = G.n ? G.biaya : gajiAcc, opTanpa = op - gajiAcc - potAcc;
    return { off: off, offTerima: offTerima, cons: cons, consB: consB, offl: offl, res: res, omzet: off + consB + offl.bersih + res + resBelum, keluar: keluar, kel: kel,
      moscow: moscow, terima: terima, resBelum: resBelum, op: opTanpa, gaji: gaji, gajiAcc: gajiAcc, potAcc: potAcc, G: G, beli: beli,
      bersihOp: terima - opTanpa - gaji, bersihSemua: terima - opTanpa - gaji - beli, P: P };
  }

  function tabel(kepala, baris, kanan) {
    kanan = kanan || [];
    return '<div class="lp-gl"><table class="lp-t"><thead><tr>' + kepala.map(function (h, i) { return '<th' + (kanan.indexOf(i) >= 0 ? ' class="r"' : '') + '>' + esc(h) + '</th>'; }).join('') + '</tr></thead><tbody>' +
      baris.join('') + '</tbody></table></div>';
  }
  function tr(sel, kanan, kelas) {
    return '<tr' + (kelas ? ' class="' + kelas + '"' : '') + '>' + sel.map(function (s, i) { return '<td' + (kanan.indexOf(i) >= 0 ? ' class="r"' : '') + '>' + s + '</td>'; }).join('') + '</tr>';
  }

  function bagian1(D, H) {
    var O = D.omzet, b = [], K = [2, 3, 4];
    b.push(tr(['<b>Official (marketplace)</b>', '', '', '', rp(H.off)], [4], 'g'));
    O.official.forEach(function (x) { b.push(tr([esc(NAMA_PF[x.pf]) + '<small>' + (x.akhir ? 'data file pesanan s/d ' + tgl(x.akhir) : 'belum ada file pesanan') + '</small>', fmt(x.psn) + ' pesanan', fmt(x.pcs), x.ret ? rp(-x.ret) : '–', rp(x.v)], [2, 3, 4])); });
    b.push(tr(['<b>Consignment</b>', '', '', '', rp(H.consB)], [4], 'g'));
    H.cons.forEach(function (x) { b.push(tr([esc(x.toko.replace('Consignment ', '')) + '<small>penjualan dilaporkan staf' + (x.akhir ? ', terakhir ' + tgl(x.akhir) : '') + '</small>', rp(x.jual), fmt(x.pcs), x.retur ? rp(-x.retur) : '–', rp(x.bersih)], [1, 2, 3, 4])); });
    b.push(tr(['<b>Toko Offline</b>', rp(H.offl.jual), fmt(H.offl.pcs), H.offl.retur ? rp(-H.offl.retur) : '–', rp(H.offl.bersih)], [1, 2, 3, 4], 'g'));
    b.push(tr(['<b>Reseller</b><small>penjualan bulan ini; masuk penerimaan setelah order berstatus Selesai (sudah ditransfer)' + (H.resBelum ? '. Belum dibayar: ' + rp(H.resBelum) : '') + '</small>', fmt(O.reseller.length) + ' transaksi', fmt(jml(O.reseller, function (x) { return x.pcs; })), '–', rp(H.res + H.resBelum)], [1, 2, 3, 4], 'g'));
    O.reseller.forEach(function (x) { b.push(tr(['<small style="color:var(--teks2)">' + esc(x.no) + ' · ' + tgl(x.t) + ' · ' + esc(x.pel) + ' · ' + esc(x.st) + '</small>', '', (x.pcs ? fmt(x.pcs) : '–'), '', rp(x.v)], [2, 4])); });
    b.push(tr(['TOTAL OMZET', '', '', '', rp(H.omzet)], [4], 'tot'));
    return '<div class="cd lp-sec" id="lp1"><h3><span class="no">2</span>Omzet</h3>' +
      tabel(['Saluran', 'Penjualan / pesanan', 'Pcs', 'Retur', 'Omzet bersih'], b, [1, 2, 3, 4]) +
      '<p class="lp-cat">Official = file ekspor pesanan marketplace (tanpa pesanan batal / belum bayar, dikurangi retur). Consignment & Toko Offline = penjualan yang dilaporkan staf, dikurangi barang retur. Reseller = order berstatus Dikirim / Selesai, ditambah penjualan beli putus tanpa order yang uangnya sudah dicatat di accounting (nomor TR). Order baru masuk penerimaan (bagian 3) setelah berstatus Selesai, yaitu sudah ditransfer reseller.</p></div>';
  }

  function bagian2(D, H) {
    var h = '<div class="cd lp-sec" id="lp2"><h3><span class="no">9</span>Pengeluaran harian per sumber dana</h3>' +
      '<p class="lp-cat">Bagian ini hanya rekening belanja harian (Rekening Belanja, ShopeePay, Kas Tunai) beserta top up masuknya. Rincian biaya dari SEMUA rekening (termasuk Rekening PT dan saldo marketplace) ada di bagian 5.</p>';
    var ring = D.keluar.map(function (a) { return tr([esc(a.akun), fmt(a.list.length) + ' transaksi', rp(jml(a.topup, function (x) { return x.v; })), rp(a.total)], [1, 2, 3]); });
    ring.push(tr(['TOTAL', '', rp(jml(D.keluar, function (a) { return jml(a.topup, function (x) { return x.v; }); })), rp(H.keluar)], [2, 3], 'tot'));
    h += tabel(['Sumber dana', 'Jumlah', 'Top up masuk', 'Uang keluar'], ring, [1, 2, 3]);
    D.keluar.forEach(function (a) {
      h += '<div class="lp-akun"><h4><span>' + esc(a.akun) + '</span><span>' + rp(a.total) + '</span></h4>';
      if (!a.list.length && !a.topup.length) { h += '<div class="ksg">Tidak ada uang keluar atau top up bulan ini.</div></div>'; return; }
      if (a.kat.length) h += tabel(['Kategori', 'Transaksi', 'Nominal'], a.kat.map(function (k) { return tr([esc(k.k), fmt(k.n), rp(k.v)], [1, 2]); }), [1, 2]);
      if (a.topup.length) h += '<p class="lp-cat" style="font-weight:700;color:var(--teks2)">Riwayat top up ke ' + esc(a.akun) + '</p>' +
        tabel(['Tanggal', 'No', 'Dari akun', 'Keterangan', 'Nominal'], a.topup.map(function (t) { return tr([tgl(t.t), esc(t.no), esc(t.dari), esc(t.ket || '-'), rp(t.v)], [4]); }), [4]);
      if (a.pindah.length) h += '<p class="lp-cat" style="font-weight:700;color:var(--teks2)">Pindah dana dari ' + esc(a.akun) + ' (bukan pengeluaran)</p>' +
        tabel(['Tanggal', 'No', 'Ke akun', 'Keterangan', 'Nominal'], a.pindah.map(function (t) { return tr([tgl(t.t), esc(t.no), esc(t.ke), esc(t.ket || '-'), rp(t.v)], [4]); }), [4]);
      if (a.list.length) h += '<details class="lp-rinci"><summary>Rincian ' + fmt(a.list.length) + ' transaksi ›</summary>' +
        tabel(['Tanggal', 'No', 'Kategori', 'Keterangan', 'Dicatat oleh', 'Nominal'], a.list.map(function (t) { return tr([tgl(t.t), esc(t.no), esc(t.k || '-'), esc(t.ket || '-'), esc(oleh(t.o) || '-'), rp(t.v)], [5]); }), [5]) + '</details>';
      h += '</div>';
    });
    return h + '</div>';
  }

  function nGaji(x, k) { return Number(x[k]) || 0; }
  function kotor(x) { return nGaji(x, 'gaji_pokok') + nGaji(x, 'uang_makan') + nGaji(x, 'lembur') + nGaji(x, 'bonus') - nGaji(x, 'telat'); }
  function biayaPT(x) { return kotor(x) + nGaji(x, 'bpjs_ditanggung_pt'); }
  function ringkasGaji(L) {
    var t = { n: L.length, pokok: 0, makan: 0, lembur: 0, bonus: 0, telat: 0, kotor: 0, bpjsK: 0, kasbon: 0, thp: 0, bpjsPT: 0, biaya: 0 };
    L.forEach(function (x) {
      t.pokok += nGaji(x, 'gaji_pokok'); t.makan += nGaji(x, 'uang_makan'); t.lembur += nGaji(x, 'lembur'); t.bonus += nGaji(x, 'bonus'); t.telat += nGaji(x, 'telat');
      t.kotor += kotor(x); t.bpjsK += nGaji(x, 'bpjs_karyawan'); t.kasbon += nGaji(x, 'kasbon'); t.thp += nGaji(x, 'thp'); t.bpjsPT += nGaji(x, 'bpjs_ditanggung_pt'); t.biaya += biayaPT(x);
    });
    return t;
  }
  var KOL_GAJI = ['Nama', 'Divisi', 'Gaji pokok', 'Uang makan', 'Lembur', 'Bonus', 'Potongan telat', 'Gaji kotor', 'BPJS karyawan', 'Kasbon', 'THP ditransfer', 'BPJS ditanggung PT', 'Total biaya PT'];
  function barisGaji(x) {
    return [x.nama, x.divisi || '', nGaji(x, 'gaji_pokok'), nGaji(x, 'uang_makan'), nGaji(x, 'lembur'), nGaji(x, 'bonus'), -nGaji(x, 'telat'), kotor(x),
      -nGaji(x, 'bpjs_karyawan'), -nGaji(x, 'kasbon'), nGaji(x, 'thp'), nGaji(x, 'bpjs_ditanggung_pt'), biayaPT(x)];
  }
  function barisTotal(nama, t) { return [nama, '', t.pokok, t.makan, t.lembur, t.bonus, -t.telat, t.kotor, -t.bpjsK, -t.kasbon, t.thp, t.bpjsPT, t.biaya]; }
  function kelompokGaji(L) {
    var urut = [], G = {};
    L.forEach(function (x) { var k = x.kelompok || 'Karyawan'; if (!G[k]) { G[k] = []; urut.push(k); } G[k].push(x); });
    urut.sort(function (a, b) { return (a === 'Direksi' ? 0 : 1) - (b === 'Direksi' ? 0 : 1) || a.localeCompare(b); });
    return urut.map(function (k) { return { k: k, L: G[k].sort(function (a, b) { return String(a.nama).localeCompare(String(b.nama)); }) }; });
  }
  function bagianGaji(D, H) {
    var L = D.gaji || [], t = H.G, h = '<div class="cd lp-sec lp-gaji" id="lp3"><h3><span class="no">4</span>Gaji &amp; payroll</h3>';
    if (!L.length) {
      return h + '<div class="lp-w">Payroll ' + esc(namaBulan(D.bulan)) + ' belum diisi di form Payroll, jadi biaya gaji bulan ini belum masuk laporan.' +
        (H.gajiAcc ? ' Sementara dipakai gaji yang tercatat di Accounting: ' + rp(H.gajiAcc) + '.' : '') + '</div></div>';
    }
    h += '<div class="lp-kp"><div><span>Jumlah penerima gaji</span><b>' + fmt(t.n) + ' orang</b></div><div><span>Gaji kotor</span><b>' + rp(t.kotor) + '</b><small>setelah potongan telat</small></div>' +
      '<div><span>THP ditransfer</span><b>' + rp(t.thp) + '</b><small>setelah BPJS karyawan &amp; kasbon</small></div><div><span>Total biaya PT</span><b>' + rp(t.biaya) + '</b><small>gaji kotor + BPJS ditanggung PT</small></div></div>';
    // Tabel gaji: angka tanpa "Rp" (satuan di judul), kolom dikelompokkan, nama + divisi dalam satu sel, garis sel jelas.
    var nf = function (v) { v = Math.round(Number(v) || 0); return v ? (v < 0 ? '−' : '') + Math.abs(v).toLocaleString('id-ID') : '–'; };
    var KLS = ['', '', '', '', '', '', 'ng', 'gk', 'ng', 'ng', 'tp', '', 'bp'];
    var baris = function (r, kelas, judul) {
      return '<tr' + (kelas ? ' class="' + kelas + '"' : '') + '><td class="nm">' + (judul ? '<b>' + esc(r[0]) + '</b>' : esc(r[0]) + (r[1] ? '<small>' + esc(r[1]) + '</small>' : '')) + '</td>' +
        r.slice(2).map(function (v, i) { return '<td class="' + (KLS[i + 2] || '') + '">' + nf(v) + '</td>'; }).join('') + '</tr>';
    };
    var KG = kelompokGaji(L), b = '';
    KG.forEach(function (g) {
      if (KG.length > 1) b += '<tr class="kel"><td colspan="12">' + esc(g.k) + ' · ' + g.L.length + ' orang</td></tr>';
      g.L.forEach(function (x) { b += baris(barisGaji(x)); });
      if (KG.length > 1) b += baris(barisTotal('Subtotal ' + g.k, ringkasGaji(g.L)), 'sub', true);
    });
    b += baris(barisTotal('TOTAL', t), 'tot', true);
    h += '<div class="lp-gl"><table class="lp-tg"><thead>' +
      '<tr class="grp"><th rowspan="2" class="nm">Nama / divisi</th><th colspan="6">Pendapatan</th><th colspan="2">Potongan karyawan</th><th rowspan="2" class="tp">THP ditransfer</th><th colspan="2">Biaya PT</th></tr>' +
      '<tr><th>Gaji pokok</th><th>Uang makan</th><th>Lembur</th><th>Bonus</th><th>Potongan telat</th><th class="gk">Gaji kotor</th><th>BPJS karyawan</th><th>Kasbon</th><th>BPJS ditanggung PT</th><th class="bp">Total biaya PT</th></tr>' +
      '</thead><tbody>' + b + '</tbody></table></div><p class="lp-cat" style="margin-top:4px">Semua angka dalam Rupiah.</p>';
    h += '<p class="lp-cat">Gaji kotor = gaji pokok + uang makan + lembur + bonus − potongan telat. THP = gaji kotor − BPJS karyawan − kasbon (kasbon adalah pinjaman yang dibayar lewat potongan gaji, bukan biaya). ' +
      'Total biaya PT = gaji kotor + BPJS ditanggung PT; angka ini yang mengurangi penerimaan bersih di bagian 3. Sumber: form Payroll, periode ' + esc(namaBulan(D.bulan)) + '.</p>';
    if (H.gajiAcc) h += '<p class="lp-cat">Gaji yang juga tercatat di Accounting (' + rp(H.gajiAcc) + ') tidak dihitung lagi di biaya operasional supaya tidak dobel.</p>';
    return h + '</div>';
  }

  function bagian3(D) {
    var P = D.pakai, bh = P.bahan || [], km = P.kemasan || [];
    var vb = jml(bh, function (x) { return x.v; }), vk = jml(km, function (x) { return x.v; });
    var tb = bh.filter(function (x) { return !(x.h > 0); }).length, tk = km.filter(function (x) { return !(x.h > 0); }).length;
    var h = '<div class="cd lp-sec" id="lp4"><h3><span class="no">10</span>Pemakaian bahan baku, botol, stiker & packaging</h3>';
    h += tabel(['Kelompok', 'Item dipakai', 'Item berharga', 'Nilai pemakaian (yang berharga)', 'Pembelian bulan ini'], [
      tr(['Bahan baku', fmt(bh.length), fmt(bh.length - tb), rp(vb), rp(P.beli['Pembelian bahan baku'] || 0)], [1, 2, 3, 4]),
      tr(['Botol, stiker & packaging', fmt(km.length), fmt(km.length - tk), rp(vk), rp(P.beli['Botol, stiker & kemasan'] || 0)], [1, 2, 3, 4]),
      tr(['TOTAL', '', '', rp(vb + vk), rp((P.beli['Pembelian bahan baku'] || 0) + (P.beli['Botol, stiker & kemasan'] || 0))], [3, 4], 'tot')], [1, 2, 3, 4]);
    if (tb || tk) h += '<div class="lp-w">' + (tb ? fmt(tb) + ' bahan baku' : '') + (tb && tk ? ' dan ' : '') + (tk ? fmt(tk) + ' botol / stiker / packaging' : '') +
      ' belum punya harga beli di sistem, jadi nilai pemakaiannya belum terhitung. Harga diambil dari catatan pembelian terakhir yang ada nominalnya (form staf bahan baku: Beli bahan; form staf produksi: Barang masuk dengan harga). Sebagai pembanding, kolom "Pembelian bulan ini" adalah uang keluar di Accounting untuk kategori itu.</div>';
    h += '<details class="lp-rinci"><summary>Rincian bahan baku (' + fmt(bh.length) + ') ›</summary>' +
      tabel(['Kode', 'Bahan', 'Dipakai', 'Satuan', 'Harga satuan', 'Nilai'], bh.map(function (x) { return tr([esc(x.k), esc(x.n), fmt(x.q), esc(x.s || ''), x.h > 0 ? rp(x.h) : '<span style="color:var(--kuning)">belum ada</span>', x.v ? rp(x.v) : '–'], [2, 4, 5]); }), [2, 4, 5]) + '</details>';
    h += '<details class="lp-rinci"><summary>Rincian botol, stiker & packaging (' + fmt(km.length) + ') ›</summary>' +
      tabel(['Barang', 'Jenis', 'Dipakai', 'Rusak', 'Harga satuan', 'Nilai'], km.map(function (x) { return tr([esc(x.n), esc(x.j || ''), fmt(x.q), fmt(x.rusak), x.h > 0 ? rp(x.h) : '<span style="color:var(--kuning)">belum ada</span>', x.v ? rp(x.v) : '–'], [2, 3, 4, 5]); }), [2, 3, 4, 5]) + '</details>';
    return h + '</div>';
  }

  function bagian4(D, H) {
    var st = H.P.stok, h = '<div class="cd lp-sec" id="lp5"><h3><span class="no">7</span>Sisa stok produk & produk yang bertambah</h3>';
    if (!st) h += '<div class="lp-w">Posisi stok ' + esc(namaBulan(D.bulan)) + ' tidak tersedia: bulan ini sudah lewat dan arsip posisi akhir bulannya belum dibuat. Mulai bulan ini, tekan "Arsipkan posisi akhir bulan" pada tanggal terakhir bulan.</div>';
    else {
      var B = st.barang.filter(function (b) { return b.tot > 0; }).sort(function (a, b) { return String(a.kat).localeCompare(String(b.kat)) || String(a.n).localeCompare(String(b.n)); });
      var tq = jml(B, function (b) { return b.tot; }), tv = jml(B, function (b) { return b.hpp > 0 ? b.tot * b.hpp : 0; });
      h += '<p class="lp-cat">Posisi stok ' + (H.P.dariArsip ? 'arsip akhir bulan, ' : 'saat ini, ') + 'diperbarui ' + esc(st.diperbarui) + '. Nilai = qty × HPP.</p>';
      h += tabel(['Ringkasan', 'Jenis produk', 'Total pcs', 'Nilai (HPP)'], [tr(['Semua lokasi', fmt(B.length), fmt(tq), rp(tv)], [1, 2, 3], 'tot')], [1, 2, 3]);
      h += '<details class="lp-rinci"><summary>Daftar sisa stok per produk (' + fmt(B.length) + ') ›</summary>' +
        tabel(['Kode', 'Produk', 'Kategori', 'Sisa', 'HPP', 'Nilai'], B.map(function (b) { return tr([esc(b.k), esc(b.n), esc(b.kat || ''), fmt(b.tot), b.hpp > 0 ? rp(b.hpp) : '–', b.hpp > 0 ? rp(b.tot * b.hpp) : '–'], [3, 4, 5]); }), [3, 4, 5]) + '</details>';
    }
    var T = D.tambah || [];
    h += '<p class="lp-cat" style="font-weight:800;color:var(--teks2);font-size:14px;margin-top:14px">Produk yang bertambah di ' + esc(namaBulan(D.bulan)) + ' (' + fmt(T.length) + ')</p>';
    h += T.length ? tabel(['Tanggal', 'Kode', 'Produk', 'Qty', 'Sumber', 'Keterangan'], T.map(function (x) { return tr([tgl(x.t), esc(x.k), esc(x.n), fmt(x.q), esc(x.sumber), esc(x.ket)], [3]); }), [3])
      : '<div class="ksg">Tidak ada produk masuk dari produksi atau PO di bulan ini.</div>';
    h += '<p class="lp-cat">Hasil produksi = laporan staf produksi. Pembelian = barang PO yang diterima gudang; keterangan menunjukkan apakah dibelanjakan bulan ini atau berasal dari PO bulan sebelumnya.</p>';
    return h + '</div>';
  }

  function bagian5(D, H) {
    var b = [], bh = H.P.bh;
    var belumDana = D.omzet.official.filter(function (x) { return x.v && !danaOff(D, x.pf); }).map(function (x) { return NAMA_PF[x.pf]; });
    b.push(tr(['<b>Official (marketplace)</b><small>' + (belumDana.length ? 'laporan dana cair belum diupload: ' + esc(belumDana.join(', ')) + ' (dihitung tanpa potongan platform)' : 'diterima = dana cair dari laporan platform (sudah dipotong biaya platform, refund & penyesuaian)') + '</small>',
      rp(H.off), H.offTerima !== H.off ? rp(H.offTerima - H.off) : '–', rp(H.offTerima)], [1, 2, 3], 'g'));
    D.omzet.official.forEach(function (x) {
      var d = danaOff(D, x.pf);
      b.push(tr([esc(NAMA_PF[x.pf]) + (d ? '<small>biaya platform ' + rp(d.biaya) + ' · dana cair ' + rp(d.cair) + ' (' + fmt(d.psn) + ' pesanan)</small>' : '<small>laporan dana cair belum diupload</small>'),
        rp(x.v), d ? rp((Number(d.cair) || 0) - x.v) : '–', rp(d ? d.cair : x.v)], [1, 2, 3]));
    });
    b.push(tr(['<b>Consignment (setoran ke Moscow)</b><small>penjualan − potongan platform − bagian profit toko</small>', '', '', H.moscow == null ? 'belum tersedia' : rp(H.moscow)], [1, 2, 3], 'g'));
    if (bh) bh.forEach(function (t) {
      b.push(tr([esc(t.toko.replace('Consignment ', '')) + '<small>setoran ke Moscow = modal HPP ' + rp(t.hpp || 0) + ' + biaya yang ditalangi Moscow ' + rp(jml(t.biaya, function (x) { return x.nom; })) + ' + bagian profit Moscow ' + (100 - (t.persen || 0)) + '% ' + rp(t.moscowBagian || 0) + '</small>',
        rp(t.penjualan || t.omzet || 0), t.potongan ? rp(-t.potongan) : '–', rp(t.moscow || 0)], [1, 2, 3]));
    });
    else b.push(tr(['<small>Hitungan bagi hasil bulan ini tidak tersedia (bulan sudah lewat tanpa arsip).</small>', '', '', ''], []));
    b.push(tr(['<b>Toko Offline</b>', rp(H.offl.bersih), '–', rp(H.offl.bersih)], [1, 2, 3], 'g'));
    b.push(tr(['<b>Reseller (dibayar)</b>' + (H.resBelum ? '<small>belum ditransfer reseller, tidak dihitung: ' + rp(H.resBelum) + '</small>' : ''), rp(H.res), '–', rp(H.res)], [1, 2, 3], 'g'));
    b.push(tr(['TOTAL PENERIMAAN', '', '', rp(H.terima)], [3], 'tot'));
    b.push(tr(['− Biaya operasional lain (rincian di bagian 5)' + (H.gajiAcc || H.potAcc ? '<small>tanpa ' + [H.gajiAcc ? 'gaji yang tercatat di Accounting' : '', H.potAcc ? 'potongan platform ' + rp(H.potAcc) + ' (sudah terpotong dari dana cair)' : ''].filter(Boolean).join(' dan ') + '</small>' : ''), '', '', rp(-H.op)], [3]));
    b.push(tr(['− Gaji &amp; payroll<small>' + (H.G.n ? 'total biaya PT, ' + fmt(H.G.n) + ' orang (bagian 4)' : H.gajiAcc ? 'dari Accounting (payroll bulan ini belum diisi)' : 'payroll bulan ini belum diisi') + '</small>', '', '', H.gaji ? rp(-H.gaji) : '–'], [3]));
    b.push(tr(['PENERIMAAN BERSIH setelah biaya operasional &amp; gaji', '', '', rp(H.bersihOp)], [3], 'tot'));
    b.push(tr(['− Pembelian barang & bahan', '', '', rp(-H.beli)], [3]));
    b.push(tr(['Setelah biaya operasional, gaji &amp; pembelian', '', '', rp(H.bersihSemua)], [3], 'sub'));
    var kel = kelompokBersih(D).map(function (k) { return tr([esc(k.kel) + '<small>' + esc((k.det || []).join(', ')) + '</small>', rp(k.v)], [1]); });
    var dn = (D.dana || []).length ? tabel(['Toko', 'Platform', 'Pendapatan', 'Biaya platform', 'Dana cair', 'Pesanan'], D.dana.map(function (x) { return tr([esc(x.toko), esc(NAMA_PF[x.pf] || x.pf), rp(x.pend), rp(x.biaya), rp(x.cair), fmt(x.psn)], [2, 3, 4, 5]); }), [2, 3, 4, 5])
      : '<div class="ksg">Belum ada laporan dana cair yang diupload untuk bulan ini.</div>';
    return '<div class="cd lp-sec" id="lp6"><h3><span class="no">3</span>Penerimaan bersih</h3>' +
      tabel(['Sumber', 'Penjualan', 'Potongan platform', 'Diterima Moscow'], b, [1, 2, 3]) +
      '<p class="lp-cat" style="font-weight:800;color:var(--teks2);font-size:14px;margin-top:14px">Pengeluaran Moscow per kelompok (semua akun)</p>' + tabel(['Kelompok', 'Nominal'], kel, [1]) +
      '<p class="lp-cat">Pembelian aset / peralatan ada di kelompok "Di luar laba rugi" dan tidak mengurangi penerimaan bersih.</p>' +
      '<p class="lp-cat" style="font-weight:800;color:var(--teks2);font-size:14px;margin-top:14px">Laporan dana cair marketplace (Official & consignment)</p>' + dn + '</div>';
  }

  // 8. Bagi hasil produk Kenka (Mike / Junior) - dibayar dari Rekening PT, kategori "Bonus bagi hasil Kenka" (biaya operasional).
  function bagianKenka(D) {
    var h = '<div class="cd lp-sec" id="lp8"><h3><span class="no">8</span>Bagi hasil produk Kenka</h3>';
    var T = D.kenka && D.kenka.terbit;
    if (!T) return h + '<div class="ksg">Invoice bagi hasil produk Kenka ' + esc(namaBulan(D.bulan)) + ' belum terbit (menu Penjualan › Bagi hasil Kenka).</div></div>';
    var X = T.data || {}, S = X.saluran || [], tot = X.tot || {};
    var b = S.map(function (x) { return tr([esc(x.n), fmt(x.q), rp(x.v), rp(x.h), rp((x.pot || 0) + (x.bt || 0) + (x.ik || 0)), rp(x.m), rp(x.mk), rp(x.jn)], [1, 2, 3, 4, 5, 6, 7]); });
    b.push(tr(['TOTAL', fmt(tot.q), rp(tot.v), rp(tot.h), rp((tot.pot || 0) + (tot.bt || 0) + (tot.ik || 0)), rp(tot.m), rp(T.total_mike), rp(T.total_junior)], [1, 2, 3, 4, 5, 6, 7], 'tot'));
    return h + '<p class="lp-cat">Invoice ' + esc(T.no) + ' · dibayar dari Rekening PT tanggal ' + esc(tgl(T.tanggal)) + ' (' + esc([T.tr_mike, T.tr_junior].filter(Boolean).join(', ')) + '), kategori "Bonus bagi hasil Kenka", biaya operasional.</p>' +
      tabel(['Saluran', 'Pcs', 'Penjualan', 'HPP', 'Potongan & bagian toko', 'Margin', 'Mike', 'Junior'], b, [1, 2, 3, 4, 5, 6, 7]) +
      '<p class="lp-cat">Margin = penjualan − HPP − potongan platform masing-masing saluran − bagian toko consignment. Skema: produk Kenka Mike 30% / Junior 70%, Kenka Sole Sauce 50% / 50%.' + (tot.ik ? ' Kolom potongan sudah termasuk iklan Kenka ' + rp(tot.ik) + '.' : '') + '</p></div>';
  }

  function bagian6(D, H) {
    var st = H.P.stok, h = '<div class="cd lp-sec" id="lp7"><h3><span class="no">11</span>Aset barang per lokasi</h3>';
    if (!st) return h + '<div class="lp-w">Posisi stok per lokasi tidak tersedia untuk ' + esc(namaBulan(D.bulan)) + ' (arsip akhir bulan belum dibuat).</div></div>';
    var N = nilaiLokasi(st), ids = URUT_LOK.filter(function (id) { return N[id]; }).concat(Object.keys(N).filter(function (id) { return URUT_LOK.indexOf(id) < 0; }));
    var ring = ids.map(function (id) { var x = N[id]; return tr([esc(namaLok(st, id)) + (id === 'kp' ? '<small>stok online / marketplace</small>' : ''), fmt(x.n), fmt(x.q), rp(x.v) + (x.tanpa ? '<small>' + x.tanpa + ' produk tanpa HPP</small>' : '')], [1, 2, 3]); });
    ring.push(tr(['TOTAL', '', fmt(jml(ids, function (id) { return N[id].q; })), rp(jml(ids, function (id) { return N[id].v; }))], [2, 3], 'tot'));
    h += '<p class="lp-cat">Posisi ' + (H.P.dariArsip ? 'arsip akhir bulan' : 'saat ini') + ', diperbarui ' + esc(st.diperbarui) + '. Nilai = qty × HPP.</p>' +
      tabel(['Lokasi', 'Jenis produk', 'Pcs', 'Nilai aset (HPP)'], ring, [1, 2, 3]);
    var mins = ids.filter(function (id) { return N[id].min; });
    if (mins.length) h += '<div class="lp-w">' + mins.map(function (id) { return esc(namaLok(st, id)) + ': ' + fmt(N[id].min) + ' produk stoknya minus (total ' + fmt(N[id].minQ) + ' pcs)'; }).join('; ') +
      '. Stok minus tidak dihitung sebagai aset. Biasanya terjadi karena penjualan sudah tercatat tetapi kiriman barang ke lokasi itu belum dicatat; perlu dicek sebelum laporan diserahkan.</div>';
    ids.forEach(function (id) {
      var B = st.barang.filter(function (b) { return Number(b.q && b.q[id]) > 0; }).sort(function (a, b) { return String(a.n).localeCompare(String(b.n)); });
      h += '<details class="lp-rinci"><summary>' + esc(namaLok(st, id)) + ': ' + fmt(B.length) + ' produk · ' + rp(N[id].v) + ' ›</summary>' +
        tabel(['Kode', 'Produk', 'Qty', 'HPP', 'Nilai'], B.map(function (b) { var q = Number(b.q[id]); return tr([esc(b.k), esc(b.n), fmt(q), b.hpp > 0 ? rp(b.hpp) : '–', b.hpp > 0 ? rp(q * b.hpp) : '–'], [2, 3, 4]); }), [2, 3, 4]) + '</details>';
    });
    return h + '</div>';
  }

  // ======================= 9. Rincian biaya per kategori & 10. Saldo rekening / piutang (SQL 174, akun.js) =======================
  var RE_POT = /^(Biaya marketplace |Iklan TikTok Ads \(GMV Pay\)|PPh 22 dipotong (TikTok|Shopee)|Ongkir ditanggung penjual |Komisi affiliate Shopee|Isi saldo iklan otomatis Shopee|Biaya pengiriman ditanggung penjual )/i;
  var RE_GAJI = /gaji|payroll|bonus bagi hasil kenka/i;
  // 1 Des 2026: setoran iuran BPJS (TK / kesehatan) juga sudah termasuk di biaya payroll (gaji kotor sudah memuat bagian karyawan
  // yang dipotong, ditambah BPJS ditanggung PT), jadi tidak dihitung lagi sebagai biaya operasional.
  function gajiPayroll(x) { return RE_GAJI.test(x.kat) && (/kenka/i.test(x.kat) || /payroll|bagi hasil|\bBPJS\b/i.test(x.ket || '')); }
  var KEL_URUT = ['Biaya operasional', 'Pembelian barang & bahan', 'Di luar laba rugi'];
  function rinci(D) {
    if (D._rinci) return D._rinci;
    var T = (D.rinci && D.rinci.trx) || [], sesuai = function (x) { return /^Penyesuaian saldo/i.test(x.kat); };
    var keluar = T.filter(function (x) { return x.j === 'Keluar' && !sesuai(x); });
    var grup = KEL_URUT.concat(keluar.map(function (x) { return x.kel || 'Lainnya'; }).filter(function (k, i, a) { return KEL_URUT.indexOf(k) < 0 && a.indexOf(k) === i; })).map(function (kel) {
      var L = keluar.filter(function (x) { return (x.kel || 'Lainnya') === kel; }), K = {}, urut = [];
      L.forEach(function (x) { var k = x.kat || '(tanpa kategori)'; if (!K[k]) { K[k] = { k: k, n: 0, v: 0, L: [] }; urut.push(K[k]); } K[k].n++; K[k].v += Number(x.v) || 0; K[k].L.push(x); });
      urut.sort(function (a, b) { return b.v - a.v; });
      return { kel: kel, kat: urut, v: jml(L, function (x) { return x.v; }), n: L.length };
    }).filter(function (g) { return g.n; });
    var op = keluar.filter(function (x) { return x.kel === 'Biaya operasional'; });
    // hanya gaji payroll & bonus bagi hasil Kenka yang diganti angka Payroll; upah harian (DW) di luar payroll tetap biaya operasional
    var gaji = op.filter(function (x) { return gajiPayroll(x); });
    // 1 Des 2026: catatan dari unggahan dana cair Official ("... [DC Official Shopee 2026-11]") juga potongan platform; dulu lolos dari RE_POT
    // sehingga terhitung dua kali (sudah ada di potongan platform = penjualan - dana cair).
    var pot = op.filter(function (x) { return !gajiPayroll(x) && /\(belum cair\)/i.test(x.akun) && (RE_POT.test(x.ket) || /\[DC Official /.test(x.ket || '')); });
    D._rinci = {
      grup: grup, ada: T.length > 0,
      op: jml(op, function (x) { return x.v; }), gaji: jml(gaji, function (x) { return x.v; }), pot: jml(pot, function (x) { return x.v; }), potL: pot,
      lain: op.filter(function (x) { return gaji.indexOf(x) < 0 && pot.indexOf(x) < 0; }).sort(function (a, b) { return a.kat.localeCompare(b.kat) || String(a.t).localeCompare(String(b.t)); }),
      pajak: keluar.filter(function (x) { return /^Pajak/i.test(x.kat) && /\(belum cair\)/i.test(x.akun); }),
      masuk: T.filter(function (x) { return x.j === 'Masuk' && !sesuai(x); }),
      sesuai: T.filter(sesuai)
    };
    return D._rinci;
  }
  // Kelompok pengeluaran tanpa penyesuaian saldo bank (penyesuaian bukan uang keluar).
  function kelompokBersih(D) {
    var sesuai = jml(rinci(D).sesuai.filter(function (x) { return x.j === 'Keluar'; }), function (x) { return x.v; });
    return (D.kelompok || []).map(function (k) {
      if (k.kel !== 'Di luar laba rugi' || !sesuai) return k;
      return { kel: k.kel, v: k.v - sesuai, det: (k.det || []).filter(function (d) { return !/^Penyesuaian saldo/i.test(d); }) };
    }).filter(function (k) { return Math.round(k.v); });
  }
  function saldoBersih(D) {
    var S2 = rinci(D).sesuai;
    return ((D.saldo && D.saldo.akun) || []).map(function (a) {
      var pm = jml(S2.filter(function (x) { return x.akun === a.n && x.j === 'Masuk'; }), function (x) { return x.v; });
      var pk = jml(S2.filter(function (x) { return x.akun === a.n && x.j === 'Keluar'; }), function (x) { return x.v; });
      return { n: a.n, j: a.j, awal: a.awal, sesuai: pm - pk, masuk: a.masuk - pm, keluar: a.keluar - pk, pindah: a.pindah, akhir: a.akhir };
    });
  }
  function bagianRinci(D) {
    var G9 = ringkasGaji(D.gaji || []);
    var R = rinci(D), h = '<div class="cd lp-sec" id="lp9"><h3><span class="no">5</span>Rincian biaya per kategori (semua rekening)</h3>';
    if (!R.ada) return h + '<div class="ksg">Rincian transaksi bulan ini belum bisa dimuat.</div></div>';
    h += '<p class="lp-cat">Semua uang keluar yang tercatat di accounting bulan ini, dari semua rekening dan saldo marketplace. Pindah dana antar rekening dan penyesuaian saldo bank tidak termasuk.</p>';
    var b = [];
    R.grup.forEach(function (g) {
      b.push(tr(['<b>' + esc(g.kel) + '</b>', '', ''], [1, 2], 'g'));
      g.kat.forEach(function (k) { b.push(tr([esc(k.k), fmt(k.n), rp(k.v)], [1, 2])); });
      b.push(tr(['Subtotal ' + esc(g.kel), fmt(g.n), rp(g.v)], [1, 2], 'sub'));
    });
    h += tabel(['Kategori', 'Transaksi', 'Nominal'], b, [1, 2]);
    h += '<p class="lp-cat" style="font-weight:800;color:var(--teks2);font-size:14px;margin-top:14px">Asal angka "Biaya operasional lain" di Ringkasan &amp; bagian 3</p>' +
      tabel(['', 'Nominal'], [tr(['Total biaya operasional (semua kategori di atas)', rp(R.op)], [1]),
        tr(['− Gaji &amp; bonus bagi hasil<small>dicatat di accounting sebesar THP yang ditransfer. Di Ringkasan dan bagian 4 gaji dihitung bruto' + (G9.n ? ' (' + rp(G9.biaya) + ' = THP + BPJS karyawan + kasbon + BPJS ditanggung PT)' : '') + '</small>', rp(-R.gaji)], [1]),
        tr(['− Potongan platform marketplace<small>biaya admin, iklan otomatis, komisi affiliate, ongkir & PPh 22 yang tercatat di accounting; sudah terpotong dari dana cair (bagian 3)</small>', rp(-R.pot)], [1]),
        tr(['= Biaya operasional lain', rp(R.op - R.gaji - R.pot)], [1], 'tot')], [1]);
    if (R.lain.length) {
      var KL = {}, uk = []; R.lain.forEach(function (x) { if (!KL[x.kat]) { KL[x.kat] = { k: x.kat, v: 0, n: 0 }; uk.push(KL[x.kat]); } KL[x.kat].v += Number(x.v) || 0; KL[x.kat].n++; });
      uk.sort(function (a, b) { return b.v - a.v; });
      h += tabel(['Isi "Biaya operasional lain" per kategori', 'Transaksi', 'Nominal'], uk.map(function (k) { return tr([esc(k.k), fmt(k.n), rp(k.v)], [1, 2]); }).concat([tr(['Total', fmt(R.lain.length), rp(R.op - R.gaji - R.pot)], [1, 2], 'tot')]), [1, 2]) +
        '<details class="lp-rinci"><summary>Daftar ' + fmt(R.lain.length) + ' transaksi biaya operasional lain ›</summary>' +
        tabel(['Tanggal', 'No', 'Kategori', 'Keterangan', 'Dibayar dari', 'Nominal'], R.lain.map(function (x) { return tr([tgl(x.t), esc(x.no), esc(x.kat), esc(x.ket || '-'), esc(x.akun), rp(x.v)], [5]); }), [5]) + '</details>';
    }
    if (R.pajak.length) h += '<p class="lp-cat" style="font-weight:800;color:var(--teks2);font-size:14px;margin-top:14px">Pajak yang dipotong marketplace (PPh 22)</p>' +
      tabel(['Tanggal', 'No', 'Keterangan', 'Nominal'], R.pajak.map(function (x) { return tr([tgl(x.t), esc(x.no), esc(x.ket), rp(x.v)], [3]); }), [3]) +
      '<p class="lp-cat">Bukti potong diunduh dari Seller Center masing-masing marketplace.</p>';
    if (R.masuk.length) h += '<p class="lp-cat" style="font-weight:800;color:var(--teks2);font-size:14px;margin-top:14px">Pemasukan yang dicatat manual</p>' +
      tabel(['Tanggal', 'No', 'Kategori', 'Keterangan', 'Masuk ke', 'Nominal'], R.masuk.map(function (x) { return tr([tgl(x.t), esc(x.no), esc(x.kat), esc(x.ket), esc(x.akun), rp(x.v)], [5]); }), [5]);
    R.grup.forEach(function (g) {
      g.kat.forEach(function (k) {
        h += '<details class="lp-rinci"><summary>' + esc(g.kel) + ' · ' + esc(k.k) + ': ' + fmt(k.n) + ' transaksi · ' + rp(k.v) + ' ›</summary>' +
          tabel(['Tanggal', 'No', 'Keterangan', 'Dibayar dari', 'Nominal'], k.L.map(function (x) { return tr([tgl(x.t), esc(x.no), esc(x.ket || '-'), esc(x.akun), rp(x.v)], [4]); }), [4]) + '</details>';
      });
    });
    return h + '</div>';
  }
  var JENIS_AKUN = [['Bank', 'Rekening bank'], ['Kas', 'Kas tunai'], ['Marketplace', 'Saldo marketplace & e-wallet'], ['Piutang', 'Piutang (uang PT di pihak lain)']];
  function bagianSaldo(D) {
    var A = saldoBersih(D), h = '<div class="cd lp-sec" id="lp10"><h3><span class="no">6</span>Saldo rekening &amp; piutang</h3>';
    if (!A.length) return h + '<div class="ksg">Saldo akun belum bisa dihitung.</div></div>';
    h += '<p class="lp-cat">Saldo ' + (D.berjalan ? 'sampai hari ini' : 'akhir bulan') + ' per akun. Pindah = perpindahan uang antar akun milik PT (bukan pemasukan / pengeluaran).</p>';
    var b = [], adaS = A.some(function (a) { return Math.round(a.sesuai); }), ada = function (a) { return Math.round(a.awal) || Math.round(a.akhir) || Math.round(a.masuk) || Math.round(a.keluar) || Math.round(a.pindah); };
    var kol = function (a) { return [esc(a.n), rp(a.awal)].concat(adaS ? [a.sesuai ? (a.sesuai > 0 ? '+' : '') + rp(a.sesuai) : '–', '<b>' + rp(a.awal + a.sesuai) + '</b>'] : []).concat([rp(a.masuk), rp(-a.keluar), a.pindah ? (a.pindah > 0 ? '+' : '') + rp(a.pindah) : '–', '<b>' + rp(a.akhir) + '</b>']); };
    var kn = adaS ? [1, 2, 3, 4, 5, 6, 7] : [1, 2, 3, 4, 5];
    JENIS_AKUN.concat([['', 'Lainnya']]).forEach(function (jn) {
      var L = A.filter(function (a) { return ada(a) && (jn[0] ? a.j === jn[0] : !JENIS_AKUN.some(function (x) { return x[0] === a.j; })); });
      if (!L.length) return;
      b.push(tr(['<b>' + esc(jn[1]) + '</b>'].concat(kn.map(function () { return ''; })), kn, 'g'));
      L.forEach(function (a) { b.push(tr(kol(a), kn)); });
      var sm = function (f) { return jml(L, f); };
      b.push(tr(['Subtotal', rp(sm(function (a) { return a.awal; }))].concat(adaS ? [rp(sm(function (a) { return a.sesuai; })), rp(sm(function (a) { return a.awal + a.sesuai; }))] : [])
        .concat([rp(sm(function (a) { return a.masuk; })), rp(-sm(function (a) { return a.keluar; })), rp(sm(function (a) { return a.pindah; })), rp(sm(function (a) { return a.akhir; }))]), kn, 'sub'));
    });
    h += tabel(['Akun', adaS ? 'Saldo awal di sistem' : 'Saldo awal'].concat(adaS ? ['Penyesuaian (cocok bank)', 'Saldo awal setelah penyesuaian'] : []).concat(['Masuk', 'Keluar', 'Pindah', 'Saldo akhir']), b, kn);
    var S2 = rinci(D).sesuai;
    if (S2.length) h += '<p class="lp-cat" style="font-weight:800;color:var(--teks2);font-size:14px;margin-top:14px">Penyesuaian saldo agar sama dengan rekening koran / saldo asli</p>' +
      tabel(['Tanggal', 'No', 'Akun', 'Keterangan', 'Nominal'], S2.map(function (x) { return tr([tgl(x.t), esc(x.no), esc(x.akun), esc(x.ket), rp(x.j === 'Keluar' ? -x.v : x.v)], [4]); }), [4]) +
      '<p class="lp-cat">Penyesuaian saldo dicatat di luar laba rugi: tidak menambah atau mengurangi laba.</p>';
    return h + '</div>';
  }

  // 11. Laba rugi (basis akrual sederhana): penjualan − potongan platform & bagian toko − HPP barang terjual − beban usaha ± lain-lain.
  function labaRugi(D, H) {
    if (D._lr) return D._lr;
    var R = rinci(D), O = D.omzet, HJ = D.hppJual && D.hppJual.ok ? D.hppJual : null;
    var jual = [];
    O.official.forEach(function (x) { jual.push({ n: 'Official ' + NAMA_PF[x.pf], v: x.v }); });
    H.cons.forEach(function (x) { jual.push({ n: x.toko, v: x.bersih }); });
    jual.push({ n: 'Toko Offline', v: H.offl.bersih }, { n: 'Reseller' + (H.resBelum ? ' (termasuk belum dibayar ' + rp(H.resBelum) + ')' : ''), v: H.res + H.resBelum });
    var belumDana = O.official.filter(function (x) { return x.v && !danaOff(D, x.pf); }).map(function (x) { return NAMA_PF[x.pf]; });
    var potPf = jml(O.official, function (x) { var d = danaOff(D, x.pf); return d ? x.v - (Number(d.cair) || 0) : 0; });
    var bagToko = H.moscow == null ? 0 : H.consB - H.moscow;
    var hpp = HJ ? jml(HJ.saluran, function (x) { return x.hpp; }) : 0, tanpaV = HJ ? jml(HJ.saluran, function (x) { return x.tanpa_v; }) : 0;
    var opKat = [], opLain = R.ada ? R.op - R.gaji - R.pot : H.op;
    if (R.ada) { var KL = {}; R.lain.forEach(function (x) { if (!KL[x.kat]) { KL[x.kat] = { n: x.kat, v: 0 }; opKat.push(KL[x.kat]); } KL[x.kat].v += Number(x.v) || 0; }); opKat.sort(function (a, b) { return b.v - a.v; }); }
    var masuk = R.ada ? R.masuk : [];
    var balik = masuk.filter(function (x) { return x.kel === 'Biaya operasional'; }), lain = masuk.filter(function (x) { return x.kel !== 'Biaya operasional' && x.kel !== 'Di luar laba rugi' && x.kel !== 'Pindah dana' && !/\[DC Official /.test(x.ket || ''); });
    var vBalik = jml(balik, function (x) { return x.v; }), vLain = jml(lain, function (x) { return x.v; });
    var tJual = jml(jual, function (x) { return x.v; }), bersih = tJual - potPf - bagToko, kotor = bersih - hpp, usaha = kotor - H.gaji - opLain + vBalik, laba = usaha + vLain;
    D._lr = { jual: jual, tJual: tJual, potPf: potPf, belumDana: belumDana, bagToko: bagToko, adaBh: H.moscow != null, bersih: bersih, hpp: hpp, adaHpp: !!HJ, HJ: HJ, tanpaV: tanpaV,
      kotor: kotor, gaji: H.gaji, opLain: opLain, opKat: opKat, balik: balik, vBalik: vBalik, lain: lain, vLain: vLain, usaha: usaha, laba: laba,
      beli: H.beli, pajak: R.ada ? jml(R.pajak, function (x) { return x.v; }) : 0 };
    return D._lr;
  }
  function persen(a, b) { return b ? (Math.round(a / b * 1000) / 10).toLocaleString('id-ID') + '%' : '–'; }
  function bagianLR(D, H) {
    var L = labaRugi(D, H), b = [], k = [1, 2];
    var baris = function (n, v, kelas, ket) { b.push(tr([n + (ket ? '<small>' + ket + '</small>' : ''), v == null ? '' : rp(v), v == null || kelas !== 'tot' && kelas !== 'sub' ? '' : persen(v, L.tJual)], k, kelas)); };
    baris('<b>Pendapatan usaha</b>', null, 'g');
    L.jual.forEach(function (x) { baris(esc(x.n), x.v); });
    baris('Penjualan (setelah retur)', L.tJual, 'sub', 'sama dengan omzet di bagian 2');
    var selPot = H.potAcc ? H.potAcc - L.potPf : 0;
    baris('− Potongan platform marketplace', -L.potPf, '', (L.belumDana.length ? 'laporan dana cair belum diupload: ' + esc(L.belumDana.join(', ')) + ' (potongannya belum masuk)' : 'biaya admin, layanan, ongkir, iklan otomatis, affiliate & PPh 22 yang dipotong platform (penjualan − dana cair, bagian 3)') +
      (Math.abs(selPot) >= 1000 ? '. Rincian biaya di laporan dana cair ' + rp(H.potAcc) + '; selisih ' + rp(Math.abs(selPot)) + ' karena waktu pencairan (dana cair bulan ini memuat sebagian pesanan bulan lalu, dan pesanan akhir bulan baru cair bulan depan)' : ''));
    baris('− Bagian toko consignment', -L.bagToko, '', L.adaBh ? 'penjualan consignment − setoran ke Moscow (potongan platform toko + bagian profit toko), bagian 3' : 'hitungan bagi hasil consignment bulan ini belum tersedia');
    baris('PENDAPATAN BERSIH', L.bersih, 'tot');
    baris('<b>Harga pokok penjualan (HPP)</b>', null, 'g');
    if (L.adaHpp) L.HJ.saluran.forEach(function (x) { if (x.hpp) baris(esc(x.s) + '<small>' + fmt(x.q - x.tanpa_q) + ' pcs × HPP produk</small>', -x.hpp); });
    baris('− HPP barang terjual', -L.hpp, 'sub', L.adaHpp ? (L.tanpaV ? 'termasuk penjualan barang lama / dead stock ' + rp(L.tanpaV) + ' yang tidak punya HPP (tidak dibeli ulang), HPP-nya dihitung 0 (daftar di bawah)' : 'semua barang terjual sudah punya HPP') : 'HPP barang terjual belum bisa dimuat');
    baris('LABA KOTOR', L.kotor, 'tot');
    baris('<b>Beban usaha</b>', null, 'g');
    baris('− Gaji &amp; payroll', -L.gaji, '', 'total biaya PT: gaji kotor + BPJS ditanggung PT, termasuk bonus bagi hasil Kenka (bagian 4)');
    if (L.opKat.length) L.opKat.forEach(function (x) { baris('− ' + esc(x.n), -x.v); });
    else baris('− Biaya operasional lain', -L.opLain);
    if (L.vBalik) baris('+ Penggantian biaya', L.vBalik, '', L.balik.map(function (x) { return esc(x.no + ' ' + t30(x.ket)); }).join('; '));
    baris('Total beban usaha', -(L.gaji + L.opLain - L.vBalik), 'sub');
    baris('LABA USAHA', L.usaha, 'tot');
    if (L.vLain) { baris('<b>Pendapatan lain-lain</b>', null, 'g'); L.lain.forEach(function (x) { baris(esc(x.kat) + '<small>' + esc(x.no + ' · ' + tgl(x.t) + ' · ' + (x.ket || '')) + '</small>', x.v); }); }
    baris('LABA BERSIH SEBELUM PAJAK', L.laba, 'tot');
    var h = '<div class="cd lp-sec" id="lp11"><h3><span class="no">1</span>Laba rugi</h3>' +
      '<p class="lp-cat">Penjualan dicatat saat terjadi (bukan saat uang cair), lalu dikurangi potongan platform, bagian toko consignment, HPP barang yang terjual, dan beban usaha. Kolom % = terhadap penjualan.</p>' +
      tabel(['Pos', 'Nominal', '%'], b, k);
    h += '<p class="lp-cat" style="font-weight:800;color:var(--teks2);font-size:14px;margin-top:14px">Catatan untuk konsultan pajak</p><ul class="lp-cat" style="margin:4px 0 0 18px;padding:0">' +
      '<li>Pembelian barang &amp; bahan bulan ini ' + rp(L.beli) + ' tidak dibebankan langsung; barang masuk persediaan dan yang dibebankan adalah HPP barang yang terjual.</li>' +
      '<li>HPP dihitung dari jumlah barang terjual × HPP produk yang berlaku di sistem saat laporan dibuat.</li>' +
      '<li>Pembelian aset / peralatan, pindah dana antar rekening, pinjaman / piutang, dan penyesuaian saldo bank di luar laba rugi (bagian 5 &amp; 10).</li>' +
      (L.pajak ? '<li>PPh 22 yang dipotong marketplace ' + rp(L.pajak) + ' termasuk di potongan platform; bukti potongnya dapat dikreditkan (bagian 5).</li>' : '') +
      '<li>Laba bersih di atas belum dikurangi pajak penghasilan badan.</li></ul>';
    if (L.adaHpp && L.HJ.tanpa.length) h += '<details class="lp-rinci"><summary>Barang lama / dead stock terjual tanpa HPP (' + fmt(L.HJ.tanpa.length) + ') ›</summary>' +
      tabel(['Saluran', 'Kode', 'Nama di pesanan', 'Pcs', 'Penjualan'], L.HJ.tanpa.map(function (x) { return tr([esc(x.s), esc(x.k || '–'), esc(x.n), fmt(x.q), rp(x.v)], [3, 4]); }), [3, 4]) +
      '<p class="lp-cat">Barang ini stok lama / dead stock yang tidak dijual kembali (tidak dibeli ulang), jadi tidak punya HPP di sistem dan HPP-nya dihitung 0.</p></details>';
    return h + '</div>';
  }
  function t30(s) { s = String(s || ''); return s.length > 60 ? s.slice(0, 57) + '…' : s; }

  var WARNA = ['#1F3A5F', '#2A9D8F', '#E9A23B', '#6C8EBF', '#C8553D', '#8AA05B', '#9AA3AE'];
  function jt(v) { v = Number(v) || 0; return (v < 0 ? '−' : '') + 'Rp' + (Math.abs(v) / 1e6).toLocaleString('id-ID', { maximumFractionDigits: 1 }) + ' jt'; }
  // Grafik donat (SVG, ikut tercetak). items: [{n, v}]; maks 6 irisan, sisanya "Lainnya".
  function donat(judul, items, tengah, ket) {
    var L = items.filter(function (x) { return x.v > 0; }).sort(function (a, b) { return b.v - a.v; });
    if (L.length > 6) { var sisa = L.slice(5); L = L.slice(0, 5).concat([{ n: 'Lainnya (' + sisa.length + ')', v: jml(sisa, function (x) { return x.v; }) }]); }
    var tot = jml(L, function (x) { return x.v; }), R = 52, K = 2 * Math.PI * R, awal = 0;
    var svg = '<svg viewBox="0 0 132 132" role="img" aria-label="' + esc(judul) + '"><circle cx="66" cy="66" r="' + R + '" fill="none" stroke="#EEF1F4" stroke-width="22"/>';
    L.forEach(function (x, i) {
      var p = tot ? x.v / tot : 0, pj = p * K;
      svg += '<circle cx="66" cy="66" r="' + R + '" fill="none" stroke="' + (x.w || WARNA[i % WARNA.length]) + '" stroke-width="22" stroke-dasharray="' + pj.toFixed(2) + ' ' + (K - pj).toFixed(2) + '" stroke-dashoffset="' + (-awal).toFixed(2) + '" transform="rotate(-90 66 66)"/>';
      awal += pj;
    });
    svg += '<text x="66" y="63" text-anchor="middle" font-size="9" fill="#6B7380">' + esc(tengah[0]) + '</text><text x="66" y="77" text-anchor="middle" font-size="12.5" font-weight="800" fill="#1F3A5F">' + esc(tengah[1]) + '</text></svg>';
    var ul = '<ul>' + L.map(function (x, i) { return '<li><i style="background:' + (x.w || WARNA[i % WARNA.length]) + '"></i><span title="' + esc(x.n) + '">' + esc(x.n) + '</span><b>' + jt(x.v) + '<em>' + (tot ? Math.round(x.v / tot * 100) : 0) + '%</em></b></li>'; }).join('') + '</ul>';
    return '<div><h4>' + esc(judul) + '</h4><div class="isi">' + (tot ? svg + ul : '<p class="ket">Belum ada data.</p>') + '</div>' + (ket ? '<p class="ket">' + ket + '</p>' : '') + '</div>';
  }
  // 1 Des 2026: alur laba dalam satu kotak (dibaca dari atas ke bawah), sama dengan bagian 1 Laba rugi.
  function alurLaba(D, H) {
    var L = labaRugi(D, H), biaya = L.opLain - L.vBalik;
    var rows = [['Penjualan (setelah retur)', L.tJual, 'semua saluran, bagian 2'], ['− Potongan marketplace', -L.potPf, 'admin, iklan, ongkir, PPh 22 dipotong Shopee / Tokopedia'],
      ['− Bagian toko consignment', -L.bagToko, 'bagian profit Medan, Sidoarjo, Renon'], ['− Modal barang yang laku (HPP)', -L.hpp, 'hanya barang yang terjual; sisa belanja jadi stok'],
      ['− Gaji, bonus Kenka & komisi', -L.gaji, 'payroll, bagian 4'], ['− Biaya usaha lain', -biaya, 'pajak, ongkir, listrik, perlengkapan, dll., bagian 5'],
      ['+ Pendapatan lain-lain', L.vLain, '']];
    return '<div class="lp-alur"><h4>Alur laba ' + esc(namaBulan(D.bulan)) + '</h4>' + rows.filter(function (r) { return Math.round(r[1]); }).map(function (r) {
        return '<div><span>' + esc(r[0]) + (r[2] ? '<small>' + esc(r[2]) + '</small>' : '') + '</span><b>' + rp(r[1]) + '</b></div>';
      }).join('') + '<div class="t"><span>= Laba bersih sebelum pajak<small>angka untuk pajak</small></span><b>' + rp(L.laba) + '</b></div></div>';
  }
  function sampul(D, H) {
    var O = D.omzet;
    var gOmzet = O.official.map(function (x) { return { n: NAMA_PF[x.pf], v: x.v }; })
      .concat(H.cons.map(function (x) { return { n: x.toko, v: x.bersih }; }))
      .concat([{ n: 'Toko Offline', v: H.offl.bersih }, { n: 'Reseller', v: H.res + H.resBelum }]);
    var R = rinci(D), kat = {}, totKeluar = 0;
    if (R.ada) R.grup.forEach(function (g) { if (g.kel === 'Di luar laba rugi') return; totKeluar += g.v; g.kat.forEach(function (k) { kat[k.k] = (kat[k.k] || 0) + k.v; }); });
    else (D.keluar || []).forEach(function (a) { (a.kat || []).forEach(function (k) { kat[k.k] = (kat[k.k] || 0) + (Number(k.v) || 0); }); });
    var gKeluar = Object.keys(kat).map(function (k) { return { n: k, v: kat[k] }; });
    var gTerima = [{ n: 'Marketplace (dana cair)', v: H.offTerima }, { n: 'Setoran consignment', v: H.moscow || 0 }, { n: 'Toko Offline', v: H.offl.bersih }, { n: 'Reseller (sudah dibayar)', v: H.res }];
    var profit = H.bersihSemua;
    var gProfit = [{ n: 'Biaya operasional lain', v: H.op, w: '#6C8EBF' }, { n: 'Gaji & payroll', v: H.gaji, w: '#E9A23B' }, { n: 'Pembelian barang & bahan', v: H.beli, w: '#C8553D' }, { n: 'Sisa uang', v: profit, w: '#2A9D8F' }];
    var isi = ['Laba rugi', 'Omzet per saluran', 'Penerimaan bersih (dana cair & setoran consignment)', 'Gaji & payroll (termasuk bonus Kenka & komisi)', 'Rincian biaya per kategori (semua rekening)', 'Saldo rekening & piutang', 'Sisa stok produk & produk yang bertambah', 'Lampiran manajemen: Bagi hasil produk Kenka', 'Lampiran manajemen: Pengeluaran harian per sumber dana', 'Lampiran manajemen: Pemakaian bahan baku, botol, stiker & packaging', 'Lampiran manajemen: Aset barang per lokasi'];
    if (D._konsultan) isi = isi.filter(function (t) { return !/^Lampiran manajemen/.test(t); });
    return '<div class="lp-sampul">' +
      '<div class="lp-kop"><img src="logo-warna.png" alt="Moscow Supplies"><div class="pt"><b>PT. TOENTOENAN LANGKAH ELOHIM</b>Moscow Supplies<br>Jl. Raya Kerobokan No. 8, Kuta Utara, Badung, Bali</div></div>' +
      '<div class="lp-jdl"><h1>Laporan Keuangan Bulanan</h1><p>Periode ' + tgl(D.dari) + ' – ' + tgl(D.sampai) + (D.berjalan ? ' (bulan berjalan)' : '') + ' · disiapkan oleh manajemen Moscow Supplies untuk konsultan pajak</p></div>' +
      '<div class="lp-kp">' +
      '<div style="--w:#1F3A5F"><span>Omzet</span><b>' + rp(H.omzet) + '</b><small>semua saluran penjualan</small></div>' +
      // 1 Des 2026: angka untuk pajak (laba bersih sebelum pajak) ditonjolkan; profit basis kas diberi nama "Sisa uang" supaya tidak tertukar.
      '<div style="--w:#6C8EBF"><span>Total penerimaan</span><b>' + rp(H.terima) + '</b><small>uang yang diterima, setelah potongan platform &amp; bagian toko</small></div>' +
      '<div class="lp-utama" style="--w:#2A9D8F"><span>Laba bersih sebelum pajak</span><b>' + rp(labaRugi(D, H).laba) + '</b><small>angka untuk pajak: penjualan − potongan − HPP terjual − beban usaha (bagian 1)</small></div>' +
      '<div style="--w:#8A94A6"><span>Sisa uang bulan ini (arus kas)</span><b>' + rp(profit) + '</b><small>penerimaan − biaya − gaji − semua belanja stok; bukan angka untuk pajak</small></div></div>' +
      alurLaba(D, H) +
      '<div class="lp-pie">' +
      donat('Omzet per saluran', gOmzet, ['Omzet', jt(H.omzet)]) +
      donat(R.ada ? 'Pengeluaran per kategori (semua rekening)' : 'Uang keluar per kategori', gKeluar, R.ada ? ['Pengeluaran', jt(totKeluar)] : ['Uang keluar', jt(H.keluar)]) +
      donat('Total penerimaan per sumber', gTerima, ['Penerimaan', jt(H.terima)]) +
      donat('Penggunaan total penerimaan', gProfit, ['Sisa uang', jt(profit)], (profit < 0 ? 'Uang keluar melebihi penerimaan sebesar ' + rp(-profit) + '. ' : '') + 'Sisa uang = total penerimaan − biaya operasional lain − gaji & payroll − pembelian barang & bahan (arus kas, bukan laba untuk pajak).') +
      '</div>' +
      '<div class="lp-ttp"><div><table class="lp-rk"><caption>Ringkasan arus uang (rincian ada di bagian yang disebut)</caption>' +
      '<tr><td>Omzet semua saluran <small>(bagian 2)</small></td><td>' + rp(H.omzet) + '</td></tr>' +
      '<tr><td>Total penerimaan <small>(bagian 3: dana cair marketplace yang sudah dipotong biaya platform, setoran consignment, toko offline, reseller)</small></td><td>' + rp(H.terima) + '</td></tr>' +
      '<tr><td>− Biaya operasional lain <small>(bagian 5: di luar gaji dan di luar potongan platform)</small></td><td>' + rp(-H.op) + '</td></tr>' +
      '<tr><td>− Gaji &amp; payroll <small>(bagian 4: gaji kotor + BPJS ditanggung PT, termasuk bonus bagi hasil Kenka)</small></td><td>' + rp(-H.gaji) + '</td></tr>' +
      '<tr><td>− Pembelian barang &amp; bahan <small>(bagian 5)</small></td><td>' + rp(-H.beli) + '</td></tr>' +
      '<tr class="t"><td>Sisa uang bulan ini <small>(arus kas, bukan angka untuk pajak)</small></td><td>' + rp(profit) + '</td></tr>' +
      '<tr class="t"><td>Laba bersih sebelum pajak <small>(bagian 1: penjualan − potongan platform − HPP barang terjual − beban usaha)</small></td><td>' + rp(labaRugi(D, H).laba) + '</td></tr></table>' +
      (R.ada ? '<p class="lp-cat">Total biaya operasional semua kategori ' + rp(R.op) + ' = gaji &amp; bonus ' + rp(R.gaji) + ' + potongan platform ' + rp(R.pot) + ' (sudah terpotong dari dana cair, tidak dikurangkan lagi) + biaya operasional lain ' + rp(R.op - R.gaji - R.pot) + '.</p>' : '') + '</div>' +
      '<div class="lp-ttd">Badung, ' + tgl(D.hari) + '<div class="gs"></div><b>manajemen Moscow Supplies</b></div></div>' +
      '<div class="lp-isi"><h4>Isi laporan</h4>' + isi.map(function (t, i) { return '<div>' + (i + 1) + '. ' + esc(t) + '</div>'; }).join('') + '</div>' +
      '</div>';
  }

  function gambar(el, opsi) {
    if (!document.getElementById('lpCss')) { var s = document.createElement('style'); s.id = 'lpCss'; s.textContent = CSS; document.head.appendChild(s); }
    var D = S.data;
    if (!D) { el.innerHTML = '<div class="ksg">Memuat laporan…</div>'; muat(el, opsi, ''); return; }
    var H = hitung(D), bulan = (D.bulanAda || [D.bulan]).slice(); if (bulan.indexOf(D.bulan) < 0) bulan.unshift(D.bulan);
    if (!opsi.konsultan) simpanProfit(D, H, opsi);
    var h = '<div class="lp-top"><div><h2>Laporan bulanan · ' + esc(namaBulan(D.bulan)) + '</h2><p>Untuk konsultan pajak · PT. Toentoenan Langkah Elohim (Moscow Supplies) · periode ' + tgl(D.dari) + ' – ' + tgl(D.sampai) + (D.berjalan ? ' (bulan berjalan)' : '') + '</p></div>' +
      '<div class="lp-aksi"><select id="lpBulan" aria-label="Pilih bulan">' + bulan.map(function (m) { return '<option value="' + esc(m) + '"' + (m === D.bulan ? ' selected' : '') + '>' + esc(namaBulan(m)) + '</option>'; }).join('') + '</select>' +
      '<button type="button" class="tbl" id="lpExcel">Unduh Excel</button><button type="button" class="tbl" id="lpPdf">Cetak / Simpan PDF</button>' +
      (D.berjalan && !opsi.konsultan ? '<button type="button" class="tbl" id="lpArsip" title="Simpan posisi stok & bagi hasil saat ini untuk laporan bulan ini">Arsipkan posisi akhir bulan</button>' : '') + '</div></div>';
    if (S.pesan) h += '<div class="msg ' + (S.kelas || 'ok') + '">' + esc(S.pesan) + '</div>';
    h += opsi.konsultan ? '<div class="lp-status fin"><b>✓ Laporan FINAL</b>Ditandai final oleh manajemen Moscow Supplies ' + esc((D.final && D.final.waktu) || '') + '. Angka di laporan ini tidak berubah lagi.</div>' : kotakStatus(D, H);
    if (D.arsip) h += '<p class="lp-cat lp-layar" style="margin:-6px 0 12px">Arsip posisi akhir bulan dibuat ' + esc(String(D.arsip.dibuat || '').slice(0, 16).replace('T', ' ')) + (D.arsip.oleh ? ' oleh ' + esc(D.arsip.oleh) : '') + '.</p>';
    else if (D.berjalan) h += '<p class="lp-cat lp-layar" style="margin:-6px 0 12px">Sisa stok dan aset per lokasi di bawah adalah posisi saat ini. Pada tanggal terakhir bulan (setelah hitung fisik), tekan "Arsipkan posisi akhir bulan" supaya laporan ' + esc(namaBulan(D.bulan)) + ' tetap bisa dibuka bulan depan.</p>';
    h += sampul(D, H);
    // 1 Des 2026: disusun ulang mengikuti alur laba (laba rugi dulu, lalu rinciannya), bagian khusus manajemen dipindah ke lampiran.
    h += bagianLR(D, H) + bagian1(D, H) + bagian5(D, H) + bagianGaji(D, H) + bagianRinci(D) + bagianSaldo(D) + bagian4(D, H) +
      (opsi.konsultan ? '' : '<div class="lp-lamp"><h3>Lampiran untuk manajemen</h3><p class="lp-cat">Bagian berikut untuk Mike, Junior, dan manajemen Moscow Supplies. Tidak mengubah angka laba di bagian 1.</p></div>' +
      bagianKenka(D) + bagian2(D, H) + bagian3(D) + bagian6(D, H));
    h += '<p class="lp-cat lp-print-only">Dicetak dari Master Data Moscow Supplies, ' + tgl(D.hari) + '.</p>';
    el.innerHTML = h;
    var q = function (i) { return el.querySelector('#' + i); };
    q('lpBulan').onchange = function () { S.pesan = ''; muat(el, opsi, this.value); };
    q('lpPdf').onclick = function () { cetak(el); };
    if (q('lpFinal')) q('lpFinal').onclick = async function () {
      var k = kurangData(D, H);
      if (!confirm('Tandai laporan ' + namaBulan(D.bulan) + ' FINAL?\n\nSeluruh angka disimpan dan tidak berubah lagi walau data dikoreksi.' + (k.length ? '\n\nMASIH ADA YANG BELUM LENGKAP:\n- ' + k.join('\n- ') : ''))) return;
      this.disabled = true;
      var salin = JSON.parse(JSON.stringify(D, function (kk, v) { return kk === '_lr' || kk === '_rinci' || kk === '_profitTersimpan' || kk === 'final' ? undefined : v; }));
      var r = await opsi.sb.rpc('laporan_final_atur', { p_bulan: D.bulan, p_aksi: 'final', p_data: salin, p_alasan: k.length ? 'Final dengan catatan: ' + k.join(' ') : '' });
      S.pesan = r.error ? 'Gagal: ' + r.error.message : (r.data && r.data.pesan) || 'Tersimpan.'; S.kelas = r.error || !(r.data && r.data.ok) ? 'bad' : 'ok';
      muat(el, opsi, D.bulan);
    };
    if (q('lpBukaFinal')) q('lpBukaFinal').onclick = async function () {
      var al = prompt('Buka kunci laporan ' + namaBulan(D.bulan) + '?\nAngka akan dihitung ulang dari data terbaru dan bisa berbeda dari yang sudah dikirim ke konsultan.\n\nTulis alasannya:');
      if (al == null) return;
      this.disabled = true;
      var r = await opsi.sb.rpc('laporan_final_atur', { p_bulan: D.bulan, p_aksi: 'buka', p_data: null, p_alasan: al });
      S.pesan = r.error ? 'Gagal: ' + r.error.message : (r.data && r.data.pesan) || 'Selesai.'; S.kelas = r.error || !(r.data && r.data.ok) ? 'bad' : 'ok';
      muat(el, opsi, D.bulan);
    };
    q('lpExcel').onclick = function () { excel(D, H, this); };
    if (q('lpArsip')) q('lpArsip').onclick = async function () {
      if (!confirm('Simpan posisi stok dan bagi hasil saat ini sebagai posisi akhir ' + namaBulan(D.bulan) + '?\nLakukan setelah hitung fisik akhir bulan. Arsip lama bulan ini (kalau ada) diganti.')) return;
      this.disabled = true;
      var r = await opsi.sb.rpc('laporan_arsip_simpan', { p_bulan: D.bulan });
      S.pesan = r.error ? 'Gagal mengarsipkan: ' + r.error.message : (r.data && r.data.pesan) || 'Tersimpan.'; S.kelas = r.error || !(r.data && r.data.ok) ? 'bad' : 'ok';
      muat(el, opsi, D.bulan);
    };
  }

  // 1 Des 2026 (SQL 249): ringkasan profit per bulan untuk Mike & Junior (Kendali Bisnis › Profit bulanan).
  // Disimpan setiap laporan dibuka manajemen, angka sama persis dengan laba rugi di bagian 1.
  function simpanProfit(D, H, opsi) {
    if (D._profitTersimpan || !opsi || !opsi.sb) return;
    try {
      var L = labaRugi(D, H);
      if (!L.tJual && !L.gaji && !L.opLain) return;
      var data = { omzet: Math.round(L.tJual), potongan: Math.round(L.potPf + L.bagToko), hpp: Math.round(L.hpp), gaji: Math.round(L.gaji),
        operasional: Math.round(L.opLain - L.vBalik), lain: Math.round(L.vLain), laba: Math.round(L.laba), beli: Math.round(L.beli || 0),
        berjalan: !!D.berjalan, kurang: D.final ? [] : kurangData(D, H), dari: D.dari, sampai: D.sampai };
      D._profitTersimpan = true;
      opsi.sb.rpc('laporan_profit_simpan', { p_bulan: D.bulan, p_data: data, p_final: !!D.final }).then(function () { }, function () { });
    } catch (e) { }
  }
  // 1 Des 2026 (SQL 243): status kelengkapan + tanda FINAL (seluruh data laporan disimpan, angka tidak berubah lagi).
  function kurangData(D, H) {
    var k = [], L = labaRugi(D, H), g = D.gaji || [];
    if (D.berjalan) k.push('Bulan ' + namaBulan(D.bulan) + ' belum selesai.');
    if (L.belumDana.length) k.push('Laporan dana cair belum diunggah: ' + L.belumDana.join(', ') + '.');
    if (!g.length) k.push('Payroll bulan ini belum ada.');
    else if (g.some(function (x) { return x.status !== 'Disetujui'; })) k.push('Gaji belum di-ACC (masih ' + (g.filter(function (x) { return x.status !== 'Disetujui'; })[0].status || 'Draft') + ').');
    if (D.kenka && !D.kenka.terbit) k.push('Bagi hasil Kenka bulan ini belum terbit.');
    try { saldoBersih(D).forEach(function (a) { if (/belum dijelaskan/i.test(a.n) && Math.round(a.akhir)) k.push('Transaksi bank belum dijelaskan ' + rp(a.akhir) + ' (cocokkan dengan rekening koran).'); }); } catch (e) { }
    return k;
  }
  function kotakStatus(D, H) {
    if (D.final) return '<div class="lp-status fin"><b>✓ Laporan FINAL</b>Ditandai final ' + esc(D.final.waktu || '') + '. Angka di laporan ini tidak berubah lagi walau data di accounting, payroll, atau bagi hasil dikoreksi.' +
      '<div><button type="button" class="tbl" id="lpBukaFinal">Buka kunci laporan</button></div></div>';
    var k = kurangData(D, H), L = labaRugi(D, H);
    var info = L.tanpaV ? ['Penjualan barang lama tanpa HPP ' + rp(L.tanpaV) + ' dihitung HPP 0.'] : [];
    return '<div class="lp-status blm"><b>' + (k.length ? 'Belum final: data belum lengkap' : 'Data lengkap, belum ditandai final') + '</b>' +
      (k.length ? '<ul>' + k.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>' : '') +
      (info.length ? '<div style="font-size:12.5px">Catatan: ' + info.map(esc).join(' ') + '</div>' : '') +
      '<div><button type="button" class="tbl pri" id="lpFinal">Tandai FINAL &amp; kunci angka</button></div></div>';
  }
  async function muat(el, opsi, bulan) {
    if (S.memuat) return; S.memuat = true;
    if (S.data) el.style.opacity = '.55';
    // 2 Des 2026 (SQL 257): form konsultan pajak hanya membaca laporan yang sudah FINAL.
    if (opsi.konsultan) {
      var rk = await opsi.sb.rpc('konsultan_laporan', { p_bulan: bulan || '' });
      S.memuat = false; el.style.opacity = '';
      if (rk.error || !rk.data || !rk.data.ok) { el.innerHTML = '<div class="msg w">' + esc((rk.error && rk.error.message) || (rk.data && rk.data.pesan) || 'Belum ada laporan final.') + '</div>'; return; }
      var kd = rk.data.data; kd._konsultan = true; kd.final = { waktu: rk.data.waktu }; kd.bulanAda = rk.data.bulanAda || [rk.data.bulan];
      S.data = kd; gambar(el, opsi); return;
    }
    var r = await opsi.sb.rpc('laporan_pajak', { p_bulan: bulan || '' });
    if (!r.error && r.data) {
      try {
        var fn = await opsi.sb.rpc('laporan_final_baca', { p_bulan: r.data.bulan });
        if (!fn.error && fn.data && fn.data.ok && fn.data.ada && fn.data.data) {
          var fd = fn.data.data; fd.final = { waktu: fn.data.waktu, oleh: fn.data.oleh }; fd.bulanAda = r.data.bulanAda || fd.bulanAda;
          S.memuat = false; el.style.opacity = ''; S.data = fd; gambar(el, opsi); return;
        }
      } catch (e) { }
    }
    if (!r.error && r.data) {
      // Payroll bulan itu dari form Payroll.
      var g = await opsi.sb.rpc('laporan_gaji', { p_bulan: r.data.bulan });
      r.data.gaji = g.error ? [] : g.data || [];
      var ga = await opsi.sb.rpc('laporan_gaji_acc', { p_bulan: r.data.bulan });
      if (!ga.error && ga.data != null) r.data.gajiAcc = Number(ga.data) || 0;
      var pa = await opsi.sb.rpc('laporan_potongan_acc', { p_bulan: r.data.bulan });
      if (!pa.error && pa.data != null) r.data.potAcc = Number(pa.data) || 0;
      var hj = await opsi.sb.rpc('laporan_hpp_jual', { p_bulan: r.data.bulan });
      r.data.hppJual = hj.error ? null : hj.data;
    }
    // Bagi hasil consignment bulan yang sudah lewat tanpa arsip: dihitung langsung dari Supabase (bhmd.js), sama dengan menu Bagi hasil.
    if (!r.error && r.data && !r.data.bh && !(r.data.arsip && r.data.arsip.bh) && window.BagiHasilMd) {
      try {
        var bhx = await window.BagiHasilMd.hitung(opsi.sb, r.data.bulan);
        var tk = ((bhx && bhx.toko) || []).filter(function (t) { return t && t.ok !== false; });
        if (tk.length) { r.data.bh = tk; r.data.bhLangsung = true; }
      } catch (e) { }
    }
    // Rincian semua transaksi accounting bulan itu (SQL 174) dan saldo per akun (akun.js, rumus sama dengan Accounting).
    if (!r.error && r.data) {
      try { var rc = await opsi.sb.rpc('laporan_pajak_rinci', { p_bulan: r.data.bulan }); r.data.rinci = rc.error ? null : rc.data; } catch (e) { r.data.rinci = null; }
      try { r.data.saldo = window.Akunting ? await window.Akunting.akuntingLaporan(opsi.sb, { bulan: r.data.bulan }) : null; } catch (e) { r.data.saldo = null; }
    }
    // Bagi hasil produk Kenka (SQL 133): invoice yang sudah terbit untuk bulan itu.
    if (!r.error && r.data) {
      try { var kh = await opsi.sb.rpc('kenka_bh_data', { p_bulan: r.data.bulan }); r.data.kenka = kh.error || !kh.data || kh.data.ok === false ? null : { terbit: kh.data.terbit || null }; } catch (e) { r.data.kenka = null; }
    }
    S.memuat = false; el.style.opacity = '';
    if (r.error) { el.innerHTML = '<div class="msg bad">Laporan gagal dimuat: ' + esc(r.error.message) + '</div>'; return; }
    S.data = r.data; gambar(el, opsi);
  }

  function cetak(el) {
    var d = el.querySelectorAll('details'), buka = [];
    d.forEach(function (x) { buka.push(x.open); x.open = true; });
    var judul = document.title; document.title = 'Laporan Moscow Supplies ' + namaBulan(S.data.bulan);
    var f = document.getElementById('lpCetakCss') || document.head.appendChild(Object.assign(document.createElement('style'), { id: 'lpCetakCss' }));
    f.textContent = '@media print{@page{@bottom-left{content:"Moscow Supplies  ·  Laporan Keuangan ' + namaBulan(S.data.bulan) + '";font-size:8pt;color:#6B7380}@bottom-right{content:"Halaman " counter(page) " / " counter(pages);font-size:8pt;color:#6B7380}}}';
    setTimeout(function () {
      window.print();
      document.title = judul;
      d.forEach(function (x, i) { x.open = buka[i]; });
    }, 50);
  }

  function muatXlsx(cb, gagal) {
    if (window.XLSX) { cb(); return; }
    var s = document.createElement('script');
    s.src = 'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js';
    s.onload = function () { cb(); }; s.onerror = gagal;
    document.head.appendChild(s);
  }
  // ---------- Excel resmi (ExcelJS: kop, logo, format rupiah); kalau ExcelJS gagal dimuat, pakai SheetJS polos ----------
  function muatSkrip(srcs) {
    return new Promise(function (ok, gagal) {
      var i = 0;
      (function coba() {
        if (i >= srcs.length) { gagal(new Error('skrip gagal dimuat')); return; }
        var s = document.createElement('script'); s.src = srcs[i++]; s.onload = function () { ok(); }; s.onerror = function () { s.remove(); coba(); };
        document.head.appendChild(s);
      })();
    });
  }
  function muatExcelJs() {
    if (window.ExcelJS) return Promise.resolve();
    return muatSkrip(['https://cdnjs.cloudflare.com/ajax/libs/exceljs/4.4.0/exceljs.min.js', 'https://cdn.jsdelivr.net/npm/exceljs@4.4.0/dist/exceljs.min.js']);
  }
  function logoBase64() {
    return fetch('logo-warna.png').then(function (r) { if (!r.ok) throw new Error('logo'); return r.blob(); }).then(function (b) {
      return new Promise(function (ok) { var f = new FileReader(); f.onload = function () { ok(String(f.result)); }; f.onerror = function () { ok(''); }; f.readAsDataURL(b); });
    }).catch(function () { return ''; });
  }
  var NAVY = 'FF1F3A5F', ABU = 'FF6B7380';
  function unduhBlob(blob, nama) {
    var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = nama; document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
  }
  async function tulisExcel(D, H, L, nb) {
    await muatExcelJs();
    var logo = await logoBase64();
    var wb = new ExcelJS.Workbook(); wb.creator = 'manajemen Moscow Supplies'; wb.created = new Date();
    var idLogo = logo ? wb.addImage({ base64: logo, extension: 'png' }) : null;
    var tipis = { style: 'thin', color: { argb: 'FFD9DEE5' } };
    var kaki = '&L&8Moscow Supplies · PT. Toentoenan Langkah Elohim · Laporan ' + nb + '&R&8Halaman &P dari &N';
    var opsiLembar = function () { return { pageSetup: { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.6, header: 0.2, footer: 0.3 } }, headerFooter: { oddFooter: kaki } }; };
    var kop = function (ws, judul, lebarKolom) {
      var n = Math.max(lebarKolom, 4);
      if (idLogo !== null) ws.addImage(idLogo, { tl: { col: 0, row: 0 }, ext: { width: 154, height: 55 } });
      ws.getRow(1).height = 22; ws.getRow(2).height = 22; ws.getRow(3).height = 16;
      var c = ws.getCell(1, n); c.value = 'PT. TOENTOENAN LANGKAH ELOHIM'; c.font = { name: 'Arial', size: 12, bold: true, color: { argb: NAVY } }; c.alignment = { horizontal: 'right' };
      c = ws.getCell(2, n); c.value = 'Moscow Supplies · Jl. Raya Kerobokan No. 8, Kuta Utara, Badung, Bali'; c.font = { name: 'Arial', size: 9, color: { argb: ABU } }; c.alignment = { horizontal: 'right' };
      for (var k = 1; k <= n; k++) ws.getCell(4, k).border = { top: { style: 'double', color: { argb: NAVY } } };
      c = ws.getCell(5, 1); c.value = judul; c.font = { name: 'Arial', size: 13, bold: true, color: { argb: NAVY } };
      c = ws.getCell(6, 1); c.value = 'Periode ' + tgl(D.dari) + ' – ' + tgl(D.sampai) + (D.berjalan ? ' (bulan berjalan)' : '') + ' · disiapkan oleh manajemen Moscow Supplies untuk konsultan pajak'; c.font = { name: 'Arial', size: 9, italic: true, color: { argb: ABU } };
      return 8;
    };
    // Sampul
    var sp = wb.addWorksheet('Sampul', opsiLembar());
    sp.columns = [{ width: 48 }, { width: 24 }, { width: 4 }, { width: 30 }];
    var r0 = kop(sp, 'Laporan Keuangan Bulanan · ' + nb, 4);
    var kv = [['Omzet semua saluran (sheet 2)', H.omzet], ['Total penerimaan, setelah potongan platform & bagian toko (sheet 3)', H.terima], ['− Biaya operasional lain, di luar gaji & potongan platform (sheet 5)', -H.op], ['− Gaji & payroll, total biaya PT (sheet 4)', -H.gaji], ['− Pembelian barang & bahan (sheet 5)', -H.beli], ['Sisa uang bulan ini (arus kas, bukan angka untuk pajak)', H.bersihSemua], ['Laba bersih sebelum pajak (angka untuk pajak, sheet 1)', labaRugi(D, H).laba]];
    var c0 = sp.getCell(r0, 1); c0.value = 'Ringkasan'; c0.font = { name: 'Arial', size: 11, bold: true, color: { argb: 'FFFFFFFF' } };
    [1, 2].forEach(function (k) { sp.getCell(r0, k).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: NAVY } }; });
    kv.forEach(function (x, i) {
      var rr = r0 + 1 + i, a = sp.getCell(rr, 1), b = sp.getCell(rr, 2), akhir = i === kv.length - 1;
      a.value = x[0]; b.value = Math.round(Number(x[1]) || 0); b.numFmt = '"Rp "#,##0;-"Rp "#,##0;"–"';
      a.font = b.font = { name: 'Arial', size: 10, bold: akhir }; a.border = b.border = { bottom: tipis };
      if (akhir) a.fill = b.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE8EEF5' } };
    });
    var ri = r0 + kv.length + 3;
    sp.getCell(ri, 1).value = 'Isi laporan'; sp.getCell(ri, 1).font = { name: 'Arial', size: 11, bold: true, color: { argb: NAVY } };
    L.forEach(function (x, i) { var c = sp.getCell(ri + 1 + i, 1); c.value = 'Sheet "' + x.nama + '"' + (x.judul ? ' — ' + x.judul : ''); c.font = { name: 'Arial', size: 10 }; });
    var ti = ri + L.length + 3;
    sp.getCell(ti, 4).value = 'Badung, ' + tgl(D.hari); sp.getCell(ti, 4).font = { name: 'Arial', size: 10 };
    sp.getCell(ti + 4, 4).value = 'manajemen Moscow Supplies'; sp.getCell(ti + 4, 4).font = { name: 'Arial', size: 10, bold: true };
    sp.getCell(ti + 4, 4).border = { top: { style: 'thin', color: { argb: 'FF1F2937' } } };
    // Lembar data
    var tebal = /^(TOTAL|Subtotal|Total|PENERIMAAN|Setelah|=)/;
    L.forEach(function (x) {
      var aoa = x.aoa, nk = Math.max.apply(null, aoa.map(function (r) { return r.length; }).concat([2]));
      var ws = wb.addWorksheet(x.nama.slice(0, 31), opsiLembar());
      ws.columns = (x.lebar.length ? x.lebar : aoa[0].map(function () { return 16; })).map(function (w) { return { width: Math.max(8, w) }; });
      var mulai = kop(ws, x.judul || x.nama, nk);
      aoa.forEach(function (row, i) {
        var rr = mulai + i, kepala = i === x.kepala, tb = !kepala && typeof row[0] === 'string' && tebal.test(row[0]);
        row.forEach(function (v, k) {
          var c = ws.getCell(rr, k + 1);
          if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)) { var p = v.split('-'); c.value = new Date(Date.UTC(+p[0], +p[1] - 1, +p[2])); c.numFmt = 'dd/mm/yyyy'; }
          else if (typeof v === 'number' && isFinite(v)) { c.value = Math.round(v * 100) / 100; c.numFmt = Math.round(v) === v ? '#,##0;-#,##0;"–"' : '#,##0.00'; }
          else c.value = v === undefined ? null : v;
          c.font = { name: 'Arial', size: 9.5, bold: kepala || tb, color: kepala ? { argb: 'FFFFFFFF' } : undefined };
          if (kepala) { c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: NAVY } }; c.alignment = { vertical: 'middle', wrapText: true }; }
          else { c.border = { bottom: tipis }; if (typeof v === 'string' && v.length > 40) c.alignment = { wrapText: true, vertical: 'top' }; else c.alignment = { vertical: 'top' }; }
          if (tb) c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F4F8' } };
        });
      });
      if (x.kepala >= 0) ws.views = [{ state: 'frozen', ySplit: mulai + x.kepala }];
    });
    var buf = await wb.xlsx.writeBuffer();
    unduhBlob(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), 'Laporan Moscow Supplies ' + nb + '.xlsx');
  }
  function tulisXlsxPolos(L, nb) {
    return new Promise(function (ok, gagal) {
      muatXlsx(function () {
        try {
          var wb = XLSX.utils.book_new();
          L.forEach(function (x) { var ws = XLSX.utils.aoa_to_sheet([['PT. Toentoenan Langkah Elohim (Moscow Supplies)'], [x.judul || x.nama], []].concat(x.aoa)); ws['!cols'] = x.lebar.map(function (w) { return { wch: w }; }); XLSX.utils.book_append_sheet(wb, ws, x.nama.slice(0, 31)); });
          XLSX.writeFile(wb, 'Laporan Moscow Supplies ' + nb + '.xlsx'); ok();
        } catch (e) { gagal(e); }
      }, function () { gagal(new Error('Gagal memuat pembuat Excel. Periksa internet lalu coba lagi.')); });
    });
  }
  function excel(D, H, tombol) {
    tombol.disabled = true; tombol.textContent = 'Menyiapkan…';
    var nb = namaBulan(D.bulan), L = [];
    var JUDUL = { 'Ringkasan': 'Ringkasan', '1 Omzet': '1. Omzet per saluran', '2 Pengeluaran': '2. Pengeluaran harian per sumber dana (Rekening Belanja, ShopeePay, Kas Tunai)', '3 Gaji': '3. Gaji & payroll (bruto per karyawan)', '4 Pemakaian': '4. Pemakaian bahan baku, botol, stiker & packaging',
      '5 Stok': '5. Sisa stok produk & produk yang bertambah', '6 Penerimaan bersih': '6. Penerimaan bersih', '7 Aset per lokasi': '7. Aset barang per lokasi', '8 Bagi hasil Kenka': '8. Bagi hasil produk Kenka',
      '9 Rincian biaya': '9. Rincian biaya per kategori (semua rekening)', '10 Saldo & piutang': '10. Saldo rekening & piutang', '11 Laba rugi': '11. Laba rugi' };
    var tambah = function (nama, aoa, lebar, kepala) { L.push({ nama: nama, judul: JUDUL[nama] || nama, aoa: aoa, lebar: lebar || [], kepala: kepala == null ? (nama === 'Ringkasan' ? -1 : nama === '3 Gaji' ? 1 : 0) : kepala }); };
    var selesai = function () { tombol.disabled = false; tombol.textContent = 'Unduh Excel'; };
    {
      try {
        tambah('Ringkasan', [['Laporan bulanan Moscow Supplies (PT. Toentoenan Langkah Elohim)'], ['Bulan', nb], ['Periode', tgl(D.dari) + ' – ' + tgl(D.sampai) + (D.berjalan ? ' (bulan berjalan)' : '')], [],
          ['Omzet (semua saluran)', H.omzet], ['Uang keluar rekening harian: Rekening Belanja, ShopeePay, Kas Tunai (sheet 9)', H.keluar], ['Total penerimaan', H.terima],
          ['Biaya operasional lain (di luar gaji & potongan platform; rincian sheet 5)', H.op], ['Gaji & payroll (total biaya PT, sheet 4)', H.gaji], ['Penerimaan bersih setelah biaya operasional & gaji', H.bersihOp], ['Pembelian barang & bahan', H.beli], ['Setelah biaya operasional & pembelian', H.bersihSemua]], [52, 22]);
        var o = [['Kelompok', 'Saluran', 'Pesanan / penjualan', 'Pcs', 'Retur', 'Omzet bersih', 'Keterangan']];
        D.omzet.official.forEach(function (x) { o.push(['Official', NAMA_PF[x.pf], x.psn, x.pcs, -x.ret, x.v, x.akhir ? 'data s/d ' + x.akhir : 'belum ada file']); });
        H.cons.forEach(function (x) { o.push(['Consignment', x.toko, x.jual, x.pcs, -x.retur, x.bersih, 'penjualan dilaporkan staf']); });
        o.push(['Toko Offline', 'Toko Offline', H.offl.jual, H.offl.pcs, -H.offl.retur, H.offl.bersih, '']);
        D.omzet.reseller.forEach(function (x) { o.push([/^selesai$/i.test(x.st) ? 'Reseller (dibayar)' : 'Reseller (belum dibayar, tidak dihitung)', x.no + ' ' + x.pel, x.t, x.pcs, 0, x.v, x.st]); });
        o.push([], ['TOTAL OMZET', '', '', '', '', H.omzet]);
        tambah('1 Omzet', o, [18, 30, 18, 8, 12, 16, 26]);
        var k = [['Sumber dana', 'Jenis', 'Tanggal', 'No', 'Kategori / akun', 'Keterangan', 'Dicatat oleh', 'Nominal']];
        D.keluar.forEach(function (a) {
          a.topup.forEach(function (t) { k.push([a.akun, 'Top up masuk', t.t, t.no, 'dari ' + t.dari, t.ket || '', '', t.v]); });
          a.list.forEach(function (t) { k.push([a.akun, 'Uang keluar', t.t, t.no, t.k || '', t.ket || '', oleh(t.o), t.v]); });
          a.pindah.forEach(function (t) { k.push([a.akun, 'Pindah dana keluar', t.t, t.no, 'ke ' + t.ke, t.ket || '', '', t.v]); });
          k.push([a.akun, 'TOTAL UANG KELUAR', '', '', '', '', '', a.total], []);
        });
        tambah('2 Pengeluaran', k, [18, 20, 12, 16, 30, 44, 18, 14]);
        var g3 = [['Gaji & payroll ' + nb], KOL_GAJI.concat(['Kelompok'])];
        if ((D.gaji || []).length) {
          kelompokGaji(D.gaji).forEach(function (g) { g.L.forEach(function (x) { g3.push(barisGaji(x).concat([g.k])); }); g3.push(barisTotal('Subtotal ' + g.k, ringkasGaji(g.L)).concat([g.k])); });
          g3.push(barisTotal('TOTAL', H.G), [], ['Gaji kotor = gaji pokok + uang makan + lembur + bonus − potongan telat. THP = gaji kotor − BPJS karyawan − kasbon. Total biaya PT = gaji kotor + BPJS ditanggung PT.']);
        } else g3.push(['Payroll bulan ini belum diisi di form Payroll.']);
        tambah('3 Gaji', g3, [24, 18, 13, 12, 11, 11, 13, 13, 13, 12, 14, 14, 14, 12]);
        var p = [['Kelompok', 'Kode / jenis', 'Nama', 'Dipakai', 'Rusak', 'Satuan', 'Harga satuan', 'Nilai']];
        D.pakai.bahan.forEach(function (x) { p.push(['Bahan baku', x.k, x.n, x.q, '', x.s || '', x.h || '', x.v || '']); });
        D.pakai.kemasan.forEach(function (x) { p.push(['Botol, stiker & packaging', x.j || '', x.n, x.q, x.rusak, '', x.h || '', x.v || '']); });
        p.push([], ['Pembelian bahan baku bulan ini (Accounting)', '', '', '', '', '', '', D.pakai.beli['Pembelian bahan baku'] || 0], ['Pembelian botol, stiker & kemasan bulan ini (Accounting)', '', '', '', '', '', '', D.pakai.beli['Botol, stiker & kemasan'] || 0]);
        tambah('4 Pemakaian', p, [26, 14, 34, 10, 8, 8, 14, 14]);
        var st = H.P.stok, s4 = [['Kode', 'Produk', 'Kategori', 'Sisa (pcs)', 'HPP', 'Nilai']];
        if (st) st.barang.filter(function (b) { return b.tot > 0; }).forEach(function (b) { s4.push([b.k, b.n, b.kat || '', b.tot, b.hpp || '', b.hpp > 0 ? b.tot * b.hpp : '']); });
        else s4.push(['Posisi stok tidak tersedia (arsip akhir bulan belum dibuat)']);
        s4.push([], ['PRODUK BERTAMBAH ' + nb.toUpperCase()], ['Tanggal', 'Kode', 'Produk', 'Qty', 'Sumber', 'Keterangan']);
        (D.tambah || []).forEach(function (x) { s4.push([x.t, x.k, x.n, x.q, x.sumber, x.ket]); });
        tambah('5 Stok', s4, [12, 12, 40, 12, 22, 60]);
        var t5 = [['Sumber', 'Penjualan', 'Potongan platform', 'Diterima Moscow', 'Keterangan']];
        D.omzet.official.forEach(function (x) { var d = danaOff(D, x.pf); t5.push(['Official ' + NAMA_PF[x.pf], x.v, d ? (Number(d.cair) || 0) - x.v : '', d ? Number(d.cair) || 0 : x.v, d ? 'dana cair dari laporan platform; biaya platform ' + d.biaya : 'laporan dana cair belum diupload']); });
        (H.P.bh || []).forEach(function (t) { t5.push([t.toko, t.penjualan || t.omzet || 0, -(t.potongan || 0), t.moscow || 0, 'modal HPP ' + (t.hpp || 0) + ' + biaya ditalangi ' + jml(t.biaya, function (x) { return x.nom; }) + ' + bagian profit Moscow ' + (100 - (t.persen || 0)) + '% ' + (t.moscowBagian || 0)]); });
        t5.push(['Toko Offline', H.offl.bersih, '', H.offl.bersih, ''], ['Reseller (dibayar)', H.res, '', H.res, ''], [], ['TOTAL PENERIMAAN', '', '', H.terima],
          ['Biaya operasional lain (di luar gaji & potongan platform; sheet 5)', '', '', -H.op], ['Gaji & payroll (total biaya PT)', '', '', -H.gaji], ['PENERIMAAN BERSIH setelah biaya operasional & gaji', '', '', H.bersihOp], ['Pembelian barang & bahan', '', '', -H.beli], ['Setelah biaya operasional, gaji & pembelian', '', '', H.bersihSemua], [], ['Pengeluaran per kelompok']);
        kelompokBersih(D).forEach(function (x) { t5.push([x.kel, '', '', x.v, (x.det || []).join(', ')]); });
        if ((D.dana || []).length) { t5.push([], ['Dana cair marketplace', 'Pendapatan', 'Biaya platform', 'Dana cair', 'Platform']); D.dana.forEach(function (x) { t5.push([x.toko, x.pend, x.biaya, x.cair, x.pf]); }); }
        tambah('6 Penerimaan bersih', t5, [44, 16, 18, 18, 50]);
        var t6 = [['Lokasi', 'Kode', 'Produk', 'Qty', 'HPP', 'Nilai']];
        if (st) {
          var N = nilaiLokasi(st), ids = URUT_LOK.filter(function (id) { return N[id]; });
          ids.forEach(function (id) {
            st.barang.filter(function (b) { return Number(b.q && b.q[id]) > 0; }).forEach(function (b) { var q = Number(b.q[id]); t6.push([namaLok(st, id), b.k, b.n, q, b.hpp || '', b.hpp > 0 ? q * b.hpp : '']); });
            t6.push([namaLok(st, id), 'TOTAL', '', N[id].q, '', N[id].v], []);
          });
        } else t6.push(['Posisi stok per lokasi tidak tersedia (arsip akhir bulan belum dibuat)']);
        tambah('7 Aset per lokasi', t6, [22, 12, 40, 10, 12, 16]);
        // 8. Bagi hasil Kenka
        var T8 = D.kenka && D.kenka.terbit;
        if (T8) {
          var X8 = T8.data || {}, k8 = [['Saluran', 'Pcs', 'Penjualan', 'HPP', 'Potongan & bagian toko', 'Margin', 'Mike', 'Junior']];
          (X8.saluran || []).forEach(function (x) { k8.push([x.n, x.q, x.v, x.h, (x.pot || 0) + (x.bt || 0) + (x.ik || 0), x.m, x.mk, x.jn]); });
          var t8 = X8.tot || {}; k8.push(['TOTAL', t8.q, t8.v, t8.h, (t8.pot || 0) + (t8.bt || 0) + (t8.ik || 0), t8.m, T8.total_mike, T8.total_junior], [], ['Invoice ' + T8.no + ', dibayar dari Rekening PT tanggal ' + T8.tanggal + ', kategori "Bonus bagi hasil Kenka".']);
          tambah('8 Bagi hasil Kenka', k8, [30, 8, 16, 16, 20, 16, 16, 16]);
        } else tambah('8 Bagi hasil Kenka', [['Invoice bagi hasil produk Kenka ' + nb + ' belum terbit (dibuat setelah akhir bulan di menu Penjualan › Bagi hasil Kenka).']], [90], -1);
        // 9. Rincian biaya per kategori (semua rekening)
        var R9 = rinci(D);
        if (R9.ada) {
          var k9 = [['Kelompok', 'Kategori', 'Transaksi', 'Nominal']];
          R9.grup.forEach(function (g) { g.kat.forEach(function (k) { k9.push([g.kel, k.k, k.n, k.v]); }); k9.push(['Subtotal ' + g.kel, '', g.n, g.v]); });
          k9.push([], ['Asal angka "Biaya operasional lain" (Ringkasan & sheet 3)'], ['Total biaya operasional', '', '', R9.op], ['− Gaji & bonus bagi hasil (bagian 4)', '', '', -R9.gaji],
            ['− Potongan platform marketplace (sudah terpotong dari dana cair)', '', '', -R9.pot], ['= Biaya operasional lain', '', '', R9.op - R9.gaji - R9.pot], []);
          if (R9.lain.length) { k9.push(['TRANSAKSI BIAYA OPERASIONAL LAIN (' + R9.lain.length + ')'], ['Tanggal', 'No', 'Kategori', 'Keterangan', 'Dibayar dari', 'Nominal']); R9.lain.forEach(function (x) { k9.push([x.t, x.no, x.kat, x.ket, x.akun, Number(x.v) || 0]); }); k9.push(['Total', '', '', '', '', R9.op - R9.gaji - R9.pot], []); }
          k9.push(['SEMUA TRANSAKSI PER KATEGORI'],
            ['Kelompok', 'Kategori', 'Tanggal', 'No', 'Keterangan', 'Dibayar dari', 'Nominal']);
          R9.grup.forEach(function (g) { g.kat.forEach(function (k) { k.L.forEach(function (x) { k9.push([g.kel, k.k, x.t, x.no, x.ket, x.akun, Number(x.v) || 0]); }); }); });
          if (R9.pajak.length) { k9.push([], ['PAJAK YANG DIPOTONG MARKETPLACE (PPh 22)'], ['Tanggal', 'No', 'Keterangan', 'Nominal']); R9.pajak.forEach(function (x) { k9.push([x.t, x.no, x.ket, Number(x.v) || 0]); }); }
          if (R9.masuk.length) { k9.push([], ['PEMASUKAN YANG DICATAT MANUAL'], ['Tanggal', 'No', 'Kategori', 'Keterangan', 'Masuk ke', 'Nominal']); R9.masuk.forEach(function (x) { k9.push([x.t, x.no, x.kat, x.ket, x.akun, Number(x.v) || 0]); }); }
          tambah('9 Rincian biaya', k9, [26, 28, 12, 16, 60, 30, 16]);
        }
        // 10. Saldo rekening & piutang
        var A10 = saldoBersih(D);
        if (A10.length) {
          var k10 = [['Akun', 'Jenis', 'Saldo awal di sistem', 'Penyesuaian (cocok bank)', 'Saldo awal setelah penyesuaian', 'Masuk', 'Keluar', 'Pindah', 'Saldo akhir']];
          A10.filter(function (a) { return Math.round(a.awal) || Math.round(a.akhir) || Math.round(a.masuk) || Math.round(a.keluar) || Math.round(a.pindah); })
            .forEach(function (a) { k10.push([a.n, a.j, Math.round(a.awal), Math.round(a.sesuai), Math.round(a.awal + a.sesuai), Math.round(a.masuk), -Math.round(a.keluar), Math.round(a.pindah), Math.round(a.akhir)]); });
          var S10 = rinci(D).sesuai;
          if (S10.length) { k10.push([], ['PENYESUAIAN SALDO (cocok rekening koran / saldo asli, di luar laba rugi)'], ['Tanggal', 'No', 'Akun', 'Keterangan', 'Nominal']); S10.forEach(function (x) { k10.push([x.t, x.no, x.akun, x.ket, x.j === 'Keluar' ? -x.v : Number(x.v)]); }); }
          tambah('10 Saldo & piutang', k10, [40, 14, 18, 18, 20, 18, 18, 18, 18]);
        }

        // 11. Laba rugi
        var L11 = labaRugi(D, H), k11 = [['Pos', 'Nominal', '% penjualan', 'Keterangan']], pr = function (v) { return persen(v, L11.tJual); };
        k11.push(['PENDAPATAN USAHA']); L11.jual.forEach(function (x) { k11.push([x.n, x.v]); });
        k11.push(['Penjualan (setelah retur)', L11.tJual, '100%', 'sama dengan omzet sheet 2'], ['− Potongan platform marketplace', -L11.potPf, '', L11.belumDana.length ? 'dana cair belum diupload: ' + L11.belumDana.join(', ') : 'penjualan − dana cair (sheet 3)'],
          ['− Bagian toko consignment', -L11.bagToko, '', L11.adaBh ? 'penjualan consignment − setoran ke Moscow' : 'bagi hasil consignment belum tersedia'], ['PENDAPATAN BERSIH', L11.bersih, pr(L11.bersih)], [], ['HARGA POKOK PENJUALAN']);
        if (L11.adaHpp) L11.HJ.saluran.forEach(function (x) { if (x.hpp) k11.push([x.s + ' (' + (x.q - x.tanpa_q) + ' pcs)', -x.hpp]); });
        k11.push(['− HPP barang terjual', -L11.hpp, pr(-L11.hpp), L11.tanpaV ? 'termasuk penjualan barang lama / dead stock ' + Math.round(L11.tanpaV).toLocaleString('id-ID') + ' tanpa HPP (HPP dihitung 0)' : ''], ['LABA KOTOR', L11.kotor, pr(L11.kotor)], [], ['BEBAN USAHA'], ['− Gaji & payroll (total biaya PT, sheet 4)', -L11.gaji]);
        if (L11.opKat.length) L11.opKat.forEach(function (x) { k11.push(['− ' + x.n, -x.v]); }); else k11.push(['− Biaya operasional lain', -L11.opLain]);
        if (L11.vBalik) k11.push(['+ Penggantian biaya', L11.vBalik, '', L11.balik.map(function (x) { return x.no + ' ' + (x.ket || ''); }).join('; ')]);
        k11.push(['Total beban usaha', -(L11.gaji + L11.opLain - L11.vBalik), pr(-(L11.gaji + L11.opLain - L11.vBalik))], ['LABA USAHA', L11.usaha, pr(L11.usaha)]);
        if (L11.vLain) { k11.push([], ['PENDAPATAN LAIN-LAIN']); L11.lain.forEach(function (x) { k11.push([x.kat + ' ' + x.no, Number(x.v) || 0, '', x.ket || '']); }); }
        k11.push(['LABA BERSIH SEBELUM PAJAK', L11.laba, pr(L11.laba)], [], ['Catatan'],
          ['Pembelian barang & bahan bulan ini ' + Math.round(L11.beli).toLocaleString('id-ID') + ' tidak dibebankan langsung (masuk persediaan); yang dibebankan HPP barang terjual.'],
          ['HPP = jumlah barang terjual × HPP produk di sistem saat laporan dibuat.'], ['Aset / peralatan, pindah dana, pinjaman / piutang dan penyesuaian saldo bank di luar laba rugi.'], ['Laba bersih belum dikurangi pajak penghasilan badan.']);
        if (L11.adaHpp && L11.HJ.tanpa.length) { k11.push([], ['BARANG LAMA / DEAD STOCK TERJUAL TANPA HPP (HPP dihitung 0; tidak dibeli ulang)'], ['Saluran', 'Kode', 'Nama di pesanan', 'Pcs', 'Penjualan']); L11.HJ.tanpa.forEach(function (x) { k11.push([x.s, x.k || '', x.n, x.q, x.v]); }); }
        tambah('11 Laba rugi', k11, [52, 18, 14, 60]);
      } catch (e) { alert('Gagal menyiapkan data Excel: ' + e.message); selesai(); return; }
    }
    // 1 Des 2026: urutan & nomor sheet sama dengan laporan di layar (laba rugi dulu, lampiran manajemen di belakang).
    var URUT_XL = { '11 Laba rugi': '1 Laba rugi', '1 Omzet': '2 Omzet', '6 Penerimaan bersih': '3 Penerimaan bersih', '3 Gaji': '4 Gaji', '9 Rincian biaya': '5 Rincian biaya',
      '10 Saldo & piutang': '6 Saldo & piutang', '5 Stok': '7 Stok', '8 Bagi hasil Kenka': '8 Lamp Kenka', '2 Pengeluaran': '9 Lamp Pengeluaran', '4 Pemakaian': '10 Lamp Pemakaian', '7 Aset per lokasi': '11 Lamp Aset' };
    L.forEach(function (x) {
      var b = URUT_XL[x.nama]; if (!b) return;
      var no = b.split(' ')[0];
      x.nama = b; x.judul = String(x.judul || '').replace(/^\d+\.\s*/, no + '. ' + (+no >= 8 ? 'Lampiran manajemen: ' : ''));
    });
    L.sort(function (a, b) { var na = a.nama === 'Ringkasan' ? 0 : parseInt(a.nama, 10) || 99, nb2 = b.nama === 'Ringkasan' ? 0 : parseInt(b.nama, 10) || 99; return na - nb2; });
    tulisExcel(D, H, L, nb).then(selesai, function (e) {
      console.warn('Excel resmi gagal, pakai Excel polos', e);
      tulisXlsxPolos(L, nb).then(selesai, function (e2) { alert(e2.message); selesai(); });
    });
  }

  window.LaporanPajak = { gambar: gambar, segarkan: function (el, opsi) { S.data = null; gambar(el, opsi); } };
})();
