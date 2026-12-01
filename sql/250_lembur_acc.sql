-- 1 Des 2026 (SQL 250): lembur wajib pengajuan + ACC manajemen, berlaku mulai 1 Des 2026.
-- * Staf mengajukan lembur di aplikasi Absensi (hari ini, kemarin, atau sampai 7 hari ke depan), satu pengajuan per hari.
-- * Hanya manajemen yang menyetujui / menolak.
-- * Payroll (mulai 1 Des 2026) hanya menghitung lembur di hari yang disetujui, paling lama 2 jam (120 menit) per hari,
--   dihitung dari absen pulang yang sebenarnya. Pulang lewat jam tanpa ACC = tidak lembur.
-- * Sebelum 1 Des 2026 aturan lama tetap (lembur otomatis dari absen).

create table if not exists public.absen_lembur (
  id bigserial primary key, staf_id bigint not null references public.absen_staf(id), tanggal date not null,
  jam_selesai time not null, pekerjaan text not null, status text not null default 'menunggu' check (status in ('menunggu','disetujui','ditolak','batal')),
  diajukan timestamptz not null default now(), diputus_oleh text, diputus timestamptz, catatan_putus text
);
create unique index if not exists absen_lembur_satu on public.absen_lembur (staf_id, tanggal) where status in ('menunggu','disetujui');
alter table public.absen_lembur enable row level security;

create or replace function public._lembur_mulai() returns date language sql immutable as $$ select date '2026-12-01' $$;
create or replace function public._lembur_maks() returns int language sql immutable as $$ select 120 $$;
create or replace function public._absen_lembur_acc(p_staf bigint, p_tgl date) returns boolean language sql stable security definer set search_path to 'public' as $$
  select exists (select 1 from absen_lembur where staf_id = p_staf and tanggal = p_tgl and status = 'disetujui');
$$;

create or replace function public.absen_lembur_ajukan(p_tanggal date, p_jam_selesai text, p_pekerjaan text) returns jsonb
language plpgsql security definer set search_path to 'public' as $$
declare s public.absen_staf; jp time; js time; hi date := public.absen_hari_ini(); kerja text := left(btrim(coalesce(p_pekerjaan, '')), 300);
begin
  s := public.absen_staf_saya();
  if s.id is null then return jsonb_build_object('ok', false, 'pesan', 'Akun ini belum terdaftar untuk absensi.'); end if;
  if p_tanggal is null or p_tanggal < hi - 1 or p_tanggal > hi + 7 then return jsonb_build_object('ok', false, 'pesan', 'Lembur bisa diajukan untuk hari ini, kemarin, atau sampai 7 hari ke depan.'); end if;
  if p_tanggal < public._lembur_mulai() then return jsonb_build_object('ok', false, 'pesan', 'Pengajuan lembur berlaku mulai 1 Desember 2026.'); end if;
  begin js := p_jam_selesai::time; exception when others then return jsonb_build_object('ok', false, 'pesan', 'Isi perkiraan jam selesai lembur.'); end;
  jp := coalesce(s.jam_pulang, time '17:00');
  if js <= jp then return jsonb_build_object('ok', false, 'pesan', 'Jam selesai lembur harus sesudah jam pulangmu (' || to_char(jp, 'HH24.MI') || ').'); end if;
  if js > jp + make_interval(mins => public._lembur_maks()) then
    return jsonb_build_object('ok', false, 'pesan', 'Lembur paling lama 2 jam per hari: paling lambat sampai jam ' || to_char(jp + make_interval(mins => public._lembur_maks()), 'HH24.MI') || '.');
  end if;
  if length(kerja) < 5 then return jsonb_build_object('ok', false, 'pesan', 'Tulis pekerjaan yang dikerjakan saat lembur.'); end if;
  perform pg_advisory_xact_lock(hashtext('lembur|' || s.id));
  if exists (select 1 from absen_lembur where staf_id = s.id and tanggal = p_tanggal and status in ('menunggu','disetujui')) then
    return jsonb_build_object('ok', false, 'pesan', 'Sudah ada pengajuan lembur di tanggal itu.');
  end if;
  insert into absen_lembur (staf_id, tanggal, jam_selesai, pekerjaan) values (s.id, p_tanggal, js, kerja);
  return jsonb_build_object('ok', true, 'pesan', 'Pengajuan lembur terkirim. Tunggu ACC manajemen.');
end $$;

create or replace function public.absen_lembur_batal(p_id bigint) returns jsonb
language plpgsql security definer set search_path to 'public' as $$
declare s public.absen_staf;
begin
  s := public.absen_staf_saya();
  update absen_lembur set status = 'batal' where id = p_id and staf_id = s.id and status = 'menunggu';
  if not found then return jsonb_build_object('ok', false, 'pesan', 'Pengajuan sudah diputus manajemen, tidak bisa dibatalkan.'); end if;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.absen_lembur_putus(p_id bigint, p_status text, p_catatan text) returns jsonb
language plpgsql security definer set search_path to 'public' as $$
begin
  if public.peran_saya() is distinct from 'manajemen' then return jsonb_build_object('ok', false, 'pesan', 'Lembur hanya bisa di-ACC manajemen Moscow Supplies.'); end if;
  if p_status not in ('disetujui', 'ditolak') then return jsonb_build_object('ok', false, 'pesan', 'Pilih setujui atau tolak.'); end if;
  if p_status = 'ditolak' and length(btrim(coalesce(p_catatan, ''))) < 3 then return jsonb_build_object('ok', false, 'pesan', 'Tulis alasan penolakan.'); end if;
  update absen_lembur set status = p_status, diputus_oleh = auth.email(), diputus = now(), catatan_putus = nullif(left(btrim(coalesce(p_catatan, '')), 300), '')
   where id = p_id and status in ('menunggu', 'disetujui', 'ditolak');
  if not found then return jsonb_build_object('ok', false, 'pesan', 'Pengajuan tidak ditemukan.'); end if;
  return jsonb_build_object('ok', true);
end $$;

grant execute on function public.absen_lembur_ajukan(date, text, text) to authenticated;
grant execute on function public.absen_lembur_batal(bigint) to authenticated;
grant execute on function public.absen_lembur_putus(bigint, text, text) to authenticated;

-- _gaji_absen_stat: mulai 1 Des 2026 lembur hanya di hari yang di-ACC, maks 120 menit per hari.
do $p$
declare d text := pg_get_functiondef('public._gaji_absen_stat'::regproc);
begin
  if position('_absen_lembur_acc' in d) > 0 then return; end if;
  d := replace(d, $a$        l := pl - (greatest(ms, jm) + 480); v_lh := v_lh + 1;$a$,
    $b$        l := pl - (greatest(ms, jm) + 480);
        if d >= public._lembur_mulai() then   -- SQL 250: wajib ACC, maks 2 jam
          l := case when public._absen_lembur_acc(s.id, d) then least(l, public._lembur_maks()) else 0 end;
        end if;
      end if;
      if l > 0 then
        v_lh := v_lh + 1;$b$);
  if position('_absen_lembur_acc' in d) = 0 then raise exception 'pola _gaji_absen_stat tidak ketemu'; end if;
  execute d;
end $p$;

-- absen_saya: daftar pengajuan lembur staf.
do $p$
declare d text := pg_get_functiondef('public.absen_saya'::regproc);
begin
  if position('absen_lembur' in d) > 0 then return; end if;
  d := replace(d, $a$    'masuk', public.absen_jam(h.masuk),$a$, $b$    'lembur', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'tanggal', x.tanggal, 'jam', to_char(x.jam_selesai, 'HH24.MI'), 'kerja', x.pekerjaan,
        'status', x.status, 'catatan', x.catatan_putus) order by x.tanggal desc) from (select * from public.absen_lembur where staf_id = s.id and status <> 'batal' order by tanggal desc limit 15) x), '[]'::jsonb),
    'masuk', public.absen_jam(h.masuk),$b$);
  if position('absen_lembur' in d) = 0 then raise exception 'pola absen_saya tidak ketemu'; end if;
  execute d;
end $p$;

-- absen_riwayat: tanda lembur di-ACC per hari.
do $p$
declare d text := pg_get_functiondef('public.absen_riwayat'::regproc);
begin
  if position('absen_lembur' in d) > 0 then return; end if;
  d := replace(d, $a$'koreksi', koreksi, 'uji', public.absen_uji_ket(tanggal))$a$,
    $b$'koreksi', koreksi, 'uji', public.absen_uji_ket(tanggal), 'lembur_acc', case when tanggal >= public._lembur_mulai() then public._absen_lembur_acc(staf_id, tanggal) end)$b$);
  if position('lembur_acc' in d) = 0 then raise exception 'pola absen_riwayat tidak ketemu'; end if;
  execute d;
end $p$;

-- absen_kelola_data: pengajuan lembur (menunggu + 60 hari) dan lembur ACC pada tanggal itu.
do $p$
declare d text := pg_get_functiondef('public.absen_kelola_data'::regproc);
begin
  if position('absen_lembur' in d) > 0 then return; end if;
  d := replace(d, $a$    'izin_hari', coalesce($a$, $b$    'lembur', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'staf_id', x.staf_id, 'tanggal', x.tanggal, 'jam', to_char(x.jam_selesai, 'HH24.MI'),
        'kerja', x.pekerjaan, 'status', x.status, 'oleh', x.diputus_oleh, 'catatan', x.catatan_putus) order by (x.status = 'menunggu') desc, x.tanggal desc)
      from (select * from public.absen_lembur where status <> 'batal' and (status = 'menunggu' or tanggal >= public.absen_hari_ini() - 60) order by tanggal desc limit 80) x), '[]'::jsonb),
    'lembur_acc', coalesce((select jsonb_agg(x.staf_id) from public.absen_lembur x where x.tanggal = p_tanggal and x.status = 'disetujui'), '[]'::jsonb),
    'lembur_mulai', public._lembur_mulai(),
    'izin_hari', coalesce($b$);
  if position('lembur_acc' in d) = 0 then raise exception 'pola absen_kelola_data tidak ketemu'; end if;
  execute d;
end $p$;
