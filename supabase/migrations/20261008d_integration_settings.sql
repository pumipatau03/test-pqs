-- ============================================================================
-- (ลงฐานแล้ว 8 ต.ค. 2569 ผ่าน Supabase MCP — migration sys011_integration_settings_vault)
-- การเชื่อมต่อระบบภายนอก (ตอนนี้: SharePoint ไซต์กลาง "PQS Apps") — ตั้งค่าได้จากหน้าเว็บ (ตั้งค่า → การเชื่อมต่อ)
-- * ค่าทั่วไป (tenant/client id/ไซต์/ไลบรารี) อยู่ตารางนี้ · Power Admin อ่าน/แก้ผ่าน RPC
-- * client secret เก็บใน Supabase Vault (เข้ารหัส) · หน้าเว็บ "เขียนได้อย่างเดียว" เห็นแค่ 4 ตัวท้าย
--   อ่านค่าจริงได้เฉพาะ service role (Vercel function ฝั่ง server: server/enroll.js)
-- * วันหมดอายุ secret → หน้าเว็บนับถอยหลัง + แถบเตือน Power Admin ก่อนหมด 30 วัน · หมดแล้วใบสมัครปิดรับเอง
-- ============================================================================

create table if not exists sys011.integration_settings (
  provider          text primary key check (provider in ('sharepoint')),
  tenant_id         text,
  client_id         text,
  site              text,          -- รูปแบบ Graph: <host>:/sites/<name>
  library           text,          -- ชื่อ URL ของไลบรารี เช่น SYS011
  folder_path       text,
  secret_vault_id   uuid,          -- vault.secrets.id
  secret_hint       text,          -- 4 ตัวท้าย
  secret_expires_on date,
  secret_updated_at timestamptz,
  secret_updated_by text,
  notes             text,
  updated_at        timestamptz default now(),
  updated_by        text
);

insert into sys011.integration_settings (provider, tenant_id, site, library, folder_path, notes)
values ('sharepoint', 'dcdfb43f-400f-42a0-9889-492bdcbf4c56', 'pqstarch.sharepoint.com:/sites/PQSApps', 'SYS011', '/MandeeMukdahan',
        'แอป Entra: PQS-SharePoint-Files (Graph Application: Sites.Selected · write เฉพาะไซต์ PQS Apps)')
on conflict (provider) do nothing;

alter table sys011.integration_settings enable row level security;
revoke all on sys011.integration_settings from public, anon, authenticated;
grant all on sys011.integration_settings to service_role;
-- ไม่มี policy ให้ authenticated → อ่าน/เขียนผ่าน RPC ด้านล่างเท่านั้น

create or replace function sys011.get_integration_settings()
returns table(provider text, tenant_id text, client_id text, site text, library text, folder_path text,
              has_secret boolean, secret_hint text, secret_expires_on date, secret_updated_at timestamptz,
              secret_updated_by text, notes text, updated_at timestamptz, updated_by text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not sys011.is_power_admin() then return; end if;
  return query
  select s.provider, s.tenant_id, s.client_id, s.site, s.library, s.folder_path,
         s.secret_vault_id is not null, s.secret_hint, s.secret_expires_on, s.secret_updated_at,
         s.secret_updated_by, s.notes, s.updated_at, s.updated_by
  from sys011.integration_settings s;
end $$;

create or replace function sys011.save_integration_settings(p_provider text, p jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  if not sys011.is_power_admin() then
    raise exception 'permission denied: ต้องเป็น Power Admin' using errcode = '42501';
  end if;
  if coalesce(p->>'client_id', '') <> '' and (p->>'client_id') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    raise exception 'Client ID ต้องเป็นรูปแบบ GUID (xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx)';
  end if;
  if coalesce(p->>'tenant_id', '') <> '' and (p->>'tenant_id') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    raise exception 'Tenant ID ต้องเป็นรูปแบบ GUID';
  end if;
  update sys011.integration_settings set
    tenant_id   = nullif(trim(p->>'tenant_id'), ''),
    client_id   = nullif(trim(p->>'client_id'), ''),
    site        = nullif(trim(p->>'site'), ''),
    library     = nullif(trim(p->>'library'), ''),
    folder_path = nullif(trim(p->>'folder_path'), ''),
    notes       = nullif(trim(p->>'notes'), ''),
    updated_at  = now(),
    updated_by  = nullif(auth.jwt()->>'email', '')
  where provider = p_provider;
  get diagnostics n = row_count;
  if n = 0 then raise exception 'ไม่พบการเชื่อมต่อ %', p_provider; end if;
end $$;

create or replace function sys011.set_integration_secret(p_provider text, p_secret text, p_expires_on date)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_id   uuid;
  v_name text := 'sys011_' || p_provider || '_client_secret';
begin
  if not sys011.is_power_admin() then
    raise exception 'permission denied: ต้องเป็น Power Admin' using errcode = '42501';
  end if;
  if length(coalesce(p_secret, '')) < 10 then raise exception 'รหัสลับสั้นเกินไป'; end if;
  if p_expires_on is null or p_expires_on <= current_date then raise exception 'ต้องระบุวันหมดอายุที่ยังไม่ถึง'; end if;
  select secret_vault_id into v_id from sys011.integration_settings where provider = p_provider;
  if not found then raise exception 'ไม่พบการเชื่อมต่อ %', p_provider; end if;
  if v_id is null then
    v_id := vault.create_secret(p_secret, v_name, 'client secret ของ ' || p_provider || ' (ตั้งจากหน้าเว็บ farmerinfo)');
  else
    perform vault.update_secret(v_id, p_secret, v_name, 'client secret ของ ' || p_provider || ' (ตั้งจากหน้าเว็บ farmerinfo)');
  end if;
  update sys011.integration_settings set
    secret_vault_id = v_id, secret_hint = right(p_secret, 4), secret_expires_on = p_expires_on,
    secret_updated_at = now(), secret_updated_by = nullif(auth.jwt()->>'email', '')
  where provider = p_provider;
end $$;

create or replace function sys011.get_integration_config_server(p_provider text)
returns table(tenant_id text, client_id text, client_secret text, site text, library text, folder_path text, secret_expires_on date)
language sql stable security definer set search_path = '' as $$
  select s.tenant_id, s.client_id, d.decrypted_secret, s.site, s.library, s.folder_path, s.secret_expires_on
  from sys011.integration_settings s
  left join vault.decrypted_secrets d on d.id = s.secret_vault_id
  where s.provider = p_provider;
$$;

create or replace function sys011.get_integration_expiry()
returns table(provider text, secret_expires_on date, days_left int)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not sys011.is_power_admin() then return; end if;
  return query
  select s.provider, s.secret_expires_on, (s.secret_expires_on - current_date)::int
  from sys011.integration_settings s where s.secret_expires_on is not null;
end $$;

revoke execute on function sys011.get_integration_settings() from public, anon;
revoke execute on function sys011.save_integration_settings(text, jsonb) from public, anon;
revoke execute on function sys011.set_integration_secret(text, text, date) from public, anon;
revoke execute on function sys011.get_integration_expiry() from public, anon;
revoke execute on function sys011.get_integration_config_server(text) from public, anon, authenticated;
grant execute on function sys011.get_integration_settings() to authenticated;
grant execute on function sys011.save_integration_settings(text, jsonb) to authenticated;
grant execute on function sys011.set_integration_secret(text, text, date) to authenticated;
grant execute on function sys011.get_integration_expiry() to authenticated;
grant execute on function sys011.get_integration_config_server(text) to service_role;
