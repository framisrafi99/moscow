// produk-cek: alat periksa, HANYA MEMBACA data produk, kategori & laporan iklan di 3 toko (GET ke jalur yang terdaftar saja).
//   GET ?cek=<kunci shopee>&p=shopee|tiktok|lazada&j=<jalur>&q=<param json>
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const json = (isi: unknown, status = 200) => new Response(JSON.stringify(isi), { status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });
const BOLEH: Record<string, RegExp> = {
  shopee: /^\/api\/v2\/(product\/(get_item_base_info|get_item_extra_info|get_model_list|get_attribute_tree|get_category|get_brand_list|category_recommend|get_item_limit)|logistics\/get_channel_list|shop\/get_warehouse_detail|ads\/get_(total_balance|shop_toggle_info|all_cpc_ads_daily_performance|product_campaign_daily_performance|product_level_campaign_id_list|product_level_campaign_setting_info|gms_campaign_performance|gms_item_performance)|ams\/get_(shop_performance|product_performance))$/,
  tiktok: /^\/(product\/202309\/(products\/\d+|categories\/\d+\/(attributes|rules)|categories|prerequisites)|logistics\/202309\/warehouses|authorization\/202309\/shops|analytics\/2024\d\d\/(shop|shop_products)\/performance)$/,
  lazada: /^\/(product\/item\/get|category\/attributes\/get|category\/tree\/get|product\/category\/suggestion\/get|product\/seller\/item\/limit|sponsor\/solutions\/(report\/(getReportOverview|getDiscoveryReportCampaign)|campaign\/searchCampaignList))$/,
};
async function atur(k: string) { const { data } = await db.from("mp_api_atur").select("nilai").eq("kunci", k).maybeSingle(); return data?.nilai ?? null; }
async function hmac(kunci: string, pesan: string) {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(kunci), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return [...new Uint8Array(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(pesan)))].map((b) => b.toString(16).padStart(2, "0")).join("");
}
function samaAman(a: string, b: string) { const x = new TextEncoder().encode(a), y = new TextEncoder().encode(b); if (x.length !== y.length) return false; let d = 0; for (let i = 0; i < x.length; i++) d |= x[i] ^ y[i]; return d === 0; }
Deno.serve(async (req) => {
  const s = new URL(req.url).searchParams, kunci = await atur("shopee_mulai_kunci"), p = s.get("p") ?? "", j = s.get("j") ?? "";
  if (req.method !== "GET" || !kunci || !samaAman(s.get("cek") ?? "", kunci)) return json({ pesan: "Tautan tidak berlaku." }, 403);
  if (!BOLEH[p]?.test(j)) return json({ pesan: "Jalur tidak diizinkan." }, 400);
  try {
    const q = JSON.parse(s.get("q") || "{}") as Record<string, string>;
    const { data: tk } = await db.from("mp_api_token").select("access_token, open_id, sandi_toko").eq("platform", p).eq("aktif", true).order("diperbarui", { ascending: false }).limit(1).maybeSingle();
    if (!tk) return json({ pesan: "toko belum terhubung" });
    let u: URL, h: Record<string, string> = {};
    if (p === "shopee") {
      const pid = String(await atur("shopee_partner_id")), ts = String(Math.floor(Date.now() / 1000));
      u = new URL(((await atur("shopee_host")) || "https://partner.shopeemobile.com") + j);
      const a: Record<string, string> = { ...q, partner_id: pid, timestamp: ts, sign: await hmac(Deno.env.get("SHOPEE_PARTNER_KEY")!.trim(), pid + j + ts + tk.access_token + tk.open_id), access_token: tk.access_token, shop_id: String(tk.open_id) };
      for (const k of Object.keys(a)) u.searchParams.set(k, a[k]);
    } else if (p === "tiktok") {
      const r = Deno.env.get("TIKTOK_APP_SECRET")!.trim(), a: Record<string, string> = { ...q, shop_cipher: String(tk.sandi_toko), app_key: String(await atur("tiktok_app_key")), timestamp: String(Math.floor(Date.now() / 1000)) };
      u = new URL("https://open-api.tiktokglobalshop.com" + j); for (const k of Object.keys(a)) u.searchParams.set(k, a[k]);
      u.searchParams.set("sign", await hmac(r, r + j + Object.keys(a).sort().map((k) => k + a[k]).join("") + r)); h = { "x-tts-access-token": tk.access_token, "content-type": "application/json" };
    } else {
      const a: Record<string, string> = { ...q, app_key: String(await atur("lazada_app_key")), access_token: tk.access_token, timestamp: String(Date.now()), sign_method: "sha256" };
      a.sign = (await hmac(Deno.env.get("LAZADA_APP_SECRET")!.trim(), j + Object.keys(a).sort().map((k) => k + a[k]).join(""))).toUpperCase();
      u = new URL("https://api.lazada.co.id/rest" + j); for (const k of Object.keys(a)) u.searchParams.set(k, a[k]);
    }
    return json(await (await fetch(u, { headers: h })).json());
  } catch (e) { return json({ galat: e instanceof Error ? e.message : "galat" }); }
});
