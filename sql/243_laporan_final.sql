-- 1 Des 2026 (SQL 243): Report konsultan pajak bisa ditandai FINAL.
-- Saat final, seluruh data laporan bulan itu (semua bagian) disimpan; laporan selalu dibuka dari salinan itu,
-- jadi angka yang sudah dikirim ke konsultan tidak berubah walau data di accounting / payroll / bagi hasil dikoreksi.
-- Buka kunci wajib dengan alasan; riwayatnya tersimpan di laporan_final_log.

create table if not exists public.laporan_final (
  bulan text primary key, data jsonb not null, aktif boolean not null default true, oleh text, waktu timestamptz not null default now()
);
create table if not exists public.laporan_final_log (
  id bigserial primary key, bulan text not null, aksi text not null, alasan text, oleh text, waktu timestamptz not null default now()
);
alter table public.laporan_final enable row level security;
alter table public.laporan_final_log enable row level security;

create or replace function public.laporan_final_baca(p_bulan text) returns json
language plpgsql stable security definer set search_path to 'public' as $$
declare f record;
begin
  if (select public.peran_saya()) is distinct from 'manajemen' then return json_build_object('ok', false, 'pesan', 'Akses ditolak.'); end if;
  select * into f from laporan_final where bulan = p_bulan and aktif;
  if f.bulan is null then return json_build_object('ok', true, 'ada', false); end if;
  return json_build_object('ok', true, 'ada', true, 'data', f.data, 'oleh', f.oleh, 'waktu', to_char(f.waktu at time zone 'Asia/Makassar', 'DD/MM/YYYY HH24:MI'));
end $$;

create or replace function public.laporan_final_atur(p_bulan text, p_aksi text, p_data jsonb, p_alasan text) returns json
language plpgsql security definer set search_path to 'public' as $$
begin
  if (select public.peran_saya()) is distinct from 'manajemen' then return json_build_object('ok', false, 'pesan', 'Khusus manajemen Moscow Supplies.'); end if;
  if coalesce(p_bulan, '') !~ '^\d{4}-(0[1-9]|1[0-2])$' then return json_build_object('ok', false, 'pesan', 'Bulan tidak valid.'); end if;
  perform pg_advisory_xact_lock(hashtext('laporan_final|' || p_bulan));
  if p_aksi = 'final' then
    if exists (select 1 from laporan_final where bulan = p_bulan and aktif) then return json_build_object('ok', false, 'pesan', 'Laporan bulan ini sudah final.'); end if;
    if p_data is null or jsonb_typeof(p_data) <> 'object' then return json_build_object('ok', false, 'pesan', 'Data laporan kosong.'); end if;
    insert into laporan_final (bulan, data, aktif, oleh, waktu) values (p_bulan, p_data, true, 'manajemen Moscow Supplies', now())
    on conflict (bulan) do update set data = excluded.data, aktif = true, oleh = excluded.oleh, waktu = excluded.waktu;
    insert into laporan_final_log (bulan, aksi, alasan, oleh) values (p_bulan, 'final', nullif(btrim(coalesce(p_alasan, '')), ''), auth.email());
    return json_build_object('ok', true, 'pesan', 'Laporan ditandai FINAL. Angkanya tidak berubah lagi sampai kunci dibuka.');
  elsif p_aksi = 'buka' then
    if length(btrim(coalesce(p_alasan, ''))) < 3 then return json_build_object('ok', false, 'pesan', 'Tulis alasan membuka kunci laporan.'); end if;
    update laporan_final set aktif = false where bulan = p_bulan and aktif;
    if not found then return json_build_object('ok', false, 'pesan', 'Laporan bulan ini belum final.'); end if;
    insert into laporan_final_log (bulan, aksi, alasan, oleh) values (p_bulan, 'buka', left(btrim(p_alasan), 300), auth.email());
    return json_build_object('ok', true, 'pesan', 'Kunci laporan dibuka. Angka kembali dihitung dari data terbaru.');
  end if;
  return json_build_object('ok', false, 'pesan', 'Aksi tidak dikenal.');
end $$;

revoke all on function public.laporan_final_baca(text) from public, anon;
revoke all on function public.laporan_final_atur(text, text, jsonb, text) from public, anon;
grant execute on function public.laporan_final_baca(text) to authenticated;
grant execute on function public.laporan_final_atur(text, text, jsonb, text) to authenticated;
