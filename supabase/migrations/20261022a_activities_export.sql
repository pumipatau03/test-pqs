-- ============================================================================
-- (ลงฐานแล้ว 22 ต.ค. 2569 ผ่าน Supabase MCP — migration sys011_activities_export)
-- Export กิจกรรมในแปลง (หน้า กิจกรรม) — แถวละ 1 กิจกรรม + ชีตรอบปลูก · ทุก role ที่อนุมัติ รวม Audit (SC)
-- ที่มา: Prof. Simon Wang (ม.เกษตรศาสตร์) วิเคราะห์ practice → yield · ใช้รหัสแทนชื่อ
--
-- Audit (SC): worker / notes = null (อาจเป็นชื่อคน/ข้อความอิสระ) · ไม่มีชื่อ/เบอร์/ที่อยู่บ้านทุกกรณี
-- แปลงไม่ทราบผู้ถือครอง (owner_known=false หรือ F-041 รหัสหลอก) → farmer_code ว่าง
-- ปี พ.ศ. ที่หลุดในช่องวันที่ (> 2400) → ลบ 543 ปี
-- details (jsonb) แยกคอลัมน์ตาม ACT_DETAIL_TEMPLATES (src/lib/activityTemplates.ts)
--   key ที่ใช้ร่วมหลายประเภท (method/chem_name/rate_cc_rai/severity/area_pct) แยกตาม activity_type → fert_/weed_/spray_/pest_/disease_/water_
--   key ที่ไม่อยู่ใน template ของประเภทนั้น → details_other (json) กันข้อมูลหาย
-- ทีละ ≤1000 แถว (PostgREST max-rows) ไล่ด้วย keyset activity_id / cycle_id
-- ============================================================================

-- ข้อความตัวเลขใน details ("200", "1,500") → numeric · ไม่ใช่ตัวเลข → null
create or replace function sys011._export_num(p text)
returns numeric language sql immutable parallel safe set search_path = '' as $$
  select case when regexp_replace(p, '[,\s]', '', 'g') ~ '^-?[0-9]+(\.[0-9]+)?$'
              then regexp_replace(p, '[,\s]', '', 'g')::numeric end
$$;

-- details อาจถูกเก็บเป็น json string ซ้อน (detailPairs ฝั่งเว็บรองรับ) → object · แปลงไม่ได้ → '{}'
create or replace function sys011._export_obj(p jsonb)
returns jsonb language plpgsql immutable set search_path = '' as $$
begin
  if p is null then return '{}'::jsonb; end if;
  if jsonb_typeof(p) = 'object' then return p; end if;
  if jsonb_typeof(p) = 'string' then
    p := (p #>> '{}')::jsonb;
    if jsonb_typeof(p) = 'object' then return p; end if;
  end if;
  return '{}'::jsonb;
exception when others then return '{}'::jsonb;
end $$;

-- ปี พ.ศ. ที่หลุดในช่อง ค.ศ. → ค.ศ.
create or replace function sys011._export_ce(d date)
returns date language sql immutable parallel safe set search_path = '' as $$
  select case when extract(year from d) > 2400 then (d - interval '543 years')::date else d end
$$;

revoke execute on function sys011._export_num(text) from public, anon;
revoke execute on function sys011._export_obj(jsonb) from public, anon;
revoke execute on function sys011._export_ce(date) from public, anon;

create or replace function sys011.export_activities(p_after text default '', p_limit integer default 1000)
returns table(
  activity_id text, activity_date date, activity_type text, plot_code text, cycle_id text, farmer_code text, crop text,
  amount numeric, unit text, cost numeric, worker text, notes text, n_attachments integer,
  plow_method text,
  variety text, plant_source text, stems_rai numeric, plant_gap_cm numeric, row_gap_cm numeric,
  germ_pct numeric,
  refill_plants numeric, damage_pct numeric,
  fert_formula text, fert_rate_kg_rai numeric, fert_method text, fert_round numeric,
  weed_method text, weed_chem_name text, weed_rate_cc_rai numeric,
  spray_chem_name text, spray_rate_cc_rai numeric, spray_target text, spray_water_l numeric,
  pest_name text, pest_severity text, pest_area_pct numeric,
  disease_name text, disease_severity text, disease_area_pct numeric,
  water_method text, water_duration_min numeric,
  yield_ton numeric, starch_pct numeric, harvest_method text,
  details_other text)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare v_sc boolean;
begin
  if not sys011.is_active_user() then raise exception 'permission denied' using errcode = '42501'; end if;
  v_sc := sys011.is_audit_sc();

  return query
  with a as (
    select x.*, sys011._export_obj(x.details) d
    from sys011.activities x
    where x.activity_id > coalesce(p_after, '')
    order by x.activity_id
    limit least(greatest(coalesce(p_limit, 1000), 1), 1000)
  )
  select a.activity_id, sys011._export_ce(a.activity_date), a.activity_type, coalesce(a.plot_id, c.plot_id), a.cycle_id,
    case when p.farmer_id = 'F-041' or p.owner_known is false then null else p.farmer_id end,
    coalesce(c.plant_type, p.plant_type),
    a.amount, a.unit, a.cost,
    case when v_sc then null else a.worker end,
    case when v_sc then null else a.notes end,
    (select count(*)::int from sys011.attachments t
      where t.entity_type = 'activity' and t.entity_id = a.activity_id and t.deleted_at is null),
    a.d->>'plow_method',
    a.d->>'variety', a.d->>'source', sys011._export_num(a.d->>'stems_rai'),
    sys011._export_num(a.d->>'plant_gap_cm'), sys011._export_num(a.d->>'row_gap_cm'),
    sys011._export_num(a.d->>'germ_pct'),
    sys011._export_num(a.d->>'refill_plants'), sys011._export_num(a.d->>'damage_pct'),
    a.d->>'formula', sys011._export_num(a.d->>'rate_kg_rai'),
    case when a.activity_type = 'ใส่ปุ๋ย' then a.d->>'method' end, sys011._export_num(a.d->>'round'),
    case when a.activity_type = 'กำจัดวัชพืช' then a.d->>'method' end,
    case when a.activity_type = 'กำจัดวัชพืช' then a.d->>'chem_name' end,
    case when a.activity_type = 'กำจัดวัชพืช' then sys011._export_num(a.d->>'rate_cc_rai') end,
    case when a.activity_type = 'พ่นยา' then a.d->>'chem_name' end,
    case when a.activity_type = 'พ่นยา' then sys011._export_num(a.d->>'rate_cc_rai') end,
    a.d->>'target', sys011._export_num(a.d->>'water_l'),
    a.d->>'pest_name',
    case when a.activity_type = 'วันพบแมลง' then a.d->>'severity' end,
    case when a.activity_type = 'วันพบแมลง' then sys011._export_num(a.d->>'area_pct') end,
    a.d->>'disease_name',
    case when a.activity_type = 'วันพบโรค' then a.d->>'severity' end,
    case when a.activity_type = 'วันพบโรค' then sys011._export_num(a.d->>'area_pct') end,
    case when a.activity_type = 'ให้น้ำ' then a.d->>'method' end, sys011._export_num(a.d->>'duration_min'),
    sys011._export_num(a.d->>'yield_ton'), sys011._export_num(a.d->>'starch_pct'), a.d->>'harvest_method',
    nullif(
      a.d - array['plow_method','variety','source','stems_rai','plant_gap_cm','row_gap_cm','germ_pct',
                  'refill_plants','damage_pct','formula','rate_kg_rai','round','target','water_l',
                  'pest_name','disease_name','duration_min','yield_ton','starch_pct','harvest_method']
          - case a.activity_type
              when 'ใส่ปุ๋ย' then array['method']
              when 'กำจัดวัชพืช' then array['method','chem_name','rate_cc_rai']
              when 'พ่นยา' then array['chem_name','rate_cc_rai']
              when 'วันพบแมลง' then array['severity','area_pct']
              when 'วันพบโรค' then array['severity','area_pct']
              when 'ให้น้ำ' then array['method']
              else array[]::text[] end,
      '{}'::jsonb)::text
  from a
  left join sys011.cycles c on c.cycle_id = a.cycle_id
  left join sys011.plots p on p.plot_id = coalesce(a.plot_id, c.plot_id)
  order by a.activity_id;
end $$;

-- รอบปลูก (ชีตเสริม) · แผน (plan_*) เทียบจำนวนที่บันทึกทำจริง (done_*) · ไม่มี notes/ชื่อคน
create or replace function sys011.export_activity_cycles(p_after text default '', p_limit integer default 1000)
returns table(
  cycle_id text, plot_code text, crop text, start_date date, harvest_date date, status text,
  plan_fertilizer integer, plan_weed integer, plan_pest integer,
  done_fertilizer integer, done_weed integer, done_pest integer, n_activities integer,
  harvest_tons numeric, harvest_area_rai numeric, yield_ton_per_rai numeric, sold_channel text, sold_to_branch_id text)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  if not sys011.is_active_user() then raise exception 'permission denied' using errcode = '42501'; end if;

  return query
  with c as (
    select x.* from sys011.cycles x
    where x.cycle_id > coalesce(p_after, '')
    order by x.cycle_id
    limit least(greatest(coalesce(p_limit, 1000), 1), 1000)
  ), n as (
    select a.cycle_id,
      count(*) filter (where a.activity_type in ('ใส่ปุ๋ย', 'ปุ๋ย'))::int f,
      count(*) filter (where a.activity_type = 'กำจัดวัชพืช')::int w,
      count(*) filter (where a.activity_type = 'พ่นยา')::int s,
      count(*)::int t
    from sys011.activities a where a.cycle_id in (select c.cycle_id from c) group by a.cycle_id
  )
  select c.cycle_id, c.plot_id, coalesce(c.plant_type, p.plant_type),
    sys011._export_ce(c.start_date), sys011._export_ce(c.harvest_date), c.status,
    c.plan_fertilizer, c.plan_weed, c.plan_pest,
    coalesce(n.f, 0), coalesce(n.w, 0), coalesce(n.s, 0), coalesce(n.t, 0),
    c.harvest_tons, c.harvest_area_rai, c.yield_ton_per_rai, c.sold_channel, c.sold_to_branch_id
  from c
  left join n on n.cycle_id = c.cycle_id
  left join sys011.plots p on p.plot_id = c.plot_id
  order by c.cycle_id;
end $$;

revoke execute on function sys011.export_activities(text, integer) from public, anon;
revoke execute on function sys011.export_activity_cycles(text, integer) from public, anon;
grant execute on function sys011.export_activities(text, integer) to authenticated;
grant execute on function sys011.export_activity_cycles(text, integer) to authenticated;
