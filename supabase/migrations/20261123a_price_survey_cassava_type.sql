-- ============================================================================
-- SYS-011 PQS Farmer Info · ราคารับซื้อโรงงานคู่แข่ง: เพิ่มช่องประเภทมัน (คุณตั้มเลือก "ข" 23 พ.ย. 2569 ผ่าน HUB-ตั้ม)
-- เดิม (ชั่วคราว 23 พ.ย.): ประเภทมันอยู่ในช่อง source ('มันไร่'/'มันลาน') และ "ได้ข้อมูลจาก" อยู่หน้า notes ("ป้าย · หมายเหตุ")
-- ใหม่: cassava_type = 'มันไร่'/'มันลาน' · source = ได้ข้อมูลจาก (ความหมายเดิมของตาราง) · notes = หมายเหตุ
-- ตรวจ 23 พ.ย.: ตารางมี 0 แถว → ขั้นย้ายแถวเดิมไม่กระทบอะไร แต่ใส่ไว้กันมีคนบันทึกก่อนรัน
-- ย้อนกลับ: ดูท้ายไฟล์
-- ============================================================================

-- 1) สำรองทั้งตาราง
create table if not exists sys011.yard_price_survey_backup_20261123 as table sys011.yard_price_survey;
alter table sys011.yard_price_survey_backup_20261123 enable row level security; -- ไม่มี policy = ผ่าน API อ่านไม่ได้
revoke all on sys011.yard_price_survey_backup_20261123 from anon, authenticated;

-- 2) ช่องใหม่ (ว่างได้ = ราคาสำรวจลานปกติที่ไม่แยกประเภท)
alter table sys011.yard_price_survey add column if not exists cassava_type text;
alter table sys011.yard_price_survey drop constraint if exists yard_price_survey_cassava_type_chk;
alter table sys011.yard_price_survey add constraint yard_price_survey_cassava_type_chk
  check (cassava_type is null or cassava_type in ('มันไร่', 'มันลาน'));
comment on column sys011.yard_price_survey.cassava_type is 'ประเภทมันของราคา (มันไร่/มันลาน) — ใช้กับโรงงานคู่แข่ง · ว่าง = ราคาสำรวจลานทั่วไป';

-- 3) ย้ายแถวที่บันทึกแบบชั่วคราว: source→cassava_type · ส่วนหน้า notes→source · ที่เหลือ→notes
update sys011.yard_price_survey
set cassava_type = source,
    source = nullif(split_part(coalesce(notes, ''), ' · ', 1), ''),
    notes = nullif(substr(coalesce(notes, ''), length(split_part(coalesce(notes, ''), ' · ', 1)) + 4), '')
where source in ('มันไร่', 'มันลาน') and cassava_type is null;

-- ย้อนกลับ (ถ้าต้องการ):
--   update sys011.yard_price_survey set notes = concat_ws(' · ', source, notes), source = cassava_type where cassava_type is not null;
--   alter table sys011.yard_price_survey drop constraint if exists yard_price_survey_cassava_type_chk;
--   alter table sys011.yard_price_survey drop column if exists cassava_type;
--   (สำรองอยู่ที่ sys011.yard_price_survey_backup_20261123 · ลบได้เมื่อไม่ใช้: drop table sys011.yard_price_survey_backup_20261123;)
