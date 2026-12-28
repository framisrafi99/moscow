-- 400 (28 Des 2026): staf lembur otomatis yang absen pulang lewat jam lembur wajib memilih: "lembur" atau "lupa absen pulang".
-- * lembur = jam asli, menitnya dihitung.  * lupa = jam pulang dicatat jam pulang biasa, tanpa lembur; jam asli disimpan di absen_log.
alter table public.absen_hari add column if not exists pulang_pilihan text check (pulang_pilihan in ('lembur', 'lupa'));
do $p$
declare d text := pg_get_functiondef((select oid from pg_proc where proname = 'absen_catat' and pronamespace = 'public'::regnamespace));
begin
  if position('p_pilihan' in d) > 0 then return; end if;
  d := replace(d, 'p_foto text)', 'p_foto text, p_pilihan text DEFAULT NULL::text)');
  d := replace(d, 'batas double precision;' || chr(10) || 'begin', 'batas double precision; v_dari time; v_lewat int := 0; v_pulang timestamptz := now(); v_lupa boolean := false;' || chr(10) || 'begin');
  d := replace(d, '    update public.absen_hari set pulang = now(),', $b$    if not public._absen_wfh(s.id, tg) and extract(dow from tg)::int = any (coalesce(s.hari_kerja, array[1,2,3,4,5,6])) then
      v_dari := public._lembur_oto_dari(s.id, tg);
      if v_dari is not null then
        v_lewat := (extract(hour from now() at time zone 'Asia/Makassar') * 60 + extract(minute from now() at time zone 'Asia/Makassar'))::int - (extract(hour from v_dari) * 60 + extract(minute from v_dari))::int;
      end if;
    end if;
    if v_lewat > 0 then
      if p_pilihan is null or p_pilihan not in ('lembur', 'lupa') then
        return jsonb_build_object('ok', false, 'pesan', 'Pilih dulu: lembur atau lupa absen pulang. Kalau pilihannya tidak muncul, tutup lalu buka lagi aplikasi Absensi.');
      end if;
      if p_pilihan = 'lupa' then
        v_lupa := true;
        v_pulang := greatest((tg + coalesce(s.jam_pulang, time '17:00')) at time zone 'Asia/Makassar', h.masuk + interval '1 minute');
        insert into public.absen_log (staf_id, tanggal, aksi, isi) values (s.id, tg, 'lupa_pulang', jsonb_build_object('pulang_asli', public.absen_jam(now()), 'pulang', public.absen_jam(v_pulang)));
      end if;
    end if;
    update public.absen_hari set pulang = v_pulang, pulang_pilihan = case when v_lewat > 0 then p_pilihan end,
      catatan = case when v_lupa then 'Lupa absen pulang (absen asli ' || public.absen_jam(now()) || ')' else catatan end,$b$);
  d := replace(d, $a$'jam', public.absen_jam(now()),$a$, $b$'jam', public.absen_jam(v_pulang), 'lupa', v_lupa,$b$);
  d := replace(d, $a$'lembur', case when p_jenis = 'pulang' then$a$, $b$'lembur', case when p_jenis = 'pulang' and not v_lupa then$b$);
  if position('v_dari time' in d) = 0 or position('pulang_pilihan = case' in d) = 0 or position('''lupa'', v_lupa' in d) = 0 or position('not v_lupa then' in d) = 0 or position('p_pilihan text DEFAULT' in d) = 0 then raise exception 'pola absen_catat'; end if;
  drop function public.absen_catat(text, double precision, double precision, real, text);
  execute d;
  revoke execute on function public.absen_catat(text, double precision, double precision, real, text, text) from public, anon;
  grant execute on function public.absen_catat(text, double precision, double precision, real, text, text) to authenticated, service_role;

  -- Pilihan "lupa" tidak pernah dihitung lembur (termasuk Doni, jam pulang 15.00).
  d := pg_get_functiondef('public._lembur_oto_menit(bigint, date)'::regprocedure);
  d := replace(d, 'h.pulang is not null', 'h.pulang is not null and h.pulang_pilihan is distinct from ''lupa''');
  if position('pulang_pilihan' in d) = 0 then raise exception 'pola _lembur_oto_menit'; end if;
  execute d;

  d := pg_get_functiondef('public.absen_kelola_data(date)'::regprocedure);
  d := replace(d, $a$'koreksi', h.koreksi,$a$, $b$'koreksi', h.koreksi, 'pilihan', h.pulang_pilihan,$b$);
  if position('pulang_pilihan' in d) = 0 then raise exception 'pola absen_kelola_data'; end if;
  execute d;

  -- Koreksi manajemen menghapus pilihan staf: jam hasil koreksi yang dipakai.
  d := pg_get_functiondef((select oid from pg_proc where proname = 'absen_koreksi' and pronamespace = 'public'::regnamespace));
  d := replace(d, 'koreksi = true, catatan', 'koreksi = true, pulang_pilihan = null, catatan');
  if position('pulang_pilihan' in d) = 0 then raise exception 'pola absen_koreksi'; end if;
  execute d;

  d := pg_get_functiondef('public.absen_saya()'::regprocedure);
  d := replace(d, $a$'lembur_oto', public._lembur_oto($a$, $b$'pilihan', h.pulang_pilihan, 'lembur_oto', public._lembur_oto($b$);
  if position('pulang_pilihan' in d) = 0 then raise exception 'pola absen_saya'; end if;
  execute d;
end $p$;
notify pgrst, 'reload schema';
