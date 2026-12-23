-- ============================================================================
-- (ลงฐานแล้ว 9 ต.ค. 2569 ผ่าน Supabase MCP — migration sys011_attachments_enrollment_type)
-- ไฟล์แนบใบสมัคร "มันดีไม่มีด่าง" (รูปมอบเสื้อ / หลักฐานการประเมิน) — ใช้ระบบไฟล์แนบเดิม สูงสุด 10 ไฟล์ต่อใบ
-- เก็บที่ SharePoint PQS Apps › SYS011 › Attachments › enrollment › <MD-xxxx>
-- Audit (SC) ไม่เห็นอยู่แล้ว (RLS ตาราง attachments + หน้าใบสมัครล็อก)
-- ============================================================================
alter table sys011.attachments drop constraint attachments_entity_type_check;
alter table sys011.attachments add constraint attachments_entity_type_check
  check (entity_type in ('farmer', 'yard', 'plot', 'activity', 'enrollment'));
