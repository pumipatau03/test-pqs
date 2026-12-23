-- ============================================================================
-- (ลงฐานแล้ว 8 ต.ค. 2569 ผ่าน Supabase MCP — migration kpi_access_requests_two_step)
-- ขอสิทธิ์ดู KPI Dashboard จาก farmerinfo — อนุมัติ 2 ขั้นตามลำดับ
--   ขั้น 1: Power Admin ของ farmerinfo (หัวหน้าฝั่งลาน)  → ตั้งค่า › คำขอสิทธิ์ KPI
--   ขั้น 2: ADMIN / POWER_ADMIN ของ KPI                  → KPI › จัดการผู้ใช้งาน
--   อนุมัติครบ = สร้าง/อัปเกรด sys022_prd.users เป็น VIEWER (ดูอย่างเดียว · ค่าเริ่มต้น)
-- ตารางอยู่ฝั่ง KPI (sys022_prd) · ไม่เปิดให้ API อ่าน/เขียนตรง — ผ่าน RPC ที่ตรวจสิทธิ์เท่านั้น
-- Audit (SC) ขอไม่ได้ (KPI แสดงข้อมูลผู้ขายเต็ม ไม่ผ่านการเบลอ PDPA)
-- อนุมัติคำขอของตัวเองไม่ได้ทั้งสองขั้น
-- ============================================================================

create table if not exists sys022_prd.kpi_access_requests (
  request_id     uuid primary key default gen_random_uuid(),
  email          text not null,
  full_name      text,
  source_app     text not null default 'farmerinfo',
  source_role    text,
  requested_view text,
  reason         text not null,
  status         text not null default 'pending_lead'
                 check (status in ('pending_lead', 'pending_kpi', 'approved', 'rejected', 'cancelled')),
  lead_by        text,
  lead_at        timestamptz,
  lead_note      text,
  kpi_by         text,
  kpi_at         timestamptz,
  kpi_note       text,
  granted_role   sys022_prd.user_role,
  granted_plant  sys022_prd.plant_code,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
-- คำขอที่ยังเปิดอยู่ได้ทีละ 1 ต่อคน
create unique index if not exists kpi_access_requests_one_open
  on sys022_prd.kpi_access_requests (email) where status in ('pending_lead', 'pending_kpi');
create index if not exists kpi_access_requests_status_idx
  on sys022_prd.kpi_access_requests (status, created_at desc);

alter table sys022_prd.kpi_access_requests enable row level security;
revoke all on sys022_prd.kpi_access_requests from public, anon, authenticated;
grant all on sys022_prd.kpi_access_requests to service_role;

-- ---------------------------------------------------------------------------
-- ฝั่ง farmerinfo (sys011)
-- ---------------------------------------------------------------------------

-- สถานะสิทธิ์ KPI ของคนที่ล็อกอิน + คำขอล่าสุด
create or replace function sys011.kpi_access_status()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_email text; v_role text; v_kpi_role text; v_req jsonb;
begin
  select lower(u.email), u.role into v_email, v_role
  from sys011.users u where u.id = auth.uid() and u.status = 'approved' and u.active limit 1;
  if v_email is null then raise exception 'permission denied' using errcode = '42501'; end if;

  select k.role::text into v_kpi_role
  from sys022_prd.users k where lower(k.email) = v_email and k.active limit 1;

  select to_jsonb(r) into v_req from (
    select q.request_id, q.status, q.reason, q.created_at, q.lead_by, q.lead_at, q.lead_note,
           q.kpi_by, q.kpi_at, q.kpi_note, q.granted_role
    from sys022_prd.kpi_access_requests q where q.email = v_email
    order by q.created_at desc limit 1) r;

  return jsonb_build_object(
    'blocked', v_role = 'Audit (SC)',
    'has_access', v_kpi_role is not null and v_kpi_role <> 'EXTERNAL_VIEWER',
    'kpi_role', v_kpi_role,
    'request', v_req);
end $$;

-- ส่งคำขอ (เข้าคิวขั้น 1)
create or replace function sys011.kpi_access_request(p_reason text, p_view text default 'plant_compare')
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_email text; v_name text; v_role text; v_reason text := trim(coalesce(p_reason, '')); v_id uuid;
begin
  select lower(u.email), u.full_name, u.role into v_email, v_name, v_role
  from sys011.users u where u.id = auth.uid() and u.status = 'approved' and u.active limit 1;
  if v_email is null then raise exception 'permission denied' using errcode = '42501'; end if;
  if v_role = 'Audit (SC)' then
    raise exception 'บัญชี Audit (SC) ขอสิทธิ์ KPI ไม่ได้ (KPI แสดงข้อมูลส่วนบุคคลเต็ม)' using errcode = '42501';
  end if;
  if exists (select 1 from sys022_prd.users k
             where lower(k.email) = v_email and k.active and k.role <> 'EXTERNAL_VIEWER') then
    raise exception 'คุณมีสิทธิ์ดู KPI อยู่แล้ว';
  end if;
  if char_length(v_reason) < 5 then raise exception 'กรุณาระบุเหตุผลที่ต้องการดู KPI'; end if;
  if exists (select 1 from sys022_prd.kpi_access_requests q
             where q.email = v_email and q.status in ('pending_lead', 'pending_kpi')) then
    raise exception 'มีคำขอที่รออนุมัติอยู่แล้ว';
  end if;

  insert into sys022_prd.kpi_access_requests (email, full_name, source_role, requested_view, reason)
  values (v_email, v_name, v_role, left(nullif(trim(coalesce(p_view, '')), ''), 60), left(v_reason, 500))
  returning request_id into v_id;
  return v_id;
end $$;

-- ยกเลิกคำขอของตัวเองที่ยังรออยู่
create or replace function sys011.kpi_access_cancel()
returns void language plpgsql security definer set search_path = '' as $$
declare v_email text; n int;
begin
  select lower(u.email) into v_email
  from sys011.users u where u.id = auth.uid() and u.status = 'approved' and u.active limit 1;
  if v_email is null then raise exception 'permission denied' using errcode = '42501'; end if;
  update sys022_prd.kpi_access_requests set status = 'cancelled', updated_at = now()
  where email = v_email and status in ('pending_lead', 'pending_kpi');
  get diagnostics n = row_count;
  if n = 0 then raise exception 'ไม่มีคำขอที่รออนุมัติ'; end if;
end $$;

-- ขั้น 1: รายการสำหรับ Power Admin (รออนุมัติ + ประวัติ 90 วัน)
create or replace function sys011.kpi_access_requests_lead()
returns table(request_id uuid, email text, full_name text, source_role text, requested_view text, reason text,
              status text, created_at timestamptz, lead_by text, lead_at timestamptz, lead_note text,
              kpi_by text, kpi_at timestamptz, kpi_note text, granted_role text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if coalesce(sys011.my_role(), '') <> 'Power Admin' then
    raise exception 'permission denied: เฉพาะ Power Admin' using errcode = '42501';
  end if;
  return query
  select q.request_id, q.email, q.full_name, q.source_role, q.requested_view, q.reason, q.status, q.created_at,
         q.lead_by, q.lead_at, q.lead_note, q.kpi_by, q.kpi_at, q.kpi_note, q.granted_role::text
  from sys022_prd.kpi_access_requests q
  where q.source_app = 'farmerinfo' and (q.status = 'pending_lead' or q.created_at > now() - interval '90 days')
  order by (q.status = 'pending_lead') desc, q.created_at desc
  limit 200;
end $$;

-- จำนวนรออนุมัติขั้น 1 (แถบเตือน Power Admin · คนอื่นได้ 0)
create or replace function sys011.kpi_access_pending_count()
returns int language sql stable security definer set search_path = '' as $$
  select case when coalesce(sys011.my_role(), '') = 'Power Admin'
    then (select count(*)::int from sys022_prd.kpi_access_requests q
          where q.source_app = 'farmerinfo' and q.status = 'pending_lead')
    else 0 end
$$;

-- ขั้น 1: อนุมัติ → ส่งต่อ Admin KPI · ปฏิเสธ → จบ (ต้องมีเหตุผล)
create or replace function sys011.kpi_access_lead_decide(p_id uuid, p_approve boolean, p_note text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare v_me text; v_req record; v_note text := nullif(trim(coalesce(p_note, '')), '');
begin
  if coalesce(sys011.my_role(), '') <> 'Power Admin' then
    raise exception 'permission denied: เฉพาะ Power Admin' using errcode = '42501';
  end if;
  select lower(u.email) into v_me from sys011.users u where u.id = auth.uid() limit 1;
  select q.* into v_req from sys022_prd.kpi_access_requests q where q.request_id = p_id for update;
  if not found or v_req.status <> 'pending_lead' then raise exception 'คำขอนี้ไม่ได้รออนุมัติขั้นที่ 1 แล้ว'; end if;
  if v_req.email = v_me then raise exception 'อนุมัติคำขอของตัวเองไม่ได้ — ให้ Power Admin คนอื่นอนุมัติ'; end if;
  if not p_approve and v_note is null then raise exception 'กรุณาระบุเหตุผลที่ไม่อนุมัติ'; end if;

  update sys022_prd.kpi_access_requests
  set status = (case when p_approve then 'pending_kpi' else 'rejected' end),
      lead_by = v_me, lead_at = now(), lead_note = left(v_note, 500), updated_at = now()
  where request_id = p_id;
end $$;

revoke execute on function sys011.kpi_access_status() from public, anon;
revoke execute on function sys011.kpi_access_request(text, text) from public, anon;
revoke execute on function sys011.kpi_access_cancel() from public, anon;
revoke execute on function sys011.kpi_access_requests_lead() from public, anon;
revoke execute on function sys011.kpi_access_pending_count() from public, anon;
revoke execute on function sys011.kpi_access_lead_decide(uuid, boolean, text) from public, anon;
grant execute on function sys011.kpi_access_status() to authenticated;
grant execute on function sys011.kpi_access_request(text, text) to authenticated;
grant execute on function sys011.kpi_access_cancel() to authenticated;
grant execute on function sys011.kpi_access_requests_lead() to authenticated;
grant execute on function sys011.kpi_access_pending_count() to authenticated;
grant execute on function sys011.kpi_access_lead_decide(uuid, boolean, text) to authenticated;

-- ---------------------------------------------------------------------------
-- ฝั่ง KPI (sys022_prd) — ขั้น 2
-- ---------------------------------------------------------------------------

create or replace function sys022_prd.kpi_access_requests_admin()
returns table(request_id uuid, email text, full_name text, source_app text, source_role text, requested_view text,
              reason text, status text, created_at timestamptz, lead_by text, lead_at timestamptz, lead_note text,
              kpi_by text, kpi_at timestamptz, kpi_note text, granted_role text, granted_plant text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not sys022_prd.is_admin() then raise exception 'permission denied: ADMIN only' using errcode = '42501'; end if;
  return query
  select q.request_id, q.email, q.full_name, q.source_app, q.source_role, q.requested_view, q.reason, q.status,
         q.created_at, q.lead_by, q.lead_at, q.lead_note, q.kpi_by, q.kpi_at, q.kpi_note,
         q.granted_role::text, q.granted_plant::text
  from sys022_prd.kpi_access_requests q
  where q.status = 'pending_kpi' or (q.status in ('approved', 'rejected') and q.updated_at > now() - interval '90 days')
  order by (q.status = 'pending_kpi') desc, q.updated_at desc
  limit 200;
end $$;

-- ขั้น 2: อนุมัติ = สร้าง/อัปเกรดผู้ใช้ KPI (ห้ามให้ ADMIN/POWER_ADMIN ผ่านคำขอ — ตั้งเองในตารางผู้ใช้)
create or replace function sys022_prd.kpi_access_request_decide(
  p_id uuid, p_approve boolean, p_note text default null,
  p_role sys022_prd.user_role default 'VIEWER', p_plant sys022_prd.plant_code default 'ALL')
returns void language plpgsql security definer set search_path = '' as $$
declare v_me text := lower(coalesce(auth.jwt() ->> 'email', '')); v_req record; v_user record;
        v_note text := nullif(trim(coalesce(p_note, '')), '');
begin
  if not sys022_prd.is_admin() then raise exception 'permission denied: ADMIN only' using errcode = '42501'; end if;
  select q.* into v_req from sys022_prd.kpi_access_requests q where q.request_id = p_id for update;
  if not found or v_req.status <> 'pending_kpi' then raise exception 'คำขอนี้ไม่ได้รออนุมัติขั้นที่ 2 แล้ว'; end if;
  if v_req.email = v_me then raise exception 'อนุมัติคำขอของตัวเองไม่ได้'; end if;

  if not p_approve then
    if v_note is null then raise exception 'กรุณาระบุเหตุผลที่ไม่อนุมัติ'; end if;
    update sys022_prd.kpi_access_requests
    set status = 'rejected', kpi_by = v_me, kpi_at = now(), kpi_note = left(v_note, 500), updated_at = now()
    where request_id = p_id;
    return;
  end if;

  if p_role in ('POWER_ADMIN', 'ADMIN', 'EXTERNAL_VIEWER') then
    raise exception 'ให้สิทธิ์ % ผ่านคำขอไม่ได้ — ตั้งเองในตารางผู้ใช้', p_role;
  end if;

  select u.* into v_user from sys022_prd.users u where lower(u.email) = v_req.email limit 1;
  if not found then
    insert into sys022_prd.users (email, display_name, role, plant, active, notes, created_by)
    values (v_req.email, v_req.full_name, p_role, p_plant, true,
            'อนุมัติจากคำขอ ' || v_req.source_app || ' ' || v_req.request_id, v_me);
  elsif v_user.role = 'EXTERNAL_VIEWER' or not v_user.active then
    update sys022_prd.users
    set role = p_role, plant = p_plant, active = true,
        display_name = coalesce(display_name, v_req.full_name),
        notes = concat_ws(' · ', nullif(notes, ''), 'อนุมัติจากคำขอ ' || v_req.source_app || ' ' || v_req.request_id)
    where email = v_user.email;
  end if; -- มีสิทธิ์อยู่แล้ว → ไม่แตะ role เดิม

  update sys022_prd.kpi_access_requests
  set status = 'approved', kpi_by = v_me, kpi_at = now(), kpi_note = left(v_note, 500),
      granted_role = p_role, granted_plant = p_plant, updated_at = now()
  where request_id = p_id;
end $$;

revoke execute on function sys022_prd.kpi_access_requests_admin() from public, anon;
revoke execute on function sys022_prd.kpi_access_request_decide(uuid, boolean, text, sys022_prd.user_role, sys022_prd.plant_code) from public, anon;
grant execute on function sys022_prd.kpi_access_requests_admin() to authenticated;
grant execute on function sys022_prd.kpi_access_request_decide(uuid, boolean, text, sys022_prd.user_role, sys022_prd.plant_code) to authenticated;
