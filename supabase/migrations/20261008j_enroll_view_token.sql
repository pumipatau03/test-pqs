-- ============================================================================
-- (ลงฐานแล้ว 8 ต.ค. 2569 ผ่าน Supabase MCP — migration sys011_enrollments_view_token)
-- ใบสมัคร "มันดีไม่มีด่าง": กุญแจลิงก์/QR บนรูป-PDF ใบสมัคร (/enroll/v/<token>)
-- สุ่ม 122 บิต (gen_random_uuid ตัดขีด) — เดาไม่ได้ ต่างจากรหัส MD-xxxx ที่เรียงเลข
-- อ่านผ่าน api/enroll-view (service role) เท่านั้น · ข้อมูลที่คืนปิดบังเลขบัตร/เบอร์บางส่วน · ไม่มีรูปบัตร
-- ============================================================================
alter table sys011.enrollments
  add column if not exists view_token text not null default replace(gen_random_uuid()::text, '-', '');
create unique index if not exists enrollments_view_token_key on sys011.enrollments (view_token);
comment on column sys011.enrollments.view_token is 'กุญแจลิงก์/QR ดูใบสมัครแบบปิดบังบางส่วน (สุ่ม 122 บิต · /enroll/v/<token>) — ไม่ใช่รหัส MD ที่เดาได้';
