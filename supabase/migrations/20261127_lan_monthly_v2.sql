-- SYS-011: ลานรับซื้อ · ใบชั่ง — ข้อมูลรายเดือนแยกสาขา/นิติบุคคล/ประเภทมัน + ยอดเงิน (คุณตั้ม 27 พ.ย. 69 ขอกรองได้หลายแบบ + แยกสาขา)
-- ของเดิม get_cassava_lan_monthly คงไว้ (client fallback)
create or replace function sys011.get_cassava_lan_monthly2(p_year integer default null, p_province text default null)
returns table(month text, seller_name text, plant text, legal_entity text, product_type text,
              tons numeric, slips bigint, starch_sum numeric, starch_n bigint, amount_thb numeric)
language plpgsql stable security definer
set search_path to ''
set plan_cache_mode to 'force_custom_plan'
as $function$
begin
  if sys011.my_role() is null or sys011.is_audit_sc() then return; end if;
  return query
  select to_char(w.weigh_date, 'YYYY-MM'), w.seller_name, w.plant::text, w.legal_entity::text,
         coalesce(w.product_type, ''),
         coalesce(sum(w.net_weight_kg), 0) / 1000, count(*),
         coalesce(sum(w.starch_pct_avg) filter (where w.starch_pct_avg > 0), 0),
         count(*) filter (where w.starch_pct_avg > 0),
         coalesce(sum(w.total_amount_thb), 0)
  from sys022_prd.cassava_weighing w
  where w.seller_name ~ '\(\s*ล\.[^)]*\)\s*$'
    and (p_year is null or (w.weigh_date >= make_date(p_year, 1, 1)
                        and w.weigh_date <  make_date(p_year + 1, 1, 1)))
    and (p_province is null or p_province = '' or exists (
      select 1 from sys011.cassava_yard_map m
      join sys011.yards y on y.yard_id = m.yard_id
      where m.seller_name = w.seller_name and y.province = p_province))
  group by 1, 2, 3, 4, 5;
end $function$;

revoke all on function sys011.get_cassava_lan_monthly2(integer, text) from public, anon;
grant execute on function sys011.get_cassava_lan_monthly2(integer, text) to authenticated, service_role;
