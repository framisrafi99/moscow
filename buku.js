/* =====================================================================
   PEMBUKUAN PER FORM (Master Data > Pembukuan per form) - 21 Des 2026
   Lima bagian, semuanya hanya membaca:
     Kantor Packing & retur  rpc buku_kp        (sql/344)
     Gudang Utama            rpc buku_gudang    (sql/345)
     Produksi                rpc buku_produksi  (sql/345)
     Bahan Baku              rpc buku_bahan     (sql/345)
     Consignment             rpc buku_toko      (sql/345)
   Tiap fungsi mengembalikan bentuk yang sama: kpi[], tabel[], catatan[]. Tampilan, Excel, dan PDF dibuat dari bentuk itu,
   jadi angka di layar dan di unduhan selalu sama.
   Tipe kolom: t teks, b bulan, d tanggal, n angka, r rupiah, N angka dijumlah, R rupiah dijumlah.
   ===================================================================== */
(function () {
  'use strict';
  var BLN = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
  var BLS = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
  var PT = 'PT. Toentoenan Langkah Elohim (Moscow Supplies)';
  var FORM = [
    { k: 'kp', nm: 'Kantor Packing & retur', rpc: 'buku_kp', judul: 'Pembukuan Kantor Packing & retur', file: 'Kantor Packing' },
    { k: 'gudang', nm: 'Gudang Utama', rpc: 'buku_gudang', judul: 'Pembukuan Gudang Utama', file: 'Gudang Utama' },
    { k: 'produksi', nm: 'Produksi', rpc: 'buku_produksi', judul: 'Pembukuan Produksi', file: 'Produksi' },
    { k: 'bahan', nm: 'Bahan Baku', rpc: 'buku_bahan', judul: 'Pembukuan Bahan Baku', file: 'Bahan Baku' },
    { k: 'toko', nm: 'Consignment', rpc: 'buku_toko', judul: 'Pembukuan Consignment Medan, Sidoarjo, Renon', file: 'Consignment' }
  ];
  var S = { el: null, sb: null, tab: 'kp', data: {}, dari: '', sampai: '', memuat: false, pesan: '', cari: {}, semua: {}, buka: {}, sibuk: '' };

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function n0(v) { return Number(v) || 0; }
  function angka(n) { return (Math.round(n0(n) * 1000) / 1000).toLocaleString('id-ID'); }
  function rp(n) { n = Math.round(n0(n)); return (n < 0 ? '-Rp ' : 'Rp ') + Math.abs(n).toLocaleString('id-ID'); }
  function hariIni() { return new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10); }
  function tgl(t) { var p = String(t || '').slice(0, 10).split('-'); return p.length < 3 ? String(t || '') : Number(p[2]) + ' ' + BLS[Number(p[1]) - 1] + ' ' + p[0]; }
  function nmBulan(b) { var p = String(b || '').split('-'); return p.length < 2 ? String(b || '') : (BLN[Number(p[1]) - 1] || b) + ' ' + p[0]; }
  function persen(a, b) { return b ? (Math.round(a / b * 1000) / 10).toLocaleString('id-ID') + '%' : '-'; }
  function akhirBulan(b) { var p = b.split('-'); return new Date(Date.UTC(Number(p[0]), Number(p[1]), 0)).toISOString().slice(0, 10); }
  function formKini() { return FORM.filter(function (f) { return f.k === S.tab; })[0]; }
  function kunci() { return S.tab + '|' + S.dari + '|' + S.sampai; }
  function dataKini() { return S.data[kunci()] || null; }
  function numerik(t) { return t === 'n' || t === 'r' || t === 'N' || t === 'R'; }
  // nilai sel untuk layar / PDF (teks) dan untuk Excel (angka asli)
  function selTeks(v, t) {
    if (t === 'b') return nmBulan(v); if (t === 'd') return tgl(v);
    if (t === 'n' || t === 'N') return n0(v) ? angka(v) : '';
    if (t === 'r' || t === 'R') return Math.round(n0(v)) ? rp(v) : '';
    return v == null ? '' : String(v);
  }
  function selExcel(v, t) { if (t === 'b') return nmBulan(v); if (t === 'd') return tgl(v); if (numerik(t)) return n0(v); return v == null ? '' : String(v); }
  function totalBaris(tb) {
    var ada = false, tot = tb.kol.map(function (k, i) {
      if (k[1] !== 'N' && k[1] !== 'R') return null;
      ada = true; return tb.baris.reduce(function (a, r) { return a + n0(r[i]); }, 0);
    });
    if (!ada || tb.baris.length < 2) return null;
    var iTeks = tb.kol.findIndex(function (k) { return !numerik(k[1]); });
    if (iTeks >= 0) tot[iTeks] = 'Total';
    return tot;
  }

  // ---------- Kantor Packing: ubah hasil buku_kp ke bentuk umum ----------
  function perlakuan(kat) { return /rusak|hilang/i.test(kat) ? 'Kerugian' : (kat === 'Selisih hitung stok' || kat === 'Lainnya') ? 'Selisih hitung, perlu ditinjau' : 'Bukan kerugian'; }
  function dariKp(d) {
    var T = { mq: 0, mh: 0, jq: 0, jv: 0, jh: 0, tq: 0, tv: 0 };
    (d.bulan || []).forEach(function (b) { Object.keys(T).forEach(function (k) { T[k] += n0(b[k]); }); });
    var urut = ['Barang kembali', 'Barang rusak', 'Uang dikembalikan, barang tidak kembali'], R = {}, no = {}, lain = { tolak: 0, proses: 0 };
    urut.forEach(function (k) { R[k] = { q: 0, v: 0, h: 0, tk: 0 }; });
    (d.retur || []).forEach(function (r) {
      if (r.st !== 'Disetujui') { if (!no[r.no]) { no[r.no] = 1; if (r.st === 'Masih diproses') lain.proses++; else lain.tolak++; } return; }
      if (!R[r.kel]) { R[r.kel] = { q: 0, v: 0, h: 0, tk: 0 }; urut.push(r.kel); }
      var x = R[r.kel];
      x.q += n0(r.q); x.v += n0(r.v); x.h += n0(r.q) * n0(r.hp); if (!r.k || !n0(r.hp)) x.tk += n0(r.q);
    });
    var rt = { q: 0, v: 0 }; urut.forEach(function (k) { rt.q += R[k].q; rt.v += R[k].v; });
    var K = {}, awal = 0, rugiSes = 0, rugiSesQ = 0, tk = 0, tl = 0;
    (d.sesuai || []).forEach(function (s) {
      if (s.kat === 'Penetapan stok awal') { awal++; return; }
      var x = K[s.kat] || (K[s.kat] = { n: 0, pq: 0, ph: 0, mq: 0, mh: 0 }), sel = n0(s.sel), v = sel * n0(s.hp), p = perlakuan(s.kat);
      x.n++; if (sel > 0) { x.pq += sel; x.ph += v; } else { x.mq += sel; x.mh += v; }
      if (p === 'Kerugian' && sel < 0) { rugiSes += v; rugiSesQ += sel; }
      if (p === 'Selisih hitung, perlu ditinjau') { if (sel < 0) tk += v; else tl += v; }
    });
    var rusak = R['Barang rusak'], laba = T.jv - T.jh;
    var cat = [];
    cat.push('Barang keluar dihitung dari pesanan toko Official yang sudah dikirim (tidak termasuk batal), dikurangi jumlah retur di file pesanan.');
    cat.push('Angka per bulan memakai tanggal barang dikirim. Laporan konsultan pajak memakai tanggal pesanan, jadi angka per bulannya bisa sedikit berbeda.');
    cat.push('Laba kotor = nilai jual dikurangi HPP. Belum dikurangi potongan marketplace, iklan, ongkir, dan biaya lain.');
    cat.push('HPP memakai angka master per ' + tgl(String(d.hpp_per || '').slice(0, 10)) + ', bukan HPP saat barang terjual.');
    if (T.tq) cat.push(angka(T.tq) + ' pcs terjual senilai ' + rp(T.tv) + ' belum punya HPP atau belum dipadankan ke kode barang, jadi HPP dan laba kotor belum memuatnya.');
    cat.push('Retur dikelompokkan dari alasan pembeli di marketplace, bukan pemeriksaan fisik. Kondisi barang yang kembali belum dicatat di sistem.');
    cat.push('Di luar retur yang disetujui: ' + angka(lain.tolak) + ' pengajuan ditolak atau dibatalkan, ' + angka(lain.proses) + ' masih diproses.');
    cat.push('Belum ada penyesuaian Kantor Packing yang dicatat dengan alasan "Barang rusak" atau "Barang hilang". Selisih hitung stok bukan otomatis kerugian.');
    if (awal) cat.push(angka(awal) + ' baris penetapan stok awal 31 Oktober 2026 tidak dihitung sebagai selisih.');
    return {
      ok: true, dari: d.dari, sampai: d.sampai, data_mulai: d.data_mulai,
      kpi: [
        { l: 'Barang masuk dari Gudang Utama', v: T.mq, t: 'n', sl: 'Nilai HPP', sv: T.mh, st: 'r' },
        { l: 'Barang keluar terjual', v: T.jq, t: 'n', sl: 'Nilai jual', sv: T.jv, st: 'r' },
        { l: 'HPP barang terjual', v: T.jh, t: 'r', sl: 'Laba kotor (' + persen(laba, T.jv) + ')', sv: laba, st: 'r' },
        { l: 'Retur & refund disetujui', v: rt.q, t: 'n', sl: 'Uang dikembalikan', sv: rt.v, st: 'r' },
        { l: 'Kerugian tercatat (nilai HPP)', v: rusak.h + Math.abs(rugiSes), t: 'r', rugi: true, sl: 'Retur dengan alasan rusak ' + angka(rusak.q) + ' pcs, penyesuaian rusak/hilang ' + angka(Math.abs(rugiSesQ)) + ' pcs', sv: null, st: 't' },
        { l: 'Selisih kurang hitung stok (perlu ditinjau)', v: Math.abs(tk), t: 'r', tinjau: true, sl: 'Selisih lebih', sv: tl, st: 'r' }
      ],
      tabel: [
        { judul: 'Per bulan', kol: [['Bulan', 'b'], ['Masuk (pcs)', 'N'], ['Nilai HPP masuk', 'R'], ['Terjual (pcs)', 'N'], ['Nilai jual', 'R'], ['HPP terjual', 'R'], ['Laba kotor', 'R']],
          baris: (d.bulan || []).map(function (b) { return [b.b, n0(b.mq), n0(b.mh), n0(b.jq), n0(b.jv), n0(b.jh), n0(b.jv) - n0(b.jh)]; }) },
        { judul: 'Barang keluar per marketplace', kol: [['Marketplace', 't'], ['Terjual (pcs)', 'N'], ['Nilai jual', 'R'], ['HPP', 'R'], ['Laba kotor', 'R']],
          baris: (d.saluran || []).map(function (s) { return [s.pf, n0(s.q), n0(s.v), n0(s.h), n0(s.v) - n0(s.h)]; }) },
        { judul: 'Per barang', cari: true, batas: 25, ket: 'Harga jual dan HPP memakai angka master saat ini. Nilai jual = harga setelah diskon di marketplace.',
          kol: [['Kode', 't'], ['Nama barang', 't'], ['Harga jual', 'r'], ['HPP', 'r'], ['Masuk', 'N'], ['Terjual', 'N'], ['Nilai jual', 'R'], ['HPP terjual', 'R'], ['Laba kotor', 'R'], ['Retur', 'N'], ['Selisih lebih', 'N'], ['Selisih kurang', 'N']],
          baris: (d.barang || []).map(function (b) { var hj = n0(b.jq) * n0(b.hp); return [b.k, b.n, n0(b.hj), n0(b.hp), n0(b.mq), n0(b.jq), n0(b.jv), hj, n0(b.hp) ? n0(b.jv) - hj : 0, n0(b.rq), n0(b.sp), n0(b.sm)]; }) },
        { judul: 'Retur & refund yang disetujui', ket: 'Nilai HPP hanya untuk barang yang produknya dikenali.',
          kol: [['Kelompok', 't'], ['Barang (pcs)', 'N'], ['Uang dikembalikan', 'R'], ['Nilai HPP', 'R'], ['Belum bisa dinilai (pcs)', 'N']],
          baris: urut.map(function (k) { return [k, R[k].q, R[k].v, R[k].h, R[k].tk]; }) },
        { judul: 'Rincian retur & refund', lipat: true,
          kol: [['Tanggal', 'd'], ['Marketplace', 't'], ['No retur', 't'], ['Kode', 't'], ['Produk', 't'], ['Alasan pembeli', 't'], ['Kelompok', 't'], ['Status', 't'], ['Jml', 'N'], ['Uang dikembalikan', 'R'], ['Nilai HPP', 'R']],
          baris: (d.retur || []).map(function (r) { return [r.t, r.pf, r.no, r.k || '', String(r.n || '').slice(0, 70), r.al, r.kel, r.st, n0(r.q), n0(r.v), n0(r.q) * n0(r.hp)]; }) },
        { judul: 'Penyesuaian stok per alasan', ket: 'Hanya alasan rusak atau hilang yang dihitung kerugian. Selisih hitung stok ditampilkan terpisah karena bisa berasal dari salah hitung atau stok awal yang kurang tepat.',
          kol: [['Kelompok alasan', 't'], ['Baris', 'N'], ['Lebih (pcs)', 'N'], ['Nilai lebih', 'R'], ['Kurang (pcs)', 'N'], ['Nilai kurang', 'R'], ['Perlakuan', 't']],
          baris: Object.keys(K).sort().map(function (k) { var x = K[k]; return [k, x.n, x.pq, x.ph, x.mq, x.mh, perlakuan(k)]; }) },
        { judul: 'Rincian penyesuaian stok', lipat: true,
          kol: [['Tanggal', 'd'], ['Kode', 't'], ['Nama barang', 't'], ['Warna', 't'], ['Kelompok', 't'], ['Alasan', 't'], ['Selisih', 'N'], ['Nilai HPP', 'R']],
          baris: (d.sesuai || []).filter(function (s) { return s.kat !== 'Penetapan stok awal'; }).map(function (s) { return [s.t, s.k, s.n, s.w, s.kat, s.al, n0(s.sel), n0(s.sel) * n0(s.hp)]; }) },
        { judul: 'Produk terjual yang belum punya HPP', lipat: true,
          kol: [['Produk di marketplace', 't'], ['Variasi', 't'], ['Kode', 't'], ['Terjual (pcs)', 'N'], ['Nilai jual', 'R']],
          baris: (d.tanpa || []).map(function (t) { return [t.n, t.vr, t.k || 'belum dipadankan', n0(t.q), n0(t.v)]; }) }
      ],
      catatan: cat
    };
  }

  var CSS = '.bk{max-width:1080px}.bk .seg{display:flex;flex-wrap:wrap;gap:6px;margin:0 0 12px}' +
    '.bk .seg button{border:1px solid #d7dde8;background:#fff;border-radius:999px;padding:7px 13px;font:inherit;font-size:13.5px;font-weight:600;color:#33415c;cursor:pointer}' +
    '.bk .seg button.on{background:#0C1F40;border-color:#0C1F40;color:#fff}' +
    '.bk .alat{display:flex;flex-wrap:wrap;gap:8px;align-items:flex-end;margin-bottom:6px}.bk .alat label{font-size:12.5px;font-weight:600;color:#5b6577;display:flex;flex-direction:column;gap:4px}' +
    '.bk .alat input{border:1px solid #d7dde8;border-radius:10px;padding:8px 10px;font:inherit;font-size:14px}' +
    '.bk .tb{border:1px solid #d7dde8;background:#fff;border-radius:10px;padding:9px 13px;font:inherit;font-size:13.5px;font-weight:600;color:#0C1F40;cursor:pointer}' +
    '.bk .tb.pri{background:#0C1F40;border-color:#0C1F40;color:#fff}.bk .tb[disabled]{opacity:.55}' +
    '.bk .cepat{display:flex;flex-wrap:wrap;gap:6px;margin:4px 0 14px}.bk .cepat button{border:0;background:#eef2f8;border-radius:8px;padding:6px 10px;font:inherit;font-size:12.5px;color:#33415c;cursor:pointer}' +
    '.bk .kpi{display:grid;grid-template-columns:repeat(auto-fit,minmax(230px,1fr));gap:10px;margin-bottom:14px}' +
    '.bk .kpi > div{background:#fff;border:1px solid #e3e7ee;border-radius:14px;padding:13px 15px}.bk .kpi small{display:block;font-size:12.5px;color:#5b6577;font-weight:600}' +
    '.bk .kpi b{display:block;font-size:20px;margin:3px 0 2px;color:#0C1F40;font-variant-numeric:tabular-nums}.bk .kpi span{font-size:12.5px;color:#5b6577;line-height:1.4;display:block}' +
    '.bk .kpi .rugi b{color:#B42318}.bk .kpi .tinjau b{color:#9A5B00}' +
    '.bk .kt{background:#fff;border:1px solid #e3e7ee;border-radius:14px;padding:14px 16px;margin-bottom:12px}.bk .kt h3{margin:0 0 4px;font-size:16px}' +
    '.bk .kt h3 small{font-weight:500;font-size:12.5px;color:#7a8496;margin-left:6px}' +
    '.bk .ket{font-size:12.5px;color:#5b6577;margin:0 0 10px;line-height:1.45}' +
    '.bk .gs{overflow-x:auto}.bk table{width:100%;border-collapse:collapse;font-size:13.5px}.bk th{text-align:left;font-size:12px;color:#5b6577;font-weight:700;padding:7px 8px;border-bottom:1px solid #e3e7ee;vertical-align:bottom}' +
    '.bk td{padding:7px 8px;border-bottom:1px solid #f0f2f6;vertical-align:top}.bk td.r,.bk th.r{text-align:right;font-variant-numeric:tabular-nums}.bk td.r{white-space:nowrap}' +
    '.bk tr.tot td{font-weight:700;border-top:1px solid #cfd6e2;border-bottom:0}' +
    '.bk .min{color:#B42318}.bk .lk{border:0;background:none;color:#1E5FA8;text-decoration:underline;padding:0;font:inherit;font-size:13px;cursor:pointer}' +
    '.bk .wr{background:#fff8ec;border:1px solid #f3c98b;color:#5c3b00;border-radius:12px;padding:11px 14px;font-size:13px;line-height:1.55;margin-bottom:12px}.bk .wr b{display:block;margin-bottom:3px}' +
    '.bk .cr{border:1px solid #d7dde8;border-radius:10px;padding:8px 10px;font:inherit;font-size:14px;width:100%;max-width:320px;margin-bottom:8px}.bk .ksg2{color:#7a8496;font-size:13px;margin:0}';

  // ---------- tampilan ----------
  function gambar() {
    var el = S.el; if (!el) return;
    if (!document.getElementById('bkCss')) { var st = document.createElement('style'); st.id = 'bkCss'; st.textContent = CSS; document.head.appendChild(st); }
    var d = dataKini();
    var h = '<div class="bk"><div class="seg">' + FORM.map(function (f) { return '<button type="button" data-bkt="' + f.k + '"' + (f.k === S.tab ? ' class="on"' : '') + '>' + esc(f.nm) + '</button>'; }).join('') + '</div>';
    h += '<div class="alat"><label>Dari<input type="date" id="bkDari" value="' + esc(S.dari) + '"></label><label>Sampai<input type="date" id="bkSampai" value="' + esc(S.sampai) + '"></label>' +
      '<button type="button" class="tb pri" data-bk="muat">Tampilkan</button>' +
      '<button type="button" class="tb" data-bk="excel"' + (d && !S.sibuk ? '' : ' disabled') + '>' + (S.sibuk === 'excel' ? 'Menyiapkan...' : 'Unduh Excel') + '</button>' +
      '<button type="button" class="tb" data-bk="pdf"' + (d && !S.sibuk ? '' : ' disabled') + '>' + (S.sibuk === 'pdf' ? 'Menyiapkan...' : 'Unduh PDF') + '</button></div>';
    h += '<div class="cepat"><button type="button" data-bkc="bulan">Bulan ini</button><button type="button" data-bkc="lalu">Bulan lalu</button><button type="button" data-bkc="tiga">3 bulan terakhir</button><button type="button" data-bkc="tahun">Tahun ini</button></div>';
    if (S.pesan) h += '<div class="wr">' + esc(S.pesan) + '</div>';
    if (S.memuat) h += '<div class="kt">Menghitung laporan...</div>';
    else if (d) h += isi(d);
    el.innerHTML = h + '</div>';
  }
  function kpiHtml(k) {
    var nilai = k.t === 'r' ? rp(k.v) : angka(k.v) + (k.satuan === undefined ? ' pcs' : k.satuan);
    var sub = k.sl ? esc(k.sl) + (k.sv == null ? '' : ' ' + (k.st === 'r' ? rp(k.sv) : angka(k.sv))) : '';
    return '<div' + (k.rugi ? ' class="rugi"' : k.tinjau ? ' class="tinjau"' : '') + '><small>' + esc(k.l) + '</small><b>' + nilai + '</b>' + (sub ? '<span>' + sub + '</span>' : '') + '</div>';
  }
  function tabelHtml(tb, i) {
    var id = S.tab + ':' + i, n = tb.baris.length;
    if (tb.lipat && !S.buka[id]) return '<div class="kt"><h3>' + esc(tb.judul) + '<small>' + angka(n) + ' baris</small></h3>' +
      (n ? '<button type="button" class="lk" data-bkb="' + id + '">Tampilkan rincian</button>' : '<p class="ksg2">Tidak ada data pada periode ini.</p>') + '</div>';
    var q = (S.cari[id] || '').trim().toLowerCase();
    var L = q ? tb.baris.filter(function (r) { return r.join(' ').toLowerCase().indexOf(q) !== -1; }) : tb.baris;
    var tampil = tb.batas && !q && !S.semua[id] ? L.slice(0, tb.batas) : L, tot = totalBaris(tb);
    if (tot && tampil.length < tb.baris.length) tot = tot.map(function (v) { return v === 'Total' ? 'Total semua ' + angka(tb.baris.length) + ' baris' : v; });
    var h = '<div class="kt"><h3>' + esc(tb.judul) + (tb.lipat || tb.batas ? '<small>' + angka(n) + ' baris</small>' : '') + '</h3>' + (tb.ket ? '<p class="ket">' + esc(tb.ket) + '</p>' : '');
    if (!n) return h + '<p class="ksg2">Tidak ada data pada periode ini.</p></div>';
    if (tb.cari) h += '<input class="cr" data-bkq="' + id + '" placeholder="Cari di tabel ini" value="' + esc(S.cari[id] || '') + '">';
    h += '<div class="gs"><table><tr>' + tb.kol.map(function (k) { return '<th' + (numerik(k[1]) ? ' class="r"' : '') + '>' + esc(k[0]) + '</th>'; }).join('') + '</tr>' +
      tampil.map(function (r) {
        return '<tr>' + tb.kol.map(function (k, j) { var t = k[1], v = r[j]; return '<td' + (numerik(t) ? ' class="r' + (n0(v) < 0 ? ' min' : '') + '"' : (t === 'd' || t === 'b') ? ' style="white-space:nowrap"' : '') + '>' + esc(selTeks(v, t)) + '</td>'; }).join('') + '</tr>';
      }).join('') +
      (tot && !q ? '<tr class="tot">' + tb.kol.map(function (k, j) { return '<td' + (numerik(k[1]) ? ' class="r"' : '') + '>' + (tot[j] == null ? '' : esc(typeof tot[j] === 'string' ? tot[j] : selTeks(tot[j], k[1]))) + '</td>'; }).join('') + '</tr>' : '') +
      '</table></div>';
    var kaki = [];
    if (tb.batas && !q && L.length > tb.batas) kaki.push('<button type="button" class="lk" data-bks="' + id + '">' + (S.semua[id] ? 'Tampilkan ' + tb.batas + ' teratas saja' : 'Tampilkan semua ' + angka(L.length) + ' baris') + '</button>');
    if (tb.lipat) kaki.push('<button type="button" class="lk" data-bkb="' + id + '">Sembunyikan rincian</button>');
    if (q) kaki.push('<span class="ksg2">' + angka(L.length) + ' baris cocok. Total tidak ditampilkan saat mencari.</span>');
    return h + (kaki.length ? '<p style="margin:10px 0 0;display:flex;gap:14px;flex-wrap:wrap">' + kaki.join('') + '</p>' : '') + '</div>';
  }
  function isi(d) {
    var h = '', mulai = d.data_mulai ? String(d.data_mulai).slice(0, 10) : '';
    if (mulai && String(d.dari) < mulai) h += '<div class="wr"><b>Data bagian ini baru ada sejak ' + esc(tgl(mulai)) + '.</b>Sebelum tanggal itu belum dicatat di sistem, jadi periode sebelumnya kosong.</div>';
    h += '<div class="kpi">' + (d.kpi || []).map(kpiHtml).join('') + '</div>';
    h += (d.tabel || []).map(tabelHtml).join('');
    if ((d.catatan || []).length) h += '<div class="wr"><b>Yang perlu diketahui saat membaca laporan ini</b>' + d.catatan.map(function (c) { return '&bull; ' + esc(c); }).join('<br>') + '</div>';
    return h;
  }

  // ---------- muat ----------
  async function muat(paksa) {
    var a = document.getElementById('bkDari'), b = document.getElementById('bkSampai');
    if (a && a.value) S.dari = a.value; if (b && b.value) S.sampai = b.value;
    if (S.sampai < S.dari) { S.pesan = 'Tanggal "Sampai" lebih awal dari "Dari".'; gambar(); return; }
    var k = kunci(), f = formKini();
    if (S.data[k] && !paksa) { S.pesan = ''; gambar(); return; }
    if (S.memuat) return;
    S.memuat = true; S.pesan = ''; gambar();
    try {
      var r = await S.sb.rpc(f.rpc, { p_dari: S.dari, p_sampai: S.sampai });
      if (r.error) throw new Error(r.error.message);
      if (!r.data || !r.data.ok) S.pesan = (r.data && r.data.pesan) || 'Laporan gagal dimuat.';
      else S.data[k] = f.k === 'kp' ? dariKp(r.data) : r.data;
    } catch (e) { S.pesan = 'Laporan gagal dimuat: ' + e.message + '. Coba tekan Tampilkan sekali lagi.'; }
    S.memuat = false;
    if (kunci() === k) gambar(); else { S.pesan = ''; muat(); }
  }
  function cepat(k) {
    var h = hariIni(), y = Number(h.slice(0, 4)), m = Number(h.slice(5, 7));
    var bln = function (yy, mm) { while (mm < 1) { mm += 12; yy--; } return yy + '-' + ('0' + mm).slice(-2); };
    if (k === 'bulan') { S.dari = bln(y, m) + '-01'; S.sampai = h; }
    else if (k === 'lalu') { S.dari = bln(y, m - 1) + '-01'; S.sampai = akhirBulan(bln(y, m - 1)); }
    else if (k === 'tiga') { S.dari = bln(y, m - 2) + '-01'; S.sampai = h; }
    else { S.dari = y + '-01-01'; S.sampai = h; }
    gambar(); muat();
  }

  // ---------- unduh ----------
  function muatSkrip(urls) {
    return new Promise(function (ok, gagal) {
      var i = 0;
      (function coba() {
        if (i >= urls.length) return gagal(new Error('Pustaka unduhan gagal dimuat. Periksa internet lalu coba lagi.'));
        var s = document.createElement('script'); s.src = urls[i++]; s.onload = function () { ok(); }; s.onerror = coba; document.head.appendChild(s);
      })();
    });
  }
  function unduhBlob(blob, nama) {
    var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = nama; document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
  }
  function namaFile(d, ext) { return 'Pembukuan ' + formKini().file + ' ' + d.dari + ' sd ' + d.sampai + '.' + ext; }
  function periodeTeks(d) { return 'Periode ' + tgl(d.dari) + ' s/d ' + tgl(d.sampai) + ' - dibuat ' + tgl(hariIni()); }
  function kpiSub(k) { return k.sl ? k.sl + (k.sv == null ? '' : ' ' + (k.st === 'r' ? rp(k.sv) : angka(k.sv))) : ''; }
  function kpiBaris(k) { return [k.l, k.t === 'r' ? rp(k.v) : angka(k.v) + (k.satuan === undefined ? ' pcs' : k.satuan), kpiSub(k)]; }

  async function excel(d) {
    if (!window.ExcelJS) await muatSkrip(['https://cdnjs.cloudflare.com/ajax/libs/exceljs/4.4.0/exceljs.min.js', 'https://cdn.jsdelivr.net/npm/exceljs@4.4.0/dist/exceljs.min.js']);
    var wb = new ExcelJS.Workbook(), NAVY = 'FF0C1F40', ABU = 'FF6B7380', f = formKini(), dipakai = {};
    wb.creator = 'manajemen Moscow Supplies'; wb.created = new Date();
    var kop = function (ws, teks) { ws.addRow([PT]).font = { bold: true, size: 12 }; ws.addRow([teks]).font = { bold: true, size: 11 }; ws.addRow([periodeTeks(d)]).font = { color: { argb: ABU }, size: 9 }; ws.addRow([]); };
    var s0 = wb.addWorksheet('Ringkasan');
    kop(s0, f.judul);
    s0.columns = [{ width: 46 }, { width: 24 }, { width: 70 }];
    (d.kpi || []).forEach(function (k) {
      var r = s0.addRow([k.l, n0(k.v), kpiSub(k)]);
      r.getCell(1).font = { bold: true }; r.getCell(2).numFmt = k.t === 'r' ? '"Rp" #,##0;-"Rp" #,##0;"Rp" 0' : '#,##0.###';
      r.getCell(2).font = k.rugi ? { bold: true, color: { argb: 'FFB42318' } } : { bold: true };
    });
    s0.addRow([]);
    if ((d.catatan || []).length) {
      s0.addRow(['Yang perlu diketahui saat membaca laporan ini']).font = { bold: true };
      d.catatan.forEach(function (c) {
        var r = s0.addRow(['- ' + c]); s0.mergeCells(r.number, 1, r.number, 3);
        r.getCell(1).alignment = { wrapText: true, vertical: 'top' }; r.height = Math.max(15, Math.ceil(c.length / 125) * 14); r.font = { size: 10 };
      });
      s0.addRow([]);
    }
    s0.addRow(['Isi berkas ini']).font = { bold: true };
    (d.tabel || []).forEach(function (tb, i) { s0.addRow(['Lembar ' + (i + 2) + ': ' + tb.judul, tb.baris.length, 'baris']); });
    (d.tabel || []).forEach(function (tb) {
      var nm = tb.judul.replace(/[\\\/\?\*\[\]:]/g, ' ').slice(0, 28), x = nm, c = 2; while (dipakai[x.toLowerCase()]) x = nm + ' ' + (c++); dipakai[x.toLowerCase()] = 1;
      var ws = wb.addWorksheet(x); kop(ws, f.judul + ' - ' + tb.judul);
      if (tb.ket) { ws.addRow([tb.ket]).font = { italic: true, size: 9, color: { argb: ABU } }; ws.addRow([]); }
      var hr = ws.addRow(tb.kol.map(function (k) { return k[0]; })); hr.height = 30;
      hr.eachCell(function (cl) { cl.font = { bold: true, color: { argb: 'FFFFFFFF' } }; cl.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: NAVY } }; cl.alignment = { vertical: 'middle', wrapText: true }; });
      ws.views = [{ state: 'frozen', ySplit: hr.number }];
      tb.baris.forEach(function (r) { ws.addRow(tb.kol.map(function (k, j) { return selExcel(r[j], k[1]); })); });
      var tot = totalBaris(tb); if (tot) ws.addRow(tot.map(function (v) { return v == null ? '' : v; })).font = { bold: true };
      tb.kol.forEach(function (k, j) {
        var col = ws.getColumn(j + 1), maks = k[0].length;
        tb.baris.slice(0, 300).forEach(function (r) { var p = String(selTeks(r[j], k[1])).length; if (p > maks) maks = p; });
        col.width = Math.min(Math.max(maks + 2, numerik(k[1]) ? 14 : 10), 48);
        if (numerik(k[1])) col.numFmt = (k[1] === 'r' || k[1] === 'R') ? '#,##0;-#,##0;' : '#,##0.###;-#,##0.###;';
      });
    });
    var buf = await wb.xlsx.writeBuffer();
    unduhBlob(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), namaFile(d, 'xlsx'));
  }

  async function pdf(d) {
    if (!(window.jspdf && window.jspdf.jsPDF)) await muatSkrip(['https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js', 'https://cdn.jsdelivr.net/npm/jspdf@2.5.1/dist/jspdf.umd.min.js']);
    if (!(window.jspdf.jsPDF.API && window.jspdf.jsPDF.API.autoTable))
      await muatSkrip(['https://cdnjs.cloudflare.com/ajax/libs/jspdf-autotable/3.8.2/jspdf.plugin.autotable.min.js', 'https://cdn.jsdelivr.net/npm/jspdf-autotable@3.8.2/dist/jspdf.plugin.autotable.min.js']);
    var doc = new window.jspdf.jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' }), NAVY = [12, 31, 64], f = formKini(), L = 14, lebar = 297 - 2 * L;
    doc.setFont('helvetica', 'bold'); doc.setFontSize(14); doc.text(f.judul, L, 14);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.setTextColor(107, 115, 128); doc.text(PT + ' - ' + periodeTeks(d), L, 19); doc.setTextColor(0);
    var gaya = { styles: { fontSize: 8, cellPadding: 1.5, overflow: 'linebreak' }, headStyles: { fillColor: NAVY, textColor: 255, fontSize: 8 }, margin: { left: L, right: L, bottom: 14 } };
    doc.autoTable(Object.assign({}, gaya, { startY: 24, head: [['Ringkasan', 'Jumlah', 'Keterangan']], body: (d.kpi || []).map(kpiBaris),
      columnStyles: { 0: { cellWidth: 85, fontStyle: 'bold' }, 1: { cellWidth: 50, halign: 'right', fontStyle: 'bold' } },
      didParseCell: function (c) { if (c.section === 'head' && c.column.index === 1) c.cell.styles.halign = 'right'; } }));
    var y = doc.lastAutoTable.finalY + 6;
    if ((d.catatan || []).length) {
      doc.setFontSize(9); doc.setFont('helvetica', 'bold'); doc.text('Yang perlu diketahui saat membaca laporan ini', L, y); y += 4.5;
      doc.setFont('helvetica', 'normal'); doc.setFontSize(8); doc.setTextColor(70, 78, 92);
      d.catatan.forEach(function (c) { var br = doc.splitTextToSize('- ' + c, lebar); if (y + br.length * 3.6 > 195) { doc.addPage(); y = 14; } doc.text(br, L, y); y += br.length * 3.6 + 0.8; });
      doc.setTextColor(0); y += 3;
    }
    var lewat = [];
    (d.tabel || []).forEach(function (tb) {
      if (!tb.baris.length) return;
      if (tb.lipat && tb.baris.length > 150) { lewat.push(tb.judul + ' (' + angka(tb.baris.length) + ' baris)'); return; }
      if (y > 165) { doc.addPage(); y = 14; }
      doc.setFont('helvetica', 'bold'); doc.setFontSize(10.5); doc.text(tb.judul, L, y); doc.setFont('helvetica', 'normal'); y += 2;
      var tot = totalBaris(tb), cs = {};
      tb.kol.forEach(function (k, j) { if (numerik(k[1])) cs[j] = { halign: 'right' }; });
      var body = tb.baris.map(function (r) { return tb.kol.map(function (k, j) { return selTeks(r[j], k[1]); }); });
      if (tot) body.push(tot.map(function (v, j) { return v == null ? '' : (typeof v === 'string' ? v : selTeks(v, tb.kol[j][1])); }));
      // kolom angka cukup lebar supaya rupiah tidak terpotong ke baris baru
      doc.setFontSize(8); doc.setFont('helvetica', 'bold');
      tb.kol.forEach(function (k, j) { if (!numerik(k[1])) return; var m = 0; body.forEach(function (r) { var w = doc.getTextWidth(String(r[j] || '')); if (w > m) m = w; }); cs[j].minCellWidth = m + 3.6; });
      doc.setFont('helvetica', 'normal');
      doc.autoTable(Object.assign({}, gaya, { startY: y + 1, head: [tb.kol.map(function (k) { return k[0]; })], body: body, columnStyles: cs,
        didParseCell: function (c) {
          if (c.section === 'head' && numerik(tb.kol[c.column.index][1])) c.cell.styles.halign = 'right';
          if (tot && c.section === 'body' && c.row.index === body.length - 1) c.cell.styles.fontStyle = 'bold';
        } }));
      y = doc.lastAutoTable.finalY + 8;
    });
    if (lewat.length) {
      if (y > 190) { doc.addPage(); y = 14; }
      doc.setFontSize(8); doc.setTextColor(107, 115, 128);
      doc.text(doc.splitTextToSize('Rincian panjang hanya ada di unduhan Excel: ' + lewat.join('; ') + '.', lebar), L, y); doc.setTextColor(0);
    }
    var hal = doc.getNumberOfPages();
    for (var i = 1; i <= hal; i++) { doc.setPage(i); doc.setFontSize(7.5); doc.setTextColor(140); doc.text(f.judul + ' - halaman ' + i + ' dari ' + hal, 297 - L, 204, { align: 'right' }); }
    doc.save(namaFile(d, 'pdf'));
  }
  async function unduh(jenis) {
    var d = dataKini(); if (!d || S.sibuk) return;
    S.sibuk = jenis; S.pesan = ''; gambar();
    try { if (jenis === 'excel') await excel(d); else await pdf(d); }
    catch (e) { S.pesan = 'Unduhan gagal: ' + e.message; }
    S.sibuk = ''; gambar();
  }

  function pasang(el) {
    if (el.__bk) return; el.__bk = true;
    el.addEventListener('click', function (e) {
      var x = e.target.closest('[data-bkt]'); if (x) { S.tab = x.getAttribute('data-bkt'); S.pesan = ''; gambar(); muat(); return; }
      x = e.target.closest('[data-bkc]'); if (x) { cepat(x.getAttribute('data-bkc')); return; }
      x = e.target.closest('[data-bkb]'); if (x) { var id = x.getAttribute('data-bkb'); S.buka[id] = !S.buka[id]; gambar(); return; }
      x = e.target.closest('[data-bks]'); if (x) { var id2 = x.getAttribute('data-bks'); S.semua[id2] = !S.semua[id2]; gambar(); return; }
      x = e.target.closest('[data-bk]'); if (!x || x.disabled) return;
      var a = x.getAttribute('data-bk');
      if (a === 'muat') muat(true); else if (a === 'excel' || a === 'pdf') unduh(a);
    });
    el.addEventListener('input', function (e) {
      var id = e.target.getAttribute && e.target.getAttribute('data-bkq'); if (!id) return;
      S.cari[id] = e.target.value; var pos = e.target.selectionStart; gambar();
      var c = el.querySelector('[data-bkq="' + id + '"]'); if (c) { c.focus(); try { c.setSelectionRange(pos, pos); } catch (x) { } }
    });
  }
  window.Buku = {
    dariKp: dariKp, totalBaris: totalBaris,
    gambar: function (el, opsi) {
      S.el = el; S.sb = opsi.sb; pasang(el);
      if (!S.dari) { var h = hariIni(); S.dari = h.slice(0, 4) + '-01-01'; S.sampai = h; }
      gambar(); if (!dataKini() && !S.memuat) muat();
    }
  };
})();
