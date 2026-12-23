export type DField = { k: string; l: string; t: 'text' | 'number' | 'select'; u?: string; o?: string[] };

// field เฉพาะแต่ละกิจกรรม (structured → วิเคราะห์ practice→yield) · เก็บลง activities.details (jsonb)
// key ต้องตรงกับ ACTIVITY_TYPES ใน colors.ts เป๊ะ (เดิม key ไม่ตรง → field พิเศษไม่เคยโผล่ ยกเว้น "เก็บเกี่ยว")
export const ACT_DETAIL_TEMPLATES: Record<string, DField[]> = {
  'เตรียมดิน': [{ k: 'plow_method', l: 'วิธีไถ', t: 'select', o: ['ไถดะ', 'ไถแปร', 'ยกร่อง'] }],
  'ปลูก': [
    { k: 'variety', l: 'ชื่อพันธุ์', t: 'text' },
    { k: 'source', l: 'แหล่งท่อนพันธุ์', t: 'text' },
    { k: 'stems_rai', l: 'จำนวนท่อน/ไร่', t: 'number', u: 'ท่อน' },
    { k: 'plant_gap_cm', l: 'ระยะห่างต้น', t: 'number', u: 'ซม.' },
    { k: 'row_gap_cm', l: 'ระยะห่างร่อง', t: 'number', u: 'ซม.' },
  ],
  'วันงอก': [{ k: 'germ_pct', l: '% งอก', t: 'number', u: '%' }],
  'การซ่อม': [
    { k: 'refill_plants', l: 'จำนวนต้นซ่อม', t: 'number', u: 'ต้น' },
    { k: 'damage_pct', l: '% เสียหาย', t: 'number', u: '%' },
  ],
  'ใส่ปุ๋ย': [
    { k: 'formula', l: 'สูตรปุ๋ย', t: 'text' },
    { k: 'rate_kg_rai', l: 'อัตรา', t: 'number', u: 'กก./ไร่' },
    { k: 'method', l: 'วิธีใส่', t: 'select', o: ['หว่าน', 'รองพื้น', 'พ่นทางใบ'] },
    { k: 'round', l: 'ครั้งที่', t: 'number' },
  ],
  'กำจัดวัชพืช': [
    { k: 'method', l: 'วิธี', t: 'select', o: ['สารเคมี', 'แรงงาน', 'เครื่อง'] },
    { k: 'chem_name', l: 'ชื่อสาร', t: 'text' },
    { k: 'rate_cc_rai', l: 'อัตรา', t: 'number', u: 'ซีซี/ไร่' },
  ],
  'พ่นยา': [
    { k: 'chem_name', l: 'ชื่อสาร', t: 'text' },
    { k: 'rate_cc_rai', l: 'อัตรา', t: 'number', u: 'ซีซี/ไร่' },
    { k: 'target', l: 'เป้าหมาย', t: 'select', o: ['แมลง', 'โรค', 'หญ้า', 'อื่นๆ'] },
    { k: 'water_l', l: 'ปริมาณน้ำ', t: 'number', u: 'ลิตร' },
  ],
  'วันพบแมลง': [
    { k: 'pest_name', l: 'ชนิดแมลง', t: 'text' },
    { k: 'severity', l: 'ความรุนแรง', t: 'select', o: ['น้อย', 'ปานกลาง', 'มาก'] },
    { k: 'area_pct', l: '% พื้นที่กระทบ', t: 'number', u: '%' },
  ],
  'วันพบโรค': [
    { k: 'disease_name', l: 'ชื่อโรค', t: 'text' },
    { k: 'severity', l: 'ความรุนแรง', t: 'select', o: ['น้อย', 'ปานกลาง', 'มาก'] },
    { k: 'area_pct', l: '% พื้นที่กระทบ', t: 'number', u: '%' },
  ],
  'ให้น้ำ': [
    { k: 'method', l: 'วิธีให้น้ำ', t: 'select', o: ['สปริงเกอร์', 'ปล่อยตามร่อง', 'รถบรรทุกน้ำ', 'อื่นๆ'] },
    { k: 'duration_min', l: 'ระยะเวลา', t: 'number', u: 'นาที' },
  ],
  'เก็บเกี่ยว': [
    { k: 'yield_ton', l: 'น้ำหนัก', t: 'number', u: 'ตัน' },
    { k: 'starch_pct', l: '% แป้ง', t: 'number', u: '%' },
    { k: 'harvest_method', l: 'วิธีเก็บ', t: 'select', o: ['มือ', 'เครื่อง'] },
  ],
};

export const ACT_TYPES = Object.keys(ACT_DETAIL_TEMPLATES);

// label กลาง (ไม่แยกตามประเภท) — สร้างจาก template อัตโนมัติ กันหลุด sync เวลาแก้ template
export const ACT_DETAIL_LABELS: Record<string, string> = Object.fromEntries(
  Object.values(ACT_DETAIL_TEMPLATES).flat().map((f) => [f.k, f.l])
);

// แปลง activities.details (jsonb) → คู่ label/value พร้อมโชว์ (ใช้ร่วมกันหน้า Activities + PlotPanel)
export function detailPairs(details: unknown): { label: string; val: string }[] {
  let d: Record<string, unknown> | null = null;
  if (typeof details === 'string') {
    try {
      d = JSON.parse(details);
    } catch {
      d = null;
    }
  } else if (details && typeof details === 'object') {
    d = details as Record<string, unknown>;
  }
  if (!d) return [];
  return Object.entries(d)
    .filter(([, v]) => v !== '' && v != null)
    .map(([k, v]) => ({ label: ACT_DETAIL_LABELS[k] ?? k, val: String(v) }));
}
