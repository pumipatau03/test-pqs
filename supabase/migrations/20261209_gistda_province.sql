-- ขยายการเก็บ GISTDA เป็นระดับจังหวัด (11 จังหวัด) — คุณตั้ม "ได้ ทำเลย" 9 ธ.ค. 2569
-- เพื่อดูว่าคู่แข่งมีโอกาสได้มันจากพื้นที่ไหน + ดูย้อนหลังเป็นไทม์ไลน์ · ชั้นแผนที่อ่านจากฐานเรา
-- เส้นขอบจังหวัด: geoBoundaries THA ADM1 simplified (OpenStreetMap · ODbL) โหลดข้อมูลด้วยสคริปต์ (ไม่อยู่ในไฟล์นี้)
-- ~5,400 ช่อง/รอบ → ทำเป็นคิว · cron ทุก 10 นาที ช่วง 01:00–06:59 น. ครั้งละ ~300 ช่อง
-- ย้อนกลับ: ดูท้ายไฟล์

-- 1) พื้นที่ที่เก็บ (เปิด/ปิดรายจังหวัด)
create table if not exists sys011.gistda_area (
  province    text primary key,            -- ชื่อไทย ตรงกับ yards.province
  province_en text,
  iso         text,
  enabled     boolean not null default true,
  area_km2    int,
  tiles       int,
  geojson     jsonb not null,              -- เส้นขอบจังหวัด (simplified)
  source      text,
  added_at    timestamptz not null default now()
);
create table if not exists sys011.gistda_area_tile (
  province text not null references sys011.gistda_area(province) on delete cascade,
  tx int not null,
  ty int not null,
  primary key (province, tx, ty)
);
create index if not exists gistda_area_tile_xy on sys011.gistda_area_tile (tx, ty);

-- 2) รอบ: สถานะกำลังเก็บ/ครบ
alter table sys011.gistda_round
  add column if not exists status text not null default 'complete',
  add column if not exists tiles_total int,
  add column if not exists started_at timestamptz;
alter table sys011.gistda_round drop constraint if exists gistda_round_status_check;
alter table sys011.gistda_round add constraint gistda_round_status_check check (status in ('collecting', 'complete'));

-- 3) คิวช่องที่ยังไม่ได้ดึง (ดึงสำเร็จ = ลบออก)
create table if not exists sys011.gistda_queue (
  data_date  date not null references sys011.gistda_round(data_date) on delete cascade,
  tx int not null,
  ty int not null,
  tries int not null default 0,
  last_error text,
  primary key (data_date, tx, ty)
);

-- 4) สถานะตัวเก็บ (เวลาเช็ครอบใหม่ล่าสุด)
create table if not exists sys011.gistda_meta (
  id smallint primary key default 1 check (id = 1),
  last_probe_at timestamptz,
  last_probe_date date
);
insert into sys011.gistda_meta (id) values (1) on conflict do nothing;

-- สิทธิ์: พื้นที่อ่านได้เฉพาะผู้ใช้อนุมัติแล้ว · คิว/สถานะ = service role เท่านั้น
alter table sys011.gistda_area      enable row level security;
alter table sys011.gistda_area_tile enable row level security;
alter table sys011.gistda_queue     enable row level security;
alter table sys011.gistda_meta      enable row level security;
revoke all on sys011.gistda_area, sys011.gistda_area_tile, sys011.gistda_queue, sys011.gistda_meta from anon, authenticated;
grant select on sys011.gistda_area, sys011.gistda_area_tile to authenticated;
create policy gistda_area_read on sys011.gistda_area for select to authenticated using ((select sys011.is_active_user()));
create policy gistda_area_tile_read on sys011.gistda_area_tile for select to authenticated using ((select sys011.is_active_user()));

-- 5) ไร่มันรายจังหวัดต่อรอบ (ช่องคร่อมเขตนับทั้งสองจังหวัด → ใช้ดูแนวโน้ม)
create or replace view sys011.gistda_province_round with (security_invoker = true) as
select t.data_date, a.province, a.tiles as tiles_total,
       count(*)::int as tiles_done, sum(t.polygons)::int as polygons, round(sum(t.rai), 0) as rai
from sys011.gistda_area a
join sys011.gistda_area_tile at on at.province = a.province
join sys011.gistda_cassava_tile t on t.tx = at.tx and t.ty = at.ty
group by t.data_date, a.province, a.tiles;
revoke all on sys011.gistda_province_round from anon;
grant select on sys011.gistda_province_round to authenticated;

-- 6) บันทึก monitor: กันซ้อนแค่ "กำลังรัน" ภายใน 9 นาที (เดิมกัน 6 ชม. ใช้กับงานเป็นชุดไม่ได้)
create or replace function sys011.gistda_job_log_server(
  p_run_id uuid default null, p_status text default null, p_msg text default null, p_kind text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v uuid;
begin
  if p_run_id is null then
    if exists (select 1 from monitor.job_run where job = 'SYS011_GISTDA_Snapshot'
               and started_at > now() - interval '9 minutes' and status = 'running') then
      return null;
    end if;
    insert into monitor.job_run (job, host, attempt, triggered_by, started_at, status)
    values ('SYS011_GISTDA_Snapshot', 'supabase-edge', 1, 'schedule', now(), 'running')
    returning run_id into v;
    return v;
  end if;
  update monitor.job_run set status = p_status, ended_at = now(),
    duration_sec = round(extract(epoch from now() - started_at)::numeric, 1),
    exit_code = case when p_status = 'fail' then 1 else 0 end,
    error_kind = p_kind, error_msg = left(p_msg, 2000)
  where run_id = p_run_id;
  return p_run_id;
end $$;
revoke all on function sys011.gistda_job_log_server(uuid, text, text, text) from public, anon, authenticated;
grant execute on function sys011.gistda_job_log_server(uuid, text, text, text) to service_role;

-- 7) ปิดรอบ: สรุปยอดจากข้อมูลจริงในฐาน
create or replace function sys011.gistda_finalize_round_server(p_date date)
returns void language sql security definer set search_path = '' as $$
  update sys011.gistda_round r set
    status = case when exists (select 1 from sys011.gistda_queue q where q.data_date = p_date) then 'collecting' else 'complete' end,
    tiles = s.n, polygons = s.p, cassava_rai = s.rai, bytes = s.b
  from (select count(*)::int n, coalesce(sum(polygons), 0)::int p, coalesce(sum(rai), 0) rai, coalesce(sum(octet_length(fc::text)), 0)::int b
        from sys011.gistda_cassava_tile where data_date = p_date) s
  where r.data_date = p_date;
$$;
revoke all on function sys011.gistda_finalize_round_server(date) from public, anon, authenticated;
grant execute on function sys011.gistda_finalize_round_server(date) to service_role;

-- 8) ตั้งเวลาใหม่: ทุก 10 นาที 18:00–23:59 UTC (01:00–06:59 น.) · ว่างงาน = ออกทันที ไม่เรียก GISTDA
select cron.schedule('sys011-gistda-snapshot', '*/10 18-23 * * *', $cron$
  select net.http_post(
    url := 'https://fpzsvsjunjgtwfpwcbwx.supabase.co/functions/v1/sys011-gistda-snapshot',
    headers := '{"Content-Type":"application/json"}'::jsonb,
    body := '{}'::jsonb, timeout_milliseconds := 420000);
$cron$);

-- ย้อนกลับ (กลับไปแบบเก็บเฉพาะรอบแปลง วันละครั้ง):
--   select cron.schedule('sys011-gistda-snapshot', '30 21 * * *', <คำสั่งเดิมใน 20261208b>);
--   drop view sys011.gistda_province_round;
--   drop table sys011.gistda_queue, sys011.gistda_meta, sys011.gistda_area_tile, sys011.gistda_area;
--   drop function sys011.gistda_finalize_round_server(date);
--   alter table sys011.gistda_round drop column status, drop column tiles_total, drop column started_at;
--   แล้ว deploy Edge Function รุ่นเดิม (commit 9a726d9)
