-- 258 (2 Des 2026): kotak saran / permintaan data dari konsultan pajak (konsultan.html › Kotak saran).
-- Konsultan menulis permintaan; manajemen dapat pesan Telegram pribadi, lalu menandai Diproses / Selesai dan membalas.
create table if not exists public.konsultan_saran (
  id bigserial primary key, isi text not null, bulan text, status text not null default 'baru' check (status in ('baru', 'diproses', 'selesai')),
  balasan text, oleh text, email text, dibuat timestamptz not null default now(), diubah timestamptz);
alter table public.konsultan_saran enable row level security;

create or replace function public.konsultan_saran_kirim(p_isi text, p_bulan text) returns jsonb language plpgsql security definer set search_path to 'public' as $f$
declare v_isi text := btrim(coalesce(p_isi, '')); v_email text := lower(coalesce(auth.jwt() ->> 'email', '')); v_peran text := public.peran_saya(); v_id bigint;
begin
  if not public._konsultan_boleh() then return jsonb_build_object('ok', false, 'pesan', 'Akses ditolak.'); end if;
  if length(v_isi) < 5 then return jsonb_build_object('ok', false, 'pesan', 'Tulis permintaannya dulu.'); end if;
  if length(v_isi) > 2000 then return jsonb_build_object('ok', false, 'pesan', 'Terlalu panjang, maksimal 2.000 huruf.'); end if;
  perform pg_advisory_xact_lock(hashtext('konsultan_saran:' || v_email));
  -- tekan dua kali / kirim ulang isi yang sama dalam 10 menit tidak membuat catatan dobel
  if exists (select 1 from public.konsultan_saran where email = v_email and isi = v_isi and dibuat > now() - interval '10 minutes') then
    return jsonb_build_object('ok', true, 'dobel', true, 'pesan', 'Permintaan ini sudah terkirim.');
  end if;
  insert into public.konsultan_saran (isi, bulan, oleh, email) values (v_isi, nullif(p_bulan, ''),
    case when v_peran = 'konsultan_pajak' then 'Konsultan pajak' else 'manajemen Moscow Supplies' end, v_email) returning id into v_id;
  if v_peran = 'konsultan_pajak' then
    begin
      perform public._gm_pribadi('📮 <b>Permintaan baru dari konsultan pajak</b>' || case when nullif(p_bulan, '') is not null then ' (' || public._tg_aman(p_bulan) || ')' else '' end ||
        E'\n\n' || public._tg_aman(left(v_isi, 1500)) || E'\n\nBalas di aplikasi: Konsultan pajak › Kotak saran.');
    exception when others then null;
    end;
  end if;
  return jsonb_build_object('ok', true, 'id', v_id, 'pesan', 'Terkirim ke manajemen Moscow Supplies.');
end $f$;

create or replace function public.konsultan_saran_daftar() returns jsonb language plpgsql stable security definer set search_path to 'public' as $f$
begin
  if not public._konsultan_boleh() then return jsonb_build_object('ok', false, 'pesan', 'Akses ditolak.'); end if;
  return jsonb_build_object('ok', true, 'rows', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'isi', isi, 'bulan', bulan, 'status', status, 'balasan', balasan, 'oleh', oleh,
    'dibuat', to_char(dibuat at time zone 'Asia/Makassar', 'DD/MM/YYYY HH24:MI'), 'diubah', to_char(diubah at time zone 'Asia/Makassar', 'DD/MM/YYYY HH24:MI'))
    order by (status = 'selesai'), dibuat desc), '[]'::jsonb) from public.konsultan_saran));
end $f$;

create or replace function public.konsultan_saran_balas(p_id bigint, p_status text, p_balasan text) returns jsonb language plpgsql security definer set search_path to 'public' as $f$
begin
  if public.peran_saya() is distinct from 'manajemen' then return jsonb_build_object('ok', false, 'pesan', 'Hanya manajemen yang bisa membalas.'); end if;
  if p_status not in ('baru', 'diproses', 'selesai') then return jsonb_build_object('ok', false, 'pesan', 'Status tidak dikenal.'); end if;
  update public.konsultan_saran set status = p_status, balasan = nullif(btrim(coalesce(p_balasan, '')), ''), diubah = now() where id = p_id;
  if not found then return jsonb_build_object('ok', false, 'pesan', 'Permintaan tidak ditemukan.'); end if;
  return jsonb_build_object('ok', true);
end $f$;

revoke all on function public.konsultan_saran_kirim(text, text), public.konsultan_saran_daftar(), public.konsultan_saran_balas(bigint, text, text) from public, anon;
grant execute on function public.konsultan_saran_kirim(text, text), public.konsultan_saran_daftar(), public.konsultan_saran_balas(bigint, text, text) to authenticated;
