-- Pembatalan produk baru dan kode barang yang salah daftar (24 Des 2026).
-- Setelah semua tokonya dihapus: pasangan nama -> kode yang dibuat formulir ini ikut dibuang (kalau nama itu tidak dipakai produk lain).
create or replace function public._kp_baru_bersihkan(p_token text) returns void language plpgsql security definer set search_path to 'public' as $f$
declare n text := (select nama from kp_produk_baru where token = p_token);
begin
  if n is null or exists (select 1 from kp_produk_baru b join kp_produk_baru_toko t using (token) where b.nama = n and t.hasil in ('sembunyi', 'tayang', 'periksa', 'proses'))
     or exists (select 1 from mp_pesanan where nama_produk = n) then return; end if;
  delete from mp_padanan where nama_produk = n and diubah_oleh like '%(Produk baru)';
end $f$;
revoke all on function public._kp_baru_bersihkan(text) from public, anon, authenticated;

-- Batalkan kode barang yang baru didaftarkan (paling lama 7 hari) dan belum pernah dipakai di mana pun.
create or replace function public._kp_kode_dipakai(p_kode text) returns text language plpgsql stable security definer set search_path to 'public' as $f$
declare t text; ada boolean;
begin
  for t in select c.table_name from information_schema.columns c join information_schema.tables x using (table_schema, table_name)
            where c.table_schema = 'public' and c.column_name = 'kode' and x.table_type = 'BASE TABLE'
              and c.table_name not in ('barang_order', 'barang_barcode', 'md_ubah_log', 'barang_varian_log', 'kp_scan_tunda') order by 1 loop
    execute format('select exists (select 1 from public.%I where upper(btrim(kode::text)) = $1)', t) into ada using p_kode;
    if ada then return t; end if;
  end loop;
  return null;
end $f$;
revoke all on function public._kp_kode_dipakai(text) from public, anon, authenticated;
create or replace function public.kp_kode_baru_batal(p_kode text) returns json language plpgsql security definer set search_path to 'public' as $f$
declare v text := upper(btrim(coalesce(p_kode, ''))); nm text; pakai text; siapa text; awalan text; maks int; kini timestamptz := now();
begin
  if not public._boleh_peran(array['gudang', 'manajemen']) then return json_build_object('ok', false, 'pesan', 'Akses ditolak.'); end if;
  perform pg_advisory_xact_lock(hashtext('staf|md_ubah_log'));
  select nama_barang into nm from barang_order where upper(btrim(kode)) = v limit 1;
  if nm is null then return json_build_object('ok', false, 'pesan', 'Kode ' || v || ' sudah tidak ada.'); end if;
  if not exists (select 1 from md_ubah_log where jenis = 'Barang baru' and upper(btrim(kode)) = v and alasan like 'Produk baru dari Gudang Utama%' and waktu > kini - interval '7 days') then
    return json_build_object('ok', false, 'pesan', 'Hanya kode yang didaftarkan 7 hari terakhir yang bisa dibatalkan di sini.'); end if;
  pakai := public._kp_kode_dipakai(v);
  if pakai is not null then return json_build_object('ok', false, 'pesan', case when pakai in ('mp_padanan', 'mp_api_produk') then 'Kode ' || v || ' masih dipakai produk di toko. Hapus produknya dulu.' else 'Kode ' || v || ' sudah dipakai di catatan lain, jadi tidak bisa dibatalkan.' end); end if;
  siapa := coalesce((select nama from pengguna where aktif and email = lower(coalesce(auth.jwt() ->> 'email', '')) limit 1), auth.jwt() ->> 'email');
  delete from barang_barcode where upper(btrim(kode)) = v;
  delete from barang_order where upper(btrim(kode)) = v;
  delete from md_ubah_log where jenis = 'HPP' and upper(btrim(kode)) = v;   -- supaya HPP-nya tidak menempel kalau nomor kode ini dipakai barang lain
  update md_ubah_log set alasan = left('Dibatalkan. ' || alasan, 300) where jenis = 'Barang baru' and upper(btrim(kode)) = v;
  awalan := 'MD-' || to_char(kini at time zone 'Asia/Makassar', 'YYMMDD') || '-';
  select coalesce(max(case when substr(btrim(no), length(awalan) + 1) ~ '^\d+' then substring(substr(btrim(no), length(awalan) + 1) from '^\d+')::int else 0 end), 0) into maks from md_ubah_log where left(btrim(coalesce(no, '')), length(awalan)) = awalan;
  insert into md_ubah_log (no, waktu, jenis, kode, nama_barang, lokasi, warna, lama, baru, berlaku_mulai, alasan, oleh)
  values (awalan || right('00' || (maks + 1)::text, 3), kini, 'Barang dibatalkan', v, nm, 'daftar barang', '', nm, null, (kini at time zone 'Asia/Makassar')::date, 'Pendaftaran kode dibatalkan dari formulir Produk baru', siapa);
  delete from halaman_cache where kunci is not null;
  insert into efek_antre (jenis, data) values ('tg', jsonb_build_object('asal', jsonb_build_object('e', '📦', 'n', 'Kantor Packing', 'nama', siapa),
    'teks', '↩️ <b>KODE BARANG DIBATALKAN</b>' || E'\n' || public._tg_esc(v || ' · ' || nm) || E'\nKode ini belum pernah dipakai dan sudah dihapus dari daftar barang.\n\n<i>' || to_char(kini at time zone 'Asia/Makassar', 'DD/MM/YYYY HH24:MI') || '</i>'));
  return json_build_object('ok', true, 'pesan', 'Kode ' || v || ' ' || nm || ' sudah dibatalkan.');
end $f$;
revoke all on function public.kp_kode_baru_batal(text) from public, anon;
grant execute on function public.kp_kode_baru_batal(text) to authenticated;

do $do$
declare d text := pg_get_functiondef('public.kp_produk_baru_daftar'::regproc); a text := '''daftarkan'', ';
begin
  if position(a in d) = 0 then raise exception 'tempat sisip'; end if;
  execute replace(d, a, '''kodeBaru'', (select coalesce(json_agg(json_build_object(''k'', upper(btrim(l.kode)), ''n'', l.nama_barang, ''w'', l.waktu, ''oleh'', l.oleh) order by l.waktu desc), ''[]'') from md_ubah_log l where l.jenis = ''Barang baru'' and l.alasan like ''Produk baru dari Gudang Utama%'' and l.waktu > now() - interval ''7 days'' and exists (select 1 from barang_order o where upper(btrim(o.kode)) = upper(btrim(l.kode)))), ''daftarkan'', ');
end $do$;

-- Riwayat kode yang dibatalkan tetap disimpan, tapi jenisnya jadi 'Dibatalkan' supaya HPP-nya tidak terbaca lagi (_mde_hpp_kini membaca jenis 'HPP' dan 'Barang baru').
do $do$
declare d text := pg_get_functiondef('public.kp_kode_baru_batal'::regproc);
  a text := $a$  delete from md_ubah_log where jenis = 'HPP' and upper(btrim(kode)) = v;   -- supaya HPP-nya tidak menempel kalau nomor kode ini dipakai barang lain
  update md_ubah_log set alasan = left('Dibatalkan. ' || alasan, 300) where jenis = 'Barang baru' and upper(btrim(kode)) = v;$a$;
  b text := $b$  update md_ubah_log set alasan = left(jenis || ' (dibatalkan). ' || coalesce(alasan, ''), 300), jenis = 'Dibatalkan' where jenis in ('HPP', 'Barang baru') and upper(btrim(kode)) = v;   -- HPP-nya tidak boleh menempel kalau nomor kode ini dipakai barang lain$b$;
begin
  if position(a in d) = 0 then raise exception 'tempat ganti tidak ketemu'; end if;
  execute replace(d, a, b);
end $do$;
