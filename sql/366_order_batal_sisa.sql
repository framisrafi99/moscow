-- 366: Batalkan sisa order yang tidak jadi dikirim (hanya manajemen). Jumlah order disamakan dengan yang sudah dikirim, lalu status menjadi Dikirim supaya tokonya bisa konfirmasi terima.
-- Stok tidak berubah: sisa itu memang belum pernah keluar dari Gudang Utama.
do $do$
declare d text := pg_get_functiondef('public.order_kemas_daftar()'::regprocedure); e text;
begin
  if position('''mgmt''' in d) > 0 then return; end if;
  e := replace(d, $a$'mode', public._order_kemas_mode(),$a$, $b$'mode', public._order_kemas_mode(), 'mgmt', coalesce(public.peran_saya(), '') = 'manajemen',$b$);
  if e = d then raise exception 'order_kemas_daftar berubah, periksa dulu'; end if;
  execute e;
end $do$;

create or replace function public.order_batal_sisa(p_no text)
returns json language plpgsql security definer set search_path to 'public' as $$
declare no_ text := public._rapi_spasi(p_no, 40); st text; x record; kj jsonb; kw text; baru numeric; ada numeric; rinci jsonb := '[]'; minta numeric := 0; setuju numeric := 0; lama_rp numeric := 0; baru_rp numeric := 0; ket text;
begin
  if coalesce(public.peran_saya(), '') <> 'manajemen' then return json_build_object('ok', false, 'pesan', 'Hanya manajemen Moscow Supplies yang bisa membatalkan sisa order.'); end if;
  perform pg_advisory_xact_lock(hashtext('staf|gudang_log')); perform pg_advisory_xact_lock(hashtext('toko|order_log'));
  select z.st into st from public._order_isi(no_, null) z limit 1;
  if st is null then return json_build_object('ok', false, 'pesan', 'Order ' || no_ || ' tidak ditemukan.'); end if;
  if st <> 'Disetujui' then return json_build_object('ok', false, 'pesan', 'Order ' || no_ || ' sudah berstatus ' || st || ', tidak ada sisa yang perlu dibatalkan.'); end if;
  kj := public._gd_kirim_order(no_);
  if not exists (select 1 from jsonb_each_text(kj) j where j.value::numeric > 0) then return json_build_object('ok', false, 'pesan', 'Belum ada barang yang dikirim. Untuk membatalkan seluruh order, pakai tombol Batalkan di Master Data.'); end if;
  for x in select id, baris_sheet bs, upper(btrim(coalesce(kode, ''))) kode, coalesce(nama, '') nama, coalesce(qty, 0) qty, coalesce(harga, 0) harga, coalesce(diskon_persen, 0) dp, coalesce(total, 0) total
             from order_log where btrim(coalesce(no_order, '')) = no_ order by baris_sheet nulls last, id loop
    kw := split_part(x.kode, '-', 1) || '|' || case when position('-' in x.kode) > 0 then public._rapi_warna(substr(x.kode, position('-' in x.kode) + 1)) else '' end;
    ada := greatest(0, coalesce((kj ->> kw)::numeric, 0)); baru := least(x.qty, ada); kj := kj || jsonb_build_object(kw, ada - baru);
    minta := minta + x.qty; setuju := setuju + baru; lama_rp := lama_rp + x.total;
    if x.bs is not null then perform public._ubah_catat('order_log', x.id, case when baru <> x.qty then array['qty', 'subtotal', 'nilai_diskon', 'total', 'status'] else array['status'] end); end if;
    if baru <> x.qty then
      rinci := rinci || jsonb_build_object('k', x.kode, 'n', x.nama, 'minta', x.qty, 'setuju', baru);
      update order_log set qty = baru, subtotal = baru * x.harga, nilai_diskon = round(baru * x.harga * x.dp / 100), total = baru * x.harga - round(baru * x.harga * x.dp / 100), status = 'Dikirim' where id = x.id;
    else update order_log set status = 'Dikirim' where id = x.id; end if;
  end loop;
  select coalesce(sum(total), 0) into baru_rp from order_log where btrim(coalesce(no_order, '')) = no_;
  ket := 'Sisa ' || public._gd_fmt(minta - setuju) || ' pcs dibatalkan manajemen Moscow Supplies: ' || (select string_agg((v ->> 'n') || ' ' || public._gd_fmt((v ->> 'minta')::numeric - (v ->> 'setuju')::numeric), ', ') from jsonb_array_elements(rinci) v);
  insert into order_proses (waktu, no_order, aksi, oleh, catatan, detail) values (now(), no_, 'Dikoreksi', public._mgmt_nama(), left(ket, 300), jsonb_build_object('minta', minta, 'setuju', setuju, 'items', rinci)::text);
  return json_build_object('ok', true, 'batal', minta - setuju, 'kirim', setuju, 'lama', lama_rp, 'baru', baru_rp, 'bayar', exists (select 1 from order_kuitansi q where q.no_order = no_),
    'pesan', public._gd_fmt(minta - setuju) || ' pcs dibatalkan. Order sekarang ' || public._gd_fmt(setuju) || ' pcs, sesuai yang dikirim.');
end $$;
revoke all on function public.order_batal_sisa(text) from public, anon;
grant execute on function public.order_batal_sisa(text) to authenticated;
