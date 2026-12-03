-- 260 (3 Des 2026): grup Telegram "Kasbon & Pinjaman" (Mike, manajemen, Junior).
-- Setiap bukti kasbon / pinjaman dicatat ke accounting DAN ke buku pinjaman per orang, supaya sisa per orang selalu terlihat.
-- Jenis:
--   kasbon   : Moscow memberi kasbon karyawan          -> Keluar  'Kasbon karyawan'
--   beri     : Moscow meminjamkan uang ke orang/pihak  -> Keluar  'Piutang / dana talangan'
--   kembali  : orang mengembalikan kasbon / pinjaman   -> Masuk   'Pelunasan piutang / talangan' (tunai / transfer)
--   terima   : Moscow meminjam uang dari orang/pihak   -> Masuk   'Pinjaman diterima'
--   bayar    : Moscow mengembalikan pinjamannya        -> Keluar  'Bayar pinjaman'
--   awal_p / awal_u : saldo awal piutang / utang per orang per 1 Des 2026 (diisi manajemen, tanpa accounting)
-- Potong gaji (gaji_log.kasbon, status Disetujui, periode mulai Des 2026) ikut mengurangi sisa kasbon.

create table if not exists public.pinjaman_log (
  id bigserial primary key,
  waktu timestamptz not null default now(),
  tanggal date not null,
  orang text not null,
  jenis text not null check (jenis in ('kasbon', 'beri', 'kembali', 'terima', 'bayar', 'awal_p', 'awal_u')),
  nominal numeric not null check (nominal > 0),
  akun text,
  acc_no text,
  bukti_id bigint unique,
  oleh text,
  catatan text,
  status text not null default 'Aktif' check (status in ('Aktif', 'Batal'))
);
alter table public.pinjaman_log enable row level security;
revoke all on public.pinjaman_log from anon, authenticated;

-- catat dari kartu Telegram (sekali jalan: bukti dikunci, klik dua kali tidak dobel)
create or replace function public.pj_catat(p_id bigint, p_jenis text, p_orang text, p_oleh text)
 returns json language plpgsql security definer set search_path to 'public'
as $function$
declare b record; kat text; arah text; nomor text; salah text; ket text; urut int;
  awalan text := 'TR-' || to_char(now() at time zone 'Asia/Makassar', 'YYMMDD') || '-';
begin
  select * into b from bb_bukti where id = p_id for update;
  if b.id is null then return json_build_object('ok', false, 'pesan', 'Bukti tidak ditemukan.'); end if;
  if b.status in ('dicatat', 'cocok', 'sama', 'bukan') then return json_build_object('ok', false, 'pesan', 'Bukti ini sudah diproses.'); end if;
  if coalesce(b.nominal, 0) <= 0 then return json_build_object('ok', false, 'pesan', 'Nominal belum terbaca. Tekan ✏️ Ubah lalu tulis nominalnya.'); end if;
  if b.tanggal is null then return json_build_object('ok', false, 'pesan', 'Tanggal belum terbaca.'); end if;
  if coalesce(btrim(p_orang), '') = '' then return json_build_object('ok', false, 'pesan', 'Nama orangnya belum diisi.'); end if;
  if coalesce(b.akun, '') = '' or not exists (select 1 from acc_akun where public._rapi_spasi(nama_akun, 60) = b.akun) then
    return json_build_object('ok', false, 'pesan', 'Rekening belum dipilih.'); end if;
  select k, a into kat, arah from (values ('kasbon', 'Kasbon karyawan', 'Keluar'), ('beri', 'Piutang / dana talangan', 'Keluar'),
    ('kembali', 'Pelunasan piutang / talangan', 'Masuk'), ('terima', 'Pinjaman diterima', 'Masuk'), ('bayar', 'Bayar pinjaman', 'Keluar')) v(j, k, a)
   where j = p_jenis;
  if kat is null then return json_build_object('ok', false, 'pesan', 'Jenis belum dipilih.'); end if;
  salah := public._tb_tolak(to_char(b.tanggal, 'YYYY-MM-DD'));
  if salah <> '' then return json_build_object('ok', false, 'pesan', salah); end if;
  ket := left(case p_jenis when 'kasbon' then 'Kasbon ' when 'beri' then 'Pinjaman ke ' when 'kembali' then 'Pengembalian dari '
                when 'terima' then 'Pinjaman dari ' else 'Bayar pinjaman ke ' end || btrim(p_orang)
         || coalesce(nullif(' - ' || nullif(b.caption, ''), ' - '), '') , 170) || ' [Telegram: ' || coalesce(b.pengirim, '') || ']';
  if arah = 'Keluar' then
    nomor := public._acc_keluar(to_char(b.tanggal, 'YYYY-MM-DD'), b.akun, kat, ket, round(b.nominal), 'telegram: ' || left(coalesce(nullif(p_oleh, ''), b.pengirim, ''), 40));
  else
    perform pg_advisory_xact_lock(hashtext('staf|acc_log'));
    urut := public._acc_urut();
    nomor := awalan || right('00' || (urut + 1)::text, 3);
    insert into acc_log (no, tanggal, jenis, akun, akun_tujuan, kategori, keterangan, nominal, waktu_input, pengisi, status)
    values (nomor, b.tanggal, 'Masuk', b.akun, '', kat, left(ket, 190), round(b.nominal), now(), 'telegram: ' || left(coalesce(nullif(p_oleh, ''), b.pengirim, ''), 40), 'Aktif');
  end if;
  insert into pinjaman_log (tanggal, orang, jenis, nominal, akun, acc_no, bukti_id, oleh, catatan)
  values (b.tanggal, btrim(p_orang), p_jenis, round(b.nominal), b.akun, nomor, b.id, p_oleh, b.caption);
  insert into acc_bukti (acc_no, bukti_id) values (nomor, b.id) on conflict do nothing;
  update bb_bukti set status = 'dicatat', acc_no = nomor, kategori = kat, diubah = now() where id = b.id;
  return json_build_object('ok', true, 'no', nomor, 'kategori', kat);
end $function$;

-- sisa per orang: piutang (kasbon + pinjaman dari Moscow) dan utang Moscow ke orang itu
create or replace function public.pj_saldo(p_orang text default null)
 returns table (orang text, keluar numeric, kembali numeric, potong_gaji numeric, sisa_piutang numeric, utang_moscow numeric)
 language sql stable security definer set search_path to 'public'
as $function$
  with l as (select * from pinjaman_log where status = 'Aktif' and (p_orang is null or lower(orang) = lower(btrim(p_orang)))),
  g as (
    select lower(btrim(nama)) k, sum(kasbon) v from gaji_log
     where status = 'Disetujui' and coalesce(kasbon, 0) > 0 and to_date(periode, 'DD/MM/YYYY') >= date '2026-12-01'
     group by 1),
  o as (select distinct on (lower(orang)) lower(orang) k, orang from l order by lower(orang), id desc)
  select o.orang,
    coalesce(sum(l.nominal) filter (where l.jenis in ('kasbon', 'beri', 'awal_p')), 0),
    coalesce(sum(l.nominal) filter (where l.jenis = 'kembali'), 0),
    coalesce(max(g.v), 0),
    coalesce(sum(l.nominal) filter (where l.jenis in ('kasbon', 'beri', 'awal_p')), 0) - coalesce(sum(l.nominal) filter (where l.jenis = 'kembali'), 0) - coalesce(max(g.v), 0),
    coalesce(sum(l.nominal) filter (where l.jenis in ('terima', 'awal_u')), 0) - coalesce(sum(l.nominal) filter (where l.jenis = 'bayar'), 0)
  from o join l on lower(l.orang) = o.k left join g on g.k = o.k
  group by o.orang order by o.orang;
$function$;

-- nama yang dikenali untuk kartu (staf aktif + orang yang pernah tercatat)
create or replace function public.pj_orang()
 returns jsonb language sql stable security definer set search_path to 'public'
as $function$
  select coalesce(jsonb_agg(distinct n), '[]') from (
    select btrim(nama) n from gaji_staf where coalesce(aktif, 'Ya') <> 'Tidak' and coalesce(btrim(nama), '') <> ''
    union select btrim(orang) from pinjaman_log where status = 'Aktif') x;
$function$;

revoke all on function public.pj_catat(bigint, text, text, text) from public, anon, authenticated;
revoke all on function public.pj_saldo(text) from public, anon, authenticated;
revoke all on function public.pj_orang() from public, anon, authenticated;
grant execute on function public.pj_catat(bigint, text, text, text) to service_role;
grant execute on function public.pj_saldo(text) to service_role;
grant execute on function public.pj_orang() to service_role;
