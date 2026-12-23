-- ============================================================================
-- (ลงฐานแล้ว 8 ต.ค. 2569 ผ่าน Supabase MCP — migration sys011_enrollments_field_helper)
-- ใบสมัคร "มันดีไม่มีด่าง": เจ้าหน้าที่ภาคสนาม (คนนอก ไม่มีบัญชี farmerinfo) สแกน QR กรอกแทนเกษตรกร
-- เก็บชื่อ/หน่วยงาน/เบอร์ผู้กรอก + การยืนยันว่าอ่านข้อความยินยอมให้เกษตรกรฟังแล้ว
-- source = 'เจ้าหน้าที่ภาคสนามกรอกแทน' (ต่างจาก 'เจ้าหน้าที่กรอกแทน' = ล็อกอินกรอกในแอป)
-- ============================================================================
alter table sys011.enrollments
  add column if not exists helper_name   text,
  add column if not exists helper_org    text,
  add column if not exists helper_phone  text,
  add column if not exists helper_attest boolean not null default false;
comment on column sys011.enrollments.helper_name is 'เจ้าหน้าที่ภาคสนามที่กรอกแทนเกษตรกรผ่านลิงก์/QR สาธารณะ (ไม่ได้ล็อกอิน)';
comment on column sys011.enrollments.helper_attest is 'เจ้าหน้าที่ยืนยันว่าอ่านข้อความยินยอมให้เกษตรกรฟังและเกษตรกรยินยอมแล้ว';
