-- 1 Des 2026 (SQL 253): ringkasan audit ke Telegram manajemen SEKALI SEHARI (07.30 WITA),
-- hanya kalau ada temuan Critical BARU (belum pernah dikirim). Pengganti pesan tiap jam (SQL 252).
-- Temuan dikenali dari modul + objek (mis. "Stok|K09"); temuan yang sudah hilang dihapus dari catatan,
-- sehingga kalau muncul lagi dikirim lagi.

create table if not exists public.agen_audit_tg (kunci text primary key, masalah text, pertama timestamptz not null default now());
alter table public.agen_audit_tg enable row level security;

create or replace function public.agen_audit_tg_pagi() returns text
language plpgsql security definer set search_path to 'public' as $$
declare d jsonb; j jsonb; baru text; n_baru int; n_kritis int;
begin
  select data into d from hasil_hitung where kunci = 'agen:audit';
  if d is null then return 'lewat: belum ada hasil audit'; end if;
  j := coalesce(d -> 'jumlah', '{}');
  create temp table if not exists _krit (kunci text primary key, masalah text, solusi text) on commit drop;
  truncate _krit;
  insert into _krit select distinct on (coalesce(p ->> 'm', '') || '|' || coalesce(p ->> 'o', p ->> 'masalah'))
      coalesce(p ->> 'm', '') || '|' || coalesce(p ->> 'o', p ->> 'masalah'), p ->> 'masalah', p ->> 'solusi'
    from jsonb_array_elements(coalesce(d -> 'peringatan', '[]')) p where p ->> 'p' = 'CRITICAL';
  select count(*) into n_kritis from _krit;
  select count(*), string_agg('• ' || public._tg_esc(coalesce(k.masalah, '')) || case when nullif(k.solusi, '') is not null then E'\n  → ' || public._tg_esc(k.solusi) else '' end, E'\n')
    into n_baru, baru from (select * from _krit k where not exists (select 1 from agen_audit_tg a where a.kunci = k.kunci) limit 8) k;
  delete from agen_audit_tg a where not exists (select 1 from _krit k where k.kunci = a.kunci);
  insert into agen_audit_tg (kunci, masalah) select kunci, masalah from _krit on conflict (kunci) do update set masalah = excluded.masalah;
  if coalesce(n_baru, 0) = 0 then return 'lewat: tidak ada Critical baru'; end if;
  perform public._gm_pribadi('🔎 <b>AUDIT PERUSAHAAN</b> · ringkasan pagi' || E'\n' ||
    '<b>' || n_baru || ' temuan Critical baru</b>' || E'\n' || baru || E'\n\n' ||
    'Total sekarang: 🔴 Critical ' || n_kritis || ' · 🟠 High ' || coalesce(j ->> 'HIGH', '0') || ' · 🟡 Medium ' || coalesce(j ->> 'MEDIUM', '0') || E'\n' ||
    '<i>Rincian: Master Data › Pusat agen › Audit</i>');
  return 'terkirim: ' || n_baru || ' baru';
end $$;
revoke all on function public.agen_audit_tg_pagi() from public, anon, authenticated;

-- temuan Critical yang sekarang sudah pernah dikirim tiap jam: dianggap sudah diketahui
insert into public.agen_audit_tg (kunci, masalah)
select distinct on (coalesce(p ->> 'm', '') || '|' || coalesce(p ->> 'o', p ->> 'masalah')) coalesce(p ->> 'm', '') || '|' || coalesce(p ->> 'o', p ->> 'masalah'), p ->> 'masalah'
from hasil_hitung h, jsonb_array_elements(coalesce(h.data -> 'peringatan', '[]')) p
where h.kunci = 'agen:audit' and p ->> 'p' = 'CRITICAL'
on conflict do nothing;

select cron.schedule('agen-audit-tg-pagi', '30 23 * * *', $c$ select public.agen_audit_tg_pagi() $c$);   -- 07.30 WITA
