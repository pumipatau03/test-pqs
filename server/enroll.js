// ตัวช่วยฝั่งเซิร์ฟเวอร์ของใบสมัครโครงการ "มันดีไม่มีด่าง" — ใช้ใน api/enroll-*.js, api/integration-test.js
// SharePoint ใช้โมดูลกลาง server/sharepoint.js · ที่วางไฟล์ = แถว SYS011-ENROLL (ไลบรารี SYS011 · /MandeeMukdahan)
// env: ENROLL_OPEN=false ปิดรับสมัครชั่วคราว
import crypto from 'node:crypto';
import { adminClient, staffFromRequest, spConfig, secretExpired, uploadFile, downloadUrl, testSharePoint as spTest, safeName } from './sharepoint.js';

export { adminClient, staffFromRequest };

const APP_CODE = 'SYS011-ENROLL';
const DEFAULT_FOLDER = '/MandeeMukdahan';

export async function enrollOpen() {
  if (process.env.ENROLL_OPEN === 'false') return { open: false, reason: 'ปิดรับสมัครชั่วคราว' };
  const cfg = await spConfig(APP_CODE, { defaultFolder: DEFAULT_FOLDER });
  if (!cfg) return { open: false, reason: 'ระบบเก็บไฟล์ (SharePoint) ยังไม่ได้ตั้งค่า' };
  if (secretExpired(cfg)) return { open: false, reason: 'รหัสเชื่อมต่อ SharePoint หมดอายุ — แจ้งผู้ดูแลระบบ' };
  return { open: true, reason: '' };
}

// รูปบัตร (ฝังลายน้ำจากเครื่องผู้สมัครแล้ว) → <root>/<enroll_id>/<enroll_id>_idcard.jpg
export function uploadIdPhoto(enrollId, buf) {
  return uploadFile(APP_CODE, [safeName(enrollId)], `${safeName(enrollId)}_idcard.jpg`, buf, 'image/jpeg', { defaultFolder: DEFAULT_FOLDER });
}

export function idPhotoDownloadUrl(itemId) {
  return downloadUrl(APP_CODE, itemId);
}

// ปุ่มทดสอบในหน้าการเชื่อมต่อ — ทดสอบด้วยที่วางไฟล์ของใบสมัคร
export function testSharePoint() {
  return spTest(APP_CODE);
}

export function clientIpHash(req) {
  const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket?.remoteAddress || '';
  return crypto.createHash('sha256').update(`enroll:${ip}:${process.env.SUPABASE_SERVICE_ROLE_KEY || ''}`).digest('hex').slice(0, 32);
}

export function thaiIdValid(id) {
  if (!/^\d{13}$/.test(id)) return false;
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += Number(id[i]) * (13 - i);
  return (11 - (sum % 11)) % 10 === Number(id[12]);
}
