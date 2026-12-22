-- 350 (22 Des 2026): Kantor Packing - resi yang belum dikenali langsung dicari ke marketplace saat discan.
-- Kejadian: resi Tokopedia dibuat 15:24:56, discan semenit kemudian, padahal resi baru ditarik tiap 15 menit -> "belum dikenali".
-- Langkah 1 (cepat, beberapa detik): resi Shopee, Tokopedia (3 jam terakhir), Lazada. Langkah 2: pesanan baru, kalau pesanannya sendiri belum ada.
-- Dibatasi supaya scan berulang tidak membanjiri API: langkah 1 paling sering 15 detik, langkah 2 paling sering 3 menit. Hanya baca.
create or replace function public.kp_resi_cari()
returns json language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare a timestamptz; b timestamptz; k text; cepat boolean := false; penuh boolean := false;
begin
  if not public._kp_boleh() then raise exception 'Akses ditolak.'; end if;
  perform pg_advisory_xact_lock(hashtext('kp_resi_cari'));
  select diperbarui into a from mp_api_atur where kunci = 'kp_resi_cari_cepat';
  if a is null or a < now() - interval '15 seconds' then
    insert into mp_api_atur (kunci, nilai, diperbarui) values ('kp_resi_cari_cepat', 'ya', now()) on conflict (kunci) do update set diperbarui = now();
    select nilai into k from mp_api_atur where kunci = 'tiktok_mulai_kunci';
    if k is not null then
      perform net.http_get(url := 'https://ufhuvwfudblbyrwzugaa.supabase.co/functions/v1/tiktok-kirim?jam=3&kirim=' || k, timeout_milliseconds := 60000);
    end if;
    perform public.mp_api_tarik_resi('shopee');
    perform public.mp_api_tarik_resi('lazada');
    cepat := true;
  end if;
  select diperbarui into b from mp_api_atur where kunci = 'kp_resi_cari_penuh';
  if b is null or b < now() - interval '3 minutes' then
    insert into mp_api_atur (kunci, nilai, diperbarui) values ('kp_resi_cari_penuh', 'ya', now()) on conflict (kunci) do update set diperbarui = now();
    perform public.mp_api_tarik_pesanan_tiktok();
    perform public.mp_api_tarik_pesanan_shopee();
    perform public.mp_api_tarik_pesanan_lazada();
    penuh := true;
  end if;
  return json_build_object('ok', true, 'cepat', cepat, 'penuh', penuh);
end $$;
revoke all on function public.kp_resi_cari() from public, anon;
grant execute on function public.kp_resi_cari() to authenticated;
