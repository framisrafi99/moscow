-- 262 (4 Des 2026): satu pintu pembayaran belanja = bukti bayar di grup Telegram.
-- Purchasing tidak lagi menandai "sudah dibayar" sendiri. Admin Accounting membaca bukti, mencocokkan ke pengajuan / PO
-- yang menunggu, lalu pengirim mengonfirmasi (✅ Sudah dibayar). Rekening & nominal diambil dari bukti.
-- Darurat (AI / Telegram bermasalah): manajemen bisa menandai dibayar tanpa bukti, wajib alasan.

create or replace function public.plx_bayar(p_toko text, p_bayar text, p_tanggal text, p_nama text, p_items jsonb, p_token text)
 returns json language plpgsql security definer set search_path to 'public'
as $function$
begin
  return json_build_object('ok', false, 'pesan',
    'Mulai 4 Des 2026 tanda "sudah dibayar" diambil dari bukti bayar. Kirim screenshot pesanan / bukti transfer ke grup Telegram BUKTI BAYAR MOSCOW, lalu pilih pesanannya di kartu Admin Accounting.');
end $function$;

create or replace function public.pl_po_bayar(p_no text, p_bayar text, p_tanggal text, p_nama text, p_token text)
 returns json language plpgsql security definer set search_path to 'public'
as $function$
begin
  return json_build_object('ok', false, 'pesan',
    'Mulai 4 Des 2026 tanda "sudah dibayar" diambil dari bukti bayar. Kirim bukti transfer PO ini ke grup Telegram BUKTI BAYAR MOSCOW.');
end $function$;

create or replace function public.plx_bayar_darurat(p_toko text, p_bayar text, p_tanggal text, p_items jsonb, p_token text, p_alasan text)
 returns json language plpgsql security definer set search_path to 'public'
as $function$
declare r jsonb; al text := left(btrim(coalesce(p_alasan, '')), 200); tr text;
begin
  if coalesce(public.peran_saya(), '') <> 'manajemen' then return json_build_object('ok', false, 'pesan', 'Hanya manajemen Moscow Supplies.'); end if;
  if length(al) < 5 then return json_build_object('ok', false, 'pesan', 'Tulis alasan menandai dibayar tanpa bukti (minimal 5 huruf).'); end if;
  r := public._plx_bayar_inti(p_toko, p_bayar, p_tanggal, 'manajemen', p_items, p_token, null)::jsonb;
  if coalesce((r ->> 'ok')::boolean, false) and r ? 'trs' then
    for tr in select jsonb_array_elements_text(r -> 'trs') loop
      update acc_log set keterangan = left(keterangan || ' [DARURAT tanpa bukti, manajemen: ' || al || ']', 300) where btrim(no) = tr and status = 'Aktif';
    end loop;
  end if;
  return r::json;
end $function$;

create or replace function public.pl_po_bayar_darurat(p_no text, p_bayar text, p_tanggal text, p_token text, p_alasan text)
 returns json language plpgsql security definer set search_path to 'public'
as $function$
declare al text := left(btrim(coalesce(p_alasan, '')), 200);
begin
  if coalesce(public.peran_saya(), '') <> 'manajemen' then return json_build_object('ok', false, 'pesan', 'Hanya manajemen Moscow Supplies.'); end if;
  if length(al) < 5 then return json_build_object('ok', false, 'pesan', 'Tulis alasan menandai dibayar tanpa bukti (minimal 5 huruf).'); end if;
  if not (coalesce(p_bayar, '') = any (array['ShopeePay', 'Kas Tunai', 'Rekening Belanja', 'Rekening PT'])) then return json_build_object('ok', false, 'pesan', 'Pilih cara bayar.'); end if;
  return public._po_bayar_inti(p_no, p_bayar, p_tanggal, 'manajemen (darurat: ' || al || ')', p_token, null);
end $function$;

revoke all on function public.plx_bayar_darurat(text, text, text, jsonb, text, text) from public, anon;
revoke all on function public.pl_po_bayar_darurat(text, text, text, text, text) from public, anon;
grant execute on function public.plx_bayar_darurat(text, text, text, jsonb, text, text) to authenticated;
grant execute on function public.pl_po_bayar_darurat(text, text, text, text, text) to authenticated;

-- bb_bayar: alasan belanja ulang ikut dikirim dari kartu Telegram (rencana.alasan); pesan tidak lagi menyuruh bayar di aplikasi.
-- (diterapkan dengan replace() pada definisi yang berjalan, lihat riwayat 4 Des 2026)
