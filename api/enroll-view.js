// GET /api/enroll-view?t=<view_token> — ใบสมัครแบบปิดบังบางส่วน สำหรับคนที่สแกน QR บนรูป/PDF ใบสมัคร
// ไม่ต้องล็อกอิน: กุญแจคือ view_token สุ่ม 122 บิต (เดาไม่ได้ ต่างจากรหัส MD-xxxx ที่เรียงเลข)
// ปิดบัง: เลขบัตรเหลือ 3 ตัวท้าย · เบอร์โทรเหลือ 4 ตัวท้าย · ไม่ส่งบ้านเลขที่ · ไม่ส่งรูปบัตร · ไม่ส่งเบอร์เจ้าหน้าที่
// (รูป/PDF ถูกส่งต่อทาง LINE ได้ ข้อมูลบนนั้นจึงต้องปิดบังเท่ากับหน้านี้ — ดู src/lib/enrollCard.ts)
import { adminClient } from '../server/enroll.js';

const maskId = (s) => (/^\d{13}$/.test(s || '') ? `x-xxxx-xxxxx-${s.slice(10, 12)}-${s[12]}` : '');
const maskPhone = (s) => (s && s.length >= 9 ? `${s.slice(0, 2)}x-xxx-${s.slice(-4)}` : '');

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Method not allowed' });
  }
  const t = String(req.query?.t || '');
  if (!/^[0-9a-f]{32}$/.test(t)) return res.status(400).json({ error: 'ลิงก์ไม่ถูกต้อง' });

  try {
    const { data: r, error } = await adminClient().from('enrollments')
      .select('enroll_id,created_at,status,source,helper_name,helper_org,full_name,id_card,age,phone,addr_moo,addr_subdistrict,addr_district,applicant_type,volunteer_moo,volunteer_subdistrict,plot_moo,plot_subdistrict,plot_district,plot_area_rai,plot_lat,plot_lng,farmer_registered,plot_readiness,irrigation,water_sources,plan_type,request_rai,certify,consent_project,consent_media,eval_plan_type,eval_rai,eval_stems,eval_fail_reason,view_token')
      .eq('view_token', t).maybeSingle();
    if (error) throw error;
    if (!r) return res.status(404).json({ error: 'ไม่พบใบสมัคร' });
    const { id_card, phone, ...rest } = r;
    return res.status(200).json({ ...rest, id_card_masked: maskId(id_card), phone_masked: maskPhone(phone) });
  } catch (e) {
    console.error('enroll-view:', e);
    return res.status(500).json({ error: 'โหลดใบสมัครไม่สำเร็จ' });
  }
}
