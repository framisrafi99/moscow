-- 386 (25 Des 2026): latihan kirim stok + hitung fisik Kantor Packing.
-- Latihan: menghitung angka yang AKAN dikirim ke Shopee, Tokopedia, Lazada. Tidak ada yang dikirim; Master Online tetap satu-satunya pengirim stok.
-- Angka kirim = Kantor Packing + Gudang utama - pesanan yang belum memotong stok - paket Kilat yang belum memotong stok, paling sedikit 0.
-- Tidak ikut: stok toko >= 10.000 (sengaja dibuat banyak), barang yang sengaja dimatikan, dan pilihan yang belum dipasangkan ke kode barang.
create table if not exists public.stok_kirim_uji (tanggal date, platform text, keadaan text, jumlah int not null, primary key (tanggal, platform, keadaan));
create table if not exists public.kp_hitung (id bigint generated always as identity primary key, waktu timestamptz not null default now(), token text not null, kode text not null, warna text not null default '', sistem numeric not null, hitung numeric not null, oleh text, unique (token, kode, warna));
create index if not exists kp_hitung_kw on public.kp_hitung (kode, warna, waktu desc);
alter table public.stok_kirim_uji enable row level security;
alter table public.kp_hitung enable row level security;
revoke all on public.stok_kirim_uji, public.kp_hitung from anon, authenticated;

-- Stok sistem per kode|warna (potret stok semua lokasi).
create or replace function public._stok_kw() returns table (kode text, warna text, kp numeric, gudang numeric, berwarna boolean) language sql stable security definer set search_path to 'public' as $$
  with b as materialized (select e from hasil_hitung h, jsonb_array_elements(h.data -> 'barang') e where h.kunci = 'stok:semua'),
  c as (select upper(e ->> 'k') kode, coalesce((e -> 'q' ->> 'kp')::numeric, 0) kp, coalesce((e -> 'q' ->> 'gudang')::numeric, 0) g, (e -> 'w' -> 'kp') is not null or (e -> 'w' -> 'gudang') is not null bw, e from b),
  w as (select kode, _rapi_warna(x.key) wr, x.value::numeric kp, 0::numeric g from c, jsonb_each_text(e -> 'w' -> 'kp') x union all select kode, _rapi_warna(x.key), 0, x.value::numeric from c, jsonb_each_text(e -> 'w' -> 'gudang') x)
  select kode, '', kp, g, false from c where not bw union all select kode, wr, sum(kp), sum(g), true from w group by 1, 2 $$;

-- Yang sudah laku tapi belum memotong stok kita. dipesan = pesanan 14 hari terakhir + Kilat; jalan = sudah diambil kurir, tinggal menunggu pencatatan.
create or replace function public._stok_dipesan() returns table (kode text, warna text, dipesan numeric, jalan numeric, kilat numeric) language sql stable security definer set search_path to 'public' as $$
  with pd as materialized (select distinct on (k) k, kode, wr from (select upper(_mp_t(nama_produk, 250) || '|' || _mp_t(coalesce(variasi, ''), 120)) k, upper(kode) kode, _rapi_warna(warna) wr, waktu from mp_padanan where coalesce(status, '') <> 'Diabaikan' and coalesce(kode, '') <> '') z order by k, waktu desc),
  o as materialized (select o.platform, b, o.waktu_diambil_kurir is not null dk from mp_api_pesanan o cross join jsonb_array_elements(o.barang) b
         where o.waktu_dibuat > now() - interval '14 days' and o.status !~* 'cancel' and not exists (select 1 from mp_pesanan p where p.no_pesanan = o.no_pesanan and p.waktu_kirim is not null)),
  l as (select coalesce(upper(p.kode), pd.kode) kode, case when p.kode is not null then _rapi_warna(p.warna) else coalesce(pd.wr, '') end wr, coalesce((o.b ->> 'qty')::numeric, 1) q, o.dk, false kl
          from o left join mp_api_produk p on p.platform = o.platform and p.id_sku = coalesce(nullif(o.b ->> 'id_sku', '0'), o.b ->> 'id_produk') and p.cara_padan = 'padanan'
                 left join pd on pd.k = upper(_mp_t(o.b ->> 'nama', 250) || '|' || _mp_t(coalesce(o.b ->> 'variasi', ''), 120))
        union all select pd.kode, pd.wr, k.qty, false, true from _kp_kilat_potong() k join pd on pd.k = upper(_mp_t(k.nama_produk, 250) || '|' || _mp_t(k.variasi, 120)) where coalesce((select nilai from mp_api_atur where kunci = 'kp_kilat_stok'), '') <> 'ya')
  select kode, wr, sum(q), coalesce(sum(q) filter (where dk), 0), coalesce(sum(q) filter (where kl), 0) from l where kode is not null group by 1, 2 $$;

create or replace function public._stok_kirim() returns table (platform text, id_produk text, id_sku text, nama text, variasi text, kode text, warna text, stok_toko numeric, kp numeric, gudang numeric, dipesan numeric, kirim numeric, keadaan text) language sql stable security definer set search_path to 'public' as $$
  with s as materialized (select * from _stok_kw()), d as materialized (select * from _stok_dipesan()), k as (select kode, bool_or(berwarna) bw from s group by 1),
  p as (select x.platform, x.id_produk, x.id_sku, x.nama, coalesce(x.variasi, '') variasi, case when x.cara_padan = 'padanan' then upper(btrim(x.kode)) end kode, _rapi_warna(x.warna) wr, coalesce(x.stok_platform, 0) st from mp_api_produk x where x.status_produk in ('NORMAL', 'ACTIVATE', 'ACTIVE')),
  h as (select p.*, k.bw, s.kp, s.gudang, coalesce(d.dipesan, 0) dp, case when s.kode is not null then greatest(0, s.kp + s.gudang - coalesce(d.dipesan, 0)) end kr
          from p left join k on k.kode = p.kode left join s on s.kode = p.kode and s.warna = case when k.bw then p.wr else '' end left join d on d.kode = p.kode and d.warna = case when k.bw then p.wr else '' end)
  select platform, id_produk, id_sku, nama, variasi, kode, case when bw then wr else '' end, st, kp, gudang, dp, kr,
    case when kode is null then 'belum' when kode = any (string_to_array(coalesce((select nilai from mp_api_atur where kunci = 'iklan_kosong_sengaja'), ''), ',')) then 'mati' when st >= 10000 then 'tetap'
         when kr is null then 'tanpa_stok' when kp + gudang < 0 then 'minus' when abs(kr - st) <= 2 then 'cocok' when st <= 0 then 'jadi_ada' when kr = 0 then 'jadi_kosong' when kr > st then 'naik' else 'turun' end
    from h $$;

create or replace function public._stok_kirim_catat() returns void language sql security definer set search_path to 'public' as $$
  insert into stok_kirim_uji (tanggal, platform, keadaan, jumlah) select (now() at time zone 'Asia/Makassar')::date, platform, keadaan, count(*) from _stok_kirim() group by 2, 3
    on conflict (tanggal, platform, keadaan) do update set jumlah = excluded.jumlah $$;

create or replace function public.stok_kirim_daftar() returns json language plpgsql stable security definer set search_path to 'public' as $$
declare v json;
begin
  if not public._boleh_peran(array['kendali_bisnis']) then return json_build_object('ok', false, 'pesan', 'Akses ditolak.'); end if;
  with f as materialized (select * from _stok_kirim())
  select json_build_object('ok', true, 'ditarik', (select json_object_agg(platform, t) from (select platform, max(ditarik) t from mp_api_produk group by 1) z), 'stok', (select data ->> 'diperbarui' from hasil_hitung where kunci = 'stok:semua'),
    'ringkas', (select json_agg(json_build_object('p', platform, 's', keadaan, 'n', n)) from (select platform, keadaan, count(*) n from f group by 1, 2) z),
    'riwayat', (select coalesce(json_agg(json_build_object('t', tanggal, 'p', platform, 's', keadaan, 'n', jumlah) order by tanggal), '[]') from stok_kirim_uji where tanggal > (now() at time zone 'Asia/Makassar')::date - 30),
    'baris', (select coalesce(json_agg(json_build_object('p', platform, 'n', nama, 'v', variasi, 'k', kode, 'w', warna, 'st', stok_toko, 'kp', kp, 'g', gudang, 'd', dipesan, 'kr', kirim, 's', keadaan) order by kode, warna, platform), '[]') from f where keadaan not in ('cocok', 'tetap', 'mati'))) into v;
  return v;
end $$;

-- Hitung fisik Kantor Packing: barang yang perlu dihitung, urut dari yang paling penting. Angka sistem tidak dikirim ke layar supaya hitungannya tidak ikut-ikutan.
create or replace function public.kp_hitung_daftar() returns json language plpgsql stable security definer set search_path to 'public' as $$
declare v json; t date := (now() at time zone 'Asia/Makassar')::date;
begin
  if not public._kp_boleh() then return json_build_object('ok', false, 'pesan', 'Akses ditolak.'); end if;
  with f as materialized (select * from _stok_kirim() where kode is not null and keadaan <> 'mati'), s as materialized (select * from _stok_kw()), d as materialized (select * from _stok_dipesan()),
  j as (select kode, warna, bool_or(keadaan not in ('cocok', 'tetap', 'tanpa_stok')) beda, bool_and(keadaan = 'tetap') tetap, max(case when keadaan in ('naik', 'turun', 'jadi_ada', 'jadi_kosong') then abs(kirim - stok_toko) else 0 end) sl from f group by 1, 2),
  bo as (select distinct on (upper(btrim(kode))) upper(btrim(kode)) kode, nama_barang from barang_order where btrim(coalesce(kode, '')) <> '' order by upper(btrim(kode)), id),
  z as (select s.kode, s.warna, bo.nama_barang, s.kp < 0 mn, coalesce(j.beda, false) bd, coalesce(j.tetap, false) tt, coalesce(j.sl, 0) sl, coalesce(d.kilat, 0) > 0 kl,
               (select json_build_object('w', x.waktu, 'h', x.hitung, 's', x.sistem, 'o', x.oleh) from kp_hitung x where x.kode = s.kode and x.warna = s.warna and x.waktu > now() - interval '30 days' order by x.waktu desc limit 1) hit,
               exists (select 1 from produksi_sesuai_log l where btrim(l.bagian) = 'Kantor Packing' and btrim(l.status) = 'Menunggu' and upper(btrim(l.kode)) = s.kode and _rapi_warna(l.warna) = s.warna) tg,
               (select min(b.barcode) from barang_barcode b where b.kode = s.kode and _rapi_warna(b.warna) = s.warna) bc
          from s join bo on bo.kode = s.kode join j on j.kode = s.kode and j.warna = s.warna left join d on d.kode = s.kode and d.warna = s.warna where s.warna <> '' or not s.berwarna)
  select json_build_object('ok', true, 'baris', coalesce(json_agg(json_build_object('k', kode, 'w', warna, 'n', nama_barang, 'bc', bc, 'mn', mn, 'bd', bd, 'kl', kl, 'tg', tg, 'hit', hit)
           order by (hit is not null), mn desc, (bd and not tt) desc, sl desc, kode, warna), '[]'), 'hari', (select count(*) from kp_hitung where (waktu at time zone 'Asia/Makassar')::date = t)) into v from z;
  return v;
end $$;

create or replace function public.kp_hitung_simpan(p_items jsonb, p_token text) returns json language plpgsql security definer set search_path to 'public' as $$
declare it jsonb; kd text; wr text; q numeric; s record; nm text; nb text; oleh text; isi jsonb := '[]'; r json; v_potret timestamptz; v_ps jsonb; tok text := left(btrim(coalesce(p_token, '')), 40); beda int := 0; lihat text[] := '{}'; n int := 0;
begin
  if not public._kp_boleh() then return json_build_object('ok', false, 'pesan', 'Akses ditolak.'); end if;
  if length(tok) < 8 then return json_build_object('ok', false, 'pesan', 'Muat ulang halaman lalu coba lagi.'); end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) not between 1 and 100 then return json_build_object('ok', false, 'pesan', 'Isi hasil hitung minimal satu barang.'); end if;
  perform pg_advisory_xact_lock(hashtext('staf|produksi_sesuai_log'));
  if exists (select 1 from kp_hitung where token = tok) then return json_build_object('ok', true, 'ulang', true, 'pesan', 'Hitungan ini sudah tersimpan sebelumnya (tidak dicatat dua kali).'); end if;
  select coalesce(nullif(btrim(p.nama), ''), 'Kantor Packing') into oleh from pengguna p where lower(p.email) = lower(coalesce(auth.jwt() ->> 'email', '')) limit 1; oleh := coalesce(oleh, 'Kantor Packing');
  select h.dibuat into v_potret from hasil_hitung h where h.kunci = 'stok:semua';
  if v_potret is null or v_potret < now() - interval '40 minutes' then return json_build_object('ok', false, 'pesan', 'Stok sistem sedang diperbarui. Coba lagi beberapa menit lagi, isianmu tidak hilang.'); end if;
  select coalesce(jsonb_object_agg(z.kode || '|' || z.warna, jsonb_build_array(z.kilat, z.jalan)), '{}') into v_ps from public._stok_dipesan() z;
  for it in select value from jsonb_array_elements(p_items) loop
    kd := upper(btrim(coalesce(it ->> 'k', ''))); wr := public._rapi_warna(it ->> 'w'); q := public._gd_int(it -> 'q');
    select btrim(nama_barang) into nb from barang_order where upper(btrim(kode)) = kd order by id limit 1;
    select * into s from public._stok_kw() z where z.kode = kd and z.warna = wr;
    if nb is null or s.kode is null then return json_build_object('ok', false, 'pesan', 'Barang tidak dikenal: ' || kd || ' ' || wr); end if;
    nm := nb || case when wr <> '' then ' ' || wr else '' end;
    if (kd || '|' || wr) = any (lihat) then return json_build_object('ok', false, 'pesan', nm || ' muncul dua kali.'); end if; lihat := lihat || (kd || '|' || wr);
    if q is null or q < 0 or q > 100000 then return json_build_object('ok', false, 'pesan', 'Hasil hitung ' || nm || ' harus angka bulat, minimal 0.'); end if;
    if coalesce((v_ps -> (kd || '|' || wr) ->> 0)::numeric, 0) > 0 then return json_build_object('ok', false, 'pesan', nm || ' masih menunggu potongan stok paket Kilat. Lewati dulu barang ini.'); end if;
    if coalesce((v_ps -> (kd || '|' || wr) ->> 1)::numeric, 0) > 0 then return json_build_object('ok', false, 'pesan', nm || ' baru saja diambil kurir dan stoknya sedang dicatat. Hitung lagi sekitar 1 jam lagi.'); end if;
    if exists (select 1 from produksi_sesuai_log l where btrim(l.bagian) = 'Kantor Packing' and upper(btrim(l.kode)) = kd and public._rapi_warna(l.warna) = wr and (btrim(l.status) = 'Menunggu' or (btrim(l.status) = 'Disetujui' and l.waktu_keputusan > v_potret - interval '2 minutes'))) then
      return json_build_object('ok', false, 'pesan', nm || ' masih punya hitungan yang menunggu persetujuan atau baru disetujui.'); end if;
    isi := isi || jsonb_build_object('k', kd, 'w', wr, 'n', left(nb, 120), 'sis', s.kp, 'hitung', q); if q <> s.kp then beda := beda + 1; end if; n := n + 1;
  end loop;
  if beda > 0 then
    if not public._boleh_peran(array['gudang', 'purchasing_shopeepay']) then return json_build_object('ok', false, 'pesan', 'Hitungan disimpan dari akun Gudang atau manajemen.'); end if;
    r := public.kp_ajuan('hitungW', oleh, 'Hitung fisik Kantor Packing', (select jsonb_agg(x) from jsonb_array_elements(isi) x where (x ->> 'sis')::numeric <> (x ->> 'hitung')::numeric), 'kph-' || tok, null);
    if not coalesce((r ->> 'ok')::boolean, false) then raise exception '%', coalesce(r ->> 'pesan', 'Hitungan gagal disimpan.'); end if;
  end if;
  insert into kp_hitung (token, kode, warna, sistem, hitung, oleh) select tok, x ->> 'k', x ->> 'w', (x ->> 'sis')::numeric, (x ->> 'hitung')::numeric, oleh from jsonb_array_elements(isi) x;
  return json_build_object('ok', true, 'pesan', n || ' barang tersimpan. ' || case when beda = 0 then 'Semuanya cocok dengan sistem.' else beda || ' berbeda dengan sistem dan menunggu persetujuan manajemen Moscow Supplies.' end);
end $$;

revoke all on function public._stok_kw(), public._stok_dipesan(), public._stok_kirim(), public._stok_kirim_catat(), public.stok_kirim_daftar(), public.kp_hitung_daftar(), public.kp_hitung_simpan(jsonb, text) from public, anon, authenticated;
grant execute on function public.stok_kirim_daftar(), public.kp_hitung_daftar(), public.kp_hitung_simpan(jsonb, text) to authenticated;
select cron.schedule('stok-kirim-catat', '38 20 * * *', 'select public._stok_kirim_catat()');
