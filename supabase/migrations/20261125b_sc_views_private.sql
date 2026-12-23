-- ============================================================================
-- SYS-011 PQS Farmer Info · ปิดคำเตือน "Security Definer View" 8 ตัว (คุณเบนส์ 25 พ.ย. 2569) โดยฝ่าย Audit (SC) ใช้งานได้เหมือนเดิม
-- เดิม: วิว sys011.*_sc เป็น security definer (ข้าม RLS) อยู่ใน schema ที่ API เปิด → Supabase เตือนระดับร้ายแรง
-- ใหม่: ย้ายวิว definer ตัวจริงไป sys011_private (API มองไม่เห็น) · วางวิวชื่อเดิมใน sys011 เป็น security_invoker ที่อ่านต่อจากตัวจริง
--   ผลลัพธ์เท่าเดิม (ข้อมูลปิดบัง PDPA · กรอง is_active_user() อยู่ในวิวตัวจริง) · หน้าเว็บไม่ต้องแก้ (ชื่อเดิม)
-- ตรวจก่อนรัน (ผู้ใช้ Audit SC): farmers_sc 192 · plots_sc 536 · weight_slips_sc 4882 · yards_sc 148 · cassava_seller_map_sc 39
--   activities_sc 12 · cassava_yard_map_sc 57 · plot_history_sc 261 · v_cycle_practice 2 · ตาราง farmers ตรง = 0
-- ย้อนกลับ: ดูท้ายไฟล์
-- ============================================================================
create schema if not exists sys011_private;
revoke all on schema sys011_private from public, anon;
grant usage on schema sys011_private to authenticated;

do $$
declare v text;
begin
  foreach v in array array['farmers_sc','plots_sc','weight_slips_sc','yards_sc','cassava_seller_map_sc','activities_sc','cassava_yard_map_sc','plot_history_sc'] loop
    execute format('alter view sys011.%I set schema sys011_private', v);
    execute format('revoke all on sys011_private.%I from anon', v);
    execute format('grant select on sys011_private.%I to authenticated', v);
    execute format('create view sys011.%I with (security_invoker = true) as select * from sys011_private.%I', v, v);
    execute format('revoke all on sys011.%I from anon', v);
    execute format('grant select on sys011.%I to authenticated', v);
  end loop;
end $$;

-- ย้อนกลับ (ถ้าต้องการ):
--   do $$ declare v text; begin foreach v in array array['farmers_sc','plots_sc','weight_slips_sc','yards_sc','cassava_seller_map_sc','activities_sc','cassava_yard_map_sc','plot_history_sc'] loop
--     execute format('drop view sys011.%I', v); execute format('alter view sys011_private.%I set schema sys011', v); end loop; end $$;
--   drop schema sys011_private;
