-- ============================================================================
-- ป้ายลานบนแผนที่ (นาฬิกา / เดือนนี้ / ปีนี้) — คุณตั้มอนุมัติป้าย 20 พ.ย. 2569 (ผ่าน HUB-ตั้ม)
-- เหมือน get_yard_delivery_stats (D365 sys022 + _yard_seller) แต่เพิ่มจำนวนใบชั่ง เดือนปัจจุบัน / ปีปัจจุบัน (เวลาไทย)
-- อ่านอย่างเดียว · Audit (SC) ไม่ได้ข้อมูล (เหมือนเดิม)
-- ย้อนกลับ: drop function sys011.get_yard_badge_stats();
-- ============================================================================
create or replace function sys011.get_yard_badge_stats()
returns table(yard_id text, last_date date, tons numeric, slips bigint, month bigint, year bigint)
language plpgsql stable security definer set search_path to ''
as $function$
declare
  v_today date := (now() at time zone 'Asia/Bangkok')::date;
  v_m0 date := date_trunc('month', v_today)::date;
  v_y0 date := date_trunc('year', v_today)::date;
begin
  if sys011.my_role() is null or sys011.is_audit_sc() then return; end if;
  return query
  with agg as materialized (
    select w.seller_name, max(w.weigh_date) as last_d, sum(w.net_weight_kg) as kg, count(*) as n,
           count(*) filter (where w.weigh_date >= v_m0) as nm,
           count(*) filter (where w.weigh_date >= v_y0) as ny
    from sys022_prd.cassava_weighing w group by w.seller_name
  )
  select ys.yard_id, max(a.last_d)::date, round(sum(a.kg) / 1000.0, 1), sum(a.n)::bigint, sum(a.nm)::bigint, sum(a.ny)::bigint
  from sys011._yard_seller() ys join agg a on a.seller_name = ys.seller_name
  group by ys.yard_id;
end
$function$;
revoke all on function sys011.get_yard_badge_stats() from public, anon;
grant execute on function sys011.get_yard_badge_stats() to authenticated;
