-- ============================================================================
-- role "Audit (SC)" — ผู้ตรวจสอบแบบจำกัด (PDPA)
--   * อ่านอย่างเดียว (can_write/can_delete ไม่รวม role นี้อยู่แล้ว)
--   * ข้อมูลส่วนบุคคลของเกษตรกร/ผู้ขาย ถูกเบลอที่ฝั่ง DB (ไม่ใช่แค่หน้าจอ)
--   * ลานรับซื้อ: รู้ว่ามีอยู่ แต่ไม่เห็นข้อมูล
--
-- หลักการ: role นี้อ่าน "ตารางจริง" ไม่ได้ (RLS) ต้องอ่านผ่าน view *_sc ที่เบลอแล้ว
-- role อื่นทุกตัว: is_audit_sc() = false → เงื่อนไข RLS เหมือนเดิมทุกแถว
-- ============================================================================

-- 1) เพิ่ม role ในรายการที่อนุญาต ------------------------------------------------
alter table sys011.users drop constraint users_role_check;
alter table sys011.users add constraint users_role_check
  check (role = any (array['Power Admin','Agri','Sourcing','Audit','Audit (SC)']));

-- 2) helper ---------------------------------------------------------------------
create or replace function sys011.is_audit_sc()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from sys011.users
                 where id = (select auth.uid()) and status = 'approved' and active
                   and role = 'Audit (SC)');
$$;

-- ชื่อ: โชว์ 2 ตัวแรกของแต่ละคำ ตามด้วย *** · คงคำนำหน้า (นาย/นาง/นางสาว/...) ·
-- ส่วนในวงเล็บ (เช่น ชื่อเล่นลาน "(ล.xxx)") ซ่อนทั้งก้อน
create or replace function sys011.pdpa_mask_name(p text)
returns text language sql immutable parallel safe set search_path = '' as $$
  select case
    when p is null then null
    when btrim(p) = '' then p
    else (
      select string_agg(
        case
          when w = '(***)' then w
          when w ~ '^(นางสาว|นาย|นาง|น\.ส\.|ด\.ช\.|ด\.ญ\.)$' then w
          when char_length(w) <= 2 then left(w, 1) || '***'
          else left(w, 2) || '***'
        end, ' ' order by ord)
      from regexp_split_to_table(
             regexp_replace(
               regexp_replace(btrim(p), '\s*\([^)]*\)\s*', ' (***) ', 'g'),
               '^(นางสาว|นาย|นาง)(\S)', '\1 \2'),
             '\s+') with ordinality as t(w, ord)
      where w <> '')
  end
$$;

-- เบอร์: 08x-xxx-4567 (2 ตัวแรก + 4 ตัวท้าย)
create or replace function sys011.pdpa_mask_phone(p text)
returns text language sql immutable parallel safe set search_path = '' as $$
  select case
    when p is null then null
    when btrim(p) = '' then p
    else (select case when char_length(d) >= 6 then left(d, 2) || 'x-xxx-' || right(d, 4) else '***' end
          from (select regexp_replace(p, '\D', '', 'g') as d) s)
  end
$$;

-- ซ่อนทั้งหมด (เลขบัตร / บัญชีธนาคาร / อีเมล / LINE / ทะเบียนรถ)
create or replace function sys011.pdpa_mask_all(p text)
returns text language sql immutable parallel safe set search_path = '' as $$
  select case when p is null or btrim(p) = '' then p else '***' end
$$;

-- 3) RLS: role นี้อ่านตารางจริงไม่ได้ ---------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['farmers','yards','plots','weight_slips','cassava_seller_map','cassava_yard_map',
                           'plot_history','activities','yard_price_survey','yard_history','yard_targets','yard_deliveries']
  loop
    execute format(
      'alter policy sel on sys011.%I using ((select sys011.is_active_user()) and not (select sys011.is_audit_sc()))', t);
  end loop;
end $$;

-- 4) view ที่เบลอแล้ว (owner = postgres → ข้าม RLS ของตารางจริง · กรองผู้ใช้ที่อนุมัติแล้วเอง) --
create or replace view sys011.farmers_sc as
select farmer_id,
       sys011.pdpa_mask_name(full_name)  as full_name,
       sys011.pdpa_mask_name(nickname)   as nickname,
       sys011.pdpa_mask_phone(phone)     as phone,
       sys011.pdpa_mask_phone(phone2)    as phone2,
       sys011.pdpa_mask_all(id_card)     as id_card,
       null::date                        as birth_date,
       gender, farmer_type,
       sys011.pdpa_mask_all(email)       as email,
       sys011.pdpa_mask_all(line_id)     as line_id,
       province, district, subdistrict, address_full, address_note,
       sys011.pdpa_mask_all(bank)        as bank,
       sys011.pdpa_mask_all(bank_account) as bank_account,
       is_active,
       null::text                        as notes,
       created_date, modified_date, created_by, modified_by
from sys011.farmers
where (select sys011.is_active_user());

-- ลาน: รู้ว่ามี (รหัส/จังหวัด/สถานะ/เครือข่าย) แต่ไม่เห็นข้อมูล
create or replace view sys011.yards_sc as
select yard_id,
       'ลาน ***'::text  as yard_name,
       null::text       as owner_name, null::text as phone, null::text as phone2, null::text as address,
       province,
       null::text       as district, null::text as subdistrict,
       null::numeric    as latitude, null::numeric as longitude, null::numeric as radius_km, null::numeric as distance_km,
       null::numeric    as buy_price_default, null::numeric as capacity_ton_day,
       active,
       null::text       as notes,
       network_type,
       null::boolean    as alert_flag, null::text as alert_reason, null::date as alert_date, null::text as alert_by,
       created_date, modified_date,
       null::text       as created_by, null::text as modified_by
from sys011.yards
where (select sys011.is_active_user());

create or replace view sys011.plots_sc as
select plot_id, farmer_id,
       sys011.pdpa_mask_name(plot_name) as plot_name,
       area_rai, geojson, province, district, subdistrict, plot_status, plant_type, year_registered,
       parent_plot_id, plot_level, owner_known, boundary_type, delete_type,
       null::text as delete_reason,
       deleted_date, deleted_by, is_active,
       null::text as notes,
       created_date, modified_date, created_by, modified_by
from sys011.plots
where (select sys011.is_active_user());

create or replace view sys011.weight_slips_sc as
select slip_id, import_batch_id, import_source, import_file, seq,
       sys011.pdpa_mask_name(seller_name)       as seller_name,
       sys011.pdpa_mask_all(vehicle_plate)      as vehicle_plate,
       product_code, product_name, product_type, slip_date, time_in, time_out, slip_no, queue_no,
       gross_kg, tare_kg, deduct_kg, net_kg, starch_pct, buy_price, amount, starch_kg, soil_allow_kg, net_cassava_kg,
       yard_id,
       case when yard_name_match is null then null else 'ลาน ***' end as yard_name_match,
       branch_id, farmer_id,
       sys011.pdpa_mask_name(farmer_name_match) as farmer_name_match,
       plot_id,
       sys011.pdpa_mask_name(plot_name_match)   as plot_name_match,
       match_status, matched_by, matched_date,
       null::text as notes,
       created_date, created_by
from sys011.weight_slips
where (select sys011.is_active_user());

create or replace view sys011.cassava_seller_map_sc as
select sys011.pdpa_mask_name(seller_name) as seller_name, farmer_id, match_kind, score, matched_by, matched_date, created_date
from sys011.cassava_seller_map
where (select sys011.is_active_user());

create or replace view sys011.cassava_yard_map_sc as
select sys011.pdpa_mask_name(seller_name) as seller_name, yard_id, match_kind, score, matched_by, matched_date, created_date
from sys011.cassava_yard_map
where (select sys011.is_active_user());

create or replace view sys011.plot_history_sc as
select history_id, plot_id, farmer_id, change_year, change_date, change_type, old_status, new_status,
       old_plant_type, new_plant_type, old_area_rai, new_area_rai, old_geojson, new_geojson,
       transfer_to_farmer_id,
       sys011.pdpa_mask_name(transfer_to_name)   as transfer_to_name,
       sys011.pdpa_mask_phone(transfer_to_phone) as transfer_to_phone,
       related_plot_id,
       null::text as description,
       created_date, created_by
from sys011.plot_history
where (select sys011.is_active_user());

create or replace view sys011.activities_sc as
select activity_id, cycle_id, plot_id, activity_type, activity_date, amount, unit, cost,
       sys011.pdpa_mask_name(worker) as worker,
       null::text as notes,
       details, created_date, created_by
from sys011.activities
where (select sys011.is_active_user());

do $$
declare v text;
begin
  foreach v in array array['farmers_sc','yards_sc','plots_sc','weight_slips_sc','cassava_seller_map_sc',
                           'cassava_yard_map_sc','plot_history_sc','activities_sc']
  loop
    execute format('revoke all on sys011.%I from public, anon', v);
    execute format('grant select on sys011.%I to authenticated', v);
  end loop;
end $$;

revoke all on function sys011.is_audit_sc() from public, anon;
grant execute on function sys011.is_audit_sc() to authenticated;

-- 5) RPC ใบชั่ง sys022 — เบลอชื่อผู้ขายเมื่อเป็น Audit (SC) · role อื่นได้ค่าเดิม --------
create or replace function sys011.get_cassava_weighing(p_plant text default null, p_year integer default null, p_month integer default null, p_limit integer default 20000)
returns table(weigh_date date, plant text, seller_name text, seller_code text, license_plate text, weigh_ticket_no text, net_weight_kg numeric, starch_pct_avg numeric, price_per_kg_thb numeric, total_amount_thb numeric)
language plpgsql stable security definer set search_path = '' set plan_cache_mode = 'force_custom_plan' as $function$
declare v_sc boolean;
begin
  if sys011.my_role() is null then return; end if;
  v_sc := sys011.is_audit_sc();
  return query
  select w.weigh_date, w.plant::text,
         case when v_sc then sys011.pdpa_mask_name(w.seller_name) else w.seller_name end,
         case when v_sc then sys011.pdpa_mask_all(w.seller_code) else w.seller_code end,
         case when v_sc then sys011.pdpa_mask_all(w.license_plate) else w.license_plate end,
         w.weigh_ticket_no, w.net_weight_kg, w.starch_pct_avg,
         w.price_per_kg_thb, w.total_amount_thb
  from sys022_prd.cassava_weighing w
  where (p_plant is null or w.plant::text = p_plant)
    and (p_year is null or (
          w.weigh_date >= make_date(p_year, coalesce(p_month,1), 1)
      and w.weigh_date <  (make_date(p_year, coalesce(p_month,1), 1)
                           + case when p_month is null then interval '1 year'
                                  else interval '1 month' end)::date))
  order by w.weigh_date desc
  limit least(coalesce(p_limit, 20000), 200000);
end $function$;

create or replace function sys011.get_cassava_weighing_for_farmer(p_farmer_id text)
returns table(weigh_date date, plant text, seller_name text, net_weight_kg numeric, starch_pct_avg numeric, price_per_kg_thb numeric, total_amount_thb numeric)
language plpgsql stable security definer set search_path = '' set plan_cache_mode = 'force_custom_plan' as $function$
declare v_sc boolean;
begin
  if sys011.my_role() is null then return; end if;
  v_sc := sys011.is_audit_sc();
  return query
  select w.weigh_date, w.plant::text,
         case when v_sc then sys011.pdpa_mask_name(w.seller_name) else w.seller_name end,
         w.net_weight_kg, w.starch_pct_avg, w.price_per_kg_thb, w.total_amount_thb
  from sys022_prd.cassava_weighing w
  where (
      exists (select 1 from sys011.cassava_seller_map m
              where m.seller_name = w.seller_name and m.farmer_id = p_farmer_id)
      or (
        w.seller_name !~ '\(\s*ล\.[^)]*\)\s*$'
        and exists (select 1 from sys011.farmers f where f.farmer_id = p_farmer_id
          and lower(regexp_replace(regexp_replace(trim(w.seller_name), '\s*\(ล\.[^)]*\)\s*$',''),'\s+','','g'))
            = lower(regexp_replace(trim(f.full_name), '\s+','','g')))
      )
    )
  order by w.weigh_date desc
  limit 20000;
end $function$;

create or replace function sys011.get_farmer_cassava(p_farmer_id text)
returns table(weigh_date text, plant text, seller_name text, net_weight_kg numeric, starch_pct_avg numeric, price_per_kg_thb numeric, total_amount_thb numeric, license_plate text)
language sql stable security definer set search_path = 'sys011', 'public' set plan_cache_mode = 'force_custom_plan' as $function$
  with keys as (select distinct sys011.pqs_norm_name(seller_name) k
                from sys011.cassava_seller_map where farmer_id = p_farmer_id and seller_name is not null),
  sc as (select sys011.is_audit_sc() v)
  select m.weigh_date::text, m.plant,
         case when sc.v then sys011.pdpa_mask_name(m.seller_name) else m.seller_name end,
         m.net_weight_kg, m.starch_pct_avg, m.price_per_kg_thb, m.total_amount_thb,
         case when sc.v then sys011.pdpa_mask_all(m.license_plate) else m.license_plate end
  from sys011.mv_cassava_norm m, sc
  where sys011.my_role() is not null
    and m.k in (select k from keys) and m.seller_name !~ '\(\s*ล\.';
$function$;

create or replace function sys011.get_cassava_rankings(p_year integer default null)
returns table(kind text, key text, name text, sub text, tons numeric, slips bigint)
language sql stable security definer set search_path = 'sys011', 'public' set plan_cache_mode = 'force_custom_plan' as $function$
  with guard as (select sys011.my_role() r, sys011.is_audit_sc() sc),
  w as (select k, coalesce(net_weight_kg,0)/1000.0 t from sys011.mv_cassava_norm, guard
        where guard.r is not null and (p_year is null or left(weigh_date::text,4) = p_year::text)),
  fmap as (select distinct sys011.pqs_norm_name(m.seller_name) k, m.farmer_id from sys011.cassava_seller_map m where m.farmer_id is not null),
  ymap as (select distinct sys011.pqs_norm_name(m.seller_name) k, m.yard_id from sys011.cassava_yard_map m where m.yard_id is not null),
  farmer_rank as (select fm.farmer_id key, f.full_name name, coalesce(f.province,'') sub, sum(w.t) tons, count(*)::bigint slips, f.province prov
                  from w join fmap fm on fm.k=w.k join sys011.farmers f on f.farmer_id=fm.farmer_id group by fm.farmer_id, f.full_name, f.province),
  yard_rank as (select ym.yard_id key, y.yard_name name, coalesce(y.province,'') sub, sum(w.t) tons, count(*)::bigint slips, y.province prov
                from w join ymap ym on ym.k=w.k join sys011.yards y on y.yard_id=ym.yard_id group by ym.yard_id, y.yard_name, y.province),
  prov_rank as (select prov key, prov name, 'รวม' sub, sum(tons) tons, sum(slips)::bigint slips
                from (select prov,tons,slips from farmer_rank where prov is not null
                      union all select prov,tons,slips from yard_rank where prov is not null) u group by prov)
  select 'farmer',key,
         case when (select sc from guard) then sys011.pdpa_mask_name(name) else name end,
         sub,tons,slips from farmer_rank
  union all select 'yard',key,name,sub,tons,slips from yard_rank where not (select sc from guard)
  union all select 'province',key,name,sub,tons,slips from prov_rank;
$function$;

-- ข้อมูลลาน: Audit (SC) ไม่ได้อะไรกลับไป
create or replace function sys011.get_cassava_lan_monthly(p_year integer default null, p_province text default null)
returns table(month text, seller_name text, tons numeric, slips bigint, starch_sum numeric, starch_n bigint)
language plpgsql stable security definer set search_path = '' set plan_cache_mode = 'force_custom_plan' as $function$
begin
  if sys011.my_role() is null or sys011.is_audit_sc() then return; end if;
  return query
  select to_char(w.weigh_date, 'YYYY-MM'), w.seller_name,
         coalesce(sum(w.net_weight_kg), 0) / 1000, count(*),
         coalesce(sum(w.starch_pct_avg) filter (where w.starch_pct_avg > 0), 0),
         count(*) filter (where w.starch_pct_avg > 0)
  from sys022_prd.cassava_weighing w
  where w.seller_name ~ '\(\s*ล\.[^)]*\)\s*$'
    and (p_year is null or (w.weigh_date >= make_date(p_year, 1, 1)
                        and w.weigh_date <  make_date(p_year + 1, 1, 1)))
    and (p_province is null or p_province = '' or exists (
      select 1 from sys011.cassava_yard_map m
      join sys011.yards y on y.yard_id = m.yard_id
      where m.seller_name = w.seller_name and y.province = p_province))
  group by 1, 2;
end $function$;

create or replace function sys011.get_cassava_lan_slips(p_year integer default null, p_province text default null)
returns table(weigh_date date, seller_name text, net_weight_kg numeric, starch_pct_avg numeric)
language plpgsql stable security definer set search_path = '' set plan_cache_mode = 'force_custom_plan' as $function$
begin
  if sys011.my_role() is null or sys011.is_audit_sc() then return; end if;
  return query
  select w.weigh_date, w.seller_name, w.net_weight_kg, w.starch_pct_avg
  from sys022_prd.cassava_weighing w
  where w.seller_name ~ '\(\s*ล\.[^)]*\)\s*$'
    and (p_year is null or (w.weigh_date >= make_date(p_year, 1, 1)
                        and w.weigh_date <  make_date(p_year + 1, 1, 1)))
    and (p_province is null or p_province = '' or exists (
      select 1 from sys011.cassava_yard_map m
      join sys011.yards y on y.yard_id = m.yard_id
      where m.seller_name = w.seller_name and y.province = p_province));
end $function$;

create or replace function sys011.get_yard_cassava_slips(p_yard_id text, p_limit integer default 5000)
returns table(slip_id text, slip_date date, plant text, seller_name text, vehicle_plate text, gross_kg numeric, tare_kg numeric, net_kg numeric, starch_pct numeric, amount numeric, yard_name_match text)
language plpgsql stable security definer set search_path = '' as $function$
begin
  if sys011.my_role() is null or sys011.is_audit_sc() then return; end if;
  return query
  select w.weigh_ticket_no, w.weigh_date, w.plant::text, w.seller_name, w.license_plate,
         w.gross_weight_kg, w.tare_weight_kg, w.net_weight_kg, w.starch_pct_avg, w.total_amount_thb,
         (regexp_match(w.seller_name, '\(\s*((?:ล\s*\.|ลาน)[^)]*)\)'))[1]
  from sys022_prd.cassava_weighing w
  join sys011._yard_seller() ys on ys.seller_name = w.seller_name
  where ys.yard_id = p_yard_id
  order by w.weigh_date desc, w.weigh_ticket_no desc
  limit least(coalesce(p_limit, 5000), 20000);
end $function$;

create or replace function sys011.get_yard_delivery_stats()
returns table(yard_id text, last_date date, tons numeric, slips bigint)
language plpgsql stable security definer set search_path = '' as $function$
begin
  if sys011.my_role() is null or sys011.is_audit_sc() then return; end if;
  return query
  with agg as materialized (
    select w.seller_name, max(w.weigh_date) as last_d, sum(w.net_weight_kg) as kg, count(*) as n
    from sys022_prd.cassava_weighing w
    group by w.seller_name
  )
  select ys.yard_id, max(a.last_d), round(sum(a.kg) / 1000.0, 1), sum(a.n)::bigint
  from sys011._yard_seller() ys
  join agg a on a.seller_name = ys.seller_name
  group by ys.yard_id;
end $function$;

notify pgrst, 'reload schema';
