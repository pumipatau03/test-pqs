-- ============================================================================
-- SYS-011 PQS Farmer Info · ปิดช่องโหว่จากคำเตือน Supabase Security Advisor (คุณเบนส์สั่ง 25 พ.ย. 2569)
-- ตรวจ 25 พ.ย.:
--   1) sys011.config_backup_20261120 ปิด RLS + anon ได้สิทธิ์ครบ (อ่าน/แก้/ลบ/ล้างตาราง) ผ่าน API โดยไม่ต้องล็อกอิน  ← รั่วจริง
--   2) ตารางหลักทุกตัวเปิด RLS แล้ว แต่ anon ยังถือสิทธิ์ระดับตารางครบ (รวม TRUNCATE ที่ RLS ไม่กัน)
--      และ default privileges ของ schema แจกสิทธิ์ครบให้ anon ทุกตาราง/ฟังก์ชันที่สร้างใหม่ (ต้นเหตุข้อ 1)
--   แอปเรียกข้อมูล sys011 หลังล็อกอินเท่านั้น (App.tsx โหลด config หลังมี uid) → ตัดสิทธิ์ anon ไม่กระทบหน้าเว็บ
-- ไม่แตะ: วิว *_sc (ตั้งใจเป็น security definer ให้บทบาท Audit (SC) เห็นข้อมูลแบบปิดบัง PDPA · กรอง is_active_user() แล้ว)
-- ย้อนกลับ: ดูท้ายไฟล์
-- ============================================================================

-- 1) ตารางสำรองค่าตั้ง: ล็อก (ข้อมูลยังอยู่ครบ 39 แถว)
alter table sys011.config_backup_20261120 enable row level security;
revoke all on sys011.config_backup_20261120 from anon, authenticated;

-- 2) anon ไม่ต้องใช้ตาราง/วิว/ลำดับเลขของ sys011 เลย
revoke all on all tables in schema sys011 from anon;
revoke all on all sequences in schema sys011 from anon;
--    authenticated: เก็บ select/insert/update/delete (RLS คุมรายแถว) · ตัดสิทธิ์ที่ RLS ไม่กัน
revoke truncate, trigger, references on all tables in schema sys011 from authenticated;

-- 3) ตารางที่สร้างใหม่ในอนาคต: ไม่แจกสิทธิ์ให้ anon อัตโนมัติ · authenticated ไม่ได้ truncate/trigger/references
alter default privileges for role postgres in schema sys011 revoke all on tables from anon;
alter default privileges for role postgres in schema sys011 revoke all on sequences from anon;
alter default privileges for role postgres in schema sys011 revoke truncate, trigger, references on tables from authenticated;

-- ย้อนกลับ (ถ้าต้องการ):
--   grant all on all tables in schema sys011 to anon;  grant all on all sequences in schema sys011 to anon;
--   grant truncate, trigger, references on all tables in schema sys011 to authenticated;
--   alter default privileges for role postgres in schema sys011 grant all on tables to anon;
--   alter default privileges for role postgres in schema sys011 grant all on sequences to anon;
--   alter default privileges for role postgres in schema sys011 grant truncate, trigger, references on tables to authenticated;
--   alter table sys011.config_backup_20261120 disable row level security;
