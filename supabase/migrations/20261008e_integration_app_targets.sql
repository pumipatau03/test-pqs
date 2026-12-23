-- ============================================================================
-- (ลงฐานแล้ว 8 ต.ค. 2569 ผ่าน Supabase MCP — migration sys011_integration_app_targets)
-- การเชื่อมต่อ SharePoint ใช้ร่วมหลายแอป: การเชื่อมต่อกลาง (integration_settings) + ที่วางไฟล์ของแต่ละแอป (ตารางนี้)
-- โครงสร้าง: ไซต์ PQS Apps → ไลบรารีของแอป → โฟลเดอร์ราก → โฟลเดอร์ย่อยตามงานของแอป
-- ============================================================================
create table if not exists sys011.integration_app_targets (
  app_code      text primary key,                 -- รหัสที่โค้ดของแอปใช้อ้าง
  app_name      text not null,
  provider      text not null default 'sharepoint' references sys011.integration_settings(provider),
  library       text not null,                    -- ชื่อ URL ไลบรารีในไซต์
  root_folder   text not null default '/',
  used_for      text,
  reads_central boolean not null default false,   -- แอปนี้อ่านค่าการเชื่อมต่อจากหน้านี้แล้ว (ต่ออายุ secret ที่เดียวพอ)
  updated_at    timestamptz default now(),
  updated_by    text
);

insert into sys011.integration_app_targets (app_code, app_name, library, root_folder, used_for, reads_central) values
  ('SYS011-ENROLL', 'farmerinfo (SYS-011) · ใบสมัครโครงการ', 'SYS011', '/MandeeMukdahan',
   'รูปบัตรประชาชนใบสมัคร "มันดีไม่มีด่าง" · โฟลเดอร์ย่อยต่อใบสมัคร MD-xxxx', true),
  ('SYS006-ATTACH', 'SYS-006 PQS-PL · ไฟล์แนบขนส่ง', 'SYS006', '/PQS-PL',
   'ไฟล์แนบงานขนส่ง (ยังไม่เปิดใช้ · ตอนนี้โค้ดอ่าน env/Script Properties ของตัวเอง)', false)
on conflict (app_code) do nothing;

alter table sys011.integration_app_targets enable row level security;
revoke all on sys011.integration_app_targets from public, anon, authenticated;
grant all on sys011.integration_app_targets to service_role;

create or replace function sys011.get_integration_targets()
returns setof sys011.integration_app_targets
language plpgsql stable security definer set search_path = '' as $$
begin
  if not sys011.is_power_admin() then return; end if;
  return query select * from sys011.integration_app_targets order by app_code;
end $$;

create or replace function sys011.save_integration_target(p_app_code text, p jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  if not sys011.is_power_admin() then
    raise exception 'permission denied: ต้องเป็น Power Admin' using errcode = '42501';
  end if;
  if coalesce(trim(p->>'library'), '') = '' then raise exception 'ต้องระบุไลบรารี'; end if;
  if coalesce(trim(p->>'library'), '') ~ '[/\\:*?"<>|#%]' then raise exception 'ชื่อไลบรารีมีอักขระต้องห้าม'; end if;
  update sys011.integration_app_targets set
    library     = trim(p->>'library'),
    root_folder = '/' || trim(both '/' from coalesce(nullif(trim(p->>'root_folder'), ''), '/')),
    used_for    = nullif(trim(p->>'used_for'), ''),
    updated_at  = now(),
    updated_by  = nullif(auth.jwt()->>'email', '')
  where app_code = p_app_code;
  get diagnostics n = row_count;
  if n = 0 then raise exception 'ไม่พบแอป %', p_app_code; end if;
end $$;

-- ฝั่ง server ของแต่ละแอป (service role): การเชื่อมต่อกลาง + ที่วางไฟล์ของแอปนั้น
create or replace function sys011.get_integration_target_server(p_app_code text)
returns table(tenant_id text, client_id text, client_secret text, site text, library text, root_folder text, secret_expires_on date)
language sql stable security definer set search_path = '' as $$
  select s.tenant_id, s.client_id, d.decrypted_secret, s.site, t.library, t.root_folder, s.secret_expires_on
  from sys011.integration_app_targets t
  join sys011.integration_settings s on s.provider = t.provider
  left join vault.decrypted_secrets d on d.id = s.secret_vault_id
  where t.app_code = p_app_code;
$$;

revoke execute on function sys011.get_integration_targets() from public, anon;
revoke execute on function sys011.save_integration_target(text, jsonb) from public, anon;
revoke execute on function sys011.get_integration_target_server(text) from public, anon, authenticated;
grant execute on function sys011.get_integration_targets() to authenticated;
grant execute on function sys011.save_integration_target(text, jsonb) to authenticated;
grant execute on function sys011.get_integration_target_server(text) to service_role;
