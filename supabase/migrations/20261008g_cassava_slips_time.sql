-- ============================================================================
-- (ลงฐานแล้ว 8 ต.ค. 2569 ผ่าน Supabase MCP — migration sys011_cassava_slips_page_time)
-- หน้าใบชั่งซื้อมัน: เพิ่มเวลาเข้า/ออก (time_in/time_out) + เรียงตามเวลาภายในวันเดียวกัน
-- เปลี่ยน RETURNS TABLE ต้อง drop ก่อน (ฝั่งหน้าเว็บเดิมไม่กระทบ — คอลัมน์เพิ่มถูกเมิน)
-- ============================================================================

drop function if exists sys011.get_cassava_slips_page(text, text, integer, integer, text, text, boolean, integer, integer);

create function sys011.get_cassava_slips_page(
  p_plant text default null, p_kind text default null, p_year integer default null, p_month integer default null,
  p_q text default null, p_sort text default 'date', p_desc boolean default true,
  p_offset integer default 0, p_limit integer default 50)
returns table(weigh_date date, time_in timestamptz, time_out timestamptz, plant text, kind text, seller_name text,
              license_plate text, weigh_ticket_no text, net_weight_kg numeric, starch_pct_avg numeric,
              total_amount_thb numeric, total_count bigint, total_kg numeric)
language plpgsql stable security definer
set search_path to '' set plan_cache_mode to 'force_custom_plan'
as $function$
declare
  v_q  text := nullif(trim(coalesce(p_q, '')), '');
  v_sc boolean;
begin
  if sys011.my_role() is null then return; end if;
  v_sc := sys011.is_audit_sc();
  return query
  with f as (
    select w.weigh_date, w.time_in, w.time_out, w.plant::text as plant, sys011.cassava_kind(w.product_type, w.seller_name) as kind,
           w.seller_name, w.license_plate, w.weigh_ticket_no, w.net_weight_kg, w.starch_pct_avg, w.total_amount_thb
    from sys022_prd.cassava_weighing w
    where (p_plant is null or p_plant = '' or w.plant::text = p_plant)
      and (p_year is null or (
            w.weigh_date >= make_date(p_year, coalesce(p_month, 1), 1)
        and w.weigh_date <  (make_date(p_year, coalesce(p_month, 1), 1)
                             + (case when p_month is null then interval '1 year' else interval '1 month' end))::date))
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

revoke execute on function sys011.get_cassava_slips_page(text, text, integer, integer, text, text, boolean, integer, integer) from public, anon;
grant execute on function sys011.get_cassava_slips_page(text, text, integer, integer, text, text, boolean, integer, integer) to authenticated, service_role;
