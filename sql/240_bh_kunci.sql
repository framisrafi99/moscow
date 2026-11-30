-- 30 Nov 2026 (SQL 240): kunci invoice bagi hasil consignment (Medan, Sidoarjo, Renon).
-- Saat dikunci, semua bahan hitungan bulan itu (penjualan, retur, biaya, harga dasar, dana cair, tunai, titipan, harga jual) disimpan.
-- toko_bahan_bagi_hasil lalu mengembalikan salinan itu (setoran tetap langsung), jadi invoice, Master Data, dan accounting
-- menampilkan angka yang sama persis dengan saat dikunci, walau harga dasar diubah kemudian.
-- Penjualan / retur / biaya / titipan bulan yang dikunci juga tidak bisa ditambah, diubah, atau dihapus sampai kunci dibuka.

create table if not exists public.bh_kunci (
  toko text not null, bulan text not null, bahan jsonb not null, setoran numeric, aktif boolean not null default true,
  oleh text, waktu timestamptz not null default now(), primary key (toko, bulan)
);
create table if not exists public.bh_kunci_log (
  id bigserial primary key, toko text not null, bulan text not null, aksi text not null, alasan text, setoran numeric,
  oleh text, waktu timestamptz not null default now()
);
alter table public.bh_kunci enable row level security;
alter table public.bh_kunci_log enable row level security;

alter function public.toko_bahan_bagi_hasil(text, text) rename to _tbbh_live;

create or replace function public.toko_bahan_bagi_hasil(p_toko text, p_bulan text) returns json
language plpgsql stable security definer set search_path to 'public' as $$
declare live jsonb; k record;
begin
  live := public._tbbh_live(p_toko, p_bulan)::jsonb;
  if coalesce((live ->> 'ok')::boolean, false) is not true then return live::json; end if;
  select * into k from bh_kunci where toko = p_toko and bulan = p_bulan and aktif;
  if k.toko is null then return live::json; end if;
  return (k.bahan || jsonb_build_object('setor', live -> 'setor',
    'kunci', jsonb_build_object('waktu', to_char(k.waktu at time zone 'Asia/Makassar', 'DD/MM/YYYY HH24:MI'), 'oleh', k.oleh, 'setoran', k.setoran)))::json;
end $$;
revoke all on function public.toko_bahan_bagi_hasil(text, text) from public, anon;
grant execute on function public.toko_bahan_bagi_hasil(text, text) to authenticated, service_role;

create or replace function public.bh_kunci_atur(p_toko text, p_bulan text, p_aksi text, p_alasan text, p_setoran numeric) returns json
language plpgsql security definer set search_path to 'public' as $$
declare live jsonb; v_oleh text; nm text; ada record;
begin
  if coalesce((select public.peran_saya()), '') not in ('manajemen', 'kendali_bisnis') then return json_build_object('ok', false, 'pesan', 'Khusus manajemen Moscow Supplies.'); end if;
  if p_toko not in ('Consignment Medan', 'Consignment Sidoarjo', 'Consignment Renon') then return json_build_object('ok', false, 'pesan', 'Toko tidak dikenal.'); end if;
  if coalesce(p_bulan, '') !~ '^\d{4}-(0[1-9]|1[0-2])$' or p_bulan > to_char(now() at time zone 'Asia/Makassar', 'YYYY-MM') then return json_build_object('ok', false, 'pesan', 'Bulan tidak valid.'); end if;
  v_oleh := case when public.peran_saya() = 'kendali_bisnis' then 'Mike' else 'manajemen Moscow Supplies' end;
  nm := replace(p_toko, 'Consignment ', '') || ' ' || p_bulan;
  perform pg_advisory_xact_lock(hashtext('bh_kunci|' || p_toko || '|' || p_bulan));
  select * into ada from bh_kunci where toko = p_toko and bulan = p_bulan;
  if p_aksi = 'kunci' then
    if ada.aktif then return json_build_object('ok', false, 'pesan', 'Bagi hasil ' || nm || ' sudah dikunci.'); end if;
    live := public._tbbh_live(p_toko, p_bulan)::jsonb;
    if coalesce((live ->> 'ok')::boolean, false) is not true then return json_build_object('ok', false, 'pesan', coalesce(live ->> 'pesan', 'Data tidak bisa dibaca.')); end if;
    insert into bh_kunci (toko, bulan, bahan, setoran, aktif, oleh, waktu) values (p_toko, p_bulan, live - 'setor', p_setoran, true, v_oleh, now())
    on conflict (toko, bulan) do update set bahan = excluded.bahan, setoran = excluded.setoran, aktif = true, oleh = excluded.oleh, waktu = excluded.waktu;
    insert into bh_kunci_log (toko, bulan, aksi, alasan, setoran, oleh) values (p_toko, p_bulan, 'kunci', nullif(btrim(coalesce(p_alasan, '')), ''), p_setoran, v_oleh);
    return json_build_object('ok', true, 'pesan', 'Bagi hasil ' || nm || ' dikunci. Angka invoice tidak akan berubah lagi, dan laporan penjualan bulan itu tidak bisa diubah sampai kunci dibuka.');
  elsif p_aksi = 'buka' then
    if not coalesce(ada.aktif, false) then return json_build_object('ok', false, 'pesan', 'Bagi hasil ' || nm || ' belum dikunci.'); end if;
    if length(btrim(coalesce(p_alasan, ''))) < 3 then return json_build_object('ok', false, 'pesan', 'Tulis alasan membuka kunci.'); end if;
    update bh_kunci set aktif = false where toko = p_toko and bulan = p_bulan;
    insert into bh_kunci_log (toko, bulan, aksi, alasan, oleh) values (p_toko, p_bulan, 'buka', left(btrim(p_alasan), 300), v_oleh);
    return json_build_object('ok', true, 'pesan', 'Kunci bagi hasil ' || nm || ' dibuka. Angka kembali dihitung dari data terbaru.');
  end if;
  return json_build_object('ok', false, 'pesan', 'Aksi tidak dikenal.');
end $$;
revoke all on function public.bh_kunci_atur(text, text, text, text, numeric) from public, anon;
grant execute on function public.bh_kunci_atur(text, text, text, text, numeric) to authenticated;

-- Penjaga: penjualan, retur, biaya, dan titipan di bulan yang dikunci tidak bisa ditambah / diubah / dihapus.
create or replace function public._bh_jaga() returns trigger
language plpgsql security definer set search_path to 'public' as $$
declare r jsonb; t text; b text;
begin
  if tg_op = 'UPDATE' and (to_jsonb(new) - array['id', 'baris_sheet', 'sidik', 'dibuat']) = (to_jsonb(old) - array['id', 'baris_sheet', 'sidik', 'dibuat']) then return new; end if;
  foreach r in array (case tg_op when 'INSERT' then array[to_jsonb(new)] when 'DELETE' then array[to_jsonb(old)] else array[to_jsonb(old), to_jsonb(new)] end) loop
    t := left(regexp_replace(trim(coalesce(r ->> 'toko', '')), '\s+', ' ', 'g'), 80);
    b := left(coalesce(r ->> 'tanggal', ''), 7);
    if exists (select 1 from bh_kunci k where k.toko = t and k.bulan = b and k.aktif) then
      raise exception 'Laporan % bulan % sudah dikunci karena bagi hasilnya sudah disetor. Minta manajemen Moscow Supplies membuka kunci kalau ada yang perlu dikoreksi.', t, b;
    end if;
  end loop;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
create trigger bh_jaga before insert or update or delete on public.toko_jual_log for each row execute function public._bh_jaga();
create trigger bh_jaga before insert or update or delete on public.toko_retur_log for each row execute function public._bh_jaga();
create trigger bh_jaga before insert or update or delete on public.toko_biaya_log for each row execute function public._bh_jaga();
create trigger bh_jaga before insert or update or delete on public.ttp_log for each row execute function public._bh_jaga();
