-- 31 Des 2026: staf yang masih aktif tetapi tidak digaji lewat payroll pada bulan tertentu (keputusan manajemen).
-- Dipakai hitung gaji otomatis, daftar gaji, dan pemeriksaan sebelum ACC. Bulan lain tidak terpengaruh.
create table if not exists public.gaji_lewati (per text not null, nama text not null, alasan text, oleh text, waktu timestamptz not null default now(), primary key (per, nama));
alter table public.gaji_lewati enable row level security;
revoke all on public.gaji_lewati from anon, authenticated;
do $mig$
declare d text; a text;
begin
  d := pg_get_functiondef('public._gaji_berjalan_segarkan(text, text)'::regprocedure);
  if d not like '%gaji_lewati%' then
    a := 'if g.n is null or g.kel = ''Direksi'' then'; if position(a in d) = 0 then raise exception 'pola segarkan'; end if;
    execute replace(d, a, 'if g.n is null or g.kel = ''Direksi'' or exists (select 1 from gaji_lewati w where w.per = p_per and w.nama = g.n) then');
  end if;
  d := pg_get_functiondef('public.gaji_cek(text)'::regprocedure);
  if d not like '%gaji_lewati%' then
    a := 'where s.aktif and not exists ('; if position(a in d) = 0 then raise exception 'pola cek'; end if;
    execute replace(d, a, 'where s.aktif and not exists (select 1 from gaji_lewati w where w.per = p_per and w.nama = s.n) and not exists (');
  end if;
  d := pg_get_functiondef('public.gaji_data(text)'::regprocedure);
  if d not like '%gaji_lewati%' then
    a := 'from s where s.aktif and not exists ('; if position(a in d) = 0 then raise exception 'pola data'; end if;
    execute replace(d, a, 'from s where s.aktif and not exists (select 1 from gaji_lewati w where w.per = v_per and w.nama = s.n) and not exists (');
  end if;
end $mig$;
