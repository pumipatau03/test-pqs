-- ============================================================================
-- (ลงฐานแล้ว 20 ต.ค. 2569 ผ่าน Supabase MCP — migration sys011_cassava_export_seller_keys)
-- Export ใบชั่งซื้อมัน (หน้า ใบชั่งซื้อ) + รายการ รหัสผู้ขาย → รหัสเกษตรกร
-- ที่มา: คำขอ Prof. Simon Wang (ม.เกษตรศาสตร์) 19 ต.ค. 69 — เทียบผลผลิตประเมินกับใบชั่งจริง ใช้รหัสแทนชื่อ
--
-- รหัสผู้ขาย S-xxxxxxxx: สุ่ม คงที่ต่อผู้ขาย 1 ราย (คีย์ = ชื่อที่ normalize ด้วย pqs_norm_name — ชื่อเดียวกันทุกสะกด = รหัสเดียว)
--   ใบชั่ง D365 มี seller_code แค่ ~25% (ไฟล์ Excel ม.ค.–ก.ย. ไม่มี) → ใช้ S-xxxx เป็นรหัสหลักทุกใบ
--   ย้อนกลับเป็นชื่อได้เฉพาะในฐานเรา (ตาราง seller_keys ไม่เปิด API ให้ใครอ่านตรง)
-- Audit (SC): ได้แค่รหัส (ชื่อผู้ขาย/ทะเบียนรถ = null) · คนอื่นในบริษัทได้ชื่อ/ทะเบียนเพิ่ม
-- ============================================================================

create table if not exists sys011.seller_keys (
  seller_norm text primary key,
  seller_key  text not null unique,
  created_at  timestamptz not null default now()
);
alter table sys011.seller_keys enable row level security;
revoke all on sys011.seller_keys from public, anon, authenticated;
grant all on sys011.seller_keys to service_role;

-- เติมรหัสให้ชื่อที่ยังไม่มี (ทั้งตาราง หรือเฉพาะช่วงวัน) — เรียกตอนเริ่ม export
create or replace function sys011._ensure_seller_keys(d0 date default null, d1 date default null)
returns void language sql security definer set search_path = '' as $$
  insert into sys011.seller_keys (seller_norm, seller_key)
  select n, 'S-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8))
  from (
    select distinct sys011.pqs_norm_name(w.seller_name) n
    from sys022_prd.cassava_weighing w
    where w.seller_name is not null and (d0 is null or (w.weigh_date >= d0 and w.weigh_date < d1))
    union
    select distinct sys011.pqs_norm_name(m.seller_name) from sys011.cassava_seller_map m where m.seller_name is not null
  ) s
  where n <> '' and not exists (select 1 from sys011.seller_keys k where k.seller_norm = s.n)
  on conflict do nothing;
$$;
revoke execute on function sys011._ensure_seller_keys(date, date) from public, anon, authenticated;

-- ใบชั่งตามตัวกรองหน้าจอ (สาขา/ประเภท/ปี/เดือน) · keyset ตาม id ทีละ ≤1000 แถว (PostgREST max-rows)
create or replace function sys011.export_cassava_slips(
  p_plant text default null, p_kind text default null, p_year integer default null, p_month integer default null,
  p_after bigint default 0, p_limit integer default 1000)
returns table(id bigint, weigh_date date, time_in timestamptz, time_out timestamptz, plant text, kind text,
              weigh_ticket_no text, seller_key text, seller_code text, farmer_id text,
              seller_name text, license_plate text, net_weight_kg numeric, starch_pct_avg numeric, total_amount_thb numeric)
language plpgsql volatile security definer set search_path = '' set plan_cache_mode to 'force_custom_plan' as $$
declare v_sc boolean; d0 date; d1 date;
begin
  if sys011.my_role() is null then raise exception 'permission denied' using errcode = '42501'; end if;
  v_sc := sys011.is_audit_sc();
  if p_year is not null then
    d0 := make_date(p_year, coalesce(p_month, 1), 1);
    d1 := (d0 + (case when p_month is null then interval '1 year' else interval '1 month' end))::date;
  end if;
  if coalesce(p_after, 0) = 0 then perform sys011._ensure_seller_keys(d0, d1); end if;

  return query
  with map as (
    select sys011.pqs_norm_name(m.seller_name) n, min(m.farmer_id) farmer_id
    from sys011.cassava_seller_map m where m.seller_name is not null group by 1
  ), w as (
    select x.*, sys011.pqs_norm_name(x.seller_name) n, sys011.cassava_kind(x.product_type, x.seller_name) k
    from sys022_prd.cassava_weighing x
    where x.id > coalesce(p_after, 0)
      and (p_plant is null or p_plant = '' or x.plant::text = p_plant)
      and (d0 is null or (x.weigh_date >= d0 and x.weigh_date < d1))
  )
  select w.id, w.weigh_date, w.time_in, w.time_out, w.plant::text, w.k, w.weigh_ticket_no,
         sk.seller_key, nullif(w.seller_code, ''), map.farmer_id,
         (case when v_sc then null else w.seller_name end),
         (case when v_sc then null else w.license_plate end),
         w.net_weight_kg, w.starch_pct_avg, w.total_amount_thb
  from w
  left join sys011.seller_keys sk on sk.seller_norm = w.n
  left join map on map.n = w.n
  where p_kind is null or p_kind = '' or w.k = p_kind
  order by w.id
  limit least(greatest(coalesce(p_limit, 1000), 1), 1000);
end $$;

-- รหัสผู้ขาย → รหัสเกษตรกร (เฉพาะคู่ที่ยืนยันจับคู่แล้วใน cassava_seller_map) · รหัสล้วน ไม่มีชื่อ
create or replace function sys011.export_seller_farmer_map()
returns table(seller_key text, farmer_id text, match_kind text, matched_date date)
language plpgsql volatile security definer set search_path = '' as $$
begin
  if sys011.my_role() is null then raise exception 'permission denied' using errcode = '42501'; end if;
  perform sys011._ensure_seller_keys(current_date, current_date); -- เติมรหัสให้ชื่อใน map (ช่วงวันว่าง = ไม่สแกนใบชั่ง)
  return query
  select sk.seller_key, m.farmer_id, m.match_kind, m.matched_date
  from sys011.cassava_seller_map m
  join sys011.seller_keys sk on sk.seller_norm = sys011.pqs_norm_name(m.seller_name)
  order by m.farmer_id, sk.seller_key;
end $$;

revoke execute on function sys011.export_cassava_slips(text, text, integer, integer, bigint, integer) from public, anon;
revoke execute on function sys011.export_seller_farmer_map() from public, anon;
grant execute on function sys011.export_cassava_slips(text, text, integer, integer, bigint, integer) to authenticated;
grant execute on function sys011.export_seller_farmer_map() to authenticated;
