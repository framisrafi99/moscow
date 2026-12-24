-- 381 (24 Des 2026): nama & nomor WA pembeli di nota kasir + data pelanggan toko.
-- Toko Offline: nama wajib; WA wajib kecuali kasir menandai "pembeli tidak memberi nomor". Consignment Renon: boleh kosong.
-- Aplikasi kasir versi lama (tidak mengirim kunci 'wa') tetap bisa menyimpan nota.
alter table public.kasir_nota add column if not exists wa text;
create table if not exists public.toko_pelanggan (
  id bigint generated always as identity primary key,
  toko text not null, nama text not null, wa text not null,
  dibuat timestamptz not null default now(), dibuat_oleh text, diubah timestamptz not null default now(),
  unique (toko, wa));
alter table public.toko_pelanggan enable row level security;
revoke all on public.toko_pelanggan from anon, authenticated;
create index if not exists kasir_nota_toko_wa on public.kasir_nota (toko, wa) where wa is not null;

-- nomor WA rapi: 0812.. / 812.. / +62 812.. -> 62812..; nomor luar negeri diawali + dipakai apa adanya. '' = kosong, null = tidak valid
create or replace function public._wa_rapi(p text) returns text language plpgsql immutable set search_path to '' as $f$
declare s text := btrim(coalesce(p, '')); d text := regexp_replace(s, '\D', '', 'g');
begin
  if s = '' then return ''; end if;
  if s ~ '[A-Za-z]' then return null; end if;
  if left(s, 1) <> '+' then
    if left(d, 2) = '00' then d := substr(d, 3);
    elsif left(d, 1) = '0' then d := '62' || substr(d, 2);
    elsif left(d, 1) = '8' then d := '62' || d; end if;
  end if;
  if left(d, 3) = '620' then d := '62' || substr(d, 4); end if;
  if d !~ '^[1-9]\d{8,14}$' then return null; end if;
  if left(d, 2) = '62' and d !~ '^62[2-9]\d{7,11}$' then return null; end if;
  if d ~ '(\d)\1{6}' then return null; end if;
  return d;
end $f$;
revoke all on function public._wa_rapi(text) from public, anon, authenticated;

create or replace function public._toko_pelanggan_catat(p_toko text, p_nama text, p_wa text) returns void
language sql security definer set search_path to '' as $f$
  insert into public.toko_pelanggan (toko, nama, wa, dibuat_oleh)
  select p_toko, p_nama, p_wa, lower(coalesce(auth.jwt() ->> 'email', '')) where coalesce(p_nama, '') <> '' and coalesce(p_wa, '') <> ''
  on conflict (toko, wa) do update set nama = excluded.nama, diubah = now() where public.toko_pelanggan.nama is distinct from excluded.nama;
$f$;
revoke all on function public._toko_pelanggan_catat(text, text, text) from public, anon, authenticated;

create or replace function public.kasir_pelanggan(p_toko text default null) returns jsonb
language plpgsql stable security definer set search_path to '' as $f$
declare v_toko text := public.kasir_toko_saya(p_toko);
begin
  if v_toko is null then return jsonb_build_object('ok', false, 'pesan', 'Akun ini tidak punya akses kasir.'); end if;
  return jsonb_build_object('ok', true, 'list', coalesce((select jsonb_agg(jsonb_build_object('nama', z.nama, 'wa', z.wa, 'n', z.n, 'total', z.total, 'akhir', z.akhir) order by z.akhir desc nulls last, z.nama)
    from (select c.nama, c.wa, count(k.id) n, coalesce(sum(k.total), 0) total, coalesce(max(k.tanggal), (c.dibuat at time zone 'Asia/Makassar')::date) akhir
            from public.toko_pelanggan c left join public.kasir_nota k on k.toko = c.toko and k.wa = c.wa
           where c.toko = v_toko group by c.id) z), '[]'::jsonb));
end $f$;
revoke all on function public.kasir_pelanggan(text) from public, anon;
grant execute on function public.kasir_pelanggan(text) to authenticated;

-- isi / betulkan pembeli pada nota yang sudah tersimpan (tidak mengubah uang, barang, atau stok)
create or replace function public.kasir_isi_pembeli(p jsonb) returns jsonb
language plpgsql security definer set search_path to '' as $f$
declare v_toko text := public.kasir_toko_saya(p->>'toko'); v_no text := left(btrim(coalesce(p->>'no_nota', '')), 40);
  v_nama text := left(btrim(regexp_replace(coalesce(p->>'nama', ''), '\s+', ' ', 'g')), 60); v_wa text := public._wa_rapi(p->>'wa'); n public.kasir_nota;
begin
  if v_toko is null then return jsonb_build_object('ok', false, 'pesan', 'Akun ini tidak punya akses kasir.'); end if;
  if length(v_nama) < 2 then return jsonb_build_object('ok', false, 'pesan', 'Isi nama pembeli.'); end if;
  if v_wa is null then return jsonb_build_object('ok', false, 'pesan', 'Nomor WA tidak valid. Contoh: 081234567890.'); end if;
  select * into n from public.kasir_nota where no_nota = v_no and toko = v_toko for update;
  if n.id is null then return jsonb_build_object('ok', false, 'pesan', 'Nota ' || v_no || ' tidak ditemukan.'); end if;
  if coalesce(n.pembeli, '') = v_nama and coalesce(n.wa, '') = v_wa then return jsonb_build_object('ok', true, 'pesan', 'Pembeli nota ' || v_no || ' sudah sama.', 'nota', to_jsonb(n)); end if;
  update public.kasir_nota set pembeli = v_nama, wa = nullif(v_wa, ''),
    catatan_proses = left(coalesce(catatan_proses || ' | ', '') || 'Pembeli diisi ' || to_char(now() at time zone 'Asia/Makassar', 'DD/MM HH24:MI'), 500) where id = n.id returning * into n;
  update public.toko_jual_log set pembeli = v_nama where no_nota = v_no and toko = v_toko and pembeli is distinct from v_nama;
  perform public._toko_pelanggan_catat(v_toko, v_nama, v_wa);
  return jsonb_build_object('ok', true, 'pesan', 'Pembeli nota ' || v_no || ' tersimpan.', 'nota', to_jsonb(n));
end $f$;
revoke all on function public.kasir_isi_pembeli(jsonb) from public, anon;
grant execute on function public.kasir_isi_pembeli(jsonb) to authenticated;

do $mig$
declare s text := pg_get_functiondef('public.kasir_simpan(jsonb)'::regprocedure); a text[]; i int;
  g text[][] := array[
    ['v_ongkir bigint := 0; v_token text;', 'v_ongkir bigint := 0; v_token text; v_wa text;'],
    ['  v_metode := case lower(trim(coalesce(p->>''metode'', '''')))', $x$  v_wa := public._wa_rapi(p->>'wa');
  if v_wa is null then return jsonb_build_object('ok', false, 'pesan', 'Nomor WA tidak valid. Contoh: 081234567890.'); end if;
  if v_toko ilike '%offline%' and p ? 'wa' then
    if length(v_pembeli) < 2 then return jsonb_build_object('ok', false, 'pesan', 'Isi nama pembeli.'); end if;
    if v_wa = '' and coalesce(p->>'tanpa_wa', '') <> 'ya' then
      return jsonb_build_object('ok', false, 'pesan', 'Isi nomor WA pembeli, atau centang "Pembeli tidak memberi nomor".');
    end if;
  end if;
  v_metode := case lower(trim(coalesce(p->>'metode', '')))$x$],
    ['bruto, diskon, total, dibuat_oleh)', 'bruto, diskon, total, dibuat_oleh, wa)'],
    ['v_bruto - v_total, v_total, v_email)', 'v_bruto - v_total, v_total, v_email, nullif(v_wa, ''''))'],
    ['  update public.kasir_nota set status = ''tercatat''', E'  perform public._toko_pelanggan_catat(v_toko, v_pembeli, v_wa);\n  update public.kasir_nota set status = ''tercatat''']];
begin
  if position('_wa_rapi' in s) > 0 then return; end if;
  for i in 1 .. array_length(g, 1) loop
    if (length(s) - length(replace(s, g[i][1], ''))) / length(g[i][1]) <> 1 then raise exception 'pola % tidak tepat satu kali', i; end if;
    s := replace(s, g[i][1], g[i][2]);
  end loop;
  execute s;
end $mig$;
