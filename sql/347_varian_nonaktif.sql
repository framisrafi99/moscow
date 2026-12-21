-- 347 (21 Des 2026): varian warna bisa dinonaktifkan tanpa dihapus, dan tab "Ubah varian produk" untuk Gudang Utama.
--
-- Aturan:
--   * barang_order.varian_warna tetap berisi SEMUA warna (aktif + nonaktif). Semua hitungan stok, penjualan, hitung stok toko,
--     retur, kasir, dan kirim barang tidak berubah, jadi sisa stok warna nonaktif tetap bisa dijual dan dihitung sampai habis.
--   * barang_order.varian_nonaktif berisi warna yang sudah tidak diproduksi / tidak dipesan lagi (dipisah koma).
--   * Warna nonaktif disembunyikan dari halaman order toko & reseller, tidak diusulkan di restok toko, dan ditolak di
--     laporan produksi serta simpan order (dengan pesan yang jelas).
--   * Perubahan lewat produk_varian_ubah (gudang / manajemen), tercatat di barang_varian_log, aman dari klik ganda (token).

alter table public.barang_order add column if not exists varian_nonaktif text;

create table if not exists public.barang_varian_log (
  id bigserial primary key,
  waktu timestamptz not null default now(),
  kode text not null,
  aksi text not null,
  warna text not null,
  alasan text,
  oleh text,
  token text
);
alter table public.barang_varian_log enable row level security;
create unique index if not exists barang_varian_log_token on public.barang_varian_log (token, kode) where token is not null;

-- pecah daftar warna "A, b-c ,A" -> {A, B C} (huruf besar, tanda - jadi spasi, tanpa kosong / LAINNYA, urutan pertama dipertahankan)
create or replace function public._varian_pecah(p text)
returns text[] language sql immutable set search_path to 'public' as $$
  select coalesce(array_agg(w order by o), '{}') from (
    select w, min(o) o from (
      select upper(btrim(regexp_replace(replace(v, '-', ' '), '\s+', ' ', 'g'))) w, o
        from unnest(string_to_array(coalesce(p, ''), ',')) with ordinality t(v, o)) z
     where w not in ('', 'LAINNYA') group by w) y;
$$;

create or replace function public._varian_nonaktif(p_kode text)
returns text[] language sql stable security definer set search_path to 'public' as $$
  select coalesce((select public._varian_pecah(b.varian_nonaktif) from public.barang_order b
                    where upper(btrim(b.kode)) = upper(btrim(coalesce(p_kode, ''))) and position('-' in btrim(b.kode)) = 0
                    order by b.baris_sheet nulls last, b.id limit 1), '{}');
$$;

-- daftar barang untuk halaman order (toko & reseller): warna nonaktif tidak ditawarkan lagi
create or replace function public._barang_order_daftar()
returns json language sql stable security definer set search_path to 'public' as $function$
  with b as (
    select distinct on (upper(btrim(kode))) upper(btrim(kode)) kode, btrim(coalesce(nama_barang, '')) nama,
           case when harga_jual is null or harga_jual < 0 then 0 else harga_jual end harga,
           coalesce(nullif(btrim(kategori), ''), 'Lainnya') kat, varian_warna, varian_nonaktif, baris_sheet, id
      from barang_order
     where btrim(coalesce(kode, '')) <> '' and position('-' in btrim(kode)) = 0
     order by upper(btrim(kode)), baris_sheet nulls last, id
  )
  select coalesce(json_agg(json_build_object('kode', b.kode, 'nama', b.nama, 'harga', b.harga, 'kat', b.kat,
           'w', coalesce((select json_agg(w order by o) from unnest(public._varian_pecah(b.varian_warna)) with ordinality t(w, o)
                           where not (w = any (public._varian_pecah(b.varian_nonaktif)))), '[]'::json))
         order by b.baris_sheet nulls last, b.id), '[]'::json)
    from b
$function$;

-- tambalan kecil di fungsi lama (teks harus cocok persis, kalau tidak migrasi gagal dan tidak ada yang berubah)
do $do$
declare d text; baru text;
begin
  -- restok toko: warna nonaktif tidak diusulkan
  d := pg_get_functiondef('public.toko_restok_info(text)'::regprocedure);
  if position('_varian_nonaktif' in d) = 0 then
    baru := replace(d, '     where coalesce(cardinality(u.ws), 0) > 0',
                       '     where coalesce(cardinality(u.ws), 0) > 0 and not (public._rapi_warna(x.w) = any (public._varian_nonaktif(u.k)))');
    if baru = d then raise exception 'tambalan toko_restok_info tidak cocok'; end if;
    execute baru;
  end if;

  -- laporan produksi: warna nonaktif ditolak
  d := pg_get_functiondef('public._produksi_simpan_laporan_inti(text,text,text,text,jsonb,text)'::regprocedure);
  if position('_varian_nonaktif' in d) = 0 then
    baru := replace(d, $a$      elsif not (wr = any (wl)) then return json_build_object('ok', false, 'pesan', 'Warna ' || wr || ' tidak ada di daftar ' || nm || '.');$a$,
                       $a$      elsif not (wr = any (wl)) then return json_build_object('ok', false, 'pesan', 'Warna ' || wr || ' tidak ada di daftar ' || nm || '.');
      elsif wr = any (public._varian_nonaktif(kd)) then return json_build_object('ok', false, 'pesan', 'Warna ' || wr || ' untuk ' || nm || ' sudah dinonaktifkan Gudang Utama, jadi tidak diproduksi lagi. Kalau memang masih dibuat, minta Gudang Utama mengaktifkannya lagi.');$a$);
    if baru = d then raise exception 'tambalan _produksi_simpan_laporan_inti tidak cocok'; end if;
    execute baru;
  end if;

  -- simpan order toko & order reseller: warna nonaktif ditolak
  for d in select pg_get_functiondef(x::regprocedure) from unnest(array['public.toko_simpan_order(text,text,text,text,jsonb,text)', 'public.order_kunci_simpan(text,text,text,text,jsonb,text)']) x loop
    if position('_varian_nonaktif' in d) = 0 then
      baru := replace(d, '(w is not null and not (w = any (b.warna)))', '(w is not null and (not (w = any (b.warna)) or w = any (public._varian_nonaktif(b.kode))))');
      if baru = d then raise exception 'tambalan simpan order tidak cocok'; end if;
      execute baru;
    end if;
  end loop;
  -- daftar produk Gudang Utama: tampilkan juga warna nonaktif
  d := pg_get_functiondef('public.produk_daftar_gu()'::regprocedure);
  if position('varian_nonaktif' in d) = 0 then
    baru := replace(d, $a$'w', coalesce(b.varian_warna, ''),$a$, $a$'w', coalesce(b.varian_warna, ''), 'wn', coalesce(b.varian_nonaktif, ''),$a$);
    if baru = d then raise exception 'tambalan produk_daftar_gu tidak cocok'; end if;
    execute baru;
  end if;
end $do$;

-- daftar untuk tab "Ubah varian produk": hanya produk yang punya varian warna
create or replace function public.produk_varian_daftar()
returns jsonb language plpgsql stable security definer set search_path to 'public' as $function$
declare gd jsonb;
begin
  if not public._boleh_peran(array['gudang', 'manajemen']) then return jsonb_build_object('ok', false, 'pesan', 'Akses ditolak.'); end if;
  gd := public._gd_stok();
  return jsonb_build_object('ok', true,
    'produk', coalesce((select jsonb_agg(jsonb_build_object('k', b.k, 'n', b.n, 'kat', b.kat,
                 'a', to_jsonb(array(select w from unnest(b.semua) w where not (w = any (b.non)))),
                 'x', to_jsonb(array(select w from unnest(b.semua) w where w = any (b.non))),
                 's', (select coalesce(jsonb_object_agg(w, (gd ->> (b.k || '|' || w))::numeric), '{}'::jsonb) from unnest(b.semua) w where gd ? (b.k || '|' || w)))
               order by b.kat, length(b.k), b.k)
      from (select distinct on (upper(btrim(kode))) upper(btrim(kode)) k, btrim(coalesce(nama_barang, '')) n,
                   coalesce(nullif(btrim(kategori), ''), 'Lainnya') kat, public._varian_pecah(varian_warna) semua, public._varian_pecah(varian_nonaktif) non
              from barang_order where btrim(coalesce(kode, '')) <> '' and position('-' in btrim(kode)) = 0
             order by upper(btrim(kode)), baris_sheet nulls last, id) b
     where cardinality(b.semua) > 0), '[]'::jsonb),
    'log', coalesce((select jsonb_agg(jsonb_build_object('t', to_char(l.waktu at time zone 'Asia/Makassar', 'DD/MM/YY HH24:MI'), 'k', l.kode, 'a', l.aksi, 'w', l.warna, 'al', l.alasan, 'o', l.oleh) order by l.id desc)
      from (select * from public.barang_varian_log order by id desc limit 40) l), '[]'::jsonb));
end $function$;

-- ubah varian beberapa produk sekaligus: tambah warna baru, nonaktifkan, atau aktifkan lagi
create or replace function public.produk_varian_ubah(p_kode text[], p_aksi text, p_warna text, p_alasan text, p_staf text, p_token text)
returns jsonb language plpgsql security definer set search_path to 'public' as $function$
declare
  aksi text := lower(btrim(coalesce(p_aksi, '')));
  w text := upper(btrim(regexp_replace(replace(coalesce(p_warna, ''), '-', ' '), '\s+', ' ', 'g')));
  al text := left(btrim(regexp_replace(coalesce(p_alasan, ''), '\s+', ' ', 'g')), 200);
  staf text := left(btrim(regexp_replace(coalesce(p_staf, ''), '\s+', ' ', 'g')), 40);
  tok text := nullif(left(btrim(coalesce(p_token, '')), 60), '');
  kodes text[]; kd text; r record; semua text[]; non text[]; aktif text[];
  ubah text[] := '{}'; lewati text[] := '{}'; mirip text;
begin
  if not public._boleh_peran(array['gudang', 'manajemen']) then return jsonb_build_object('ok', false, 'pesan', 'Akses ditolak.'); end if;
  if aksi not in ('tambah', 'nonaktif', 'aktif') then return jsonb_build_object('ok', false, 'pesan', 'Pilih yang mau dilakukan.'); end if;
  select coalesce(array_agg(distinct upper(btrim(x))), '{}') into kodes from unnest(coalesce(p_kode, '{}')) x where btrim(coalesce(x, '')) <> '';
  if cardinality(kodes) = 0 then return jsonb_build_object('ok', false, 'pesan', 'Centang produknya dulu.'); end if;
  if cardinality(kodes) > 30 then return jsonb_build_object('ok', false, 'pesan', 'Maksimal 30 produk sekali simpan.'); end if;
  if w = '' or w = 'LAINNYA' then return jsonb_build_object('ok', false, 'pesan', 'Tulis nama warnanya.'); end if;
  if length(w) > 40 or w !~ '^[A-Z0-9 ]+$' then return jsonb_build_object('ok', false, 'pesan', 'Nama warna hanya boleh huruf, angka, dan spasi (maks 40 huruf).'); end if;
  if length(al) < 5 then return jsonb_build_object('ok', false, 'pesan', 'Tulis alasannya (minimal 5 huruf).'); end if;
  if length(staf) < 2 then return jsonb_build_object('ok', false, 'pesan', 'Isi nama staf.'); end if;

  perform pg_advisory_xact_lock(hashtext('barang_order|varian'));
  if tok is not null and exists (select 1 from public.barang_varian_log where token = tok) then
    return jsonb_build_object('ok', true, 'pesan', 'Perubahan ini sudah tersimpan sebelumnya.');
  end if;

  foreach kd in array kodes loop
    select b.id, b.baris_sheet bs, b.nama_barang nm, b.varian_warna vw, b.varian_nonaktif vn into r
      from public.barang_order b where upper(btrim(b.kode)) = kd and position('-' in btrim(b.kode)) = 0
     order by b.baris_sheet nulls last, b.id limit 1;
    if r.id is null then lewati := lewati || (kd || ': kode tidak ditemukan'); continue; end if;
    semua := public._varian_pecah(r.vw); non := public._varian_pecah(r.vn);
    aktif := array(select x from unnest(semua) x where not (x = any (non)));
    if cardinality(semua) = 0 then lewati := lewati || (kd || ': produk ini tidak punya varian warna'); continue; end if;

    if aksi = 'tambah' then
      if w = any (aktif) then lewati := lewati || (kd || ': ' || w || ' sudah ada'); continue; end if;
      if w = any (non) then lewati := lewati || (kd || ': ' || w || ' ada tapi nonaktif, pakai "Aktifkan lagi"'); continue; end if;
      if r.bs is not null then perform public._ubah_catat('barang_order', r.id, array['varian_warna']); end if;
      update public.barang_order set varian_warna = array_to_string(array(select x from unnest(semua || w) x order by x), ', ') where id = r.id;
    elsif aksi = 'nonaktif' then
      if w = any (non) then lewati := lewati || (kd || ': ' || w || ' sudah nonaktif'); continue; end if;
      if not (w = any (semua)) then lewati := lewati || (kd || ': tidak punya warna ' || w); continue; end if;
      if cardinality(aktif) <= 1 then lewati := lewati || (kd || ': harus tersisa minimal 1 warna aktif'); continue; end if;
      update public.barang_order set varian_nonaktif = array_to_string(array(select x from unnest(non || w) x order by x), ', ') where id = r.id;
    else
      if not (w = any (non)) then lewati := lewati || (kd || ': ' || w || ' tidak sedang nonaktif'); continue; end if;
      update public.barang_order set varian_nonaktif = nullif(array_to_string(array(select x from unnest(non) x where x <> w order by x), ', '), '') where id = r.id;
    end if;
    insert into public.barang_varian_log (kode, aksi, warna, alasan, oleh, token) values (kd, aksi, w, al, staf, tok);
    ubah := ubah || kd;
  end loop;

  if cardinality(ubah) = 0 then
    return jsonb_build_object('ok', false, 'pesan', 'Tidak ada yang berubah. ' || array_to_string(lewati, '; ') || '.');
  end if;
  return jsonb_build_object('ok', true, 'ubah', to_jsonb(ubah),
    'pesan', case aksi when 'tambah' then 'Warna ' || w || ' ditambahkan ke ' when 'nonaktif' then 'Warna ' || w || ' dinonaktifkan di ' else 'Warna ' || w || ' diaktifkan lagi di ' end
             || array_to_string(ubah, ', ') || '.' || case when cardinality(lewati) > 0 then ' Dilewati: ' || array_to_string(lewati, '; ') || '.' else '' end);
end $function$;

revoke all on function public.produk_varian_daftar() from public, anon;
revoke all on function public.produk_varian_ubah(text[], text, text, text, text, text) from public, anon;
grant execute on function public.produk_varian_daftar() to authenticated;
grant execute on function public.produk_varian_ubah(text[], text, text, text, text, text) to authenticated;
revoke all on function public._varian_nonaktif(text) from public, anon;
