-- ย้อนกลับ 20261214a_academic_role_no_yard.sql (SYS-011 ระบบข้อมูลเกษตรกร · Role Academic)
-- ลำดับ: ย้อนเว็บก่อน (Cloudflare Pages sys011-farmer → deployment ก่อนหน้า) แล้วค่อยรันไฟล์นี้
-- ผล: view/ฟังก์ชันกลับเป็นนิยามก่อน 14 ธ.ค. 69 จากตารางสำรอง · อาจารย์กลับเป็น Audit (SC) · ตัด Role Academic
-- ตารางสำรอง sys011_private.bak_20261214_academic ไม่ลบ (ลบเองภายหลังเมื่อคุณตั้มอนุมัติ)

begin;

-- 1) ผู้ใช้ Academic ทุกคนกลับเป็น Audit (SC) ก่อน (ไม่งั้น constraint เดิมรับไม่ได้)
update sys011.users set role = 'Audit (SC)', modified_date = now() where role = 'Academic';

-- 2) นิยามเดิมของ view / ฟังก์ชัน / constraint
do $$
declare r record;
begin
  if not exists (select 1 from sys011_private.bak_20261214_academic) then
    raise exception 'ไม่มีข้อมูลในตารางสำรอง — หยุด';
  end if;
  for r in select kind, name, def from sys011_private.bak_20261214_academic
           order by case kind when 'constraint' then 1 when 'view' then 2 else 3 end, name
  loop
    execute r.def;
  end loop;
end $$;

-- 3) ฟังก์ชัน is_academic (หลังข้อ 2 ไม่มีใครเรียกแล้ว)
drop function if exists sys011.is_academic();

commit;
