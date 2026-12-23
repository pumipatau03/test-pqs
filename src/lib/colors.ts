export const STATUS_COLORS: Record<string, string> = {
  'ปลูก': '#27ae60',
  'ว่าง': '#95a5a6',
  'ที่อยู่อาศัย': '#3498db',
  'บ่อน้ำ': '#2980b9',
  'ขายแล้ว': '#e74c3c',
  'โอน/มรดก': '#c0392b',
};

export const PLANT_COLORS: Record<string, string> = {
  'มันสำปะหลัง': '#e67e22',
  'อ้อย': '#27ae60',
  'ข้าว': '#f1c40f',
  'ยางพารา': '#8e44ad',
  'ข้าวโพด': '#b8860b',
};

// สีอื่นบนแผนที่ (เส้นแปลงหลักที่มีรอง ฯลฯ) — แก้ได้ใน Master_Config
export const MAP_COLORS: Record<string, string> = {
  master_outline: '#2563eb',
  branch_pin: '#7c3aed', // หมุดสาขาโรงงานเรา
};

// ตัวเลือกแบบไม่มีสี (แก้/เพิ่ม/ลบ ใน Master_Config) — array mutable
export const ACTIVITY_TYPES: string[] = ['เตรียมดิน', 'ปลูก', 'วันงอก', 'การซ่อม', 'ใส่ปุ๋ย', 'กำจัดวัชพืช', 'พ่นยา', 'วันพบแมลง', 'วันพบโรค', 'ให้น้ำ', 'เก็บเกี่ยว', 'อื่นๆ'];
export const NETWORK_TYPES: string[] = ['ในเครือ', 'นอกเครือ', 'โรงงานคู่แข่ง', 'ไม่ทราบสถานะ'];
// โรงงานคู่แข่ง = หมุดรูปโรงงาน (แบบเดียวกับหมุดสาขาเรา) สีแดง · คิดคะแนน/เทียบราคาแบบนอกเครือ (คุณเบนส์ 23 พ.ย. 2569)
export const RIVAL_FACTORY = 'โรงงานคู่แข่ง';
export const isOutNetwork = (t: string | null | undefined) => t === 'นอกเครือ' || t === RIVAL_FACTORY;

// สีหมุดลานตามประเภทเครือ (หมุด + วงรัศมี + ป้าย + คู่มือ) — คุณตั้มสั่ง 20 พ.ย. 2569:
//   ในเครือ = เขียว · นอกเครือ (รวมคู่แข่ง) = แดง · ไม่ทราบสถานะ / ไม่ได้กรอก = ส้มเหลือง
export const NETWORK_COLORS: Record<string, string> = { 'ในเครือ': '#16a34a', 'นอกเครือ': '#dc2626', 'โรงงานคู่แข่ง': '#dc2626', 'ไม่ทราบสถานะ': '#f59e0b' };
export const NETWORK_UNKNOWN_COLOR = '#f59e0b';
// สีเกรดลาน S–D (หน้าจัดระดับลาน + คู่มือแผนที่)
export const YARD_TIER_CLASS: Record<string, string> = {
  S: 'bg-violet-600', A: 'bg-emerald-600', B: 'bg-sky-600', C: 'bg-amber-500', D: 'bg-neutral-400',
};
// สีหมุดแก้ได้ที่หน้าตั้งค่า → ตัวเลือก & สี → ประเภทลาน (คุณเบนส์ 23 พ.ย. 2569)
export function networkColor(t: string | null | undefined): string {
  return (t && NETWORK_COLORS[t]) || NETWORK_COLORS['ไม่ทราบสถานะ'] || NETWORK_UNKNOWN_COLOR;
}

// ค่า default ตั้งต้น (ใช้ seed config + ปุ่มรีเซ็ต)
export const DEFAULT_STATUS_COLORS = { ...STATUS_COLORS };
export const DEFAULT_PLANT_COLORS = { ...PLANT_COLORS };
export const DEFAULT_MAP_COLORS = { ...MAP_COLORS };
export const DEFAULT_ACTIVITY_TYPES = [...ACTIVITY_TYPES];
export const DEFAULT_NETWORK_TYPES = [...NETWORK_TYPES];
export const DEFAULT_NETWORK_COLORS = { ...NETWORK_COLORS };

type Row = { config_type: string | null; config_key: string | null; color_code: string | null; sort_order: number | null; active?: boolean | null };
function rebuildMap(map: Record<string, string>, rows: Row[]) {
  Object.keys(map).forEach((k) => delete map[k]);
  rows.sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0)).forEach((r) => { if (r.config_key) map[r.config_key] = r.color_code || '#888888'; });
}
function rebuildArr(arr: string[], rows: Row[]) {
  arr.length = 0;
  rows.sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0)).forEach((r) => { if (r.config_key) arr.push(r.config_key); });
}

// เอา config (DB) มาทับ runtime — เรียกตอนแอปโหลด · type ที่มีใน config = แทนที่ทั้งชุด (รองรับ เพิ่ม/ลบ)
export function applyConfig(rows: Row[]) {
  const by: Record<string, Row[]> = {};
  rows.forEach((r) => { if (r.active === false || !r.config_type) return; (by[r.config_type] ??= []).push(r); });
  if (by.plot_status?.length) rebuildMap(STATUS_COLORS, by.plot_status);
  if (by.plant?.length) rebuildMap(PLANT_COLORS, by.plant);
  (by.map ?? []).forEach((r) => { if (r.config_key && r.color_code) MAP_COLORS[r.config_key] = r.color_code; });
  if (by.activity_type?.length) rebuildArr(ACTIVITY_TYPES, by.activity_type);
  if (by.network_type?.length) {
    rebuildArr(NETWORK_TYPES, by.network_type);
    by.network_type.forEach((r) => { if (r.config_key && r.color_code) NETWORK_COLORS[r.config_key] = r.color_code; });
  }
}
// alias เดิม
export const applyConfigColors = applyConfig;

export function plotColor(p: {
  plot_status?: string | null;
  plant_type?: string | null;
}): string {
  if (p.plant_type && p.plot_status === 'ปลูก') {
    return PLANT_COLORS[p.plant_type] ?? '#27ae60';
  }
  return STATUS_COLORS[p.plot_status ?? 'ว่าง'] ?? '#95a5a6';
}
