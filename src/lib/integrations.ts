// การเชื่อมต่อระบบภายนอก (ตอนนี้: SharePoint ไซต์กลาง "PQS Apps") — หน้า ตั้งค่า → การเชื่อมต่อ (Power Admin)
// ค่าทั่วไปอ่าน/แก้ผ่าน RPC · client secret "เขียนอย่างเดียว" (เก็บ Supabase Vault · หน้าเว็บเห็นแค่ 4 ตัวท้าย)
import { supabase } from './supabase';

export type IntegrationSettings = {
  provider: string; tenant_id: string | null; client_id: string | null; site: string | null; library: string | null;
  folder_path: string | null; has_secret: boolean; secret_hint: string | null; secret_expires_on: string | null;
  secret_updated_at: string | null; secret_updated_by: string | null; notes: string | null;
  updated_at: string | null; updated_by: string | null;
};

// เตือนก่อนหมดอายุ (วัน)
export const EXPIRY_WARN_DAYS = 30;
export const EXPIRY_DANGER_DAYS = 7;

export async function getIntegrationSettings(): Promise<IntegrationSettings[]> {
  const { data, error } = await supabase.rpc('get_integration_settings');
  if (error) throw new Error(error.message);
  return (data ?? []) as IntegrationSettings[];
}

export async function saveIntegrationSettings(provider: string, p: Pick<IntegrationSettings, 'tenant_id' | 'client_id' | 'site' | 'library' | 'folder_path' | 'notes'>): Promise<void> {
  const { error } = await supabase.rpc('save_integration_settings', { p_provider: provider, p });
  if (error) throw new Error(error.message);
}

export async function setIntegrationSecret(provider: string, secret: string, expiresOn: string): Promise<void> {
  const { error } = await supabase.rpc('set_integration_secret', { p_provider: provider, p_secret: secret, p_expires_on: expiresOn });
  if (error) throw new Error(error.message);
}

export type IntegrationExpiry = { provider: string; secret_expires_on: string; days_left: number };
export async function getIntegrationExpiry(): Promise<IntegrationExpiry[]> {
  const { data, error } = await supabase.rpc('get_integration_expiry');
  if (error) throw new Error(error.message);
  return (data ?? []) as IntegrationExpiry[];
}

export async function testIntegration(): Promise<{ ok: boolean; message: string; webUrl?: string }> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error('ต้องเข้าสู่ระบบก่อน');
  const res = await fetch('/api/integration-test', { method: 'POST', headers: { Authorization: `Bearer ${token}` } });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((j as { error?: string }).error || `ระบบตอบ ${res.status}`);
  return j as { ok: boolean; message: string; webUrl?: string };
}

// ที่วางไฟล์ของแต่ละแอป (ไซต์กลางเดียวกัน → ไลบรารีของแอป → โฟลเดอร์ราก → โฟลเดอร์ย่อยตามงาน)
export type IntegrationTarget = {
  app_code: string; app_name: string; provider: string; library: string; root_folder: string;
  used_for: string | null; reads_central: boolean; updated_at: string | null; updated_by: string | null;
};
export async function getIntegrationTargets(): Promise<IntegrationTarget[]> {
  const { data, error } = await supabase.rpc('get_integration_targets');
  if (error) throw new Error(error.message);
  return (data ?? []) as IntegrationTarget[];
}
export async function saveIntegrationTarget(appCode: string, p: Pick<IntegrationTarget, 'library' | 'root_folder' | 'used_for'>): Promise<void> {
  const { error } = await supabase.rpc('save_integration_target', { p_app_code: appCode, p });
  if (error) throw new Error(error.message);
}

export function daysLeft(dateStr: string | null): number | null {
  if (!dateStr) return null;
  const d = new Date(dateStr + 'T00:00:00');
  const today = new Date(new Date().toDateString());
  return Math.round((d.getTime() - today.getTime()) / 86400000);
}
