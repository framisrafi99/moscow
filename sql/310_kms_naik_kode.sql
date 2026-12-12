-- 12 Des 2026: catatan kenaikan harga kemasan (_kms_naik) menyimpan NAMA bahan di kolom kode
-- (mis. kode "BT1 - 100ml" padahal kodenya BT1). Sekarang kode diambil dari daftar bahan;
-- nama tetap seperti sebelumnya. Juga membetulkan 3 catatan lama (BT1, BT8, BT16).
CREATE OR REPLACE FUNCTION public._kms_naik(p_id bigint, p_pengisi text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare r record; l record; hs numeric; kunci text; bn text; bk text; bkel text; bs text;
begin
  select id, baris_sheet, tanggal, jenis, public._rapi(nama, 60) n, qty, harga_total, public._rapi(supplier, 60) sup into r from bahan_masuk where id = p_id;
  if r.id is null or r.tanggal is null or r.n = '' or not (coalesce(r.qty, 0) > 0) or not (coalesce(r.harga_total, 0) > 0) then return; end if;
  hs := r.harga_total / r.qty; kunci := lower(r.n);
  select x.tanggal t, round(x.harga_total / x.qty, 2) hs into l from bahan_masuk x
   where x.id <> r.id and lower(public._rapi(x.nama, 60)) = kunci and x.tanggal is not null and coalesce(x.qty, 0) > 0 and coalesce(x.harga_total, 0) > 0
     and round(x.harga_total / x.qty, 2) > 0
     and (x.tanggal < r.tanggal or (x.tanggal = r.tanggal and coalesce(x.baris_sheet, 2147483647) < coalesce(r.baris_sheet, 2147483647)))
   order by x.tanggal desc, coalesce(x.baris_sheet, 2147483647) desc, x.id desc limit 1;
  if l.hs is null or not (hs > l.hs + 0.005) then return; end if;
  select public._rapi(a.nama, 60), nullif(upper(btrim(coalesce(a.kode, ''))), ''),
         case when a.catatan ~* 'packag' then 'Packaging' when a.jenis ~* 'stik' then 'Stiker' else 'Botol' end,
         coalesce(nullif(public._rapi(a.satuan, 15), ''), case when a.jenis ~* 'stik' then case when a.nama ~* 'roll' then 'roll' else 'lembar' end else 'pcs' end)
    into bn, bk, bkel, bs from bahan a where lower(public._rapi(a.nama, 60)) = kunci and (a.jenis ~* 'stik' or a.jenis ~* 'botol')
   order by coalesce(a.baris_sheet, 2147483647) desc, a.id desc limit 1;
  if bn is null then bn := r.n; bkel := 'Botol'; bs := 'pcs'; end if;
  perform public._hrg_catat(jsonb_build_array(jsonb_build_object('sumber', 'Harga kemasan', 'no', 'masuk ' || to_char(r.tanggal, 'DD/MM/YYYY'),
    'kel', bkel, 'k', coalesce(bk, bn), 'n', bn || ' (per ' || bs || ')', 'w', '', 'lama', l.hs, 'tgLama', to_char(l.t, 'YYYY-MM-DD'),
    'baru', round(hs, 2), 'sup', r.sup, 'pg', public._rapi(p_pengisi, 40))));
end $function$;

update harga_naik_log h set kode = upper(btrim(a.kode))
  from bahan a
 where h.sumber = 'Harga kemasan' and coalesce(btrim(a.kode), '') <> ''
   and lower(public._rapi(a.nama, 60)) = lower(public._rapi(h.kode, 60))
   and upper(btrim(h.kode)) <> upper(btrim(a.kode));
