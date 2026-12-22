-- 359 (23 Des 2026): Kantor Packing - Produk & harga (tahap 1, hanya melihat). Kantor Packing menjadi tempat kerja pengganti Master Online; Master Data memantau dan jadi cadangan.
-- Tidak mengubah harga, stok, atau produk di marketplace. Yang bisa disimpan hanya padanan produk toko -> kode barang (mp_padanan), lewat konfirmasi orang.

-- Isi variasi tanpa nama pilihannya dan tanpa urutan: "Warna:Black, Varian2:30 ml" = "30ml, Black".
create or replace function public._mp_varset(v text)
returns text language sql immutable set search_path to 'public' as $$
  select coalesce(string_agg(x, '|' order by x), '') from (
    select public._mp_rapat(regexp_replace(s, '^[^:]*:', '')) x from unnest(string_to_array(coalesce(v, ''), ',')) s) z where x <> '' and x <> 'default'
$$;

create or replace function public.kp_produk_daftar()
returns json language plpgsql stable security definer set search_path to 'public' as $$
declare hasil json; lihat boolean := coalesce(public.peran_saya(), '') in ('manajemen', 'kendali_bisnis');
begin
  if not public._kp_boleh() then raise exception 'Akses ditolak.'; end if;
  with
  pr as materialized (
    select p.*, upper(regexp_replace(btrim(coalesce(p.warna, '')), '\s+', ' ', 'g')) wr from mp_api_produk p where p.status_produk in ('NORMAL', 'ACTIVATE', 'ACTIVE')),
  bar as materialized (select e from hasil_hitung h, jsonb_array_elements(h.data -> 'barang') e where h.kunci = 'stok:semua'),
  wst as (
    select kode, warna, sum(q) q from (
      select upper(e ->> 'k') kode, upper(x.key) warna, x.value::numeric q from bar, jsonb_each_text(e -> 'w' -> 'kp') x
      union all select upper(e ->> 'k'), upper(x.key), x.value::numeric from bar, jsonb_each_text(e -> 'w' -> 'gudang') x) z group by 1, 2),
  tst as (select upper(e ->> 'k') kode, coalesce((e -> 'q' ->> 'kp')::numeric, 0) + coalesce((e -> 'q' ->> 'gudang')::numeric, 0) q from bar),
  bo as materialized (select distinct on (upper(btrim(kode))) upper(btrim(kode)) kode, nama_barang, kategori, id from barang_order where btrim(coalesce(kode, '')) <> '' order by upper(btrim(kode)), id),
  hp as materialized (select bo.kode, coalesce(nullif(public._mde_hpp_kini(bo.kode), 0), (select a.hpp from hpp_acuan a where a.kode = bo.kode)) hpp from bo where lihat),
  g as (
    select kode, wr, json_agg(json_build_object('p', platform, 'id', id_sku, 'n', nama, 'v', variasi, 'h', harga, 's', stok_platform) order by platform, harga) l
      from pr where cara_padan = 'padanan' and kode is not null group by 1, 2),
  km as materialized (select _mp_rapat(nama_produk) n, _mp_varset(variasi) v, upper(kode) || '|' || upper(btrim(coalesce(warna, ''))) kw
                        from mp_padanan where coalesce(status, '') <> 'Diabaikan' and coalesce(kode, '') <> '' group by 1, 2, 3),
  bl as materialized (select id_sku, platform, nama, variasi, harga, stok_platform, sku_penjual, kode, cara_padan, _mp_rapat(nama) n, _mp_varset(variasi) v from pr where cara_padan is distinct from 'padanan'),
  sr as (
    select id_sku, platform, array_agg(distinct kw) kw from (
      select bl.id_sku, bl.platform, km.kw from bl join km on km.v = bl.v and (km.n = bl.n or (length(km.n) >= 12 and length(bl.n) >= 12 and (strpos(bl.n, km.n) > 0 or strpos(km.n, bl.n) > 0)))
      union all select id_sku, platform, kode || '|' from bl where cara_padan = 'sku_penjual' and kode is not null) z group by 1, 2)
  select json_build_object(
    'hpp', lihat,
    'ditarik', (select json_object_agg(platform, t) from (select platform, max(ditarik) t from mp_api_produk group by 1) z),
    'stok', (select data ->> 'diperbarui' from hasil_hitung where kunci = 'stok:semua'),
    'baris', (select coalesce(json_agg(json_build_object('k', g.kode, 'w', g.wr, 'n', bo.nama_barang, 'kat', bo.kategori, 'hpp', round(hp.hpp),
                'stok', case when g.wr <> '' then coalesce(wst.q, 0) else tst.q end, 'l', g.l) order by bo.id nulls last, g.wr), '[]')
                from g left join bo on bo.kode = g.kode left join hp on hp.kode = g.kode left join wst on wst.kode = g.kode and wst.warna = g.wr left join tst on tst.kode = g.kode),
    'barang', (select coalesce(json_agg(json_build_object('k', kode, 'n', nama_barang, 'w', (select coalesce(json_agg(distinct c.warna) filter (where c.warna <> ''), '[]') from barang_barcode c where c.kode = bo.kode)) order by id), '[]') from bo),
    'belum', (select coalesce(json_agg(json_build_object('p', bl.platform, 'id', bl.id_sku, 'n', bl.nama, 'v', bl.variasi, 'h', bl.harga, 's', bl.stok_platform, 'sku', bl.sku_penjual,
                'saran', case when array_length(sr.kw, 1) = 1 then json_build_object('k', split_part(sr.kw[1], '|', 1), 'w', split_part(sr.kw[1], '|', 2)) end) order by bl.platform, bl.nama, bl.variasi), '[]')
                from bl left join sr on sr.id_sku = bl.id_sku and sr.platform = bl.platform)
  ) into hasil;
  return hasil;
end $$;
revoke all on function public.kp_produk_daftar() from public, anon;
grant execute on function public.kp_produk_daftar() to authenticated;

-- Simpan padanan yang sudah dikonfirmasi orang. p_pasang: [{p, id, k, w}]. Aman diulang: padanan yang sama tidak dibuat dua kali.
create or replace function public.kp_produk_pasang(p_pasang jsonb)
returns json language plpgsql security definer set search_path to 'public' as $$
declare e jsonb; r mp_api_produk; siapa text; kd text; wn text; n int := 0; t text; pf text[] := '{}';
begin
  if not public._kp_boleh() then raise exception 'Akses ditolak.'; end if;
  if jsonb_typeof(p_pasang) <> 'array' or jsonb_array_length(p_pasang) not between 1 and 300 then raise exception 'Pilih produk dulu.'; end if;
  perform pg_advisory_xact_lock(hashtext('kp_produk_pasang'));
  siapa := coalesce((select nama from pengguna where aktif and email = lower(coalesce(auth.jwt() ->> 'email', '')) limit 1), auth.jwt() ->> 'email');
  for e in select * from jsonb_array_elements(p_pasang) loop
    kd := upper(btrim(coalesce(e ->> 'k', ''))); wn := upper(regexp_replace(btrim(coalesce(e ->> 'w', '')), '\s+', ' ', 'g'));
    select * into r from mp_api_produk where platform = e ->> 'p' and id_sku = e ->> 'id';
    if not found then raise exception 'Produk tidak ditemukan.'; end if;
    if not exists (select 1 from barang_barcode where kode = kd and upper(warna) = wn) then
      raise exception '% belum lengkap: kode atau warnanya tidak ada di daftar barang.', btrim(kd || ' ' || wn); end if;
    if r.cara_padan = 'padanan' then continue; end if;
    insert into mp_padanan (nama_produk, variasi, kode, warna, status, diubah_oleh, waktu)
    select r.nama, r.variasi, kd, nullif(wn, ''), 'Dikonfirmasi', left(siapa || ' (Kantor Packing)', 120), now()
     where not exists (select 1 from mp_padanan m where lower(_mp_t(m.nama_produk, 250)) = lower(_mp_t(r.nama, 250)) and lower(_mp_t(m.variasi, 120)) = lower(_mp_t(r.variasi, 120)) and upper(m.kode) = kd and upper(coalesce(m.warna, '')) = wn);
    n := n + 1; if not r.platform = any (pf) then pf := pf || r.platform; end if;
  end loop;
  foreach t in array pf loop perform public.mp_api_padankan(t); end loop;
  return json_build_object('ok', true, 'jumlah', n);
end $$;
revoke all on function public.kp_produk_pasang(jsonb) from public, anon;
grant execute on function public.kp_produk_pasang(jsonb) to authenticated;

create or replace function public.mp_api_tarik_produk_lazada()
returns bigint language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare k text;
begin
  select nilai into k from public.mp_api_atur where kunci = 'lazada_mulai_kunci';
  if k is null then return null; end if;
  return net.http_get(url := 'https://ufhuvwfudblbyrwzugaa.supabase.co/functions/v1/lazada-produk?produk=' || k, timeout_milliseconds := 120000);
end $$;
revoke all on function public.mp_api_tarik_produk_lazada() from public, anon, authenticated;
select cron.schedule('mp-api-tarik-produk-lazada', '27 20 * * *', 'select public.mp_api_tarik_produk_lazada()');

-- Betulkan HPP kini: catatan 'Barang baru' berisi dua angka ("Harga Rp 52.500, HPP Rp 35.268") sehingga R59 selalu galat (dipakai juga gudang_terima_po dan mde_simpan).
create or replace function public._mde_hpp_kini(p_k text)
returns numeric language sql stable security definer set search_path to 'public' as $$
  with pot as (
    select (select (b ->> 'hpp')::numeric from jsonb_array_elements(data -> 'barang') b where b ->> 'k' = p_k limit 1) v, dibuat from hasil_hitung where kunci = 'md:barang'
  ), lg as (
    select case when btrim(coalesce(jenis, '')) = 'Barang baru' then nullif(replace(substring(baru from 'HPP\s*(?:Rp)?\s*([\d.]+)'), '.', ''), '')::numeric
                else nullif(regexp_replace(coalesce(baru, ''), '[^\d.]', '', 'g'), '')::numeric end v, coalesce(waktu, dibuat) w
      from md_ubah_log where upper(btrim(coalesce(kode, ''))) = p_k and btrim(coalesce(jenis, '')) in ('HPP', 'Barang baru')
     order by coalesce(waktu, dibuat) desc, (btrim(coalesce(jenis, '')) = 'HPP') desc limit 1
  )
  select coalesce(case when (select w from lg) > coalesce((select dibuat from pot), '-infinity'::timestamptz) then (select v from lg) end,
                  (select v from pot), 0);
$$;
