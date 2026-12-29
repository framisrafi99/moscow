// shopee-jemput: BACA kode jemput dan nomor resi terbaru paket instan Shopee (get_tracking_number + get_order_detail). Tidak mengubah apa pun di Shopee.
//   GET ?jemput=<kunci>&simpan=1     paket instan yang menunggu kurir (rpc _mp_instan_perlu) -> mp_api_pesanan_kirim (jadwal tiap 2 menit, sql/403)
//   GET ?jemput=<kunci>&no=a,b,c     hanya melihat, tidak menyimpan (paling banyak 20 pesanan)
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const json = (x: unknown, status = 200) => new Response(JSON.stringify(x), { status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });
async function atur(k: string): Promise<string> { const { data } = await db.from("mp_api_atur").select("nilai").eq("kunci", k).maybeSingle(); return data?.nilai ?? ""; }
async function catat(rincian: string) { try { await db.from("mp_api_log").insert({ platform: "shopee", kejadian: "baca_jemput", berhasil: false, rincian: rincian.slice(0, 500) }); } catch (_) { /* abaikan */ } }
function samaAman(a: string, b: string): boolean {
  const x = new TextEncoder().encode(a), y = new TextEncoder().encode(b);
  if (x.length !== y.length) return false;
  let beda = 0; for (let i = 0; i < x.length; i++) beda |= x[i] ^ y[i];
  return beda === 0;
}
async function hmacHex(kunci: string, pesan: string): Promise<string> {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(kunci), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return [...new Uint8Array(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(pesan)))].map((b) => b.toString(16).padStart(2, "0")).join("");
}
Deno.serve(async (req: Request) => {
  if (req.method !== "GET") return json({ pesan: "Metode tidak didukung." }, 405);
  try {
    const q = new URL(req.url).searchParams, kunci = await atur("shopee_mulai_kunci");
    if (!kunci || !samaAman(q.get("jemput") ?? "", kunci)) return json({ pesan: "Tautan tidak berlaku." }, 403);
    const simpan = q.get("simpan") === "1";
    let no: string[];
    if (simpan) {
      const { data, error } = await db.rpc("_mp_instan_perlu");
      if (error) throw new Error("daftar: " + error.message);
      no = ((data ?? []) as { no_pesanan: string }[]).map((x) => x.no_pesanan);
    } else no = (q.get("no") ?? "").split(",").filter((x) => /^[A-Z0-9]{8,20}$/.test(x)).slice(0, 20);
    if (!no.length) return json({ hasil: [] });
    const pid = await atur("shopee_partner_id"), pk = Deno.env.get("SHOPEE_PARTNER_KEY")?.trim() ?? "", host = (await atur("shopee_host")) || "https://partner.shopeemobile.com";
    const { data: t } = await db.from("mp_api_token").select("open_id, access_token").eq("platform", "shopee").eq("aktif", true).order("diperbarui", { ascending: false }).limit(1).maybeSingle();
    if (!pid || !pk || !t?.access_token) return json({ pesan: "Shopee belum siap." }, 503);
    // deno-lint-ignore no-explicit-any
    const baca = async (jalur: string, param: Record<string, string>): Promise<any> => {
      const ts = String(Math.floor(Date.now() / 1000)), u = new URL(host + jalur);
      const p: Record<string, string> = { partner_id: pid, timestamp: ts, sign: await hmacHex(pk, pid + jalur + ts + t.access_token + t.open_id), access_token: String(t.access_token), shop_id: String(t.open_id), ...param };
      for (const k of Object.keys(p)) u.searchParams.set(k, p[k]);
      try { return await (await fetch(u)).json(); } catch (_) { return { error: "tidak bisa menghubungi Shopee" }; }
    };
    const d = await baca("/api/v2/order/get_order_detail", { order_sn_list: no.join(","), response_optional_fields: "shipping_carrier" });
    const detail: Record<string, { order_status?: string; shipping_carrier?: string }> = {};
    for (const o of d.response?.order_list ?? []) detail[String(o.order_sn)] = o;
    const hasil: Record<string, unknown>[] = []; let ganti = 0, gagal = 0, alasan = String(d.error || "");
    for (let i = 0; i < no.length; i += 5) {
      await Promise.all(no.slice(i, i + 5).map(async (sn) => {
        const a = await baca("/api/v2/logistics/get_tracking_number", { order_sn: sn }), r = a.response ?? {}, o = detail[sn] ?? {};
        const resi = String(r.tracking_number ?? "").trim().toUpperCase().slice(0, 60), kode = String(r.pickup_code ?? "").trim().toUpperCase().slice(0, 20);
        if (a.error) { gagal++; alasan = alasan || String(a.error); }
        hasil.push({ no: sn, status: o.order_status ?? null, kurir: o.shipping_carrier ?? null, kode_jemput: kode || null, resi_akhir: resi.slice(-5), galat: a.error || null });
        if (!simpan || a.error || !o.order_status) return;
        // Resi kosong tidak menghapus resi lama; kode mengikuti Shopee apa adanya supaya kode basi tidak tampil.
        const isi: Record<string, unknown> = { kode_jemput: kode || null, jemput_status: o.order_status, jemput_dicek: new Date().toISOString() };
        if (resi) isi.resi = resi;
        const { error } = await db.from("mp_api_pesanan_kirim").update(isi).eq("platform", "shopee").eq("no_pesanan", sn);
        if (error) { gagal++; alasan = alasan || error.message; } else ganti++;
      }));
    }
    if (simpan && (gagal || d.error)) await catat(`dicek ${no.length}; tersimpan ${ganti}; gagal ${gagal} (${alasan})`);
    return json({ hasil });
  } catch (e) { await catat(e instanceof Error ? e.message : "tidak diketahui"); return json({ pesan: "Terjadi gangguan." }, 500); }
});
