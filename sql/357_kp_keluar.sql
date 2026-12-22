-- 357 (23 Des 2026): Kantor Packing - Cek paket keluar. Permintaan manajemen: memastikan jumlah paket yang keluar sama dengan jumlah resi, supaya barang/resi yang belum dikemas ketahuan.
-- Sebelumnya selesai di Isi paket otomatis dianggap sudah dicek. Sekarang dua catatan terpisah: dikemas (kp_isi / kp_scan) dan keluar (kp_keluar, discan saat paket ditumpuk untuk kurir).
create table if not exists public.kp_keluar (
  platform text not null, no_pesanan text not null, resi text, waktu timestamptz not null default now(), oleh text,
  primary key (platform, no_pesanan)
);
create index if not exists kp_keluar_waktu on public.kp_keluar (waktu);
alter table public.kp_keluar enable row level security;

create or replace function public.kp_cek_scan(p_kode text)
returns json language plpgsql security definer set search_path to 'public' as $$
declare v text := upper(regexp_replace(coalesce(p_kode, ''), '\s+', '', 'g')); r record; lama kp_keluar; siapa text; hasil text; n int := 0; daftar jsonb := '[]'::jsonb;
begin
  if not public._kp_boleh() then raise exception 'Akses ditolak.'; end if;
  if length(v) < 6 or length(v) > 60 then return json_build_object('hasil', 'salah', 'kode', v, 'pesan', 'Kode tidak dikenali. Scan barcode resi.'); end if;
  siapa := coalesce((select nama from pengguna where aktif and email = lower(coalesce(auth.jwt() ->> 'email', '')) limit 1), auth.jwt() ->> 'email');
  for r in
    select p.platform, p.no_pesanan, p.barang, k.resi, k.ekspedisi, public._kp_tahap(p.platform, p.status) tahap, exists (select 1 from kp_isi i where i.platform = p.platform and i.no_pesanan = p.no_pesanan) isi
      from mp_api_pesanan p left join mp_api_pesanan_kirim k on k.platform = p.platform and k.no_pesanan = p.no_pesanan
     where p.no_pesanan = v or upper(k.resi) = v
     order by p.waktu_dibuat desc limit 5
  loop
    n := n + 1;
    if r.tahap = 'batal' then hasil := 'batal'; lama := null;
    else
      insert into kp_keluar (platform, no_pesanan, resi, oleh) values (r.platform, r.no_pesanan, r.resi, siapa) on conflict (platform, no_pesanan) do nothing;
      hasil := case when found then 'ok' else 'sudah' end;
      select * into lama from kp_keluar s where s.platform = r.platform and s.no_pesanan = r.no_pesanan;
      insert into kp_scan (platform, no_pesanan, resi, oleh) values (r.platform, r.no_pesanan, r.resi, siapa) on conflict (platform, no_pesanan) do nothing;
    end if;
    daftar := daftar || jsonb_build_object('hasil', hasil, 'platform', r.platform, 'no', r.no_pesanan, 'resi', r.resi, 'ekspedisi', r.ekspedisi, 'tahap', r.tahap, 'isi', r.isi,
      'waktu', case when hasil = 'batal' then now() else lama.waktu end, 'oleh', case when hasil = 'batal' then siapa else lama.oleh end, 'barang', public._kp_barang(r.barang));
  end loop;
  if n = 0 then
    insert into kp_scan_tunda (kode, oleh) values (v, siapa) on conflict (kode) do nothing;
    return json_build_object('hasil', 'tunda', 'kode', v, 'pesan', 'Pesanan belum dikenali. Kode disimpan dan dicocokkan otomatis saat data marketplace masuk.');
  end if;
  return json_build_object('hasil', daftar -> 0 ->> 'hasil', 'kode', v, 'pesanan', daftar);
end $$;

-- Batalkan scan keluar. Catatan isi paket (kp_isi) tidak ikut dihapus.
create or replace function public.kp_cek_urung(p_platform text, p_no text)
returns json language plpgsql security definer set search_path to 'public' as $$
declare n int;
begin
  if not public._kp_boleh() then raise exception 'Akses ditolak.'; end if;
  delete from kp_keluar where platform = p_platform and no_pesanan = p_no and waktu > now() - interval '3 days';
  get diagnostics n = row_count;
  if n > 0 then
    delete from kp_scan s where s.platform = p_platform and s.no_pesanan = p_no and not exists (select 1 from kp_isi i where i.platform = p_platform and i.no_pesanan = p_no);
  end if;
  return json_build_object('ok', n > 0);
end $$;

create or replace function public._kp_cocokkan_tunda()
returns integer language plpgsql security definer set search_path to 'public' as $$
declare t record; n int := 0; ada boolean;
begin
  for t in select * from kp_scan_tunda order by waktu loop
    with c as (
      select p.platform, p.no_pesanan, k.resi from mp_api_pesanan p left join mp_api_pesanan_kirim k on k.platform = p.platform and k.no_pesanan = p.no_pesanan
       where (p.no_pesanan = t.kode or upper(k.resi) = t.kode) and public._kp_tahap(p.platform, p.status) <> 'batal'),
    a as (insert into kp_keluar (platform, no_pesanan, resi, waktu, oleh) select platform, no_pesanan, resi, t.waktu, t.oleh from c on conflict do nothing)
    insert into kp_scan (platform, no_pesanan, resi, waktu, oleh) select platform, no_pesanan, resi, t.waktu, t.oleh from c on conflict (platform, no_pesanan) do nothing;
    select exists (select 1 from mp_api_pesanan p left join mp_api_pesanan_kirim k on k.platform = p.platform and k.no_pesanan = p.no_pesanan
                    where p.no_pesanan = t.kode or upper(k.resi) = t.kode) into ada;
    if ada then delete from kp_scan_tunda where kode = t.kode; n := n + 1; end if;
  end loop;
  return n;
end $$;

-- belum = punya resi, belum diambil kurir, belum discan keluar. keluar = discan hari ini. tanpa = diambil kurir hari ini tanpa discan keluar.
create or replace function public.kp_keluar_daftar()
returns json language plpgsql security definer set search_path to 'public' as $$
declare hasil json; hari timestamptz := ((now() at time zone 'Asia/Makassar')::date)::timestamp at time zone 'Asia/Makassar';
begin
  if not public._kp_boleh() then raise exception 'Akses ditolak.'; end if;
  perform public._kp_cocokkan_tunda();
  with a as materialized (
    select p.platform, p.no_pesanan, p.barang, p.jumlah_barang, p.waktu_diambil_kurir, coalesce(k.resi_sejak, p.waktu_dibuat) w, p.ditarik, k.resi, k.ekspedisi, public._kp_instan(k.ekspedisi, k.layanan) ins,
           public._kp_tahap(p.platform, p.status) tahap, s.waktu keluar, s.oleh, i.waktu isi
      from mp_api_pesanan p
      left join mp_api_pesanan_kirim k on k.platform = p.platform and k.no_pesanan = p.no_pesanan
      left join kp_keluar s on s.platform = p.platform and s.no_pesanan = p.no_pesanan
      left join kp_isi i on i.platform = p.platform and i.no_pesanan = p.no_pesanan
     where p.waktu_dibuat > now() - interval '14 days'),
  belum as materialized (select * from a where keluar is null and resi is not null and tahap in ('kemas', 'belum_diatur'))
  select json_build_object(
    'belumDiatur', (select count(*) from a where tahap = 'belum_diatur' and resi is null),
    'ditarik', (select json_object_agg(platform, t) from (select platform, max(ditarik) t from a group by 1) z),
    'belum', (select coalesce(json_agg(json_build_object('p', platform, 'no', no_pesanan, 'resi', resi, 'eks', ekspedisi, 'ins', ins, 'w', w, 'lewat', w < hari, 'isi', isi is not null, 'n', jumlah_barang, 'b', public._kp_barang(barang)) order by w), '[]') from belum),
    'keluar', (select coalesce(json_agg(json_build_object('p', platform, 'no', no_pesanan, 'resi', resi, 'eks', ekspedisi, 'ins', ins, 'w', keluar, 'oleh', oleh, 'isi', isi is not null, 'n', jumlah_barang) order by keluar desc), '[]') from a where keluar >= hari and tahap <> 'batal'),
    'tanpa', (select coalesce(json_agg(json_build_object('p', platform, 'no', no_pesanan, 'resi', resi, 'eks', ekspedisi, 'w', waktu_diambil_kurir, 'isi', isi is not null, 'n', jumlah_barang) order by waktu_diambil_kurir desc), '[]')
                from a where keluar is null and tahap = 'jalan' and waktu_diambil_kurir >= greatest(hari, (select min(waktu) from kp_keluar))),
    'tarik', (select coalesce(json_agg(json_build_object('p', platform, 'no', no_pesanan, 'resi', resi, 'eks', ekspedisi, 'w', keluar, 'n', jumlah_barang)), '[]') from a where tahap = 'batal' and keluar > now() - interval '7 days'),
    'tunda', (select coalesce(json_agg(json_build_object('kode', kode, 'w', waktu) order by waktu desc), '[]') from kp_scan_tunda)
  ) into hasil;
  return hasil;
end $$;
revoke all on function public.kp_keluar_daftar() from public, anon;
grant execute on function public.kp_keluar_daftar() to authenticated;
