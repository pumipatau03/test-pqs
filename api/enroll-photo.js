// GET /api/enroll-photo?id=MD-0001 — เจ้าหน้าที่ (approved + active ใน sys011.users) ขอลิงก์ดูรูปบัตรประชาชน
// header: Authorization: Bearer <Supabase access token> · ตอบ { url } = ลิงก์ชั่วคราวของ SharePoint (~1 ชม.)
import { adminClient, staffFromRequest, idPhotoDownloadUrl } from '../server/enroll.js';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Method not allowed' });
  }
  const id = String(req.query?.id || '');
  if (!/^MD-\d{4,}$/.test(id)) return res.status(400).json({ error: 'รหัสใบสมัครไม่ถูกต้อง' });

  try {
    const admin = adminClient();
    const staff = await staffFromRequest(req, admin);
    if (!staff?.ok) return res.status(401).json({ error: 'ต้องเข้าสู่ระบบด้วยบัญชีเจ้าหน้าที่ที่อนุมัติแล้ว' });
    if (staff.piiMasked) return res.status(403).json({ error: 'คุณไม่มีสิทธิ์เข้าถึงข้อมูลนี้' });

    const { data: row, error } = await admin.from('enrollments').select('id_photo_item_id').eq('enroll_id', id).maybeSingle();
    if (error) throw error;
    if (!row?.id_photo_item_id) return res.status(404).json({ error: 'ไม่พบรูปบัตรของใบสมัครนี้' });

    const url = await idPhotoDownloadUrl(row.id_photo_item_id);
    if (!url) return res.status(404).json({ error: 'ไฟล์ใน SharePoint ถูกลบหรือย้าย' });
    return res.status(200).json({ url });
  } catch (e) {
    console.error('enroll-photo:', e);
    return res.status(500).json({ error: 'เปิดรูปบัตรไม่สำเร็จ' });
  }
}
