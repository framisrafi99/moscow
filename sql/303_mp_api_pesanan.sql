-- 303: pesanan toko Official yang ditarik lewat API marketplace (mulai dari TikTok Shop / Tokopedia).
-- Dipasang 12 Des 2026.
--
-- Tabel ini TERPISAH dari mp_pesanan (hasil unggah manual). Selama masa
-- berdampingan, isi tabel ini hanya dipakai untuk dicocokkan dengan unggahan
-- manual. Tidak ada yang mengurangi stok atau masuk accounting dari sini.
--
-- Data pembeli (nama, alamat, telepon) sengaja TIDAK disimpan.
-- Hanya server (service_role) yang boleh membaca: RLS aktif tanpa policy.

alter table public.mp_api_token add column if not exists sandi_toko text;

create table if not exists public.mp_api_pesanan (
  platform text not null,
  no_pesanan text not null,
  toko text not null default 'Official',
  status text,
  waktu_dibuat timestamptz,
  waktu_bayar timestamptz,
  waktu_siap_kirim timestamptz,
  waktu_diambil_kurir timestamptz,
  waktu_sampai timestamptz,
  waktu_batal timestamptz,
  waktu_ubah timestamptz,
  jumlah_barang int not null default 0,
  subtotal numeric,
  total numeric,
  diskon_penjual numeric,
  diskon_platform numeric,
  ongkir numeric,
  mata_uang text,
  barang jsonb not null default '[]'::jsonb,
  ditarik timestamptz not null default now(),
  primary key (platform, no_pesanan)
);
create index if not exists mp_api_pesanan_dibuat on public.mp_api_pesanan (platform, waktu_dibuat);

alter table public.mp_api_pesanan enable row level security;
revoke all on public.mp_api_pesanan from anon, authenticated;

-- Jadwal tarik pesanan: tiap jam (menit 23), mengambil pesanan yang berubah dalam
-- 48 jam terakhir. Pesanan yang sama hanya diperbarui, tidak pernah dobel.
create or replace function public.mp_api_tarik_pesanan_tiktok()
returns bigint
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  k text;
begin
  select nilai into k from public.mp_api_atur where kunci = 'tiktok_mulai_kunci';
  if k is null then return null; end if;
  return net.http_get(
    url := 'https://ufhuvwfudblbyrwzugaa.supabase.co/functions/v1/tiktok-baca?pesanan=' || k,
    timeout_milliseconds := 120000
  );
end;
$$;
revoke all on function public.mp_api_tarik_pesanan_tiktok() from public, anon, authenticated;

select cron.schedule('mp-api-tarik-pesanan-tiktok', '23 * * * *', $$select public.mp_api_tarik_pesanan_tiktok()$$);
