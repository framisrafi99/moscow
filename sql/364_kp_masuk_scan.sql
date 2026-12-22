-- 364: Barang masuk Kantor Packing dengan scan. Yang discan = pencatatan pindah stok Gudang Utama -> Kantor Packing (memakai gudang_kirim, jadi rumus stok tidak berubah).
-- Mode mp_api_atur.kp_masuk: 'uji' = hanya manajemen, form lama tetap dipakai | 'ya' = petugas Kantor Packing, dan form lama (staf produksi, Gudang Utama) otomatis ditutup untuk tujuan Kantor Packing
-- supaya satu barang tidak dicatat dua kali.
insert into public.mp_api_atur (kunci, nilai) values ('kp_masuk', 'uji') on conflict (kunci) do nothing;

do $do$
declare d text := pg_get_functiondef('public.gudang_kirim(text,text,text,text,text,jsonb,text)'::regprocedure); e text;
begin
  if position('moscow.kp_masuk' in d) > 0 then return; end if;
  e := replace(d, $a$  elsif tujuan = 'Kantor Packing' and peran <> 'manajemen' then$a$, $b$  elsif tujuan = 'Kantor Packing' and peran <> 'manajemen' and coalesce(current_setting('moscow.kp_masuk', true), '') <> '1' then$b$);
  e := replace(e, $a$  -- 7 Nov 2026: barang katalog produksi ke Kantor Packing dicatat staf produksi.$a$, $b$  -- 23 Des 2026 (sql/364): setelah scan barang masuk dipakai, pindah ke Kantor Packing hanya dicatat dari scan.
  if tujuan = 'Kantor Packing' and coalesce(current_setting('moscow.kp_masuk', true), '') <> '1' and coalesce((select nilai from mp_api_atur where kunci = 'kp_masuk'), '') = 'ya' then
    return json_build_object('ok', false, 'pesan', 'Barang ke Kantor Packing sekarang dicatat dengan scan saat barangnya tiba di Kantor Packing. Tidak perlu dicatat di sini.');
  end if;
  -- 7 Nov 2026: barang katalog produksi ke Kantor Packing dicatat staf produksi.$b$);
  if (length(e) - length(replace(e, 'moscow.kp_masuk', ''))) / length('moscow.kp_masuk') <> 2 then raise exception 'gudang_kirim berubah, periksa dulu'; end if;
  execute e;
end $do$;

create or replace function public._kp_masuk_mode() returns text language sql stable security definer set search_path to 'public' as $$
  select case when m = 'ya' and p in ('manajemen', 'gudang') then 'ya' when m = 'uji' and p = 'manajemen' then 'uji' else '' end
    from (select coalesce((select nilai from mp_api_atur where kunci = 'kp_masuk'), '') m, coalesce(public.peran_saya(), '') p) z
$$;
revoke all on function public._kp_masuk_mode() from public, anon, authenticated;

create or replace function public.kp_masuk_data()
returns json language plpgsql security definer set search_path to 'public' as $$
declare v json; stok jsonb; daftar json;
begin
  if not public._kp_boleh() then raise exception 'Akses ditolak.'; end if;
  stok := public._gd_stok();
  if coalesce(public.peran_saya(), '') <> '' then daftar := public.barang_barcode_daftar(); end if;
  select json_build_object('mode', public._kp_masuk_mode(),
    'barang', (select json_agg(json_build_object('bc', x ->> 'bc', 'k', x ->> 'k', 'w', x ->> 'w', 'n', x ->> 'n', 's', coalesce((stok ->> ((x ->> 'k') || '|' || public._rapi_warna(x ->> 'w')))::numeric, 0))) from json_array_elements(daftar) x),
    'riwayat', (select coalesce(json_agg(json_build_object('sj', z.sj, 'w', z.w, 'oleh', z.oleh, 'scan', z.scan, 'q', z.q, 'b', z.b, 'batal', exists (select 1 from gudang_log x where split_part(coalesce(x.ref, ''), '|', 1) = z.sj || 'B')) order by z.w desc), '[]') from (
      select split_part(ref, '|', 1) sj, min(waktu_masuk) w, min(regexp_replace(coalesce(pengisi, ''), '^form:\s*', '')) oleh, bool_or(coalesce(catatan, '') like 'Scan barang masuk%') scan, sum(qty) q,
             json_agg(json_build_object('k', kode, 'w', coalesce(warna, ''), 'n', nama_barang, 'q', qty) order by id) b
        from gudang_log g where sumber_tujuan = 'Kantor Packing' and jenis ilike 'keluar%' and tanggal >= (now() at time zone 'Asia/Makassar')::date - 14 and split_part(coalesce(ref, ''), '|', 1) ~ '^SJ-\d{6}-\d+$'
       group by split_part(ref, '|', 1)) z)) into v;
  return v;
end $$;
revoke all on function public.kp_masuk_data() from public, anon;
grant execute on function public.kp_masuk_data() to authenticated;

-- p_yakin = petugas sudah memastikan barang ini memang kiriman lain, bukan yang sudah dicatat dalam 24 jam terakhir.
create or replace function public.kp_masuk_simpan(p_items jsonb, p_token text, p_yakin boolean default false)
returns json language plpgsql security definer set search_path to 'public' as $$
declare nama text; v json; kembar json;
begin
  if public._kp_masuk_mode() = '' then return json_build_object('ok', false, 'pesan', 'Scan barang masuk belum dibuka untuk akun ini.'); end if;
  if coalesce(p_token, '') !~ '^[A-Za-z0-9-]{10,60}$' then return json_build_object('ok', false, 'pesan', 'Muat ulang halaman lalu coba lagi.'); end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' then return json_build_object('ok', false, 'pesan', 'Belum ada barang yang discan.'); end if;
  select u.nama into nama from pengguna u where u.aktif and lower(u.email) = lower(coalesce(auth.jwt() ->> 'email', '')) limit 1;
  perform pg_advisory_xact_lock(hashtext('staf|gudang_log'));
  if not coalesce(p_yakin, false) and not exists (select 1 from toko_token where token = 'gdsj|' || left(p_token, 60)) then
    select json_agg(json_build_object('k', z.k, 'w', z.w, 'q', z.q, 'waktu', z.waktu, 'oleh', z.oleh)) into kembar from (
      select distinct on (x ->> 'k', public._rapi_warna(x ->> 'w')) x ->> 'k' k, public._rapi_warna(x ->> 'w') w, g.qty q, g.waktu_masuk waktu, regexp_replace(coalesce(g.pengisi, ''), '^form:\s*', '') oleh
        from jsonb_array_elements(p_items) x
        join gudang_log g on upper(g.kode) = upper(x ->> 'k') and public._rapi_warna(g.warna) = public._rapi_warna(x ->> 'w') and g.sumber_tujuan = 'Kantor Packing' and g.jenis ilike 'keluar%' and g.qty > 0
         and g.waktu_masuk > now() - interval '24 hours'
         and not exists (select 1 from gudang_log b where split_part(b.ref, '|', 1) = split_part(g.ref, '|', 1) || 'B')
       order by x ->> 'k', public._rapi_warna(x ->> 'w'), g.waktu_masuk desc) z;
    if kembar is not null then return json_build_object('ok', false, 'kembar', kembar, 'pesan', 'Ada barang yang sudah dicatat masuk dalam 24 jam terakhir.'); end if;
  end if;
  perform set_config('moscow.kp_masuk', '1', true);
  v := public.gudang_kirim(to_char(now() at time zone 'Asia/Makassar', 'YYYY-MM-DD'), 'Kantor Packing', coalesce(nullif(btrim(nama), ''), 'Kantor Packing'), 'Scan barang masuk Kantor Packing', '', p_items, p_token);
  perform set_config('moscow.kp_masuk', '', true);
  return v;
end $$;
revoke all on function public.kp_masuk_simpan(jsonb, text, boolean) from public, anon;
grant execute on function public.kp_masuk_simpan(jsonb, text, boolean) to authenticated;
