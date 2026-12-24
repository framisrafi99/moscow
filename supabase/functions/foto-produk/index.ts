// foto-produk: lihat dan ganti foto utama produk lama di Shopee / Tokopedia (TikTok Shop) / Lazada (Kantor Packing, sql/379).
//   GET  ?tarik=<kunci>&p=<toko>  -> hanya MEMBACA foto semua produk aktif ke mp_foto (jadwal pagi)
//   POST { aksi: "ganti", platform, id_produk, token, cara: "depan" | "semua", foto: [base64 jpeg] } -> MENGGANTI foto SATU produk di SATU toko
//        depan = foto pertama diganti, foto lama lainnya tetap; semua = semua foto utama diganti
//   POST { aksi: "kembali", id }  -> mengembalikan foto lama dari catatan kp_foto_log
// Hanya foto utama. Foto tiap warna/ukuran, nama, harga, dan stok tidak pernah dikirim dari sini.
// Mode kp_foto: uji = hanya manajemen, ya = semua peran Kantor Packing, lainnya = mati.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
import { decodeBase64 } from "jsr:@std/encoding@1/base64";

const URL_DB = Deno.env.get("SUPABASE_URL")!;
const db = createClient(URL_DB, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "GET, POST, OPTIONS" };
const json = (isi: unknown, status = 200) => new Response(JSON.stringify(isi), { status, headers: { ...CORS, "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });
type Obj = Record<string, unknown>;
type Foto = { id: string; url: string };                       // id = pengenal foto di toko (Shopee image_id, TikTok uri, Lazada url)
type Keadaan = { foto: Foto[]; tampil: string; ket?: string };  // tampil = status tayang, dibandingkan sebelum dan sesudah
type Toko = { maks: number; baca: (id: string) => Promise<Keadaan>; naik: (f: Uint8Array) => Promise<string>; tulis: (id: string, foto: string[]) => Promise<void>; semua: (ids: string[]) => Promise<Record<string, Foto[]>> };
class Putus extends Error {}
const NAMA: Record<string, string> = { shopee: "Shopee", tiktok: "Tokopedia", lazada: "Lazada" };
const larik = (v: unknown) => (Array.isArray(v) ? v : []) as Obj[];
const teks = (v: unknown) => (Array.isArray(v) ? v.map(String) : []);
const obj = (v: unknown) => ((v && typeof v === "object" ? v : {}) as Obj);
const tunggu = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function atur(k: string): Promise<string | null> {
  const { data, error } = await db.from("mp_api_atur").select("nilai").eq("kunci", k).maybeSingle();
  if (error) throw new Error("baca setelan: " + error.message);
  return data?.nilai ?? null;
}
async function catat(platform: string, kejadian: string, berhasil: boolean, rincian: string) {
  try { await db.from("mp_api_log").insert({ platform, kejadian, berhasil, rincian: rincian.slice(0, 500) }); } catch (_) { /* abaikan */ }
}
function samaAman(a: string, b: string) { const x = new TextEncoder().encode(a), y = new TextEncoder().encode(b); if (x.length !== y.length) return false; let d = 0; for (let i = 0; i < x.length; i++) d |= x[i] ^ y[i]; return d === 0; }
async function hmac(kunci: string, pesan: string): Promise<string> {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(kunci), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return [...new Uint8Array(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(pesan)))].map((b) => b.toString(16).padStart(2, "0")).join("");
}
async function izin(p: string) {
  const { data } = await db.from("mp_api_token").select("access_token, open_id, sandi_toko").eq("platform", p).eq("aktif", true).order("diperbarui", { ascending: false }).limit(1).maybeSingle();
  if (!data?.access_token) throw new Error("toko " + NAMA[p] + " belum terhubung");
  return data as { access_token: string; open_id: string; sandi_toko: string };
}
async function ambil(u: string | URL, o: RequestInit): Promise<Obj> {
  let r: Response; try { r = await fetch(u, o); } catch (_) { throw new Putus("jawaban toko terputus"); }
  try { return await r.json(); } catch (_) { throw new Putus("jawaban toko tidak terbaca (" + r.status + ")"); }
}
const berkas = (f: Uint8Array, nama: string, lain: Record<string, string> = {}) => { const d = new FormData(); for (const k of Object.keys(lain)) d.append(k, lain[k]); d.append(nama, new Blob([f as BlobPart], { type: "image/jpeg" }), "foto.jpg"); return d; };

async function shopee(): Promise<Toko> {
  const pid = await atur("shopee_partner_id"), pk = Deno.env.get("SHOPEE_PARTNER_KEY")?.trim(), host = (await atur("shopee_host")) || "https://partner.shopeemobile.com", tk = await izin("shopee");
  if (!pid || !pk) throw new Error("aplikasi Shopee belum siap");
  const api = async (jalur: string, param: Record<string, string>, badan?: Obj | FormData, umum = false): Promise<Obj> => {
    const ts = String(Math.floor(Date.now() / 1000)), u = new URL(host + jalur);
    const p: Record<string, string> = { ...param, partner_id: pid, timestamp: ts, sign: await hmac(pk, pid + jalur + ts + (umum ? "" : tk.access_token + tk.open_id)), ...(umum ? {} : { access_token: tk.access_token, shop_id: String(tk.open_id) }) };
    for (const k of Object.keys(p)) u.searchParams.set(k, p[k]);
    const j = await ambil(u, !badan ? {} : badan instanceof FormData ? { method: "POST", body: badan } : { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(badan) });
    if (j.error) throw new Error(`${j.error}: ${j.message}`);
    return obj(j.response);
  };
  const daftar = (it: Obj): Foto[] => { const g = obj(it.image), u = teks(g.image_url_list); return teks(g.image_id_list).map((id, i) => ({ id, url: u[i] ?? "" })); };
  const info = async (ids: string[]) => larik((await api("/api/v2/product/get_item_base_info", { item_id_list: ids.join(",") })).item_list);
  return {
    maks: 9,
    baca: async (id) => { const it = (await info([id]))[0]; if (!it) throw new Error("produk tidak ditemukan di Shopee"); return { foto: daftar(it), tampil: String(it.item_status), ket: String(obj(it.image).image_ratio ?? "1:1") }; },
    naik: async (f) => { const r = await api("/api/v2/media_space/upload_image", {}, berkas(f, "image", { scene: "normal" }), true), x = obj(r.image_info).image_id ?? obj(larik(r.image_info_list)[0]?.image_info).image_id; if (!x) throw new Error("foto ditolak Shopee"); return String(x); },
    tulis: async (id, foto) => { await api("/api/v2/product/update_item", {}, { item_id: Number(id), image: { image_id_list: foto } }); },
    semua: async (ids) => { const h: Record<string, Foto[]> = {}; for (let i = 0; i < ids.length; i += 50) for (const it of await info(ids.slice(i, i + 50))) h[String(it.item_id)] = daftar(it); return h; },
  };
}

async function tiktok(): Promise<Toko> {
  const ak = await atur("tiktok_app_key"), rahasia = Deno.env.get("TIKTOK_APP_SECRET")?.trim(), tk = await izin("tiktok");
  if (!ak || !rahasia) throw new Error("aplikasi TikTok belum siap");
  const api = async (metode: string, jalur: string, badan?: Obj | FormData): Promise<Obj> => {
    const berkasnya = badan instanceof FormData, isi = badan && !berkasnya ? JSON.stringify(badan) : "";
    const p: Record<string, string> = { ...(berkasnya ? {} : { shop_cipher: String(tk.sandi_toko) }), app_key: ak, timestamp: String(Math.floor(Date.now() / 1000)) }, u = new URL("https://open-api.tiktokglobalshop.com" + jalur);
    for (const k of Object.keys(p)) u.searchParams.set(k, p[k]);
    u.searchParams.set("sign", await hmac(rahasia, rahasia + jalur + Object.keys(p).sort().map((k) => k + p[k]).join("") + isi + rahasia));
    const j = await ambil(u, { method: metode, headers: { "x-tts-access-token": tk.access_token, ...(berkasnya ? {} : { "content-type": "application/json" }) }, ...(badan ? { body: berkasnya ? badan as FormData : isi } : {}) });
    if (j.code !== 0) throw new Error(j.code === 105005 ? "izin ubah produk Tokopedia belum aktif" : `${j.code}: ${j.message}`);
    return obj(j.data);
  };
  const baca = async (id: string): Promise<Keadaan> => {
    const d = await api("GET", `/product/202309/products/${id}`);
    return { foto: larik(d.main_images).map((m) => ({ id: String(m.uri), url: teks(m.thumb_urls)[0] ?? teks(m.urls)[0] ?? "" })), tampil: [String(d.status), ...larik(d.integrated_platform_statuses).map((x) => `${x.platform}=${x.status}`).sort()].join(","), ket: String(obj(d.audit).status ?? "") };
  };
  return {
    maks: 9, baca,
    naik: async (f) => { const r = await api("POST", "/product/202309/images/upload", berkas(f, "data", { use_case: "MAIN_IMAGE" })); if (!r.uri) throw new Error("foto ditolak Tokopedia"); return String(r.uri); },
    // listing_platforms sengaja tidak dikirim: kalau diisi, tempat tayangnya bisa berubah
    tulis: async (id, foto) => { await api("POST", `/product/202309/products/${id}/partial_edit`, { main_images: foto.map((uri) => ({ uri })) }); },
    semua: async (ids) => {
      const h: Record<string, Foto[]> = {}; let gagal = 0;
      for (let i = 0; i < ids.length; i += 6) await Promise.all(ids.slice(i, i + 6).map(async (id) => { try { h[id] = (await baca(id)).foto; } catch (_) { gagal++; } }));
      if (gagal > ids.length / 2) throw new Error(gagal + " produk tidak terbaca");
      return h;
    },
  };
}

async function lazada(): Promise<Toko> {
  const ak = await atur("lazada_app_key"), rahasia = Deno.env.get("LAZADA_APP_SECRET")?.trim(), tk = await izin("lazada");
  if (!ak || !rahasia) throw new Error("aplikasi Lazada belum siap");
  const api = async (jalur: string, param: Record<string, string>, metode = "GET", f?: FormData): Promise<Obj> => {
    const p: Record<string, string> = { ...param, app_key: ak, access_token: tk.access_token, timestamp: String(Date.now()), sign_method: "sha256" };
    p.sign = (await hmac(rahasia, jalur + Object.keys(p).sort().map((k) => k + p[k]).join(""))).toUpperCase();
    const q = new URLSearchParams(p), u = "https://api.lazada.co.id/rest" + jalur;
    const j = await ambil(metode === "GET" || f ? u + "?" + q : u, metode === "GET" ? {} : { method: "POST", body: f ?? q });
    if (String(j.code) !== "0") { const d = larik(j.detail)[0]; throw new Error(`${j.code}: ${d ? [d.field, d.message].filter(Boolean).join(" ") : j.message}`); }
    return obj(j.data);
  };
  const daftar = (d: Obj): Foto[] => teks(d.images).filter(Boolean).map((u) => ({ id: u, url: u }));
  return {
    maks: 8,
    baca: async (id) => { const d = await api("/product/item/get", { item_id: id }); return { foto: daftar(d), tampil: String(d.status) }; },
    naik: async (f) => { const x = obj((await api("/image/upload", {}, "POST", berkas(f, "image"))).image).url; if (!x) throw new Error("foto ditolak Lazada"); return String(x); },
    tulis: async (id, foto) => { await api("/product/update", { payload: JSON.stringify({ Request: { Product: { ItemId: id, Images: { Image: foto } } } }) }, "POST"); },
    semua: async (ids) => {
      const h: Record<string, Foto[]> = {}, mau = new Set(ids);
      for (let off = 0; off < 5000; off += 50) { const L = larik((await api("/products/get", { filter: "all", limit: "50", offset: String(off) })).products); for (const p of L) if (mau.has(String(p.item_id))) h[String(p.item_id)] = daftar(p); if (L.length < 50) break; }
      return h;
    },
  };
}
const buka = (p: string) => (p === "shopee" ? shopee() : p === "tiktok" ? tiktok() : lazada());
const simpanFoto = (platform: string, id: string, foto: Foto[]) => db.from("mp_foto").upsert({ platform, id_produk: id, foto, waktu: new Date().toISOString() });

async function tarik(p: string) {
  const ids = new Set<string>();
  for (let i = 0; ; i += 1000) { const { data, error } = await db.from("mp_api_produk").select("id_produk").eq("platform", p).in("status_produk", ["NORMAL", "ACTIVATE", "ACTIVE"]).order("id_sku").range(i, i + 999); if (error) throw new Error(error.message); (data ?? []).forEach((x) => ids.add(String(x.id_produk))); if ((data ?? []).length < 1000) break; }
  const h = await (await buka(p)).semua([...ids]), waktu = new Date().toISOString(), B = Object.keys(h).map((id) => ({ platform: p, id_produk: id, foto: h[id], waktu }));
  if (B.length) { const { error } = await db.from("mp_foto").upsert(B); if (error) throw new Error("simpan foto: " + error.message); }
  await catat(p, "baca_foto", true, `${B.length} dari ${ids.size} produk, ${B.filter((x) => !x.foto.length).length} tanpa foto`);
  return { berhasil: true, produk: B.length, dari: ids.size };
}

// susun: dari foto yang sekarang tampil di toko -> daftar foto baru
async function kerjakan(platform: string, id: string, token: string, cara: string, oleh: string, susun: (t: Toko, lama: Keadaan) => Promise<string[]>): Promise<Obj> {
  const { data: pr } = await db.from("mp_api_produk").select("nama").eq("platform", platform).eq("id_produk", id).limit(1);
  if (!pr?.length) return { hasil: "gagal", pesan: "Produk ini tidak ada di daftar toko." };
  const { data: kl, error } = await db.rpc("_kp_foto_klaim", { p_token: token, p_platform: platform, p_id: id, p_nama: pr[0].nama, p_cara: cara, p_oleh: oleh });
  if (error) throw new Error("klaim: " + error.message);
  if (!kl.baru) return kl.hasil === "ok" || kl.hasil === "menunggu" ? { hasil: kl.hasil, pesan: "Sudah dikirim sebelumnya." } : { hasil: "periksa", pesan: "Kiriman sebelumnya belum jelas hasilnya. Cek produknya di toko." };
  const tutup = async (x: Obj) => { await db.from("kp_foto_log").update(x).eq("id", kl.id); return { hasil: x.hasil, pesan: x.pesan ?? null } as Obj; };
  let toko: Toko, lama: Keadaan, mau: string[];
  try {   // sampai di sini belum ada yang berubah di toko
    toko = await buka(platform); lama = await toko.baca(id);
    if (!lama.foto.length) throw new Error("foto lama tidak terbaca, jadi tidak diganti");
    await db.from("kp_foto_log").update({ lama: lama.foto }).eq("id", kl.id);
    mau = (await susun(toko, lama)).slice(0, toko.maks);
  } catch (e) { const p = (e as Error).message; await catat(platform, "ganti_foto", false, `${id}; ${p}`); return tutup({ hasil: "gagal", pesan: p.slice(0, 400) }); }
  let putus = "";
  try { await toko.tulis(id, mau); } catch (e) {
    const p = (e as Error).message;
    if (!(e instanceof Putus)) { await catat(platform, "ganti_foto", false, `${id}; ${p}`); return tutup({ hasil: "gagal", pesan: p.slice(0, 400) }); }
    putus = p;
  }
  // baca ulang: apa yang benar-benar tampil di toko
  let kini: Keadaan | null = null;
  for (const ms of [1500, 3000]) { await tunggu(ms); try { kini = await toko.baca(id); } catch (_) { continue; } if (kini.foto[0]?.id === mau[0]) break; }
  const beda = !!kini && kini.foto.map((f) => f.id).join() !== lama.foto.map((f) => f.id).join(), sama = !!kini && kini.foto[0]?.id === mau[0];
  const hasil = sama || (beda && platform === "lazada") ? "ok" : putus || !kini ? "periksa" : "menunggu";
  const geser = kini && kini.tampil !== lama.tampil ? `Status produk berubah dari ${lama.tampil} menjadi ${kini.tampil}. ` : "";
  const pesan = geser + (hasil === "menunggu" ? "Terkirim, foto barunya sedang diperiksa " + NAMA[platform] + "." : hasil === "periksa" ? "Jawaban toko terputus. Cek produknya di toko." : "");
  if (kini) await simpanFoto(platform, id, kini.foto);
  await catat(platform, "ganti_foto", hasil === "ok" || hasil === "menunggu", `${id}; ${cara}; ${lama.foto.length} -> ${mau.length} foto; ${hasil}; ${geser}${oleh}`);
  return tutup({ hasil, pesan: pesan || null, baru: kini && (sama || beda) ? kini.foto : mau.map((x) => ({ id: x, url: platform === "lazada" ? x : "" })) });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  let platform = "";
  try {
    if (req.method === "GET") {
      const s = new URL(req.url).searchParams, k = await atur("shopee_mulai_kunci"); platform = s.get("p") ?? "";
      if (!k || !samaAman(s.get("tarik") ?? "", k) || !NAMA[platform]) { platform = ""; return json({ pesan: "Tautan tidak berlaku." }, 403); }
      return json(await tarik(platform));
    }
    if (req.method !== "POST") return json({ ok: false, pesan: "Metode tidak didukung." }, 405);
    const auth = req.headers.get("Authorization") || "";
    const orang = createClient(URL_DB, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
    const [pr, us] = await Promise.all([orang.rpc("peran_saya"), db.auth.getUser(auth.replace(/^Bearer\s+/i, ""))]);
    const peran = pr.error || us.error || !us.data.user ? "" : String(pr.data ?? ""), mode = await atur("kp_foto");
    if (!((mode === "ya" && ["manajemen", "kendali_bisnis", "gudang"].includes(peran)) || (mode === "uji" && peran === "manajemen"))) return json({ ok: false, pesan: "Ganti foto belum dibuka untuk akun ini." }, 403);
    const b = await req.json().catch(() => ({})) as Obj, email = String(us.data.user?.email ?? "").toLowerCase();
    const { data: o } = await db.from("pengguna").select("nama").eq("email", email).eq("aktif", true).limit(1).maybeSingle(), oleh = String(o?.nama ?? email);
    if (b.aksi === "kembali") {
      const { data: x } = await db.from("kp_foto_log").select("id, platform, id_produk, cara, hasil, lama").eq("id", Number(b.id) || 0).maybeSingle(), L = larik(x?.lama).map((f) => String(f.id));
      if (!x || !L.length || x.cara === "kembali" || !["ok", "menunggu", "periksa"].includes(x.hasil)) return json({ ok: false, pesan: "Foto lamanya tidak bisa dikembalikan dari sini." });
      const { data: y } = await db.from("kp_foto_log").select("id").eq("platform", x.platform).eq("id_produk", x.id_produk).gt("id", x.id).neq("hasil", "gagal").limit(1);
      if (y?.length) return json({ ok: false, pesan: "Foto produk ini sudah diganti lagi setelah itu." });
      platform = x.platform;
      return json({ ok: true, ...await kerjakan(x.platform, x.id_produk, "kembali-" + x.id, "kembali", oleh, () => Promise.resolve(L)) });
    }
    platform = String(b.platform ?? ""); const id = String(b.id_produk ?? ""), cara = String(b.cara ?? ""), token = String(b.token ?? "");
    if (b.aksi !== "ganti" || !NAMA[platform] || !/^\d{5,25}$/.test(id) || !["depan", "semua"].includes(cara) || !/^[A-Za-z0-9-]{10,60}$/.test(token)) return json({ ok: false, pesan: "Perintah tidak dikenal." }, 400);
    let foto: Uint8Array[]; try { foto = (Array.isArray(b.foto) ? b.foto : []).map((x) => decodeBase64(String(x))); } catch (_) { return json({ ok: false, pesan: "Foto tidak terbaca." }); }
    if (!foto.length || foto.length > (cara === "depan" ? 1 : 8) || foto.some((f) => f.length < 2000 || f.length > 2_000_000 || f[0] !== 0xff || f[1] !== 0xd8)) return json({ ok: false, pesan: cara === "depan" ? "Pilih 1 foto." : "Foto harus 1 sampai 8." });
    return json({ ok: true, ...await kerjakan(platform, id, token, cara, oleh, async (t, lama) => {
      if (platform === "shopee" && lama.ket && lama.ket !== "1:1") throw new Error("produk ini memakai foto " + lama.ket + " di Shopee, ganti dari Seller Center");
      const g: string[] = []; for (let i = 0; i < foto.length; i += 3) g.push(...await Promise.all(foto.slice(i, i + 3).map(t.naik)));
      return cara === "depan" ? [...g, ...lama.foto.slice(1).map((f) => f.id)] : g;
    }) });
  } catch (e) {
    const p = e instanceof Error ? e.message : "tidak diketahui"; if (platform) await catat(platform, req.method === "GET" ? "baca_foto" : "ganti_foto", false, p);
    return json({ ok: false, pesan: "Terjadi gangguan: " + p });
  }
});
