-- 275 (9 Des 2026): ongkir kurir di nota kasir Toko Offline otomatis mengurangi Kas Toko Offline.
-- Kasus: pembeli bayar QRIS/transfer (termasuk ongkir) -> uangnya masuk Rekening PT, tapi kurir dibayar tunai dari laci,
-- sehingga uang tunai tercatat tidak berkurang. Sekarang setiap nota Toko Offline dengan ongkir > 0 membuat satu catatan
-- Keluar dari Kas Toko Offline (kategori Ongkos kirim & ekspedisi). Kalau ongkir nota diubah (kasir_ubah_nota) catatannya ikut
-- berubah; kalau ongkir jadi 0, catatannya dibatalkan. Satu nota = satu catatan (tidak bisa dobel).
create or replace function public._kasir_ongkir_kas()
returns trigger language plpgsql security definer set search_path to 'public' as $fn$
declare v_no text; ada record; ket text;
begin
  if new.toko <> 'Toko Offline' then return new; end if;
  if tg_op = 'UPDATE' and coalesce(new.ongkir, 0) = coalesce(old.ongkir, 0) and coalesce(new.metode, '') = coalesce(old.metode, '') then return new; end if;
  perform pg_advisory_xact_lock(hashtext('kasir_ongkir|' || new.no_nota));
  select id, no, status into ada from acc_log where keterangan like 'Ongkir kurir nota ' || new.no_nota || ' %' order by id desc limit 1;
  ket := 'Ongkir kurir nota ' || new.no_nota || ' dibayar tunai dari laci Toko Offline (pembeli bayar ' || coalesce(nullif(new.metode, ''), '-') || ')';
  if coalesce(new.ongkir, 0) > 0 then
    if ada.id is not null then
      update acc_log set nominal = new.ongkir, keterangan = ket, status = 'Aktif' where id = ada.id;
    elsif public._tb_tolak(to_char(new.tanggal, 'YYYY-MM-DD')) = '' then
      v_no := public._acc_no_baru();
      insert into acc_log (no, tanggal, jenis, akun, kategori, keterangan, nominal, waktu_input, pengisi, status)
      values (v_no, new.tanggal, 'Keluar', 'Kas Toko Offline', 'Ongkos kirim & ekspedisi', ket, new.ongkir, now(), 'otomatis: kasir Toko Offline', 'Aktif');
    end if;
  elsif ada.id is not null and ada.status = 'Aktif' then
    update acc_log set status = 'Batal' where id = ada.id;
  end if;
  return new;
end $fn$;
drop trigger if exists kasir_ongkir_kas on public.kasir_nota;
create trigger kasir_ongkir_kas after insert or update of ongkir, metode on public.kasir_nota
  for each row execute function public._kasir_ongkir_kas();

-- toko_kas: ongkir kurir otomatis diberi jenis 'ongkir' supaya tampil sendiri di ringkasan.
do $$
declare d text := pg_get_functiondef('public.toko_kas'::regproc); a text; b text;
begin
  if position('''ongkir''' in d) > 0 then return; end if;
  a := $x$when a.jenis = 'Pindah' and a.keterangan like 'Tukar uang:%' then 'tukar'$x$;
  b := $x$when a.jenis = 'Keluar' and a.keterangan like 'Ongkir kurir nota %' then 'ongkir'
                when a.jenis = 'Pindah' and a.keterangan like 'Tukar uang:%' then 'tukar'$x$;
  if position(a in d) = 0 then raise exception 'toko_kas berubah'; end if;
  execute replace(d, a, b);
end $$;

-- Nota Desember dengan ongkir > 0 yang belum punya catatan: buatkan sekarang.
do $$
declare r record;
begin
  for r in select * from public.kasir_nota k where k.toko = 'Toko Offline' and coalesce(k.ongkir, 0) > 0 and k.tanggal >= '2026-12-01'
             -- hanya nota sesudah penyesuaian kas terakhir yang disetujui (yang sebelumnya sudah ikut terhitung di penyesuaian itu)
             and k.dibuat > coalesce((select max(s.dibuat) from public.kas_sesuai s where s.toko = 'Toko Offline' and s.status = 'Disetujui'), '2026-12-01')
             and not exists (select 1 from public.acc_log a where a.keterangan like 'Ongkir kurir nota ' || k.no_nota || ' %') order by k.id loop
    insert into public.acc_log (no, tanggal, jenis, akun, kategori, keterangan, nominal, waktu_input, pengisi, status)
    values (public._acc_no_baru(), r.tanggal, 'Keluar', 'Kas Toko Offline', 'Ongkos kirim & ekspedisi',
            'Ongkir kurir nota ' || r.no_nota || ' dibayar tunai dari laci Toko Offline (pembeli bayar ' || coalesce(nullif(r.metode, ''), '-') || ')',
            r.ongkir, now(), 'otomatis: kasir Toko Offline', 'Aktif');
  end loop;
end $$;

-- 276: menu Biaya kasir menolak ongkir yang sama (nominal & tanggal) dengan ongkir kurir nota yang sudah otomatis tercatat
-- (lihat migrasi 276_biaya_ongkir_tidak_dobel di Supabase; kecuali keterangan memuat "lain"/"belanja"/"beli").
