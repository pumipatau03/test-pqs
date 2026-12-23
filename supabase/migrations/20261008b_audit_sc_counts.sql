-- ต่อจาก 20261008_audit_sc_role.sql
-- get_global_stats (หน้ารวม) และ v_cycle_practice (หน้าวิเคราะห์ผลผลิต) เป็นแบบ security invoker
-- อ่านตารางจริงตรง ๆ → role "Audit (SC)" โดน RLS ใหม่ปิด ได้ 0 ทั้งหมด
-- แก้: อ่านผ่าน view *_sc แทน — view พวกนี้คืนแถวชุดเดียวกับ RLS เดิม (is_active_user)
-- ให้ทุก role จึงได้ตัวเลขเท่าเดิม · ผลลัพธ์เป็นยอดนับ/ค่าเฉลี่ย ไม่มีข้อมูลส่วนบุคคล

create or replace function sys011.get_global_stats()
returns jsonb language sql stable as $function$
with p as (
  select area_rai, plot_status, plant_type
  from sys011.plots_sc
  where is_active is distinct from false          -- null หรือ true = active
),
be as (select (extract(year from now())::int + 543)::text as y)
select jsonb_build_object(
  'plots',        (select count(*) from p),
  'plotsRai',     (select coalesce(sum(coalesce(area_rai,0)),0) from p),
  'planting',     (select count(*) from p where plot_status = 'ปลูก'),
  'plantingRai',  (select coalesce(sum(coalesce(area_rai,0)),0) from p where plot_status = 'ปลูก'),
  'vacant',       (select count(*) from p where plot_status = 'ว่าง' or plot_status is null),
  'vacantRai',    (select coalesce(sum(coalesce(area_rai,0)),0) from p where plot_status = 'ว่าง' or plot_status is null),
  'changed',      (select count(*) from sys011.plot_history_sc, be where change_year::text = be.y),
  'farmers',      (select count(*) from sys011.farmers_sc),
  'totalPlanted', (select count(*) from p where plant_type is not null),
  'plantCounts',  coalesce((
    select jsonb_agg(jsonb_build_object('name', name, 'count', c) order by c desc)
    from (select plant_type as name, count(*) c from p where plant_type is not null group by plant_type) t
  ), '[]'::jsonb)
);
$function$;

create or replace view sys011.v_cycle_practice with (security_invoker = true) as
 SELECT c.cycle_id,
    c.plot_id,
    p.farmer_id,
    c.yield_ton_per_rai,
    (c.harvest_date - c.start_date)::numeric / 30.44 AS age_months,
    ( SELECT a.details ->> 'variety'::text
           FROM sys011.activities_sc a
          WHERE a.cycle_id = c.cycle_id AND a.activity_type = 'ปลูก'::text
         LIMIT 1) AS variety,
    ( SELECT a.details ->> 'row_gap_cm'::text
           FROM sys011.activities_sc a
          WHERE a.cycle_id = c.cycle_id AND a.activity_type = 'ปลูก'::text
         LIMIT 1) AS row_gap_cm,
    ( SELECT count(*) AS count
           FROM sys011.activities_sc a
          WHERE a.cycle_id = c.cycle_id AND a.activity_type = 'ใส่ปุ๋ย'::text) AS fert_count,
    ( SELECT count(*) AS count
           FROM sys011.activities_sc a
          WHERE a.cycle_id = c.cycle_id AND a.activity_type = 'พ่นยา'::text) AS spray_count
   FROM sys011.cycles c
     JOIN sys011.plots_sc p ON p.plot_id = c.plot_id
  WHERE c.yield_ton_per_rai > 0::numeric;

notify pgrst, 'reload schema';
