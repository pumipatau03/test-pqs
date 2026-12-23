-- ============================================================================
-- (ลงฐานแล้ว 8 ต.ค. 2569 ผ่าน Supabase MCP — ไฟล์นี้คือบันทึกของ 3 migration:
--  sys011_enrollments_mandee · sys011_cassava_breakdown_and_page · audit_sc_mask_slips_page_and_enrollments)
--
-- A) ใบสมัครโครงการ "มันดีไม่มีด่าง" (มุกดาหารโมเดล) — แบบประเมินความพร้อมเกษตรกรขอรับมอบต้นพันธุ์
--    เขียนได้ทางเดียว: Vercel function api/enroll-submit (service role) · ผลประเมินผ่าน RPC evaluate_enrollment
--    รูปบัตรประชาชน (ฝังลายน้ำแล้ว) เก็บ SharePoint · ตารางเก็บแค่ item id · Audit (SC) ไม่เห็นเลย
-- B) หน้า "ใบชั่ง": สรุปสาขา × มันไร่/มันลาน + รายการแบ่งหน้าที่ DB
--    (เดิมดึงรายแถวทีเดียว API ตัด 1,000 แถว → ยอดทั้งปีผิด) · Audit (SC) เบลอชื่อ/ทะเบียน ค้นได้เฉพาะเลขใบชั่ง
-- ============================================================================

-- ---------- A) ใบสมัคร ----------
create or replace function sys011.thai_id_valid(p text) returns boolean
language sql immutable set search_path = '' as $$
  select p ~ '^[0-9]{13}$'
     and (11 - (select sum(substr(p, i, 1)::int * (14 - i)) from generate_series(1, 12) i) % 11) % 10
         = substr(p, 13, 1)::int;
$$;

create sequence if not exists sys011.enroll_seq;

create table if not exists sys011.enrollments (
  enroll_id        text primary key default ('MD-' || lpad(nextval('sys011.enroll_seq')::text, 4, '0')),
  program          text not null default 'มันดีไม่มีด่าง (มุกดาหารโมเดล)',
  source           text not null check (source in ('เกษตรกรกรอกเอง', 'เจ้าหน้าที่กรอกแทน')),
  staff_email      text,
  -- 1. ข้อมูลเกษตรกร
  full_name        text not null check (length(trim(full_name)) >= 3),
  id_card          text not null check (sys011.thai_id_valid(id_card)),
  age              int check (age between 15 and 120),
  phone            text not null check (phone ~ '^0[0-9]{8,9}$'),
  addr_house_no    text,
  addr_moo         text,
  addr_subdistrict text,
  addr_district    text,
  addr_province    text not null default 'มุกดาหาร',
  home_lat         numeric,
  home_lng         numeric,
  applicant_type   text not null check (applicant_type in ('เกษตรกรทั่วไป', 'ลูกไร่ บ.PQS', 'อกม.')),
  volunteer_moo         text,
  volunteer_subdistrict text,
  -- 2. ข้อมูลแปลงปลูก
  plot_moo         text,
  plot_subdistrict text,
  plot_district    text,
  plot_province    text not null default 'มุกดาหาร',
  plot_area_rai    numeric not null check (plot_area_rai > 0),
  plot_lat         numeric check (plot_lat between 5 and 21),
  plot_lng         numeric check (plot_lng between 97 and 106),
  -- 3. ความพร้อมแปลงและการบริหารจัดการ
  farmer_registered boolean not null,
  plot_readiness   text not null check (plot_readiness in ('รอเก็บเกี่ยวพืช', 'พื้นที่ว่างเปล่า', 'ไถเตรียมดินแล้ว', 'ยังไม่เตรียมดิน')),
  irrigation       text check (irrigation in ('ในเขตชลประทาน', 'นอกเขตชลประทาน')),
  water_sources    text[] not null default '{}' check (water_sources <@ array['น้ำบาดาล', 'บ่อน้ำ', 'น้ำฝน']),
  -- 4. ประเภทและเงื่อนไขโครงการ (แบบที่ 1 ≤ 1 ไร่ · แบบที่ 2 ≤ 10 ไร่)
  plan_type        smallint not null check (plan_type in (1, 2)),
  request_rai      numeric not null check (request_rai > 0 and request_rai <= (case when plan_type = 1 then 1 else 10 end)),
  -- 5. ยืนยัน + ความยินยอม (PDPA) + รูปบัตรประชาชนแทนลายเซ็น
  certify          boolean not null check (certify),
  consent_project  boolean not null check (consent_project),
  consent_media    boolean not null default false,
  consent_version  text not null,
  watermark_text   text not null,
  id_photo_item_id text,
  id_photo_name    text,
  id_photo_size    int,
  id_photo_sha256  text,
  client_ip_hash   text,
  user_agent       text,
  created_at       timestamptz not null default now(),
  -- 6. ผลการประเมิน (คณะผู้ตรวจ)
  status           text not null default 'รอประเมิน' check (status in ('รอประเมิน', 'ผ่าน', 'ไม่ผ่าน', 'ยกเลิก')),
  eval_plan_type   smallint check (eval_plan_type in (1, 2)),
  eval_rai         numeric check (eval_rai > 0),
  eval_stems       int check (eval_stems >= 0),
  eval_fail_reason text,
  eval_volunteer_name text,
  eval_volunteer_date date,
  eval_pqs_name    text,
  eval_pqs_date    date,
  eval_agri_name   text,
  eval_agri_date   date,
  shirt_given      boolean not null default false,
  shirt_code       text,
  evaluated_by     text,
  evaluated_at     timestamptz,
  updated_at       timestamptz
);

create unique index if not exists enrollments_one_active_per_id
  on sys011.enrollments (id_card) where status <> 'ยกเลิก';
create index if not exists enrollments_created_idx on sys011.enrollments (created_at desc);
create index if not exists enrollments_ip_idx on sys011.enrollments (client_ip_hash, created_at);

alter table sys011.enrollments enable row level security;
drop policy if exists sel on sys011.enrollments;
create policy sel on sys011.enrollments for select to authenticated
  using ((select sys011.is_active_user()) and not (select sys011.is_audit_sc()));
-- ไม่มี policy insert/update/delete: ส่งใบสมัครผ่าน API (service role) · ผลประเมินผ่าน RPC ด้านล่าง

revoke all on sys011.enrollments from public, anon, authenticated;
grant select on sys011.enrollments to authenticated;
grant all on sys011.enrollments to service_role;
grant usage, select on sequence sys011.enroll_seq to service_role;

create or replace function sys011.evaluate_enrollment(p_id text, p jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_status text := p->>'status';
  v_plan   smallint := nullif(p->>'eval_plan_type', '')::smallint;
  v_rai    numeric := nullif(p->>'eval_rai', '')::numeric;
  v_max    numeric;
  n int;
begin
  if not sys011.can_write() then
    raise exception 'permission denied: ต้องเป็น Power Admin/Agri/Sourcing' using errcode = '42501';
  end if;
  if v_status is null or v_status not in ('รอประเมิน', 'ผ่าน', 'ไม่ผ่าน', 'ยกเลิก') then
    raise exception 'สถานะไม่ถูกต้อง: %', v_status;
  end if;
  if v_status = 'ผ่าน' then
    if v_plan is null or v_rai is null then
      raise exception 'ผ่าน: ต้องระบุแบบที่และจำนวนไร่';
    end if;
    v_max := (case when v_plan = 1 then 1 else 10 end);  -- วงเล็บกัน plpgsql จับ THEN ของ CASE เป็นของ IF
    if v_rai > v_max then
      raise exception 'จำนวนไร่เกินเงื่อนไขของแบบที่ % (ไม่เกิน % ไร่)', v_plan, v_max;
    end if;
  end if;
  if v_status = 'ไม่ผ่าน' and coalesce(trim(p->>'eval_fail_reason'), '') = '' then
    raise exception 'ไม่ผ่าน: ต้องระบุเหตุผล';
  end if;

  update sys011.enrollments set
    status              = v_status,
    eval_plan_type      = (case when v_status = 'ผ่าน' then v_plan end),
    eval_rai            = (case when v_status = 'ผ่าน' then v_rai end),
    eval_stems          = (case when v_status = 'ผ่าน' then nullif(p->>'eval_stems', '')::int end),
    eval_fail_reason    = (case when v_status = 'ไม่ผ่าน' then nullif(trim(p->>'eval_fail_reason'), '') end),
    eval_volunteer_name = nullif(trim(p->>'eval_volunteer_name'), ''),
    eval_volunteer_date = nullif(p->>'eval_volunteer_date', '')::date,
    eval_pqs_name       = nullif(trim(p->>'eval_pqs_name'), ''),
    eval_pqs_date       = nullif(p->>'eval_pqs_date', '')::date,
    eval_agri_name      = nullif(trim(p->>'eval_agri_name'), ''),
    eval_agri_date      = nullif(p->>'eval_agri_date', '')::date,
    shirt_given         = coalesce((p->>'shirt_given')::boolean, false),
    shirt_code          = nullif(trim(p->>'shirt_code'), ''),
    evaluated_by        = nullif(auth.jwt()->>'email', ''),
    evaluated_at        = now(),
    updated_at          = now()
  where enroll_id = p_id;
  get diagnostics n = row_count;
  if n = 0 then
    raise exception 'ไม่พบใบสมัคร %', p_id;
  end if;
end;
$$;

revoke execute on function sys011.evaluate_enrollment(text, jsonb) from public, anon;
grant execute on function sys011.evaluate_enrollment(text, jsonb) to authenticated;
revoke execute on function sys011.thai_id_valid(text) from anon;

-- ---------- B) หน้าใบชั่ง ----------
-- ประเภท: product_type จาก D365 sync · แถวเก่าที่ไม่มี (นำเข้าก่อนหน้า) ดูป้าย "(ล.xxx)" ในชื่อผู้ขาย
create or replace function sys011.cassava_kind(p_type text, p_seller text) returns text
language sql immutable set search_path = '' as $$
  select coalesce(nullif(p_type, ''), case when p_seller ~ '\(\s*(ล\s*\.|ลาน)' then 'มันลาน' else 'มันไร่' end);
$$;

-- สรุปต่อสาขา × ประเภท (ยอดรวม ไม่มีข้อมูลส่วนบุคคล → ทุก role รวม Audit (SC))
create or replace function sys011.get_cassava_breakdown(p_year integer default null, p_month integer default null)
returns table(plant text, kind text, slips bigint, tons numeric, amount numeric, starch_avg numeric)
language plpgsql stable security definer set search_path = '' set plan_cache_mode = 'force_custom_plan' as $$
begin
  if sys011.my_role() is null then return; end if;
  return query
  select w.plant::text, sys011.cassava_kind(w.product_type, w.seller_name),
         count(*), round(coalesce(sum(w.net_weight_kg), 0) / 1000, 1),
         round(coalesce(sum(w.total_amount_thb), 0)),
         round(avg(nullif(w.starch_pct_avg, 0)), 2)
  from sys022_prd.cassava_weighing w
  where (p_year is null or (
          w.weigh_date >= make_date(p_year, coalesce(p_month, 1), 1)
      and w.weigh_date <  (make_date(p_year, coalesce(p_month, 1), 1)
                           + (case when p_month is null then interval '1 year' else interval '1 month' end))::date))
  group by 1, 2;
end $$;

-- รายการ: กรอง/เรียง/แบ่งหน้า (คืนยอดรวมของชุดที่กรองในทุกแถว)
create or replace function sys011.get_cassava_slips_page(
  p_plant text default null, p_kind text default null, p_year integer default null, p_month integer default null,
  p_q text default null, p_sort text default 'date', p_desc boolean default true,
  p_offset integer default 0, p_limit integer default 50)
returns table(weigh_date date, plant text, kind text, seller_name text, license_plate text, weigh_ticket_no text,
              net_weight_kg numeric, starch_pct_avg numeric, total_amount_thb numeric,
              total_count bigint, total_kg numeric)
language plpgsql stable security definer set search_path = '' set plan_cache_mode = 'force_custom_plan' as $$
declare
  v_q  text := nullif(trim(coalesce(p_q, '')), '');
  v_sc boolean;
begin
  if sys011.my_role() is null then return; end if;
  v_sc := sys011.is_audit_sc();
  return query
  with f as (
    select w.weigh_date, w.plant::text as plant, sys011.cassava_kind(w.product_type, w.seller_name) as kind,
           w.seller_name, w.license_plate, w.weigh_ticket_no, w.net_weight_kg, w.starch_pct_avg, w.total_amount_thb
    from sys022_prd.cassava_weighing w
    where (p_plant is null or p_plant = '' or w.plant::text = p_plant)
      and (p_year is null or (
            w.weigh_date >= make_date(p_year, coalesce(p_month, 1), 1)
        and w.weigh_date <  (make_date(p_year, coalesce(p_month, 1), 1)
                             + (case when p_month is null then interval '1 year' else interval '1 month' end))::date))
      and (v_q is null
           or w.weigh_ticket_no ilike '%' || v_q || '%'
           or (not v_sc and (w.seller_name ilike '%' || v_q || '%' or w.license_plate ilike '%' || v_q || '%')))
  )
  select f.weigh_date, f.plant, f.kind,
         (case when v_sc then sys011.pdpa_mask_name(f.seller_name) else f.seller_name end),
         (case when v_sc then sys011.pdpa_mask_all(f.license_plate) else f.license_plate end),
         f.weigh_ticket_no, f.net_weight_kg, f.starch_pct_avg, f.total_amount_thb,
         count(*) over (), coalesce(sum(f.net_weight_kg) over (), 0)
  from f
  where p_kind is null or p_kind = '' or f.kind = p_kind
  order by
    (case when p_sort = 'net' and p_desc then f.net_weight_kg end) desc nulls last,
    (case when p_sort = 'net' and not p_desc then f.net_weight_kg end) asc nulls last,
    (case when p_sort = 'starch' and p_desc then f.starch_pct_avg end) desc nulls last,
    (case when p_sort = 'starch' and not p_desc then f.starch_pct_avg end) asc nulls last,
    (case when p_sort = 'seller' and p_desc then f.seller_name end) desc nulls last,
    (case when p_sort = 'seller' and not p_desc then f.seller_name end) asc nulls last,
    (case when p_desc then f.weigh_date end) desc nulls last,
    (case when not p_desc then f.weigh_date end) asc nulls last,
    f.weigh_ticket_no desc
  offset greatest(coalesce(p_offset, 0), 0)
  limit least(greatest(coalesce(p_limit, 50), 1), 200);
end $$;

revoke execute on function sys011.get_cassava_breakdown(integer, integer) from public, anon;
revoke execute on function sys011.get_cassava_slips_page(text, text, integer, integer, text, text, boolean, integer, integer) from public, anon;
grant execute on function sys011.get_cassava_breakdown(integer, integer) to authenticated;
grant execute on function sys011.get_cassava_slips_page(text, text, integer, integer, text, text, boolean, integer, integer) to authenticated;
