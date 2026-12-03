-- 259 (3 Des 2026): bukti bayar yang REKENINGNYA BEDA dengan catatan Purchasing.
-- Kasus: Purchasing mencatat 4 pesanan sebagai satu pengeluaran ShopeePay, padahal salah satunya (bubble wrap)
-- dibayar transfer BCA dari Rekening Belanja. Admin Accounting dulu langsung menganggap "cocok" (saldo jadi salah).
-- Sekarang: Admin Accounting menunjukkan bedanya, lalu tombol "Pisahkan" memindahkan bagian itu ke rekening yang benar.

-- 1) bb_barang ikut mengirim rekening dan total transaksi accounting-nya
create or replace function public.bb_barang(p_tanggal date)
 returns jsonb language sql stable security definer set search_path to 'public'
as $function$
  select coalesce(jsonb_agg(jsonb_build_object('pg', z.no, 'n', z.n, 'v', z.v, 'tr', z.tr,
           'akun', (select l.akun from acc_log l where btrim(l.no) = z.tr limit 1),
           'tot', (select l.nominal from acc_log l where btrim(l.no) = z.tr limit 1)) order by z.v desc), '[]')
    from (
      select btrim(a.no) no, left(coalesce(a.nama, ''), 40) n,
             replace(substring(a.ref_po_supplier from 'Rp ([0-9.]+)'), '.', '')::numeric v,
             coalesce(
               (select btrim(l.no) from acc_log l where l.pengisi ilike 'purchasing:%' and coalesce(l.status, 'Aktif') <> 'Batal'
                  and l.keterangan like '%' || btrim(a.no) || '%' order by l.id desc limit 1),
               (select btrim(l.no) from acc_log l where l.pengisi ilike 'purchasing:%' and coalesce(l.status, 'Aktif') <> 'Batal'
                  and l.tanggal = (a.waktu_pesan at time zone 'Asia/Makassar')::date
                  and l.keterangan ilike 'Belanja lokal ' || btrim(split_part(a.ref_po_supplier, ' · ', array_length(string_to_array(a.ref_po_supplier, ' · '), 1))) || '%'
                  order by l.id limit 1)) tr
        from pengadaan_ajuan a
       where a.ref_po_supplier like 'Dibayar Viory%' and a.ref_po_supplier ~ 'Rp [0-9.]+'
         and (a.waktu_pesan at time zone 'Asia/Makassar')::date between p_tanggal - 7 and p_tanggal + 2
    ) z where z.v > 0 and z.tr is not null;
$function$;

-- 2) pisahkan bagian catatan Purchasing ke rekening yang benar (sekali jalan, aman diklik dua kali)
create or replace function public.bb_pisah_akun(p_id bigint, p_tr text, p_v numeric, p_akun text, p_ket text, p_ikut bigint[], p_oleh text)
 returns json language plpgsql security definer set search_path to 'public'
as $function$
declare b record; l record; baru text; x bigint; v numeric := round(coalesce(p_v, 0));
begin
  select * into b from bb_bukti where id = p_id for update;
  if b.id is null then return json_build_object('ok', false, 'pesan', 'Bukti tidak ditemukan.'); end if;
  if b.status in ('dicatat', 'cocok', 'sama', 'bukan') then return json_build_object('ok', false, 'pesan', 'Bukti ini sudah diproses.'); end if;
  if coalesce(p_akun, '') = '' or not exists (select 1 from acc_akun where nama_akun = p_akun) then
    return json_build_object('ok', false, 'pesan', 'Rekening belum dipilih.'); end if;
  select * into l from acc_log where btrim(no) = btrim(p_tr) and status = 'Aktif' for update;
  if l.no is null then return json_build_object('ok', false, 'pesan', 'Catatan ' || p_tr || ' tidak ditemukan.'); end if;
  if v <= 0 or v > l.nominal + 1000 then return json_build_object('ok', false, 'pesan', 'Nominal bukti tidak sesuai catatan.'); end if;

  if l.akun = p_akun then
    baru := btrim(l.no);
  elsif v >= l.nominal - 1000 then
    -- seluruh catatan memang dibayar dari rekening lain: cukup rekeningnya yang dibetulkan
    update acc_log set akun = p_akun,
      keterangan = left(keterangan || ' [rekening dibetulkan ' || l.akun || ' -> ' || p_akun || ', bukti #' || p_id || ']', 300)
     where id = l.id;
    baru := btrim(l.no);
  else
    update acc_log set nominal = nominal - v,
      keterangan = left(keterangan || ' [' || coalesce(nullif(p_ket, ''), 'sebagian') || ' Rp' || to_char(v, 'FM999G999G999') || ' dipisah ke ' || p_akun || ', bukti #' || p_id || ']', 300)
     where id = l.id;
    baru := public._acc_keluar(to_char(coalesce(b.tanggal, l.tanggal), 'YYYY-MM-DD'), p_akun, l.kategori,
      left('Belanja lokal ' || coalesce(nullif(p_ket, ''), 'barang') || ' (dipisah dari ' || btrim(l.no) || ', dibayar dari ' || p_akun || ') [Telegram: ' || coalesce(b.pengirim, '') || ']', 250),
      v, 'telegram: ' || coalesce(nullif(p_oleh, ''), b.pengirim, ''));
  end if;

  -- bukti lain yang ikut (invoice pasangannya / kiriman ulang) dipindah ke catatan yang benar
  foreach x in array coalesce(p_ikut, '{}') loop
    if x <> p_id then
      delete from acc_bukti where bukti_id = x and btrim(acc_no) = btrim(l.no) and baru <> btrim(l.no);
      insert into acc_bukti (acc_no, bukti_id) values (baru, x) on conflict do nothing;
      update bb_bukti set acc_no = baru, diubah = now() where id = x and status in ('cocok', 'sama');
    end if;
  end loop;
  perform public.bb_tempel(p_id, array[baru]);
  return json_build_object('ok', true, 'baru', baru, 'lama', btrim(l.no), 'akun_lama', l.akun, 'sisa', l.nominal - case when baru = btrim(l.no) then 0 else v end);
end $function$;

revoke all on function public.bb_pisah_akun(bigint, text, numeric, text, text, bigint[], text) from public, anon, authenticated;
grant execute on function public.bb_pisah_akun(bigint, text, numeric, text, text, bigint[], text) to service_role;
