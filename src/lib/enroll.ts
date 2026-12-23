// ใบสมัครโครงการ "มันดีไม่มีด่าง" (มุกดาหารโมเดล) — ฝั่งหน้าเว็บ
// ส่งใบสมัคร/ดูรูปบัตร ผ่าน /api/enroll-* (server ถือ service role + SharePoint)
// รายการ + บันทึกผลประเมิน อ่าน/เขียนผ่าน Supabase (RLS + RPC sys011.evaluate_enrollment)
import { supabase } from './supabase';

export const PROGRAM_TITLE = 'โครงการ "มันดีไม่มีด่าง" (มุกดาหารโมเดล)';
export const FORM_TITLE = 'แบบฟอร์มประเมินความพร้อมเกษตรกรขอรับมอบต้นพันธุ์มันสำปะหลัง';
export const PARTNERS = 'ความร่วมมือระหว่าง สำนักงานเกษตรจังหวัดมุกดาหาร และ บริษัท พรีเมียร์ ควอลิตี้ สตาร์ช จำกัด (มหาชน)';

export const APPLICANT_TYPES = ['เกษตรกรทั่วไป', 'ลูกไร่ บ.PQS', 'อกม.'] as const;
export const READINESS = ['รอเก็บเกี่ยวพืช', 'พื้นที่ว่างเปล่า', 'ไถเตรียมดินแล้ว', 'ยังไม่เตรียมดิน'] as const;
export const IRRIGATION = ['ในเขตชลประทาน', 'นอกเขตชลประทาน'] as const;
export const WATER_SOURCES = ['น้ำบาดาล', 'บ่อน้ำ', 'น้ำฝน'] as const;
export const PLANS = [
  { type: 1, label: 'แบบที่ 1: พันธุ์ต้านทานโรคใบด่าง', maxRai: 1, cond: 'คืนต้นพันธุ์ 500 ต้น/ไร่ หลังเก็บเกี่ยว' },
  { type: 2, label: 'แบบที่ 2: พันธุ์ทนทานโรคใบด่าง', maxRai: 10, cond: 'คืนต้นพันธุ์ 50% ของทั้งหมด หลังเก็บเกี่ยว' },
] as const;
// ชื่อนิติบุคคลเต็มตามทะเบียน — ข้อความที่มีผลทางกฎหมาย (เงื่อนไข/ความยินยอม) ใช้ชื่อนี้ ไม่ใช้ตัวย่อ PQS
export const COMPANY_LEGAL_NAME = 'บริษัท พรีเมียร์ ควอลิตี้ สตาร์ช จำกัด (มหาชน)';
export const PROGRAM_NOTE =
  `เกษตรกรยินยอมให้ อาสาสมัครเกษตรหมู่บ้าน (อกม.) และเจ้าหน้าที่ส่งเสริมของ ${COMPANY_LEGAL_NAME} เข้าติดตามประเมินแปลง และกำกับดูแลการเก็บเกี่ยว/ส่งคืนท่อนพันธุ์ ผลผลิตมันสำปะหลังทั้งหมดต้องส่งมอบให้แก่ ${COMPANY_LEGAL_NAME} เท่านั้น`;

// ---- ความยินยอม (PDPA) — เปลี่ยนข้อความเมื่อไหร่ ต้องเปลี่ยน CONSENT_VERSION ด้วย (เก็บคู่กับใบสมัคร) ----
export const CONSENT_VERSION = 'mandee-2569-v3'; // v2 (8 ต.ค. 69): ชื่อบริษัทเต็ม · v3 (22 ต.ค. 69): วัตถุประสงค์กว้างขึ้น — พัฒนาธุรกิจ/พัฒนาเกษตรกร/วางแผนธุรกิจ/วิจัยกับพันธมิตร
export const CERTIFY_TEXT = 'ข้าพเจ้าขอรับรองว่าข้อมูลข้างต้นเป็นความจริงทุกประการ และยินยอมปฏิบัติตามเงื่อนไขของโครงการทุกประการ';
export const CONSENT_PROJECT_TEXT =
  `ข้าพเจ้ายินยอมให้ ${COMPANY_LEGAL_NAME} และสำนักงานเกษตรจังหวัดมุกดาหาร เก็บรวบรวมและใช้ข้อมูลในแบบฟอร์มนี้ รวมถึงสำเนาบัตรประชาชนและพิกัดแปลง เพื่อพิจารณาการเข้าร่วมโครงการ ติดตามประเมินแปลง และกำกับดูแลการเก็บเกี่ยว/ส่งคืนท่อนพันธุ์ตามเงื่อนไขของโครงการ รวมถึงใช้ในโครงการและกิจกรรมอื่นของบริษัทที่เกี่ยวกับการพัฒนาธุรกิจ การส่งเสริมและพัฒนาเกษตรกร และการออกแบบวางแผนธุรกิจ เช่น การวิเคราะห์ผลผลิต การวางแผนรับซื้อ และการศึกษาวิจัยร่วมกับหน่วยงานพันธมิตร`;
export const CONSENT_MEDIA_TEXT =
  'ยินยอมให้ใช้ชื่อ ภาพถ่าย และภาพแปลงของข้าพเจ้า ในการประชาสัมพันธ์กิจกรรมและสื่อของโครงการ (ไม่บังคับ — ไม่ยินยอมก็สมัครได้ตามปกติ)';
export const PRIVACY_NOTICE = [
  'ข้อมูลที่เก็บ: ข้อมูลในแบบฟอร์ม (ชื่อ เลขบัตรประชาชน อายุ เบอร์โทร ที่อยู่ ข้อมูลแปลงและพิกัด) และรูปบัตรประชาชนที่ฝังลายน้ำ',
  'ใช้เพื่อ: พิจารณาคุณสมบัติ ติดตามประเมินแปลง และกำกับดูแลการเก็บเกี่ยว/ส่งคืนท่อนพันธุ์ ตามเงื่อนไขโครงการ',
  'และใช้ในโครงการ/กิจกรรมอื่นของบริษัทที่เกี่ยวกับการพัฒนาธุรกิจ การส่งเสริมและพัฒนาเกษตรกร และการออกแบบวางแผนธุรกิจ (เช่น วิเคราะห์ผลผลิต วางแผนรับซื้อ ศึกษาวิจัยร่วมกับพันธมิตร)',
  `ผู้ที่เห็นข้อมูล: เจ้าหน้าที่ส่งเสริมของ ${COMPANY_LEGAL_NAME} สำนักงานเกษตรจังหวัด/อำเภอ/ตำบล และ อกม. ที่ดูแลพื้นที่ · หน่วยงานวิจัยพันธมิตรที่ลงนามรักษาความลับจะได้รับเฉพาะข้อมูลที่ใช้รหัสแทนชื่อ`,
  'การใช้ภาพและข้อมูลในสื่อประชาสัมพันธ์ จะทำเฉพาะเมื่อท่านติ๊กยินยอมในช่องแยกเท่านั้น',
  `ท่านขอดู แก้ไข หรือถอนความยินยอมได้ โดยติดต่อเจ้าหน้าที่ส่งเสริมของ ${COMPANY_LEGAL_NAME}`,
];

// ลายน้ำบนรูปบัตร: ระบุวัตถุประสงค์ + วันที่ → สำเนาหลุดไปก็ใช้ทำอย่างอื่นไม่ได้
export function watermarkLines(d = new Date()): [string, string] {
  const day = d.toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: 'numeric' });
  return [
    'ใช้สมัครโครงการ "มันดีไม่มีด่าง" (มุกดาหารโมเดล) เท่านั้น',
    `PQS × สนง.เกษตรจังหวัดมุกดาหาร · ${day}`,
  ];
}

export function thaiIdValid(id: string): boolean {
  if (!/^\d{13}$/.test(id)) return false;
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += Number(id[i]) * (13 - i);
  return (11 - (sum % 11)) % 10 === Number(id[12]);
}

// เจ้าหน้าที่ภาคสนาม (คนนอก ไม่มีบัญชี) สแกน QR กรอกแทนเกษตรกร — ยืนยันว่าอ่านความยินยอมให้เกษตรกรฟังแล้ว
export const HELPER_ATTEST_TEXT =
  'ข้าพเจ้า (เจ้าหน้าที่ผู้กรอกแทน) ได้อ่านข้อความรับรองและความยินยอมข้างต้นให้เกษตรกรฟัง และเกษตรกรยินยอมให้กรอกใบสมัครแทนแล้ว';

export type EnrollForm = {
  filler: '' | 'self' | 'helper';
  helper_name: string; helper_org: string; helper_phone: string; helper_attest: boolean;
  full_name: string; id_card: string; age: string; phone: string;
  addr_house_no: string; addr_moo: string; addr_subdistrict: string; addr_district: string;
  home_lat: number | null; home_lng: number | null;
  applicant_type: string; volunteer_moo: string; volunteer_subdistrict: string;
  plot_moo: string; plot_subdistrict: string; plot_district: string; plot_area_rai: string;
  plot_lat: number | null; plot_lng: number | null;
  farmer_registered: boolean | null; plot_readiness: string; irrigation: string; water_sources: string[];
  plan_type: number | null; request_rai: string;
  certify: boolean; consent_project: boolean; consent_media: boolean;
};

export const EMPTY_FORM: EnrollForm = {
  filler: '', helper_name: '', helper_org: '', helper_phone: '', helper_attest: false,
  full_name: '', id_card: '', age: '', phone: '',
  addr_house_no: '', addr_moo: '', addr_subdistrict: '', addr_district: '', home_lat: null, home_lng: null,
  applicant_type: '', volunteer_moo: '', volunteer_subdistrict: '',
  plot_moo: '', plot_subdistrict: '', plot_district: '', plot_area_rai: '', plot_lat: null, plot_lng: null,
  farmer_registered: null, plot_readiness: '', irrigation: '', water_sources: [],
  plan_type: null, request_rai: '',
  certify: false, consent_project: false, consent_media: false,
};

// จำชื่อ/หน่วยงาน/เบอร์เจ้าหน้าที่ไว้ในเครื่อง → ใบถัดไปไม่ต้องพิมพ์ซ้ำ (เครื่องส่วนตัวของเจ้าหน้าที่)
const HELPER_KEY = 'pqs.enroll.helper';
export function loadHelper(): Partial<EnrollForm> {
  try {
    const h = JSON.parse(localStorage.getItem(HELPER_KEY) || 'null');
    return h && typeof h.helper_name === 'string'
      ? { filler: 'helper', helper_name: h.helper_name, helper_org: String(h.helper_org ?? ''), helper_phone: String(h.helper_phone ?? '') }
      : {};
  } catch { return {}; }
}
export function saveHelper(f: EnrollForm) {
  try {
    if (f.filler === 'helper') localStorage.setItem(HELPER_KEY, JSON.stringify({ helper_name: f.helper_name, helper_org: f.helper_org, helper_phone: f.helper_phone }));
    else localStorage.removeItem(HELPER_KEY);
  } catch { /* เก็บไม่ได้ก็พิมพ์ใหม่ */ }
}

export type MukLocation = { d: string; s: string };
export type EnrollStatus = { open: boolean; reason: string; locations: MukLocation[] };

async function apiJson<T>(res: Response): Promise<T> {
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((j as { error?: string }).error || `ระบบตอบ ${res.status}`);
  return j as T;
}

export async function getEnrollStatus(): Promise<EnrollStatus> {
  return apiJson<EnrollStatus>(await fetch('/api/enroll-status'));
}

// เจ้าหน้าที่กรอกแทน: ส่ง access token ไปด้วย (server ตรวจ role ซ้ำ)
export async function submitEnrollment(form: EnrollForm, photo: string, watermark: string, accessToken?: string): Promise<{ enroll_id: string; view_token?: string | null }> {
  const res = await fetch('/api/enroll-submit', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}) },
    body: JSON.stringify({ form: { ...form, consent_version: CONSENT_VERSION, watermark_text: watermark }, photo, hp: '' }),
  });
  return apiJson<{ enroll_id: string; view_token?: string | null }>(res);
}

export async function getEnrollPhotoUrl(id: string): Promise<string> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error('ต้องเข้าสู่ระบบก่อน');
  const res = await fetch(`/api/enroll-photo?id=${encodeURIComponent(id)}`, { headers: { Authorization: `Bearer ${token}` } });
  return (await apiJson<{ url: string }>(res)).url;
}

export const ENROLL_STATUSES = ['รอประเมิน', 'ผ่าน', 'ไม่ผ่าน', 'ยกเลิก'] as const;

export type Enrollment = {
  enroll_id: string; source: string; staff_email: string | null; created_at: string;
  helper_name: string | null; helper_org: string | null; helper_phone: string | null; helper_attest: boolean;
  full_name: string; id_card: string; age: number | null; phone: string;
  addr_house_no: string | null; addr_moo: string | null; addr_subdistrict: string | null; addr_district: string | null; addr_province: string;
  home_lat: number | null; home_lng: number | null;
  applicant_type: string; volunteer_moo: string | null; volunteer_subdistrict: string | null;
  plot_moo: string | null; plot_subdistrict: string | null; plot_district: string | null; plot_province: string;
  plot_area_rai: number; plot_lat: number | null; plot_lng: number | null;
  farmer_registered: boolean; plot_readiness: string; irrigation: string | null; water_sources: string[];
  plan_type: number; request_rai: number;
  certify: boolean; consent_project: boolean; consent_media: boolean; consent_version: string; id_photo_item_id: string | null;
  view_token: string;
  status: string; eval_plan_type: number | null; eval_rai: number | null; eval_stems: number | null; eval_fail_reason: string | null;
  eval_volunteer_name: string | null; eval_volunteer_date: string | null;
  eval_pqs_name: string | null; eval_pqs_date: string | null;
  eval_agri_name: string | null; eval_agri_date: string | null;
  shirt_given: boolean; shirt_code: string | null; evaluated_by: string | null; evaluated_at: string | null;
};

export async function listEnrollments(): Promise<Enrollment[]> {
  const { data, error } = await supabase.from('enrollments')
    .select('*').order('created_at', { ascending: false }).limit(2000);
  if (error) throw new Error(error.message);
  return (data ?? []) as Enrollment[];
}

export type Evaluation = {
  status: string; eval_plan_type: string; eval_rai: string; eval_stems: string; eval_fail_reason: string;
  eval_volunteer_name: string; eval_volunteer_date: string;
  eval_pqs_name: string; eval_pqs_date: string;
  eval_agri_name: string; eval_agri_date: string;
  shirt_given: boolean; shirt_code: string;
};

export async function evaluateEnrollment(id: string, ev: Evaluation): Promise<void> {
  const { error } = await supabase.rpc('evaluate_enrollment', { p_id: id, p: ev });
  if (error) throw new Error(error.message);
}

export function publicEnrollUrl(): string {
  return `${window.location.origin}/enroll`;
}
