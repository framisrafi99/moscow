-- 404 (29 Des 2026): perubahan resep dari Staf Bahan Baku menunggu ACC manajemen. Perubahan oleh manajemen langsung berlaku.
create table if not exists public.bahan_resep_ajuan (
  id bigint generated always as identity primary key, jenis text not null, kunci text not null, nama text, lama jsonb not null, baru jsonb not null, alasan text, oleh text, email text,
  waktu timestamptz not null default now(), status text not null default 'Menunggu' check (status in ('Menunggu', 'Disetujui', 'Ditolak', 'Batal')), diputus_oleh text, waktu_putus timestamptz, catatan text);
create unique index if not exists bahan_resep_ajuan_satu on public.bahan_resep_ajuan (jenis, kunci) where status = 'Menunggu';
alter table public.bahan_resep_ajuan enable row level security;
revoke all on public.bahan_resep_ajuan from anon, authenticated;

create or replace function public.bbk_resep_ajuan() returns jsonb
language sql stable security definer set search_path to 'public' as $$
  select case when public._boleh_peran(array['bahan_baku']) then jsonb_build_object('ok', true, 'mgmt', (select public.peran_saya()) = 'manajemen',
    'rows', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'j', jenis, 'kunci', kunci, 'n', nama, 'lama', lama, 'baru', baru, 'al', alasan, 'o', oleh, 'w', to_char(waktu at time zone 'Asia/Makassar', 'DD/MM/YYYY HH24:MI'), 'st', status, 'po', diputus_oleh,
        'pw', to_char(waktu_putus at time zone 'Asia/Makassar', 'DD/MM/YYYY HH24:MI'), 'cat', catatan) order by (status = 'Menunggu') desc, id desc), '[]')
      from (select * from bahan_resep_ajuan order by (status = 'Menunggu') desc, id desc limit 40) a)) else jsonb_build_object('ok', false, 'pesan', 'Akses ditolak.') end
$$;

create or replace function public.bbk_resep_putus(p_id bigint, p_aksi text, p_catatan text, p_oleh text) returns jsonb
language plpgsql security definer set search_path to 'public' as $$
declare peran text := (select public.peran_saya()); a bahan_resep_ajuan; r jsonb; st text; siapa text; cat text := public._rapi_spasi(p_catatan, 200);
begin
  st := case p_aksi when 'setuju' then 'Disetujui' when 'tolak' then 'Ditolak' when 'batal' then 'Batal' end;
  if st is null then return jsonb_build_object('ok', false, 'pesan', 'Aksi tidak dikenal.'); end if;
  if not coalesce(peran = 'manajemen' or (peran = 'bahan_baku' and p_aksi = 'batal'), false) then return jsonb_build_object('ok', false, 'pesan', 'Hanya manajemen Moscow Supplies yang bisa menyetujui atau menolak.'); end if;
  perform pg_advisory_xact_lock(hashtext('bahan_baku|tambah'));
  select * into a from bahan_resep_ajuan where id = p_id for update;
  if a.id is null then return jsonb_build_object('ok', false, 'pesan', 'Ajuan tidak ditemukan. Muat ulang.'); end if;
  if a.status = st then return jsonb_build_object('ok', true, 'pesan', 'Ajuan resep ' || a.nama || ' sudah ' || lower(st) || ' sebelumnya.'); end if;
  if a.status <> 'Menunggu' then return jsonb_build_object('ok', false, 'pesan', 'Ajuan resep ' || a.nama || ' sudah berstatus ' || lower(a.status) || '. Muat ulang.'); end if;
  if p_aksi = 'tolak' and length(coalesce(cat, '')) < 3 then return jsonb_build_object('ok', false, 'pesan', 'Tulis alasan ditolak.'); end if;
  siapa := case when peran = 'manajemen' then public._mgmt_nama() else coalesce(nullif(public._rapi_spasi(p_oleh, 40), ''), a.oleh) end;
  if p_aksi = 'setuju' then
    r := public.bbk_resep_ubah(a.jenis, a.kunci, a.baru, md5(a.lama::text), a.alasan, a.oleh);
    if not coalesce((r ->> 'ok')::boolean, false) then return jsonb_build_object('ok', false, 'pesan', 'Belum bisa disetujui: ' || coalesce(r ->> 'pesan', '') || ' Kalau perlu, tolak ajuan ini dan minta diajukan ulang.'); end if;
  end if;
  update bahan_resep_ajuan set status = st, diputus_oleh = siapa, waktu_putus = now(), catatan = nullif(cat, '') where id = a.id;
  if p_aksi <> 'batal' then
    insert into efek_antre (jenis, data) values ('tg', jsonb_build_object('asal', jsonb_build_object('e', '🧪', 'n', 'Bahan Baku', 'nama', siapa),
      'teks', case p_aksi when 'setuju' then '✅ <b>RESEP BARU DISETUJUI</b>' else '❌ <b>PERUBAHAN RESEP DITOLAK</b>' end || E'\n' || public._tg_esc(a.nama) || E'\nDiajukan: ' || public._tg_esc(coalesce(a.oleh, '')) || case when coalesce(cat, '') <> '' then E'\nCatatan: ' || public._tg_esc(cat) else '' end));
  end if;
  return jsonb_build_object('ok', true, 'pesan', 'Resep ' || a.nama || case p_aksi when 'setuju' then ' disetujui dan sudah berlaku.' when 'tolak' then ' ditolak. Resep lama tetap dipakai.' else ': ajuan dibatalkan. Resep lama tetap dipakai.' end);
end $$;

revoke execute on function public.bbk_resep_ajuan(), public.bbk_resep_putus(bigint, text, text, text) from public, anon;
grant execute on function public.bbk_resep_ajuan(), public.bbk_resep_putus(bigint, text, text, text) to authenticated;

do $mig$
declare d text; a text;
begin
  d := pg_get_functiondef('public.bbk_resep_ubah(text, text, jsonb, text, text, text)'::regprocedure);
  if d not like '%bahan_resep_ajuan%' then
    a := E'  if p_jenis = ''resep'' then\n    select array_agg(id order by'; if position(a in d) = 0 then raise exception 'pola bbk_resep_ubah'; end if;
    d := replace(d, a, $t$  -- sql/404: selain manajemen hanya mengajukan; resep berubah setelah di-ACC.
  if (select public.peran_saya()) is distinct from 'manajemen' then declare v_kunci text := kunci; v_baru jsonb := baru; begin
    v_nm := v_nm || case when p_jenis = 'warna' then ' (' || v_kel || ')' else '' end;
    if exists (select 1 from bahan_resep_ajuan z where z.jenis = p_jenis and z.kunci = v_kunci and z.status = 'Menunggu' and z.baru = v_baru) then
      return jsonb_build_object('ok', true, 'sama', true, 'pesan', 'Perubahan resep ' || v_nm || ' ini sudah diajukan dan menunggu ACC.'); end if;
    if exists (select 1 from bahan_resep_ajuan z where z.jenis = p_jenis and z.kunci = v_kunci and z.status = 'Menunggu') then
      return jsonb_build_object('ok', false, 'pesan', 'Resep ' || v_nm || ' masih punya ajuan lain yang menunggu ACC. Batalkan dulu ajuan itu kalau mau mengganti isinya.'); end if;
    insert into bahan_resep_ajuan (jenis, kunci, nama, lama, baru, alasan, oleh, email) values (p_jenis, v_kunci, v_nm, lama, v_baru, al, v_oleh, auth.email());
    insert into efek_antre (jenis, data) values ('tg', jsonb_build_object('asal', jsonb_build_object('e', '🧪', 'n', 'Bahan Baku', 'nama', v_oleh),
      'teks', E'🧪 <b>PERUBAHAN RESEP MENUNGGU ACC</b>\n' || public._tg_esc(v_nm) || E'\nOleh: ' || public._tg_esc(v_oleh) || E'\nAlasan: ' || public._tg_esc(al) || E'\n\nPeriksa di Master Data › Persetujuan › Perubahan resep.'));
    return jsonb_build_object('ok', true, 'ajuan', true, 'pesan', 'Perubahan resep ' || v_nm || ' terkirim dan menunggu ACC manajemen Moscow Supplies. Sampai disetujui, resep lama tetap dipakai.');
  end; end if;
$t$ || a);
    execute d;
  end if;
  d := pg_get_functiondef('public._menunggu_tindakan()'::regprocedure);
  if d not like '%bahan_resep_ajuan%' then
    a := E'  union all\n  select ''Disetujui, belum dibeli (lokal)'''; if position(a in d) = 0 then raise exception 'pola _menunggu_tindakan'; end if;
    execute replace(d, a, E'  union all\n  select ''Perubahan resep menunggu ACC'', ''Manajemen'', ''Resep '' || r.id, coalesce(r.nama, ''''), (k.t - (r.waktu at time zone ''Asia/Makassar'')::date)::int\n    from bahan_resep_ajuan r, kini k where r.status = ''Menunggu'' and (r.waktu at time zone ''Asia/Makassar'')::date <= k.t - 1\n' || a);
  end if;
end $mig$;
