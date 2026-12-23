-- ============================================================================
-- ✅ ลงฐานแล้ว 17 พ.ย. 2569 (ผ่าน MCP · หลังเปิดประวัติแปลง audit_log จึงมีบันทึกการแก้ 45 แถวนี้)
-- แก้ปี พ.ศ. ที่บันทึกในช่องวันที่ (ค.ศ.) ของรอบปลูก: start_date 45 แถว · harvest_date 40 แถว
-- + C-268 harvest_date "0569-11-12" (ปีพิมพ์ตก) → 2026-11-12
-- สำรองแถวก่อนแก้ไว้ที่ sys011.cycles_be_fix_backup_20261016 (ย้อนกลับได้)
-- ============================================================================
begin;

create table if not exists sys011.cycles_be_fix_backup_20261016 as
  select now() as backed_up_at, c.* from sys011.cycles c
  where extract(year from c.start_date) > 2400 or extract(year from c.harvest_date) > 2400 or extract(year from c.harvest_date) < 2000;
alter table sys011.cycles_be_fix_backup_20261016 enable row level security;
revoke all on sys011.cycles_be_fix_backup_20261016 from public, anon, authenticated;

update sys011.cycles set harvest_date = (harvest_date + interval '1457 years')::date,   -- 0569 → 2026 (+2000 −543)
       modified_date = now(), modified_by = 'fix: ปี พ.ศ.→ค.ศ. (16 ต.ค. 69)'
 where extract(year from harvest_date) < 2000;
update sys011.cycles set start_date = (start_date - interval '543 years')::date,
       modified_date = now(), modified_by = 'fix: ปี พ.ศ.→ค.ศ. (16 ต.ค. 69)'
 where extract(year from start_date) > 2400;
update sys011.cycles set harvest_date = (harvest_date - interval '543 years')::date,
       modified_date = now(), modified_by = 'fix: ปี พ.ศ.→ค.ศ. (16 ต.ค. 69)'
 where extract(year from harvest_date) > 2400;

-- ตรวจ: ต้องได้ 0 ทั้งสามช่อง
select count(*) filter (where extract(year from start_date) > 2400 or extract(year from harvest_date) > 2400) be_left,
       count(*) filter (where extract(year from harvest_date) < 2000) typo_left,
       count(*) filter (where harvest_date < start_date) end_before_start
from sys011.cycles;

commit;
