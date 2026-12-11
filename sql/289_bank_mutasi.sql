-- 11 Des 2026: pencocokan rekening koran. Pemegang rekening (kendali_bisnis) atau manajemen mengunggah mutasi bank (CSV);
-- sistem mencocokkan tiap baris dengan pembukuan dan menampilkan yang belum cocok dari dua arah.
create table if not exists public.bank_mutasi_berkas (id bigserial primary key, akun text not null, nama_file text, dari date, sampai date,
  baris int, baru int, oleh text, waktu timestamptz not null default now());
create table if not exists public.bank_mutasi (id bigserial primary key, berkas_id bigint references public.bank_mutasi_berkas(id), akun text not null,
  tanggal date not null, arah text not null check (arah in ('DB', 'CR')), jumlah numeric not null, saldo numeric, keterangan text,
  sidik text not null unique, acc_no text, catatan text, waktu timestamptz not null default now());
create index if not exists bank_mutasi_akun_tgl on public.bank_mutasi (akun, tanggal);
alter table public.bank_mutasi_berkas enable row level security;
alter table public.bank_mutasi enable row level security;

create or replace function public._mutasi_boleh() returns boolean language sql stable security definer set search_path to 'public' as $f$
  select public._boleh_peran(array['kendali_bisnis']) $f$;

create or replace function public.bank_mutasi_cocokkan(p_akun text) returns int language plpgsql security definer set search_path to 'public' as $f$
declare r record; v_no text; n int := 0;
begin
  if not public._mutasi_boleh() then return 0; end if;
  perform pg_advisory_xact_lock(hashtext('bank_mutasi|' || p_akun));
  -- lepas tautan ke transaksi yang sudah dibatalkan / berubah nominal
  update bank_mutasi m set acc_no = null where m.akun = p_akun and m.acc_no is not null
    and not exists (select 1 from acc_log a where a.no = m.acc_no and a.status = 'Aktif' and round(a.nominal) = round(m.jumlah));
  for r in select * from bank_mutasi where akun = p_akun and acc_no is null order by tanggal, id loop
    select a.no into v_no from acc_log a
     where a.status = 'Aktif' and round(a.nominal) = round(r.jumlah) and a.tanggal between r.tanggal - 3 and r.tanggal + 3
       and ((r.arah = 'DB' and a.jenis in ('Keluar', 'Pindah') and a.akun = p_akun)
         or (r.arah = 'CR' and ((a.jenis = 'Masuk' and a.akun = p_akun) or (a.jenis = 'Pindah' and a.akun_tujuan = p_akun))))
       and not exists (select 1 from bank_mutasi x where x.akun = p_akun and x.acc_no = a.no)
     order by abs(a.tanggal - r.tanggal), a.no limit 1;
    if v_no is not null then update bank_mutasi set acc_no = v_no where id = r.id; n := n + 1; end if;
  end loop;
  return n;
end $f$;

create or replace function public.bank_mutasi_simpan(p_akun text, p_nama text, p_baris jsonb) returns jsonb language plpgsql security definer set search_path to 'public' as $f$
declare v_id bigint; v_baru int; v_n int; v_dari date; v_sampai date; v_cocok int;
begin
  if not public._mutasi_boleh() then return jsonb_build_object('ok', false, 'pesan', 'Akses ditolak.'); end if;
  if p_akun not in ('Rekening PT', 'Rekening Belanja', 'Rekening Danamon') then return jsonb_build_object('ok', false, 'pesan', 'Pilih rekeningnya dulu.'); end if;
  if jsonb_typeof(p_baris) <> 'array' or jsonb_array_length(p_baris) = 0 then return jsonb_build_object('ok', false, 'pesan', 'File tidak berisi baris mutasi yang terbaca.'); end if;
  if jsonb_array_length(p_baris) > 5000 then return jsonb_build_object('ok', false, 'pesan', 'Terlalu banyak baris. Unggah per bulan.'); end if;
  select count(*), min((x->>'t')::date), max((x->>'t')::date) into v_n, v_dari, v_sampai from jsonb_array_elements(p_baris) x;
  if v_dari < date '2026-01-01' or v_sampai > (now() at time zone 'Asia/Makassar')::date + 1 then return jsonb_build_object('ok', false, 'pesan', 'Tanggal di file tidak wajar (' || v_dari || ' sampai ' || v_sampai || '). Periksa filenya.'); end if;
  insert into bank_mutasi_berkas (akun, nama_file, dari, sampai, baris, oleh) values (p_akun, left(p_nama, 120), v_dari, v_sampai, v_n, coalesce(public.peran_saya(), '-')) returning id into v_id;
  with d as (
    select (x->>'t')::date t, x->>'a' a, round((x->>'j')::numeric, 2) j, nullif(x->>'s', '')::numeric s, left(x->>'k', 300) k,
           row_number() over (partition by x->>'t', x->>'a', x->>'j', coalesce(x->>'s', ''), left(x->>'k', 60) order by ord) urut
      from jsonb_array_elements(p_baris) with ordinality q(x, ord)
     where x->>'a' in ('DB', 'CR') and (x->>'j')::numeric > 0),
  ins as (insert into bank_mutasi (berkas_id, akun, tanggal, arah, jumlah, saldo, keterangan, sidik)
    select v_id, p_akun, t, a, j, s, k, md5(p_akun || '|' || t || '|' || a || '|' || j || '|' || coalesce(s::text, '') || '|' || case when s is null then left(k, 60) else '' end || '|' || urut) from d
    on conflict (sidik) do nothing returning 1)
  select count(*) into v_baru from ins;
  update bank_mutasi_berkas set baru = v_baru where id = v_id;
  v_cocok := public.bank_mutasi_cocokkan(p_akun);
  return jsonb_build_object('ok', true, 'baris', v_n, 'baru', v_baru, 'sudah_ada', v_n - v_baru, 'dari', v_dari, 'sampai', v_sampai, 'cocok_baru', v_cocok);
end $f$;

create or replace function public.bank_mutasi_ringkas(p_bulan text) returns jsonb language plpgsql security definer set search_path to 'public' as $f$
declare v_awal date := (p_bulan || '-01')::date; v_akhir date := ((p_bulan || '-01')::date + interval '1 month' - interval '1 day')::date; v jsonb := '[]'::jsonb; ak text; v_min date; v_max date; v_unggah timestamptz;
begin
  if not public._mutasi_boleh() then return jsonb_build_object('ok', false, 'pesan', 'Akses ditolak.'); end if;
  foreach ak in array array['Rekening PT', 'Rekening Belanja', 'Rekening Danamon'] loop
    perform public.bank_mutasi_cocokkan(ak);
    select min(tanggal), max(tanggal) into v_min, v_max from bank_mutasi where akun = ak and tanggal between v_awal and v_akhir;
    select max(waktu) into v_unggah from bank_mutasi_berkas where akun = ak;
    v := v || jsonb_build_object('akun', ak, 'dari', v_min, 'sampai', v_max, 'unggah', to_char(v_unggah at time zone 'Asia/Makassar', 'DD/MM/YYYY HH24:MI'),
      'baris', (select count(*) from bank_mutasi where akun = ak and tanggal between v_awal and v_akhir),
      'cocok', (select count(*) from bank_mutasi where akun = ak and tanggal between v_awal and v_akhir and acc_no is not null),
      'bank_saja', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 't', to_char(tanggal, 'YYYY-MM-DD'), 'a', arah, 'j', jumlah, 'k', keterangan, 'c', catatan) order by tanggal, id), '[]'::jsonb)
                    from bank_mutasi where akun = ak and tanggal between v_awal and v_akhir and acc_no is null),
      'buku_saja', case when v_min is null then '[]'::jsonb else (select coalesce(jsonb_agg(jsonb_build_object('no', a.no, 't', to_char(a.tanggal, 'YYYY-MM-DD'),
                      'a', case when a.jenis = 'Masuk' or (a.jenis = 'Pindah' and a.akun_tujuan = ak and a.akun <> ak) then 'CR' else 'DB' end, 'j', a.nominal,
                      'k', left(regexp_replace(coalesce(a.keterangan, ''), '\s*\[(Telegram|Payroll|tanggal|diubah)[^\]]*\]', '', 'gi'), 160)) order by a.tanggal, a.no), '[]'::jsonb)
                    from acc_log a where a.status = 'Aktif' and a.tanggal between v_min and v_max and a.nominal > 0
                      and (a.akun = ak or (a.jenis = 'Pindah' and a.akun_tujuan = ak))
                      and coalesce(a.keterangan, '') !~* 'bukan uang (keluar|masuk)|potongan MDR|biaya admin kartu kredit'
                      and not exists (select 1 from bank_mutasi m where m.akun = ak and m.acc_no = a.no)) end);
  end loop;
  return jsonb_build_object('ok', true, 'bulan', p_bulan, 'akun', v);
end $f$;

create or replace function public.bank_mutasi_catatan(p_id bigint, p_catatan text) returns jsonb language plpgsql security definer set search_path to 'public' as $f$
begin
  if not public._mutasi_boleh() then return jsonb_build_object('ok', false, 'pesan', 'Akses ditolak.'); end if;
  update bank_mutasi set catatan = nullif(left(btrim(coalesce(p_catatan, '')), 200), '') where id = p_id;
  return jsonb_build_object('ok', true);
end $f$;

revoke all on function public._mutasi_boleh(), public.bank_mutasi_cocokkan(text), public.bank_mutasi_simpan(text, text, jsonb), public.bank_mutasi_ringkas(text), public.bank_mutasi_catatan(bigint, text) from public, anon;
grant execute on function public._mutasi_boleh(), public.bank_mutasi_cocokkan(text), public.bank_mutasi_simpan(text, text, jsonb), public.bank_mutasi_ringkas(text), public.bank_mutasi_catatan(bigint, text) to authenticated;

-- Laporan harian: ingatkan mutasi rekening yang sudah lebih dari 8 hari tidak diunggah, dan uang keluar bank yang belum tercatat.
do $$
declare d text; tambah text;
begin
  d := pg_get_functiondef('public.perlu_tindakan_teks()'::regprocedure);
  if position('Mutasi rekening perlu diunggah' in d) = 0 then
    tambah := $t$  select count(*), string_agg('• ' || ak || ' · ' || case when mx is null then 'belum pernah diunggah' else 'terakhir sampai ' || to_char(mx, 'DD/MM') end, E'\n' order by ak)
    into n, bag
    from (select ak, (select max(tanggal) from bank_mutasi m where m.akun = ak) mx from unnest(array['Rekening PT', 'Rekening Belanja', 'Rekening Danamon']) ak) z
   where mx is null or mx < hari - 8;
  if n > 0 then total := total + n;
    h := h || E'\n\n🏦 <b>Mutasi rekening perlu diunggah (' || n || E')</b>\n' || bag
         || E'\n<i>Pemegang rekening: unduh mutasi format CSV dari internet banking, lalu unggah di aplikasi Kendali Bisnis, menu Mutasi rekening.</i>';
  end if;
  select count(*), string_agg('• ' || m.akun || ' · ' || to_char(m.tanggal, 'DD/MM') || ' · Rp ' || replace(to_char(m.jumlah, fmt), ',', '.') || ' · ' || public._tg_esc(left(regexp_replace(coalesce(m.keterangan, ''), '[0-9]{6,}', '', 'g'), 50)), E'\n' order by m.jumlah desc)
    into n, bag
    from (select * from bank_mutasi m where m.acc_no is null and m.arah = 'DB' and m.catatan is null and m.tanggal >= greatest(date '2026-12-01', hari - 45)
            and not public._bulan_ditutup(to_char(m.tanggal, 'YYYY-MM')) order by m.jumlah desc limit 10) m;
  if n > 0 then total := total + n;
    h := h || E'\n\n🏦 <b>Uang keluar di bank yang belum tercatat (' || n || E')</b>\n' || bag
         || E'\n<i>Siapa yang membayar ini? Kirim buktinya ke grup supaya tercatat.</i>';
  end if;
$t$;
    d := replace(d, E'  return ''📋 <b>PERLU TINDAKAN', tambah || E'  return ''📋 <b>PERLU TINDAKAN');
    if position('Mutasi rekening perlu diunggah' in d) = 0 then raise exception 'gagal ditambal'; end if;
    execute d;
  end if;
end $$;
