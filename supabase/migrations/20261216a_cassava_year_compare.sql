-- SYS-011 ระบบข้อมูลเกษตรกร · หน้าที่มาหัวมัน: เทียบทุกปี แยกมันไร่/มันลาน (คุณตั้ม 16 ธ.ค. 69)
-- อ่านอย่างเดียว ไม่สร้างตาราง ไม่แก้ข้อมูล · สิทธิ์เหมือน get_cassava_origin (Academic / Audit SC ไม่เห็น)

-- 1) ยอดรายเดือนทุกปี แยกประเภทมัน · m = 0 คือทั้งปี (นับผู้ขายไม่ซ้ำทั้งปี)
create or replace function sys011.get_cassava_year_compare(p_plant text default null)
returns table(y integer, m integer, kind text, tons numeric, slips bigint, sellers bigint)
language plpgsql stable security definer
set search_path to ''
as $function$
begin
  if (select sys011.is_academic()) then return; end if;
  if sys011.my_role() is null or sys011.is_audit_sc() then return; end if;
  return query
  select extract(year from w.weigh_date)::int,
         coalesce(extract(month from w.weigh_date)::int, 0),
         coalesce(w.product_type::text, ''),
         round(coalesce(sum(w.net_weight_kg), 0) / 1000, 1),
         count(*),
         count(distinct w.seller_name)
  from sys022_prd.cassava_weighing w
  where w.weigh_date >= date '2023-01-01'
    and (p_plant is null or p_plant = '' or w.plant::text = p_plant)
  group by grouping sets ((extract(year from w.weigh_date), extract(month from w.weigh_date), w.product_type),
                          (extract(year from w.weigh_date), w.product_type));
end $function$;

-- 2) รายชื่อผู้ส่งตามประเภทมัน พร้อมตันแต่ละปี (ใช้ดูว่ามันไร่มาจากใครบ้าง)
--    คืนเป็น jsonb ก้อนเดียว (ผู้ขายมันไร่ ~6,500 ราย) จะได้ไม่ต้องดึงทีละ 1,000 แถวแล้วคำนวณซ้ำ
create or replace function sys011.get_cassava_kind_sellers(p_kind text, p_plant text default null)
returns jsonb
language plpgsql stable security definer
set search_path to ''
set work_mem to '16MB'
as $function$
declare r jsonb;
begin
  if (select sys011.is_academic()) then return '[]'::jsonb; end if;
  if sys011.my_role() is null or sys011.is_audit_sc() then return '[]'::jsonb; end if;
  if coalesce(p_kind, '') = '' then return '[]'::jsonb; end if;
  with s as (
    select w.seller_name sn, extract(year from w.weigh_date)::int yy,
           sum(w.net_weight_kg) / 1000 t, count(*) n,
           min(w.weigh_date) f, max(w.weigh_date) d,
           string_agg(distinct w.plant::text, '/') p
    from sys022_prd.cassava_weighing w
    where w.product_type::text = p_kind
      and w.weigh_date >= date '2023-01-01'
      and w.seller_name is not null
      and (p_plant is null or p_plant = '' or w.plant::text = p_plant)
    group by 1, 2
  ), g as (
    select s.sn, jsonb_object_agg(s.yy::text, round(s.t, 1)) ty, round(sum(s.t), 1) t, sum(s.n)::bigint n,
           min(s.f) f, max(s.d) d, string_agg(distinct s.p, '/') p
    from s group by s.sn
  )
  select coalesce(jsonb_agg(jsonb_build_object('n', g.sn, 'y', g.ty, 't', g.t, 's', g.n, 'f', g.f, 'd', g.d, 'p', g.p) order by g.t desc), '[]'::jsonb)
    into r from g;
  return r;
end $function$;

revoke all on function sys011.get_cassava_year_compare(text) from public, anon;
revoke all on function sys011.get_cassava_kind_sellers(text, text) from public, anon;
grant execute on function sys011.get_cassava_year_compare(text) to authenticated, service_role;
grant execute on function sys011.get_cassava_kind_sellers(text, text) to authenticated, service_role;
