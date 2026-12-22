-- 365: Kemas order (consignment & reseller) dengan scan. Barcode nomor order di invoice / lembar packing membuka isi order; tiap barang discan dan dihitung sebelum bisa dikirim.
-- Pengiriman tetap memakai gudang_order_kirim (rumus stok & status order tidak berubah); jumlah yang dikirim = jumlah hasil scan.
-- Mode mp_api_atur.order_kemas: 'uji' = hanya manajemen, tombol Kirim lama tetap dipakai | 'ya' = petugas Gudang Utama, dan kirim order tanpa scan ditolak (kecuali Toko Offline yang barangnya diambil langsung).
insert into public.mp_api_atur (kunci, nilai) values ('order_kemas', 'uji') on conflict (kunci) do nothing;

create table if not exists public.order_kemas (
  id bigint generated always as identity primary key, waktu timestamptz not null default now(),
  no_order text not null, sj text not null unique, isi jsonb not null, manual int not null default 0, sebagian boolean not null default false, salah int not null default 0, oleh text
);
create index if not exists order_kemas_no on public.order_kemas (no_order);
alter table public.order_kemas enable row level security;

do $do$
declare d text := pg_get_functiondef('public.gudang_kirim(text,text,text,text,text,jsonb,text)'::regprocedure); e text;
begin
  if position('moscow.order_kemas' in d) > 0 then return; end if;
  e := replace(d, $a$  no_order := public._rapi_spasi(p_order, 40);$a$, $b$  no_order := public._rapi_spasi(p_order, 40);
  -- 23 Des 2026 (sql/365): order consignment & reseller wajib discan dulu di menu Kemas order.
  if no_order <> '' and tujuan !~* 'offline' and coalesce(current_setting('moscow.order_kemas', true), '') <> '1' and coalesce((select nilai from mp_api_atur where kunci = 'order_kemas'), '') = 'ya' then
    return json_build_object('ok', false, 'pesan', 'Order ' || no_order || ' harus discan dulu. Buka menu Kemas order, scan barcode di lembar packing atau invoice, lalu kirim dari sana.');
  end if;$b$);
  if (length(e) - length(replace(e, 'moscow.order_kemas', ''))) / length('moscow.order_kemas') <> 1 then raise exception 'gudang_kirim berubah, periksa dulu'; end if;
  execute e;
end $do$;

create or replace function public._order_kemas_mode() returns text language sql stable security definer set search_path to 'public' as $$
  select case when m = 'ya' and p in ('manajemen', 'gudang', 'purchasing_shopeepay') then 'ya' when m = 'uji' and p = 'manajemen' then 'uji' else '' end
    from (select coalesce((select nilai from mp_api_atur where kunci = 'order_kemas'), '') m, coalesce(public.peran_saya(), '') p) z
$$;
revoke all on function public._order_kemas_mode() from public, anon, authenticated;

create or replace function public.order_kemas_daftar()
returns json language plpgsql security definer set search_path to 'public' as $$
declare v json; stok jsonb; bc jsonb; dari text := to_char((now() at time zone 'Asia/Makassar')::date - 150, 'YYYY-MM-DD');
begin
  if not public._boleh_peran(array['gudang', 'purchasing_shopeepay']) then raise exception 'Akses ditolak.'; end if;
  stok := public._gd_stok();
  select jsonb_object_agg((x ->> 'k') || '|' || public._rapi_warna(x ->> 'w'), x) into bc from json_array_elements(public.barang_barcode_daftar()) x;
  with o as (
    select btrim(no_order) no, min(tanggal) t, min(btrim(coalesce(pelanggan, ''))) pl, min(btrim(coalesce(tipe, ''))) tp, max(nullif(btrim(coalesce(catatan, '')), '')) c
      from order_log where tanggal is not null and tanggal >= dari::date and coalesce(btrim(no_order), '') <> '' group by 1 having bool_and(btrim(coalesce(status, '')) = 'Disetujui'))
  select json_build_object('mode', public._order_kemas_mode(),
    'order', (select coalesce(json_agg(z order by z.t, z.no) filter (where z.sisa > 0), '[]') from (
      select o.no, o.t, o.pl, o.tp, o.c, i.isi, i.sisa from o cross join lateral (select public._gd_kirim_order(o.no) kj offset 0) kk cross join lateral (
        select sum(greatest(0, s.q - s.kirim)) sisa, json_agg(json_build_object('k', s.k, 'w', s.w, 'n', coalesce(bc -> s.kw ->> 'n', s.n), 'bc', bc -> s.kw ->> 'bc', 'q', s.q, 'kirim', s.kirim, 's', coalesce((stok ->> s.kw)::numeric, 0)) order by s.u) isi
          from (select a.*, coalesce((kk.kj ->> a.kw)::numeric, 0) kirim from public._order_isi(o.no, dari) a where a.q > 0) s) i) z),
    'selesai', (select coalesce(json_agg(json_build_object('no', k.no_order, 'sj', k.sj, 'w', k.waktu, 'oleh', k.oleh, 'manual', k.manual, 'salah', k.salah, 'sebagian', k.sebagian,
                  'pcs', (select sum((y ->> 'q')::numeric) from jsonb_array_elements(k.isi) y), 'pl', (select min(pelanggan) from order_log l where btrim(l.no_order) = k.no_order)) order by k.waktu desc), '[]')
                  from (select * from order_kemas order by waktu desc limit 30) k)) into v;
  return v;
end $$;
revoke all on function public.order_kemas_daftar() from public, anon;
grant execute on function public.order_kemas_daftar() to authenticated;

-- p_items: [{k, w, q, m}] hasil scan (m = berapa pcs yang dipilih tanpa scan). p_sebagian: petugas sudah memastikan kekurangannya memang dikirim menyusul.
create or replace function public.order_kemas_kirim(p_no text, p_items jsonb, p_sebagian boolean, p_salah int, p_kurir text, p_resi text, p_ongkir text, p_catatan text, p_token text)
returns json language plpgsql security definer set search_path to 'public' as $$
declare no_ text := public._rapi_spasi(p_no, 40); o record; v jsonb; nama text; kurang json; kirim jsonb;
begin
  if public._order_kemas_mode() = '' then return json_build_object('ok', false, 'pesan', 'Kemas order dengan scan belum dibuka untuk akun ini.'); end if;
  if coalesce(p_token, '') !~ '^[A-Za-z0-9-]{10,60}$' then return json_build_object('ok', false, 'pesan', 'Muat ulang halaman lalu coba lagi.'); end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then return json_build_object('ok', false, 'pesan', 'Belum ada barang yang discan.'); end if;
  if jsonb_array_length(p_items) > 80 then return json_build_object('ok', false, 'pesan', 'Paling banyak 80 jenis sekali kirim. Kirim sebagian dulu.'); end if;
  select u.nama into nama from pengguna u where u.aktif and lower(u.email) = lower(coalesce(auth.jwt() ->> 'email', '')) limit 1;
  perform pg_advisory_xact_lock(hashtext('staf|gudang_log'));
  select z.st, z.pl into o from public._order_isi(no_, null) z limit 1;
  if o.st is null then return json_build_object('ok', false, 'pesan', 'Order ' || no_ || ' tidak ditemukan.'); end if;
  if not exists (select 1 from toko_token where token = 'gdsj|' || left(p_token, 60)) then
    kirim := public._gd_kirim_order(no_);
    select json_agg(json_build_object('k', z.k, 'w', z.w, 'kurang', z.q - coalesce((kirim ->> z.kw)::numeric, 0) - z.sc)) into kurang from (
      select a.*, coalesce((select sum((x ->> 'q')::numeric) from jsonb_array_elements(p_items) x where upper(x ->> 'k') = a.k and public._rapi_warna(x ->> 'w') = a.w), 0) sc from public._order_isi(no_, null) a) z
     where z.q - coalesce((kirim ->> z.kw)::numeric, 0) - z.sc > 0;
    if kurang is not null and not coalesce(p_sebagian, false) then return json_build_object('ok', false, 'kurang', kurang, 'pesan', 'Barangnya belum lengkap sesuai order.'); end if;
  end if;
  perform set_config('moscow.order_kemas', '1', true);
  v := public.gudang_order_kirim(to_char(now() at time zone 'Asia/Makassar', 'YYYY-MM-DD'), o.pl, coalesce(nullif(btrim(nama), ''), 'Gudang Utama'), p_catatan, no_,
         (select jsonb_agg(jsonb_build_object('k', x ->> 'k', 'w', x ->> 'w', 'q', (x ->> 'q')::numeric) order by n) from jsonb_array_elements(p_items) with ordinality t(x, n)), p_token, p_kurir, p_resi, p_ongkir)::jsonb;
  perform set_config('moscow.order_kemas', '', true);
  if coalesce((v ->> 'ok')::boolean, false) and coalesce(v ->> 'no', '') <> '' then
    insert into order_kemas (no_order, sj, isi, manual, sebagian, salah, oleh)
    values (no_, v ->> 'no', p_items, coalesce((select sum(coalesce((x ->> 'm')::numeric, 0)) from jsonb_array_elements(p_items) x), 0), kurang is not null, greatest(0, coalesce(p_salah, 0)), nama) on conflict (sj) do nothing;
  end if;
  return v::json;
end $$;
revoke all on function public.order_kemas_kirim(text, jsonb, boolean, int, text, text, text, text, text) from public, anon;
grant execute on function public.order_kemas_kirim(text, jsonb, boolean, int, text, text, text, text, text) to authenticated;
