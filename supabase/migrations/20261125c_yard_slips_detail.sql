-- ============================================================================
-- SYS-011 PQS Farmer Info · ใบชั่งของลานแบบละเอียด (คุณเบนส์ 25 พ.ย. 2569: หน้าลานให้ละเอียดแบบหน้า KPI)
-- ตัวใหม่แยกจาก get_yard_cassava_slips (ตัวเดิมยังอยู่ หน้าเว็บรุ่นที่ใช้อยู่ไม่พัง)
-- เพิ่ม: ประเภท (มันไร่/มันลาน) · รหัส/ชื่อสินค้า · ราคา/กก. · น้ำหนักสินค้า · น้ำหนักหัก · หักดิน · เวลาเข้า-ออก
-- สิทธิ์เท่าตัวเดิม: ต้องมีบทบาทใน sys011 · Audit (SC) ไม่ได้ข้อมูล (ชื่อผู้ขาย/ทะเบียนไม่ปิดบัง)
-- ย้อนกลับ: drop function sys011.get_yard_slips_detail(text, integer);
-- ============================================================================
create or replace function sys011.get_yard_slips_detail(p_yard_id text, p_limit integer default 20000)
returns table(
  slip_id text, slip_date date, plant text, seller_name text, vehicle_plate text,
  product_type text, product_code text, product_name text,
  gross_kg numeric, tare_kg numeric, product_kg numeric, deduct_kg numeric, soil_kg numeric, net_kg numeric,
  starch_pct numeric, price_per_kg numeric, amount numeric, time_in timestamptz, time_out timestamptz
)
language plpgsql stable security definer set search_path to ''
as $function$
begin
  if sys011.my_role() is null or sys011.is_audit_sc() then return; end if;
  return query
  select w.weigh_ticket_no, w.weigh_date, w.plant::text, w.seller_name, w.license_plate,
         w.product_type, w.product_code, w.product_name,
         w.gross_weight_kg, w.tare_weight_kg, w.product_weight_kg, w.deduct_weight_kg, w.soil_deduct_kg, w.net_weight_kg,
         w.starch_pct_avg, w.price_per_kg_thb, w.total_amount_thb, w.time_in, w.time_out
  from sys022_prd.cassava_weighing w
  join sys011._yard_seller() ys on ys.seller_name = w.seller_name
  where ys.yard_id = p_yard_id
  order by w.weigh_date desc, w.weigh_ticket_no desc
  limit least(coalesce(p_limit, 20000), 20000);
end $function$;

revoke all on function sys011.get_yard_slips_detail(text, integer) from public, anon;
grant execute on function sys011.get_yard_slips_detail(text, integer) to authenticated;
