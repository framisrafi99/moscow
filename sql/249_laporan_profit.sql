-- 1 Des 2026 (SQL 249): ringkasan profit per bulan untuk Mike dan Junior (aplikasi Kendali Bisnis › Profit bulanan).
-- Angka diambil dari laporan konsultan (laporan.js, laba bersih sebelum pajak) setiap kali manajemen membukanya,
-- jadi satu sumber angka dengan laporan konsultan. Status FINAL mengikuti laporan_final (SQL 243).
-- Mike / Junior / manajemen bisa menulis catatan per bulan.

create table if not exists public.laporan_profit (
  bulan text primary key, data jsonb not null, diperbarui timestamptz not null default now(),
  catatan text, catatan_oleh text, catatan_waktu timestamptz
);
alter table public.laporan_profit enable row level security;

create or replace function public.laporan_profit_simpan(p_bulan text, p_data jsonb, p_final boolean) returns json
language plpgsql security definer set search_path to 'public' as $$
declare fin boolean;
begin
  if (select public.peran_saya()) is distinct from 'manajemen' then return json_build_object('ok', false); end if;
  if coalesce(p_bulan, '') !~ '^\d{4}-(0[1-9]|1[0-2])$' or p_data is null or jsonb_typeof(p_data) <> 'object' then return json_build_object('ok', false); end if;
  fin := exists (select 1 from laporan_final where bulan = p_bulan and aktif);
  -- laporan final: hanya angka final yang boleh menimpa (angka hitung ulang tidak menggeser angka final)
  if fin and not coalesce(p_final, false) then return json_build_object('ok', true, 'lewat', true); end if;
  insert into laporan_profit (bulan, data, diperbarui) values (p_bulan, p_data, now())
  on conflict (bulan) do update set data = excluded.data, diperbarui = now();
  return json_build_object('ok', true);
end $$;

create or replace function public.laporan_profit_baca() returns json
language plpgsql stable security definer set search_path to 'public' as $$
begin
  if not public._boleh_peran(array['manajemen', 'kendali_bisnis']) then return json_build_object('ok', false, 'pesan', 'Akses ditolak.'); end if;
  return json_build_object('ok', true, 'rows', coalesce((select json_agg(json_build_object('bulan', p.bulan, 'data', p.data,
      'final', exists (select 1 from laporan_final f where f.bulan = p.bulan and f.aktif),
      'final_waktu', (select to_char(f.waktu at time zone 'Asia/Makassar', 'DD/MM/YYYY') from laporan_final f where f.bulan = p.bulan and f.aktif),
      'diperbarui', to_char(p.diperbarui at time zone 'Asia/Makassar', 'DD/MM/YYYY HH24:MI'),
      'catatan', p.catatan, 'catatan_oleh', p.catatan_oleh, 'catatan_waktu', to_char(p.catatan_waktu at time zone 'Asia/Makassar', 'DD/MM/YYYY'))
    order by p.bulan desc) from laporan_profit p), '[]'::json));
end $$;

create or replace function public.laporan_profit_catatan(p_bulan text, p_catatan text, p_oleh text) returns json
language plpgsql security definer set search_path to 'public' as $$
begin
  if not public._boleh_peran(array['manajemen', 'kendali_bisnis']) then return json_build_object('ok', false, 'pesan', 'Akses ditolak.'); end if;
  update laporan_profit set catatan = nullif(left(btrim(coalesce(p_catatan, '')), 1000), ''),
    catatan_oleh = nullif(left(btrim(coalesce(p_oleh, '')), 40), ''), catatan_waktu = now()
  where bulan = p_bulan;
  if not found then return json_build_object('ok', false, 'pesan', 'Bulan belum ada.'); end if;
  return json_build_object('ok', true, 'pesan', 'Catatan tersimpan.');
end $$;

revoke all on function public.laporan_profit_simpan(text, jsonb, boolean) from public, anon;
revoke all on function public.laporan_profit_baca() from public, anon;
revoke all on function public.laporan_profit_catatan(text, text, text) from public, anon;
grant execute on function public.laporan_profit_simpan(text, jsonb, boolean) to authenticated;
grant execute on function public.laporan_profit_baca() to authenticated;
grant execute on function public.laporan_profit_catatan(text, text, text) to authenticated;
