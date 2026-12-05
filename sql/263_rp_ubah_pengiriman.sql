-- 263 (5 Des 2026): Pantau pengiriman: ubah jumlah request toko/consignment yang sudah disetujui
-- (termasuk yang sebagian sudah dikirim). Jumlah baru tidak boleh di bawah yang sudah keluar dari gudang.
create or replace function public.rp_rincian(p_no text)
returns json language plpgsql stable security definer set search_path to 'public' as $$
declare v_no text := public._op_teks(p_no, 40); sudah jsonb; hasil jsonb := '[]'; x record; kw text; k numeric; st text;
begin
  if (select public.peran_saya()) is distinct from 'manajemen' then return json_build_object('ok', false, 'pesan', 'Akses ditolak.'); end if;
  select btrim(coalesce(status, '')) into st from order_log where btrim(coalesce(no_order, '')) = v_no and btrim(coalesce(tipe, '')) = 'Consignment' order by baris_sheet nulls last, id limit 1;
  if st is null then return json_build_object('ok', false, 'pesan', 'Request ' || v_no || ' tidak ditemukan.'); end if;
  sudah := public._gd_kirim_order(v_no);
  for x in select id, upper(btrim(coalesce(kode, ''))) kk, coalesce(nama, '') nama, coalesce(qty, 0) qty from order_log where btrim(coalesce(no_order, '')) = v_no order by baris_sheet nulls last, id loop
    kw := case when position('-' in x.kk) = 0 then x.kk || '|' else left(x.kk, position('-' in x.kk) - 1) || '|' || public._rapi_warna(substr(x.kk, position('-' in x.kk) + 1)) end;
    k := least(x.qty, greatest(0, coalesce((sudah ->> kw)::numeric, 0)));
    sudah := sudah || jsonb_build_object(kw, coalesce((sudah ->> kw)::numeric, 0) - k);
    hasil := hasil || jsonb_build_array(jsonb_build_object('id', x.id, 'k', x.kk, 'n', x.nama, 'q', x.qty, 'kirim', k));
  end loop;
  return json_build_object('ok', true, 'st', st, 'items', hasil);
end $$;

create or replace function public.rp_ubah(p_no text, p_items jsonb, p_alasan text)
returns json language plpgsql security definer set search_path to 'public' as $$
#variable_conflict use_column
declare
  v_no text := public._op_teks(p_no, 40); v_alasan text := public._op_teks(p_alasan, 200);
  pertama record; x record; peta jsonb := '{}'; it jsonb; s text; baru numeric; kw text; kd text; w text; ada numeric;
  sudah jsonb; kirim numeric; sedia jsonb; rinci jsonb := '[]'; ubah int := 0; lama_t numeric := 0; baru_t numeric := 0; kini timestamptz := now(); ringkas text; teks text;
begin
  if (select public.peran_saya()) is distinct from 'manajemen' then return json_build_object('ok', false, 'pesan', 'Akses ditolak.'); end if;
  if v_no = '' or p_items is null or jsonb_typeof(p_items) <> 'array' then return json_build_object('ok', false, 'pesan', 'Permintaan tidak lengkap.'); end if;
  if length(v_alasan) < 3 then return json_build_object('ok', false, 'pesan', 'Tulis alasan perubahan jumlah.'); end if;
  perform pg_advisory_xact_lock(hashtext('toko|order_log'));
  select id, btrim(coalesce(status, '')) st, btrim(coalesce(pelanggan, '')) pl, btrim(coalesce(tipe, '')) tp into pertama
    from order_log where btrim(coalesce(no_order, '')) = v_no order by baris_sheet nulls last, id limit 1;
  if pertama.pl is null or pertama.tp <> 'Consignment' then return json_build_object('ok', false, 'pesan', 'Request ' || v_no || ' tidak ditemukan.'); end if;
  if pertama.st <> 'Disetujui' then return json_build_object('ok', false, 'pesan', 'Jumlah hanya bisa diubah selama request berstatus Disetujui (sekarang ' || pertama.st || '). Muat ulang.'); end if;
  for it in select value from jsonb_array_elements(p_items) loop
    s := btrim(coalesce(it ->> 'q', ''));
    if s !~ '^\d{1,7}$' then return json_build_object('ok', false, 'pesan', 'Jumlah harus bilangan bulat, minimal 0.'); end if;
    peta := peta || jsonb_build_object(coalesce(it ->> 'id', ''), s::numeric);
  end loop;
  sudah := public._gd_kirim_order(v_no); sedia := public._gd_tersedia();
  begin  -- subtransaksi: kalau satu barang gagal, semua perubahan dibatalkan
  for x in select id, baris_sheet bs, upper(btrim(coalesce(kode, ''))) kk, coalesce(nama, '') nama, coalesce(qty, 0) qty, coalesce(harga, 0) harga, coalesce(diskon_persen, 0) dp
             from order_log where btrim(coalesce(no_order, '')) = v_no order by baris_sheet nulls last, id loop
    kw := case when position('-' in x.kk) = 0 then x.kk || '|' else left(x.kk, position('-' in x.kk) - 1) || '|' || public._rapi_warna(substr(x.kk, position('-' in x.kk) + 1)) end;
    kirim := least(x.qty, greatest(0, coalesce((sudah ->> kw)::numeric, 0)));
    sudah := sudah || jsonb_build_object(kw, coalesce((sudah ->> kw)::numeric, 0) - kirim);
    baru := case when peta ? x.id::text then (peta ->> x.id::text)::numeric else x.qty end;
    lama_t := lama_t + x.qty; baru_t := baru_t + baru;
    if baru = x.qty then continue; end if;
    if baru < kirim then raise exception '% sudah terkirim % pcs, jadi jumlahnya tidak bisa dikurangi di bawah itu.', x.nama, public._gd_fmt(kirim); end if;
    if baru > x.qty then
      kd := split_part(x.kk, '-', 1); w := case when position('-' in x.kk) > 0 then public._rapi_warna(substr(x.kk, position('-' in x.kk) + 1)) else '' end;
      ada := coalesce((sedia ->> (kd || '|' || w))::numeric, 0);
      if baru - x.qty > ada and not public._brg_produksi(kd) then
        raise exception 'Stok Gudang Utama untuk % tinggal % pcs, jadi tidak bisa ditambah % pcs.', x.nama, public._gd_fmt(ada), public._gd_fmt(baru - x.qty);
      end if;
    end if;
    ubah := ubah + 1;
    rinci := rinci || jsonb_build_object('k', x.kk, 'n', x.nama, 'lama', x.qty, 'baru', baru);
    if x.bs is not null then perform public._ubah_catat('order_log', x.id, array['qty', 'subtotal', 'nilai_diskon', 'total']); end if;
    update order_log set qty = baru, subtotal = baru * x.harga, nilai_diskon = round(baru * x.harga * x.dp / 100),
           total = baru * x.harga - round(baru * x.harga * x.dp / 100) where id = x.id;
  end loop;
  if ubah = 0 then raise exception 'Tidak ada jumlah yang berubah.'; end if;
  if baru_t <= 0 then raise exception 'Semua jumlah 0. Pakai tombol Batalkan.'; end if;
  ringkas := 'Diubah manajemen Moscow Supplies: ' || public._gd_fmt(lama_t) || ' → ' || public._gd_fmt(baru_t) || ' pcs. ' || v_alasan;
  insert into order_proses (waktu, no_order, aksi, oleh, catatan, detail)
  values (kini, v_no, 'Diubah', (public._mgmt_nama() || ''), left(ringkas, 300), jsonb_build_object('lama', lama_t, 'baru', baru_t, 'items', rinci)::text);
  teks := '✏️ <b>REQUEST DIUBAH</b> ' || public._tg_esc(v_no) || E'\n' || public._tg_esc(pertama.pl)
    || E'\nJumlah ' || public._gd_fmt(lama_t) || ' → <b>' || public._gd_fmt(baru_t) || ' pcs</b>'
    || coalesce(E'\n' || (select string_agg('• ' || public._tg_esc(v ->> 'n') || ': ' || (v ->> 'lama') || ' → ' || (v ->> 'baru'), E'\n') from (select v from jsonb_array_elements(rinci) v limit 25) z), '')
    || E'\nAlasan: ' || public._tg_esc(v_alasan);
  insert into efek_antre (jenis, data) values ('tg', jsonb_build_object('teks', teks, 'asal', jsonb_build_object('e', '🔑', 'n', (public._mgmt_nama() || ''))));
  exception when others then return json_build_object('ok', false, 'pesan', sqlerrm);
  end;
  return json_build_object('ok', true, 'no', v_no, 'pesan', 'Request ' || v_no || ' diubah: ' || public._gd_fmt(lama_t) || ' → ' || public._gd_fmt(baru_t) || ' pcs.');
end $$;
revoke all on function public.rp_rincian(text) from public, anon;
revoke all on function public.rp_ubah(text, jsonb, text) from public, anon;
grant execute on function public.rp_rincian(text) to authenticated;
grant execute on function public.rp_ubah(text, jsonb, text) to authenticated;
