// GET /api/enroll-status — หน้าใบสมัครสาธารณะถามก่อนแสดงฟอร์ม
// ตอบ { open, reason, locations } · locations = อำเภอ/ตำบล จ.มุกดาหาร (คนไม่ล็อกอินอ่าน sys011.locations ตรงไม่ได้)
import { adminClient, enrollOpen } from '../server/enroll.js';

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Method not allowed' });
  }
  const { open, reason } = await enrollOpen();
  let locations = [];
  try {
    const { data, error } = await adminClient()
      .from('locations')
      .select('district,subdistrict')
      .eq('province', 'มุกดาหาร')
      .order('district')
      .order('subdistrict');
    if (error) throw error;
    locations = (data || []).filter((l) => l.district && l.subdistrict).map((l) => ({ d: l.district, s: l.subdistrict }));
  } catch (e) {
    console.error('enroll-status: locations', e);
  }
  res.setHeader('Cache-Control', 'public, s-maxage=60, stale-while-revalidate=300');
  return res.status(200).json({ open, reason, locations });
}
