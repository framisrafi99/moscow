// iklan-tarik: BACA laporan iklan Shopee -> mp_iklan, mp_iklan_hari, mp_iklan_produk (sql/381). Tidak mengubah iklan, anggaran, atau saldo.
//   GET ?tarik=<kunci shopee>&bulan=YYYY-MM&bagian=
//     hari     : hasil semua iklan toko per hari
//     kampanye : daftar iklan produk + hasilnya per hari
//     gms      : iklan otomatis setingkat toko (GMV Max), total dan per produk, untuk satu bulan
// Shopee membatasi jumlah panggilan laporan iklan, jadi yang kena batas diulang dengan jeda.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const json = (isi: unknown, status = 200) => new Response(JSON.stringify(isi), { status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });
type Obj = Record<string, unknown>;
const larik = (v: unknown) => (Array.isArray(v) ? v : []) as Obj[];
const obj = (v: unknown) => ((v && typeof v === "object" ? v : {}) as Obj);
const num = (v: unknown) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
const tunggu = (ms: number) => new Promise((r) => setTimeout(r, ms));
const P = "shopee", mulai = Date.now;

async function atur(k: string): Promise<string | null> {
  const { data, error } = await db.from("mp_api_atur").select("nilai").eq("kunci", k).maybeSingle();
  if (error) throw new Error("baca setelan: " + error.message);
  return data?.nilai ?? null;
}
async function catat(berhasil: boolean, rincian: string) { try { await db.from("mp_api_log").insert({ platform: P, kejadian: "baca_iklan", berhasil, rincian: rincian.slice(0, 500) }); } catch (_) { /* abaikan */ } }
function samaAman(a: string, b: string) { const x = new TextEncoder().encode(a), y = new TextEncoder().encode(b); if (x.length !== y.length) return false; let d = 0; for (let i = 0; i < x.length; i++) d |= x[i] ^ y[i]; return d === 0; }
async function hmac(kunci: string, pesan: string): Promise<string> {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(kunci), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return [...new Uint8Array(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(pesan)))].map((b) => b.toString(16).padStart(2, "0")).join("");
}
const tglApi = (t: string) => t.split("-").reverse().join("-");            // 2026-12-01 <-> 01-12-2026
const simpan = async (t: string, b: Obj[]) => { for (let i = 0; i < b.length; i += 500) { const { error } = await db.from(t).upsert(b.slice(i, i + 500)); if (error) throw new Error("simpan " + t + ": " + error.message); } };

Deno.serve(async (req: Request) => {
  const s = new URL(req.url).searchParams, awal = mulai(); let bagian = s.get("bagian") ?? "hari";
  try {
    const kunci = await atur("shopee_mulai_kunci");
    if (req.method !== "GET" || !kunci || !samaAman(s.get("tarik") ?? "", kunci)) return json({ pesan: "Tautan tidak berlaku." }, 403);
    const kini = new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10), bulan = /^\d{4}-\d{2}$/.test(s.get("bulan") ?? "") ? s.get("bulan")! : kini.slice(0, 7);   // hari toko = WIB
    const dari = bulan + "-01", akhir = new Date(Date.UTC(+bulan.slice(0, 4), +bulan.slice(5), 0)).toISOString().slice(0, 10), sampai = akhir < kini ? akhir : kini;
    if (dari > sampai) return json({ berhasil: false, alasan: "bulan belum berjalan" });
    const pid = await atur("shopee_partner_id"), pk = Deno.env.get("SHOPEE_PARTNER_KEY")?.trim(), host = (await atur("shopee_host")) || "https://partner.shopeemobile.com";
    const { data: tk } = await db.from("mp_api_token").select("access_token, open_id").eq("platform", P).eq("aktif", true).order("diperbarui", { ascending: false }).limit(1).maybeSingle();
    if (!pid || !pk || !tk?.access_token) return json({ pesan: "Toko Shopee belum terhubung." }, 409);
    let ulang = 0;
    // Laporan GMV Max (gms) diminta dengan POST, tapi tetap hanya membaca
    const api = async (nama: string, param: Record<string, string>, badan?: Obj): Promise<unknown> => {
      const jalur = "/api/v2/ads/" + nama;
      for (let c = 0; ; c++) {
        const ts = String(Math.floor(Date.now() / 1000)), u = new URL(host + jalur);
        const p: Record<string, string> = { ...param, partner_id: pid, timestamp: ts, sign: await hmac(pk, pid + jalur + ts + tk.access_token + tk.open_id), access_token: tk.access_token, shop_id: String(tk.open_id) };
        for (const k of Object.keys(p)) u.searchParams.set(k, p[k]);
        const j = await (await fetch(u, badan ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(badan) } : {})).json() as Obj;
        if (!j.error) return j.response;
        if (!/rate_limit/i.test(String(j.error)) || mulai() - awal > 115000) throw new Error(`${nama}: ${j.error} ${j.message}`);
        ulang++; await tunggu(2500 + Math.min(c, 6) * 1500 + Math.random() * 1500);
      }
    };
    const ditarik = new Date().toISOString();
    // laporan paling panjang 1 bulan (30 hari), jadi sesudah tanggal 15 dibagi dua
    const potong = +sampai.slice(8) > 15 ? [{ start_date: tglApi(dari), end_date: tglApi(bulan + "-15") }, { start_date: tglApi(bulan + "-16"), end_date: tglApi(sampai) }] : [{ start_date: tglApi(dari), end_date: tglApi(sampai) }];
    let hasil: Obj = {};
    if (bagian === "hari") {
      const L: Obj[] = []; for (const r of potong) { L.push(...larik(await api("get_all_cpc_ads_daily_performance", r))); await tunggu(600); }
      await simpan("mp_iklan_hari", L.map((x) => ({ platform: P, id_iklan: "TOTAL", tanggal: tglApi(String(x.date)), tayang: num(x.impression), klik: num(x.clicks), pesanan: num(x.broad_order), barang: num(x.broad_item_sold), jual: num(x.broad_gmv), jual_langsung: num(x.direct_gmv), biaya: num(x.expense), ditarik })));
      hasil = { hari: L.length, biaya: L.reduce((a, x) => a + num(x.expense), 0) };
    } else if (bagian === "kampanye") {
      const ids: string[] = [];
      for (let off = 0; off < 5000; off += 500) { const r = obj(await api("get_product_level_campaign_id_list", { ad_type: "all", offset: String(off), limit: "500" })); larik(r.campaign_list).forEach((c) => ids.push(String(c.campaign_id))); if (!r.has_next_page) break; }
      let brs = 0;
      for (let i = 0; i < ids.length; i += 100) {
        const g = ids.slice(i, i + 100).join(","), st = larik(obj(await api("get_product_level_campaign_setting_info", { info_type_list: "1,3,4", campaign_id_list: g })).campaign_list);
        await simpan("mp_iklan", st.map((c) => { const m = obj(c.common_info), d = obj(m.campaign_duration), w = (v: unknown) => (num(v) ? new Date(num(v) * 1000).toISOString() : null); return { platform: P, id_iklan: String(c.campaign_id), nama: String(m.ad_name ?? ""), jenis: "produk", status: String(m.campaign_status ?? ""), tawar: String(m.bidding_method ?? ""), tempat: String(m.campaign_placement ?? ""), anggaran: num(m.campaign_budget), target_roas: num(obj(c.auto_bidding_info).roas_target) || null, id_produk: (Array.isArray(m.item_id_list) ? m.item_id_list : []).map(String), mulai: w(d.start_time), selesai: w(d.end_time), ditarik }; }));
        for (const rt of potong) {
          const r = await api("get_product_campaign_daily_performance", { ...rt, campaign_id_list: g }), K = (Array.isArray(r) ? larik(r) : [obj(r)]).flatMap((x) => larik(x.campaign_list));
          const b = K.flatMap((c) => larik(c.metrics_list).filter((x) => num(x.impression) || num(x.expense) || num(x.broad_gmv)).map((x) => ({ platform: P, id_iklan: String(c.campaign_id), tanggal: tglApi(String(x.date)), tayang: num(x.impression), klik: num(x.clicks), pesanan: num(x.broad_order), barang: num(x.broad_order_amount), jual: num(x.broad_gmv), jual_langsung: num(x.direct_gmv), biaya: num(x.expense), ditarik })));
          await simpan("mp_iklan_hari", b); brs += b.length; await tunggu(1200);
        }
      }
      hasil = { iklan: ids.length, baris: brs };
    } else if (bagian === "gms") {
      const M: Record<string, Record<string, number>> = {}; let id = "";
      const tambah = (k: string, x: Obj) => { const o = M[k] = M[k] ?? { tayang: 0, klik: 0, pesanan: 0, barang: 0, jual: 0, jual_langsung: 0, biaya: 0 }; o.tayang += num(x.impression); o.klik += num(x.clicks); o.pesanan += num(x.broad_order); o.barang += num(x.broad_order_amount); o.jual += num(x.broad_gmv); o.jual_langsung += num(x.direct_roi) * num(x.expense); o.biaya += num(x.expense); };
      for (const rt of potong) {
        const c = obj(await api("get_gms_campaign_performance", {}, rt)); id = String(c.campaign_id ?? (id || "GMS")); tambah("TOTAL", obj(c.report));
        for (let off = 0; off < 3000; off += 100) {
          await tunggu(1500);
          const h = obj(await api("get_gms_item_performance", {}, { ...rt, offset: off, limit: 100 })), L = larik(h.result_list);
          L.forEach((x) => tambah(String(x.item_id), obj(x.report)));
          if (!h.has_next_page || !L.length) break;
        }
        await tunggu(1500);
      }
      await simpan("mp_iklan_produk", Object.keys(M).map((k) => ({ platform: P, bulan, id_iklan: id, id_produk: k, ...M[k], ditarik })));
      hasil = { id, biaya: M.TOTAL.biaya, jual: M.TOTAL.jual, produk: Object.keys(M).length - 1 };
    } else return json({ pesan: "Bagian tidak dikenal." }, 400);
    await catat(true, `${bagian} ${bulan}: ${JSON.stringify(hasil)}; ulang ${ulang}; ${Math.round((mulai() - awal) / 1000)} dtk`);
    return json({ berhasil: true, bagian, bulan, ...hasil, ulang });
  } catch (e) {
    const p = e instanceof Error ? e.message : "tidak diketahui"; await catat(false, bagian + " " + (s.get("bulan") ?? "") + ": " + p);
    return json({ berhasil: false, alasan: p });
  }
});
