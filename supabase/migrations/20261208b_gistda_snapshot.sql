-- เก็บข้อมูลพื้นที่ปลูกมันจาก GISTDA ไว้ที่เราทุกรอบ (2 สัปดาห์) เพื่อดูย้อนหลังเป็นไทม์ไลน์ — คุณตั้ม 8 ธ.ค. 2569
-- GISTDA API ให้เฉพาะรอบล่าสุด (ลองพารามิเตอร์วันที่แล้ว ไม่มีผล) → ต้องเก็บเองตั้งแต่วันนี้ไป
-- ตัวเก็บ = Edge Function sys011-gistda-snapshot (pg_cron เรียกทุกวัน · ได้รอบใหม่เมื่อ GISTDA อัปเดตเท่านั้น)
-- เก็บเฉพาะข้อมูลดิบรายช่อง · การซ้อนกับแปลงของเราคำนวณที่หน้าเว็บ (Edge Function มี CPU จำกัด ~2 วินาที)
-- ย้อนกลับ: ดูท้ายไฟล์

-- 1) รอบข้อมูล (1 แถว = 1 รอบของ GISTDA)
create table if not exists sys011.gistda_round (
  data_date   date primary key,            -- วันที่ข้อมูลของ GISTDA (field update)
  fetched_at  timestamptz not null default now(),
  tiles       int not null default 0,      -- จำนวนช่องตาราง 0.0375° ที่ดึง
  polygons    int not null default 0,
  cassava_rai numeric(14,2) not null default 0, -- ไร่มันรวมทุกช่อง (นับซ้ำได้ถ้าแปลง GISTDA คร่อมช่อง)
  bytes       int not null default 0
);

-- 2) ข้อมูลดิบรายช่อง (GeoJSON จาก GISTDA ตามที่ได้มา) — ไว้คำนวณรายแปลงและวาดแผนที่ย้อนหลัง
create table if not exists sys011.gistda_cassava_tile (
  data_date  date not null references sys011.gistda_round(data_date) on delete cascade,
  tx int not null,                         -- floor(lng / 0.0375)
  ty int not null,                         -- floor(lat / 0.0375)
  fc jsonb not null,                       -- FeatureCollection {rai, update, age} รูปแบบเดียวกับ /api/gistda-cassava
  polygons int not null default 0,
  rai numeric(12,2) not null default 0,
  primary key (data_date, tx, ty)
);
create index if not exists gistda_cassava_tile_xy on sys011.gistda_cassava_tile (tx, ty);

-- อ่านได้เฉพาะผู้ใช้ที่อนุมัติแล้ว · เขียนได้เฉพาะ service role (Edge Function)
alter table sys011.gistda_round        enable row level security;
alter table sys011.gistda_cassava_tile enable row level security;
revoke all on sys011.gistda_round, sys011.gistda_cassava_tile from anon, authenticated;
grant select on sys011.gistda_round, sys011.gistda_cassava_tile to authenticated;
create policy gistda_round_read on sys011.gistda_round for select to authenticated using ((select sys011.is_active_user()));
create policy gistda_tile_read  on sys011.gistda_cassava_tile for select to authenticated using ((select sys011.is_active_user()));

-- 3) key ของ GISTDA อยู่ใน Vault ชื่อ sys011_gistda_api_key (ใส่ด้วยสคริปต์ ไม่อยู่ในไฟล์นี้)
create or replace function sys011.get_gistda_api_key_server()
returns text language sql stable security definer set search_path = '' as $$
  select decrypted_secret from vault.decrypted_secrets where name = 'sys011_gistda_api_key' limit 1;
$$;
revoke all on function sys011.get_gistda_api_key_server() from public, anon, authenticated;
grant execute on function sys011.get_gistda_api_key_server() to service_role;

-- 4) บันทึกผลลง monitor.job_run (schema monitor ไม่เปิดผ่าน API → ผ่านฟังก์ชันนี้ · service role เท่านั้น)
--    p_run_id null = เริ่มรอบ (คืน run_id หรือ null ถ้ารันไปแล้วใน 6 ชม. → ข้าม)
--    p_run_id มีค่า = ปิดรอบ status pass/fail/skip
create or replace function sys011.gistda_job_log_server(
  p_run_id uuid default null, p_status text default null, p_msg text default null, p_kind text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v uuid;
begin
  if p_run_id is null then
    if exists (select 1 from monitor.job_run where job = 'SYS011_GISTDA_Snapshot'
               and started_at > now() - interval '6 hours' and status in ('running','pass')) then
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

-- 5) ตั้งเวลา: ทุกวัน 04:30 น. (21:30 UTC) · ฟังก์ชันออกเองถ้ายังไม่มีรอบใหม่
-- ฟังก์ชัน deploy แบบ verify_jwt = false (ไม่ต้องแนบ key) · ไม่รับคำสั่งใดจาก body
select cron.schedule('sys011-gistda-snapshot', '30 21 * * *', $cron$
  select net.http_post(
    url := 'https://fpzsvsjunjgtwfpwcbwx.supabase.co/functions/v1/sys011-gistda-snapshot',
    headers := '{"Content-Type":"application/json"}'::jsonb,
    body := '{}'::jsonb, timeout_milliseconds := 300000);
$cron$);

-- ย้อนกลับ:
--   select cron.unschedule('sys011-gistda-snapshot');
--   drop table sys011.gistda_cassava_tile, sys011.gistda_round;
--   drop function sys011.get_gistda_api_key_server(); drop function sys011.gistda_job_log_server(uuid, text, text, text);
--   delete from vault.secrets where name = 'sys011_gistda_api_key';
