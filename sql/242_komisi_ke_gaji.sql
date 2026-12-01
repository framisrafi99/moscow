-- 1 Des 2026 (SQL 242): komisi pengelola consignment (10% dari total uang yang diterima Moscow dari Medan, Sidoarjo, Renon)
-- otomatis menjadi BONUS gaji Framis Iqbal di payroll bulan yang sama.
-- Sumber angka: bh_kunci.setoran (total untuk Moscow per toko, disimpan saat invoice bagi hasil dikunci di Master Data > Bonus pengelola).
-- Hanya toko yang sudah dikunci yang dihitung. Diperbarui setiap kali kunci dipasang / dibuka.
-- Hanya selama gaji bulan itu masih Draft (belum Menunggu / Disetujui), sama seperti bonus Kenka.

create or replace function public._komisi_ke_gaji(p_per text) returns void
language plpgsql security definer set search_path to 'public' as $$
declare n int; tot numeric; v_bonus numeric; l record; cat text; v_st text;
begin
  if coalesce(p_per, '') !~ '^\d{4}-\d{2}$' then return; end if;
  select status into v_st from gaji_log where public._gj_per(periode) = p_per and status in ('Menunggu', 'Disetujui') limit 1;
  if v_st is not null then return; end if;
  select count(*), coalesce(sum(setoran), 0) into n, tot from bh_kunci
   where bulan = p_per and aktif and toko in ('Consignment Medan', 'Consignment Sidoarjo', 'Consignment Renon');
  v_bonus := round(tot * 0.10);
  cat := 'Bonus = komisi pengelola consignment KOM-CSG-' || replace(p_per, '-', '') || ' (10% x Rp ' || public._gd_fmt(tot) || ', ' || n || '/3 toko terkunci)';
  select * into l from gaji_log where public._gj_per(periode) = p_per and nama = 'Frames Rapi Iqbal' and status <> 'Ditolak' order by id desc limit 1;
  if not found then return; end if;
  update gaji_log set bonus = v_bonus,
    thp = coalesce(gaji_pokok, 0) + coalesce(uang_makan, 0) + coalesce(lembur, 0) + v_bonus - coalesce(bpjs_karyawan, 0) - coalesce(telat, 0) - coalesce(kasbon, 0),
    catatan = case when coalesce(catatan, '') ~ 'komisi pengelola consignment' then regexp_replace(catatan, 'Bonus = komisi pengelola consignment [^;]*', cat)
                   else nullif(concat_ws('; ', nullif(catatan, ''), cat), '') end
   where id = l.id;
end $$;

create or replace function public._bh_kunci_ke_gaji() returns trigger
language plpgsql security definer set search_path to 'public' as $$
begin
  perform public._komisi_ke_gaji(new.bulan);
  return new;
end $$;

create trigger bh_kunci_komisi after insert or update on public.bh_kunci for each row execute function public._bh_kunci_ke_gaji();

select public._komisi_ke_gaji('2026-11');
