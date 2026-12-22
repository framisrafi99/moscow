-- 358 (23 Des 2026): Kemas paket - produk yang jumlahnya lebih dari 1 harus dihitung dan diketik (h) sebelum paket bisa selesai.
-- Label barang yang sama nomornya sama, jadi satu botol yang discan dua kali tidak bisa dibedakan dari dua botol. Hitungan tangan menutup celah itu.
-- 2-9 pcs: scan tiap barang + hitung. 10 pcs ke atas: scan labelnya minimal sekali + hitung. Dijaga di server, bukan hanya di layar.
create or replace function public.kp_isi_selesai(p_kode text, p_hitung jsonb, p_salah integer default 0)
returns json language plpgsql security definer set search_path to 'public' as $$
declare v text := upper(regexp_replace(coalesce(p_kode, ''), '\s+', '', 'g')); d jsonb; b jsonb; p jsonb; q int; s int; m int; h int; tm int := 0; tq int := 0; n int := 0; r int; siapa text; nm text; pertama boolean := true;
begin
  if not public._kp_boleh() then raise exception 'Akses ditolak.'; end if;
  perform pg_advisory_xact_lock(hashtext('kp_isi:' || v));
  d := public._kp_isi_cari(v);
  if not exists (select 1 from jsonb_array_elements(d -> 'pesanan') e where e ->> 'tahap' <> 'batal') then
    return json_build_object('hasil', case when jsonb_array_length(d -> 'pesanan') = 0 then 'tidak_ada' else 'batal' end);
  end if;
  for b in select * from jsonb_array_elements(d -> 'barang') loop
    q := (b ->> 'q')::int; nm := btrim(coalesce(b ->> 'k', b ->> 'n') || ' ' || coalesce(b ->> 'w', ''));
    s := coalesce((p_hitung -> (b ->> 'id') ->> 's')::int, 0); m := coalesce((p_hitung -> (b ->> 'id') ->> 'm')::int, 0); h := (p_hitung -> (b ->> 'id') ->> 'h')::int;
    if s < 0 or m < 0 or (q < 10 and s + m <> q) or (q >= 10 and s + m < 1) then
      return json_build_object('hasil', 'kurang', 'pesan', 'Isi paket belum cocok: ' || nm || ' harus ' || q || ', tercatat ' || (s + m) || '.');
    end if;
    if q > 1 and h is null then return json_build_object('hasil', 'kurang', 'pesan', nm || ' belum dihitung. Kalau kotak hitungnya tidak muncul, tekan Refresh aplikasi.'); end if;
    if q > 1 and h <> q then return json_build_object('hasil', 'kurang', 'pesan', 'Hitungan ' || nm || ' belum cocok. Hitung ulang.'); end if;
    tm := tm + case when q < 10 then m when s = 0 then q else 0 end; tq := tq + q;
  end loop;
  if tq = 0 then return json_build_object('hasil', 'kosong', 'pesan', 'Pesanan ini tidak punya daftar barang.'); end if;
  siapa := coalesce((select nama from pengguna where aktif and email = lower(coalesce(auth.jwt() ->> 'email', '')) limit 1), auth.jwt() ->> 'email');
  for p in select * from jsonb_array_elements(d -> 'pesanan') e where e ->> 'tahap' <> 'batal' loop
    insert into kp_isi (platform, no_pesanan, resi, jumlah, manual, salah, isi, oleh)
    values (p ->> 'platform', p ->> 'no', p ->> 'resi', case when pertama then tq else 0 end, case when pertama then tm else 0 end,
            case when pertama then greatest(0, least(coalesce(p_salah, 0), 999)) else 0 end, case when pertama then p_hitung end, siapa)
    on conflict (platform, no_pesanan) do nothing;
    get diagnostics r = row_count; n := n + r; pertama := false;
    insert into kp_scan (platform, no_pesanan, resi, oleh) values (p ->> 'platform', p ->> 'no', p ->> 'resi', siapa) on conflict (platform, no_pesanan) do nothing;
  end loop;
  return json_build_object('hasil', case when n > 0 then 'ok' else 'sudah' end, 'jumlah', tq, 'manual', tm);
end $$;

-- 'hitung' = hitungan tangan tidak cocok dengan pesanan (ikut tercatat sebagai kesalahan yang berhasil dicegah).
create or replace function public.kp_isi_catat_salah(p_resi text, p_jenis text, p_barcode text)
returns void language plpgsql security definer set search_path to 'public' as $$
begin
  if not public._kp_boleh() then raise exception 'Akses ditolak.'; end if;
  if p_jenis not in ('salah', 'lebih', 'hitung') then return; end if;
  insert into kp_isi_salah (resi, jenis, barcode, kode, warna, platform, no_pesanan, oleh)
  select left(p_resi, 60), p_jenis, left(p_barcode, 20), b.kode, b.warna, k.platform, k.no_pesanan,
         coalesce((select nama from pengguna where aktif and email = lower(coalesce(auth.jwt() ->> 'email', '')) limit 1), auth.jwt() ->> 'email')
    from (select 1) x left join barang_barcode b on b.barcode = p_barcode
    left join lateral (select platform, no_pesanan from mp_api_pesanan_kirim where upper(resi) = upper(p_resi) limit 1) k on true;
end $$;

-- Cek ulang paket yang sudah selesai: catatan isinya dibuka lagi (riwayatnya tetap di mp_api_log). Paket yang sudah diambil kurir tidak bisa.
create or replace function public.kp_isi_ulang(p_kode text)
returns json language plpgsql security definer set search_path to 'public' as $$
declare v text := upper(regexp_replace(coalesce(p_kode, ''), '\s+', '', 'g')); siapa text; r record; n int := 0;
begin
  if not public._kp_boleh() then raise exception 'Akses ditolak.'; end if;
  perform pg_advisory_xact_lock(hashtext('kp_isi:' || v));
  siapa := coalesce((select nama from pengguna where aktif and email = lower(coalesce(auth.jwt() ->> 'email', '')) limit 1), auth.jwt() ->> 'email');
  if exists (select 1 from mp_api_pesanan p left join mp_api_pesanan_kirim k on k.platform = p.platform and k.no_pesanan = p.no_pesanan
              where (p.no_pesanan = v or upper(k.resi) = v) and public._kp_tahap(p.platform, p.status) = 'jalan') then
    return json_build_object('ok', false, 'pesan', 'Paket ini sudah diambil kurir, jadi tidak bisa dicek ulang.');
  end if;
  for r in select i.* from kp_isi i join mp_api_pesanan p on p.platform = i.platform and p.no_pesanan = i.no_pesanan left join mp_api_pesanan_kirim k on k.platform = p.platform and k.no_pesanan = p.no_pesanan
            where p.no_pesanan = v or upper(k.resi) = v loop
    insert into mp_api_log (platform, kejadian, berhasil, rincian) values (r.platform, 'isi_ulang', true, r.no_pesanan || '; dibuka ' || coalesce(siapa, '-') || '; tadinya selesai ' || to_char(r.waktu at time zone 'Asia/Makassar', 'DD/MM HH24:MI') || ' oleh ' || coalesce(r.oleh, '-'));
    delete from kp_isi where platform = r.platform and no_pesanan = r.no_pesanan;
    delete from kp_scan s where s.platform = r.platform and s.no_pesanan = r.no_pesanan and not exists (select 1 from kp_keluar o where o.platform = r.platform and o.no_pesanan = r.no_pesanan);
    n := n + 1;
  end loop;
  return json_build_object('ok', n > 0, 'pesan', case when n = 0 then 'Paket ini belum pernah dicek.' end);
end $$;
revoke all on function public.kp_isi_ulang(text) from public, anon;
grant execute on function public.kp_isi_ulang(text) to authenticated;
