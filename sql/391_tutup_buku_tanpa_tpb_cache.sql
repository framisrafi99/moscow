-- 391 (28 Des 2026): tutup buku tanpa antrean tpb_cache + waktu memakai clock_timestamp().
-- 1) tutup_buku_tutup / tutup_buku_buka tidak lagi menulis efek_antre jenis 'tpb_cache'. Antrean itu tidak punya pemroses
--    (efek-hitung hanya mengambil terima_po / pgd_ajukan / biaya_po) sehingga selalu menggantung; md:tpb dan laporan bulan lalu
--    sudah disegarkan jadwal hitung-potret-tpb dan hitung-potret-laporan-lalu.
-- 2) Kolom waktu memakai clock_timestamp(), bukan now(): kalau buka lalu tutup dijalankan dalam satu transaksi (24 Des: #13 Dibuka
--    & #14 Ditutup tercatat di jam yang persis sama), urutannya tetap jelas dan baris Ditutup selalu terbaca paling akhir.
-- Isi lain fungsi sama dengan sql/134 (file itu juga sudah diperbarui).
create or replace function public.tutup_buku_tutup(p_bulan text, p_saldo jsonb, p_ring jsonb, p_oto jsonb, p_stok jsonb, p_catatan text)
returns json language plpgsql volatile security definer set search_path = public as $$
declare nb text; kini text := to_char((now() at time zone 'Asia/Makassar')::date, 'YYYY-MM'); o text;
  nm text[] := array['Januari','Februari','Maret','April','Mei','Juni','Juli','Agustus','September','Oktober','November','Desember'];
begin
  if (select public.peran_saya()) is distinct from 'manajemen' then return json_build_object('ok', false, 'pesan', 'Akses ditolak.'); end if;
  if coalesce(p_bulan, '') !~ '^\d{4}-(0[1-9]|1[0-2])$' then return json_build_object('ok', false, 'pesan', 'Bulan tidak valid.'); end if;
  nb := nm[right(p_bulan, 2)::int] || ' ' || left(p_bulan, 4);
  if p_bulan >= kini then return json_build_object('ok', false, 'pesan', 'Bulan berjalan belum bisa ditutup. Tutup buku dilakukan setelah bulan selesai.'); end if;
  if jsonb_typeof(p_oto) is distinct from 'array' or jsonb_typeof(p_saldo) is distinct from 'object' then return json_build_object('ok', false, 'pesan', 'Data tutup buku tidak lengkap.'); end if;
  perform pg_advisory_xact_lock(hashtext('tutup_buku'));
  if public._tb_tolak(p_bulan || '-01') <> '' then return json_build_object('ok', true, 'pesan', 'Buku ' || nb || ' sudah ditutup sebelumnya.'); end if;
  o := p_oto::text;
  if length(o) > 45000 then
    select coalesce(jsonb_agg(jsonb_build_object('t', e ->> 't', 'a', e ->> 'a', 'k', e ->> 'k', 'kel', e ->> 'kel', 'v', round(public._mp_n(e ->> 'v')), 's', coalesce(e ->> 's', ''))), '[]')::text
      into o from jsonb_array_elements(p_oto) e;
  end if;
  insert into tutup_buku (bulan, status, waktu, oleh, saldo, ring, oto, stok, catatan)
  values (p_bulan, 'Ditutup', clock_timestamp(), 'manajemen Moscow Supplies', p_saldo::text, coalesce(p_ring, 'null'::jsonb)::text, o, coalesce(p_stok, 'null'::jsonb)::text, left(coalesce(p_catatan, ''), 1000));
  return json_build_object('ok', true, 'pesan', 'Buku ' || nb || ' ditutup. Catatan accounting bulan itu sekarang terkunci dan penjualan otomatisnya dibekukan.');
end $$;
revoke all on function public.tutup_buku_tutup(text, jsonb, jsonb, jsonb, jsonb, text) from public, anon;
grant execute on function public.tutup_buku_tutup(text, jsonb, jsonb, jsonb, jsonb, text) to authenticated;

create or replace function public.tutup_buku_buka(p_bulan text, p_alasan text)
returns json language plpgsql volatile security definer set search_path = public as $$
declare nb text; al text := btrim(regexp_replace(coalesce(p_alasan, ''), '\s+', ' ', 'g'));
  nm text[] := array['Januari','Februari','Maret','April','Mei','Juni','Juli','Agustus','September','Oktober','November','Desember'];
begin
  if (select public.peran_saya()) is distinct from 'manajemen' then return json_build_object('ok', false, 'pesan', 'Akses ditolak.'); end if;
  if coalesce(p_bulan, '') !~ '^\d{4}-(0[1-9]|1[0-2])$' then return json_build_object('ok', false, 'pesan', 'Bulan tidak valid.'); end if;
  nb := nm[right(p_bulan, 2)::int] || ' ' || left(p_bulan, 4);
  perform pg_advisory_xact_lock(hashtext('tutup_buku'));
  if public._tb_tolak(p_bulan || '-01') = '' then return json_build_object('ok', false, 'pesan', 'Bulan itu belum ditutup.'); end if;
  if length(al) < 3 then return json_build_object('ok', false, 'pesan', 'Tulis alasan membuka kembali buku bulan ini.'); end if;
  insert into tutup_buku (bulan, status, waktu, oleh, saldo, ring, oto, stok, catatan)
  values (p_bulan, 'Dibuka', clock_timestamp(), 'manajemen Moscow Supplies', '', '', '', '', left('Dibuka kembali: ' || al, 300));
  return json_build_object('ok', true, 'pesan', 'Buku ' || nb || ' dibuka kembali. Jangan lupa tutup lagi setelah koreksi selesai.');
end $$;
revoke all on function public.tutup_buku_buka(text, text) from public, anon;
grant execute on function public.tutup_buku_buka(text, text) to authenticated;

select 'ok391' as ok;
