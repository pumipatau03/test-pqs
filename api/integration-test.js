// POST /api/integration-test — ปุ่ม "ทดสอบการเชื่อมต่อ" ในหน้า ตั้งค่า → การเชื่อมต่อ (Power Admin)
// ขอ token Microsoft + เปิดไลบรารี SharePoint จริงด้วยค่าล่าสุด (ไม่เขียนไฟล์) · ตอบ { ok, message }
import { adminClient, staffFromRequest, testSharePoint } from '../server/enroll.js';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed' });
  }
  try {
    const staff = await staffFromRequest(req, adminClient());
    if (!staff?.ok || !staff.isPowerAdmin) return res.status(403).json({ error: 'เฉพาะ Power Admin' });
    return res.status(200).json(await testSharePoint());
  } catch (e) {
    console.error('integration-test:', e);
    return res.status(500).json({ ok: false, message: 'ทดสอบไม่สำเร็จ (ระบบ)' });
  }
}
