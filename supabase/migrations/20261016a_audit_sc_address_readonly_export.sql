-- ============================================================================
-- (ลงฐานแล้ว 16 ต.ค. 2569 ผ่าน Supabase MCP — audit_sc_farmers_hide_house_address,
--  audit_sc_views_read_only, sys011_export_plots_latest_cycle)
-- 1) Audit (SC): เห็น ตำบล/อำเภอ/จังหวัด · ซ่อนบ้านเลขที่/หมู่บ้าน (address_full, address_note → NULL)
-- 2) view *_sc ทั้ง 8 ตัวเป็น security definer และ "อัปเดตผ่าน view ได้" + authenticated มีสิทธิ์ INSERT/UPDATE/DELETE
--    → ผู้ใช้ที่อนุมัติแล้วเขียน/ลบตารางจริงข้าม RLS (can_write/can_delete) ได้ · ปิดเหลือ SELECT อย่างเดียว
--    (แอปเขียนตารางจริงเสมอ · ส่งไป *_sc เฉพาะ role Audit (SC) ซึ่งอ่านอย่างเดียว)
-- 3) RPC export_plots_latest_cycle(): แปลงละ 1 แถว + รอบปลูกล่าสุด + จุดกลางแปลง · ไม่มีชื่อ/เบอร์ · ทุก role ที่อนุมัติ
--    แปลงไม่ทราบผู้ถือครอง (owner_known=false / F-041 ที่เคยถูกบังคับใส่) → farmer_code ว่าง
-- ============================================================================
-- (นิยามเต็มดูได้จาก pg_get_viewdef('sys011.farmers_sc') / pg_get_functiondef('sys011.export_plots_latest_cycle'::regproc))
revoke insert, update, delete, truncate, references, trigger on
  sys011.activities_sc, sys011.cassava_seller_map_sc, sys011.cassava_yard_map_sc, sys011.farmers_sc,
  sys011.plot_history_sc, sys011.plots_sc, sys011.weight_slips_sc, sys011.yards_sc
from public, anon, authenticated;
