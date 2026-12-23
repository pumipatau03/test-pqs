// POST /api/enroll-submit — ส่งใบสมัครโครงการ "มันดีไม่มีด่าง" (มุกดาหารโมเดล)
// body JSON: { form: {...}, photo: 'data:image/jpeg;base64,...', hp: '' }
//   - เกษตรกรกรอกเอง: ไม่ต้องล็อกอิน (จำกัด 10 ใบ / 15 นาที / IP)
//   - เจ้าหน้าที่ภาคสนามกรอกแทน (คนนอก สแกน QR เดียวกัน): ไม่ต้องล็อกอิน · ต้องใส่ชื่อ/หน่วยงาน/เบอร์
//     + ติ๊กยืนยันว่าอ่านความยินยอมให้เกษตรกรฟังแล้ว (จำกัด 30 ใบ / 15 นาที / IP — คนเดียวกรอกหลายราย)
//   - เจ้าหน้าที่กรอกแทน: ส่ง Authorization: Bearer <Supabase access token> · role Power Admin/Agri/Sourcing
// ลำดับ: ตรวจข้อมูล → กันเลขบัตรซ้ำ → insert (ได้รหัส MD-xxxx) → อัปรูปบัตร SharePoint → บันทึก item id
//        อัปรูปไม่สำเร็จ = ลบแถวทิ้ง (ไม่มีใบสมัครที่ไม่มีรูปบัตร)
import crypto from 'node:crypto';
import { adminClient, enrollOpen, staffFromRequest, uploadIdPhoto, clientIpHash, thaiIdValid } from '../server/enroll.js';

const APPLICANT_TYPES = ['เกษตรกรทั่วไป', 'ลูกไร่ บ.PQS', 'อกม.'];
const READINESS = ['รอเก็บเกี่ยวพืช', 'พื้นที่ว่างเปล่า', 'ไถเตรียมดินแล้ว', 'ยังไม่เตรียมดิน'];
const IRRIGATION = ['ในเขตชลประทาน', 'นอกเขตชลประทาน'];
const WATER = ['น้ำบาดาล', 'บ่อน้ำ', 'น้ำฝน'];
const MAX_PHOTO = 3 * 1024 * 1024;

const str = (v, max = 200) => (v == null ? '' : String(v).trim().slice(0, max));
const num = (v) => (v === '' || v == null || !Number.isFinite(Number(v)) ? null : Number(v));

function validate(f) {
  const errs = [];
  const out = {
    full_name: str(f.full_name, 120),
    id_card: str(f.id_card).replace(/\D/g, ''),
    age: num(f.age),
    phone: str(f.phone).replace(/\D/g, ''),
    addr_house_no: str(f.addr_house_no, 40),
    addr_moo: str(f.addr_moo, 10),
    addr_subdistrict: str(f.addr_subdistrict, 80),
    addr_district: str(f.addr_district, 80),
    home_lat: num(f.home_lat),
    home_lng: num(f.home_lng),
    applicant_type: str(f.applicant_type),
    volunteer_moo: str(f.volunteer_moo, 10),
    volunteer_subdistrict: str(f.volunteer_subdistrict, 80),
    plot_moo: str(f.plot_moo, 10),
    plot_subdistrict: str(f.plot_subdistrict, 80),
    plot_district: str(f.plot_district, 80),
    plot_area_rai: num(f.plot_area_rai),
    plot_lat: num(f.plot_lat),
    plot_lng: num(f.plot_lng),
    farmer_registered: f.farmer_registered === true,
    plot_readiness: str(f.plot_readiness),
    irrigation: str(f.irrigation) || null,
    water_sources: Array.isArray(f.water_sources) ? f.water_sources.map((w) => str(w)).filter((w) => WATER.includes(w)) : [],
    plan_type: num(f.plan_type),
    request_rai: num(f.request_rai),
    certify: f.certify === true,
    consent_project: f.consent_project === true,
    consent_media: f.consent_media === true,
    consent_version: str(f.consent_version, 40),
    watermark_text: str(f.watermark_text, 300),
    helper_name: str(f.helper_name, 120),
    helper_org: str(f.helper_org, 120),
    helper_phone: str(f.helper_phone).replace(/\D/g, ''),
    helper_attest: f.helper_attest === true,
  };
  const helper = f.filler === 'helper';
  if (helper) {
    if (out.helper_name.length < 3) errs.push('ชื่อเจ้าหน้าที่ผู้กรอก');
    if (out.helper_org.length < 2) errs.push('หน่วยงานของเจ้าหน้าที่');
    if (!/^0\d{8,9}$/.test(out.helper_phone)) errs.push('เบอร์โทรเจ้าหน้าที่');
    if (!out.helper_attest) errs.push('การยืนยันของเจ้าหน้าที่ผู้กรอกแทน');
  } else {
    out.helper_name = ''; out.helper_org = ''; out.helper_phone = ''; out.helper_attest = false;
  }
  if (out.full_name.length < 3) errs.push('ชื่อ-นามสกุล');
  if (!thaiIdValid(out.id_card)) errs.push('เลขบัตรประชาชน (13 หลัก ไม่ถูกต้อง)');
  if (out.age != null && (out.age < 15 || out.age > 120)) errs.push('อายุ');
  if (!/^0\d{8,9}$/.test(out.phone)) errs.push('เบอร์โทรศัพท์');
  if (!out.addr_district || !out.addr_subdistrict) errs.push('ที่อยู่ (อำเภอ/ตำบล)');
  if (!APPLICANT_TYPES.includes(out.applicant_type)) errs.push('สถานะผู้สมัคร');
  if (!out.plot_district || !out.plot_subdistrict) errs.push('ที่ตั้งแปลง (อำเภอ/ตำบล)');
  if (!(out.plot_area_rai > 0)) errs.push('พื้นที่ปลูก (ไร่)');
  if (out.plot_lat == null || out.plot_lng == null || out.plot_lat < 5 || out.plot_lat > 21 || out.plot_lng < 97 || out.plot_lng > 106) errs.push('พิกัดแปลง (ปักหมุดบนแผนที่)');
  if (!READINESS.includes(out.plot_readiness)) errs.push('ความพร้อมแปลงปลูก');
  if (out.irrigation && !IRRIGATION.includes(out.irrigation)) errs.push('แหล่งน้ำ');
  if (out.plan_type !== 1 && out.plan_type !== 2) errs.push('ประเภทโครงการ (แบบที่ 1/2)');
  const maxRai = out.plan_type === 1 ? 1 : 10;
  if (!(out.request_rai > 0) || out.request_rai > maxRai) errs.push(`จำนวนไร่ที่ขอรับ (แบบที่ ${out.plan_type || '-'} ไม่เกิน ${maxRai} ไร่)`);
  if (out.request_rai > 0 && out.plot_area_rai > 0 && out.request_rai > out.plot_area_rai) errs.push('จำนวนไร่ที่ขอรับเกินพื้นที่ปลูก');
  if (!out.certify) errs.push('การรับรองข้อมูล');
  if (!out.consent_project) errs.push('ความยินยอมให้ใช้ข้อมูลเพื่อโครงการ');
  if (!out.consent_version || !out.watermark_text) errs.push('ข้อมูลความยินยอม/ลายน้ำ');
  if (out.applicant_type !== 'อกม.') { out.volunteer_moo = ''; out.volunteer_subdistrict = ''; }
  return { out, errs };
}

function decodePhoto(dataUrl) {
  const m = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl || ''));
  if (!m) return null;
  const buf = Buffer.from(m[1], 'base64');
  if (buf.length < 10_000 || buf.length > MAX_PHOTO) return null;
  if (buf[0] !== 0xff || buf[1] !== 0xd8 || buf[2] !== 0xff) return null; // JPEG จริง
  return buf;
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed' });
  }
  const gate = await enrollOpen();
  if (!gate.open) return res.status(503).json({ error: `ยังไม่เปิดรับสมัคร: ${gate.reason}` });

  const body = req.body && typeof req.body === 'object' ? req.body : {};
  if (body.hp) return res.status(400).json({ error: 'คำขอไม่ถูกต้อง' }); // ช่องดักบอท (คนไม่เห็น)

  const { out, errs } = validate(body.form || {});
  if (errs.length) return res.status(400).json({ error: 'กรุณาตรวจสอบ: ' + errs.join(', ') });
  const photo = decodePhoto(body.photo);
  if (!photo) return res.status(400).json({ error: 'รูปบัตรประชาชนไม่ถูกต้อง (ต้องเป็น JPEG ที่ถ่ายจากฟอร์ม ไม่เกิน 3MB)' });

  let admin;
  try { admin = adminClient(); } catch (e) {
    console.error('enroll-submit: env', e);
    return res.status(500).json({ error: 'ระบบยังตั้งค่าไม่ครบ' });
  }

  // เจ้าหน้าที่กรอกแทน (มี token) หรือเกษตรกรกรอกเอง
  const staff = await staffFromRequest(req, admin).catch(() => ({ ok: false }));
  if (staff && (!staff.ok || !staff.canWrite)) return res.status(403).json({ error: 'บัญชีนี้ไม่มีสิทธิ์กรอกใบสมัครแทนเกษตรกร' });
  const ipHash = clientIpHash(req);

  try {
    // ล็อกอินกรอกในแอป = ไม่ใช่เจ้าหน้าที่ภาคสนาม (ตัดช่องผู้กรอกแทนทิ้ง ใช้อีเมลบัญชีแทน)
    const fieldHelper = !staff && !!out.helper_name;
    if (staff) Object.assign(out, { helper_name: '', helper_org: '', helper_phone: '', helper_attest: false });
    if (!staff) {
      const since = new Date(Date.now() - 15 * 60 * 1000).toISOString();
      const { count } = await admin.from('enrollments').select('enroll_id', { count: 'exact', head: true })
        .eq('client_ip_hash', ipHash).gte('created_at', since);
      if ((count ?? 0) >= (fieldHelper ? 30 : 10)) return res.status(429).json({ error: 'ส่งใบสมัครถี่เกินไป กรุณารอสักครู่แล้วลองใหม่' });
    }

    const { data: dup } = await admin.from('enrollments').select('enroll_id').eq('id_card', out.id_card).neq('status', 'ยกเลิก').limit(1);
    if (dup && dup.length) return res.status(409).json({ error: 'เลขบัตรประชาชนนี้มีใบสมัครอยู่แล้ว หากต้องการแก้ไขโปรดติดต่อเจ้าหน้าที่ส่งเสริม PQS' });

    const row = {
      ...out,
      helper_name: out.helper_name || null,
      helper_org: out.helper_org || null,
      helper_phone: out.helper_phone || null,
      source: staff ? 'เจ้าหน้าที่กรอกแทน' : fieldHelper ? 'เจ้าหน้าที่ภาคสนามกรอกแทน' : 'เกษตรกรกรอกเอง',
      staff_email: staff ? staff.email : null,
      client_ip_hash: ipHash,
      user_agent: str(req.headers['user-agent'], 300),
      id_photo_sha256: crypto.createHash('sha256').update(photo).digest('hex'),
    };
    const { data: ins, error: insErr } = await admin.from('enrollments').insert(row).select('enroll_id,view_token').single();
    if (insErr) {
      if (insErr.code === '23505') return res.status(409).json({ error: 'เลขบัตรประชาชนนี้มีใบสมัครอยู่แล้ว หากต้องการแก้ไขโปรดติดต่อเจ้าหน้าที่ส่งเสริม PQS' });
      throw insErr;
    }
    const enrollId = ins.enroll_id;

    try {
      const up = await uploadIdPhoto(enrollId, photo);
      const { error: upErr } = await admin.from('enrollments')
        .update({ id_photo_item_id: up.itemId, id_photo_name: up.name, id_photo_size: up.size })
        .eq('enroll_id', enrollId);
      if (upErr) throw upErr;
    } catch (e) {
      console.error('enroll-submit: photo upload', e);
      await admin.from('enrollments').delete().eq('enroll_id', enrollId);
      return res.status(502).json({ error: 'บันทึกรูปบัตรไม่สำเร็จ กรุณาลองใหม่อีกครั้ง' });
    }
    return res.status(200).json({ enroll_id: enrollId, view_token: ins.view_token });
  } catch (e) {
    console.error('enroll-submit:', e);
    return res.status(500).json({ error: 'บันทึกใบสมัครไม่สำเร็จ กรุณาลองใหม่อีกครั้ง' });
  }
}
