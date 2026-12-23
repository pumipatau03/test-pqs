-- SYS-011: เทียบแปลงกับภาพดาวเทียม Sentinel-2 (คุณตั้ม 11 ธ.ค. 69 "ทำครบ 3 ข้อ" + อยากรู้ว่าแม่นแค่ไหน)
-- แหล่งภาพ: Sentinel-2 L2A (Copernicus/ESA) ผ่าน Microsoft Planetary Computer · ฟรี ไม่ต้องใช้ key
-- ตัวเก็บ = งานบน Server (C:\PQS\jobs\sys011_s2\s2_sync.py, Task Scheduler) เขียนผ่านฐานโดยตรง
-- หน้าเว็บอ่านอย่างเดียว ยกเว้น s2_field_check (เจ้าหน้าที่บันทึกผลลงตรวจแปลง = ตัววัดความแม่น)
-- ย้อนกลับ: drop table sys011.s2_field_check, sys011.s2_plot_verdict, sys011.s2_plot_obs, sys011.s2_scene cascade;

-- 1) ภาพที่ดึงแล้ว (1 แถว = 1 ภาพ ของ 1 กลุ่มแปลง)
create table if not exists sys011.s2_scene (
  item_id    text not null,          -- id ภาพใน Planetary Computer (ใช้ทำรูปตัวอย่างบนเว็บ)
  cluster    text not null,          -- กลุ่มแปลง (กรอบพื้นที่) ที่ดึงภาพนี้
  obs_date   date not null,
  area_cloud numeric(4,2),           -- สัดส่วนเมฆทั้งกรอบ 0..1
  fetched_at timestamptz not null default now(),
  primary key (cluster, obs_date)
);

-- 2) ค่าความเขียว (NDVI) ต่อแปลงต่อวันภาพ
create table if not exists sys011.s2_plot_obs (
  plot_id    text not null,
  obs_date   date not null,
  ndvi       numeric(5,3),           -- null = เมฆบังทั้งแปลง
  cloud_frac numeric(4,2) not null,  -- สัดส่วนพื้นที่แปลงที่เมฆ/เงาเมฆบัง
  item_id    text not null,
  primary key (plot_id, obs_date)
);
create index if not exists s2_plot_obs_date on sys011.s2_plot_obs (obs_date);

-- 3) ผลตัดสินล่าสุดต่อแปลง (คำนวณใหม่ทุกครั้งที่งานรัน)
--    verdict: match = ภาพตรงกับที่บันทึก · partial = ตรงบางส่วน · miss = ไม่ตรง · skip = ภาพไม่พอ/ไม่มีรอบปลูก
--    sat_state: สภาพแปลงล่าสุดจากภาพ green (พืชเขียว) / bare (ดินเปล่า/ขุดแล้ว) / mid (กำลังขึ้นหรือกำลังโทรม)
create table if not exists sys011.s2_plot_verdict (
  plot_id        text primary key,
  cycle_id       text,
  verdict        text not null check (verdict in ('match','partial','miss','skip')),
  reason         text not null,
  sat_state      text check (sat_state in ('green','bare','mid')),
  last_obs_date  date,
  last_ndvi      numeric(5,3),
  bare_near_start boolean,           -- ช่วงวันปลูก ±45 วัน ภาพเห็นดินเปล่า
  green_max      numeric(5,3),       -- เขียวสุดหลังปลูก 90 วัน
  drop_date      date,               -- วันที่ภาพเริ่มเห็นดินเปล่าหลังเขียว (คาดว่าขุด)
  n_obs          int not null default 0,
  computed_at    timestamptz not null default now()
);

-- 4) ผลลงตรวจแปลงจริง = ตัววัดความแม่น
--    seen: cassava (เห็นมันอยู่) / harvested (ขุดแล้ว) / bare (ดินเปล่า ไม่มีพืช) / other_crop (พืชอื่น) / unsure
--    sat_* = สิ่งที่ดาวเทียมบอก ณ ตอนตรวจ (เก็บไว้เทียบ แม้ผลดาวเทียมเปลี่ยนภายหลัง)
create table if not exists sys011.s2_field_check (
  check_id      uuid primary key default gen_random_uuid(),
  plot_id       text not null,
  check_date    date not null default current_date,
  seen          text not null check (seen in ('cassava','harvested','bare','other_crop','unsure')),
  note          text,
  sat_verdict   text,
  sat_state     text,
  sat_obs_date  date,
  picked_by     text not null default 'list' check (picked_by in ('list','random')), -- random = สุ่มตรวจแปลงที่ตรง เพื่อวัดความแม่นแบบไม่ลำเอียง
  created_by    text,
  created_at    timestamptz not null default now()
);
create index if not exists s2_field_check_plot on sys011.s2_field_check (plot_id, check_date desc);

-- สิทธิ์: อ่านได้เฉพาะผู้ใช้ที่อนุมัติแล้ว · s2_field_check เพิ่มได้โดยผู้ใช้ที่อนุมัติแล้ว (ห้ามแก้/ลบผ่านเว็บ)
alter table sys011.s2_scene        enable row level security;
alter table sys011.s2_plot_obs     enable row level security;
alter table sys011.s2_plot_verdict enable row level security;
alter table sys011.s2_field_check  enable row level security;
revoke all on sys011.s2_scene, sys011.s2_plot_obs, sys011.s2_plot_verdict, sys011.s2_field_check from anon, authenticated;
grant select on sys011.s2_scene, sys011.s2_plot_obs, sys011.s2_plot_verdict, sys011.s2_field_check to authenticated;
grant insert (plot_id, check_date, seen, note, sat_verdict, sat_state, sat_obs_date, picked_by, created_by) on sys011.s2_field_check to authenticated;
create policy s2_scene_read   on sys011.s2_scene        for select to authenticated using ((select sys011.is_active_user()));
create policy s2_obs_read     on sys011.s2_plot_obs     for select to authenticated using ((select sys011.is_active_user()));
create policy s2_verdict_read on sys011.s2_plot_verdict for select to authenticated using ((select sys011.is_active_user()));
create policy s2_check_read   on sys011.s2_field_check  for select to authenticated using ((select sys011.is_active_user()));
create policy s2_check_insert on sys011.s2_field_check  for insert to authenticated with check ((select sys011.is_active_user()));
