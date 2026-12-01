-- 1 Des 2026 (SQL 254): hitung stok toko wajib setiap minggu.
-- * toko_hitung_status(p_toko): tanggal hitung stok terakhir (untuk pengingat di aplikasi toko).
-- * Senin 07.35 WITA: pesan Telegram ke manajemen berisi toko yang belum hitung stok > 7 hari.

create or replace function public.toko_hitung_status(p_toko text) returns json
language plpgsql stable security definer set search_path to 'public' as $$
declare t timestamptz;
begin
  if public.peran_saya() not in ('toko', 'manajemen') then return json_build_object('ok', false); end if;
  select max(dibuat) into t from toko_hitung_log where toko = p_toko;
  return json_build_object('ok', true, 'terakhir', to_char(t at time zone 'Asia/Makassar', 'YYYY-MM-DD'),
    'hari', case when t is null then null else ((now() at time zone 'Asia/Makassar')::date - (t at time zone 'Asia/Makassar')::date) end);
end $$;
revoke all on function public.toko_hitung_status(text) from public, anon;
grant execute on function public.toko_hitung_status(text) to authenticated;

create or replace function public.toko_hitung_pengingat() returns text
language plpgsql security definer set search_path to 'public' as $$
declare baris text;
begin
  select string_agg('• ' || public._tg_esc(t.toko) || ': ' || coalesce('terakhir ' || to_char(h.t at time zone 'Asia/Makassar', 'DD/MM') || ' (' || ((now() at time zone 'Asia/Makassar')::date - (h.t at time zone 'Asia/Makassar')::date) || ' hari lalu)', 'belum pernah'), E'\n' order by t.toko)
    into baris
  from (values ('Consignment Medan'), ('Consignment Sidoarjo'), ('Consignment Renon'), ('Toko Offline')) t(toko)
  left join lateral (select max(dibuat) t from toko_hitung_log x where x.toko = t.toko) h on true
  where h.t is null or h.t < now() - interval '7 days';
  if baris is null then return 'lewat: semua toko sudah hitung stok minggu ini'; end if;
  perform public._gm_pribadi('📦 <b>Hitung stok mingguan</b>' || E'\n' || 'Toko yang belum hitung stok lebih dari 7 hari:' || E'\n' || baris || E'\n\n' ||
    'Minta staf toko membuka menu Hitung stok. Selisihnya otomatis jadi pengajuan penyesuaian untuk di-ACC.');
  return 'terkirim';
end $$;
revoke all on function public.toko_hitung_pengingat() from public, anon, authenticated;

select cron.schedule('toko-hitung-pengingat', '35 23 * * 0', $c$ select public.toko_hitung_pengingat() $c$);   -- Senin 07.35 WITA
