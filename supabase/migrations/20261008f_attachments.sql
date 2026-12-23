-- ============================================================================
-- (ลงฐานแล้ว 8 ต.ค. 2569 ผ่าน Supabase MCP — migration sys011_attachments)
-- ไฟล์แนบงานสำรวจ (เกษตรกร / ลาน / แปลง / กิจกรรม) — สูงสุด 10 ไฟล์ต่อรายการ
-- ไฟล์จริงเก็บ SharePoint กลาง: ไซต์ PQS Apps → ไลบรารี SYS011 → /Attachments/<ประเภท>/<รหัส>/...
-- อัปโหลดผ่าน api/attachments (service role · ตรวจสิทธิ์ Power Admin/Agri/Sourcing) · ลบ = ซ่อน (ไฟล์ยังอยู่ใน SharePoint)
-- Audit (SC) ไม่เห็น (ไฟล์อาจมีข้อมูลส่วนบุคคล)
-- ============================================================================

insert into sys011.integration_app_targets (app_code, app_name, library, root_folder, used_for, reads_central)
values ('SYS011-ATTACH', 'farmerinfo (SYS-011) · ไฟล์แนบงานสำรวจ', 'SYS011', '/Attachments',
        'ไฟล์แนบเกษตรกร/ลาน/แปลง/กิจกรรม · โฟลเดอร์ย่อย <ประเภท>/<รหัส> · สูงสุด 10 ไฟล์ต่อรายการ', true)
on conflict (app_code) do nothing;

create table if not exists sys011.attachments (
  attachment_id uuid primary key default gen_random_uuid(),
  entity_type   text not null check (entity_type in ('farmer', 'yard', 'plot', 'activity')),
  entity_id     text not null,
  file_name     text not null,
  content_type  text,
  size_bytes    int,
  sp_item_id    text not null,
  sha256        text,
  uploaded_by   text,
  uploaded_at   timestamptz not null default now(),
  deleted_at    timestamptz,
  deleted_by    text
);
create index if not exists attachments_entity_idx on sys011.attachments (entity_type, entity_id) where deleted_at is null;

create or replace function sys011.attachments_limit() returns trigger
language plpgsql set search_path = '' as $$
begin
  if (select count(*) from sys011.attachments a
      where a.entity_type = new.entity_type and a.entity_id = new.entity_id and a.deleted_at is null) >= 10 then
    raise exception 'แนบได้สูงสุด 10 ไฟล์ต่อรายการ';
  end if;
  return new;
end $$;
drop trigger if exists attachments_limit on sys011.attachments;
create trigger attachments_limit before insert on sys011.attachments
  for each row execute function sys011.attachments_limit();

alter table sys011.attachments enable row level security;
drop policy if exists sel on sys011.attachments;
create policy sel on sys011.attachments for select to authenticated
  using ((select sys011.is_active_user()) and not (select sys011.is_audit_sc()));
revoke all on sys011.attachments from public, anon, authenticated;
grant select on sys011.attachments to authenticated;
grant all on sys011.attachments to service_role;

create or replace function sys011.delete_attachment(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  if not sys011.can_write() then
    raise exception 'permission denied: ต้องเป็น Power Admin/Agri/Sourcing' using errcode = '42501';
  end if;
  update sys011.attachments set deleted_at = now(), deleted_by = nullif(auth.jwt()->>'email', '')
  where attachment_id = p_id and deleted_at is null;
  get diagnostics n = row_count;
  if n = 0 then raise exception 'ไม่พบไฟล์ หรือถูกลบไปแล้ว'; end if;
end $$;
revoke execute on function sys011.delete_attachment(uuid) from public, anon;
grant execute on function sys011.delete_attachment(uuid) to authenticated;
