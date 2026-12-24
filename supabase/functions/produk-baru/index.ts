// produk-baru: buat SATU produk baru di Shopee / Tokopedia (TikTok Shop) / Lazada dari satu formulir (Kantor Packing, sql/374).
//   POST { aksi: "contoh", platform, id_produk }  -> BACA produk lama yang mirip (kategori, merek, berat, deskripsi) untuk mengisi formulir
//   POST { aksi: "kirim", platform, token, contoh, isi, foto } -> MEMBUAT produk di satu toko, TERSEMBUNYI dulu (Shopee UNLIST, TikTok draf, Lazada nonaktif)
//   POST { aksi: "tayang", platform, token }      -> menampilkan produk yang tadi dibuat dari sini
// Kategori, merek, atribut, dan kurir disalin dari produk contoh. Tiap toko diklaim sekali per token (_kp_baru_klaim), jadi tidak dobel.
// Mode kp_baru: uji = hanya manajemen, ya = semua peran Kantor Packing, lainnya = mati. Stok hanya dikirim sekali saat produk dibuat.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
import { decodeBase64 } from "jsr:@std/encoding@1/base64";

const URL_DB = Deno.env.get("SUPABASE_URL")!;
const db = createClient(URL_DB, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (isi: unknown, status = 200) => new Response(JSON.stringify(isi), { status, headers: { ...CORS, "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });
type Obj = Record<string, unknown>;
type Varian = { nama: string; kode: string; warna: string; sku: string; harga: number; stok: number; foto: number };
type Isi = { nama: string; deskripsi: string; berat: number; p: number; l: number; t: number; namaVarian: string; varian: Varian[] };
type Contoh = { kategori: string; merek: string; berat: number; p: number; l: number; t: number; nama: string; deskripsi: string };
type Hasil = { id: string; badan?: Obj; tersembunyi: boolean; catatan?: string };
type Toko = { contoh: (id: string) => Promise<Contoh>; buat: (id: string, isi: Isi, foto: Uint8Array[], token: string) => Promise<Hasil>; tayang: (id: string, badan: Obj) => Promise<void> };
class Putus extends Error {}   // jawaban tidak diterima: bisa saja sudah berhasil, jadi tidak boleh diulang otomatis
const NAMA: Record<string, string> = { shopee: "Shopee", tiktok: "Tokopedia", lazada: "Lazada" };
const larik = (v: unknown) => (Array.isArray(v) ? v : []) as Obj[];
const obj = (v: unknown) => ((v && typeof v === "object" ? v : {}) as Obj);
const num = (v: unknown) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
const amanHtml = (s: string) => s.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c]!));
const keHtml = (s: string) => s.split(/\n/).map((b) => "<p>" + (amanHtml(b.trim()) || "&nbsp;") + "</p>").join("");
const keTeks = (s: string) => s.replace(/<br\s*\/?>|<\/p>|<\/li>/gi, "\n").replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&").replace(/\n[ \t]*\n[\s]*/g, "\n\n").trim();

async function atur(k: string): Promise<string | null> {
  const { data, error } = await db.from("mp_api_atur").select("nilai").eq("kunci", k).maybeSingle();
  if (error) throw new Error("baca setelan: " + error.message);
  return data?.nilai ?? null;
}
async function catat(platform: string, berhasil: boolean, rincian: string) {
  try { await db.from("mp_api_log").insert({ platform, kejadian: "produk_baru", berhasil, rincian: rincian.slice(0, 500) }); } catch (_) { /* abaikan */ }
}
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
// unggah foto: kalau terputus, belum ada produk yang terbuat, jadi dianggap gagal biasa dan boleh diulang
async function berurutan<T>(L: Uint8Array[], f: (x: Uint8Array) => Promise<T>): Promise<T[]> { const h: T[] = []; try { for (let i = 0; i < L.length; i += 3) h.push(...await Promise.all(L.slice(i, i + 3).map(f))); } catch (e) { throw new Error("unggah foto: " + (e as Error).message); } return h; }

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
  const baca = async (id: string) => { const it = larik((await api("/api/v2/product/get_item_base_info", { item_id_list: id })).item_list)[0]; if (!it) throw new Error("produk contoh tidak ditemukan di Shopee"); return it; };
  return {
    contoh: async (id) => { const it = await baca(id), d = obj(it.dimension); return { kategori: String(it.category_id), merek: String(obj(it.brand).original_brand_name ?? "NoBrand"), berat: Math.round(num(it.weight) * 1000), p: num(d.package_length), l: num(d.package_width), t: num(d.package_height), nama: String(it.item_name ?? ""), deskripsi: String(it.description ?? "") }; },
    buat: async (id, isi, foto) => {
      const it = await baca(id);
      const g = await berurutan(foto, async (f) => { const r = await api("/api/v2/media_space/upload_image", {}, berkas(f, "image", { scene: "normal" }), true); const x = obj(r.image_info).image_id ?? obj(larik(r.image_info_list)[0]?.image_info).image_id; if (!x) throw new Error("foto ditolak Shopee"); return String(x); });
      const V = isi.varian, satu = V.length === 1;
      const r = await api("/api/v2/product/add_item", {}, {
        item_name: isi.nama, description: isi.deskripsi, item_status: "UNLIST", category_id: num(it.category_id), original_price: V[0].harga, seller_stock: [{ stock: V[0].stok }], ...(satu ? { item_sku: V[0].sku } : {}),
        weight: isi.berat / 1000, dimension: { package_length: Math.ceil(isi.p), package_width: Math.ceil(isi.l), package_height: Math.ceil(isi.t) }, image: { image_id_list: g }, condition: "NEW", item_dangerous: num(it.item_dangerous),
        logistic_info: larik(it.logistic_info).filter((x) => x.enabled).map((x) => ({ logistic_id: num(x.logistic_id), enabled: true, is_free: x.is_free === true })),
        brand: { brand_id: num(obj(it.brand).brand_id), original_brand_name: String(obj(it.brand).original_brand_name ?? "NoBrand") }, pre_order: { is_pre_order: false },
        attribute_list: larik(it.attribute_list).map((a) => ({ attribute_id: num(a.attribute_id), attribute_value_list: larik(a.attribute_value_list).map((v) => ({ value_id: num(v.value_id), original_value_name: String(v.original_value_name ?? ""), value_unit: String(v.value_unit ?? "") })) })),
      });
      const baru = String(r.item_id ?? ""); if (!baru) throw new Putus("nomor produk Shopee tidak diterima");
      if (!satu) {
        const pakai = V.every((v) => v.foto > 0);
        try {
          await api("/api/v2/product/init_tier_variation", {}, { item_id: Number(baru), tier_variation: [{ name: isi.namaVarian, option_list: V.map((v) => ({ option: v.nama, ...(pakai ? { image: { image_id: g[v.foto - 1] } } : {}) })) }],
            model: V.map((v, i) => ({ tier_index: [i], original_price: v.harga, model_sku: v.sku, seller_stock: [{ stock: v.stok }] })) });
        } catch (e) {   // varian gagal: produk setengah jadi yang baru saja dibuat (masih tersembunyi) dibuang supaya bisa diulang bersih
          try { await api("/api/v2/product/delete_item", {}, { item_id: Number(baru) }); } catch (_) { throw new Putus("produk " + baru + " terbuat tanpa pilihan dan masih tersembunyi: " + (e as Error).message); }
          throw new Error("pilihan warna/ukuran: " + (e as Error).message);
        }
      }
      return { id: baru, tersembunyi: true };
    },
    tayang: async (id) => { const r = await api("/api/v2/product/unlist_item", {}, { item_list: [{ item_id: Number(id), unlist: false }] }), g = larik(r.failure_list); if (g.length) throw new Error(String(g[0].failed_reason ?? "ditolak Shopee")); },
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
  const baca = (id: string) => api("GET", `/product/202309/products/${id}`);
  return {
    contoh: async (id) => { const d = await baca(id), k = larik(d.category_chains), b = obj(d.package_dimensions); return { kategori: k.map((x) => String(x.local_name)).join(" › "), merek: String(obj(d.brand).name ?? "Tanpa merek"), berat: Math.round(num(obj(d.package_weight).value) * 1000), p: num(b.length), l: num(b.width), t: num(b.height), nama: String(d.title ?? ""), deskripsi: keTeks(String(d.description ?? "")) }; },
    buat: async (id, isi, foto, token) => {
      const d = await baca(id), daun = larik(d.category_chains).find((x) => x.is_leaf), gudang = larik(larik(d.skus)[0]?.inventory)[0]?.warehouse_id;
      if (!daun || !gudang) throw new Error("kategori atau gudang produk contoh tidak terbaca di Tokopedia");
      const V = isi.varian, satu = V.length === 1, pakai = !satu && V.every((v) => v.foto > 0);
      const naik = (guna: string) => async (f: Uint8Array) => { const r = await api("POST", "/product/202309/images/upload", berkas(f, "data", { use_case: guna })); if (!r.uri) throw new Error("foto ditolak Tokopedia"); return String(r.uri); };
      const g = await berurutan(foto, naik("MAIN_IMAGE")), gv = pakai ? await berurutan(V.map((v) => foto[v.foto - 1]), naik("ATTRIBUTE_IMAGE")) : [];
      const badan: Obj = {
        save_mode: "AS_DRAFT", title: isi.nama, description: keHtml(isi.deskripsi), category_id: String(daun.id), ...(num(obj(d.brand).id) ? { brand_id: String(obj(d.brand).id) } : {}), main_images: g.map((uri) => ({ uri })),
        listing_platforms: [...new Set(["TIKTOK_SHOP", ...larik(d.integrated_platform_statuses).map((x) => String(x.platform))])], is_cod_allowed: d.is_cod_allowed === true,
        package_weight: { value: String(isi.berat / 1000), unit: "KILOGRAM" }, package_dimensions: { length: String(Math.ceil(isi.p)), width: String(Math.ceil(isi.l)), height: String(Math.ceil(isi.t)), unit: "CENTIMETER" },
        product_attributes: larik(d.product_attributes).map((a) => ({ id: String(a.id), values: larik(a.values).map((v) => (v.id ? { id: String(v.id) } : { name: String(v.name) })) })),
        skus: V.map((v, i) => ({ seller_sku: v.sku, price: { amount: String(v.harga), currency: "IDR" }, inventory: [{ warehouse_id: String(gudang), quantity: v.stok }], ...(satu ? {} : { sales_attributes: [{ name: isi.namaVarian, value_name: v.nama, ...(pakai ? { sku_img: { uri: gv[i] } } : {}) }] }) })),
      };
      const r = await api("POST", "/product/202309/products", { ...badan, idempotency_key: token });
      if (!r.product_id) throw new Putus("nomor produk Tokopedia tidak diterima");
      const S = larik(r.skus); badan.skus = (badan.skus as Obj[]).map((s, i) => { const y = S.find((q) => q.seller_sku === s.seller_sku) ?? S[i]; return y?.id ? { ...s, id: String(y.id) } : s; });
      return { id: String(r.product_id), badan, tersembunyi: true };
    },
    tayang: async (id, badan) => { if (!badan.skus) throw new Error("data draf tidak tersimpan, terbitkan dari Seller Center"); await api("PUT", `/product/202309/products/${id}`, { ...badan, save_mode: "LISTING" }); },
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
  const baca = (id: string) => api("/product/item/get", { item_id: id });
  const status = async (id: string, aktif: boolean) => { const it = await baca(id); await api("/product/update", { payload: JSON.stringify({ Request: { Product: { ItemId: id, Skus: { Sku: larik(it.skus).map((s) => ({ SkuId: String(s.SkuId), Status: aktif ? "active" : "inactive" })) } } } }) }, "POST"); };
  const mati = async (id: string) => larik((await baca(id)).skus).every((s) => String(s.Status).toLowerCase() !== "active");
  return {
    contoh: async (id) => { const d = await baca(id), s = larik(d.skus)[0] ?? {}, a = obj(d.attributes); return { kategori: String(d.primary_category), merek: String(a.brand ?? "No Brand"), berat: Math.round(num(s.package_weight) * 1000), p: num(s.package_length), l: num(s.package_width), t: num(s.package_height), nama: String(a.name ?? ""), deskripsi: keTeks(String(a.description ?? "")) }; },
    buat: async (id, isi, foto) => {
      const d = await baca(id), a = { ...obj(d.attributes) }, V = isi.varian, satu = V.length === 1, pakai = !satu && V.every((v) => v.foto > 0);
      for (const k of Object.keys(a)) if (/^(name|description|short_description|source|video|preorder|delivery_option|name_|description_)/.test(k)) delete a[k];
      const g = await berurutan(foto, async (f) => { const r = await api("/image/upload", {}, "POST", berkas(f, "image")), x = obj(r.image).url; if (!x) throw new Error("foto ditolak Lazada"); return String(x); });
      const { data: pk } = await db.from("mp_api_produk").select("sku_penjual").eq("platform", "lazada").in("sku_penjual", V.map((v) => v.sku));
      const ekor = (pk ?? []).length ? "-" + Date.now().toString(36).slice(-4).toUpperCase() : "";   // SellerSku Lazada harus unik satu toko
      // wajib: isian warna/ukuran yang diwajibkan kategori (sebagian kategori menolak produk tanpa itu)
      const kirim = (wajib: string[]) => {
        const nama = wajib.includes("color_family") ? "color_family" : satu ? "" : isi.namaVarian, lain = wajib.filter((x) => x !== nama), U = [...(nama ? [nama] : []), ...lain].slice(0, 2), var_: Obj = {};
        U.forEach((n, i) => { var_["Variation" + (i + 1)] = { name: n, hasImage: i === 0 && pakai, customize: true, options: { option: n === nama && !satu ? V.map((v) => v.nama) : ["Standar"] } }; });
        return api("/product/create", { payload: JSON.stringify({ Request: { Product: {
          PrimaryCategory: String(d.primary_category), Images: { Image: g }, Attributes: { ...a, name: isi.nama, description: keHtml(isi.deskripsi) }, ...(U.length ? { variation: var_ } : {}),
          Skus: { Sku: V.map((v) => ({ SellerSku: v.sku + ekor, quantity: String(v.stok), price: String(v.harga), Status: "inactive", package_weight: String(isi.berat / 1000), package_length: String(isi.p), package_width: String(isi.l), package_height: String(isi.t),
            ...(U.length ? { saleProp: Object.fromEntries(U.map((n) => [n, n === nama && !satu ? v.nama : "Standar"])) } : {}), ...(pakai ? { Images: { Image: [g[v.foto - 1]] } } : {}) })) },
        } } }) }, "POST");
      };
      let r: Obj, catatan = "";
      try { r = await kirim([]); } catch (e) {
        if (e instanceof Putus || !/required|mandatory|wajib/i.test((e as Error).message)) throw e;
        const w = (await api("/category/attributes/get", { primary_category_id: String(d.primary_category), language_code: "id_ID" }).then((x) => Object.values(x) as Obj[])).filter((x) => Number(x.is_sale_prop) === 1 && Number(x.is_mandatory) === 1).map((x) => String(x.name));
        if (!w.length) throw e;
        r = await kirim(w); catatan = "Lazada mewajibkan isian warna/ukuran, jadi diisi otomatis. Cek pasangannya di tab Belum dipasangkan besok pagi.";
      }
      const baru = String(r.item_id ?? ""); if (!baru) throw new Putus("nomor produk Lazada tidak diterima");
      let sembunyi = false; try { sembunyi = await mati(baru); if (!sembunyi) { await status(baru, false); sembunyi = await mati(baru); } } catch (_) { /* dilaporkan sebagai tayang */ }
      return { id: baru, tersembunyi: sembunyi, catatan };
    },
    tayang: (id) => status(id, true),
  };
}
const buka = (p: string) => (p === "shopee" ? shopee() : p === "tiktok" ? tiktok() : lazada());

function periksa(b: Obj, foto: Uint8Array[]): { isi?: Isi; salah?: string } {
  const i = obj(b.isi), t = (v: unknown, n: number) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, n);
  const isi: Isi = { nama: t(i.nama, 300), deskripsi: String(i.deskripsi ?? "").replace(/\r/g, "").trim(), berat: num(i.berat), p: num(i.p), l: num(i.l), t: num(i.t), namaVarian: t(i.namaVarian, 14) || "Warna",
    varian: larik(i.varian).map((v) => { const k = t(v.kode, 30).toUpperCase(), w = t(v.warna, 60).toUpperCase(); return { nama: t(v.nama, 60), kode: k, warna: w, sku: k + (w ? "." + w.replace(/[^A-Z0-9]+/g, "-") : ""), harga: num(v.harga), stok: num(v.stok), foto: num(v.foto) }; }) };
  const V = isi.varian, bulat = (n: number, a: number, z: number) => Number.isInteger(n) && n >= a && n <= z;
  if (isi.nama.length < 25 || isi.nama.length > 255) return { salah: "Nama produk harus 25 sampai 255 huruf." };
  if (isi.deskripsi.length < 20 || isi.deskripsi.length > 3000) return { salah: "Deskripsi harus 20 sampai 3.000 huruf." };
  if (!(isi.berat >= 1 && isi.berat <= 50000) || [isi.p, isi.l, isi.t].some((n) => !(n >= 1 && n <= 200))) return { salah: "Berat dan ukuran paket belum benar." };
  if (!foto.length || foto.length > 8 || foto.some((f) => f.length < 2000 || f.length > 2_000_000 || f[0] !== 0xff || f[1] !== 0xd8)) return { salah: "Foto harus 1 sampai 8." };
  if (!V.length || V.length > 30) return { salah: "Isi minimal satu barang." };
  if (V.some((v) => !v.kode || !bulat(v.harga, 100, 50_000_000) || !bulat(v.stok, 1, 99999) || !bulat(v.foto, 0, foto.length))) return { salah: "Barang, harga, atau stok ada yang belum benar." };
  if (V.length > 1 && (V.some((v) => !v.nama || v.nama.length > 20) || new Set(V.map((v) => v.nama.toLowerCase())).size !== V.length)) return { salah: "Nama pilihan harus terisi, tidak kembar, paling panjang 20 huruf." };
  if (new Set(V.map((v) => v.sku)).size !== V.length) return { salah: "Ada barang yang dipilih dua kali." };
  return { isi };
}

async function kirim(platform: string, b: Obj, oleh: string): Promise<Obj> {
  const token = String(b.token), contoh = String(b.contoh ?? "");
  let foto: Uint8Array[]; try { foto = (Array.isArray(b.foto) ? b.foto : []).map((x) => decodeBase64(String(x))); } catch (_) { return { hasil: "gagal", pesan: "Foto tidak terbaca." }; }
  const q = periksa(b, foto); if (!q.isi) return { hasil: "gagal", pesan: q.salah };
  const isi = q.isi, { data: c } = await db.from("mp_api_produk").select("id_produk").eq("platform", platform).eq("id_produk", contoh).limit(1);
  if (!c?.length) return { hasil: "gagal", pesan: "Pilih produk contoh di " + NAMA[platform] + " dulu." };
  for (const v of isi.varian) {
    const { data: ada } = await db.from("barang_barcode").select("barcode").eq("kode", v.kode).eq("warna", v.warna).limit(1);
    if (!ada?.length) return { hasil: "gagal", pesan: `${v.kode} ${v.warna}: tidak ada di daftar barang.` };
    const { data: h, error } = await db.rpc("_mde_hpp_kini", { p_k: v.kode }); if (error) throw new Error("HPP tidak terbaca");
    if (num(h) > 0 && v.harga < num(h)) return { hasil: "gagal", pesan: `${v.kode}: harga di bawah HPP ${num(h).toLocaleString("id-ID")}.` };
  }
  const { error: e1 } = await db.from("kp_produk_baru").upsert({ token, nama: isi.nama, isi, oleh }, { onConflict: "token" }); if (e1) throw new Error("catat: " + e1.message);
  const { data: kl, error: e2 } = await db.rpc("_kp_baru_klaim", { p_token: token, p_platform: platform }); if (e2) throw new Error("klaim: " + e2.message);
  if (kl !== "baru") return kl === "sembunyi" || kl === "tayang" ? { hasil: "sudah", pesan: "Produk ini sudah dibuat." } : { hasil: "periksa", pesan: "Kiriman sebelumnya belum jelas hasilnya. Cek dulu di Seller Center " + NAMA[platform] + "." };
  const tutup = (x: Obj) => db.from("kp_produk_baru_toko").update({ ...x, waktu: new Date().toISOString() }).eq("token", token).eq("platform", platform);
  let r: Hasil;
  try { r = await (await buka(platform)).buat(contoh, isi, foto, token); } catch (e) {
    const p = e instanceof Error ? e.message : "galat", putus = e instanceof Putus;
    await tutup({ hasil: putus ? "periksa" : "gagal", pesan: p.slice(0, 400) }); await catat(platform, false, `${isi.nama.slice(0, 60)}; ${p}`);
    return { hasil: putus ? "periksa" : "gagal", pesan: putus ? p + ". Cek dulu di Seller Center " + NAMA[platform] + " sebelum mengulang." : p };
  }
  const pesan = r.tersembunyi ? r.catatan || null : "Produk langsung tayang. Kalau belum siap, sembunyikan dari Seller Center.";
  await tutup({ hasil: r.tersembunyi ? "sembunyi" : "tayang", id_produk: r.id, badan: r.badan ?? null, pesan });
  // pasangan ke kode barang kita dicatat sekarang, jadi penjualannya langsung memotong stok yang benar
  const satu = isi.varian.length === 1;
  for (const v of isi.varian) {
    const x = { nama_produk: isi.nama, variasi: satu ? (platform === "tiktok" ? "Default" : "") : v.nama, kode: v.kode, warna: v.warna || null, status: "Dikonfirmasi", diubah_oleh: (oleh + " (Produk baru)").slice(0, 120), waktu: new Date().toISOString() };
    const { data: ada } = await db.from("mp_padanan").select("id").eq("nama_produk", x.nama_produk).eq("variasi", x.variasi).limit(1); if (!ada?.length) await db.from("mp_padanan").insert(x);
  }
  await catat(platform, true, `${r.id}; ${isi.nama.slice(0, 60)}; ${isi.varian.length} pilihan; ${r.tersembunyi ? "tersembunyi" : "TAYANG"}; ${oleh}`);
  return { hasil: r.tersembunyi ? "sembunyi" : "tayang", id: r.id, pesan };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ ok: false, pesan: "Metode tidak didukung." }, 405);
  let platform = "";
  try {
    const auth = req.headers.get("Authorization") || "";
    const orang = createClient(URL_DB, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
    const [pr, us] = await Promise.all([orang.rpc("peran_saya"), db.auth.getUser(auth.replace(/^Bearer\s+/i, ""))]);
    const peran = pr.error || us.error || !us.data.user ? "" : String(pr.data ?? ""), mode = await atur("kp_baru");
    if (!((mode === "ya" && ["manajemen", "kendali_bisnis", "gudang"].includes(peran)) || (mode === "uji" && peran === "manajemen"))) return json({ ok: false, pesan: "Produk baru belum dibuka untuk akun ini." }, 403);
    const b = await req.json().catch(() => ({})) as Obj, email = String(us.data.user?.email ?? "").toLowerCase(); platform = String(b.platform ?? "");
    if (!NAMA[platform]) return json({ ok: false, pesan: "Pilih tokonya dulu." }, 400);
    if (b.aksi === "contoh") {
      if (!/^\d{5,25}$/.test(String(b.id_produk ?? ""))) return json({ ok: false, pesan: "Produk contoh tidak dikenal." }, 400);
      return json({ ok: true, ...await (await buka(platform)).contoh(String(b.id_produk)) });
    }
    if (!/^[A-Za-z0-9-]{10,60}$/.test(String(b.token ?? ""))) return json({ ok: false, pesan: "Formulir tidak dikenal, muat ulang halaman." }, 400);
    const { data: o } = await db.from("pengguna").select("nama").eq("email", email).eq("aktif", true).limit(1).maybeSingle(), oleh = String(o?.nama ?? email);
    if (b.aksi === "kirim") return json({ ok: true, ...await kirim(platform, b, oleh) });
    if (b.aksi === "tayang") {
      const { data: x } = await db.from("kp_produk_baru_toko").select("hasil, id_produk, badan").eq("token", String(b.token)).eq("platform", platform).maybeSingle();
      if (!x?.id_produk || x.hasil !== "sembunyi") return json({ ok: false, pesan: x?.hasil === "tayang" ? "Produk ini sudah tayang." : "Produknya belum dibuat di " + NAMA[platform] + "." });
      await (await buka(platform)).tayang(x.id_produk, obj(x.badan));
      await db.from("kp_produk_baru_toko").update({ hasil: "tayang", pesan: null, waktu: new Date().toISOString() }).eq("token", String(b.token)).eq("platform", platform);
      await catat(platform, true, `${x.id_produk}; ditayangkan; ${oleh}`);
      return json({ ok: true, hasil: "tayang" });
    }
    return json({ ok: false, pesan: "Perintah tidak dikenal." }, 400);
  } catch (e) {
    const p = e instanceof Error ? e.message : "tidak diketahui";
    if (platform) await catat(platform, false, p);
    return json({ ok: false, pesan: "Terjadi gangguan: " + p });
  }
});
