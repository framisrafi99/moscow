-- 403 (29 Des 2026): Staf Bahan Baku - aktif/nonaktifkan bahan baku, ubah resep bahan jadi & takaran mixing, riwayat resep lama.
-- Isi resep hanya ada di database; jangan ditulis di repo ini.
create table if not exists public.bahan_baku_nonaktif (
  kode text primary key, min_lama numeric, alasan text, oleh text, email text, waktu timestamptz not null default now());
create table if not exists public.bahan_ubah_log (
  id bigint generated always as identity primary key, jenis text not null, kunci text not null, nama text, lama jsonb, baru jsonb,
  alasan text, oleh text, email text, waktu timestamptz not null default now());
create index if not exists bahan_ubah_log_kunci on public.bahan_ubah_log (jenis, kunci, id desc);
alter table public.bahan_baku_nonaktif enable row level security;
alter table public.bahan_ubah_log enable row level security;
revoke all on public.bahan_baku_nonaktif, public.bahan_ubah_log from anon, authenticated;

-- Isi satu resep, urut seperti tersimpan. jenis: resep (id = kode bahan jadi) / warna (id = kelompok|nama, huruf kecil).
create or replace function public._bbk_resep_isi(p_jenis text, p_id text) returns jsonb
language sql stable security definer set search_path to 'public' as $$
  select case when p_jenis = 'resep' then
    (select jsonb_agg(jsonb_build_object('t', 'bahan', 'k', coalesce(b.kode, upper(btrim(r.kode_bahan_mentah))), 'n', btrim(coalesce(b.nama_bahan, r.nama_bahan_mentah)),
        'q', trim_scale(r.takaran_per_produksi), 's', coalesce(nullif(lower(btrim(r.satuan_takaran)), ''), b.satuan)) order by r.baris_sheet nulls last, r.id)
       from bahan_resep r left join bahan_baku b on upper(btrim(b.kode)) = upper(btrim(r.kode_bahan_mentah)) where upper(btrim(r.kode_bahan_jadi)) = upper(btrim(p_id)))
  else
    (select jsonb_agg(jsonb_build_object('t', case when j.kode is not null then 'jadi' else 'bahan' end, 'k', coalesce(j.kode, b.kode), 'n', btrim(w.bahan),
        'q', trim_scale(w.takaran_gram), 's', 'gram') order by w.baris_sheet nulls last, w.id)
       from bahan_warna w
       left join lateral (select kode from bahan_jadi x where lower(btrim(x.nama_bahan_jadi)) = lower(btrim(w.bahan)) or lower(x.kode) = lower(btrim(w.bahan)) order by x.id limit 1) j on true
       left join lateral (select kode from bahan_baku x where lower(btrim(x.nama_bahan)) = lower(btrim(w.bahan)) or lower(x.kode) = lower(btrim(w.bahan)) order by x.id limit 1) b on true
      where lower(btrim(coalesce(nullif(btrim(w.kelompok), ''), 'Leather'))) || '|' || lower(btrim(w.nama_warna)) = lower(btrim(p_id)))
  end
$$;

-- Resep yang memakai satu bahan (nama saja, untuk pesan).
create or replace function public._bbk_dipakai(p_kode text) returns text[]
language sql stable security definer set search_path to 'public' as $$
  select coalesce(array_agg(distinct x), '{}') from (
    select btrim(r.nama_bahan_jadi) x from bahan_resep r where upper(btrim(r.kode_bahan_mentah)) = upper(btrim(p_kode))
    union all
    select btrim(w.nama_warna) || ' (' || coalesce(nullif(btrim(w.kelompok), ''), 'Leather') || ')' from bahan_warna w join bahan_baku b on upper(btrim(b.kode)) = upper(btrim(p_kode))
     where lower(btrim(w.bahan)) in (lower(btrim(b.nama_bahan)), lower(btrim(b.kode)))) z
$$;

create or replace function public.bbk_nonaktif() returns jsonb
language sql stable security definer set search_path to 'public' as $$
  select case when public._boleh_peran(array['bahan_baku']) then (select coalesce(jsonb_agg(kode), '[]') from bahan_baku_nonaktif) else '[]'::jsonb end
$$;

create or replace function public.bbk_bahan_daftar() returns json
language plpgsql stable security definer set search_path to 'public' as $function$
begin
  if not public._boleh_peran(array['bahan_baku', 'manajemen']) then return json_build_object('ok', false, 'pesan', 'Akses ditolak.'); end if;
  return json_build_object('ok', true,
    'rows', (select coalesce(json_agg(json_build_object('k', btrim(b.kode), 'n', btrim(b.nama_bahan), 's', b.satuan, 'kel', b.kelompok, 'off', x.kode is not null, 'offKet', case when x.kode is not null then coalesce(x.alasan, '') || ' · ' || coalesce(x.oleh, '') || ' ' || to_char(x.waktu at time zone 'Asia/Makassar', 'DD/MM/YYYY') end,
                 'ss', s.ss, 'pk', (select to_char(max(l.tanggal), 'DD/MM/YYYY') from bahan_baku_log l where upper(btrim(l.kode)) = upper(btrim(b.kode))), 'rs', to_jsonb(public._bbk_dipakai(b.kode))) order by b.kelompok, btrim(b.kode)), '[]')
               from bahan_baku b left join bahan_baku_nonaktif x on x.kode = upper(btrim(b.kode))
               left join public._bbk_stok(to_char(now() at time zone 'Asia/Makassar', 'YYYY-MM')) s on s.k = upper(btrim(b.kode))),
    'kelompok', (select coalesce(json_agg(distinct kelompok), '[]') from bahan_baku where coalesce(kelompok, '') <> ''),
    'baru', (select coalesce(json_agg(json_build_object('k', kode, 'n', nama, 'p', pengganti, 'o', oleh, 'w', to_char(waktu at time zone 'Asia/Makassar', 'DD/MM/YYYY HH24:MI')) order by id desc), '[]')
             from (select * from bahan_baku_tambah order by id desc limit 20) t));
end $function$;

create or replace function public.bbk_bahan_status(p_kode text, p_aktif boolean, p_alasan text, p_oleh text) returns jsonb
language plpgsql security definer set search_path to 'public' as $$
declare b bahan_baku; kd text := upper(btrim(coalesce(p_kode, ''))); v_oleh text := public._rapi_spasi(p_oleh, 40); al text := public._rapi_spasi(p_alasan, 200); x bahan_baku_nonaktif; pakai text[]; v_no text; st numeric;
begin
  if not public._boleh_peran(array['bahan_baku']) then return jsonb_build_object('ok', false, 'pesan', 'Akses ditolak.'); end if;
  if p_aktif is null then return jsonb_build_object('ok', false, 'pesan', 'Pilih aktif atau nonaktif.'); end if;
  if length(coalesce(v_oleh, '')) < 2 then return jsonb_build_object('ok', false, 'pesan', 'Isi nama kamu dulu.'); end if;
  perform pg_advisory_xact_lock(hashtext('bahan_baku|tambah'));
  select * into b from bahan_baku where upper(btrim(kode)) = kd order by id limit 1 for update;
  if b.id is null then return jsonb_build_object('ok', false, 'pesan', 'Bahan tidak ditemukan. Muat ulang.'); end if;
  select * into x from bahan_baku_nonaktif where kode = kd;
  if p_aktif then
    if x.kode is null then return jsonb_build_object('ok', true, 'pesan', b.nama_bahan || ' sudah aktif.'); end if;
    update bahan_baku set stok_minimum = coalesce(stok_minimum, x.min_lama) where id = b.id;
    delete from bahan_baku_nonaktif where kode = kd;
  else
    if x.kode is not null then return jsonb_build_object('ok', true, 'pesan', b.nama_bahan || ' sudah nonaktif.'); end if;
    pakai := public._bbk_dipakai(kd);
    if cardinality(pakai) > 0 then return jsonb_build_object('ok', false, 'pesan', b.nama_bahan || ' masih dipakai di resep: ' || array_to_string(pakai[1:8], ', ') || case when cardinality(pakai) > 8 then ', dan ' || (cardinality(pakai) - 8) || ' lainnya' else '' end || '. Ganti dulu bahannya di menu Ubah resep.'); end if;
    select btrim(no) into v_no from bahan_baku_beli where upper(btrim(kode)) = kd and coalesce(status, '') ~* 'dipesan' limit 1;
    if v_no is null then select btrim(no) into v_no from pengadaan_ajuan where upper(btrim(kode)) = kd and kelompok = 'Bahan baku' and (status in ('Menunggu', 'Disetujui') or status ~* 'dipesan|dibayar') limit 1; end if;
    if v_no is not null then return jsonb_build_object('ok', false, 'pesan', b.nama_bahan || ' masih punya pembelian yang belum selesai (' || v_no || '). Selesaikan atau batalkan dulu.'); end if;
    insert into bahan_baku_nonaktif (kode, min_lama, alasan, oleh, email) values (kd, b.stok_minimum, nullif(al, ''), v_oleh, auth.email());
    update bahan_baku set stok_minimum = null where id = b.id;   -- supaya tidak disarankan dibeli
    select s.ss into st from public._bbk_stok(to_char(now() at time zone 'Asia/Makassar', 'YYYY-MM')) s where s.k = kd;
  end if;
  insert into bahan_ubah_log (jenis, kunci, nama, lama, baru, alasan, oleh, email)
  values ('status', kd, btrim(b.nama_bahan), jsonb_build_object('aktif', not p_aktif), jsonb_build_object('aktif', p_aktif), nullif(al, ''), v_oleh, auth.email());
  return jsonb_build_object('ok', true, 'pesan', btrim(b.nama_bahan) || case when p_aktif then ' aktif lagi.' else ' dinonaktifkan. Tidak muncul lagi di pilihan bahan.'
    || case when coalesce(st, 0) <> 0 then ' Sisa stok ' || public._bbk_teks(st) || ' ' || coalesce(b.satuan, '') || ' tetap tercatat.' else '' end end);
end $$;

create or replace function public.bbk_resep_data() returns jsonb
language plpgsql stable security definer set search_path to 'public' as $$
begin
  if not public._boleh_peran(array['bahan_baku']) then return jsonb_build_object('ok', false, 'pesan', 'Akses ditolak.'); end if;
  return jsonb_build_object('ok', true,
    'resep', (select coalesce(jsonb_agg(z.o || jsonb_build_object('sid', md5((z.o -> 'isi')::text)) order by z.u, z.n), '[]') from (
        select 0 u, btrim(j.nama_bahan_jadi) n, jsonb_build_object('j', 'resep', 'id', upper(btrim(j.kode)), 'n', btrim(j.nama_bahan_jadi), 'kel', 'Bahan jadi', 'isi', public._bbk_resep_isi('resep', j.kode)) o from bahan_jadi j
         where exists (select 1 from bahan_resep r where upper(btrim(r.kode_bahan_jadi)) = upper(btrim(j.kode)))
        union all
        select case when w.kel ~* 'pigment' then 2 else 1 end, w.kel || w.n, jsonb_build_object('j', 'warna', 'id', lower(w.kel || '|' || w.n), 'n', w.n, 'kel', w.kel, 'isi', public._bbk_resep_isi('warna', w.kel || '|' || w.n))
          from (select distinct on (lower(btrim(nama_warna)), lower(coalesce(nullif(btrim(kelompok), ''), 'Leather'))) btrim(nama_warna) n, coalesce(nullif(btrim(kelompok), ''), 'Leather') kel from bahan_warna) w) z),
    'bahan', (select coalesce(jsonb_agg(jsonb_build_object('k', upper(btrim(b.kode)), 'n', btrim(b.nama_bahan), 'kel', b.kelompok, 's', b.satuan) order by b.kelompok, btrim(b.nama_bahan)), '[]') from bahan_baku b where not exists (select 1 from bahan_baku_nonaktif x where x.kode = upper(btrim(b.kode)))),
    'jadi', (select coalesce(jsonb_agg(jsonb_build_object('k', upper(btrim(kode)), 'n', btrim(nama_bahan_jadi)) order by btrim(nama_bahan_jadi)), '[]') from bahan_jadi),
    'riwayat', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'j', jenis, 'kunci', kunci, 'n', nama, 'lama', lama, 'baru', baru, 'al', alasan, 'o', oleh, 'w', to_char(waktu at time zone 'Asia/Makassar', 'DD/MM/YYYY HH24:MI')) order by id desc), '[]')
                  from (select * from bahan_ubah_log where jenis in ('resep', 'warna') order by id desc limit 300) l));
end $$;

create or replace function public.bbk_resep_ubah(p_jenis text, p_id text, p_isi jsonb, p_sidik text, p_alasan text, p_oleh text) returns jsonb
language plpgsql security definer set search_path to 'public' as $$
declare v_oleh text := public._rapi_spasi(p_oleh, 40); al text := public._rapi_spasi(p_alasan, 200); lama jsonb; baru jsonb := '[]'; it jsonb; q numeric; s text; kd text; bb bahan_baku; bj bahan_jadi;
  hasil bahan_jadi; v_kel text; v_nm text; ids bigint[]; i int := 0; tot numeric := 0; kg numeric; lihat text[] := '{}'; brt numeric; kunci text; pigmen boolean;
begin
  if not public._boleh_peran(array['bahan_baku']) then return jsonb_build_object('ok', false, 'pesan', 'Akses ditolak.'); end if;
  if p_jenis not in ('resep', 'warna') then return jsonb_build_object('ok', false, 'pesan', 'Jenis resep tidak dikenal.'); end if;
  if length(coalesce(v_oleh, '')) < 2 then return jsonb_build_object('ok', false, 'pesan', 'Isi nama kamu dulu.'); end if;
  if length(coalesce(al, '')) < 3 then return jsonb_build_object('ok', false, 'pesan', 'Tulis alasan perubahan resep.'); end if;
  if p_isi is null or jsonb_typeof(p_isi) <> 'array' or jsonb_array_length(p_isi) not between 1 and 30 then return jsonb_build_object('ok', false, 'pesan', 'Resep harus berisi 1 sampai 30 bahan.'); end if;
  perform pg_advisory_xact_lock(hashtext('bahan_baku|tambah'));
  if p_jenis = 'resep' then
    select * into hasil from bahan_jadi where upper(btrim(kode)) = upper(btrim(p_id)) order by id limit 1 for update;
    kunci := upper(btrim(p_id)); v_nm := btrim(hasil.nama_bahan_jadi);
  else
    select btrim(nama_warna), coalesce(nullif(btrim(kelompok), ''), 'Leather') into v_nm, v_kel from bahan_warna
     where lower(btrim(coalesce(nullif(btrim(kelompok), ''), 'Leather'))) || '|' || lower(btrim(nama_warna)) = lower(btrim(p_id)) order by baris_sheet nulls last, id limit 1;
    kunci := lower(btrim(p_id)); pigmen := v_kel ~* 'pigment|pigmen';
  end if;
  lama := public._bbk_resep_isi(p_jenis, kunci);
  if v_nm is null or lama is null then return jsonb_build_object('ok', false, 'pesan', 'Resep tidak ditemukan. Muat ulang.'); end if;
  for it in select value from jsonb_array_elements(p_isi) loop
    i := i + 1; kd := upper(btrim(coalesce(it ->> 'k', ''))); bb := null; bj := null;
    if coalesce(it ->> 't', '') = 'jadi' then
      if p_jenis = 'resep' or pigmen then return jsonb_build_object('ok', false, 'pesan', 'Baris ' || i || ': bahan jadi hanya boleh dipakai di mixing warna.'); end if;
      select * into bj from bahan_jadi where upper(btrim(kode)) = kd order by id limit 1;
    else select * into bb from bahan_baku where upper(btrim(kode)) = kd order by id limit 1; end if;
    if bb.id is null and bj.id is null then return jsonb_build_object('ok', false, 'pesan', 'Baris ' || i || ': pilih bahan dari daftar.'); end if;
    v_kel := coalesce(v_kel, '');
    if (case when bj.id is not null then 'J' else 'B' end) || kd = any (lihat) then return jsonb_build_object('ok', false, 'pesan', coalesce(bj.nama_bahan_jadi, bb.nama_bahan) || ' tertulis dua kali. Gabungkan jadi satu baris.'); end if;
    lihat := lihat || ((case when bj.id is not null then 'J' else 'B' end) || kd);
    if bb.id is not null and exists (select 1 from bahan_baku_nonaktif x where x.kode = kd) then return jsonb_build_object('ok', false, 'pesan', bb.nama_bahan || ' sedang nonaktif. Aktifkan dulu di menu Bahan baku.'); end if;
    if pigmen and lower(btrim(bb.nama_bahan)) = lower(v_nm) then return jsonb_build_object('ok', false, 'pesan', v_nm || ' tidak bisa menjadi bahan untuk dirinya sendiri.'); end if;
    q := case when jsonb_typeof(it -> 'q') = 'number' then (it ->> 'q')::numeric else public._bbk_angka(it ->> 'q') end;
    if q is null or q = 'NaN'::numeric or q <= 0 or q > 100000 then return jsonb_build_object('ok', false, 'pesan', 'Takaran ' || coalesce(bj.nama_bahan_jadi, bb.nama_bahan) || ' harus lebih dari 0.'); end if;
    q := trim_scale(round(q, 4));
    if q <= 0 then return jsonb_build_object('ok', false, 'pesan', 'Takaran ' || coalesce(bj.nama_bahan_jadi, bb.nama_bahan) || ' terlalu kecil.'); end if;
    s := case when p_jenis = 'warna' then 'gram' else lower(btrim(coalesce(it ->> 's', ''))) end;
    if s not in ('gram', 'kg') then return jsonb_build_object('ok', false, 'pesan', 'Pilih satuan gram atau kg.'); end if;
    if bb.id is not null and public._bbk_konversi(q, s, bb.satuan, case when coalesce(bb.berat_per_liter_kg, 0) > 0 then bb.berat_per_liter_kg else 1 end) is null then
      return jsonb_build_object('ok', false, 'pesan', bb.nama_bahan || ' stoknya dalam ' || coalesce(bb.satuan, '-') || ', tidak bisa dihitung dari ' || s || '.'); end if;
    kg := case when s = 'kg' then q else q / 1000 end; tot := tot + kg;
    baru := baru || jsonb_build_object('t', case when bj.id is not null then 'jadi' else 'bahan' end, 'k', kd, 'n', btrim(coalesce(bj.nama_bahan_jadi, bb.nama_bahan)), 'q', q, 's', s);
  end loop;
  if baru = lama then return jsonb_build_object('ok', true, 'sama', true, 'pesan', 'Resep ' || v_nm || ' sudah seperti itu, tidak ada yang berubah.'); end if;
  if md5(lama::text) is distinct from p_sidik then return jsonb_build_object('ok', false, 'pesan', 'Resep ' || v_nm || ' baru saja diubah dari tempat lain. Muat ulang lalu periksa lagi.'); end if;
  if p_jenis = 'resep' then
    select array_agg(id order by baris_sheet nulls last, id) into ids from bahan_resep where upper(btrim(kode_bahan_jadi)) = kunci;
    for i in 1 .. jsonb_array_length(baru) loop it := baru -> (i - 1);
      if i <= cardinality(ids) then update bahan_resep set kode_bahan_mentah = it ->> 'k', nama_bahan_mentah = it ->> 'n', takaran_per_produksi = (it ->> 'q')::numeric, satuan_takaran = it ->> 's' where id = ids[i];
      else insert into bahan_resep (kode_bahan_jadi, nama_bahan_jadi, kode_bahan_mentah, nama_bahan_mentah, takaran_per_produksi, satuan_takaran) values (kunci, v_nm, it ->> 'k', it ->> 'n', (it ->> 'q')::numeric, it ->> 's'); end if;
    end loop;
    delete from bahan_resep where id = any (ids[jsonb_array_length(baru) + 1 :]);
    -- berat per produksi = jumlah semua takaran (selalu begitu di data yang ada)
    brt := trim_scale(round(tot, 4));
    if lower(coalesce(hasil.satuan, 'kg')) = 'kg' then update bahan_jadi set berat_per_produksi = brt where id = hasil.id; end if;
  else
    select array_agg(id order by baris_sheet nulls last, id) into ids from bahan_warna where lower(btrim(coalesce(nullif(btrim(kelompok), ''), 'Leather'))) || '|' || lower(btrim(nama_warna)) = kunci;
    for i in 1 .. jsonb_array_length(baru) loop it := baru -> (i - 1);
      if i <= cardinality(ids) then update bahan_warna set bahan = it ->> 'n', takaran_gram = (it ->> 'q')::numeric where id = ids[i];
      else insert into bahan_warna (nama_warna, bahan, takaran_gram, kelompok) values (v_nm, it ->> 'n', (it ->> 'q')::numeric, v_kel); end if;
    end loop;
    delete from bahan_warna where id = any (ids[jsonb_array_length(baru) + 1 :]);
  end if;
  insert into bahan_ubah_log (jenis, kunci, nama, lama, baru, alasan, oleh, email) values (p_jenis, kunci, v_nm || case when p_jenis = 'warna' then ' (' || v_kel || ')' else '' end, lama, baru, al, v_oleh, auth.email());
  return jsonb_build_object('ok', true, 'pesan', 'Resep ' || v_nm || ' tersimpan dan langsung dipakai untuk catatan berikutnya. Resep lama ada di riwayat.');
end $$;

revoke execute on function public._bbk_resep_isi(text, text), public._bbk_dipakai(text) from public, anon, authenticated;
revoke execute on function public.bbk_nonaktif(), public.bbk_bahan_daftar(), public.bbk_bahan_status(text, boolean, text, text), public.bbk_resep_data(), public.bbk_resep_ubah(text, text, jsonb, text, text, text) from public, anon;
grant execute on function public.bbk_nonaktif(), public.bbk_bahan_daftar(), public.bbk_bahan_status(text, boolean, text, text), public.bbk_resep_data(), public.bbk_resep_ubah(text, text, jsonb, text, text, text) to authenticated;

do $mig$
declare d text; a text; b text;
begin
  -- saran pembelian: bahan nonaktif tidak ikut
  d := pg_get_functiondef('public.pengadaan_robot()'::regprocedure);
  if d not like '%bahan_baku_nonaktif%' then
    a := 'from jsonb_array_elements(d -> ''items'') with ordinality as t(x, o)';
    if position(a in d) = 0 then raise exception 'pola pengadaan_robot'; end if;
    execute replace(d, a, a || E'\n         where not (x ->> ''kel'' = ''Bahan baku'' and exists (select 1 from public.bahan_baku_nonaktif z where z.kode = upper(x ->> ''k'')))');
  end if;
  d := pg_get_functiondef('public.bbk_minimum_hitung(integer, integer)'::regprocedure);
  if d not like '%bahan_baku_nonaktif%' then
    a := 'where u.q > 0 loop'; if position(a in d) = 0 then raise exception 'pola bbk_minimum_hitung'; end if;
    execute replace(d, a, 'where u.q > 0 and not exists (select 1 from bahan_baku_nonaktif z where z.kode = upper(btrim(b.kode))) loop');
  end if;
  -- bahan baru: nama yang sudah ada tapi nonaktif diarahkan ke tombol Aktifkan; nama tidak boleh sama dengan bahan jadi
  d := pg_get_functiondef('public.bbk_bahan_tambah(text, text, text, text, text, text)'::regprocedure);
  if d not like '%bahan_baku_nonaktif%' then
    a := '|| ada.k || '').''); end if;'; if position(a in d) = 0 then raise exception 'pola bbk_bahan_tambah'; end if;
    b := '|| ada.k || '').'' || case when exists (select 1 from bahan_baku_nonaktif z where z.kode = upper(ada.k)) then '' Statusnya nonaktif, tekan Aktifkan di daftar.'' else '''' end); end if;'
      || E'\n  if exists (select 1 from bahan_jadi where lower(btrim(nama_bahan_jadi)) = lower(v_nama)) then return json_build_object(''ok'', false, ''pesan'', ''"'' || v_nama || ''" sudah dipakai sebagai nama bahan jadi. Pakai nama lain.''); end if;';
    execute replace(d, a, b);
  end if;
end $mig$;
