-- 278 (10 Des 2026): invoice bagi hasil consignment menuliskan bahwa setoran wajib ditransfer ke Rekening PT.
-- Setoran Medan Oktober & November ternyata masuk Rekening Belanja. Nomor rekening diambil dari
-- kasir_setelan 'Invoice order' (sama dengan invoice order), tidak ditulis di kode.
do $$ declare d text := pg_get_functiondef('public.toko_bahan_bagi_hasil'::regproc); begin
  if position('rekpt' in d) > 0 then return; end if;
  if position('declare live jsonb; k record;' in d) = 0 or position('if k.toko is null then return live::json; end if;' in d) = 0 or position('''setoran'', k.setoran)))::json;' in d) = 0 then raise exception 'pola tidak ditemukan'; end if;
  d := replace(d, 'declare live jsonb; k record;', 'declare live jsonb; k record; rk jsonb := jsonb_build_object(''rekpt'', coalesce((select data ->> ''rek'' from kasir_setelan where toko = ''Invoice order''), ''''));');
  d := replace(d, 'if k.toko is null then return live::json; end if;', 'if k.toko is null then return (live || rk)::json; end if;');
  d := replace(d, '''setoran'', k.setoran)))::json;', '''setoran'', k.setoran)) || rk)::json;');
  execute d;
end $$;
