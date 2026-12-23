-- ============================================================================
-- SYS-011 PQS Farmer Info · หน้าใบชั่ง: กรองรายวันได้ (ปี → เดือน → วัน) (คุณเบนส์ 27 พ.ย. 2569)
-- เพิ่มพารามิเตอร์ p_day (ค่าเริ่มต้น null) ท้ายสุดของ 3 ฟังก์ชัน · ใช้เมื่อเลือกเดือนแล้วเท่านั้น
-- ลบตัวเดิมก่อนสร้างใหม่ (ไม่ให้มี 2 ตัวชื่อซ้ำ → API สับสน) · หน้าเว็บรุ่นเดิมที่ไม่ส่ง p_day ยังใช้ได้ (ค่าเริ่มต้น null = เหมือนเดิม)
-- สิทธิ์เท่าเดิม: authenticated เท่านั้น (ไม่ให้ public/anon)
-- ย้อนกลับ: ไม่ส่ง p_day = ผลเท่าตัวเดิมทุกตัว (ตรวจก่อน/หลังแล้ว) · ถ้าจะลบจริง ให้รันนิยามเดิมจาก migration ก่อนหน้า (ตัด p_day ออก)
-- ============================================================================
begin;

drop function if exists sys011.get_cassava_breakdown(integer, integer);
drop function if exists sys011.get_cassava_slips_page(text, text, integer, integer, text, text, boolean, integer, integer);
drop function if exists sys011.export_cassava_slips(text, text, integer, integer, bigint, integer);

-- ช่วงวันที่จากตัวกรอง: ปี / ปี+เดือน / ปี+เดือน+วัน → [d0, d1)
create or replace function sys011._cassava_range(p_year integer, p_month integer, p_day integer, out d0 date, out d1 date)
language sql immutable set search_path to ''
as $$
  select x.d0,
         (x.d0 + case when p_month is null then interval '1 year'
                      when p_day   is null then interval '1 month'
                      else interval '1 day' end)::date
  from (select case when p_year is null then null
                    else make_date(p_year, coalesce(p_month, 1), case when p_month is null then 1 else coalesce(p_day, 1) end)
               end as d0) x
$$;
revoke all on function sys011._cassava_range(integer, integer, integer) from public, anon;
grant execute on function sys011._cassava_range(integer, integer, integer) to authenticated;

create function sys011.get_cassava_breakdown(p_year integer default null, p_month integer default null, p_day integer default null)
 returns table(plant text, kind text, slips bigint, tons numeric, amount numeric, starch_avg numeric)
 language plpgsql stable security definer
 set search_path to '' set plan_cache_mode to 'force_custom_plan'
as $function$
declare d0 date; d1 date;
begin
  if sys011.my_role() is null then return; end if;
  select r.d0, r.d1 into d0, d1 from sys011._cassava_range(p_year, p_month, p_day) r;
  return query
  select w.plant::text, sys011.cassava_kind(w.product_type, w.seller_name),
         count(*), round(coalesce(sum(w.net_weight_kg), 0) / 1000, 1),
         round(coalesce(sum(w.total_amount_thb), 0)),
         round(avg(nullif(w.starch_pct_avg, 0)), 2)
  from sys022_prd.cassava_weighing w
  where (d0 is null or (w.weigh_date >= d0 and w.weigh_date < d1))
  group by 1, 2;
end $function$;

create function sys011.get_cassava_slips_page(p_plant text default null, p_kind text default null, p_year integer default null, p_month integer default null,
  p_q text default null, p_sort text default 'date', p_desc boolean default true, p_offset integer default 0, p_limit integer default 50, p_day integer default null)
 returns table(weigh_date date, time_in timestamptz, time_out timestamptz, plant text, kind text, seller_name text, license_plate text, weigh_ticket_no text,
               net_weight_kg numeric, starch_pct_avg numeric, total_amount_thb numeric, total_count bigint, total_kg numeric)
 language plpgsql stable security definer
 set search_path to '' set plan_cache_mode to 'force_custom_plan'
as $function$
declare
  v_q  text := nullif(trim(coalesce(p_q, '')), '');
  v_sc boolean;
  d0 date; d1 date;
begin
  if sys011.my_role() is null then return; end if;
  v_sc := sys011.is_audit_sc();
  select r.d0, r.d1 into d0, d1 from sys011._cassava_range(p_year, p_month, p_day) r;
  return query
  with f as (
    select w.weigh_date, w.time_in, w.time_out, w.plant::text as plant, sys011.cassava_kind(w.product_type, w.seller_name) as kind,
           w.seller_name, w.license_plate, w.weigh_ticket_no, w.net_weight_kg, w.starch_pct_avg, w.total_amount_thb
    from sys022_prd.cassava_weighing w
    where (p_plant is null or p_plant = '' or w.plant::text = p_plant)
      and (d0 is null or (w.weigh_date >= d0 and w.weigh_date < d1))
      and (v_q is null
           or w.weigh_ticket_no ilike '%' || v_q || '%'
           or (not v_sc and (w.seller_name ilike '%' || v_q || '%' or w.license_plate ilike '%' || v_q || '%')))
  )
  select f.weigh_date, f.time_in, f.time_out, f.plant, f.kind,
         (case when v_sc then sys011.pdpa_mask_name(f.seller_name) else f.seller_name end),
         (case when v_sc then sys011.pdpa_mask_all(f.license_plate) else f.license_plate end),
         f.weigh_ticket_no, f.net_weight_kg, f.starch_pct_avg, f.total_amount_thb,
         count(*) over (), coalesce(sum(f.net_weight_kg) over (), 0)
  from f
  where p_kind is null or p_kind = '' or f.kind = p_kind
  order by
    (case when p_sort = 'net' and p_desc then f.net_weight_kg end) desc nulls last,
    (case when p_sort = 'net' and not p_desc then f.net_weight_kg end) asc nulls last,
    (case when p_sort = 'starch' and p_desc then f.starch_pct_avg end) desc nulls last,
    (case when p_sort = 'starch' and not p_desc then f.starch_pct_avg end) asc nulls last,
    (case when p_sort = 'seller' and p_desc then f.seller_name end) desc nulls last,
    (case when p_sort = 'seller' and not p_desc then f.seller_name end) asc nulls last,
    (case when p_desc then f.weigh_date end) desc nulls last,
    (case when not p_desc then f.weigh_date end) asc nulls last,
    (case when p_desc then coalesce(f.time_out, f.time_in) end) desc nulls last,
    (case when not p_desc then coalesce(f.time_out, f.time_in) end) asc nulls last,
    f.weigh_ticket_no desc
  offset greatest(coalesce(p_offset, 0), 0)
  limit least(greatest(coalesce(p_limit, 50), 1), 200);
end $function$;

create function sys011.export_cassava_slips(p_plant text default null, p_kind text default null, p_year integer default null, p_month integer default null,
  p_after bigint default 0, p_limit integer default 1000, p_day integer default null)
 returns table(id bigint, weigh_date date, time_in timestamptz, time_out timestamptz, plant text, kind text, weigh_ticket_no text, seller_key text,
               seller_code text, farmer_id text, seller_name text, license_plate text, net_weight_kg numeric, starch_pct_avg numeric, total_amount_thb numeric)
 language plpgsql security definer
 set search_path to '' set plan_cache_mode to 'force_custom_plan'
as $function$
declare v_sc boolean; d0 date; d1 date;
begin
  if sys011.my_role() is null then raise exception 'permission denied' using errcode = '42501'; end if;
  v_sc := sys011.is_audit_sc();
  select r.d0, r.d1 into d0, d1 from sys011._cassava_range(p_year, p_month, p_day) r;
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
end $function$;

revoke all on function sys011.get_cassava_breakdown(integer, integer, integer) from public, anon;
revoke all on function sys011.get_cassava_slips_page(text, text, integer, integer, text, text, boolean, integer, integer, integer) from public, anon;
revoke all on function sys011.export_cassava_slips(text, text, integer, integer, bigint, integer, integer) from public, anon;
grant execute on function sys011.get_cassava_breakdown(integer, integer, integer) to authenticated, service_role;
grant execute on function sys011.get_cassava_slips_page(text, text, integer, integer, text, text, boolean, integer, integer, integer) to authenticated, service_role;
grant execute on function sys011.export_cassava_slips(text, text, integer, integer, bigint, integer, integer) to authenticated, service_role;

commit;
