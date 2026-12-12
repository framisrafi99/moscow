-- 305: peringatan Telegram untuk sambungan API marketplace (TikTok/Tokopedia, Shopee).
-- Dipasang 12 Des 2026.
--
-- Dikirim sebagai pesan pribadi ke akun Telegram manajemen (jalur 'pl_gm', sql/190),
-- bukan ke grup staf. Dua sumber:
--   1. Pemicu di mp_api_log: setiap kegagalan perpanjangan izin, tarik pesanan,
--      pengambilan token, atau gangguan fungsi. Pesan "kembali normal" dikirim saat
--      kejadian yang sama berhasil lagi.
--   2. Pemeriksa tiap jam (mp_api_pantau): menangkap kegagalan yang tidak sempat
--      tercatat, misalnya fungsi tidak jalan sama sekali. Memeriksa sisa masa izin
--      dan kapan pesanan terakhir berhasil ditarik.
--
-- Anti-banjir: masalah yang sama hanya dikirim ulang paling cepat 6 jam sekali
-- (izin hampir habis: 12 jam sekali). Percobaan dengan kunci salah tidak dikirim.

create table if not exists public.mp_api_peringatan (
  platform text not null,
  jenis text not null,
  gagal_sejak timestamptz,
  terakhir_kirim timestamptz,
  jumlah int not null default 0,
  rincian text,
  primary key (platform, jenis)
);
alter table public.mp_api_peringatan enable row level security;
revoke all on public.mp_api_peringatan from anon, authenticated;

create or replace function public._mp_api_nama(p text)
returns text language sql immutable set search_path = '' as $$
  select case p when 'tiktok' then 'Tokopedia/TikTok' when 'shopee' then 'Shopee' when 'lazada' then 'Lazada' else coalesce(p, '-') end
$$;

-- Catat masalah dan kirim bila belum dikirim dalam p_jeda.
create or replace function public._mp_api_masalah(p_platform text, p_jenis text, p_judul text, p_akibat text, p_rincian text, p_jeda interval)
returns void language plpgsql security definer set search_path = public as $$
declare r record;
begin
  insert into mp_api_peringatan as x (platform, jenis, gagal_sejak, jumlah, rincian)
  values (p_platform, p_jenis, now(), 1, left(p_rincian, 300))
  on conflict (platform, jenis) do update
    set gagal_sejak = coalesce(x.gagal_sejak, now()), jumlah = x.jumlah + 1, rincian = left(p_rincian, 300)
  returning * into r;
  if r.terakhir_kirim is not null and r.terakhir_kirim > now() - p_jeda then return; end if;
  perform public._gm_pribadi(
    '🔌 <b>SAMBUNGAN MARKETPLACE</b> · ' || public._tg_esc(public._mp_api_nama(p_platform)) || E'\n\n' ||
    '⚠️ <b>' || public._tg_esc(p_judul) || '</b>' ||
    case when r.jumlah > 1 then ' (' || r.jumlah || 'x sejak ' || to_char(r.gagal_sejak at time zone 'Asia/Makassar', 'DD/MM HH24:MI') || ')' else '' end ||
    E'\n\n' || public._tg_esc(p_akibat) ||
    E'\n\nPenjualan di toko tetap berjalan normal. Yang terganggu hanya data yang masuk ke Master Data.' ||
    E'\n\n<i>Kode: ' || public._tg_esc(left(coalesce(p_rincian, '-'), 200)) || '</i>');
  update mp_api_peringatan set terakhir_kirim = now() where platform = p_platform and jenis = p_jenis;
end $$;
revoke all on function public._mp_api_masalah(text, text, text, text, text, interval) from public, anon, authenticated;

-- Tandai pulih; kirim "kembali normal" hanya bila sebelumnya sempat dikirim peringatan.
create or replace function public._mp_api_pulih(p_platform text, p_jenis text, p_judul text)
returns void language plpgsql security definer set search_path = public as $$
declare r record;
begin
  select * into r from mp_api_peringatan where platform = p_platform and jenis = p_jenis for update;
  if r.platform is null or r.gagal_sejak is null then return; end if;
  if r.terakhir_kirim is not null then
    perform public._gm_pribadi(
      '🔌 <b>SAMBUNGAN MARKETPLACE</b> · ' || public._tg_esc(public._mp_api_nama(p_platform)) || E'\n\n' ||
      '✅ <b>' || public._tg_esc(p_judul) || '</b>' ||
      E'\nGangguan sejak ' || to_char(r.gagal_sejak at time zone 'Asia/Makassar', 'DD/MM HH24:MI') || ' sudah selesai.');
  end if;
  update mp_api_peringatan set gagal_sejak = null, terakhir_kirim = null, jumlah = 0, rincian = null
   where platform = p_platform and jenis = p_jenis;
end $$;
revoke all on function public._mp_api_pulih(text, text, text) from public, anon, authenticated;

-- Pemicu di mp_api_log. Tidak boleh menggagalkan pencatatan log apa pun yang terjadi.
create or replace function public._mp_api_log_tg()
returns trigger language plpgsql security definer set search_path = public as $$
declare jenis text; judul text; akibat text;
begin
  begin
    jenis := case new.kejadian
      when 'segarkan' then 'segarkan'
      when 'baca_pesanan' then 'baca_pesanan'
      when 'tukar_kode' then 'hubungkan'
      when 'terhubung' then 'hubungkan'
      when 'galat' then 'galat'
      else null end;
    if jenis is null then return new; end if;
    if not new.berhasil and coalesce(new.rincian, '') like 'kunci tidak cocok%' then return new; end if;

    if new.berhasil then
      perform public._mp_api_pulih(new.platform, jenis, case jenis
        when 'segarkan' then 'Perpanjangan izin toko kembali normal'
        when 'baca_pesanan' then 'Tarik pesanan kembali normal'
        when 'hubungkan' then 'Toko berhasil terhubung'
        else 'Kembali normal' end);
      return new;
    end if;

    judul := case jenis
      when 'segarkan' then 'Perpanjangan izin toko gagal'
      when 'baca_pesanan' then 'Tarik pesanan gagal'
      when 'hubungkan' then 'Toko sudah memberi izin, tapi token gagal diambil'
      else 'Ada gangguan di fungsi sambungan' end;
    akibat := case jenis
      when 'segarkan' then 'Sistem akan mencoba lagi sesuai jadwal. Kalau terus gagal sampai izin habis, data dari toko berhenti masuk dan toko harus diizinkan ulang. Kabari pengelola sistem.'
      when 'baca_pesanan' then 'Pesanan dari API tertunda. Sistem akan mencoba lagi jam berikutnya. Unggahan manual tidak terpengaruh.'
      when 'hubungkan' then 'Toko belum terhubung. Ulangi dari tautan hubungkan toko, atau kabari pengelola sistem.'
      else 'Kabari pengelola sistem bila pesan ini muncul lagi.' end;
    perform public._mp_api_masalah(new.platform, jenis, judul, akibat, new.rincian, interval '6 hours');
    -- Gangguan umum tidak punya pasangan "berhasil"; langsung dianggap selesai setelah dilaporkan.
    if jenis = 'galat' then
      update mp_api_peringatan set gagal_sejak = null, jumlah = 0 where platform = new.platform and jenis = 'galat';
    end if;
  exception when others then
    null;
  end;
  return new;
end $$;
revoke all on function public._mp_api_log_tg() from public, anon, authenticated;

drop trigger if exists mp_api_log_tg on public.mp_api_log;
create trigger mp_api_log_tg after insert on public.mp_api_log for each row execute function public._mp_api_log_tg();

-- Pemeriksa tiap jam: kegagalan yang tidak sempat tercatat.
create or replace function public.mp_api_pantau()
returns jsonb language plpgsql security definer set search_path = public as $$
declare t record; batas interval; terakhir timestamptz; hasil jsonb := '[]'::jsonb;
begin
  for t in select platform, open_id, nama_toko, access_habis from mp_api_token where aktif loop
    -- Sisa masa izin. TikTok diperpanjang tiap 3 hari (berlaku 7 hari); Shopee tiap 2 jam (berlaku ~4 jam).
    batas := case t.platform when 'shopee' then interval '1 hour' else interval '2 days' end;
    if t.access_habis is not null and t.access_habis < now() + batas then
      perform public._mp_api_masalah(t.platform, 'izin_habis',
        case when t.access_habis < now() then 'Izin toko sudah habis' else 'Izin toko hampir habis' end,
        'Berlaku sampai ' || to_char(t.access_habis at time zone 'Asia/Makassar', 'DD/MM/YYYY HH24:MI') ||
        ' WITA. Artinya perpanjangan otomatis tidak berjalan. Kabari pengelola sistem sebelum waktu itu.',
        coalesce(t.nama_toko, t.open_id), interval '12 hours');
      hasil := hasil || jsonb_build_object('platform', t.platform, 'masalah', 'izin_habis');
    else
      perform public._mp_api_pulih(t.platform, 'izin_habis', 'Masa izin toko kembali aman');
    end if;
  end loop;

  -- Tarik pesanan TikTok terjadwal tiap jam: kalau 3 jam tidak ada yang berhasil, ada yang macet.
  if exists (select 1 from mp_api_token where platform = 'tiktok' and aktif)
     and exists (select 1 from cron.job where jobname = 'mp-api-tarik-pesanan-tiktok' and active) then
    select max(waktu) into terakhir from mp_api_log where platform = 'tiktok' and kejadian = 'baca_pesanan' and berhasil;
    if terakhir is null or terakhir < now() - interval '3 hours' then
      perform public._mp_api_masalah('tiktok', 'tarik_macet', 'Tarik pesanan tidak berjalan',
        'Terakhir berhasil: ' || coalesce(to_char(terakhir at time zone 'Asia/Makassar', 'DD/MM HH24:MI'), 'belum pernah') ||
        ' WITA. Jadwal tiap jam tidak menghasilkan apa-apa. Kabari pengelola sistem.',
        'tidak ada tarikan berhasil 3 jam terakhir', interval '6 hours');
      hasil := hasil || jsonb_build_object('platform', 'tiktok', 'masalah', 'tarik_macet');
    else
      perform public._mp_api_pulih('tiktok', 'tarik_macet', 'Tarik pesanan berjalan lagi');
    end if;
  end if;
  return jsonb_build_object('masalah', hasil);
end $$;
revoke all on function public.mp_api_pantau() from public, anon, authenticated;

select cron.schedule('mp-api-pantau', '51 * * * *', $$select public.mp_api_pantau()$$);
