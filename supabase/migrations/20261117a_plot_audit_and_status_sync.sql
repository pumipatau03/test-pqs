-- ============================================================================
-- 17 พ.ย. 2569 — ประวัติแปลง + สถานะแปลงตามรอบปลูก
-- 1) sys011.audit_log: บันทึกทุกการเพิ่ม/แก้/ลบ ของแปลง · รอบปลูก · กิจกรรม · ไฟล์แนบ (ใคร/เมื่อไร/ช่องไหน ค่าเดิม→ค่าใหม่)
--    เขียนผ่าน trigger เท่านั้น (security definer) · ผู้ใช้อ่านได้ตามสิทธิ์เดียวกับ plot_history · แก้/ลบ log ไม่ได้
-- 2) สถานะแปลง (ปลูก/ว่าง) คิดจากรอบปลูก: มีรอบที่ยังไม่ปิด = ปลูก (พืชของรอบล่าสุด) · ไม่มี = ว่าง
--    สถานะถาวร (ที่อยู่อาศัย/บ่อน้ำ/ขายแล้ว/โอน) ไม่ถูกแตะ · ไม่แตะ modified_date (ไม่ใช่การแก้ของคน)
-- ============================================================================

create table if not exists sys011.audit_log (
  id bigint generated always as identity primary key,
  table_name text not null,
  row_id text not null,
  plot_id text,
  action text not null check (action in ('insert', 'update', 'delete')),
  changed_at timestamptz not null default now(),
  changed_by text,
  changed_fields text[],
  old_data jsonb,
  new_data jsonb
);
create index if not exists audit_log_plot_idx on sys011.audit_log (plot_id, changed_at desc);
create index if not exists audit_log_row_idx on sys011.audit_log (table_name, row_id);

alter table sys011.audit_log enable row level security;
revoke all on sys011.audit_log from anon, authenticated;
grant select on sys011.audit_log to authenticated;
drop policy if exists sel on sys011.audit_log;
create policy sel on sys011.audit_log for select to authenticated
  using ((select sys011.is_active_user()) and not (select sys011.is_audit_sc()));

create or replace function sys011.audit_trg() returns trigger
language plpgsql security definer set search_path = sys011, public as $$
declare
  o jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) end;
  n jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) end;
  r jsonb := coalesce(n, o);
  idcol text := tg_argv[0];
  pid text;
  fields text[];
  who text := coalesce(nullif(auth.jwt() ->> 'email', ''), 'ระบบ');
begin
  if tg_op = 'UPDATE' then
    select array_agg(k order by k) into fields
      from jsonb_object_keys(n) k
     where k not in ('modified_date', 'modified_by') and (n -> k) is distinct from (o -> k);
    if fields is null then return null; end if;
    -- เก็บเฉพาะช่องที่เปลี่ยน · ขอบเขต (geojson) ใหญ่ เก็บแค่ชื่อช่อง (รูปเดิม/ใหม่อยู่ใน plot_history แล้ว)
    select jsonb_object_agg(k, o -> k), jsonb_object_agg(k, n -> k) into o, n
      from unnest(fields) k where k <> 'geojson';
  else
    o := o - 'geojson';
    n := n - 'geojson';
  end if;

  if tg_table_name = 'plots' then
    pid := r ->> 'plot_id';
  elsif tg_table_name = 'attachments' then
    pid := case r ->> 'entity_type'
      when 'plot' then r ->> 'entity_id'
      when 'cycle' then (select c.plot_id from sys011.cycles c where c.cycle_id = r ->> 'entity_id')
      when 'activity' then (select a.plot_id from sys011.activities a where a.activity_id = r ->> 'entity_id')
    end;
  else
    pid := r ->> 'plot_id';
  end if;

  insert into sys011.audit_log (table_name, row_id, plot_id, action, changed_by, changed_fields, old_data, new_data)
  values (tg_table_name, r ->> idcol, pid, lower(tg_op), who, fields, o, n);
  return null;
end $$;
revoke all on function sys011.audit_trg() from public, anon, authenticated;

drop trigger if exists audit_plots on sys011.plots;
create trigger audit_plots after insert or update or delete on sys011.plots
  for each row execute function sys011.audit_trg('plot_id');
drop trigger if exists audit_cycles on sys011.cycles;
create trigger audit_cycles after insert or update or delete on sys011.cycles
  for each row execute function sys011.audit_trg('cycle_id');
drop trigger if exists audit_activities on sys011.activities;
create trigger audit_activities after insert or update or delete on sys011.activities
  for each row execute function sys011.audit_trg('activity_id');
drop trigger if exists audit_attachments on sys011.attachments;
create trigger audit_attachments after insert or update or delete on sys011.attachments
  for each row execute function sys011.audit_trg('attachment_id');

-- ---------- สถานะแปลงตามรอบปลูก ----------
create or replace function sys011.sync_plot_status(pid text) returns void
language plpgsql security definer set search_path = sys011, public as $$
declare
  plant text;
  has_open boolean;
begin
  if pid is null then return; end if;
  select true, c.plant_type into has_open, plant
    from sys011.cycles c
   where c.plot_id = pid and coalesce(c.status, 'Active') <> 'Closed'
   order by c.start_date desc nulls last
   limit 1;
  update sys011.plots p
     set plot_status = case when has_open then 'ปลูก' else 'ว่าง' end,
         plant_type = case when has_open then plant else null end
   where p.plot_id = pid
     and coalesce(p.plot_status, '') in ('', 'ปลูก', 'ว่าง')
     and (p.plot_status is distinct from case when has_open then 'ปลูก' else 'ว่าง' end
          or p.plant_type is distinct from case when has_open then plant else null end);
end $$;
revoke all on function sys011.sync_plot_status(text) from public, anon, authenticated;

create or replace function sys011.cycles_sync_plot_trg() returns trigger
language plpgsql security definer set search_path = sys011, public as $$
begin
  if tg_op <> 'INSERT' then perform sys011.sync_plot_status(old.plot_id); end if;
  if tg_op <> 'DELETE' and (tg_op = 'INSERT' or new.plot_id is distinct from old.plot_id
      or new.status is distinct from old.status or new.plant_type is distinct from old.plant_type
      or new.start_date is distinct from old.start_date) then
    perform sys011.sync_plot_status(new.plot_id);
  end if;
  return null;
end $$;
revoke all on function sys011.cycles_sync_plot_trg() from public, anon, authenticated;

drop trigger if exists cycles_sync_plot on sys011.cycles;
create trigger cycles_sync_plot after insert or update or delete on sys011.cycles
  for each row execute function sys011.cycles_sync_plot_trg();

-- ปรับสถานะแปลงทั้งหมดครั้งเดียวให้ตรงกับรอบปลูก (คาด: ปลูก→ว่าง 3 · ว่างไม่ระบุ→ว่าง 74 · ล้างพืชค้างในแปลงว่าง)
select sys011.sync_plot_status(plot_id) from sys011.plots;
