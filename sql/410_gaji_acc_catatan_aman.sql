-- 1 Jan 2027 (SQL 410): catatan ACC payroll tidak lagi menimpa asal bonus.
-- Dulu gaji_putus mengganti seluruh catatan bila ACC diberi catatan, sehingga penanda "bagi hasil Kenka" hilang dan
-- _gaji_ke_acc bisa mencatat bonus Kenka dua kali. Sekarang: (1) catatan ACC ditambahkan di belakang catatan lama,
-- (2) bonus Kenka dibaca langsung dari tabel kenka_bh, catatan hanya cadangan.
do $m$
declare d text; b text;
begin
  d := pg_get_functiondef('public.gaji_putus(text,text,text)'::regprocedure);
  b := replace(d,
$a$catatan = case when v_cat <> '' then case p_aksi when 'setuju' then 'Disetujui: ' when 'tolak' then 'Dikembalikan: ' else 'Dibuka kembali: ' end || v_cat
                          else nullif(r.cat, '') end$a$,
$a$catatan = case when v_cat <> '' then concat_ws(' | ',
                               nullif(btrim(regexp_replace(coalesce(gaji_log.catatan, ''), '(^|\s*\|\s*)(Disetujui|Dikembalikan|Dibuka kembali): .*$', '')), ''),
                               case p_aksi when 'setuju' then 'Disetujui: ' when 'tolak' then 'Dikembalikan: ' else 'Dibuka kembali: ' end || v_cat)
                          else gaji_log.catatan end$a$);
  if b = d then raise exception 'gaji_putus: bagian catatan tidak ditemukan'; end if;
  execute b;

  d := pg_get_functiondef('public._gaji_ke_acc(text,text,numeric,text,timestamptz)'::regprocedure);
  b := replace(d,
$a$bon := case when coalesce(g.catatan, '') ilike '%bagi hasil Kenka%' then round(coalesce(g.bonus, 0)) else 0 end;$a$,
$a$bon := coalesce(
    (select least(round(coalesce(g.bonus, 0)), round(k.nilai))   -- hanya Mike & Junior; staf lain (mis. bonus konten) tidak kena
       from (select case btrim(p_nama) when 'Michael Bogaard' then total_mike when 'Francois Junior Bogaard' then total_junior end nilai
               from kenka_bh where bulan = p_per limit 1) k where k.nilai is not null),
    case when coalesce(g.catatan, '') ilike '%bagi hasil Kenka%' then round(coalesce(g.bonus, 0)) else 0 end);$a$);
  if b = d then raise exception '_gaji_ke_acc: bagian bonus tidak ditemukan'; end if;
  execute b;
end $m$;
