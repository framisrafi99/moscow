-- 397: pemanggil absen-pengingat mengirim kunci robot (28 Des 2026). Jadwalnya sendiri tidak berubah.
select cron.alter_job(j.jobid, command := format($c$
  select net.http_post(url := 'https://ufhuvwfudblbyrwzugaa.supabase.co/functions/v1/absen-pengingat',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-moscow-pengingat', '1', 'x-moscow-robot-kunci', (select kunci from public.robot_kunci where id = 1)),
    body := '{"jenis": "%s"}'::jsonb, timeout_milliseconds := %s)
$c$, x.jenis, x.batas))
  from cron.job j join (values ('absen-pengingat-masuk', 'masuk', 30000), ('absen-pengingat-pulang', 'pulang', 30000), ('toko-pengingat-jual', 'jual', 60000)) x(nama, jenis, batas) on x.nama = j.jobname;

do $$
declare d text := pg_get_functiondef('public.toko_ingatkan(text)'::regprocedure);
begin
  if position('x-moscow-robot-kunci' in d) = 0 then
    execute replace(d, '''x-moscow-pengingat'', ''1'')', '''x-moscow-pengingat'', ''1'', ''x-moscow-robot-kunci'', (select kunci from public.robot_kunci where id = 1))');
  end if;
end $$;
