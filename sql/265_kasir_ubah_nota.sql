-- 265 (5 Des 2026): kasir bisa mengubah ongkos kirim (dan metode bayar) nota yang sudah disimpan,
-- misalnya pembeli minta dikirim Gojek dan mentransfer harga barang + ongkir sekaligus.
-- Barang tidak bisa diubah di sini (stok). Maksimal 3 hari ke belakang dan tidak di bulan yang sudah tutup buku.
create or replace function public.kasir_ubah_nota(p jsonb)
returns jsonb language plpgsql security definer set search_path to '' as $fn$
declare
  v_toko text := public.kasir_toko_saya(p->>'toko');
  v_no text := left(btrim(coalesce(p->>'no_nota', '')), 40);
  v_alasan text := left(btrim(regexp_replace(coalesce(p->>'alasan', ''), '\s+', ' ', 'g')), 150);
  v_hari date := (now() at time zone 'Asia/Makassar')::date;
  v_ongkir bigint; v_metode text; n public.kasir_nota; r record; satu bigint; ket text;
begin
  if v_toko is null then return jsonb_build_object('ok', false, 'pesan', 'Akun ini tidak punya akses kasir.'); end if;
  if length(v_alasan) < 3 then return jsonb_build_object('ok', false, 'pesan', 'Tulis alasan perubahan (misalnya: pembeli minta kirim Gojek, ongkir ditransfer).'); end if;
  begin v_ongkir := nullif(btrim(coalesce(p->>'ongkir', '')), '')::bigint; exception when others then v_ongkir := -1; end;
  if v_ongkir is null or v_ongkir < 0 or v_ongkir > 100000000 then return jsonb_build_object('ok', false, 'pesan', 'Ongkos kirim tidak valid.'); end if;
  v_metode := case lower(btrim(coalesce(p->>'metode', ''))) when 'tunai' then 'Tunai' when 'qris' then 'QRIS' when '' then null else 'x' end;
  if v_metode = 'x' then return jsonb_build_object('ok', false, 'pesan', 'Metode bayar hanya Tunai atau QRIS.'); end if;
  perform pg_advisory_xact_lock(hashtext('kasir_nota|' || v_no));
  select * into n from public.kasir_nota where no_nota = v_no and toko = v_toko for update;
  if n.id is null then return jsonb_build_object('ok', false, 'pesan', 'Nota ' || v_no || ' tidak ditemukan.'); end if;
  if n.tanggal < v_hari - 3 then return jsonb_build_object('ok', false, 'pesan', 'Nota lebih dari 3 hari tidak bisa diubah dari kasir. Minta manajemen Moscow Supplies mengoreksinya.'); end if;
  if public._tb_tolak(to_char(n.tanggal, 'YYYY-MM-DD')) <> '' then return jsonb_build_object('ok', false, 'pesan', 'Bulan nota ini sudah tutup buku. Minta manajemen Moscow Supplies mengoreksinya.'); end if;
  v_metode := coalesce(v_metode, n.metode);
  if v_ongkir = coalesce(n.ongkir, 0) and v_metode = n.metode then return jsonb_build_object('ok', false, 'pesan', 'Tidak ada yang berubah.'); end if;
  ket := 'Diubah kasir ' || to_char(now() at time zone 'Asia/Makassar', 'DD/MM HH24:MI') || ': ongkir ' || coalesce(n.ongkir, 0) || ' → ' || v_ongkir
    || (case when v_metode <> n.metode then ', metode ' || n.metode || ' → ' || v_metode else '' end) || '. ' || v_alasan;
  update public.kasir_nota set ongkir = v_ongkir, metode = v_metode,
         catatan_proses = left(coalesce(catatan_proses || ' | ', '') || ket, 500) where id = n.id;
  -- ongkir disimpan di baris pertama nota (sama seperti kasir_simpan)
  select min(id) into satu from public.toko_jual_log where no_nota = v_no and toko = v_toko;
  for r in select id, baris_sheet bs, ongkir from public.toko_jual_log where no_nota = v_no and toko = v_toko loop
    if coalesce(r.ongkir, 0) <> (case when r.id = satu and v_ongkir > 0 then v_ongkir else 0 end) then
      if r.bs is not null then perform public._ubah_catat('toko_jual_log', r.id, array['ongkir']); end if;
      update public.toko_jual_log set ongkir = (case when id = satu and v_ongkir > 0 then v_ongkir end) where id = r.id;
    end if;
  end loop;
  if v_metode <> n.metode then
    for r in select id, baris_sheet bs from public.toko_nota_bayar where no_nota = v_no and toko = v_toko loop
      if r.bs is not null then perform public._ubah_catat('toko_nota_bayar', r.id, array['metode']); end if;
      update public.toko_nota_bayar set metode = v_metode where id = r.id;
    end loop;
  end if;
  select * into n from public.kasir_nota where id = n.id;
  return jsonb_build_object('ok', true, 'pesan', 'Nota ' || v_no || ' diubah. Total sekarang Rp ' || to_char(n.total + n.ongkir, 'FM999G999G999') || '.', 'nota', to_jsonb(n));
end $fn$;
revoke all on function public.kasir_ubah_nota(jsonb) from public, anon;
grant execute on function public.kasir_ubah_nota(jsonb) to authenticated;
