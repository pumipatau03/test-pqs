-- SYS-011: ลบลานกลับมา (คุณตั้ม 14 ธ.ค. 69 ผ่านเซสชัน SYS-006 + "ทุกอย่างเหมือนเดิม")
--   1) Power Admin ลบได้ทันที
--   2) ผู้ใช้ที่แก้ข้อมูลได้ (Agri / Sourcing) ลบได้ แต่ต้องใส่เหตุผล
--   3) ลานที่ผูก D365 แล้ว ห้ามลบทุกคน ให้แก้ข้อมูลแทน
--      ผูกแล้ว = มีชื่อผู้ขายจากใบชั่ง D365 ผูกในแท็บผู้ขาย (cassava_yard_map) หรือจับคู่รหัสผู้ขาย D365 สถานะ confirmed
--   ทุกการลบเก็บแถวเดิม + เหตุผลไว้ใน sys011.audit_log (action 'delete') → กู้คืนได้จาก old_data
-- ย้อนกลับ: drop trigger yards_block_d365_delete on sys011.yards; drop function sys011.delete_yard(text,text);
--           drop function sys011.yard_delete_block(text); drop function sys011.trg_yards_block_d365_delete();

create or replace function sys011.yard_delete_block(p_yard_id text)
returns text
language sql
stable
security definer
set search_path to ''
as $function$
  select case
    when exists (select 1 from sys011.cassava_yard_map m where m.yard_id = p_yard_id)
      then 'ลานนี้ผูกชื่อผู้ขายจากใบชั่ง D365 แล้ว ลบไม่ได้ ให้แก้ข้อมูลให้ถูกแทน'
    when exists (select 1 from sys011.d365_vendor_match v
                 where v.target_kind = 'yard' and v.target_id = p_yard_id and v.status = 'confirmed')
      then 'ลานนี้ยืนยันรหัสผู้ขาย D365 แล้ว ลบไม่ได้ ให้แก้ข้อมูลให้ถูกแทน'
  end;
$function$;
revoke all on function sys011.yard_delete_block(text) from public, anon;
grant execute on function sys011.yard_delete_block(text) to authenticated;

-- กันที่ฐานด้วย: ลบตรงจากตาราง (เช่น Power Admin ผ่าน API) ก็ลบลานที่ผูก D365 ไม่ได้
create or replace function sys011.trg_yards_block_d365_delete()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
declare v_block text := sys011.yard_delete_block(old.yard_id);
begin
  if v_block is not null then
    raise exception '%', v_block using errcode = 'P0001';
  end if;
  return old;
end $function$;
revoke all on function sys011.trg_yards_block_d365_delete() from public, anon, authenticated;
drop trigger if exists yards_block_d365_delete on sys011.yards;
create trigger yards_block_d365_delete before delete on sys011.yards
  for each row execute function sys011.trg_yards_block_d365_delete();

create or replace function sys011.delete_yard(p_yard_id text, p_reason text default null)
returns void
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_admin boolean := (select sys011.can_delete());
  v_who   text    := coalesce((select auth.jwt() ->> 'email'), current_user);
  v_row   jsonb;
  v_block text;
begin
  if not (select sys011.can_write()) then
    raise exception 'ไม่มีสิทธิ์ลบลาน' using errcode = '42501';
  end if;
  select to_jsonb(y) into v_row from sys011.yards y where y.yard_id = p_yard_id;
  if v_row is null then
    raise exception 'ไม่พบลาน %', p_yard_id;
  end if;
  v_block := sys011.yard_delete_block(p_yard_id);
  if v_block is not null then
    raise exception '%', v_block using errcode = 'P0001';
  end if;
  if not v_admin and length(trim(coalesce(p_reason, ''))) < 3 then
    raise exception 'กรุณาใส่เหตุผลที่ลบลาน' using errcode = 'P0001';
  end if;
  insert into sys011.audit_log (table_name, row_id, action, changed_at, changed_by, old_data, new_data)
  values ('yards', p_yard_id, 'delete', now(), v_who, v_row,
          jsonb_build_object('delete_reason', nullif(trim(coalesce(p_reason, '')), ''),
                             'deleted_as', case when v_admin then 'Power Admin' else 'ผู้ใช้ (ใส่เหตุผล)' end));
  update sys011.weight_slips set yard_id = null where yard_id = p_yard_id;
  delete from sys011.yards where yard_id = p_yard_id;
end $function$;
revoke all on function sys011.delete_yard(text, text) from public, anon;
grant execute on function sys011.delete_yard(text, text) to authenticated;
