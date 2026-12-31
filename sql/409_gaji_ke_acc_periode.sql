-- 31 Des 2026: _gaji_ke_acc mencari baris gaji lewat _gj_per(periode), jadi '2026-12' dan '01/12/2026' sama-sama terbaca (potongan kasbon tidak terlewat).
do $$ declare d text; a text; begin
  d := pg_get_functiondef((select oid from pg_proc where proname='_gaji_ke_acc' and pronamespace='public'::regnamespace));
  a := 'where periode = ''01/'' || substr(p_per, 6, 2) || ''/'' || substr(p_per, 1, 4) and btrim(nama) = btrim(p_nama)';
  if position(a in d) > 0 then execute replace(d, a, 'where public._gj_per(periode) = p_per and btrim(nama) = btrim(p_nama) and coalesce(status, ''Draft'') <> ''Ditolak'''); end if;
end $$;
