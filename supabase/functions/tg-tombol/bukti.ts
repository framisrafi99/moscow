// =====================================================================
// Robot Bukti Bayar Moscow (5 Nov 2026) — bagian dari Edge Function tg-tombol.
// Grup Telegram "Bukti Bayar Moscow": anggota mengirim foto / PDF / teks bukti pembayaran uang keluar.
// Robot: baca dengan AI (ANTHROPIC_API_KEY) -> cek bukti kembar -> cocokkan dengan accounting (bb_cocok)
//   - sudah ada (dari aplikasi / catatan lain): bukti ditempel (bb_tempel), tidak dicatat lagi
//   - belum ada: kartu ringkasan + tombol ✅ Catat / ✏️ Ubah / 🏦 Akun / 🏷️ Kategori / ❌ Bukan
//   - cocok dengan pengajuan / PO lokal yang BELUM dibayar: tombol ✅ Sudah dibayar (hanya pengirim) -> bb_bayar (= tombol Bayar Purchasing)
//   - Viory / Mike belanja barang: tunggu input aplikasi s.d. 3 hari (dicek tiap jam, periksaTunggu)
//   - pengajuan impor: kode I dari AI, atau (transfer tanpa rincian) centang pengajuan impor -> _impor_bayar_inti
//   - pindah dana antar akun Moscow (PT -> Belanja -> ShopeePay / Kas): dicatat Pindah (bb_catat_pindah), bukan pengeluaran
// Semua tombol hanya bisa ditekan oleh pengirim bukti atau akun Telegram manajemen Moscow Supplies.
// Perintah grup: /grup_bukti (manajemen, sekali) · /saya NAMA (tiap anggota, sekali)
// =====================================================================
import { encodeBase64 } from 'jsr:@std/encoding@1/base64';
import { buatBantu } from './bantu.ts';

// deno-lint-ignore no-explicit-any
type Any = any;
// 16 Nov 2026: Rekening Danamon ditambahkan; sebelumnya transfer dari Danamon ikut tercatat sebagai Rekening PT.
const AKUN = ['Rekening Belanja', 'ShopeePay', 'Kas Tunai', 'Rekening PT', 'Uang cash penjualan Toko Offline', 'Dana Shopee (belum cair)', 'Dana Tokopedia/TikTok (belum cair)', 'Rekening Danamon'];   // akun baru selalu di AKHIR: tombol memakai nomor urut
const KATEGORI = ['Pembelian bahan baku', 'Botol, stiker & kemasan', 'Pembelian barang impor', 'Ongkos kirim & ekspedisi', 'Listrik, air & internet',
  'Gaji & upah', 'Sewa tempat', 'Iklan & promosi', 'Perlengkapan & ATK', 'Transportasi & bensin', 'Pajak & perizinan', 'Pembelian aset / peralatan',
  'Biaya admin marketplace', 'Bayar pinjaman', 'Biaya lain-lain', 'Perbaikan & pemeliharaan', 'Pembagian laba (dividen)',
  'Konsumsi & entertainment', 'Pengembalian dana pembeli', 'Pembelian barang dagang lokal',
  'Jasa konsultan & profesional', 'Biaya admin bank', 'Langganan aplikasi'];   // kategori baru selalu di AKHIR: tombol memakai nomor urut
const BELANJA = ['Pembelian bahan baku', 'Botol, stiker & kemasan', 'Pembelian barang impor', 'Pembelian barang dagang lokal', 'Perlengkapan & ATK'];
const ANGGOTA = ['Junior', 'Mike', 'Viory', 'Daffa', 'Ronny', 'Iqbal'];
const MODEL = (Deno.env.get('BB_MODEL') || 'claude-sonnet-5-5').trim();
const MIKE_TANYA = 10000000;   // bukti Mike >= Rp 10 juta tanpa rekening yang terlihat: robot menanyakan Rekening PT atau Rekening Belanja

function esc(s: unknown) { return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
function t(v: unknown, n = 200) { return String(v ?? '').replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n); }
function rp(n: unknown) { return 'Rp ' + Math.round(Number(n) || 0).toLocaleString('id-ID'); }
function hariWita(ms = Date.now()) { return new Date(ms + 8 * 3600e3).toISOString().slice(0, 10); }
function tglId(d: string | null) { return d ? d.slice(8, 10) + '/' + d.slice(5, 7) + '/' + d.slice(0, 4) : '—'; }

function akunBawaan(nama: string, nominal: number) {
  if (nama === 'Junior') return 'Rekening Belanja';
  if (nama === 'Viory') return 'ShopeePay';
  if (nama === 'Mike') return nominal >= MIKE_TANYA ? '' : 'Rekening Belanja';   // nominal besar: robot menanyakan PT atau Belanja
  return '';
}
// Siapa yang sebenarnya membayar: caption "dibayar Junior" lebih dulu, lalu nama pemilik rekening yang terbaca di bukti.
const PEMBAYAR: [RegExp, string][] = [[/\b(junior|jun|francois)\b/i, 'Junior'], [/\b(mike|michael)\b/i, 'Mike'], [/\b(viory|fiori|vio)\b/i, 'Viory'],
  [/\b(daffa|dava|dafa)\b/i, 'Daffa'], [/\b(ronny|roni|rony)\b/i, 'Ronny'], [/\biqbal\b/i, 'Iqbal']];
const RE_DIBAYAR = /dibayar(?:\s+oleh)?\s+([a-z]+)/i;
function cocokNamaOrang(s: string) { for (const [re, n] of PEMBAYAR) if (re.test(s)) return n; return ''; }
function pembayarDari(caption: string, atasNama: string) {
  const m = RE_DIBAYAR.exec(caption || '');
  return (m && cocokNamaOrang(m[1])) || cocokNamaOrang(atasNama || '');
}
function akunDariTeks(s: string) {
  s = ' ' + s.toLowerCase() + ' ';
  if (/(kas|cash|tunai) ?toko/.test(s)) return 'Uang cash penjualan Toko Offline';
  if (/danamon|d-?bank/.test(s)) return 'Rekening Danamon';
  if (/rek(ening)?\.? ?pt\b|\bpt\b/.test(s)) return 'Rekening PT';
  if (/saldo ?penjual|saldo ?toko|dana ?shopee|seller ?balance/.test(s)) return /tiktok|tokopedia|toped/.test(s) ? 'Dana Tokopedia/TikTok (belum cair)' : 'Dana Shopee (belum cair)';
  if (/shopee ?pay|\bspay\b/.test(s)) return 'ShopeePay';
  if (/\b(cash|tunai|kas)\b/.test(s)) return 'Kas Tunai';
  if (/rek(ening)?\.? ?belanja|\btf\b|transfer|\bbca\b/.test(s)) return 'Rekening Belanja';
  return '';
}
function adaNominal(s: string) { return /(\d[\d.,]*\s*(k|rb|ribu|jt|juta)\b)|(\d{1,3}([.,]\d{3})+)|(\b\d{5,}\b)/i.test(s); }
function angka(s: string): number | null {
  const m = /(\d[\d.,]*)\s*(k|rb|ribu|jt|juta)?\b/i.exec(s.replace(/rp\.?\s*/ig, ''));
  if (!m) return null;
  let a = m[1], k = 1;
  const sat = (m[2] || '').toLowerCase();
  if (sat === 'k' || sat === 'rb' || sat === 'ribu') k = 1000; else if (sat === 'jt' || sat === 'juta') k = 1000000;
  if (k > 1) a = a.replace(',', '.'); else a = a.replace(/[.,](\d{3})/g, '$1').replace(',', '.');
  const n = Number(a) * k;
  return isFinite(n) && n > 0 ? Math.round(n) : null;
}

// Cocokkan bukti (bisa berisi beberapa barang) dengan barang yang dibayar lewat aplikasi: kombinasi 1-4 barang yang
// jumlahnya dekat dengan nominal bukti (maks. selisih 15%), diutamakan yang NAMA barangnya cocok dengan barang yang dibaca AI.
const BUKAN_KATA = new Set(['pcs', 'isi', 'set', 'dan', 'untuk', 'dengan', 'warna', 'ukuran', 'pack', 'pak', 'roll', 'liter', 'gram', 'grams', 'kg', 'ml']);
function kata(s: unknown) { return String(s ?? '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').split(' ').filter((w) => w.length >= 3 && !BUKAN_KATA.has(w) && !/^\d+$/.test(w)); }
function cariBarang(items: Any[], target: number, namaBukti: string[]) {
  const kb = new Set(namaBukti.flatMap(kata));
  const n = Math.min(items.length, 30), pick: Any[] = [];
  const cocokNama = (x: Any) => kata(x.n).some((w) => kb.has(w));
  let best: Any = null;
  const nilai = (sum: number, p: Any[]) => {
    const d = Math.abs(sum - target);
    if (d > target * 0.15) return;
    const skor = p.filter(cocokNama).length, semua = skor === p.length;
    if (!best || (semua && !best.semua) || (semua === best.semua && (skor > best.skor || (skor === best.skor && d < best.d)))) best = { d, sum, pick: p.slice(), skor, semua };
  };
  const rec = (start: number, sum: number) => {
    if (pick.length) nilai(sum, pick);
    if (pick.length === 4) return;
    for (let i = start; i < n; i++) {
      if (sum + Number(items[i].v) > target * 1.2) continue;
      pick.push(items[i]); rec(i + 1, sum + Number(items[i].v)); pick.pop();
    }
  };
  rec(0, 0);
  return best && best.skor > 0 ? best : null;
}

export function buatBukti(sb: Any, api: (m: string, isi: Any) => Promise<Any>, TOKEN: string, peran: (uid: unknown) => Promise<string>) {
  const bantu = buatBantu(sb, api);
  async function atur(kunci: string) { const r = await sb.from('bb_atur').select('nilai').eq('kunci', kunci).maybeSingle(); return r.data ? r.data.nilai : null; }
  async function anggota(uid: string) { const r = await sb.from('bb_anggota').select('nama').eq('uid', uid).maybeSingle(); return r.data ? String(r.data.nama) : ''; }
  async function sementara(k: string) {
    const r = await sb.from('tg_sementara').select('data,kedaluwarsa').eq('kunci', k).maybeSingle();
    return r.data && new Date(r.data.kedaluwarsa).getTime() > Date.now() ? r.data.data : null;
  }

  // ---------- AI ----------
  async function baca(isi: { data?: Uint8Array; mime?: string; teks: string; tglPesan: string; daftar?: Any[]; padanan?: Any[]; belum?: Any; album?: boolean }): Promise<Any> {
    const kunci = (Deno.env.get('ANTHROPIC_API_KEY') || '').trim();
    if (!kunci) return { galat: 'kunci' };
    // 19 Des 2026: nomor rekening Moscow dibaca dari bb_atur 'rekening_moscow' (tidak lagi ditulis di kode / repo publik).
    const rek = (await atur('rekening_moscow')) || {};
    const rekBelanja = t(rek.belanja || 'rekening BCA atas nama pribadi Junior (Francois Junior Bogaard)', 80), rekPt = t(rek.pt || 'rekening BCA', 60);
    const daftar = (isi.daftar || []).map((x: Any, i: number) => 'B' + (i + 1) + ' = ' + t(x.n, 60) + ' · Rp ' + Math.round(Number(x.v) || 0)).join('\n');
    const bp = ((isi.belum && isi.belum.p) || []).map((x: Any, i: number) => 'P' + (i + 1) + ' = ' + t(x.n, 60) + ' · ' + x.q + ' ' + x.s + (Number(x.h) > 0 ? ' · perkiraan Rp ' + Math.round(Number(x.h)) + '/' + x.s : '')).join('\n');
    const bi = ((isi.belum && isi.belum.i) || []).map((x: Any, i: number) => 'I' + (i + 1) + ' = ' + t(x.n, 60) + ' · ' + x.q + ' ' + x.s + (Number(x.h) > 0 ? ' · perkiraan Rp ' + Math.round(Number(x.h)) + '/' + x.s : '')).join('\n');
    const bo = ((isi.belum && isi.belum.o) || []).map((x: Any, i: number) => 'O' + (i + 1) + ' = PO ' + x.no + ' ' + t(x.sup, 40) + ' · total Rp ' + x.tot).join('\n');
    const pdn = (isi.padanan || []).map((x: Any) => '"' + t(x.nota, 60) + '" = "' + t(x.sistem, 60) + '"').join('; ');
    const perintah ='Kamu membaca bukti pengeluaran uang perusahaan Moscow Supplies (PT Toentoenan Langkah Elohim, Bali). Hari ini ' + isi.tglPesan +
      ' (WITA); bukti dikirim hari ini, jadi tahun yang tidak tertulis = tahun ini.\n' +
      (isi.album ? 'Foto ini bagian dari satu kiriman berisi beberapa foto (misalnya beberapa nota + satu bukti transfer). Baca HANYA foto ini: nominal, barang dan dokumen dari foto ini saja; caption berlaku untuk seluruh kiriman.\n' : '') +
      (isi.teks ? 'Caption / pesan pengirim: "' + isi.teks + '"\n' +
        // 15 Des 2026: caption adalah keterangan dari orang yang membayar; dulu sering diabaikan ("Pulsa listrik kantor" tercatat Biaya lain-lain).
        'Caption itu ditulis orang yang membayar dan menjelaskan UNTUK APA uangnya. Kalau caption menyebut tujuan / barang / keperluan, ' +
        'ringkasan WAJIB memuat keperluan itu (boleh ditambah rincian dari bukti) dan kategori dipilih sesuai keperluan di caption, ' +
        'bukan "Biaya lain-lain". Caption yang hanya berisi saluran bayar (mis. "tf belanja", "shopee", "kas") atau nama pembayar tidak dianggap keperluan.\n' : '') +
      'Jawab HANYA dengan JSON (tanpa teks lain):\n' +
      '{"bukti":true|false, "belum_bayar":true|false, "nominal":angka total yang dibayar (rupiah, bulat), "tanggal":"YYYY-MM-DD" atau null, "tgl_invoice":"YYYY-MM-DD" atau null, ' +
      '"penerima":"toko / penerima", "ringkasan":"apa yang dibayar, singkat, maks 110 huruf, bahasa Indonesia", "kategori":"salah satu kategori", ' +
      '"sumber":"Rekening Belanja|Rekening PT|Rekening Danamon|ShopeePay|Kas Tunai|Dana Shopee (belum cair)|Dana Tokopedia/TikTok (belum cair)|" , "ref":"nomor referensi / no pesanan atau \\"\\"", "barang":[{"nama":"nama barang","total":angka}], "sistem":[{"kode":"B1|P1|I1|O1","nota":"nama barang di bukti","total":angka}], "pindah":null atau {"dari":"akun asal","ke":"akun tujuan","biaya":angka biaya admin}, ' +
      '"jenis_bayar":"transfer_bank|shopeepay|tunai|lainnya|", "dokumen":"transfer|invoice|nota|lainnya", "atas_nama":"nama pemilik rekening / akun yang MEMBAYAR (pengirim uang) kalau terlihat, atau \\"\\"", ' +
      '"arah":"keluar|masuk", "tujuan":"Rekening PT|Rekening Belanja|Rekening Danamon|", "pengirim_dana":"nama pengirim uang kalau arah masuk, atau \\"\\"", "yakin":0-1}\n' +
      'arah: masuk = bukti uang MASUK ke rekening Moscow dari pihak luar (pembeli / pelanggan mentransfer ke rekening TOENTOENAN LANGKAH ELOHIM / Moscow, mis. pembayaran order, DP, pelunasan); ' +
      'Kalau caption menyebut "uang masuk", "dana masuk", DP / pelunasan DARI customer atau pembeli, atau penerima transfer adalah rekening Moscow (TOENTOENAN LANGKAH ELOHIM), arah = masuk walaupun bentuknya bukti transfer. ' +
      'keluar = Moscow membayar ke pihak lain (paling sering). Transfer antar akun Moscow sendiri tetap "pindah" (arah keluar). Untuk arah masuk: tujuan = rekening Moscow penerima, pengirim_dana = nama pengirim, kategori boleh "Biaya lain-lain".\n' +
      'jenis_bayar: transfer_bank = transfer / m-banking / virtual account / QRIS dari rekening bank; shopeepay = pesanan Shopee / saldo ShopeePay (kecuali terlihat dibayar dengan transfer bank / VA); ' +
      'tunai = nota / struk tanpa info pembayaran non-tunai atau tertulis cash; "" kalau tidak jelas. ' +
      'dokumen: transfer = bukti transfer / m-banking / BI-FAST / VA / QRIS dari aplikasi bank (ada rekening pengirim & penerima); invoice = invoice / tagihan / commercial invoice / sales order dari penjual (lunas atau belum); ' +
      'nota = nota / struk / kwitansi / faktur toko; lainnya = selain itu (pesanan marketplace, pesan teks, dll). atas_nama = nama PENGIRIM uang (bukan penerima). ' +
      'Aturan: bukti=true kalau ini bukti pembayaran / nota / struk / transfer / pesanan yang sudah dibayar, atau pesan teks yang melaporkan pengeluaran. ' +
      'belum_bayar=true kalau ini pesanan / invoice / commercial invoice / sales order / COD / tagihan yang belum lunas (dokumen dari penjual, bukan bukti transfer). ' +
      'tanggal = tanggal PEMBAYARAN (tanggal transfer / tanggal bayar / tanggal pesanan dibayar), BUKAN tanggal invoice atau jatuh tempo; ' +
      'tgl_invoice = tanggal yang tertulis di invoice / nota / pesanan kalau ada (boleh sama dengan tanggal). ' +
      'ref = nomor invoice / nomor pesanan / nomor referensi transfer persis seperti tertulis. ' +
      'nominal = total yang benar-benar dibayar (termasuk ongkir & biaya admin), bukan harga satuan; kalau ada beberapa pesanan, jumlahkan semuanya. ' +
      'barang = daftar barang / pesanan yang terlihat (maks 10) dengan total masing-masing; kosongkan [] kalau tidak ada rincian. ' +
      'sumber: rekening ' + rekBelanja + ' = Rekening Belanja; rekening ' + rekPt + ' atau TOENTOENAN LANGKAH ELOHI di aplikasi BCA = Rekening PT; ' +
      'bukti dari aplikasi Bank Danamon / D-Bank PRO, atau transfer BI-FAST a.n. TOENTOENAN LANGKAH ELOHIM ke rekening BCA (BCA ke BCA tidak memakai BI-FAST) = Rekening Danamon; ' +
      'Saldo ShopeePay / ShopeePay = ShopeePay; Metode Pembayaran "Saldo Penjual" di Shopee Seller Centre (saldo toko Moscow Supplies) = Dana Shopee (belum cair); ' +
      'dibayar dari saldo toko / saldo penjual TikTok Shop atau Tokopedia = Dana Tokopedia/TikTok (belum cair); kalau tidak terlihat isi "". ' +
      'Isi saldo / top up iklan (Iklan Shopee, Iklan Eksternal Shopee / Meta, TikTok Ads) = kategori Iklan & promosi dan BUKAN pindah dana; nominal = Total Pembayaran (termasuk PPN). ' +
      'kategori pilih tepat salah satu: ' + KATEGORI.join(' | ') + '. ' +
      // 19 Des 2026: impor dan lokal dipisah (dulu satu kategori "barang dagang / impor").
      'IMPOR vs LOKAL untuk barang jualan (sikat, kuas, benang, insole, alat, aksesori): ' +
      'Pembelian barang dagang lokal = dibeli di dalam negeri: pesanan Shopee / Tokopedia / TikTok / Lazada, nota toko, transfer ke toko atau supplier Indonesia. ' +
      'Pembelian barang impor = HANYA barang dari luar negeri: transfer ke supplier / forwarder / jasa procurement impor, proforma atau commercial invoice, bill kedua IMP, pajak & bea masuk, nominal RMB / USD, tertulis China / impor (biasanya dibayar Mike dengan invoice lengkap). ' +
      'Belanja lewat Shopee atau langsung di toko seperti Sabah Kimia dan Bintang Warna SELALU lokal (bahan kimia / pigmen / binder = Pembelian bahan baku). Kalau ragu impor atau lokal, pilih yang lokal. ' +
      'Contoh: listrik/token PLN/air/wifi/pulsa = Listrik, air & internet; langganan aplikasi / software / layanan cloud / hosting / domain (Supabase, Claude, CapCut, Canva, Google Workspace), termasuk top up kartu Mike untuk membayarnya = Langganan aplikasi; servis AC/servis mesin/upah tukang/material perbaikan gedung = Perbaikan & pemeliharaan; konsumsi / makan-minum / traktir / ulang tahun staf / jamuan tamu = Konsumsi & entertainment; refund / pengembalian dana ke pembeli atau customer (pesanan batal, stok habis, retur) = Pengembalian dana pembeli; fee / jasa konsultan pajak, akuntan, notaris, pengacara, atau jasa profesional lain = Jasa konsultan & profesional (bukan Pajak & perizinan, yang hanya untuk pajak dan izin yang dibayar ke negara); biaya administrasi bulanan bank, biaya transfer / BI-FAST, potongan MDR QRIS, biaya kartu = Biaya admin bank; uang operasional umum yang tidak masuk kategori lain = Biaya lain-lain; botol/stiker/kemasan/plastik = Botol, stiker & kemasan; ' +
      'bahan kimia/cat sablon/lem = Pembelian bahan baku; gaji DW/upah = Gaji & upah; pembagian laba / dividen / bagi laba ke Mike atau Junior = Pembagian laba (dividen) (BUKAN gaji); ongkir/grab/kargo = Ongkos kirim & ekspedisi.\n' +
      'pindah = isi HANYA kalau uang dipindahkan ANTAR akun milik Moscow sendiri (bukan bayar ke orang / toko lain). Akun Moscow: ' +
      'Rekening PT (' + rekPt + ', a.n. TOENTOENAN LANGKAH ELOHIM), Rekening Danamon (Bank Danamon, a.n. TOENTOENAN LANGKAH ELOHIM), Rekening Belanja (' + rekBelanja + '), ShopeePay (top up / isi saldo ShopeePay), ' +
      'Kas Tunai (kas kantor / tarik tunai), Uang cash penjualan Toko Offline, Dana Shopee (belum cair) (saldo penjual Shopee), Dana Tokopedia/TikTok (belum cair). Penarikan saldo penjual ke rekening = pindah dari akun Dana itu. Contoh: transfer PT -> rekening belanja = {"dari":"Rekening PT","ke":"Rekening Belanja"}; ' +
      'top up ShopeePay dari BCA = {"dari":"Rekening Belanja","ke":"ShopeePay"}; tarik tunai untuk kas kantor = {"dari":"Rekening Belanja","ke":"Kas Tunai"}. ' +
      'Untuk pindah: nominal = jumlah yang dipindahkan TANPA biaya admin, biaya = biaya admin / biaya transfer (0 kalau tidak ada); kalau akun asal tidak terlihat isi "dari":"". Selain itu "pindah":null.' +
      ((daftar || bp || bi || bo) ?'\n\nNama barang di sistem bisa berbeda dengan nama di toko / nota.' +
        (daftar ? '\nB = barang yang SUDAH dibayar lewat aplikasi beberapa hari ini (harga = total per barang termasuk ongkir):\n' + daftar : '') +
        (bp ? '\nP = pengajuan pembelian yang BELUM dibayar:\n' + bp : '') +
        (bi ? '\nI = pengajuan IMPOR yang sudah di-ACC dan BELUM dibayar (total di sistem dalam rupiah):\n' + bi : '') +
        (bo ? '\nO = PO supplier lokal yang BELUM dibayar:\n' + bo : '') +
        (pdn ? '\nPadanan nama yang pernah dikonfirmasi (nota = sistem): ' + pdn : '') +
        '\nsistem = untuk SETIAP barang di bukti yang sama dengan salah satu baris B / P / I / O di atas, isi {"kode":"B2 / P3 / I1 / O1","nota":"nama barang di bukti","total":total rupiah barang itu di bukti}. ' +
        'total per barang = harga barang itu + bagiannya dari ongkir / biaya admin / diskon pesanannya (dibagi sebanding harga), sehingga jumlah semua total = nominal. ' +
        'Cocokkan dari arti nama (jenis, ukuran, warna), jumlah dan harga, bukan dari ejaan. Satu kode hanya sekali. Jangan memasangkan kalau ragu. Kalau tidak ada yang sama, "sistem":[].' : '\nsistem = [].');
    // deno-lint-ignore no-explicit-any
    const konten: any[] = [];
    if (isi.data && isi.mime) {
      const b64 = encodeBase64(isi.data);
      if (isi.mime === 'application/pdf') konten.push({ type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: b64 } });
      else konten.push({ type: 'image', source: { type: 'base64', media_type: isi.mime, data: b64 } });
    }
    konten.push({ type: 'text', text: perintah });
    try {
      const r = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST', headers: { 'x-api-key': kunci, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
        body: JSON.stringify({ model: MODEL, max_tokens: 2000, messages: [{ role: 'user', content: konten }] }),
      });
      const j = await r.json();
      if (!r.ok) return { galat: 'ai', pesan: t(j?.error?.message || r.status, 160) };
      const teks = String((j.content || []).map((c: Any) => c.text || '').join(''));
      const a = teks.indexOf('{'), z = teks.lastIndexOf('}');
      if (a > -1 && z > a) { try { return JSON.parse(teks.slice(a, z + 1)); } catch (_) { /* di bawah */ } }
      console.error('bb ai', j.stop_reason, teks.slice(0, 400));
      return { galat: 'ai', pesan: 'jawaban tidak terbaca' };
    } catch (e) { return { galat: 'ai', pesan: t((e as Error)?.message || e, 160) }; }
  }

  // ---------- kartu ----------
  function kartu(b: Any): { text: string; markup: Any } {
    const r = b.baca || {};
    if (r.pj) return kartuPinjam(b, r.pj);
    if (r.pisah) {
      // 3 Des 2026: barangnya sudah dicatat Purchasing, tapi rekening di bukti beda
      const ps = r.pisah, cb = (op: string) => 'b|' + b.id + '|' + op;
      let hs = '🧾 <b>Bukti dari ' + esc(b.pengirim) + '</b> · ' + rp(b.nominal) + ' · ' + tglId(b.tanggal) +
        '\n⚠️ <b>Rekeningnya beda dengan catatan Purchasing</b>' +
        '\n• Purchasing: ' + esc(ps.ket) + ' dicatat dari <b>' + esc(ps.akun_lama) + '</b> (' + esc(ps.tr) +
        (Number(ps.tot) > Number(ps.v) + 1000 ? ', digabung dengan barang lain, total ' + rp(ps.tot) : '') + ')' +
        '\n• Bukti ini: ' + (ps.akun ? 'dibayar dari <b>' + esc(ps.akun) + '</b>' : 'transfer bank') +
        '\n\n<i>' + (ps.akun ? 'Benar dari ' + esc(ps.akun) + '? Tekan ✂️ Pisahkan.' : 'Dibayar dari rekening mana? Pilih di bawah.') +
        ' Kalau memang dari ' + esc(ps.akun_lama) + ', tekan 📎 Tetap.</i>';
      if (b.catatan && !String(b.catatan).startsWith('💬')) hs += '\n\n<i>' + esc(b.catatan) + '</i>';
      const rows: Any[] = [];
      if (ps.akun) rows.push([{ text: '✂️ Pisahkan ke ' + ps.akun, callback_data: cb('Z|' + AKUN.indexOf(ps.akun)) }]);
      const lain = ['Rekening Belanja', 'Rekening PT', 'Rekening Danamon', 'ShopeePay', 'Kas Tunai'].filter((a) => a !== ps.akun && a !== ps.akun_lama);
      for (let k = 0; k < lain.length; k += 2) rows.push(lain.slice(k, k + 2).map((a) => ({ text: (ps.akun ? '' : '✂️ ') + a, callback_data: cb('Z|' + AKUN.indexOf(a)) })));
      rows.push([{ text: '📎 Tetap ' + ps.akun_lama, callback_data: cb('Y') }]);
      return { text: hs, markup: { inline_keyboard: rows } };
    }
    if (r.masuk) {
      const ms = r.masuk, cb = (op: string) => 'b|' + b.id + '|' + op;
      let hm = '💰 <b>Uang masuk</b> (bukti dari ' + esc(b.pengirim) + ')\n💵 <b>' + (b.nominal ? rp(b.nominal) : 'nominal belum terbaca') + '</b> · ' + tglId(b.tanggal) +
        '\n🏦 Masuk ke <b>' + esc(ms.tujuan) + '</b>' + (ms.dari ? ' · dari <b>' + esc(ms.dari) + '</b>' : '');
      if (ms.calon && ms.calon.length) {
        hm += '\n\n🧾 <b>Pilih order yang dibayar:</b>';
        ms.calon.forEach((c: Any) => { hm += '\n• <b>' + esc(c.no) + '</b> ' + esc(c.pl) + ' · total ' + rp(c.tot) + (Number(c.dibayar) ? ' · sudah dibayar ' + rp(c.dibayar) : '') + ' · sisa <b>' + rp(c.sisa) + '</b>' +
          (Math.abs(Number(c.sisa) - Number(b.nominal)) <= 1000 ? ' ✅ <i>pas dengan sisa</i>' : ''); });
        hm += '\n\n<i>Tekan ✅ Bayar di order yang sesuai.</i>';
      } else hm += '\n\n<i>Tidak ada order yang belum lunas. Penjualan di luar order? Tekan 📒 Penjualan lain.</i>';
      if (b.catatan) hm += '\n\n<i>' + esc(b.catatan) + '</i>';
      const rows: Any[] = (ms.calon || []).map((c: Any, k: number) => [{ text: '✅ Bayar ' + c.no + ' · ' + t(c.pl, 18), callback_data: cb('O|' + k) }]);
      rows.push([{ text: '📒 Penjualan lain', callback_data: cb('L') }, { text: '✏️ Ubah', callback_data: cb('u') }]);
      rows.push([{ text: '🏦 Rekening tujuan', callback_data: cb('a') }, { text: '❌ Bukan', callback_data: cb('x') }]);
      return { text: hm, markup: { inline_keyboard: rows } };
    }
    if (r.tandai) {
      const td = r.tandai, cb = (op: string) => 'b|' + b.id + '|' + op;
      let ht = '🧾 <b>Bukti dari ' + esc(b.pengirim) + '</b> · ' + rp(b.nominal) + ' · ' + tglId(b.tanggal) +
        '\n✅ Uangnya <b>sudah tercatat</b>: ' + esc(td.tr.join(', ')) + (td.cocok && td.cocok.sumber ? ' (' + esc(td.cocok.sumber) + ')' : '') +
        '\n\n⚠️ <b>Pengajuan ini belum ditandai dibayar:</b>';
      td.p.forEach((x: Any) => { ht += '\n• ' + (x.nota && x.nota.toLowerCase() !== String(x.n).toLowerCase() ? esc(x.nota) + ' → ' : '') + '<b>' + esc(x.no) + ' ' + esc(x.n) + '</b> · ' + x.q + ' ' + esc(x.s) + ' · ' + rp(x.t); });
      ht += '\n\n<i>Tekan ✅ Tandai sudah dibayar. Uangnya tidak dicatat dua kali.</i>';
      return { text: ht, markup: { inline_keyboard: [[{ text: '✅ Tandai sudah dibayar', callback_data: cb('t') }], [{ text: '❌ Bukan pengajuan ini', callback_data: cb('n') }]] } };
    }
    if (r.pindah) {
      const pd = r.pindah, cb = (op: string) => 'b|' + b.id + '|' + op;
      let hp = '🔁 <b>Pindah dana dari ' + esc(b.pengirim) + '</b>\n💸 <b>' + (b.nominal ? rp(b.nominal) : 'nominal belum terbaca') + '</b> · ' + tglId(b.tanggal) +
        '\n🏦 ' + (pd.dari ? '<b>' + esc(pd.dari) + '</b>' : '❓ <b>akun asal?</b> (tekan 🏦 Dari)') + ' → <b>' + esc(pd.ke) + '</b>' +
        (r.pembayar && r.pembayar !== b.pengirim ? '\n👤 Dibayar <b>' + esc(r.pembayar) + '</b> (bukti dikirim ' + esc(b.pengirim) + ')' : '') +
        (pd.biaya ? '\n🧾 Biaya admin ' + rp(pd.biaya) + ' <i>(dicatat sebagai pengeluaran dari ' + esc(pd.dari || 'akun asal') + ')</i>' : '') +
        '\n\n<i>Ini pindah uang antar rekening Moscow, bukan belanja. Benar? Tekan ✅ Catat pindah dana.</i>';
      if (b.catatan) hp += '\n\n<i>' + esc(b.catatan) + '</i>';
      return { text: hp, markup: { inline_keyboard: [
        (pd.dari ? [{ text: '✅ Catat pindah dana', callback_data: cb('P') }] : []).concat([{ text: '✏️ Ubah', callback_data: cb('u') }]),
        [{ text: '🏦 Dari', callback_data: cb('d') }, { text: '🏦 Ke', callback_data: cb('e') }],
        [{ text: '📝 Ini pengeluaran', callback_data: cb('g') }, { text: '❌ Bukan', callback_data: cb('x') }]] } };
    }
    if (r.tanya_asal && b.akun) {
      const cb = (op: string) => 'b|' + b.id + '|' + op;
      let hq = '🧾 <b>Bukti dari ' + esc(b.pengirim) + '</b>\n💸 <b>' + (b.nominal ? rp(b.nominal) : 'nominal belum terbaca') + '</b> · ' + tglId(b.tanggal) +
        '\n📝 ' + esc(b.keterangan || '-') + '\n🏷️ ' + esc(b.kategori || '-') + '\n🏦 ' + esc(b.akun) +
        '\n\n❓ <b>Ini belanja impor atau lokal?</b>' +
        '\n🌏 Impor = barang dari luar negeri, atau ongkir cargo impor' +
        '\n🏠 Lokal = beli di toko / online dalam negeri' +
        '\n\n<i>Tips: tulis "impor" di caption, nanti tidak ditanya.</i>';
      if (b.catatan) hq += '\n\n<i>' + esc(b.catatan) + '</i>';
      return { text: hq, markup: { inline_keyboard: [[{ text: '🌏 Impor', callback_data: cb('J') }, { text: '🏠 Lokal', callback_data: cb('H') }],
        [{ text: '✏️ Ubah', callback_data: cb('u') }, { text: '❌ Bukan', callback_data: cb('x') }]] } };
    }
    let h ='🧾 <b>Bukti dari ' + esc(b.pengirim) + '</b> · <i>belum dicatat</i>\n💸 <b>' + (b.nominal ? rp(b.nominal) : 'nominal belum terbaca') + '</b> · ' + tglId(b.tanggal) +
      '\n📝 ' + esc(b.keterangan || '-') + '\n🏷️ ' + esc(b.kategori || '-') + '\n🏦 ' + (b.akun ? esc(b.akun) : '❓ <b>dibayar dari rekening mana?</b> (pilih di bawah)') +
      (r.pembayar && r.pembayar !== b.pengirim ? '\n👤 Dibayar <b>' + esc(r.pembayar) + '</b> (bukti dikirim ' + esc(b.pengirim) + ')' : '');
    if (Array.isArray(r.gabung) && r.gabung.length) {
      const tot = r.gabung.reduce((a: number, x: Any) => a + Number(x.v || 0), 0), sel = Number(b.nominal || 0) - tot;
      h += '\n\n📎 <b>' + r.gabung.length + ' nota digabung ke transfer ini:</b>' + r.gabung.map((x: Any) => '\n• ' + esc(x.k || 'nota') + ' · ' + rp(x.v)).join('') +
        '\n= ' + rp(tot) + (sel > 0 ? ' + biaya transfer ' + rp(sel) : '') + ' ✅ <i>pas dengan transfer</i>';
    }
    if (r.belum_bayar) h += '\n\n⚠️ <i>Sepertinya ini tagihan yang belum dibayar. Catat setelah dibayar.</i>';
    if (r.bukti === false) h += '\n\n⚠️ <i>Sepertinya bukan bukti bayar. Kalau benar, tekan ❌ Bukan.</i>';
    if (r.rencana && r.rencana.calon && r.rencana.jenis === 'p') h += '\n\n🛒 <b>Pesanan Purchasing mana yang dibayar?</b>' +
      '\n1. Tekan ⬜ pesanan yang dibayar dengan bukti ini.\n2. Tekan ✅ Sudah dibayar.' +
      '\n<i>Bukan pesanan dari Purchasing? Tekan 📝 Catat biasa.</i>' + (r.rencana.p.length ? '\n\nDipilih:' + teksRencana(r.rencana) : '');
    else if (r.rencana && r.rencana.calon) h += '\n\n🌏 <b>Pembayaran barang impor</b>' +
      '\n1. Tekan ⬜ barang yang dibayar dengan bukti ini.\n2. Tekan ✅ Sudah dibayar.' +
      '\n<i>Bukan barang impor? Tekan 📝 Catat biasa.</i>' + (r.rencana.i.length ? '\n\nDipilih:' + teksRencana(r.rencana) : '');
    else if (r.rencana) h += '\n\n🛒 <b>Barang pengajuan di bukti ini:</b>' + teksRencana(r.rencana) +
      (r.rencana.kurang ? '' :'\n\n<i>Benar? Tekan ✅ Sudah dibayar.</i>');
    if (r.kandidat) h +='\n\n🔎 <b>Mungkin sudah tercatat</b> ' + (r.kandidat.acc ? 'di accounting' + (r.kandidat.alasan ? ' <i>(' + esc(r.kandidat.alasan) + ')</i>' : '') + ':'
      : 'dari belanja di aplikasi:') + barisPasang(r.kandidat) + '\n= ' + rp(r.kandidat.sum) +
      ' (' + esc(r.kandidat.tr.join(', ')) + ')' + (r.kandidat.beda ? ', selisih ' + rp(Math.abs(r.kandidat.beda)) : '') + '\n<i>Sama? Tekan 📎 Sudah tercatat. Beda? Tekan ✅ Catat.</i>';
    if (b.status === 'tunggu') h += '\n\n⏳ <i>Belanja ini belum cocok dengan pesanan Purchasing. Bukan dari pengajuan? Tekan ✅ Catat.</i>';
    if (b.catatan) h += '\n\n<i>' + esc(b.catatan) + '</i>';
    // 19 Des 2026: satu langkah yang jelas di akhir kartu (dulu pengirim sering bingung harus menekan apa)
    if (!r.rencana && !r.kandidat && b.status !== 'tunggu' && !String(b.catatan || '').startsWith('💬'))
      h += '\n\n👉 <b>' + (b.akun ? 'Cek ringkasan di atas. Sudah benar? Tekan ✅ Catat.' : 'Pilih rekening yang dipakai membayar.') + '</b>' +
        (b.akun ? '\n<i>Ada yang salah? Tekan ✏️ Ubah, 🏷️ Kategori, atau 🏦 Akun.</i>' : '');
    const id = b.id;
    let rows: Any[];
    const atas = r.kandidat ? [[{ text: '📎 Sudah tercatat', callback_data: 'b|' + id + '|s' }]] : [];
    if (!b.akun) {
      rows = [AKUN.slice(0, 3).map((a, i) => ({ text: a, callback_data: 'b|' + id + '|A|' + i })), AKUN.slice(3, 5).map((a, i) => ({ text: a, callback_data: 'b|' + id + '|A|' + (i + 3) })).concat([{ text: 'Rekening Danamon', callback_data: 'b|' + id + '|A|' + AKUN.indexOf('Rekening Danamon') }]),
        [{ text: 'Saldo Shopee', callback_data: 'b|' + id + '|A|5' }, { text: 'Saldo TikTok/Tokopedia', callback_data: 'b|' + id + '|A|6' }],
        [{ text: '✏️ Ubah', callback_data: 'b|' + id + '|u' }, { text: '❌ Bukan', callback_data: 'b|' + id + '|x' }]];
    } else if (r.rencana) {
      const rc = r.rencana, centang = rc.calon ? rc.calon.map((x: Any, k: number) => [{ text: (rc.pilih.indexOf(x.no) > -1 ? '☑️ ' : '⬜ ') + t(x.no + ' ' + x.n, 44), callback_data: 'b|' + id + '|I|' + k }]) : [];
      const bisa = !rc.kurang && (!rc.calon || rc.i.length + (rc.p || []).length > 0);
      rows = centang.concat([(bisa ? [{ text: '✅ Sudah dibayar', callback_data: 'b|' + id + '|p' }] : []).concat([{ text: '✏️ Ubah', callback_data: 'b|' + id + '|u' }]),
        [{ text: '🏦 Akun', callback_data: 'b|' + id + '|a' }, { text: '📝 Catat biasa', callback_data: 'b|' + id + '|c' }, { text: '❌ Bukan', callback_data: 'b|' + id + '|x' }]]);
    } else {
      rows = [[{ text: '✅ Catat', callback_data: 'b|' + id + '|c' }, { text: '✏️ Ubah', callback_data: 'b|' + id + '|u' }],
        [{ text: '🏦 Akun', callback_data: 'b|' + id + '|a' }, { text: '🏷️ Kategori', callback_data: 'b|' + id + '|k' }, { text: '❌ Bukan', callback_data: 'b|' + id + '|x' }]];
    }
    return { text: h, markup: { inline_keyboard: atas.concat(rows) } };
  }
  async function tampil(b: Any, selesai?: string) {
    if (!b.robot_msg) return;
    if (selesai) {
      await api('editMessageText', { chat_id: b.chat, message_id: b.robot_msg, text: selesai, parse_mode: 'HTML', disable_web_page_preview: true });
      return;
    }
    const k = kartu(b);
    await api('editMessageText', { chat_id: b.chat, message_id: b.robot_msg, text: k.text, parse_mode: 'HTML', reply_markup: k.markup, disable_web_page_preview: true });
  }
  async function ambil(id: number) { const r = await sb.from('bb_bukti').select('*').eq('id', id).maybeSingle(); return r.data; }
  async function ubah(id: number, isi: Any) { await sb.from('bb_bukti').update({ ...isi, diubah: new Date().toISOString() }).eq('id', id); return await ambil(id); }

  function teksCocok(c: Any) {
    return '✅ <b>Sudah tercatat</b> — ' + esc(c.no.join(', ')) + ' (' + esc(c.t) + ', ' + esc(c.sumber) + ') · ' + rp(c.v) +
      (c.beda ? ' <i>(selisih ' + rp(Math.abs(c.beda)) + ')</i>' : '') + '\n📎 Bukti dilampirkan, tidak dicatat dua kali.';
  }

  // 10 Nov 2026: cocokkan bukti dengan transaksi yang sudah tercatat secara teliti (nominal, tanggal bayar & tanggal invoice, akun, kategori,
  // nomor invoice / pesanan). yakin = boleh ditempel otomatis; kalau ragu, Admin Accounting MENANYAKAN (📎 Sudah tercatat / ✅ Catat).
  async function cariTercatat(b: Any): Promise<Any> {
    const r = b.baca || {}, ti = /^\d{4}-\d{2}-\d{2}$/.test(String(r.tgl_invoice || '')) ? String(r.tgl_invoice) : null;
    const c = await sb.rpc('bb_cocok_detail', { p_nominal: b.nominal, p_tanggal: b.tanggal, p_pengirim: b.pengirim || '', p_akun: b.akun || '',
      p_kategori: b.kategori || '', p_ref: String(r.ref || ''), p_tgl_invoice: ti });
    if (!c.error && Array.isArray(c.data) && c.data[0]) return c.data[0];
    if (c.error) console.error('bb_cocok_detail', c.error.message);
    // gabungan beberapa transaksi (fungsi lama): tidak pernah ditempel otomatis, selalu ditanyakan
    const o = await sb.rpc('bb_cocok', { p_nominal: b.nominal, p_tanggal: b.tanggal, p_pengirim: b.pengirim || '' });
    const x = Array.isArray(o.data) && o.data[0];
    if (!x || (!c.error && x.cara !== 'jumlah')) return null;
    return { ...x, yakin: false, alasan: x.cara === 'jumlah' ? 'gabungan ' + x.no.length + ' transaksi' : 'perlu dicek' };
  }
  function kandidatAcc(c: Any) {
    return { acc: true, tr: c.no, sum: c.v, beda: c.beda, alasan: c.alasan || '', pasang: [],
      n: [c.t + ' · ' + (c.akun || '-') + ' · ' + String(c.ket || '').replace(/ \[[^\]]*\]$/, '')] };
  }

  // ---------- padanan nama barang: nota / toko -> nama di sistem ----------
  function barisPasang(kd: Any) {
    const ps = Array.isArray(kd.pasang) && kd.pasang.length ? kd.pasang : (kd.n || []).map((n: string) => ({ sistem: n }));
    return ps.map((p: Any) => '\n• ' + (p.nota && p.nota.toLowerCase() !== String(p.sistem).toLowerCase() ? esc(p.nota) + ' → ' : '') + '<b>' + esc(p.sistem) + '</b>' + (p.v ? ' · ' + rp(p.v) : '')).join('');
  }
  async function simpanPadanan(ps: Any[]) {
    const rows = (Array.isArray(ps) ? ps : []).filter((p: Any) => p && p.nota && p.sistem && String(p.nota).toLowerCase() !== String(p.sistem).toLowerCase())
      .map((p: Any) => ({ nota: t(p.nota, 80), sistem: t(p.sistem, 80), waktu: new Date().toISOString() }));
    if (rows.length) await sb.from('bb_padanan').upsert(rows, { onConflict: 'nota,sistem' });
  }
  async function barangSistem(tgl: string) { const br = await sb.rpc('bb_barang', { p_tanggal: tgl }); return Array.isArray(br.data) ? br.data.slice(0, 30) : []; }
  async function padananUntuk(items: Any[]) {
    if (!items.length) return [];
    const r = await sb.from('bb_padanan').select('nota,sistem').in('sistem', Array.from(new Set(items.map((x: Any) => String(x.n))))).order('waktu', { ascending: false }).limit(40);
    return r.data || [];
  }
  // 24 Nov 2026: tanpa bertanya. Nominal sama + nama barang / toko mirip = belanja yang sama; nominal sama tapi barangnya lain = belanja berbeda.
  const KATA_UMUM = new Set(['untuk','dengan','pesan','pesanan','shope','shopepay','transfer','pembelian','pembayaran','belanja','lokal','invoice','faktur','penjualan','total',
    'barang','bayar','dibayar','tokopedia','rekening','saldo','ongkir','ongkos','kirim','paket','telegram','viory','erdanela','purchasing','status','dikemas','model','ukuran',
    'warna','kemasan','sudah','belum','tempo','jatuh','lewat','tagihan','nomor','biaya','admin','virtual','acount','account','tanpa','keterangan','sebesar','melalui','cargo',
    'ekspedisi','supplier','store','official','mandiri','danamon']);
  function kataBelanja(x: string) {
    return Array.from(new Set(String(x || '').toLowerCase().replace(/[^a-z]+/g, ' ').split(/\s+/).filter((w) => w.length >= 5)
      .map((w) => w.replace(/(.)\1+/g, '$1')).filter((w) => w.length >= 5 && !KATA_UMUM.has(w))));
  }
  function miripBelanja(a: string, b: string) {
    const A = kataBelanja(a), B = kataBelanja(b);
    return A.some((x) => B.some((y) => x === y || y.startsWith(x) || x.startsWith(y)));
  }
  function teksBukti(b: Any) {
    const r = b.baca || {};
    return [b.keterangan, b.caption, r.penerima, r.ringkasan].concat(Array.isArray(r.barang) ? r.barang.map((x: Any) => x && x.nama) : []).filter(Boolean).join(' ');
  }
  // keputusan: 'sama' (tempel otomatis), 'beda' (abaikan pembanding, catat sebagai belanja lain), 'tanya' (ragu: nominal beda tapi barang mirip)
  function putusMirip(b: Any, nominal: number, beda: number, teksPembanding: string) {
    const pas = Math.abs(Number(beda) || 0) <= Math.max(1000, nominal * 0.005), mirip = miripBelanja(teksBukti(b), teksPembanding);
    return pas && mirip ? 'sama' : mirip ? 'tanya' : 'beda';
  }

  // 24 Nov 2026 (SQL 215): bukti jadi patokan. Barang di bukti yang sudah dibayar lewat Purchasing (kode Bn) -> harganya disesuaikan
  // dengan rincian bukti; barang tambahan di bukti (sisa) dicatat terpisah. Contoh: amplas (Purchasing) + tisu (tambahan) di satu pesanan Shopee.
  function rencanaPecah(b: Any, r: Any, items: Any[], nominal: number) {
    const cocok: Any[] = [], notaPakai: string[] = [];
    let jumlah = 0;
    for (const x of (Array.isArray(r && r.sistem) ? r.sistem : [])) {
      const mk = /^B(\d+)$/i.exec(String((x && x.kode) || '').trim()), it = mk ? items[Number(mk[1]) - 1] : null, tot = Math.round(Number(x && x.total) || 0);
      if (!it || !(tot > 0) || cocok.some((c) => c.pg === it.pg)) continue;
      if (Math.abs(tot - Number(it.v)) > Math.max(20000, Number(it.v) * 0.15)) continue;   // harga terlalu jauh: bukan barang yang sama
      cocok.push({ pg: it.pg, n: it.n, total: tot, lama: Number(it.v), tr: it.tr }); jumlah += tot; notaPakai.push(String(x.nota || '').toLowerCase().slice(0, 40));
    }
    if (!cocok.length || !miripBelanja(teksBukti(b), cocok.map((c) => c.n).join(' '))) return null;
    const sisa = Math.round(nominal - jumlah);
    if (sisa < -1000) return null;
    const lain = (Array.isArray(r && r.barang) ? r.barang : []).map((x: Any) => t(x && x.nama, 50)).filter((n: string) => n && notaPakai.indexOf(n.toLowerCase().slice(0, 40)) === -1);
    if (sisa > 1000 && !lain.length) return null;
    const ubahHarga = cocok.some((c) => c.total !== c.lama);
    if (sisa <= 1000 && !ubahHarga) return null;   // sama persis: ditangani jalur tempel biasa
    return { cocok, sisa: sisa > 1000 ? sisa : 0, ket: lain.join(', ') };
  }
  async function jalankanPecah(b: Any, pc: Any, oleh: string) {
    if (pc.sisa > 0 && !b.akun) return false;
    const r = await sb.rpc('bb_pecah', { p_id: b.id, p_cocok: pc.cocok.map((c: Any) => ({ pg: c.pg, total: c.total, tr: c.tr })), p_sisa: pc.sisa, p_sisa_ket: pc.ket, p_oleh: oleh });
    if (r.error || !r.data || !r.data.ok) { console.error('bb_pecah', r.error?.message || r.data?.pesan); return false; }
    await tempelLampiran(b, r.data.trs);
    let h = '🧾 <b>' + esc(b.pengirim) + '</b> · ' + rp(b.nominal) + ' · ' + tglId(b.tanggal) + '\n✅ <b>Sudah tercatat lewat Purchasing</b>, harga disesuaikan dengan bukti:';
    pc.cocok.forEach((c: Any) => { h += '\n• ' + esc(c.pg) + ' ' + esc(c.n) + ' · ' + (c.total !== c.lama ? rp(c.lama) + ' → ' : '') + '<b>' + rp(c.total) + '</b>'; });
    if (r.data.baru) h += '\n➕ <b>Barang tambahan</b>' + (pc.ket ? ' (' + esc(pc.ket) + ')' : '') + ' · ' + rp(pc.sisa) + ' dicatat <b>' + esc(r.data.baru) + '</b>';
    await tampil(b, h + '\n📎 Bukti dilampirkan, tidak dicatat dua kali.');
    return true;
  }

  // ---------- 3 Des 2026: grup Kasbon & Pinjaman ----------
  const PJ: Record<string, { l: string; arah: string; piutang: boolean }> = {
    kasbon: { l: 'Kasbon karyawan', arah: 'keluar', piutang: true },
    beri: { l: 'Moscow meminjamkan', arah: 'keluar', piutang: true },
    kembali: { l: 'Pengembalian ke Moscow', arah: 'masuk', piutang: true },
    terima: { l: 'Moscow meminjam', arah: 'masuk', piutang: false },
    bayar: { l: 'Moscow bayar pinjaman', arah: 'keluar', piutang: false },
  };
  // hanya dari kata yang jelas; "pinjam" saja tidak ditebak (bisa Moscow meminjamkan atau meminjam)
  function jenisDari(s: string) {
    s = ' ' + String(s || '').toLowerCase() + ' ';
    if (/kembali|pengembalian|pelunasan|lunas|cicil|balikin|bayar kasbon/.test(s)) return 'kembali';
    if (/kasbon/.test(s)) return 'kasbon';
    if (/bayar (utang|hutang|pinjaman)/.test(s)) return 'bayar';
    if (/pinjam(an)? dari|moscow pinjam/.test(s)) return 'terima';
    if (/pinjam(an|kan)? (ke|untuk)|dipinjam/.test(s)) return 'beri';
    return '';
  }
  // 17 Des 2026: "pak frans" = Francois Godert (bapak Junior), dicek sebelum Junior supaya tidak tertukar.
  const ALIAS_ORANG: [RegExp, string][] = [[/\b(pak|bapak|bpk|om|papa|papi)\.?\s*(frans|franz|francois)\b|\bgodert\b|\bfran[sz]\b/i, 'Francois Godert'],
    [/\b(mike|michael)\b/i, 'Michael Bogaard'], [/\b(jun|junior|francois)\b/i, 'Francois Junior Bogaard'], [/\b(iqbal|framis|frames)\b/i, 'Frames Rapi Iqbal']];
  const KATA_BUKAN_NAMA = new Set(['made', 'nyoman', 'ketut', 'gede', 'wayan', 'komang', 'putu', 'kadek', 'bogaard']);
  async function cariOrang(...teks: string[]) {
    const daftar = (((await sb.rpc('pj_orang')).data) || []) as string[];
    const s = ' ' + teks.filter(Boolean).join(' ').toLowerCase() + ' ';
    // nama panggilan tambahan dari sistem (bb_atur 'pj_alias': {"pak frans": "Francois Godert"}), bisa ditambah tanpa ubah kode
    const tambahan = ((await atur('pj_alias')) || {}) as Record<string, string>;
    for (const [kata, n] of Object.entries(tambahan)) {
      const k = String(kata).toLowerCase().trim();
      if (k && daftar.indexOf(n) > -1 && new RegExp('(^|[^a-z])' + k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '([^a-z]|$)').test(s)) return n;
    }
    for (const [re, n] of ALIAS_ORANG) if (re.test(s) && daftar.indexOf(n) > -1) return n;
    let best = '', skor = 0;
    for (const n of daftar) {
      const w = String(n).toLowerCase().split(/[^a-z]+/).filter((x) => x.length >= 4 && !KATA_BUKAN_NAMA.has(x));
      const k = w.filter((x) => new RegExp('\\b' + x + '\\b').test(s)).length;
      if (k > skor) { skor = k; best = n; }
    }
    return best;
  }
  async function prosesPinjam(id: number, r: Any, teks: string, nama: string, uid: string, tglPesan: string) {
    const nominal = Math.round(Number(r.nominal) || 0) || (teks ? angka(teks) || 0 : 0);
    const tanggal = /^\d{4}-\d{2}-\d{2}$/.test(String(r.tanggal || '')) && String(r.tanggal) <= tglPesan ? String(r.tanggal) : tglPesan;
    // foto yang sama dikirim dua kali: tidak dibuatkan kartu kedua
    if (nominal && r.ref) {
      const k = await sb.from('bb_bukti').select('id,acc_no').neq('id', id).contains('baca', { ref: r.ref }).eq('nominal', nominal).not('status', 'in', '(gagal,bukan)').limit(1);
      const x = (k.data || [])[0];
      if (x) { const b0 = await ubah(id, { status: 'sama', acc_no: x.acc_no, catatan: 'Sama dengan bukti #' + x.id, nominal, tanggal }); await tampil(b0, '📎 Bukti ini sama dengan yang sudah dikirim sebelumnya' + (x.acc_no ? ' (' + esc(x.acc_no) + ')' : '') + '. Tidak dicatat lagi.'); return; }
    }
    const jenis = jenisDari(teks);
    const ak = akunDariTeks(teks) || (AKUN.indexOf(String(r.sumber)) > -1 ? String(r.sumber) : '') || akunBawaan(nama, nominal);
    // 17 Des 2026: rekening tujuan uang masuk juga ditebak dari nama penerima di bukti (PT -> Rekening PT, BCA Junior -> Rekening Belanja)
    const penerima = String(r.penerima || '').toLowerCase(), rk = String(r.ringkasan || '') + ' ' + String(r.jenis_bayar || '');
    const amDariPenerima = /toentoenan|langkah elohim/.test(penerima) ? 'Rekening PT' : (/francois junior bogaard/.test(penerima) && /bca/i.test(rk) ? 'Rekening Belanja' : '');
    const am = akunDariTeks(teks) || (['Rekening PT', 'Rekening Belanja', 'Rekening Danamon'].indexOf(String(r.tujuan)) > -1 ? String(r.tujuan) : '') || amDariPenerima;
    // nama dari caption dulu; kalau tidak ada, dari penerima / pengirim uang di bukti
    const orang = (await cariOrang(teks)) || (await cariOrang(String(r.penerima || ''), String(r.pengirim_dana || ''), String(r.atas_nama || '')));
    const pj = { jenis, orang, ak, am, manual: !!akunDariTeks(teks) };
    const akun = jenis ? (PJ[jenis].arah === 'masuk' ? am : ak) : ak;
    const b = await ubah(id, { baca: { ...r, pj }, nominal: nominal || null, tanggal, akun: akun || null, status: 'usul', kategori: null,
      keterangan: t(r.ringkasan || teks || 'Kasbon / pinjaman', 150), catatan: null });
    await tampil(b);
  }
  function kartuPinjam(b: Any, pj: Any): { text: string; markup: Any } {
    const cb = (op: string) => 'b|' + b.id + '|' + op, masuk = pj.jenis && PJ[pj.jenis].arah === 'masuk';
    const siap = !!(pj.jenis && pj.orang && b.akun && b.nominal);
    let h = '💼 <b>Kasbon / pinjaman</b> · bukti dari ' + esc(b.pengirim) +
      '\n💵 <b>' + (b.nominal ? rp(b.nominal) : 'nominal belum terbaca') + '</b> · ' + tglId(b.tanggal) +
      '\n📌 Jenis: ' + (pj.jenis ? '<b>' + esc(PJ[pj.jenis].l) + '</b>' : '❓ <b>pilih di bawah</b>') +
      '\n👤 Orang: ' + (pj.orang ? '<b>' + esc(pj.orang) + '</b>' : '❓ <b>siapa?</b> Tekan ✏️ Ubah lalu tulis namanya') +
      '\n🏦 ' + (b.akun ? (masuk ? 'Masuk ke ' : 'Dari ') + '<b>' + esc(b.akun) + '</b>' : '❓ <b>rekening mana?</b> Tekan 🏦 Rekening');
    h += siap ? '\n\n<i>Sudah benar? Tekan ✅ Catat.</i>' : '';
    if (b.catatan) h += '\n\n<i>' + esc(b.catatan) + '</i>';
    const kunci = Object.keys(PJ), rows: Any[] = [];
    for (let k = 0; k < kunci.length; k += 2) rows.push(kunci.slice(k, k + 2).map((j) => ({ text: (pj.jenis === j ? '✅ ' : '') + PJ[j].l, callback_data: cb('W|' + j) })));
    if (siap) rows.push([{ text: '✅ Catat', callback_data: cb('V') }]);
    rows.push([{ text: '✏️ Ubah', callback_data: cb('u') }, { text: '🏦 Rekening', callback_data: cb('a') }, { text: '❌ Bukan', callback_data: cb('x') }]);
    return { text: h, markup: { inline_keyboard: rows } };
  }
  async function ubahPinjam(b: Any, teks: string, m: Any) {
    if (b.status !== 'usul') return;
    const pj = { ...b.baca.pj }, isi: Any = {};
    let s = String(teks || '');
    if (adaNominal(s)) { const n = angka(s); if (n) { isi.nominal = n; s = s.replace(/rp\.?\s*/ig, '').replace(/\d[\d.,]*\s*(k|rb|ribu|jt|juta)?\b/i, ' '); } }
    const ak = akunDariTeks(s); if (ak) { isi.akun = ak; pj.manual = true; }
    const jn = jenisDari(s); if (jn) pj.jenis = jn;
    const sisa = s.replace(/\b(kasbon|pinjam\w*|kembali\w*|pengembalian|pelunasan|bayar|dari|ke|untuk|cash|tunai|kas|transfer|tf|rek(ening)?|belanja|pt|bca|danamon|shopee ?pay)\b/ig, ' ').replace(/\s+/g, ' ').trim();
    if (sisa.length >= 3) pj.orang = (await cariOrang(sisa)) || t(sisa.replace(/\b\w/g, (c) => c.toUpperCase()), 60);
    if (!pj.manual && pj.jenis && !isi.akun) isi.akun = (PJ[pj.jenis].arah === 'masuk' ? pj.am : pj.ak) || null;
    await tampil(await ubah(b.id, { ...isi, baca: { ...b.baca, pj } }));
    await api('sendMessage', { chat_id: m.chat.id, reply_to_message_id: m.message_id, text: '👍 Kartu diperbarui' + (pj.orang ? ': ' + pj.orang : '') + '.' });
  }
  async function teksSisa(orang: string) {
    const r = await sb.rpc('pj_saldo', { p_orang: orang });
    const x = Array.isArray(r.data) ? r.data[0] : null;
    if (!x) return '';
    let h = '';
    // 4 Des 2026: sisa 0 = Lunas; minus = kelebihan bayar (bukan hutang minus, membingungkan)
    const sp = Number(x.sisa_piutang) || 0;
    if (Number(x.keluar) || Number(x.kembali) || Number(x.potong_gaji)) h += '\n\n📒 Kasbon / pinjaman ' + esc(x.orang) + ': ' +
      (sp > 0 ? 'sisa <b>' + rp(sp) + '</b>' : sp === 0 ? '<b>✅ Lunas</b>' : '<b>✅ Lunas</b>, kelebihan bayar ' + rp(-sp) + ' <i>(cek ke manajemen)</i>') +
      (Number(x.potong_gaji) ? ' <i>(sudah termasuk potong gaji ' + rp(x.potong_gaji) + ')</i>' : '');
    if (Number(x.utang_moscow)) h += '\n📒 Utang Moscow ke ' + esc(x.orang) + ': <b>' + rp(x.utang_moscow) + '</b>';
    return h + (h ? '\n<i>Dihitung sejak 1 Des 2026.</i>' : '');
  }
  async function kirimSisa(chat: Any, balasKe: number, nama: string) {
    const orang = nama ? (await cariOrang(nama)) || nama : null;
    const r = await sb.rpc('pj_saldo', { p_orang: orang });
    const d = (Array.isArray(r.data) ? r.data : []).filter((x: Any) => Number(x.sisa_piutang) || Number(x.utang_moscow));
    let h = '📒 <b>Sisa kasbon & pinjaman</b> <i>(sejak 1 Des 2026)</i>';
    if (!d.length) h += '\n\nTidak ada yang tersisa' + (orang ? ' untuk ' + esc(orang) : '') + '.';
    d.forEach((x: Any) => { h += '\n• ' + esc(x.orang) + (Number(x.sisa_piutang) > 0 ? ': belum kembali <b>' + rp(x.sisa_piutang) + '</b>' : Number(x.sisa_piutang) < 0 ? ': lunas, kelebihan bayar ' + rp(-Number(x.sisa_piutang)) : '') + (Number(x.utang_moscow) ? (Number(x.sisa_piutang) ? ' ·' : ':') + ' utang Moscow <b>' + rp(x.utang_moscow) + '</b>' : ''); });
    await api('sendMessage', { chat_id: chat, reply_to_message_id: balasKe, parse_mode: 'HTML', text: h.slice(0, 4000) });
  }

  // 3 Des 2026: catatan Purchasing yang cocok barangnya, tapi rekening di bukti BEDA (mis. Purchasing ShopeePay, bukti transfer BCA).
  // Hasil: data untuk kartu "Rekeningnya beda" (tombol ✂️ Pisahkan / 📎 Tetap). null = rekening sama / tidak bisa dipastikan.
  async function cekBedaRekening(b: Any, r: Any, trs: string[], nominal: number, ikut: number[]) {
    if (!Array.isArray(trs) || trs.length !== 1 || !nominal) return null;
    const q = await sb.from('acc_log').select('no,akun,nominal,pengisi').eq('no', trs[0]).eq('status', 'Aktif').limit(1);
    const l = (q.data || [])[0];
    if (!l || !/^purchasing:/i.test(String(l.pengisi || ''))) return null;
    if (nominal > Number(l.nominal) + 1000) return null;
    const akunB = AKUN.indexOf(String(b.akun || '')) > -1 ? String(b.akun) : '';
    const bank = !!(r && (r.jenis_bayar === 'transfer_bank' || adalahTransfer(r)));
    if (akunB ? akunB === l.akun : !(bank && !/^Rekening /.test(String(l.akun)))) return null;
    const it = (await barangSistem(String(b.tanggal || hariWita()))).filter((x: Any) => String(x.tr) === String(trs[0]).trim() && Math.abs(Number(x.v) - nominal) <= 1000)[0];
    return { tr: String(trs[0]).trim(), akun_lama: String(l.akun), tot: Number(l.nominal), v: Math.round(nominal), akun: akunB,
      ket: t(it ? it.n : (r && (r.ringkasan || r.penerima)) || 'barang', 60), ikut };
  }

  // Pasangan dari AI (kode Bn) dulu; kalau tidak ada / jumlahnya jauh, cadangan: kombinasi harga + kata nama.
  function cocokBarang(r: Any, items: Any[], nominal: number, teks: string) {
    let h: Any = null;
    const pasang: Any[] = [];
    for (const s of (Array.isArray(r.sistem) ? r.sistem : [])) {
      const mk = /^B(\d+)$/i.exec(String((s && s.kode) || '').trim());
      const it = mk ? items[Number(mk[1]) - 1] : null;
      if (it && !pasang.some((p) => p.it === it)) pasang.push({ it, nota: t(s.nota, 60) });
    }
    if (pasang.length) {
      const sum = pasang.reduce((a, p) => a + Number(p.it.v), 0);
      h = { pick: pasang.map((p) => p.it), sum, d: Math.abs(sum - nominal), semua: true, pasang: pasang.map((p) => ({ nota: p.nota, sistem: p.it.n, v: Number(p.it.v) })) };
    }
    if (!h || h.d > nominal * 0.15) {
      const namaBukti = (Array.isArray(r.barang) ? r.barang.map((x: Any) => String((x && x.nama) || '')) : []).concat([String(r.ringkasan || ''), teks]);
      const c = cariBarang(items, nominal, namaBukti);
      if (c) h = { ...c, pasang: c.pick.map((x: Any) => ({ nota: '', sistem: x.n, v: Number(x.v) })) };
    }
    if (!h || h.d > nominal * 0.15) return null;
    const tr = Array.from(new Set(h.pick.map((x: Any) => String(x.tr)))) as string[];
    return { yakin: !!h.semua && h.d <= Math.max(5000, nominal * 0.01),
      kd: { tr, pg: h.pick.map((x: Any) => x.pg), n: h.pick.map((x: Any) => x.n), sum: h.sum, beda: h.sum - nominal, pasang: h.pasang } };
  }

  // Rencana bayar: barang di bukti yang cocok dengan pengajuan BELUM dibayar (P) / PO lokal (O); B = yang sudah tercatat.
  function rencanaBayar(r: Any, belum: Any, items: Any[], nominal: number) {
    const P = (belum && belum.p) || [], I = (belum && belum.i) || [], O = (belum && belum.o) || [];
    const p: Any[] = [], im: Any[] = [], o: Any[] = [], bTr: string[] = [], bPs: Any[] = [], notaPakai: string[] = [];
    const baris = (x: Any, tot: number, nota: string) => ({ no: x.no, n: x.n, q: Number(x.q), s: x.s, t: tot > 0 ? tot : Math.round(Number(x.h) * Number(x.q)), nota });
    for (const s of (Array.isArray(r.sistem) ? r.sistem : [])) {
      const m = /^([BPIO])(\d+)$/i.exec(String((s && s.kode) || '').trim()); if (!m) continue;
      const i = Number(m[2]) - 1, jn = m[1].toUpperCase(), nota = t(s.nota, 60), tot = Math.round(Number(s.total) || 0);
      if (jn === 'P' && P[i] && !p.some((x) => x.no === P[i].no)) p.push(baris(P[i], tot, nota));
      else if (jn === 'I' && I[i] && !im.some((x) => x.no === I[i].no)) im.push(baris(I[i], tot, nota));
      else if (jn === 'O' && O[i] && !o.some((x) => x.no === O[i].no)) o.push({ no: O[i].no, sup: O[i].sup, tot: Number(O[i].tot), nota });
      else if (jn === 'B' && items[i] && bTr.indexOf(String(items[i].tr)) === -1) { bTr.push(String(items[i].tr)); bPs.push({ nota, sistem: items[i].n, v: Number(items[i].v) }); }
      else continue;
      notaPakai.push(nota.toLowerCase());
    }
    if (!p.length && !im.length && !o.length) return null;
    const tol = Math.max(5000, nominal * 0.01), bagi = p.concat(im);
    let sisa = nominal - bPs.reduce((a, x) => a + x.v, 0) - o.reduce((a, x) => a + x.tot, 0) - bagi.reduce((a, x) => a + x.t, 0);
    if (bagi.length && Math.abs(sisa) <= tol && sisa !== 0) {   // selisih kecil (ongkir / pembulatan): dibagi ke barang pengajuan sebanding harga
      const dasar = bagi.reduce((a, x) => a + x.t, 0) || 1; let pakai = 0;
      bagi.forEach((x, k) => { const tambah = k === bagi.length - 1 ? sisa - pakai : Math.round(sisa * x.t / dasar); x.t += tambah; pakai += tambah; });
      sisa = 0;
    }
    const sisaKet = (Array.isArray(r.barang) ? r.barang : []).map((x: Any) => t(x && x.nama, 40)).filter((n: string) => n && !notaPakai.some((u) => u.indexOf(n.toLowerCase().slice(0, 12)) > -1)).join(', ');
    return { toko: t(r.penerima, 60), p, i: im, o, b: bTr, bps: bPs, sisa: sisa > tol ? Math.round(sisa) : 0, sisa_ket: t(sisaKet, 120), kurang: sisa < -tol ? Math.round(-sisa) : 0 };
  }
  // 28 Nov 2026: kenali belanja impor vs lokal dari isi bukti (penerima, ringkasan, keterangan pengirim).
  // 28 Nov 2026 (rev): QRIS / VA / e-wallet / minimarket = CARA BAYAR, bukan asal barang -> tidak dipakai sebagai tanda lokal.
  // Urutan: tanda impor kuat (forwarder, kode IMP, mata uang) -> marketplace/toko lokal -> kata umum impor -> ragu.
  const RE_IMPOR_KUAT = /mitraco|lintas nusa|melani puspa|sinovar|sentral cargo|central cargo|var express|forwarder|\bimp ?\d{3,}|\brmb\b|\bcny\b/i;
  const RE_LOKAL = /shopee|tokopedia|tiktok ?shop|lazada|blibli|bukalapak|\btoko |sabah kimia|bintang warna/i;
  const RE_IMPOR = /\bimpor|\bimport|china|cina|tiongkok|procurement|\busd\b/i;
  function asalBukti(b: Any, r: Any, kategori: string): string {
    const teks = [r && r.penerima, r && r.ringkasan, r && r.ref, b && b.caption, b && b.keterangan].map((x: Any) => String(x || '')).join(' ');
    if (r && (r.asal === 'impor' || r.asal === 'lokal')) return r.asal;   // sudah dipilih pengirim (tombol 🌏 Impor / 🏠 Lokal)
    if (RE_IMPOR_KUAT.test(teks)) return 'impor';
    if (RE_LOKAL.test(teks)) return 'lokal';   // marketplace / toko = beli lokal, walau nama barangnya "import"
    if (RE_IMPOR.test(teks)) return 'impor';
    // 28 Nov 2026 (usul manajemen): tanpa petunjuk = ragu -> bukti Mike ditanyakan dengan tombol Impor / Lokal, tidak ditebak.
    return /^mike/i.test(String((b && b.pengirim) || '')) && (BELANJA.indexOf(kategori) > -1 || kategori === 'Ongkos kirim & ekspedisi') ? 'ragu' : 'lokal';
  }
  // Bukti impor biasanya hanya transfer (tanpa rincian barang): tampilkan pengajuan impor yang menunggu dibayar untuk dicentang.
  function pilihImpor(r: Any, belum: Any, jenis = 'i') {
    // 4 Des 2026: jenis 'p' = pengajuan lokal Purchasing (pintu bayar satu-satunya = bukti Telegram)
    const calon = ((belum && belum[jenis]) || []).slice(0, jenis === 'p' ? 10 : 8).map((x: Any) => ({ no: x.no, n: x.n, q: Number(x.q), s: x.s, h: Number(x.h) || 0 }));
    return calon.length ? { toko: t(r.penerima, 60), p: [], i: [], o: [], b: [], bps: [], sisa: 0, sisa_ket: '', kurang: 0, calon, pilih: [], jenis } : null;
  }
  // total bukti dibagi ke pengajuan impor yang dicentang, sebanding perkiraan harga x qty
  function hitungImpor(rc: Any, nominal: number) {
    const dipilih = rc.calon.filter((x: Any) => rc.pilih.indexOf(x.no) > -1);
    const bobot = dipilih.map((x: Any) => (x.h > 0 ? x.h * x.q : 0));
    const jb = bobot.reduce((a: number, x: number) => a + x, 0);
    let pakai = 0;
    const isi = dipilih.map((x: Any, k: number) => {
      const v = k === dipilih.length - 1 ? nominal - pakai : Math.round(nominal * (jb > 0 ? bobot[k] / jb : 1 / dipilih.length));
      pakai += v; return { no: x.no, n: x.n, q: x.q, s: x.s, t: v, nota: '' };
    });
    if (rc.jenis === 'p') { rc.p = isi; rc.i = []; } else rc.i = isi;
    return rc;
  }
  function pindahValid(pd: Any, nama: string) {
    if (!pd || typeof pd !== 'object') return null;
    const ke = AKUN.indexOf(String(pd.ke)) > -1 ? String(pd.ke) : '';
    let dari = AKUN.indexOf(String(pd.dari)) > -1 ? String(pd.dari) : '';
    if (!ke) return null;
    if (!dari) dari = ke === 'Rekening Belanja' ? 'Rekening PT' : akunBawaan(nama, 0);
    if (dari === ke) dari = '';
    return { dari, ke, biaya: Math.max(0, Math.round(Number(pd.biaya) || 0)) };
  }
  function teksRencana(rc: Any) {
    let h = '';
    (rc.i || []).forEach((x: Any) => { h += '\n• 🌏 ' + (x.nota && x.nota.toLowerCase() !== String(x.n).toLowerCase() ? esc(x.nota) + ' → ' : '') + '<b>' + esc(x.no) + ' ' + esc(x.n) + '</b> · ' + x.q + ' ' + esc(x.s) + ' · ' + rp(x.t); });
    rc.p.forEach((x: Any) => { h += '\n• ' + (x.nota && x.nota.toLowerCase() !== String(x.n).toLowerCase() ? esc(x.nota) + ' → ' : '') + '<b>' + esc(x.no) + ' ' + esc(x.n) + '</b> · ' + x.q + ' ' + esc(x.s) + ' · ' + rp(x.t); });
    rc.o.forEach((x: Any) => { h += '\n• ' + (x.nota ? esc(x.nota) + ' → ' : '') + '<b>PO ' + esc(x.no) + ' ' + esc(x.sup) + '</b> · ' + rp(x.tot); });
    (rc.bps || []).forEach((x: Any) => { h += '\n• ' + esc(x.nota || '') + ' → <b>' + esc(x.sistem) + '</b> · ' + rp(x.v) + ' <i>(sudah tercatat, ' + esc(rc.b.join(', ')) + ')</i>'; });
    if (rc.sisa) h += '\n• <i>di luar pengajuan' + (rc.sisa_ket ? ': ' + esc(rc.sisa_ket) : '') + '</i> · ' + rp(rc.sisa) + ' <i>(dicatat terpisah)</i>';
    if (rc.kurang) h += '\n\n⚠️ <b>Total pengajuan lebih besar ' + rp(rc.kurang) + ' dari nota.</b> Ada yang belum dibeli? Tekan ✏️ Ubah atau 📝 Catat biasa.';
    return h;
  }

  // ---------- invoice + bukti transfer yang dikirim bersamaan = satu pembayaran ----------
  // Pasangan: pengirim sama, maks 30 menit, nominal sama (±1%), satu invoice / tagihan (belum_bayar) dan satu bukti bayar.
  // invoice / nota dari penjual vs bukti transfer dari bank
  function adalahInvoice(r: Any): boolean { return !!(r && (r.belum_bayar || r.dokumen === 'invoice' || r.dokumen === 'nota' || adalahPesananMp(r))); }
  // 4 Des 2026: screenshot rincian pesanan marketplace (dibaca "lainnya"/"shopeepay") yang dikirim bersama bukti transfer VA
  // diperlakukan seperti invoice, supaya dilampirkan ke transfer yang sama dan tidak muncul daftar pesanan Purchasing.
  function adalahPesananMp(r: Any): boolean {
    if (!r || r.dokumen === 'transfer' || r.dokumen === 'invoice' || r.dokumen === 'nota') return false;
    const teks = String((r.penerima || '') + ' ' + (r.ringkasan || '') + ' ' + (r.toko || '')).toLowerCase();
    return r.jenis_bayar === 'shopeepay' || /shopee|tokopedia|tiktok|lazada/.test(teks);
  }
  function adalahTransfer(r: Any): boolean { return !!(r && !r.belum_bayar && (r.dokumen === 'transfer' || (!r.dokumen && r.jenis_bayar === 'transfer_bank'))); }
  // nominal transfer boleh lebih besar dari invoice sebesar biaya transfer (maks Rp10.000), atau beda <= 1%
  function nominalPas(tf: number, inv: number): boolean { const d = tf - inv; return Math.abs(d) <= Math.max(1, inv * 0.01) || (d >= 0 && d <= 10000); }
  async function saudara(id: number, uid: string, nominal: number, invoice: boolean) {
    const r = await sb.from('bb_bukti').select('*').eq('uid', uid).neq('id', id).gte('waktu', new Date(Date.now() - 30 * 60e3).toISOString())
      .gte('nominal', Math.floor(nominal * 0.99) - 10000).lte('nominal', Math.ceil(nominal * 1.01) + 10000).not('status', 'in', '(gagal,bukan,sama)').order('id', { ascending: false }).limit(8);
    return (r.data || []).filter((x: Any) => x.baca && !x.baca.lampiran_untuk && !x.baca.pindah &&
      (invoice ? adalahTransfer(x.baca) && nominalPas(Number(x.nominal), nominal) : adalahInvoice(x.baca) && nominalPas(nominal, Number(x.nominal))))[0] || null;
  }
  // keterangan dari invoice (barang / tujuan) + penerima transfer; nominal & tanggal tetap dari bukti transfer
  function ketGabung(inv: Any, tf: Any, nama: string, nominal: number, invNom: number): string {
    const a = String((inv && inv.ringkasan) || '').trim(), pen = String((tf && tf.penerima) || (inv && inv.penerima) || '').trim();
    const biaya = nominal - invNom > 0 && nominal - invNom <= 10000 ? ' + biaya transfer ' + rp(nominal - invNom).replace(/<[^>]+>/g, '') : '';
    return t((a || 'Pembayaran invoice') + biaya + (pen ? ', transfer ke ' + pen : '') + ' [Telegram: ' + nama + ']', 200);
  }
  // bukti yang sudah tercatat: lampiran (invoice) ikut ditautkan ke transaksi accounting yang sama
  async function tempelLampiran(b: Any, nos: Any) {
    const L = b && b.baca && Array.isArray(b.baca.lampiran) ? b.baca.lampiran : [];
    const N = (Array.isArray(nos) ? nos : String(nos || '').split(',')).map((x: Any) => String(x).trim()).filter(Boolean);
    if (!N.length) return;
    for (const lid of L) await sb.rpc('bb_tempel', { p_id: Number(lid), p_nos: N });
  }
  function noDari(acc: Any): string[] { return String(acc || '').split(',').map((x) => x.trim()).filter(Boolean); }
  // 19 Des 2026: beberapa nota / invoice dibayar dengan SATU transfer (mis. 2 nota dari toko yang sama, dikirim sekaligus).
  // Cari kombinasi 2-6 nota yang belum dicatat & belum tergabung (pengirim sama, maks 30 menit) yang jumlahnya pas dengan transfer.
  // Nota dari album yang sama diutamakan; kalau beberapa kombinasi sama pas, yang selisihnya paling kecil.
  async function notaBanyak(id: number, uid: string, nominal: number, album: string): Promise<Any[] | null> {
    const q = await sb.from('bb_bukti').select('*').eq('uid', uid).neq('id', id).gte('waktu', new Date(Date.now() - 30 * 60e3).toISOString())
      .in('status', ['usul', 'tunggu']).gt('nominal', 0).lt('nominal', nominal).order('id').limit(10);
    const L = (q.data || []).filter((x: Any) => x.baca && !x.acc_no && !x.baca.lampiran_untuk && !x.baca.pindah && adalahInvoice(x.baca) && !adalahTransfer(x.baca));
    let best: Any[] | null = null, bestSkor = -1, bestD = Infinity;
    const pick: Any[] = [];
    const rec = (i: number, sum: number) => {
      if (pick.length >= 2 && nominalPas(nominal, sum)) {
        const skor = album ? pick.filter((x) => x.baca.album === album).length : 0, d = Math.abs(nominal - sum);
        if (skor > bestSkor || (skor === bestSkor && d < bestD)) { best = pick.slice(); bestSkor = skor; bestD = d; }
      }
      if (pick.length === 6) return;
      for (let k = i; k < L.length; k++) {
        const v = Number(L[k].nominal);
        if (sum + v > nominal + 10000) continue;
        pick.push(L[k]); rec(k + 1, sum + v); pick.pop();
      }
    };
    rec(0, 0);
    return best;
  }

  // 21 Des 2026: SATU nota / kuitansi dibayar dengan BEBERAPA transfer (mis. DP lalu pelunasan sewa, kuitansi Rp55 jt = Rp5 jt + Rp50 jt).
  // Tanpa ini kuitansinya tampil sebagai pembayaran baru dan bisa tercatat dobel.
  const GELAR: Record<string, string> = { ib: 'ida bagus', ia: 'ida ayu', gst: 'gusti', md: 'made', kt: 'ketut', wy: 'wayan', nym: 'nyoman', gd: 'gede', kd: 'kadek', km: 'komang', ngh: 'nengah' };
  const RE_BUANG = /^(pt|cv|ud|tb|toko|bpk|bapak|pak|ibu|bu|sdr|sdri|se|sh|st|mm|ip|rek|rekening|bank|bca|bri|bni|mandiri|danamon|bsi|ni|an)$/;
  // gelar & nama urutan lahir tidak membedakan orang ("Ida Bagus Tirtha" vs "Ida Bagus Putra" = dua orang)
  const RE_UMUM = /^(ida|bagus|ayu|gusti|made|ketut|wayan|nyoman|gede|kadek|komang|nengah|putu|ngurah|anak|agung|dewa|desak|cokorda|luh|muhammad|mohammad|moh|ahmad|abdul|siti|nur)$/;
  function tokenNama(v: Any): string[] {
    const out: string[] = [];
    String(v || '').toLowerCase().replace(/\([^)]*\)/g, ' ').replace(/[^a-z\s]/g, ' ').split(/\s+/).filter(Boolean)
      .forEach((w) => (GELAR[w] || w).split(' ').forEach((x) => { if (x.length >= 2 && !RE_BUANG.test(x)) out.push(x); }));
    return out;
  }
  // nama sama walau disingkat (IB = Ida Bagus) atau terpotong oleh bank ("TIRTHA SUB" = "Tirtha Subhana")
  function namaMirip(a: Any, b: Any): boolean {
    const A = tokenNama(a).filter((x) => !RE_UMUM.test(x)), B = tokenNama(b).filter((x) => !RE_UMUM.test(x));
    if (!A.length || !B.length) return false;
    const pakai: Record<number, boolean> = {}; let n = 0, panjang = 0;
    A.forEach((x) => {
      const i = B.findIndex((y, j) => !pakai[j] && (x === y || (Math.min(x.length, y.length) >= 3 && (x.startsWith(y) || y.startsWith(x)))));
      if (i > -1) { pakai[i] = true; n++; panjang = Math.max(panjang, Math.min(x.length, B[i].length)); }
    });
    return n >= 2 || (n === 1 && Math.min(A.length, B.length) === 1 && panjang >= 5);
  }
  // Cari 2-4 bukti transfer ke penerima yang sama (45 hari terakhir, sudah dicatat atau belum) yang jumlahnya sama dengan nota ini.
  async function cicilan(id: number, uid: string, nominal: number, penerima: string): Promise<Any[] | null> {
    const q = await sb.from('bb_bukti').select('*').neq('id', id).gte('waktu', new Date(Date.now() - 45 * 864e5).toISOString())
      .in('status', ['usul', 'tunggu', 'dicatat']).gt('nominal', 0).lt('nominal', nominal).order('id', { ascending: false }).limit(80);
    const baru = Date.now() - 30 * 60e3, adaNama = tokenNama(penerima).length > 0;
    let L = (q.data || []).filter((x: Any) => x.baca && adalahTransfer(x.baca) && x.baca.arah !== 'masuk' && !x.baca.pindah && !x.baca.pj && !x.baca.lampiran_untuk &&
      !(Array.isArray(x.baca.lampiran) && x.baca.lampiran.length) &&
      (x.status === 'dicatat' ? !!x.acc_no && namaMirip(penerima, x.baca.penerima)
        : namaMirip(penerima, x.baca.penerima) || (!adaNama && String(x.uid) === String(uid) && new Date(x.waktu).getTime() >= baru)));
    // yang sudah dicatat harus masih aktif di accounting
    const nos = L.filter((x: Any) => x.status === 'dicatat').flatMap((x: Any) => noDari(x.acc_no));
    if (nos.length) {
      const a = await sb.from('acc_log').select('no,status').in('no', nos);
      const batal: Record<string, boolean> = {};
      (a.data || []).forEach((y: Any) => { if (String(y.status || 'Aktif') === 'Batal') batal[String(y.no).trim()] = true; });
      L = L.filter((x: Any) => x.status !== 'dicatat' || !noDari(x.acc_no).some((n) => batal[n]));
    }
    L = L.slice(0, 14);
    let best: Any[] | null = null, bestD = Infinity;
    const pick: Any[] = [];
    const rec = (i: number, sum: number) => {
      if (pick.length >= 2 && Math.abs(sum - nominal) <= 10000 && Math.abs(sum - nominal) < bestD) { best = pick.slice(); bestD = Math.abs(sum - nominal); }
      if (pick.length === 4) return;
      for (let k = i; k < L.length; k++) { const v = Number(L[k].nominal); if (sum + v > nominal + 10000) continue; pick.push(L[k]); rec(k + 1, sum + v); pick.pop(); }
    };
    rec(0, 0);
    return best;
  }
  // true = nota sudah ditangani (ditanyakan / dijadikan lampiran), alur biasa tidak dilanjutkan
  async function gabungCicilan(b: Any, r: Any, id: number, uid: string, nominal: number): Promise<boolean> {
    const tf = await cicilan(id, uid, nominal, String((r && r.penerima) || ''));
    if (!tf) return false;
    tf.sort((x: Any, y: Any) => Number(x.id) - Number(y.id));
    const sudah = tf.filter((x: Any) => x.status === 'dicatat'), belum = tf.filter((x: Any) => x.status !== 'dicatat');
    const sum = tf.reduce((a: number, x: Any) => a + Number(x.nominal), 0);
    const garis = (x: Any) => tglId(x.tanggal) + ' · ' + (x.akun || '-') + ' · ' + rp(x.nominal) + ' · ' + (x.acc_no ? x.acc_no : 'belum dicatat');
    if (!belum.length) {
      // semua pembayarannya sudah tercatat: tanyakan, jangan tempel sendiri
      const kd = { acc: true, tr: sudah.flatMap((x: Any) => noDari(x.acc_no)), sum, beda: sum - nominal, pasang: [],
        alasan: 'gabungan ' + tf.length + ' pembayaran ke penerima yang sama', n: sudah.map(garis) };
      const nb = await ubah(id, { baca: { ...r, kandidat: kd } });
      await tampil(nb);
      return true;
    }
    // sebagian / semua transfernya belum dicatat: nota jadi lampiran, yang dicatat tetap bukti transfernya
    for (const x of belum) await ubah(x.id, { baca: { ...x.baca, lampiran: [...(Array.isArray(x.baca.lampiran) ? x.baca.lampiran : []), id] } });
    if (sudah.length) await sb.rpc('bb_tempel', { p_id: id, p_nos: sudah.flatMap((x: Any) => noDari(x.acc_no)) });
    const nb = await ubah(id, { status: sudah.length ? 'cocok' : 'sama', catatan: 'Nota untuk bukti transfer ' + tf.map((x: Any) => '#' + x.id).join(', '),
      baca: { ...r, lampiran_untuk: belum[0].id, gabung_tf: tf.map((x: Any) => x.id) } });
    await tampil(nb, '📎 <b>Nota / kuitansi dari ' + esc(b.pengirim) + '</b> · ' + rp(nominal) + '\nSama dengan ' + tf.length + ' pembayaran:' +
      tf.map((x: Any) => '\n• ' + esc(garis(x))).join('') + '\n= ' + rp(sum) + '\n<i>Nota ini tidak dicatat terpisah, hanya dilampirkan. Catat dari kartu bukti transfernya.</i>');
    return true;
  }

  // ---------- proses satu bukti ----------
  async function proses(m: Any) {
    const chat = m.chat, dari = m.from || {}, uid = String(dari.id);
    const nama = (await anggota(uid)) || t([dari.first_name, dari.last_name].join(' '), 40) || 'Anggota';
    const terdaftar = !!(await anggota(uid));
    let teks = t(m.caption || m.text || '', 300);
    // 19 Des 2026: album (beberapa foto sekaligus) -> caption hanya ada di foto pertama; foto berikutnya memakai caption album itu.
    const album = m.media_group_id ? String(m.media_group_id) : '';
    let captionAlbum = false;
    if (album && !teks) {
      const sa = await sb.from('bb_bukti').select('caption').eq('uid', uid).contains('baca', { album }).not('caption', 'is', null).order('id').limit(1);
      const c = (sa.data || [])[0];
      if (c && c.caption) { teks = t(c.caption, 300); captionAlbum = true; }
    }
    let fileId = '', mime = '', jenis = 'teks';
    if (m.photo && m.photo.length) { fileId = m.photo[m.photo.length - 1].file_id; mime = 'image/jpeg'; jenis = 'foto'; }
    else if (m.document) {
      const mt = String(m.document.mime_type || '');
      if (mt === 'application/pdf' || /^image\/(jpeg|png|webp|gif)$/.test(mt)) { fileId = m.document.file_id; mime = mt; jenis = mt === 'application/pdf' ? 'pdf' : 'foto'; }
      else return;
      if (Number(m.document.file_size) > 8 * 1024 * 1024) return api('sendMessage', { chat_id: chat.id, reply_to_message_id: m.message_id, text: '⚠️ File terlalu besar (maks 8 MB). Kirim sebagai foto.' });
    }
    const tglPesan = hariWita(Number(m.date) * 1000);
    const ins = await sb.from('bb_bukti').insert({ chat: String(chat.id), msg: m.message_id, uid, pengirim: nama, file_id: fileId || null, file_jenis: jenis,
      caption: captionAlbum ? null : (teks || null), status: 'baru', baca: album ? { album } : null }).select('id').single();
    if (ins.error) { console.error('bb insert', ins.error); return; }
    const id = ins.data.id;
    const tunggu = await api('sendMessage', { chat_id: chat.id, reply_to_message_id: m.message_id, text: '⏳ Membaca bukti…' + (terdaftar ? '' : '\n<i>Ketik /saya NAMA sekali (Junior / Mike / Viory / Daffa / Ronny / Iqbal) supaya Admin Accounting mengenali kamu.</i>'), parse_mode: 'HTML' });
    const robotMsg = tunggu && tunggu.ok ? tunggu.result.message_id : null;
    await sb.from('bb_bukti').update({ robot_msg: robotMsg }).eq('id', id);

    // unduh & arsipkan
    let data: Uint8Array | undefined;
    if (fileId) {
      const f = await api('getFile', { file_id: fileId });
      if (f && f.ok) {
        const res = await fetch('https://api.telegram.org/file/bot' + TOKEN + '/' + f.result.file_path);
        if (res.ok) {
          data = new Uint8Array(await res.arrayBuffer());
          const ext = mime === 'application/pdf' ? 'pdf' : (mime.split('/')[1] || 'jpg');
          const jalur = tglPesan.slice(0, 7) + '/' + id + '.' + ext;
          const u = await sb.storage.from('bukti-bayar').upload(jalur, data, { contentType: mime, upsert: true });
          if (!u.error) await sb.from('bb_bukti').update({ berkas: jalur }).eq('id', id);
        }
      }
      if (!data) { await tampil({ chat: String(chat.id), robot_msg: robotMsg }, '⚠️ Foto tidak bisa diunduh dari Telegram. Kirim ulang ya.'); await ubah(id, { status: 'gagal' }); return; }
    }
    const items = await barangSistem(tglPesan);
    const belum = (await sb.rpc('bb_belum_bayar')).data || { p: [], o: [] };
    const r = await baca({ data, mime, teks, tglPesan, daftar: items, padanan: await padananUntuk(items), belum, album: !!album });
    if (album && r && !r.galat) r.album = album;
    if (r.galat) {
      const p = r.galat === 'kunci' ? '⚠️ Admin Accounting belum bisa membaca bukti: kunci AI belum dipasang di server. Bukti tersimpan, nanti dibaca ulang.' : (m.ulang ? '⚠️ Bukti tetap belum terbaca setelah dibaca ulang. Kirim ulang fotonya (lebih jelas / dipotong), atau tulis nominal + keterangannya sebagai teks.'
        : '⚠️ Bukti belum terbaca (' + esc(r.pesan || 'AI') + '). Admin Accounting akan membaca ulang otomatis dalam 1 jam, atau kirim ulang sekarang.');
      await ubah(id, { status: 'gagal', catatan: p }); await tampil({ chat: String(chat.id), robot_msg: robotMsg }, p); return;
    }
    // 3 Des 2026: grup Kasbon & Pinjaman -> tidak dicocokkan ke Purchasing; kartu khusus (jenis + orang)
    const gp = await atur('grup_pinjam');
    if (gp && String(gp.chat) === String(chat.id)) { await prosesPinjam(id, r, teks, nama, uid, tglPesan); return; }
    let nominal = Math.round(Number(r.nominal) || 0) || (teks ? angka(teks) || 0 : 0);
    const tanggal = /^\d{4}-\d{2}-\d{2}$/.test(String(r.tanggal || '')) && String(r.tanggal) <= tglPesan ? String(r.tanggal) : tglPesan;
    if (nominal < 0) nominal = 0;
    let kategori = KATEGORI.indexOf(String(r.kategori)) > -1 ? String(r.kategori) : 'Biaya lain-lain';
    // siapa yang membayar (bisa beda dengan pengirim bukti, mis. Viory meneruskan bukti transfer Junior)
    const pembayar = pembayarDari(teks, String(r.atas_nama || '')) || nama;
    r.pembayar = pembayar;
    // rekening asal: caption > rekening yang terbaca di bukti > bawaan pembayar; kalau tidak jelas robot BERTANYA (tidak menebak)
    let akun = akunDariTeks(teks) || (AKUN.indexOf(String(r.sumber)) > -1 ? String(r.sumber) : '');
    if (!akun) akun = pembayar === 'Viory' ? (String(r.jenis_bayar) === 'shopeepay' ? 'ShopeePay' : '') : akunBawaan(pembayar, nominal);
    const ket = t((r.ringkasan || teks || 'Pengeluaran') + (r.penerima && String(r.ringkasan || '').toLowerCase().indexOf(String(r.penerima).toLowerCase()) === -1 ? ' (' + r.penerima + ')' : ''), 150);
    // 19 Des 2026: kategori barang jualan mengikuti asal (marketplace / toko = lokal; supplier / forwarder impor = impor)
    const asal0 = asalBukti({ caption: teks, pengirim: nama, keterangan: ket }, r, kategori);
    if (asal0 === 'lokal' && kategori === 'Pembelian barang impor') kategori = 'Pembelian barang dagang lokal';
    else if (asal0 === 'impor' && kategori === 'Pembelian barang dagang lokal') kategori = 'Pembelian barang impor';
    let b = await ubah(id, { baca: r, nominal: nominal || null, tanggal, kategori, akun: akun || null, keterangan: ket, status: 'usul',
      catatan: akun ? null : (pembayar === 'Mike' && nominal >= MIKE_TANYA ? '💬 Nominal besar: dari Rekening PT atau Rekening Belanja? Pilih di bawah.'
        : '💬 Dibayar dari rekening mana? Pilih di bawah.') });

    // bukti kembar (foto yang sama dikirim dua kali)
    if (nominal) {
      const q = sb.from('bb_bukti').select('id,acc_no,status,pengirim,tanggal,baca').neq('id', id).not('status', 'in', '(gagal,bukan)').gte('waktu', new Date(Date.now() - 20 * 86400e3).toISOString());
      // 28 Nov 2026: nomor ref saja tidak cukup (nomor VA Shopee bisa sama untuk banyak pesanan): nominal juga harus sama.
      const kemb = r.ref ? await q.contains('baca', { ref: r.ref }).eq('nominal', nominal).limit(5) : await q.eq('nominal', nominal).eq('tanggal', tanggal).eq('uid', uid).limit(5);
      // invoice dan bukti transfernya bukan kembar (dipasangkan di bawah)
      const k = (kemb.data || []).filter((x: Any) => adalahInvoice(x.baca) === adalahInvoice(r))[0];
      if (k) {
        await ubah(id, { status: 'sama', acc_no: k.acc_no, catatan: 'Sama dengan bukti #' + k.id });
        await tampil(b, '📎 Bukti ini sama dengan yang sudah dikirim sebelumnya' + (k.acc_no ? ' (' + esc(k.acc_no) + ')' : '') + '. Tidak dicatat lagi.');
        return;
      }
    }
    // 21 Des 2026: dokumen susulan (faktur pajak, invoice, surat jalan) yang caption-nya menyebut nomor transaksi + kata lampiran / faktur pajak
    // -> langsung dilampirkan ke transaksi itu. Tidak ditanya rekening, tidak ada tombol Catat (mencegah pembelian tercatat dobel).
    {
      const noLamp = Array.from(new Set((String(teks).toUpperCase().match(/\bTR-\d{6}-\d{3}\b/g) || [])));
      if (noLamp.length && /lampir|faktur\s*pajak|susulan/i.test(teks)) {
        const ada = await sb.from('acc_log').select('no,nominal,status').in('no', noLamp);
        const sah = (ada.data || []).filter((x: Any) => String(x.status || '') !== 'Batal');
        if (sah.length) {
          const nos = sah.map((x: Any) => String(x.no));
          const tp = await sb.rpc('bb_tempel', { p_id: id, p_nos: nos });
          if (!tp.error) {
            const fp = /faktur\s*pajak/i.test(teks + ' ' + String(r.ringkasan || ''));
            b = await ubah(id, { catatan: (fp ? 'Faktur pajak' : 'Dokumen') + ', lampiran ' + nos.join(', ') + '. Bukan pengeluaran baru.', baca: { ...r, lampiran_tr: nos } });
            await tampil(b, '📎 <b>' + (fp ? 'Faktur pajak' : 'Dokumen') + ' sudah dilampirkan</b>\n' + (r.penerima ? esc(t(r.penerima, 60)) + '\n' : '') +
              'Lampiran untuk <b>' + esc(nos.join(', ')) + '</b>' + (sah.length === 1 && Number(sah[0].nominal) ? ' (' + rp(Number(sah[0].nominal)) + ', sudah dicatat)' : '') +
              '.\n\nIni bukan pengeluaran baru, jadi tidak ada yang perlu ditekan.');
            return;
          }
        }
      }
    }
    // 19 Des 2026: caption yang jelas menyebut uang masuk tidak boleh tercatat sebagai pengeluaran (kasus DP penjualan 23 Nov).
    if (r.arah !== 'masuk' && !r.pindah && /\b(uang|dana) masuk\b|\bmasuk dari (customer|cust|pembeli|pelanggan)\b|\b(dp|pelunasan) dari (customer|cust|pembeli|pelanggan)\b/i.test(teks)) r.arah = 'masuk';
    // 25 Nov 2026: bukti UANG MASUK (pembeli transfer ke rekening Moscow): dicocokkan ke order yang masih punya sisa tagihan.
    if (r.arah === 'masuk' && nominal && !pindahValid(r.pindah, pembayar)) {
      const tujuan = ['Rekening PT', 'Rekening Belanja', 'Rekening Danamon'].indexOf(String(r.tujuan)) > -1 ? String(r.tujuan) : 'Rekening PT';
      const dariN = t(r.pengirim_dana || r.atas_nama || '', 60);
      const oc = await sb.rpc('bb_order_terbuka', { p_nominal: nominal, p_teks: [teks, dariN, r.ringkasan || ''].join(' ') });
      const calon = Array.isArray(oc.data) ? oc.data : [];
      b = await ubah(id, { baca: { ...r, masuk: { tujuan, dari: dariN, calon } }, akun: tujuan, kategori: 'Penjualan lain di luar sistem',
        keterangan: t('Uang masuk' + (dariN ? ' dari ' + dariN : '') + (teks ? ' - ' + teks : ''), 150), catatan: null });
      await tampil(b); return;
    }
    // invoice + bukti transfer dikirim bersamaan (album / berurutan): satu pembayaran, dicatat sekali, keduanya dilampirkan
    let tungguInv = false;
    if (nominal) {
      const inv = adalahInvoice(r) && !adalahTransfer(r), sib = (inv || adalahTransfer(r)) ? await saudara(id, uid, nominal, inv) : null;
      if (sib) {
        const nosSib = noDari(sib.acc_no);
        if (inv) {
          if (nosSib.length) {
            await sb.rpc('bb_tempel', { p_id: id, p_nos: nosSib });
            if (nosSib.length === 1) await sb.from('acc_log').update({ keterangan: ketGabung(r, sib.baca, sib.pengirim || nama, Number(sib.nominal), nominal) })
              .eq('no', nosSib[0]).eq('status', 'Aktif').like('pengisi', 'telegram:%');
          }
          else await ubah(id, { status: 'sama', catatan: 'Invoice untuk bukti transfer #' + sib.id });
          b = await ubah(id, { baca: { ...r, lampiran_untuk: sib.id } });
          const sib2 = await ubah(sib.id, { baca: { ...sib.baca, lampiran: ((sib.baca && sib.baca.lampiran) || []).concat([id]) } });
          if (!nosSib.length && ['usul', 'tunggu'].indexOf(sib2.status) > -1) await tampil(sib2);
          await tampil(b, '📎 <b>Invoice dari ' + esc(nama) + '</b> · ' + rp(nominal) + (r.penerima ? ' · ' + esc(t(r.penerima, 60)) : '') + '\n' + (nosSib.length
            ? '✅ Pembayarannya sudah tercatat: ' + esc(nosSib.join(', ')) + '. Invoice dilampirkan, tidak dicatat lagi.'
            : 'Dilampirkan ke bukti transfer yang dikirim bersamaan, tidak dicatat terpisah. Lanjutkan dari kartu bukti transfer.'));
          return;
        }
        if (nosSib.length) {
          // 3 Des 2026: catatan Purchasing yang ditempeli invoice memakai rekening lain (mis. ShopeePay, padahal transfer BCA): tunjukkan, jangan langsung cocok
          const bd = await cekBedaRekening(b, r, nosSib, nominal, [sib.id]);
          if (bd) {
            b = await ubah(id, { baca: { ...r, lampiran: [sib.id], pisah: bd } });
            await ubah(sib.id, { baca: { ...sib.baca, lampiran_untuk: id } });
            await tampil(b); return;
          }
          // invoice terlanjur dicatat: bukti transfer ditempel ke transaksi yang sama; tanggal ikut tanggal bayar (bulan berjalan saja)
          await sb.rpc('bb_tempel', { p_id: id, p_nos: nosSib });
          if (tanggal.slice(0, 7) === hariWita().slice(0, 7)) await sb.from('acc_log').update({ tanggal }).in('no', nosSib).eq('status', 'Aktif');
          b = await ubah(id, { baca: { ...r, lampiran: [sib.id] } });
          await ubah(sib.id, { baca: { ...sib.baca, lampiran_untuk: id } });
          await tampil(b, '🧾 <b>' + esc(nama) + '</b> · ' + rp(nominal) + ' · ' + tglId(tanggal) + '\n✅ <b>Sudah tercatat</b> — ' + esc(nosSib.join(', ')) +
            ' (dari invoice yang dikirim bersamaan).\n📎 Bukti transfer dan invoice dilampirkan, tidak dicatat dua kali.');
          return;
        }
        await ubah(sib.id, { status: 'sama', catatan: 'Invoice untuk bukti transfer #' + id, baca: { ...sib.baca, lampiran_untuk: id } });
        await tampil(sib, '📎 <b>Invoice dari ' + esc(sib.pengirim) + '</b> · ' + rp(sib.nominal) + '\nDilampirkan ke bukti transfer yang dikirim bersamaan, tidak dicatat terpisah.');
        r.lampiran = [sib.id];
        const katInv = KATEGORI.indexOf(String(sib.kategori)) > -1 && kategori === 'Biaya lain-lain' ? String(sib.kategori) : kategori;
        kategori = katInv;
        b = await ubah(id, { baca: r, kategori: katInv, keterangan: t(ketGabung(sib.baca, r, nama, nominal, Number(sib.nominal)).replace(/ \[Telegram: [^\]]*\]$/, ''), 150),
          catatan: (b.catatan ? b.catatan + ' ' : '') + '📎 Invoice terlampir (bukti #' + sib.id + ').' });
      } else if (inv) {
        if (await gabungCicilan(b, r, id, uid, nominal)) return;
        // 10 Nov 2026: invoice yang datang lebih dulu jangan langsung memunculkan pertanyaan: tunggu bukti transfernya (maks ±45 detik).
        // 19 Des 2026: menunggunya di latar (lihat tungguInv di bawah), supaya foto berikutnya dalam kiriman yang sama langsung dibaca.
        await tampil(b, '📎 <b>Invoice dari ' + esc(nama) + '</b> · ' + rp(nominal) + '\n⏳ Menunggu bukti transfernya, nanti digabung jadi satu catatan.');
        tungguInv = true;
      }
      if (!sib && !inv && adalahTransfer(r)) {
        const banyak = await notaBanyak(id, uid, nominal, album);
        if (banyak) {
          const invNom = banyak.reduce((a: number, x: Any) => a + Number(x.nominal), 0);
          for (const x of banyak) {
            const xb = await ubah(x.id, { status: 'sama', catatan: 'Nota untuk bukti transfer #' + id, baca: { ...x.baca, lampiran_untuk: id } });
            await tampil(xb, '📎 <b>Nota dari ' + esc(x.pengirim) + '</b> · ' + rp(x.nominal) + (x.baca.penerima ? ' · ' + esc(t(x.baca.penerima, 50)) : '') +
              '\nDigabung dengan bukti transfer ' + rp(nominal) + ' (' + banyak.length + ' nota). Tidak dicatat terpisah — lanjutkan dari kartu bukti transfer.');
          }
          r.lampiran = banyak.map((x: Any) => x.id);
          r.barang = banyak.flatMap((x: Any) => x.baca.barang || []).slice(0, 20);
          r.sistem = banyak.flatMap((x: Any) => x.baca.sistem || []);
          r.gabung = banyak.map((x: Any) => ({ id: x.id, v: Number(x.nominal), k: t(x.baca.ringkasan || x.keterangan || '', 70) }));
          // kategori dari nota (nilai terbesar), kalau bukti transfer tidak menyebut keperluan
          const hit: Record<string, number> = {};
          banyak.forEach((x: Any) => { if (KATEGORI.indexOf(String(x.kategori)) > -1 && x.kategori !== 'Biaya lain-lain') hit[x.kategori] = (hit[x.kategori] || 0) + Number(x.nominal); });
          const katN = Object.keys(hit).sort((a, c) => hit[c] - hit[a])[0];
          if (katN && kategori === 'Biaya lain-lain') kategori = katN;
          const pen = t(banyak[0].baca.penerima || '', 60), penTf = t(r.penerima || '', 60);
          const ketN = t((pen ? pen + ': ' : '') + banyak.map((x: Any) => t(x.baca.ringkasan || x.keterangan || 'nota', 60) + ' ' + rp(x.nominal)).join(' + ') +
            (nominal - invNom > 0 ? ' + biaya transfer ' + rp(nominal - invNom) : '') +
            (penTf && pen.toLowerCase().indexOf(penTf.toLowerCase().split(' ')[0]) === -1 ? ' (transfer ke ' + penTf + ')' : ''), 150);
          b = await ubah(id, { baca: r, kategori, keterangan: ketN });
        }
      }
    }
    // sisa alur (pindah dana, cocokkan accounting, pengajuan). Untuk invoice dijalankan setelah menunggu bukti transfernya.
    const lanjutkan = async () => {
    // pindah dana antar akun Moscow (PT -> Belanja, Belanja -> ShopeePay / Kas): dicatat sebagai Pindah, bukan pengeluaran
    const pd = pindahValid(r.pindah, pembayar);
    if (pd && nominal) {
      // 3 Des 2026: bayar pesanan Shopee lewat VA BCA. Kalau pesanan yang sama (nominal sama, pengirim sama, < 3 jam)
      // sudah dicatat dari rekening asal yang sama, transfer ini HANYA bukti bayarnya -> dilampirkan, bukan pindah dana (hindari dobel)
      if (pd.ke === 'ShopeePay' && pd.dari) {
        const s = await sb.from('bb_bukti').select('id,acc_no,akun').eq('uid', uid).neq('id', id).eq('nominal', nominal)
          .in('status', ['dicatat', 'cocok']).eq('akun', pd.dari).gte('waktu', new Date(Date.now() - 3 * 3600e3).toISOString()).not('acc_no', 'is', null).limit(1);
        const sib = (s.data || [])[0];
        if (sib) {
          const nos = String(sib.acc_no).split(',').map((x) => x.trim()).filter(Boolean);
          await sb.rpc('bb_tempel', { p_id: id, p_nos: nos }); await tempelLampiran(b, nos);
          await tampil(b, '📎 <b>' + esc(nama) + '</b> · ' + rp(nominal) + ' · ' + tglId(tanggal) +
            '\n✅ Ini bukti bayar pesanan yang sudah dicatat (' + esc(nos.join(', ')) + ', ' + esc(pd.dari) + '). Dilampirkan, tidak dicatat lagi.');
          return;
        }
      }
      const c = await sb.rpc('bb_cocok_pindah', { p_nominal: nominal, p_tanggal: tanggal, p_dari: pd.dari, p_ke: pd.ke });
      const cand = Array.isArray(c.data) && c.data[0];
      if (cand) {
        await sb.rpc('bb_tempel', { p_id: id, p_nos: cand.no }); await tempelLampiran(b, cand.no);
        await tampil(b, '🔁 <b>' + esc(nama) + '</b> · pindah dana ' + rp(nominal) + ' · ' + tglId(tanggal) + '\n' + teksCocok(cand));
        return;
      }
      b = await ubah(id, { baca: { ...r, pindah: pd }, akun: pd.dari || null, kategori: 'Pindah dana',
        keterangan: t(pd.ke === 'ShopeePay' ? 'Top up ShopeePay' : pd.ke === 'Rekening Belanja' ? 'Dana masuk rekening belanja' : 'Pindah dana ke ' + pd.ke, 150) });
      await tampil(b); return;
    }
    // cocokkan dengan accounting
    if (nominal) {
      let cand = await cariTercatat(b);
      if (cand && !cand.yakin) {
        const kp = kandidatAcc(cand), pt = putusMirip(b, nominal, kp.beda, kp.n.join(' '));
        if (pt === 'sama') cand = { ...cand, yakin: true };
        else if (pt === 'beda') cand = null;
        else {
          // nominal beda tapi barangnya mirip: tanyakan, jangan tempel sendiri
          b = await ubah(id, { baca: { ...b.baca, kandidat: kp } });
          await tampil(b); return;
        }
      }
      if (cand) {
        // uang sudah tercatat, tapi barangnya masih ada di pengajuan yang belum dibayar -> tawarkan "Tandai sudah dibayar"
        const rc = rencanaBayar(r, belum, items, nominal);
        if (rc && rc.p.length) {
          b = await ubah(id, { baca: { ...r, tandai: { tr: cand.no, toko: rc.toko, p: rc.p, cocok: cand } } });
          if (await otomatis(b, 't')) return;
          await tampil(b); return;
        }
        await sb.rpc('bb_tempel', { p_id: id, p_nos: cand.no }); await tempelLampiran(b, cand.no);
        await tampil(b, '🧾 <b>' + esc(nama) + '</b> · ' + rp(nominal) + ' · ' + tglId(tanggal) + '\n' + teksCocok(cand));
        return;
      }
    }
    // bukti = tindakan "sudah dibayar": barang cocok dengan pengajuan / PO yang belum dibayar -> tombol ✅ Sudah dibayar (pengirim)
    if (nominal) {
      const rc = rencanaBayar(r, belum, items, nominal);
      if (rc) {
        b = await ubah(id, { baca: { ...r, rencana: rc } });
        if (!rc.kurang && b.akun && await otomatis(b, 'p')) return;
        await tampil(b); return;
      }
      // transfer impor tanpa rincian barang: centang pengajuan impor yang dibayar
      // 28 Nov 2026: hanya bukti yang memang impor (supplier / forwarder impor, kode IMP, China) yang ditawari daftar pengajuan impor.
      // Belanja lokal Mike (Shopee, toko, QRIS, VA) tidak lagi memunculkan daftar ini.
      const asal = asalBukti(b, r, kategori);
      if (asal === 'impor' && !r.belum_bayar) {
        const ri = pilihImpor(r, belum);
        if (ri) { b = await ubah(id, { baca: { ...r, asal: 'impor', rencana: ri } }); await tampil(b); return; }
      }
      if (asal === 'ragu' && !r.belum_bayar) { b = await ubah(id, { baca: { ...r, tanya_asal: true } }); await tampil(b); return; }
    }
    // cocokkan ke rincian barang yang dibayar lewat aplikasi (satu screenshot bisa berisi beberapa barang dari beberapa transaksi)
    if (nominal && items.length) {
      const pc = rencanaPecah(b, r, items, nominal);
      if (pc && await jalankanPecah(b, pc, nama)) return;
      const hasil = cocokBarang(r, items, nominal, teks);
      if (hasil && !hasil.yakin) {
        const pt = putusMirip(b, nominal, hasil.kd.beda, (hasil.kd.n || []).join(' '));
        if (pt === 'sama') hasil.yakin = true;
      }
      if (hasil && (hasil.yakin || putusMirip(b, nominal, hasil.kd.beda, (hasil.kd.n || []).join(' ')) === 'tanya')) {
        const kand = hasil.kd;
        if (hasil.yakin) {
          const bd = await cekBedaRekening(b, r, kand.tr, nominal, []);
          if (bd) { b = await ubah(id, { baca: { ...r, pisah: bd } }); await tampil(b); return; }
          await sb.rpc('bb_tempel', { p_id: id, p_nos: kand.tr }); await tempelLampiran(b, kand.tr);
          await simpanPadanan(kand.pasang);
          await tampil(b, '🧾 <b>' + esc(nama) + '</b> · ' + rp(nominal) + ' · ' + tglId(tanggal) + '\n✅ <b>Sudah tercatat</b> dari belanja lewat aplikasi (nota → sistem):' + barisPasang(kand) +
            '\n= ' + rp(kand.sum) + ' (' + esc(kand.tr.join(', ')) + ')' + (kand.beda ? ' <i>(selisih ' + rp(Math.abs(kand.beda)) + ')</i>' : '') + '\n📎 Bukti dilampirkan, tidak dicatat dua kali.');
          return;
        }
        b = await ubah(id, { baca: { ...r, kandidat: kand } });
      }
    }
    // 4 Des 2026: pembayaran pengajuan HANYA lewat bukti. Belanja Viory yang tidak dikenali barangnya -> Viory memilih sendiri pesanannya.
    if (nama === 'Viory' && BELANJA.indexOf(kategori) > -1 && !r.belum_bayar && !(b.baca && b.baca.kandidat)) {
      const rl = pilihImpor(r, belum, 'p');
      if (rl) { b = await ubah(id, { baca: { ...r, rencana: rl } }); await tampil(b); return; }
    }
    await tampil(b);
    };
    if (tungguInv) {
      const tugas = (async () => {
        for (let i = 0; i < 11; i++) {
          await new Promise((s) => setTimeout(s, 4000));
          const kini = (await sb.from('bb_bukti').select('status,baca').eq('id', id).single()).data;
          if (!kini || kini.status !== 'usul' || (kini.baca && kini.baca.lampiran_untuk)) return;   // sudah digabung oleh bukti transfer
        }
        const kini = (await sb.from('bb_bukti').select('*').eq('id', id).single()).data;
        if (!kini || kini.status !== 'usul' || (kini.baca && kini.baca.lampiran_untuk)) return;
        b = kini;
        if (await gabungCicilan(b, r, id, uid, nominal)) return;
        if (!b.akun) b = await ubah(id, { catatan: '💬 Ini nota / invoice. Kalau bukti transfernya dikirim menyusul, nota otomatis digabung. Kalau dibayar tunai atau tanpa transfer, pilih rekening di bawah.' });
        await lanjutkan();
      })().catch((e) => console.error('bb tunggu invoice', e));
      const ER = (globalThis as Any).EdgeRuntime;
      if (ER && typeof ER.waitUntil === 'function') { ER.waitUntil(tugas); return; }
      await tugas; return;
    }
    await lanjutkan();
  }

  // ---------- pesan di grup ----------
  async function grup(m: Any): Promise<boolean> {
    const chat = m.chat || {}, dari = m.from || {};
    if (dari.is_bot) return false;
    const teks = String(m.text || '').trim();
    if (/^\/grup_bukti\b/i.test(teks)) {
      if ((await peran(dari.id)) !== 'manajemen') { await api('sendMessage', { chat_id: chat.id, reply_to_message_id: m.message_id, text: 'Hanya manajemen Moscow Supplies yang bisa mengatur grup ini.' }); return true; }
      await sb.from('bb_atur').upsert({ kunci: 'grup', nilai: { chat: String(chat.id), nama: chat.title || '' }, diubah: new Date().toISOString() });
      await api('sendMessage', { chat_id: chat.id, reply_to_message_id: m.message_id, parse_mode: 'HTML', text: '✅ Grup ini sekarang <b>grup Bukti Bayar Moscow</b>. Setiap anggota ketik sekali: <b>/saya NAMA</b> (Junior / Mike / Viory / Daffa / Ronny / Iqbal).' });
      return true;
    }
    if (/^\/grup_kasbon\b/i.test(teks)) {
      if ((await peran(dari.id)) !== 'manajemen') { await api('sendMessage', { chat_id: chat.id, reply_to_message_id: m.message_id, text: 'Hanya manajemen Moscow Supplies yang bisa mengatur grup ini.' }); return true; }
      const g0 = await atur('grup');
      if (g0 && String(g0.chat) === String(chat.id)) { await api('sendMessage', { chat_id: chat.id, reply_to_message_id: m.message_id, text: 'Grup ini sudah dipakai untuk Bukti Bayar. Buat grup baru untuk kasbon & pinjaman.' }); return true; }
      await sb.from('bb_atur').upsert({ kunci: 'grup_pinjam', nilai: { chat: String(chat.id), nama: chat.title || '' }, diubah: new Date().toISOString() });
      await api('sendMessage', { chat_id: chat.id, reply_to_message_id: m.message_id, parse_mode: 'HTML', text: '✅ Grup ini sekarang <b>grup Kasbon & Pinjaman Moscow</b>.\n\nKirim foto bukti transfer / nota kasbon, pinjaman, atau pengembalian. Tulis di caption siapa orangnya, mis. <b>kasbon Yopy</b>.\nAdmin Accounting menanyakan jenis dan orangnya, lalu mencatat ke accounting dan menghitung sisa per orang.\n\nSetiap anggota ketik sekali: <b>/saya NAMA</b> (Mike / Junior / Iqbal).' });
      return true;
    }
    const g = await atur('grup'), gp = await atur('grup_pinjam');
    const diPinjam = !!(gp && String(gp.chat) === String(chat.id));
    if ((!g || String(g.chat) !== String(chat.id)) && !diPinjam) return false;
    if (diPinjam && /^\/sisa\b/i.test(teks)) { await kirimSisa(chat.id, m.message_id, teks.replace(/^\/sisa(@\w+)?/i, '').trim()); return true; }
    const ms = /^\/saya(?:@\w+)?\s+(\S+)/i.exec(teks);
    if (ms) {
      const nm = ANGGOTA.filter((a) => a.toLowerCase() === ms[1].toLowerCase().replace(/^fiori$/, 'viory').replace(/^roni$/, 'ronny').replace(/^dava$/, 'daffa'))[0];
      if (!nm) { await api('sendMessage', { chat_id: chat.id, reply_to_message_id: m.message_id, text: 'Nama tidak dikenal. Pilih: ' + ANGGOTA.join(' / ') }); return true; }
      await sb.from('bb_anggota').upsert({ uid: String(dari.id), nama: nm, nama_tg: t([dari.first_name, dari.last_name].join(' '), 60), waktu: new Date().toISOString() });
      const ab = akunBawaan(nm, 0);
      await api('sendMessage', { chat_id: chat.id, reply_to_message_id: m.message_id, parse_mode: 'HTML', text: '✅ Kamu terdaftar sebagai <b>' + nm + '</b>.' +
        (ab ? ' Akun bayar bawaan: <b>' + ab + '</b>' + (nm === 'Mike' ? ' (nominal besar: Admin Accounting menanyakan Rekening PT atau Rekening Belanja)' : '') + '. Kalau beda, tulis di caption (mis. "cash", "shopee", "tf PT").'
          : ' Setiap kirim bukti, <b>tulis saluran bayarnya</b> di caption (mis. "kas", "shopee", "tf belanja").') });
      return true;
    }
    if (teks.startsWith('/')) return true;
    // balasan untuk ✏️ Ubah
    if (m.reply_to_message) {
      const a = await sementara('bu|' + chat.id + '|' + m.reply_to_message.message_id);
      if (a && String(dari.id) === a.uid) { await terapkanUbah(a.id, teks, m); return true; }
    }
    // teks biasa (bukan balasan) dari orang yang baru menekan ✏️ Ubah (maks 15 menit): dianggap jawaban ubah
    if (!m.reply_to_message && teks && !((m.photo && m.photo.length) || m.document)) {
      const bu = await sb.from('tg_sementara').select('kunci,data,kedaluwarsa').like('kunci', 'bu|' + chat.id + '|%')
        .gte('kedaluwarsa', new Date(Date.now() + 6 * 3600e3 - 15 * 60e3).toISOString()).order('kedaluwarsa', { ascending: false }).limit(5);
      const a = (bu.data || []).filter((x: Any) => x.data && String(x.data.uid) === String(dari.id))[0];
      if (a) { await terapkanUbah(Number(a.data.id), teks, m); await sb.from('tg_sementara').delete().eq('kunci', a.kunci); return true; }
    }
    // pertanyaan / kebingungan (bukan bukti): robot menjelaskan dengan bahasa sederhana
    const adaFile = (m.photo && m.photo.length) || m.document, keRobot = !!(m.reply_to_message && m.reply_to_message.from && m.reply_to_message.from.is_bot);
    if (!adaFile && teks && (keRobot || teks.indexOf('?') > -1 || !adaNominal(teks))) {
      const nm = (await anggota(String(dari.id))) || t([dari.first_name, dari.last_name].join(' '), 40) || 'Anggota';
      if (await bantu.jawab(m, nm)) return true;
    }
    if (adaFile || (teks && adaNominal(teks))) { await proses(m); return true; }
    return true;
  }

  async function terapkanUbah(id: number, teks: string, m: Any) {
    const b = await ambil(id); if (!b || ['sama', 'bukan'].indexOf(b.status) > -1) return;
    if (b.status === 'dicatat' || b.status === 'cocok') return ubahTercatat(b, teks, m);
    if (b.baca && b.baca.pj) return ubahPinjam(b, teks, m);
    // 4 Des 2026: jawaban alasan belanja ulang -> langsung lanjut ✅ Sudah dibayar
    if (b.baca && b.baca.rencana && b.baca.rencana.minta_alasan) {
      const al = t(String(teks || '').replace(/\s+/g, ' ').trim(), 200);
      if (al.length < 5) { await api('sendMessage', { chat_id: m.chat.id, reply_to_message_id: m.message_id, text: 'Alasannya minimal 5 huruf ya.' }); return; }
      await ubah(b.id, { baca: { ...b.baca, rencana: { ...b.baca.rencana, alasan: al, minta_alasan: false } } });
      await tombol({ id: '', data: 'b|' + b.id + '|p', from: m.from });
      return;
    }
    const isi: Any = {};
    let sisa = teks;
    // "dibayar Junior" -> pembayar diganti; akun ikut bawaan pembayar kalau belum dipilih
    const mb = RE_DIBAYAR.exec(teks), pb = mb ? cocokNamaOrang(mb[1]) : '';
    if (pb) {
      isi.baca = { ...(b.baca || {}), pembayar: pb };
      sisa = sisa.replace(mb![0], ' ');
      if (!b.akun) { const ab = akunBawaan(pb, Number(b.nominal) || 0); if (ab) { isi.akun = ab; isi.catatan = null; } }
    }
    const d = /(\d{1,2})[\/\-.](\d{1,2})(?:[\/\-.](\d{2,4}))?/.exec(sisa);
    if (d) {
      const y = d[3] ? (d[3].length === 2 ? '20' + d[3] : d[3]) : hariWita().slice(0, 4);
      const tg = y + '-' + ('0' + d[2]).slice(-2) + '-' + ('0' + d[1]).slice(-2);
      if (!isNaN(Date.parse(tg)) && tg <= hariWita()) isi.tanggal = tg;
      sisa = sisa.replace(d[0], ' ');
    }
    const n = adaNominal(sisa) ? angka(sisa) : null;
    if (n) { isi.nominal = n; sisa = sisa.replace(/rp\.?\s*/ig, '').replace(/\d[\d.,]*\s*(k|rb|ribu|jt|juta)?\b/i, ' '); }
    const ak = akunDariTeks(sisa); if (ak) { isi.akun = ak; if (String(b.catatan || '').startsWith('💬')) isi.catatan = null; }
    sisa = t(sisa.replace(/[,;]+/g, ' '), 150);
    if (sisa.length >= 3 && !ak) isi.keterangan = sisa;
    if (!Object.keys(isi).length) { await api('sendMessage', { chat_id: m.chat.id, reply_to_message_id: m.message_id, text: 'Tidak ada yang bisa diubah. Contoh: 150000 / 03/11 / listrik ruko / cash / dibayar Junior' }); return; }
    // nominal diubah: rencana bayar dari AI tidak berlaku lagi (dicatat biasa / bayar lewat aplikasi)
    if (isi.nominal && b.baca && b.baca.rencana && Number(isi.nominal) !== Number(b.nominal))
      isi.baca = { ...(isi.baca || b.baca), rencana: b.baca.rencana.calon ? hitungImpor(b.baca.rencana, Number(isi.nominal)) : null };
    const baru = await ubah(id, isi);
    await tampil(baru);
    await api('sendMessage', { chat_id: m.chat.id, reply_to_message_id: m.message_id, text: '✏️ Diperbarui. Cek kartu di atas lalu tekan ✅ Catat.' });
  }

  // ✏️ Ubah pada bukti yang SUDAH dicatat: langsung membetulkan transaksi accounting-nya (hanya catatan dari Telegram, bulan berjalan)
  async function ubahTercatat(b: Any, teks: string, m: Any) {
    const balasU = (x: string) => api('sendMessage', { chat_id: m.chat.id, reply_to_message_id: m.message_id, parse_mode: 'HTML', text: x });
    const nos = String(b.acc_no || '').split(',').map((x) => x.trim()).filter(Boolean);
    if (nos.length !== 1) return balasU('Bukti ini tertempel ke beberapa transaksi (' + esc(nos.join(', ')) + '). Laporkan koreksinya di grup, manajemen Moscow Supplies yang membetulkan.');
    const r0 = await sb.from('acc_log').select('no,tanggal,jenis,akun,nominal,keterangan,pengisi,status').eq('no', nos[0]).limit(1);
    const a = r0.data && r0.data[0];
    if (!a || a.status !== 'Aktif') return balasU('Transaksi ' + esc(nos[0]) + ' tidak aktif. Tidak ada yang diubah.');
    if (!/^telegram:/.test(String(a.pengisi || '')) || a.jenis !== 'Keluar' || String(a.tanggal).slice(0, 7) !== hariWita().slice(0, 7))
      return balasU(esc(nos[0]) + ' dicatat dari aplikasi / bulan lalu, jadi tidak bisa diubah dari Telegram. Tulis koreksinya di grup, manajemen Moscow Supplies yang membetulkan.');
    const isi: Any = {}; let sisa = teks;
    const d = /(\d{1,2})[\/\-.](\d{1,2})(?:[\/\-.](\d{2,4}))?/.exec(sisa);
    if (d) {
      const y = d[3] ? (d[3].length === 2 ? '20' + d[3] : d[3]) : hariWita().slice(0, 4);
      const tg = y + '-' + ('0' + d[2]).slice(-2) + '-' + ('0' + d[1]).slice(-2);
      if (!isNaN(Date.parse(tg)) && tg <= hariWita() && tg.slice(0, 7) === hariWita().slice(0, 7)) isi.tanggal = tg;
      sisa = sisa.replace(d[0], ' ');
    }
    const n = adaNominal(sisa) ? angka(sisa) : null;
    if (n) { isi.nominal = n; sisa = sisa.replace(/rp\.?\s*/ig, '').replace(/\d[\d.,]*\s*(k|rb|ribu|jt|juta)?\b/i, ' '); }
    const ak = akunDariTeks(sisa);
    // bukti transfer / VA dari bank tidak mungkin dibayar tunai: rekening tidak diganti ke kas, robot menjelaskan
    const bank = !!(b.baca && (b.baca.jenis_bayar === 'transfer_bank' || b.baca.dokumen === 'transfer'));
    if (ak && bank && /^(Kas|Uang cash) /.test(ak) && /^Rekening /.test(String(a.akun))) {
      return balasU('Bukti ' + esc(nos[0]) + ' adalah pembayaran transfer / virtual account dari bank, jadi tetap tercatat dari <b>' + esc(a.akun) + '</b>, bukan kas. ' +
        'Kalau memang dibayar dari rekening lain, tulis nama rekeningnya, mis. "Rekening PT".');
    }
    if (ak && ak !== a.akun) isi.akun = ak;
    const ket = t(sisa.replace(/[,;]+/g, ' ').replace(/\b(sumber|dana|dari|pakai|via|bayar|dibayar)\b/ig, ' '), 150);
    if (!ak && ket.length >= 3) isi.keterangan = t(ket + ' [Telegram: ' + (b.pengirim || '') + ']', 200);
    if (!Object.keys(isi).length) {
      return balasU(ak ? '👍 Sudah benar: ' + esc(nos[0]) + ' tercatat dari <b>' + esc(a.akun) + '</b>. Tidak ada yang diubah.'
        : 'Tidak ada yang bisa diubah. Contoh: 150000 / 03/11 / listrik ruko / Rekening PT / cash');
    }
    const u = await sb.from('acc_log').update(isi).eq('no', nos[0]).eq('status', 'Aktif');
    if (u.error) return balasU('⚠️ Gagal mengubah ' + esc(nos[0]) + '. Coba lagi atau laporkan di grup.');
    const ib: Any = {}; ['tanggal', 'nominal', 'akun', 'keterangan'].forEach((k) => { if (isi[k] != null) ib[k] = isi[k]; });
    const baru = await ubah(b.id, ib);
    const oleh = String(a.pengisi || '').replace(/^telegram:\s*/, '');
    await tampil(baru, '✅ <b>Dicatat ' + esc(nos[0]) + '</b> oleh ' + esc(oleh) + ' (diubah)\n💸 ' + rp(baru.nominal) + ' · ' + tglId(baru.tanggal) + ' · ' + esc(baru.akun) + '\n📝 ' + esc(baru.keterangan) + ' · ' + esc(baru.kategori));
    return balasU('✏️ ' + esc(nos[0]) + ' diperbarui: ' + Object.keys(isi).map((k) => k === 'nominal' ? rp(isi[k]) : k === 'tanggal' ? tglId(isi[k]) : esc(isi[k])).join(' · '));
  }

  // ---------- tombol ----------
  // Pengajuan barang (stiker, botol, bahan baku, dll) yang dibayar Junior / Mike: Admin Accounting langsung mencatat dan menandai
  // "sudah dibayar" di Purchasing, tanpa menunggu tombol ditekan (6 Nov 2026). Viory cukup menandai yang ia bayar sendiri.
  async function otomatis(b: Any, op: string): Promise<boolean> {
    const pb = b.baca && b.baca.pembayar ? String(b.baca.pembayar) : String(b.pengirim || '');
    if (['Junior', 'Mike'].indexOf(pb) < 0 && ['Junior', 'Mike'].indexOf(String(b.pengirim || '')) < 0) return false;
    try { await tombol({ id: '', data: 'b|' + b.id + '|' + op, from: { id: b.uid, first_name: b.pengirim } }); } catch (e) { console.error('otomatis', e); return false; }
    const c = await ambil(b.id);
    return !!(c && (c.status === 'dicatat' || c.status === 'cocok'));
  }

  async function tombol(q: Any) {
    const p = String(q.data || '').split('|'), id = Number(p[1]), op = p[2];
    const jawab = (s: string, alert = false) => q.id ? api('answerCallbackQuery', { callback_query_id: q.id, text: s.slice(0, 195), show_alert: alert }) : Promise.resolve(null);
    const b = await ambil(id);
    if (!b) return jawab('Bukti tidak ditemukan.', true);
    const uid = String(q.from?.id || '');
    // 16 Nov 2026: selain pengirim bukti, akun Telegram manajemen Moscow Supplies juga boleh menekan tombol kartu bukti
    // (mis. ✅ Catat saat pengirim tidak menekannya). Yang menekan tetap tercatat di "oleh".
    if (uid !== String(b.uid) && (await peran(uid)) !== 'manajemen') return jawab('Hanya ' + (b.pengirim || 'pengirim bukti ini') + ' (yang mengirim bukti) atau manajemen Moscow Supplies yang bisa menekan tombol ini.', true);
    if (['dicatat', 'cocok', 'sama', 'bukan'].indexOf(b.status) > -1) return jawab('Sudah diproses.');
    const oleh = (await anggota(uid)) || t(q.from?.first_name, 40);
    // pembayar sebenarnya (caption "dibayar Junior" / nama rekening di bukti) dicatat di accounting: "Junior via Viory"
    const pb = b.baca && b.baca.pembayar ? String(b.baca.pembayar) : '';
    const pengisi = pb && pb !== oleh ? pb + ' via ' + oleh : oleh;
    // 28 Nov 2026: jawaban "impor atau lokal?" untuk bukti yang tidak bisa dibedakan Admin Accounting.
    if (op === 'J' || op === 'H') {
      // sudah dijawab (mis. lewat aplikasi Mike): jangan ditimpa, cukup segarkan kartunya
      if (!(b.baca && b.baca.tanya_asal)) { await tampil(b); return jawab('Sudah dipilih: ' + (b.baca && b.baca.asal === 'impor' ? '🌏 Impor' : '🏠 Lokal') + '.'); }
      const r0: Any = { ...(b.baca || {}), tanya_asal: false, asal: op === 'J' ? 'impor' : 'lokal' };
      if (op === 'H') { const baru = await ubah(id, { baca: { ...r0, rencana: null }, ...(b.kategori === 'Pembelian barang impor' ? { kategori: 'Pembelian barang dagang lokal' } : {}) }); await tampil(baru); return jawab('Lokal. Tekan ✅ Catat.'); }
      const belum = (await sb.rpc('bb_belum_bayar')).data || {};
      const ri = pilihImpor(r0, belum);
      const baru = await ubah(id, { baca: { ...r0, rencana: ri }, ...(b.kategori === 'Biaya lain-lain' || b.kategori === 'Pembelian barang dagang lokal' ? { kategori: 'Pembelian barang impor' } : {}) });
      await tampil(baru);
      return jawab(ri ? 'Impor. Pilih barang yang dibayar, lalu tekan ✅ Sudah dibayar.' : 'Impor. Tekan ✅ Catat.', true);
    }
    if (op === 'p') {
      const rc = b.baca && b.baca.rencana;
      if (!rc) return jawab('Tidak ada pengajuan yang cocok.');
      if (rc.calon && !rc.i.length && !(rc.p || []).length) return jawab('Centang dulu pesanan yang dibayar.', true);
      if (rc.kurang) return jawab('Total pesanan lebih besar dari nota. Cek dulu, atau tekan 📝 Catat biasa.', true);
      const r = await sb.rpc('bb_bayar', { p_id: id, p_oleh: pengisi });
      const psn = String(r.data?.pesan || '');
      if (!r.error && r.data && !r.data.ok && /sudah pernah dibelanjakan/.test(psn)) {
        // 4 Des 2026: belanja ulang -> alasan diminta di Telegram (tidak lagi lewat aplikasi)
        await ubah(id, { baca: { ...b.baca, rencana: { ...rc, minta_alasan: true } } });
        const nos = (/\(([^)]*)\)/.exec(psn) || [])[1] || '';
        const r2 = await api('sendMessage', { chat_id: b.chat, reply_to_message_id: b.robot_msg, parse_mode: 'HTML',
          text: '🔁 <b>Barang ini sudah pernah dibeli</b> belum lama ini' + (nos ? ' (' + esc(nos) + ')' : '') + '.\n<b>Balas pesan ini</b> dengan alasan belanja lagi. Contoh: <code>stok habis lagi</code>',
          reply_markup: { force_reply: true, selective: true, input_field_placeholder: 'alasan belanja lagi' } });
        if (r2 && r2.ok) await sb.from('tg_sementara').upsert({ kunci: 'bu|' + b.chat + '|' + r2.result.message_id, data: { id, uid }, kedaluwarsa: new Date(Date.now() + 6 * 3600e3).toISOString() }, { onConflict: 'kunci' });
        return jawab('Barang ini sudah pernah dibeli. Balas pesan Admin Accounting dengan alasannya.', true);
      }
      if (r.error || !r.data?.ok) return jawab('⚠️ ' + (r.data?.pesan || r.error?.message || 'Gagal menyimpan.'), true);
      await tempelLampiran(b, r.data.trs || []);
      await simpanPadanan(rc.p.map((x: Any) => ({ nota: x.nota, sistem: x.n })).concat(rc.bps || []));
      await tampil(b, '✅ <b>Sudah dibayar</b> oleh ' + esc(pengisi) + ' · ' + esc(b.akun) + ' · ' + tglId(b.tanggal) + '\n💸 ' + rp(b.nominal) + teksRencana(rc) +
        '\n\n📒 Accounting: ' + esc((r.data.trs || []).join(', ')) + '\n📎 Bukti dilampirkan. Staf: terima barangnya di form masing-masing.');
      return jawab('Tercatat dibayar: ' + (r.data.trs || []).join(', '));
    }
    if (op === 't' || op === 'n') {
      const td = b.baca && b.baca.tandai; if (!td) return jawab('Tidak ada pengajuan yang perlu ditandai.');
      if (op === 'n') {
        await sb.rpc('bb_tempel', { p_id: id, p_nos: td.tr }); await tempelLampiran(b, td.tr);
        await tampil(b, '🧾 <b>' + esc(b.pengirim) + '</b> · ' + rp(b.nominal) + ' · ' + tglId(b.tanggal) + '\n' + teksCocok(td.cocok || { no: td.tr, t: '', sumber: '', v: b.nominal }));
        return jawab('Bukti ditempel ke ' + td.tr.join(', '));
      }
      const r = await sb.rpc('bb_tandai', { p_id: id, p_oleh: pengisi });
      if (r.error || !r.data?.ok) return jawab('⚠️ ' + (r.data?.pesan || r.error?.message || 'Gagal menyimpan.'), true);
      await tempelLampiran(b, td.tr);
      await simpanPadanan(td.p.map((x: Any) => ({ nota: x.nota, sistem: x.n })));
      let h = '✅ <b>Ditandai sudah dibayar</b> oleh ' + esc(pengisi) + ' · ' + tglId(b.tanggal) + '\n📒 Accounting: ' + esc(td.tr.join(', ')) + ' (sudah ada, tidak dicatat lagi)';
      td.p.forEach((x: Any) => { h += '\n• <b>' + esc(x.no) + ' ' + esc(x.n) + '</b> · ' + x.q + ' ' + esc(x.s) + ' · ' + rp(x.t); });
      await tampil(b, h + '\n📎 Bukti dilampirkan. Staf: terima barangnya di form masing-masing.');
      return jawab('Pengajuan ditandai dibayar.');
    }
    if (op === 'O') {
      const ms = b.baca && b.baca.masuk, c = ms && ms.calon && ms.calon[Number(p[3])];
      if (!c) return jawab('Order tidak dikenal.');
      const r = await sb.rpc('bb_order_bayar', { p_id: id, p_no: c.no, p_oleh: oleh });
      if (r.error || !r.data?.ok) return jawab('⚠️ ' + (r.data?.pesan || r.error?.message || 'Gagal menyimpan.'), true);
      const d = r.data;
      await tampil(b, '💰 <b>Pembayaran order ' + esc(d.no) + '</b> dicatat oleh ' + esc(oleh) + '\n💵 ' + rp(b.nominal) + ' · ' + tglId(b.tanggal) + ' · ' + esc(d.ket) +
        '\n🧾 Total ' + rp(d.total) + ' · sudah dibayar ' + rp(d.dibayar) + (Number(d.sisa) > 0 ? ' · <b>sisa ' + rp(d.sisa) + '</b>' : ' · <b>LUNAS</b> ✅') +
        '\n📄 Kuitansi: Master Data › Penjualan › Order reseller › ' + esc(d.no) + ' › Kuitansi.' + '\n📎 Bukti tersimpan.');
      return jawab(Number(d.sisa) > 0 ? 'Tercatat. Sisa ' + rp(d.sisa) : 'Tercatat. Order lunas.');
    }
    if (op === 'L') {
      const r = await sb.rpc('bb_catat_masuk', { p_id: id, p_oleh: oleh });
      if (r.error || !r.data?.ok) return jawab('⚠️ ' + (r.data?.pesan || r.error?.message || 'Gagal mencatat.'), true);
      await tempelLampiran(b, r.data.no);
      await tampil(b, '📒 <b>Uang masuk dicatat ' + esc(r.data.no) + '</b> oleh ' + esc(oleh) + '\n💵 ' + rp(b.nominal) + ' · ' + tglId(b.tanggal) + ' · ' + esc(b.akun || 'Rekening PT') + '\n📝 Penjualan lain di luar sistem · ' + esc(b.keterangan || ''));
      return jawab('Tercatat di accounting: ' + r.data.no);
    }
    if (op === 'I') {
      const rc = b.baca && b.baca.rencana; if (!rc || !rc.calon) return jawab('Tidak ada pilihan impor.');
      const x = rc.calon[Number(p[3])]; if (!x) return jawab('Pilihan tidak dikenal.');
      const k = rc.pilih.indexOf(x.no); if (k > -1) rc.pilih.splice(k, 1); else rc.pilih.push(x.no);
      const baru = await ubah(id, { baca: { ...b.baca, rencana: hitungImpor(rc, Number(b.nominal) || 0) } });
      await tampil(baru); return jawab((k > -1 ? 'Batal centang: ' : 'Dicentang: ') + x.no);
    }
    if (op === 'P') {
      const pd = b.baca && b.baca.pindah; if (!pd) return jawab('Bukti ini bukan pindah dana.');
      const r = await sb.rpc('bb_catat_pindah', { p_id: id, p_oleh: pengisi });
      if (r.error || !r.data?.ok) return jawab('⚠️ ' + (r.data?.pesan || r.error?.message || 'Gagal mencatat.'), true);
      await tempelLampiran(b, r.data.no);
      await tampil(b, '🔁 <b>Pindah dana dicatat ' + esc(r.data.no) + '</b> oleh ' + esc(pengisi) + '\n💸 ' + rp(b.nominal) + ' · ' + tglId(b.tanggal) + '\n🏦 ' + esc(pd.dari) + ' → ' + esc(pd.ke) +
        (r.data.biaya ? '\n🧾 Biaya admin ' + rp(pd.biaya) + ' (' + esc(r.data.biaya) + ')' : '') + '\n📎 Bukti dilampirkan.');
      return jawab('Tercatat: ' + r.data.no);
    }
    if (op === 'd' || op === 'e') {
      const rows: Any[] = [];
      AKUN.forEach((x, i) => { if (i % 2 === 0) rows.push([]); rows[rows.length - 1].push({ text: x, callback_data: 'b|' + id + '|' + (op === 'd' ? 'D' : 'E') + '|' + i }); });
      rows.push([{ text: '↩️ Kembali', callback_data: 'b|' + id + '|m' }]);
      await api('editMessageReplyMarkup', { chat_id: b.chat, message_id: b.robot_msg, reply_markup: { inline_keyboard: rows } });
      return jawab(op === 'd' ? 'Pilih akun asal' : 'Pilih akun tujuan');
    }
    if (op === 'D' || op === 'E') {
      const v = AKUN[Number(p[3])]; if (!v || !(b.baca && b.baca.pindah)) return jawab('Pilihan tidak dikenal.');
      const pd = { ...b.baca.pindah, [op === 'D' ? 'dari' : 'ke']: v };
      if (pd.dari === pd.ke) return jawab('Akun asal dan tujuan tidak boleh sama.', true);
      const baru = await ubah(id, { baca: { ...b.baca, pindah: pd }, akun: pd.dari || null });
      await tampil(baru); return jawab((op === 'D' ? 'Dari: ' : 'Ke: ') + v);
    }
    if (op === 'g') {
      const kat = b.baca && KATEGORI.indexOf(String(b.baca.kategori)) > -1 ? String(b.baca.kategori) : 'Biaya lain-lain';
      const baru = await ubah(id, { baca: { ...b.baca, pindah: null }, kategori: kat });
      await tampil(baru); return jawab('Dijadikan pengeluaran. Cek lalu tekan ✅ Catat.');
    }
    if (op === 'c') {
      // pengirim menekan ✅ Catat: hanya ditempel kalau benar-benar sama (yakin); yang mirip sudah ditanyakan di kartu
      const cand = b.nominal && !(b.baca && b.baca.kandidat && b.baca.kandidat.acc) ? await cariTercatat(b) : null;
      if (cand && cand.yakin) { await sb.rpc('bb_tempel', { p_id: id, p_nos: cand.no }); await tempelLampiran(b, cand.no); await tampil(b, '🧾 <b>' + esc(b.pengirim) + '</b> · ' + rp(b.nominal) + ' · ' + tglId(b.tanggal) + '\n' + teksCocok(cand)); return jawab('Sudah tercatat sebelumnya — bukti ditempel.'); }
      // 24 Nov 2026: bukti yang mirip catatan lain (terutama belanja yang sudah dicatat lewat Purchasing) tidak langsung
      // dicatat baru. Tekan pertama hanya memperingatkan; ✅ Catat ditekan sekali lagi dalam 2 menit = memang belanja lain.
      const mirip: Any = b.baca && b.baca.kandidat;
      if (mirip && Array.isArray(mirip.tr) && mirip.tr.length) {
        const kk = 'catat2|' + id, sdh = await sb.from('tg_sementara').select('kedaluwarsa').eq('kunci', kk).maybeSingle();
        if (!(sdh.data && new Date(sdh.data.kedaluwarsa).getTime() > Date.now())) {
          await sb.from('tg_sementara').upsert({ kunci: kk, data: { tr: mirip.tr }, kedaluwarsa: new Date(Date.now() + 120e3).toISOString() }, { onConflict: 'kunci' });
          return jawab('⚠️ Mirip catatan yang sudah ada: ' + mirip.tr.join(', ') + ' (' + rp(Number(mirip.sum) || 0) + '). Kalau sama, tekan 📎 Sudah tercatat. Kalau benar-benar belanja lain, tekan ✅ Catat sekali lagi.', true);
        }
        await sb.from('tg_sementara').delete().eq('kunci', kk);
      }
      const r = await sb.rpc('bb_catat', { p_id: id, p_oleh: pengisi });
      if (r.error || !r.data?.ok) return jawab('⚠️ ' + (r.data?.pesan || r.error?.message || 'Gagal mencatat.'), true);
      await tempelLampiran(b, r.data.no);
      await tampil(b, '✅ <b>Dicatat ' + esc(r.data.no) + '</b> oleh ' + esc(pengisi) + '\n💸 ' + rp(b.nominal) + ' · ' + tglId(b.tanggal) + ' · ' + esc(b.akun) + '\n📝 ' + esc(b.keterangan) + ' · ' + esc(b.kategori));
      return jawab('Tercatat di accounting: ' + r.data.no);
    }
    if (op === 's') {
      const kd = b.baca && b.baca.kandidat;
      if (!kd) return jawab('Tidak ada transaksi pembanding.');
      await sb.rpc('bb_tempel', { p_id: id, p_nos: kd.tr }); await tempelLampiran(b, kd.tr);
      await simpanPadanan(kd.pasang);
      await tampil(b, '🧾 <b>' + esc(b.pengirim) + '</b> · ' + rp(b.nominal) + ' · ' + tglId(b.tanggal) + '\n✅ <b>Sudah tercatat</b> (dikonfirmasi ' + esc(oleh) + ', nota → sistem):' + barisPasang(kd) +
        '\n= ' + rp(kd.sum) + ' (' + esc(kd.tr.join(', ')) + ')\n📎 Bukti dilampirkan, tidak dicatat dua kali.');
      return jawab('Bukti ditempel ke ' + kd.tr.join(', '));
    }
    // 3 Des 2026: grup Kasbon & Pinjaman
    if (b.baca && b.baca.pj && (op === 'W' || op === 'V')) {
      const pj = { ...b.baca.pj };
      if (op === 'W') {
        const j = String(p[3] || '');
        if (!PJ[j]) return jawab('Jenis tidak dikenal.');
        pj.jenis = j;
        const isi: Any = { baca: { ...b.baca, pj } };
        if (!pj.manual) { const ak = PJ[j].arah === 'masuk' ? pj.am : pj.ak; isi.akun = ak || null; }
        await tampil(await ubah(id, isi)); return jawab(PJ[j].l);
      }
      if (!pj.jenis || !pj.orang) return jawab('Pilih jenis dan isi nama orangnya dulu.', true);
      const h = await sb.rpc('pj_catat', { p_id: id, p_jenis: pj.jenis, p_orang: pj.orang, p_oleh: pengisi });
      if (h.error || !h.data || !h.data.ok) return jawab('⚠️ ' + (h.data?.pesan || 'Gagal mencatat. Coba lagi.'), true);
      const baru = await ambil(id);
      await tampil(baru, '✅ <b>Dicatat ' + esc(h.data.no) + '</b> oleh ' + esc(oleh) + '\n💵 ' + rp(baru.nominal) + ' · ' + tglId(baru.tanggal) + ' · ' + esc(baru.akun) +
        '\n📌 ' + esc(PJ[pj.jenis].l) + ' · 👤 ' + esc(pj.orang) + await teksSisa(pj.orang));
      return jawab('Dicatat ' + h.data.no);
    }
    if (b.baca && b.baca.pj && op === 'u') {
      const r = await api('sendMessage', { chat_id: b.chat, reply_to_message_id: b.robot_msg, parse_mode: 'HTML',
        text: '✏️ <b>Balas pesan ini</b> dengan nama orangnya. Boleh ditambah nominal atau rekening.\nContoh: <code>Yopy</code> atau <code>Yopy 500000 cash</code>',
        reply_markup: { force_reply: true, selective: true, input_field_placeholder: 'mis. Yopy' } });
      if (r && r.ok) await sb.from('tg_sementara').upsert({ kunci: 'bu|' + b.chat + '|' + r.result.message_id, data: { id, uid }, kedaluwarsa: new Date(Date.now() + 6 * 3600e3).toISOString() }, { onConflict: 'kunci' });
      return jawab('Balas pesan Admin Accounting dengan namanya.');
    }
    // 3 Des 2026: rekening bukti beda dengan catatan Purchasing -> pisahkan (Z) atau tetap (Y). Aman diklik dua kali (dikunci di database).
    if (op === 'Z' || op === 'Y') {
      const ps = b.baca && b.baca.pisah;
      if (!ps) return jawab('Tidak ada yang perlu dipisahkan.');
      if (op === 'Y') {
        await sb.rpc('bb_tempel', { p_id: id, p_nos: [ps.tr] }); await tempelLampiran(b, [ps.tr]);
        await tampil(b, '🧾 <b>' + esc(b.pengirim) + '</b> · ' + rp(b.nominal) + ' · ' + tglId(b.tanggal) + '\n✅ <b>Tetap tercatat</b> di ' + esc(ps.tr) + ' (' + esc(ps.akun_lama) + '), dikonfirmasi ' + esc(oleh) + '.\n📎 Bukti dilampirkan, tidak dicatat dua kali.');
        return jawab('Tetap ' + ps.akun_lama);
      }
      const akun = AKUN[Number(p[3])];
      if (!akun) return jawab('Rekening tidak dikenal.', true);
      const h = await sb.rpc('bb_pisah_akun', { p_id: id, p_tr: ps.tr, p_v: ps.v, p_akun: akun, p_ket: ps.ket, p_ikut: ps.ikut || [], p_oleh: pengisi });
      if (h.error || !h.data || !h.data.ok) return jawab('⚠️ ' + (h.data?.pesan || 'Gagal memisahkan. Coba lagi.'), true);
      const d = h.data;
      await tempelLampiran(b, [d.baru]);
      await tampil(await ubah(id, { akun }), '🧾 <b>' + esc(b.pengirim) + '</b> · ' + rp(b.nominal) + ' · ' + tglId(b.tanggal) + '\n✅ <b>Sudah dibetulkan</b> oleh ' + esc(oleh) +
        (d.baru === d.lama ? '\n• ' + esc(d.lama) + ' sekarang dari <b>' + esc(akun) + '</b>'
          : '\n• ' + esc(ps.ket) + ' ' + rp(ps.v) + ' → <b>' + esc(akun) + '</b> (' + esc(d.baru) + ')\n• ' + esc(d.lama) + ' (' + esc(d.akun_lama) + ') sekarang ' + rp(d.sisa)) +
        '\n📎 Bukti dilampirkan, tidak dicatat dua kali.');
      return jawab('Dipisahkan ke ' + akun);
    }
    if (op === 'x') { await ubah(id, { status: 'bukan' }); await tampil(b, '❌ Ditandai bukan pengeluaran oleh ' + esc(oleh) + '. Tidak dicatat.'); return jawab('Tidak dicatat.'); }
    if (op === 'a' || op === 'k') {
      const daftar = op === 'a' ? AKUN : KATEGORI, kode = op === 'a' ? 'A' : 'K', rows: Any[] = [];
      daftar.forEach((x, i) => { if (i % 2 === 0) rows.push([]); rows[rows.length - 1].push({ text: x, callback_data: 'b|' + id + '|' + kode + '|' + i }); });
      rows.push([{ text: '↩️ Kembali', callback_data: 'b|' + id + '|m' }]);
      await api('editMessageReplyMarkup', { chat_id: b.chat, message_id: b.robot_msg, reply_markup: { inline_keyboard: rows } });
      return jawab(op === 'a' ? 'Pilih akun bayar' : 'Pilih kategori');
    }
    if (op === 'A' || op === 'K') {
      const i = Number(p[3]), v = (op === 'A' ? AKUN : KATEGORI)[i];
      if (!v) return jawab('Pilihan tidak dikenal.');
      const manual = op === 'A' && b.baca && b.baca.pj ? { baca: { ...b.baca, pj: { ...b.baca.pj, manual: true } } } : {};
      const baru = await ubah(id, op === 'A' ? { akun: v, ...manual, ...(String(b.catatan || '').startsWith('💬') ? { catatan: null } : {}) } : { kategori: v });
      await tampil(baru); return jawab((op === 'A' ? 'Akun: ' : 'Kategori: ') + v);
    }
    if (op === 'm') { await tampil(b); return jawab(''); }
    if (op === 'u') {
      const r = await api('sendMessage', { chat_id: b.chat, reply_to_message_id: b.robot_msg, parse_mode: 'HTML',
        text: '✏️ <b>Balas pesan ini</b> dengan yang mau diubah: nominal, tanggal, keterangan, atau akun.\nContoh: <code>150000 03/11 listrik ruko</code> atau <code>cash</code>',
        reply_markup: { force_reply: true, selective: true, input_field_placeholder: 'mis. 150000 03/11 listrik ruko' } });
      if (r && r.ok) await sb.from('tg_sementara').upsert({ kunci: 'bu|' + b.chat + '|' + r.result.message_id, data: { id, uid }, kedaluwarsa: new Date(Date.now() + 6 * 3600e3).toISOString() }, { onConflict: 'kunci' });
      return jawab('Balas pesan Admin Accounting dengan perubahannya.');
    }
    return jawab('Tombol tidak dikenal.');
  }

  // ---------- tiap jam: bukti Viory/Mike yang menunggu input aplikasi ----------
  async function periksaTunggu() {
    const r = await sb.from('bb_bukti').select('*').eq('status', 'tunggu').limit(50);
    let tempel = 0, tanya = 0;
    for (const b of r.data || []) {
      let cand = await cariTercatat(b);
      if (cand && !cand.yakin) {
        const kp = kandidatAcc(cand), pt = putusMirip(b, Number(b.nominal) || 0, kp.beda, kp.n.join(' '));
        if (pt === 'sama') cand = { ...cand, yakin: true };
        else if (pt === 'beda') cand = null;
        else { const baru = await ubah(b.id, { status: 'usul', baca: { ...b.baca, kandidat: kp } }); await tampil(baru); tanya++; continue; }
      }
      if (!cand && b.nominal) {
        const its = await barangSistem(String(b.tanggal || hariWita()));
        const pc = its.length ? rencanaPecah(b, b.baca || {}, its, Number(b.nominal)) : null;
        if (pc && await jalankanPecah(b, pc, String(b.pengirim || ''))) { tempel++; continue; }
      }
      if (cand) { await sb.rpc('bb_tempel', { p_id: b.id, p_nos: cand.no }); await tempelLampiran(b, cand.no); await tampil(b, '🧾 <b>' + esc(b.pengirim) + '</b> · ' + rp(b.nominal) + ' · ' + tglId(b.tanggal) + '\n' + teksCocok(cand)); tempel++; continue; }
      if (Date.now() - new Date(b.waktu).getTime() > 3 * 86400e3) {
        const baru = await ubah(b.id, { status: 'usul', catatan: '⏳ Sudah 3 hari belum ada di aplikasi. Bukan dari pengajuan? Tekan ✅ Catat.' });
        await tampil(baru); tanya++;
      }
    }
    return { tempel, tanya };
  }

  // bukti yang gagal dibaca (kunci AI belum ada / jawaban AI tidak terbaca): dibaca ulang sekali
  async function bacaUlang() {
    if (!(Deno.env.get('ANTHROPIC_API_KEY') || '').trim()) return 0;
    const r = await sb.from('bb_bukti').select('*').eq('status', 'gagal').gte('waktu', new Date(Date.now() - 3 * 86400e3).toISOString()).limit(20);
    let n = 0;
    for (const b of (r.data || []).filter((x: Any) => /kunci AI|membaca ulang otomatis/.test(String(x.catatan || ''))).slice(0, 10)) {
      await sb.from('bb_bukti').delete().eq('id', b.id);
      await proses({ ulang: true, chat: { id: b.chat }, from: { id: b.uid, first_name: b.pengirim }, message_id: b.msg, date: Math.floor(new Date(b.waktu).getTime() / 1000),
        media_group_id: b.baca && b.baca.album ? b.baca.album : undefined,
        caption: b.caption, text: b.file_id ? '' : b.caption, photo: b.file_jenis === 'foto' && b.file_id ? [{ file_id: b.file_id }] : undefined,
        document: b.file_jenis === 'pdf' && b.file_id ? { file_id: b.file_id, mime_type: 'application/pdf' } : undefined });
      if (b.robot_msg) await api('deleteMessage', { chat_id: b.chat, message_id: b.robot_msg });
      n++;
    }
    return n;
  }

  // uji tanpa mengubah apa pun: baca ulang bukti #id lalu tunjukkan pasangan barangnya (dipanggil lewat kunci robot)
  async function uji(id: number) {
    const b = await ambil(id); if (!b || !b.file_id) return { ok: false };
    const f = await api('getFile', { file_id: b.file_id }); if (!(f && f.ok)) return { ok: false, pesan: 'getFile' };
    const res = await fetch('https://api.telegram.org/file/bot' + TOKEN + '/' + f.result.file_path);
    const data = new Uint8Array(await res.arrayBuffer());
    const tglPesan = hariWita(new Date(b.waktu).getTime()), items = await barangSistem(tglPesan);
    const belum = (await sb.rpc('bb_belum_bayar')).data || { p: [], o: [] };
    const r = await baca({ data, mime: b.file_jenis === 'pdf' ? 'application/pdf' : 'image/jpeg', teks: b.caption || '', tglPesan, daftar: items, padanan: await padananUntuk(items), belum });
    const nominal = Math.round(Number(r.nominal) || 0);
    return { ok: true, nominal, sumber: r.sumber, atas_nama: r.atas_nama, dokumen: r.dokumen, ref: r.ref, barang: r.barang, sistem: r.sistem, pindah: pindahValid(r.pindah, b.pengirim || ''), rencana: nominal ? rencanaBayar(r, belum, items, nominal) : null,
      hasil: nominal && items.length ? cocokBarang(r, items, nominal, b.caption || '') : null };
  }

  // pengumuman manajemen: robot mengirim teks ke grup Bukti Bayar lalu menyematkannya (dipanggil lewat kunci robot)
  async function umumkan(teks: string, sematkan = true, balasKe = 0, kunciGrup = 'grup') {
    const g = await atur(kunciGrup === 'grup_pinjam' ? 'grup_pinjam' : 'grup');
    if (!g || !g.chat) return { ok: false, pesan: 'Grup Bukti Bayar belum diatur.' };
    const k = await api('sendMessage', { chat_id: g.chat, text: String(teks).slice(0, 4000), disable_web_page_preview: true, ...(balasKe ? { reply_to_message_id: balasKe, allow_sending_without_reply: true } : {}) });
    if (!(k && k.ok)) return { ok: false, pesan: 'Kirim gagal: ' + t(k && k.description, 120) };
    if (!sematkan) return { ok: true, pesan: k.result.message_id, sematkan: false, galat: '' };
    const s = await api('pinChatMessage', { chat_id: g.chat, message_id: k.result.message_id, disable_notification: false });
    return { ok: true, pesan: k.result.message_id, sematkan: !!(s && s.ok), galat: s && !s.ok ? t(s.description, 120) : '' };
  }

  // pengingat harian (jadwal 09:13 WITA): pengajuan sudah di-ACC > 3 hari yang belum dibayar
  async function pengingat() {
    const r = await sb.rpc('bb_pengingat_ajuan');
    if (r.error) return { ok: false, pesan: r.error.message };
    if (!r.data) return { ok: true, pesan: 'tidak ada' };
    return await umumkan(String(r.data), false);
  }

  // ---------- pertanyaan konfirmasi bertombol (bb_tanya) ----------
  // isi: { teks (HTML), pilihan: [{ label, aksi }], chats?: [chat id] } -> dikirim ke grup Bukti Bayar (bawaan) / grup lain
  async function tanyaKirim(isi: Any) {
    const g = await atur('grup');
    const chats = (Array.isArray(isi.chats) && isi.chats.length ? isi.chats : [g && g.chat]).filter(Boolean).map(String);
    const pilihan = Array.isArray(isi.pilihan) ? isi.pilihan.slice(0, 6) : [];
    if (!pilihan.length || !chats.length) return { ok: false, pesan: 'Pilihan / grup kosong.' };
    const ins = await sb.from('bb_tanya').insert({ teks: String(isi.teks || '').slice(0, 3500), pilihan, status: 'buka' }).select('id').single();
    if (ins.error) return { ok: false, pesan: ins.error.message };
    const id = ins.data.id, pesan: Any[] = [];
    const kb = { inline_keyboard: pilihan.map((p: Any, k: number) => [{ text: t(p.label, 60), callback_data: 'q|' + id + '|' + k }]) };
    for (const c of chats) {
      const r = await api('sendMessage', { chat_id: c, text: String(isi.teks || '').slice(0, 3500), parse_mode: 'HTML', reply_markup: kb, disable_web_page_preview: true });
      if (r && r.ok) pesan.push({ chat: c, msg: r.result.message_id }); else console.error('tanya kirim', c, r && r.description);
    }
    await sb.from('bb_tanya').update({ pesan }).eq('id', id);
    return { ok: true, id, pesan };
  }
  async function tanyaTombol(q: Any) {
    const s = String(q.data || '').split('|'), id = Number(s[1]), k = Number(s[2]);
    const jawab = (x: string, alert = false) => api('answerCallbackQuery', { callback_query_id: q.id, text: x.slice(0, 195), show_alert: alert });
    const nama = (await anggota(String(q.from?.id || ''))) || t([q.from?.first_name, q.from?.last_name].join(' '), 40) || 'Anggota';
    const r = await sb.rpc('bb_tanya_jawab', { p_id: id, p_k: k, p_oleh: nama });
    if (r.error || !r.data?.ok) return jawab('⚠️ ' + (r.data?.pesan || r.error?.message || 'Gagal menyimpan.'), true);
    const d = r.data;
    const teks = String(d.teks || '') + '\n\n✅ <b>Dijawab ' + esc(nama) + '</b>: ' + esc(d.label) + (d.hasil ? '\n<i>' + esc(d.hasil) + '</i>' : '');
    for (const p of (d.pesan || [])) await api('editMessageText', { chat_id: p.chat, message_id: p.msg, text: teks.slice(0, 4000), parse_mode: 'HTML', disable_web_page_preview: true });
    return jawab('Terima kasih, jawaban tersimpan.');
  }

  // ganti teks kartu robot satu bukti (perbaikan manual oleh manajemen, lewat kunci robot)
  async function kartuTeks(id: number, teks: string) {
    const b = await ambil(id); if (!b || !b.robot_msg) return { ok: false };
    await tampil(b, String(teks).slice(0, 3500)); return { ok: true };
  }

  // 28 Nov 2026: jawaban Impor/Lokal dari aplikasi Mike (RPC bukti_asal_pilih) -> kartu Telegram disegarkan.
  async function segarAsal(id: number) {
    let b = await ambil(id); if (!b) return { ok: false, pesan: 'Bukti tidak ditemukan.' };
    const r = b.baca || {};
    if (r.asal === 'impor' && !r.rencana && ['dicatat', 'cocok', 'sama', 'bukan'].indexOf(b.status) < 0) {
      const ri = pilihImpor(r, (await sb.rpc('bb_belum_bayar')).data || {});
      if (ri) b = await ubah(id, { baca: { ...r, rencana: ri } });
    }
    if (b.robot_msg) await tampil(b);
    return { ok: true };
  }
  return { grup, tombol, periksaTunggu, bacaUlang, uji, umumkan, pengingat, tanyaKirim, tanyaTombol, kartuTeks, segarAsal };
}
