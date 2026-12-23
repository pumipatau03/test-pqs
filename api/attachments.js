// ไฟล์แนบงานสำรวจ (เกษตรกร / ลาน / แปลง / กิจกรรม / ใบสมัคร) — สูงสุด 10 ไฟล์ต่อรายการ
//   POST /api/attachments?entity_type=farmer&entity_id=F-003&name=<ชื่อไฟล์>   body = ไฟล์ดิบ (≤ 4MB)
//        header: Authorization: Bearer <Supabase token> (Power Admin/Agri/Sourcing) · X-Content-Type: <mime เดิม>
//   GET  /api/attachments?id=<attachment_id>  → { url } ลิงก์ชั่วคราว ~1 ชม. (ผู้ใช้ที่อนุมัติ · ไม่ใช่ Audit (SC))
// ไฟล์เก็บ SharePoint กลาง: แถว SYS011-ATTACH (ไลบรารี SYS011 · /Attachments/<ประเภท>/<รหัส>/...)
import crypto from 'node:crypto';
import { adminClient, staffFromRequest, uploadFile, downloadUrl } from '../server/sharepoint.js';

const APP_CODE = 'SYS011-ATTACH';
const MAX_FILES = 10;
const MAX_BYTES = 4 * 1024 * 1024;
const ENTITY = { farmer: ['farmers', 'farmer_id'], yard: ['yards', 'yard_id'], plot: ['plots', 'plot_id'], activity: ['activities', 'activity_id'], enrollment: ['enrollments', 'enroll_id'] };
const ALLOWED_EXT = new Set(['jpg', 'jpeg', 'png', 'webp', 'gif', 'heic', 'heif', 'pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'txt', 'csv']);

async function readBody(req) {
  if (Buffer.isBuffer(req.body)) return req.body;
  const chunks = [];
  let n = 0;
  for await (const c of req) {
    n += c.length;
    if (n > MAX_BYTES) throw Object.assign(new Error('too_big'), { code: 413 });
    chunks.push(c);
  }
  return Buffer.concat(chunks);
}

function stamp(d = new Date()) {
  const t = new Date(d.getTime() + 7 * 3600_000).toISOString(); // เวลาไทย
  return t.slice(0, 10).replace(/-/g, '') + '-' + t.slice(11, 19).replace(/:/g, '');
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  let admin;
  try { admin = adminClient(); } catch (e) {
    console.error('attachments: env', e);
    return res.status(500).json({ error: 'ระบบยังตั้งค่าไม่ครบ' });
  }
  const staff = await staffFromRequest(req, admin).catch(() => null);
  if (!staff?.ok) return res.status(401).json({ error: 'ต้องเข้าสู่ระบบด้วยบัญชีที่อนุมัติแล้ว' });
  if (staff.piiMasked) return res.status(403).json({ error: 'คุณไม่มีสิทธิ์เข้าถึงไฟล์แนบ' });

  try {
    // ---- เปิดไฟล์ ----
    if (req.method === 'GET') {
      const id = String(req.query?.id || '');
      if (!/^[0-9a-f-]{36}$/i.test(id)) return res.status(400).json({ error: 'รหัสไฟล์ไม่ถูกต้อง' });
      const { data: row } = await admin.from('attachments').select('sp_item_id,file_name,deleted_at').eq('attachment_id', id).maybeSingle();
      if (!row || row.deleted_at) return res.status(404).json({ error: 'ไม่พบไฟล์' });
      const url = await downloadUrl(APP_CODE, row.sp_item_id);
      if (!url) return res.status(404).json({ error: 'ไฟล์ใน SharePoint ถูกลบหรือย้าย' });
      return res.status(200).json({ url, name: row.file_name });
    }

    // ---- อัปโหลด ----
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'GET, POST');
      return res.status(405).json({ error: 'Method not allowed' });
    }
    if (!staff.canWrite) return res.status(403).json({ error: 'บัญชีนี้ไม่มีสิทธิ์แนบไฟล์' });
    const type = String(req.query?.entity_type || '');
    const entityId = String(req.query?.entity_id || '').slice(0, 64);
    const name = String(req.query?.name || '').trim().slice(0, 150);
    if (!ENTITY[type] || !entityId) return res.status(400).json({ error: 'ระบุรายการที่จะแนบไม่ถูกต้อง' });
    const ext = (name.split('.').pop() || '').toLowerCase();
    if (!name || !ALLOWED_EXT.has(ext)) return res.status(400).json({ error: `ไม่รองรับไฟล์ .${ext || '?'} (รองรับรูปภาพ, PDF, Word, Excel, PowerPoint, txt, csv)` });

    const [table, col] = ENTITY[type];
    const { data: ent } = await admin.from(table).select(col).eq(col, entityId).maybeSingle();
    if (!ent) return res.status(404).json({ error: 'ไม่พบรายการที่จะแนบไฟล์' });

    const { count } = await admin.from('attachments').select('attachment_id', { count: 'exact', head: true })
      .eq('entity_type', type).eq('entity_id', entityId).is('deleted_at', null);
    if ((count ?? 0) >= MAX_FILES) return res.status(409).json({ error: `แนบได้สูงสุด ${MAX_FILES} ไฟล์ต่อรายการ` });

    let buf;
    try { buf = await readBody(req); } catch (e) {
      if (e?.code === 413) return res.status(413).json({ error: 'ไฟล์ใหญ่เกิน 4MB' });
      throw e;
    }
    if (!buf?.length) return res.status(400).json({ error: 'ไฟล์ว่าง' });
    if (buf.length > MAX_BYTES) return res.status(413).json({ error: 'ไฟล์ใหญ่เกิน 4MB' });

    const mime = String(req.headers['x-content-type'] || 'application/octet-stream').slice(0, 100);
    const up = await uploadFile(APP_CODE, [type, entityId], `${stamp()}_${name}`, buf, mime, { defaultFolder: '/Attachments' });
    const { data: row, error } = await admin.from('attachments').insert({
      entity_type: type, entity_id: entityId, file_name: name, content_type: mime, size_bytes: buf.length,
      sp_item_id: up.itemId, sha256: crypto.createHash('sha256').update(buf).digest('hex'), uploaded_by: staff.email,
    }).select('attachment_id,file_name,content_type,size_bytes,uploaded_by,uploaded_at').single();
    if (error) {
      // ชนเพดาน 10 ไฟล์พร้อมกัน (trigger) — ไฟล์ขึ้น SharePoint แล้วแต่ไม่บันทึก
      console.error('attachments: insert', error);
      return res.status(409).json({ error: error.message.includes('10') ? `แนบได้สูงสุด ${MAX_FILES} ไฟล์ต่อรายการ` : 'บันทึกไฟล์แนบไม่สำเร็จ' });
    }
    return res.status(200).json(row);
  } catch (e) {
    console.error('attachments:', e);
    return res.status(500).json({ error: 'ดำเนินการไม่สำเร็จ กรุณาลองใหม่' });
  }
}
