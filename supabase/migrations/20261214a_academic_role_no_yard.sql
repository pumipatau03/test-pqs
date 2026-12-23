-- SYS-011 ระบบข้อมูลเกษตรกร · Role ใหม่ "Academic" สำหรับอาจารย์/นักวิจัยภายนอก (คุณตั้ม 14 ธ.ค. 69:
--   "เอาข้อมูลลานออกทั้งหมดไม่ให้อาจารย์เห็นเหลือไว้แค่ไร่")
--
-- Academic = ทุกข้อจำกัดของ "Audit (SC)" (อ่านอย่างเดียว · เบลอข้อมูลส่วนบุคคลที่ DB · ไม่มี KPI · ไม่เห็นใบสมัคร/ไฟล์แนบ)
--            + ไม่ได้ข้อมูลลาน / มันลาน / ใบชั่งเลย (view *_sc ฝั่งลาน/ใบชั่ง ว่าง · RPC ลาน/ใบชั่งคืนค่าว่าง)
-- ข้อมูลมันไร่ (เกษตรกร แปลง รอบปลูก กิจกรรม ผลผลิตที่บันทึกในรอบปลูก ดาวเทียม) ยังเห็นแบบเบลอเหมือน Audit (SC)
-- ไม่กระทบ Role อื่น: Audit (SC) 5 คนที่เหลือเห็นเหมือนเดิมทุกอย่าง
--
-- วิธีทำ: เก็บนิยามเดิมของ view/ฟังก์ชันที่จะแก้ลง sys011_private.bak_20261214_academic ก่อน แล้วแทรกเงื่อนไข
--         is_academic() ลงในนิยามจริงบนฐาน (ไม่คัดลอกโค้ดเก่าจากไฟล์ — ฐานมีเวอร์ชันใหม่กว่าไฟล์ migration บางตัว)
-- ย้อนกลับ: supabase/rollback/20261214a_academic_role_no_yard_ROLLBACK.sql (รันนิยามจากตารางสำรองกลับ)

begin;

-- 0) ตารางสำรองนิยามเดิม (ไม่เปิดให้ API อ่าน)
create table if not exists sys011_private.bak_20261214_academic (
  kind text not null,           -- 'function' | 'view' | 'constraint'
  name text not null,           -- ชื่อเต็ม เช่น sys011.get_cassava_breakdown(integer, integer, integer)
  def  text not null,           -- คำสั่ง SQL ที่สร้างกลับได้ทันที
  saved_at timestamptz not null default now(),
  primary key (kind, name)
);
alter table sys011_private.bak_20261214_academic enable row level security;
revoke all on sys011_private.bak_20261214_academic from public, anon, authenticated;

-- 1) ชื่อ Role ใหม่ในตารางผู้ใช้
insert into sys011_private.bak_20261214_academic (kind, name, def)
select 'constraint', 'sys011.users.users_role_check',
       'alter table sys011.users drop constraint if exists users_role_check; alter table sys011.users add constraint users_role_check ' || pg_get_constraintdef(oid) || ';'
from pg_constraint where conrelid = 'sys011.users'::regclass and conname = 'users_role_check'
on conflict (kind, name) do nothing;

alter table sys011.users drop constraint if exists users_role_check;
alter table sys011.users add constraint users_role_check
  check (role = any (array['Power Admin', 'Agri', 'Sourcing', 'Audit', 'Audit (SC)', 'Academic']));

-- 2) ตัวเช็ก Role
create or replace function sys011.is_academic()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from sys011.users
                 where id = (select auth.uid()) and status = 'approved' and active
                   and role = 'Academic');
$$;
revoke all on function sys011.is_academic() from public, anon;
grant execute on function sys011.is_academic() to authenticated, service_role;

-- is_audit_sc() = "role ที่ข้อมูลส่วนบุคคลต้องเบลอ" → รวม Academic ด้วย
-- ผล: RLS ตารางจริง (farmers, plots, yards, weight_slips, ...) ปิดให้ Academic เหมือน SC · RPC ที่เบลอให้ SC ก็เบลอให้ Academic
insert into sys011_private.bak_20261214_academic (kind, name, def)
select 'function', p.oid::regprocedure::text, pg_get_functiondef(p.oid)
from pg_proc p where p.oid = 'sys011.is_audit_sc()'::regprocedure
on conflict (kind, name) do nothing;

create or replace function sys011.is_audit_sc()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from sys011.users
                 where id = (select auth.uid()) and status = 'approved' and active
                   and role in ('Audit (SC)', 'Academic'));
$$;

-- 3) view ฝั่งลาน/ใบชั่งที่ SC อ่านแบบเบลอ → Academic ได้ 0 แถว
--    (view ฝั่งมันไร่ farmers_sc / plots_sc / plot_history_sc / activities_sc ไม่แตะ)
do $$
declare
  v text;
  old_def text;
  new_def text;
  needle constant text := '( SELECT sys011.is_active_user() AS is_active_user)';
begin
  foreach v in array array['yards_sc', 'weight_slips_sc', 'cassava_yard_map_sc', 'cassava_seller_map_sc'] loop
    old_def := pg_get_viewdef(format('sys011_private.%I', v)::regclass);
    insert into sys011_private.bak_20261214_academic (kind, name, def)
    values ('view', 'sys011_private.' || v,
            format('create or replace view sys011_private.%I as %s', v, rtrim(old_def, E'; \n')))
    on conflict (kind, name) do nothing;

    if position(needle in old_def) = 0 then
      raise exception 'view sys011_private.% ไม่มีเงื่อนไข is_active_user แบบที่คาดไว้ — หยุดไม่แก้', v;
    end if;
    new_def := replace(rtrim(old_def, E'; \n'), needle,
                       '(( SELECT sys011.is_active_user() AS is_active_user) AND (NOT ( SELECT sys011.is_academic() AS is_academic)))');
    execute format('create or replace view sys011_private.%I as %s', v, new_def);
  end loop;
end $$;

-- 4) RPC ลาน/ใบชั่ง (plpgsql คืนตาราง) → Academic ได้ค่าว่าง
--    แทรก "if (select sys011.is_academic()) then return; end if;" เป็นคำสั่งแรกหลัง begin
do $$
declare
  f record;
  old_def text;
  new_def text;
  names constant text[] := array[
    'export_cassava_slips', 'export_seller_farmer_map',
    'get_cassava_breakdown', 'get_cassava_lan_monthly', 'get_cassava_lan_monthly2', 'get_cassava_lan_slips',
    'get_cassava_origin', 'get_cassava_slips_page', 'get_cassava_weighing', 'get_cassava_weighing_for_farmer',
    'get_cassava_weighing_monthly', 'get_cassava_weighing_summary',
    'get_d365_sync_status', 'get_d365_trace_summary', 'get_vendor_match_done', 'get_vendor_match_queue',
    'get_yard_badge_stats', 'get_yard_cassava_slips', 'get_yard_d365_status', 'get_yard_delivery_stats',
    'get_yard_export_d365', 'get_yard_export_tons', 'get_yard_sellers', 'get_yard_slips_detail',
    'search_cassava_sellers'];
  n int := 0;
begin
  for f in
    select p.oid, p.proname, p.oid::regprocedure::text sig, l.lanname, p.proretset
    from pg_proc p join pg_namespace s on s.oid = p.pronamespace join pg_language l on l.oid = p.prolang
    where s.nspname = 'sys011' and p.proname = any (names)
  loop
    if f.lanname <> 'plpgsql' or not f.proretset then
      raise exception '% ไม่ใช่ plpgsql แบบคืนตาราง (% / %) — หยุดไม่แก้', f.sig, f.lanname, f.proretset;
    end if;
    old_def := pg_get_functiondef(f.oid);
    insert into sys011_private.bak_20261214_academic (kind, name, def) values ('function', f.sig, old_def)
    on conflict (kind, name) do nothing;
    if old_def ~* 'is_academic' then
      continue; -- รันซ้ำ: แก้ไปแล้ว
    end if;
    -- คำว่า begin แรกหลังเปิด $function$ = ต้นตัวฟังก์ชัน (หลัง declare)
    new_def := regexp_replace(old_def, '(\$function\$.*?\mbegin\M)',
                              E'\\1\n  if (select sys011.is_academic()) then return; end if; -- Academic: ไม่มีข้อมูลลาน/ใบชั่ง (14 ธ.ค. 69)', 'i');
    if new_def = old_def then
      raise exception 'แทรกตัวกั้นใน % ไม่ได้ — หยุดไม่แก้', f.sig;
    end if;
    execute new_def;
    n := n + 1;
  end loop;
  -- ตรวจ: ทุกชื่อในรายการต้องมีจริง และทุกตัวต้องมีตัวกั้นแล้ว
  if (select count(distinct p.proname) from pg_proc p join pg_namespace s on s.oid = p.pronamespace
      where s.nspname = 'sys011' and p.proname = any (names)) <> array_length(names, 1) then
    raise exception 'ฟังก์ชันในรายการหายไปบางตัว — หยุดไม่แก้';
  end if;
  if exists (select 1 from pg_proc p join pg_namespace s on s.oid = p.pronamespace
             where s.nspname = 'sys011' and p.proname = any (names) and pg_get_functiondef(p.oid) !~* 'is_academic') then
    raise exception 'ยังมีฟังก์ชันที่ไม่มีตัวกั้น Academic — หยุด';
  end if;
  raise notice 'แทรกตัวกั้น Academic แล้ว % ฟังก์ชัน', n;
end $$;

-- 5) RPC แบบ sql ที่อ่านใบชั่ง → เติมเงื่อนไขในตัวกรองสิทธิ์เดิม
do $$
declare
  old_def text;
  new_def text;
begin
  -- จัดอันดับ: ทุกส่วน (เกษตรกร/ลาน/จังหวัด) มาจาก CTE w ที่กรอง guard.r is not null
  old_def := pg_get_functiondef('sys011.get_cassava_rankings(integer)'::regprocedure);
  insert into sys011_private.bak_20261214_academic (kind, name, def)
  values ('function', 'sys011.get_cassava_rankings(integer)', old_def) on conflict (kind, name) do nothing;
  if old_def !~* 'is_academic' then
    new_def := regexp_replace(old_def, 'where guard\.r is not null', 'where guard.r is not null and not (select sys011.is_academic())');
    if new_def = old_def then raise exception 'แก้ get_cassava_rankings ไม่ได้ — หยุด'; end if;
    execute new_def;
  end if;

  -- ใบชั่งของเกษตรกร
  old_def := pg_get_functiondef('sys011.get_farmer_cassava(text)'::regprocedure);
  insert into sys011_private.bak_20261214_academic (kind, name, def)
  values ('function', 'sys011.get_farmer_cassava(text)', old_def) on conflict (kind, name) do nothing;
  if old_def !~* 'is_academic' then
    new_def := regexp_replace(old_def, 'where sys011\.my_role\(\) is not null', 'where sys011.my_role() is not null and not (select sys011.is_academic())');
    if new_def = old_def then raise exception 'แก้ get_farmer_cassava ไม่ได้ — หยุด'; end if;
    execute new_def;
  end if;

  -- KPI: Academic ขอสิทธิ์ KPI ไม่ได้ (KPI ไม่เบลอ และมีข้อมูลลานเต็ม)
  old_def := pg_get_functiondef('sys011.kpi_access_request(text, text)'::regprocedure);
  insert into sys011_private.bak_20261214_academic (kind, name, def)
  values ('function', 'sys011.kpi_access_request(text,text)', old_def) on conflict (kind, name) do nothing;
  if old_def !~* 'Academic' then
    new_def := replace(old_def, $q$if v_role = 'Audit (SC)' then$q$, $q$if v_role in ('Audit (SC)', 'Academic') then$q$);
    if new_def = old_def then raise exception 'แก้ kpi_access_request ไม่ได้ — หยุด'; end if;
    execute new_def;
  end if;

  old_def := pg_get_functiondef('sys011.kpi_access_status()'::regprocedure);
  insert into sys011_private.bak_20261214_academic (kind, name, def)
  values ('function', 'sys011.kpi_access_status()', old_def) on conflict (kind, name) do nothing;
  if old_def !~* 'Academic' then
    new_def := replace(old_def, $q$'blocked', v_role = 'Audit (SC)'$q$, $q$'blocked', v_role in ('Audit (SC)', 'Academic')$q$);
    if new_def = old_def then raise exception 'แก้ kpi_access_status ไม่ได้ — หยุด'; end if;
    execute new_def;
  end if;
end $$;

-- 6) ย้ายอาจารย์ Simon Wang จาก Audit (SC) → Academic (บัญชี Google gmail ที่อนุมัติแล้ว)
do $$
declare n int;
begin
  update sys011.users
     set role = 'Academic', modified_date = now()
   where full_name = 'Simon Wang' and role = 'Audit (SC)' and email like 'usus%@gmail.com';
  get diagnostics n = row_count;
  if n <> 1 and not exists (select 1 from sys011.users where full_name = 'Simon Wang' and role = 'Academic') then
    raise exception 'ย้ายอาจารย์ไม่ได้ (เจอ % แถว)', n;
  end if;
end $$;

commit;
