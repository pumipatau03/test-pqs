// check-access — portal ถามก่อนโชว์ tile Farmer Info ว่า email นี้มีสิทธิ์ใช้ไหม
// POST { email } · header: Authorization: Bearer <FARMER_SSO_SECRET> (server-to-server)
// ตอบ { hasAccess: boolean } เท่านั้น — ไม่ leak role/รายละเอียด
// "มีสิทธิ์" = ตรงกับ gate ตอน login เว็บนี้: users.status='approved' และ active !== false
// env (server-only): FARMER_SSO_SECRET, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY
import { createClient } from '@supabase/supabase-js';
import crypto from 'node:crypto';

// เทียบ secret แบบ timing-safe (กัน timing attack · กันความยาวต่างกัน throw)
function safeEqual(a, b) {
  const ba = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  if (ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const secret = process.env.FARMER_SSO_SECRET;
  const url = process.env.SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!secret || !url || !serviceKey) {
    console.error('check-access: missing required env var');
    return res.status(500).json({ error: 'Server misconfigured' });
  }

  // ตรวจ bearer secret
  const auth = req.headers.authorization || '';
  const bearer = auth.startsWith('Bearer ') ? auth.slice(7) : '';
  if (!bearer || !safeEqual(bearer, secret)) {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  const email = req.body?.email;
  if (!email || typeof email !== 'string') {
    return res.status(400).json({ error: 'Missing email' });
  }

  try {
    const admin = createClient(url, serviceKey, { db: { schema: 'sys011' }, auth: { persistSession: false } });
    // เทียบด้วย eq + toLowerCase ไม่ใช่ ilike
    //
    // ilike รับ "pattern" ไม่ใช่ค่าคงที่ — `_` และ `%` ในอีเมลกลายเป็นไวลด์การ์ดทันที
    // (ตรวจแล้ว: 4 ใน 9 อีเมลในตารางมี `_` อยู่จริง) `a_b@x.com` จึงแมตช์ `axb@x.com` ได้
    // พอรวมกับ .limit(1) เดิม = มีโอกาสอ่านสถานะของ "คนอื่น" มาตอบว่ามีสิทธิ์/ไม่มีสิทธิ์
    // อีเมลทุกแถวเก็บเป็นตัวพิมพ์เล็กไม่มีช่องว่างอยู่แล้ว (ตรวจแล้ว) eq จึงพอ
    //
    // ไม่ใช้ .limit(1).maybeSingle() เพราะตารางมีอีเมลซ้ำจริง (เจอ 1 อีเมลมี 2 แถว)
    // การหยิบมาแถวเดียวแบบไม่เจาะจงทำให้คำตอบไม่แน่นอนถ้าสองแถวสถานะไม่ตรงกัน
    // ใช้เกณฑ์เดียวกับ gate ตอน login (src/App.tsx): approved และ active ไม่เป็น false
    const { data, error } = await admin
      .from('users')
      .select('status,active')
      .eq('email', email.trim().toLowerCase());
    if (error) { console.error('check-access: query failed', error); return res.status(500).json({ error: 'Query failed' }); }
    const hasAccess = (data ?? []).some((u) => u.status === 'approved' && u.active !== false);
    return res.status(200).json({ hasAccess });
  } catch (e) {
    console.error('check-access:', e);
    return res.status(500).json({ error: 'Query failed' });
  }
}
