-- 11 Des 2026: penjagaan bukti dobel di Admin Accounting diperketat.
-- Sebelumnya hanya menahan kalau nominal+rekening+tanggal sama DAN baru dicatat 2 jam terakhir.
-- Sekarang menahan juga kalau: (a) nomor referensi bank sama dengan bukti yang sudah tercatat,
-- (b) ada bukti lain yang sudah tercatat dengan nominal+tanggal+penerima sama,
-- (c) ada transaksi aktif dengan jenis+nominal sama pada tanggal yang sama atau selisih 1 hari (rekening apa pun).
-- Tetap bisa dilanjutkan dengan menekan lagi dalam 2 menit (untuk transaksi yang memang berbeda).
create or replace function public._bb_dobel(p_id bigint, p_jenis text, p_akun text, p_nominal numeric, p_tanggal date) returns text
language plpgsql security definer set search_path to 'public' as $f$
declare b record; ada text; sebab text; kk text := 'dobelacc|' || p_id; sdh timestamptz; v_ref text; v_pen text;
begin
  if coalesce(p_nominal, 0) <= 0 or p_tanggal is null then return ''; end if;
  select * into b from bb_bukti where id = p_id;
  if jsonb_typeof(b.baca) = 'object' then
    v_ref := upper(regexp_replace(coalesce(b.baca->>'ref', ''), '\s', '', 'g'));
    v_pen := lower(regexp_replace(coalesce(b.baca->>'penerima', ''), '[^a-zA-Z0-9]', '', 'g'));
  end if;
  -- (a) nomor referensi bank sama
  if length(coalesce(v_ref, '')) >= 8 then
    select o.acc_no into ada from bb_bukti o
     where o.id <> p_id and o.status in ('dicatat', 'cocok') and o.acc_no is not null and jsonb_typeof(o.baca) = 'object'
       and upper(regexp_replace(coalesce(o.baca->>'ref', ''), '\s', '', 'g')) = v_ref and round(o.nominal) = round(p_nominal)
       and o.waktu > now() - interval '120 days'
     order by o.id desc limit 1;
    if ada is not null then sebab := 'nomor referensi bank dan nominalnya sama'; end if;
  end if;
  -- (b) bukti lain yang sudah tercatat: nominal, tanggal, dan penerima sama
  if ada is null and length(coalesce(v_pen, '')) >= 4 then
    select o.acc_no into ada from bb_bukti o
     where o.id <> p_id and o.status in ('dicatat', 'cocok') and o.acc_no is not null and jsonb_typeof(o.baca) = 'object'
       and round(o.nominal) = round(p_nominal) and o.tanggal = p_tanggal
       and lower(regexp_replace(coalesce(o.baca->>'penerima', ''), '[^a-zA-Z0-9]', '', 'g')) = v_pen
     order by o.id desc limit 1;
    if ada is not null then sebab := 'nominal, tanggal, dan penerimanya sama'; end if;
  end if;
  -- (c) transaksi aktif dengan jenis dan nominal sama, tanggal sama atau selisih 1 hari
  if ada is null then
    select a.no into ada from acc_log a
     where a.status = 'Aktif' and a.jenis = p_jenis and round(a.nominal) = round(p_nominal) and a.tanggal between p_tanggal - 1 and p_tanggal + 1
       and not exists (select 1 from acc_bukti ab where ab.acc_no = a.no and ab.bukti_id = p_id)
     order by (a.akun = p_akun) desc, (a.tanggal = p_tanggal) desc, a.waktu_input desc limit 1;
    if ada is not null then sebab := 'nominalnya sama dan tanggalnya berdekatan'; end if;
  end if;
  if ada is null then return ''; end if;
  select kedaluwarsa into sdh from tg_sementara where kunci = kk;
  if sdh is not null and sdh > now() then
    delete from tg_sementara where kunci = kk;
    return '';
  end if;
  insert into tg_sementara (kunci, data, kedaluwarsa) values (kk, jsonb_build_object('tr', ada), now() + interval '2 minutes')
  on conflict (kunci) do update set data = excluded.data, kedaluwarsa = excluded.kedaluwarsa;
  return 'Mungkin dobel: sudah ada ' || ada || ' (' || sebab || '). Kalau ini bukti yang sama, abaikan saja, tidak perlu dicatat lagi. Kalau memang transaksi lain, tekan lagi dalam 2 menit.';
end $f$;

-- Jalur "Sudah dibayar" (bukti untuk pengajuan) sebelumnya tidak diperiksa sama sekali.
do $$
declare d text;
begin
  d := pg_get_functiondef('public.bb_bayar(bigint,text)'::regprocedure);
  if position('_bb_dobel' in d) = 0 then
    d := replace(d, 'declare b record; rc jsonb;', 'declare salah text; b record; rc jsonb;');
    d := replace(d, E'  if length(oleh) < 2 then oleh := coalesce(b.pengirim, ''Telegram''); end if;\n',
      E'  if length(oleh) < 2 then oleh := coalesce(b.pengirim, ''Telegram''); end if;\n  salah := public._bb_dobel(b.id, ''Keluar'', b.akun, b.nominal, b.tanggal);\n  if salah <> '''' then return json_build_object(''ok'', false, ''pesan'', salah); end if;\n');
    if position('_bb_dobel' in d) = 0 then raise exception 'bb_bayar gagal ditambal'; end if;
    execute d;
  end if;
end $$;
