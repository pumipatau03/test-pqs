-- คุณตั้ม 14 ธ.ค. 2569: อาจารย์ (Academic) "เห็นได้แต่เบลอไว้เหมือนเดิม" ยอดส่งมันไร่ของเกษตรกร
-- get_farmer_cassava: เอาเงื่อนไข "not is_academic()" ออก → Academic ได้แถวเหมือน Audit (SC)
--   (is_audit_sc() เป็นจริงสำหรับ Academic → ชื่อผู้ขาย/ทะเบียนถูกเบลอ · กรองใบลาน "(ล." ออกอยู่แล้ว)
-- ย้อนกลับ: ใส่เงื่อนไขกลับ (ดู 20261214a_academic_role_no_yard.sql ข้อ get_farmer_cassava)
create or replace function sys011.get_farmer_cassava(p_farmer_id text)
 returns table(weigh_date text, plant text, seller_name text, net_weight_kg numeric, starch_pct_avg numeric, price_per_kg_thb numeric, total_amount_thb numeric, license_plate text)
 language sql stable security definer
 set search_path to 'sys011', 'public'
 set plan_cache_mode to 'force_custom_plan'
as $function$
  with keys as (select distinct sys011.pqs_norm_name(seller_name) k
                from sys011.cassava_seller_map where farmer_id = p_farmer_id and seller_name is not null),
  sc as (select sys011.is_audit_sc() v)
  select m.weigh_date::text, m.plant,
         case when sc.v then sys011.pdpa_mask_name(m.seller_name) else m.seller_name end,
         m.net_weight_kg, m.starch_pct_avg, m.price_per_kg_thb, m.total_amount_thb,
         case when sc.v then sys011.pdpa_mask_all(m.license_plate) else m.license_plate end
  from sys011.mv_cassava_norm m, sc
  where sys011.my_role() is not null
    and m.k in (select k from keys) and m.seller_name !~ '\(\s*ล\.';
$function$;
