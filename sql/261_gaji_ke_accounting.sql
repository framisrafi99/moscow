-- 261 (3 Des 2026): gaji yang dicentang "sudah ditransfer" di Payroll otomatis masuk accounting, dengan hitungan kotor yang benar.
-- Contoh (angka rekaan): THP Rp4jt, potongan kasbon Rp1jt:
--   Keluar  Gaji & upah                    Rp4.000.000  (uang yang ditransfer)
--   Keluar  Gaji & upah                    Rp1.000.000  (potongan kasbon, BUKAN uang keluar)
--   Masuk   Pelunasan piutang / talangan   Rp1.000.000  (kasbon lunas lewat potong gaji, pasangan baris di atas)
-- Saldo rekening hanya berkurang Rp4jt; biaya gaji di laba rugi Rp5jt (benar: kasbonnya dulu dicatat di luar laba rugi).
-- BPJS bagian karyawan tidak ditambahkan di sini: ikut tercatat saat tagihan BPJS dibayar (kategori Gaji & upah).
-- Centang dibatalkan -> catatannya ikut dibatalkan (status Batal). Centang dua kali tidak dobel (gaji_transfer unik per periode + nama).

insert into acc_kategori (jenis, kategori, kelompok)
select 'Masuk', 'Pelunasan piutang / talangan', 'Di luar laba rugi'
 where not exists (select 1 from acc_kategori where kategori = 'Pelunasan piutang / talangan');

create table if not exists public.gaji_acc (
  per text not null,
  nama text not null,
  nos text[] not null,
  waktu timestamptz not null default now(),
  primary key (per, nama)
);
alter table public.gaji_acc enable row level security;
revoke all on public.gaji_acc from anon, authenticated;

-- rekening sumber gaji (bisa diganti manajemen): bawaan Rekening PT, seperti payroll Oktober
insert into bb_atur (kunci, nilai) values ('gaji_rekening', '{"akun": "Rekening PT"}')
on conflict (kunci) do nothing;

create or replace function public._gaji_ke_acc(p_per text, p_nama text, p_jumlah numeric, p_oleh text, p_waktu timestamptz)
 returns text[] language plpgsql security definer set search_path to 'public'
as $function$
declare g record; akun text; tgl date; bln text; nos text[] := '{}'; n text; urut int; kas numeric; bon numeric; tf numeric;
  awalan text := 'TR-' || to_char(now() at time zone 'Asia/Makassar', 'YYMMDD') || '-';
begin
  if exists (select 1 from gaji_acc where per = p_per and nama = btrim(p_nama)) then return null; end if;
  select * into g from gaji_log where periode = '01/' || substr(p_per, 6, 2) || '/' || substr(p_per, 1, 4) and btrim(nama) = btrim(p_nama)
   order by id desc limit 1;
  akun := coalesce((select nilai ->> 'akun' from bb_atur where kunci = 'gaji_rekening'), 'Rekening PT');
  bln := (array['Januari','Februari','Maret','April','Mei','Juni','Juli','Agustus','September','Oktober','November','Desember'])[substr(p_per, 6, 2)::int] || ' ' || substr(p_per, 1, 4);
  -- tanggal = akhir bulan gaji (seperti payroll Oktober); kalau bulan itu sudah tutup buku, tanggal transfer
  tgl := (date_trunc('month', to_date(p_per || '-01', 'YYYY-MM-DD')) + interval '1 month - 1 day')::date;
  if public._tb_tolak(to_char(tgl, 'YYYY-MM-DD')) <> '' then tgl := (coalesce(p_waktu, now()) at time zone 'Asia/Makassar')::date; end if;
  kas := round(coalesce(g.kasbon, 0));
  -- bonus bagi hasil Kenka (Mike / Junior) sudah dicatat sendiri di accounting (kategori Bonus bagi hasil Kenka): tidak dicatat lagi di sini
  bon := case when coalesce(g.catatan, '') ilike '%bagi hasil Kenka%' then round(coalesce(g.bonus, 0)) else 0 end;
  tf := round(coalesce(p_jumlah, g.thp, 0)) - bon;
  if tf > 0 then
  n := public._acc_keluar(to_char(tgl, 'YYYY-MM-DD'), akun, 'Gaji & upah',
    'Payroll ' || bln || ' - THP ' || btrim(p_nama) || ' (transfer)' || case when kas > 0 then '; potongan kasbon ' || translate(to_char(kas, 'FM999G999G999'), ',', '.') || ' dicatat terpisah' else '' end
      || case when bon > 0 then '; bonus Kenka ' || translate(to_char(bon, 'FM999G999G999'), ',', '.') || ' sudah dicatat terpisah' else '' end || ' [Payroll: ' || coalesce(p_oleh, '') || ']',
    tf, 'payroll: ' || coalesce(p_oleh, ''));
  nos := nos || n;
  end if;
  if kas > 0 then
    n := public._acc_keluar(to_char(tgl, 'YYYY-MM-DD'), akun, 'Gaji & upah',
      'Payroll ' || bln || ' - potongan kasbon ' || btrim(p_nama) || ' (bukan uang keluar; pasangan pelunasan kasbon) [Payroll: ' || coalesce(p_oleh, '') || ']',
      kas, 'payroll: ' || coalesce(p_oleh, ''));
    nos := nos || n;
    perform pg_advisory_xact_lock(hashtext('staf|acc_log'));
    urut := public._acc_urut();
    n := awalan || right('00' || (urut + 1)::text, 3);
    insert into acc_log (no, tanggal, jenis, akun, akun_tujuan, kategori, keterangan, nominal, waktu_input, pengisi, status)
    values (n, tgl, 'Masuk', akun, '', 'Pelunasan piutang / talangan',
      left('Kasbon ' || btrim(p_nama) || ' lunas lewat potong gaji ' || bln || ' (bukan uang masuk; pasangan potongan kasbon) [Payroll: ' || coalesce(p_oleh, '') || ']', 190),
      kas, now(), 'payroll: ' || coalesce(p_oleh, ''), 'Aktif');
    nos := nos || n;
  end if;
  insert into gaji_acc (per, nama, nos) values (p_per, btrim(p_nama), nos);
  return nos;
end $function$;

create or replace function public._gaji_transfer_acc()
 returns trigger language plpgsql security definer set search_path to 'public'
as $function$
declare x record;
begin
  if tg_op = 'INSERT' then
    perform public._gaji_ke_acc(new.per, new.nama, new.jumlah, new.oleh, new.waktu);
    return new;
  end if;
  -- centang dibatalkan: catatan accounting gaji itu dibatalkan
  select * into x from gaji_acc where per = old.per and nama = btrim(old.nama);
  if x.per is not null then
    update acc_log set status = 'Batal', waktu_batal = now() where btrim(no) = any (x.nos) and status = 'Aktif';
    delete from gaji_acc where per = old.per and nama = btrim(old.nama);
  end if;
  return old;
end $function$;

drop trigger if exists gaji_transfer_acc on public.gaji_transfer;
create trigger gaji_transfer_acc after insert or delete on public.gaji_transfer
  for each row execute function public._gaji_transfer_acc();
