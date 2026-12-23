// SharePoint กลาง "PQS Apps" — ตัวช่วยฝั่งเซิร์ฟเวอร์ ใช้ร่วมทุกฟีเจอร์ของ farmerinfo (ใบสมัคร / ไฟล์แนบ / ...)
// (อยู่นอก api/ เพื่อไม่ให้ Vercel ทำเป็น endpoint) · คู่มือทีม: docs/SHAREPOINT_FILE_STORAGE.md
//
// ค่าการเชื่อมต่อ: หน้าเว็บ "ตั้งค่า → การเชื่อมต่อ" (sys011.integration_settings + Supabase Vault)
//   + ที่วางไฟล์ของแต่ละฟีเจอร์ = แถวในตาราง sys011.integration_app_targets (appCode เช่น SYS011-ENROLL, SYS011-ATTACH)
//   ยังไม่ได้ตั้งในหน้าเว็บ → ใช้ env (server-only): SHAREPOINT_CLIENT_ID, SHAREPOINT_CLIENT_SECRET, SHAREPOINT_TENANT_ID,
//   SHAREPOINT_SITE, SHAREPOINT_LIBRARY, SHAREPOINT_DRIVE_ID, SHAREPOINT_FOLDER_PATH
import { createClient } from '@supabase/supabase-js';
import crypto from 'node:crypto';

const GRAPH = 'https://graph.microsoft.com/v1.0';
const WRITE_ROLES = ['Power Admin', 'Agri', 'Sourcing'];
const DEFAULTS = {
  tenantId: 'dcdfb43f-400f-42a0-9889-492bdcbf4c56', // pqstarch.com
  site: 'pqstarch.sharepoint.com:/sites/PQSApps',
  library: 'SYS011',
};

export function adminClient() {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error('missing SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY');
  return createClient(url, key, { db: { schema: 'sys011' }, auth: { persistSession: false } });
}

function envConfig(defaultFolder) {
  const clientId = process.env.SHAREPOINT_CLIENT_ID || '';
  const clientSecret = process.env.SHAREPOINT_CLIENT_SECRET || '';
  if (!clientId || !clientSecret) return null;
  return {
    source: 'env',
    tenantId: process.env.SHAREPOINT_TENANT_ID || DEFAULTS.tenantId,
    clientId, clientSecret,
    site: process.env.SHAREPOINT_SITE || DEFAULTS.site,
    library: process.env.SHAREPOINT_LIBRARY || DEFAULTS.library,
    driveId: process.env.SHAREPOINT_DRIVE_ID || '',
    folderPath: process.env.SHAREPOINT_FOLDER_PATH || defaultFolder,
    expiresOn: null,
  };
}

// ค่าจากหน้าเว็บก่อน (cache 60 วิ ต่อ appCode — เปลี่ยน secret ในหน้าเว็บแล้วมีผลภายใน 1 นาที) · ไม่มีค่อยใช้ env
const cfgCache = new Map();
export async function spConfig(appCode, { fresh = false, defaultFolder = '/' } = {}) {
  const hit = cfgCache.get(appCode);
  if (!fresh && hit && hit.at > Date.now() - 60_000) return hit.cfg;
  let cfg = null;
  try {
    const { data } = await adminClient().rpc('get_integration_target_server', { p_app_code: appCode });
    const r = Array.isArray(data) ? data[0] : null;
    if (r?.client_id && r?.client_secret) {
      cfg = {
        source: 'web',
        tenantId: r.tenant_id || DEFAULTS.tenantId,
        clientId: r.client_id, clientSecret: r.client_secret,
        site: r.site || DEFAULTS.site, library: r.library || DEFAULTS.library, driveId: '',
        folderPath: r.root_folder || defaultFolder,
        expiresOn: r.secret_expires_on || null,
      };
    }
  } catch (e) {
    console.error('spConfig: read settings', e);
  }
  cfg = cfg || envConfig(defaultFolder);
  cfgCache.set(appCode, { at: Date.now(), cfg });
  return cfg;
}

export function secretExpired(cfg) {
  return !!(cfg?.expiresOn && new Date(cfg.expiresOn) < new Date(new Date().toDateString()));
}

// token อายุ ~60 นาที · ผูกกับ client id + secret (เปลี่ยน secret = ขอใหม่)
let tokenCache = null;
async function graphToken(cfg) {
  const key = crypto.createHash('sha256').update(`${cfg.tenantId}|${cfg.clientId}|${cfg.clientSecret}`).digest('hex');
  if (tokenCache && tokenCache.key === key && tokenCache.exp > Date.now() + 60_000) return tokenCache.token;
  const res = await fetch(`https://login.microsoftonline.com/${cfg.tenantId}/oauth2/v2.0/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: cfg.clientId,
      client_secret: cfg.clientSecret,
      scope: 'https://graph.microsoft.com/.default',
      grant_type: 'client_credentials',
    }).toString(),
  });
  if (!res.ok) {
    const j = await res.json().catch(() => ({}));
    const code = String(j.error_codes?.[0] ?? '');
    const why = code === '7000215' ? 'client secret ไม่ถูกต้อง'
      : code === '7000222' ? 'client secret หมดอายุ'
      : code === '700016' ? 'ไม่พบแอปตาม Client ID ใน tenant นี้'
      : (j.error || `HTTP ${res.status}`);
    throw new Error('ขอสิทธิ์ Microsoft ไม่สำเร็จ: ' + why);
  }
  const data = await res.json();
  tokenCache = { key, token: data.access_token, exp: Date.now() + (Number(data.expires_in) || 3600) * 1000 };
  return tokenCache.token;
}

// drive id ของไลบรารี: ระบุตรง (env SHAREPOINT_DRIVE_ID) หรือหาจาก /sites/{site}/drives ตามชื่อ URL ไลบรารี (cache)
const driveCache = new Map();
async function driveId(cfg, token) {
  if (cfg.driveId) return cfg.driveId;
  const key = `${cfg.site}|${cfg.library}`;
  if (driveCache.has(key)) return driveCache.get(key);
  const res = await fetch(`${GRAPH}/sites/${cfg.site}:/drives?$select=id,name,webUrl`, { headers: { Authorization: `Bearer ${token}` } });
  if (!res.ok) throw new Error(`เปิดไซต์ ${cfg.site} ไม่ได้ (${res.status}) · ตรวจว่าให้สิทธิ์ Sites.Selected (write) ของแอปบนไซต์นี้แล้ว`);
  const d = await res.json();
  const hit = (d.value || []).find((x) => decodeURIComponent(String(x.webUrl || '')).replace(/\/+$/, '').endsWith('/' + cfg.library));
  if (!hit) throw new Error(`ไม่พบไลบรารี ${cfg.library} ในไซต์ ${cfg.site}`);
  driveCache.set(key, hit.id);
  return hit.id;
}

export const safeName = (s) => String(s || '').replace(/[<>:"/\\|?*#%\u0000-\u001f]/g, '_').replace(/[.\s]+$/, '').trim() || '_';
const encodePath = (p) => p.split('/').map(encodeURIComponent).join('/');

// อัปโหลด (< 4MB · Vercel รับ body ได้ ~4.5MB อยู่แล้ว) → <root>/<subfolders...>/<fileName> · ชื่อซ้ำ = SharePoint ตั้งชื่อใหม่
export async function uploadFile(appCode, subfolders, fileName, buf, contentType, { defaultFolder = '/' } = {}) {
  const cfg = await spConfig(appCode, { defaultFolder });
  if (!cfg) throw new Error('SharePoint ยังไม่ได้ตั้งค่า');
  if (secretExpired(cfg)) throw new Error('รหัสเชื่อมต่อ SharePoint หมดอายุ — แจ้งผู้ดูแลระบบ');
  const token = await graphToken(cfg);
  const drive = await driveId(cfg, token);
  const parts = [...cfg.folderPath.split('/'), ...subfolders].filter(Boolean).map(safeName);
  const path = encodePath('/' + [...parts, safeName(fileName)].join('/'));
  const res = await fetch(`${GRAPH}/drives/${drive}/root:${path}:/content?@microsoft.graph.conflictBehavior=rename`, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': contentType || 'application/octet-stream' },
    body: new Uint8Array(buf),
  });
  if (!res.ok) {
    const t = await res.text().catch(() => '');
    throw new Error(`SharePoint upload failed (${res.status}): ${t.slice(0, 200)}`);
  }
  const d = await res.json();
  if (!d.id) throw new Error('SharePoint ไม่คืนรหัสไฟล์');
  return { itemId: d.id, name: d.name || fileName, size: d.size || buf.length };
}

// ลิงก์ดาวน์โหลดชั่วคราว (~1 ชม.) — คืนให้เฉพาะผู้ใช้ที่ตรวจสิทธิ์แล้วเท่านั้น
export async function downloadUrl(appCode, itemId) {
  const cfg = await spConfig(appCode);
  if (!cfg) throw new Error('SharePoint ยังไม่ได้ตั้งค่า');
  const token = await graphToken(cfg);
  const drive = await driveId(cfg, token);
  const res = await fetch(`${GRAPH}/drives/${drive}/items/${encodeURIComponent(itemId)}?$select=id,@microsoft.graph.downloadUrl`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) throw new Error('SharePoint ตอบ ' + res.status);
  const d = await res.json();
  return d['@microsoft.graph.downloadUrl'] || '';
}

// ปุ่ม "ทดสอบการเชื่อมต่อ" — ขอ token + เปิดไลบรารีจริง ไม่เขียนไฟล์
export async function testSharePoint(appCode) {
  const cfg = await spConfig(appCode, { fresh: true });
  if (!cfg) return { ok: false, message: 'ยังไม่ได้ตั้ง Client ID / Client secret' };
  try {
    const token = await graphToken(cfg);
    const drive = await driveId(cfg, token);
    const res = await fetch(`${GRAPH}/drives/${drive}?$select=name,webUrl`, { headers: { Authorization: `Bearer ${token}` } });
    if (!res.ok) return { ok: false, message: `เปิดไลบรารีไม่ได้ (${res.status})` };
    const d = await res.json();
    return { ok: true, message: `เชื่อมต่อสำเร็จ · ไลบรารี "${d.name}" (${cfg.source === 'web' ? 'ค่าจากหน้าเว็บ' : 'ค่าจาก env'})`, webUrl: d.webUrl || '' };
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : String(e) };
  }
}

// ผู้ใช้จาก Authorization: Bearer <Supabase access token> · ไม่มี header = null
// ตรวจกับ sys011.users จริง (approved + active) — role ใช้ตัดสินสิทธิ์ในแต่ละ API
export async function staffFromRequest(req, admin) {
  const h = req.headers.authorization || '';
  if (!h.startsWith('Bearer ')) return null;
  const { data, error } = await admin.auth.getUser(h.slice(7));
  if (error || !data?.user) return { ok: false };
  const { data: u } = await admin.from('users').select('role,status,active,email').eq('id', data.user.id).maybeSingle();
  if (!u || u.status !== 'approved' || u.active === false) return { ok: false };
  return {
    ok: true, email: u.email || data.user.email || '', role: u.role || '', canWrite: WRITE_ROLES.includes(u.role),
    isPowerAdmin: u.role === 'Power Admin',
    // Audit (SC) = ผู้ตรวจสอบแบบจำกัด PDPA (migration 20261008_audit_sc_role) — ห้ามเห็นใบสมัคร/รูปบัตร/ไฟล์แนบ
    piiMasked: u.role === 'Audit (SC)' || u.role === 'Academic', // Academic = เบลอแบบ SC (14 ธ.ค. 69)
  };
}
