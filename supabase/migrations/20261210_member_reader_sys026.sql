-- SYS-011 ระบบข้อมูลเกษตรกร → SYS-026 ระบบโรงงานอัจฉริยะ (บัตรสมาชิก NFC, PJ-124)
-- คุณตั้ม 10 ธ.ค. 2569: อนุญาตทำ view อ่านอย่างเดียว เบลอข้อมูล PDPA ให้เฉพาะผู้มีสิทธิ์เห็นรายชื่อ
-- - ไม่มีเลขบัตรประชาชน วันเกิด บัญชีธนาคาร อีเมล LINE ที่อยู่เต็ม
-- - เบอร์โทรเบลอเหลือ 4 ตัวท้าย
-- - อ่านได้เฉพาะ role sys026_member_reader (ไม่ให้ anon / authenticated / public)
-- - ทะเบียนรถมาจากใบชั่ง D365 (sys022_prd.cassava_weighing) ผ่านการจับคู่ชื่อผู้ขาย sys011.cassava_seller_map
-- - พิกัด = จุดกลางแปลงใหญ่สุดของเกษตรกร + ลานรับซื้อ (sys011.yards) ที่ใกล้แปลงที่สุด
--   (SYS-011 ไม่ได้เก็บว่าเกษตรกรส่งลานไหน และไม่มีหมู่บ้าน/หมู่ จึงไม่มีช่องนั้น)

create or replace view sys011.v_member_sys026 as
with f as (
  select farmer_id, full_name, nickname, farmer_type, subdistrict, district, province, phone
  from sys011.farmers where is_active
),
plot_c as (   -- จุดกลาง (ค่าเฉลี่ยจุดยอดวงนอก) ของแปลงใหญ่สุดต่อเกษตรกร
  select distinct on (p.farmer_id) p.farmer_id, p.plot_id, p.area_rai,
         avg((pt->>0)::float8) over (partition by p.plot_id) as lng,
         avg((pt->>1)::float8) over (partition by p.plot_id) as lat
  from sys011.plots p
  cross join lateral jsonb_array_elements(p.geojson->'geometry'->'coordinates'->0) pt
  where p.is_active and p.geojson->'geometry'->>'type' = 'Polygon'
  order by p.farmer_id, p.area_rai desc nulls last, p.plot_id
),
near_yard as (
  select distinct on (c.farmer_id) c.farmer_id, y.yard_id, y.yard_name,
         y.latitude::float8 as yard_lat, y.longitude::float8 as yard_lng,
         round((6371 * 2 * asin(sqrt(
           power(sin(radians(y.latitude::float8 - c.lat) / 2), 2) +
           cos(radians(c.lat)) * cos(radians(y.latitude::float8)) *
           power(sin(radians(y.longitude::float8 - c.lng) / 2), 2))))::numeric, 1) as yard_km
  from plot_c c
  join sys011.yards y on y.active and y.latitude is not null and y.longitude is not null
  order by c.farmer_id, 6
),
tk as (
  select m.farmer_id, w.license_plate, w.plant::text as plant, w.weigh_date
  from sys011.cassava_seller_map m
  join sys022_prd.cassava_weighing w on w.seller_name = m.seller_name
  where m.farmer_id is not null and nullif(trim(w.license_plate), '') is not null
),
plates as (
  select farmer_id,
         jsonb_agg(jsonb_build_object('plate', license_plate, 'tickets', n, 'last_date', last_d, 'plants', plants)
                   order by n desc, last_d desc) as plates,
         sum(n) as tickets, max(last_d) as last_weigh_date
  from (select farmer_id, trim(license_plate) as license_plate, count(*) n, max(weigh_date) last_d,
               string_agg(distinct plant, ',') plants
        from tk group by 1, 2) x
  group by farmer_id
)
select f.farmer_id, f.full_name, f.nickname, f.farmer_type,
       f.subdistrict, f.district, f.province,
       case when length(regexp_replace(coalesce(f.phone, ''), '\D', '', 'g')) >= 4
            then 'xxx-xxx-' || right(regexp_replace(f.phone, '\D', '', 'g'), 4) end as phone_masked,
       p.plates->0->>'plate' as main_plate,
       coalesce(p.plates, '[]'::jsonb) as plates,
       coalesce(p.tickets, 0) as tickets, p.last_weigh_date,
       round(c.lat::numeric, 6) as plot_lat, round(c.lng::numeric, 6) as plot_lng,
       ny.yard_id as nearest_yard_id, ny.yard_name as nearest_yard_name,
       round(ny.yard_lat::numeric, 6) as yard_lat, round(ny.yard_lng::numeric, 6) as yard_lng, ny.yard_km
from f
left join plates p using (farmer_id)
left join plot_c c using (farmer_id)
left join near_yard ny using (farmer_id);

comment on view sys011.v_member_sys026 is
  'SYS-026 บัตรสมาชิก NFC (PJ-124) อ่านอย่างเดียว · เบลอ PDPA · คุณตั้มอนุญาต 10 ธ.ค. 2569 · อ่านได้เฉพาะ sys026_member_reader';

revoke all on sys011.v_member_sys026 from public, anon, authenticated;

do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'sys026_member_reader') then
    create role sys026_member_reader login noinherit;   -- ตั้งรหัสผ่านแยก ไม่เก็บในไฟล์นี้
  end if;
end $$;
alter role sys026_member_reader set statement_timeout = '60s';
grant usage on schema sys011 to sys026_member_reader;
grant select on sys011.v_member_sys026 to sys026_member_reader;
