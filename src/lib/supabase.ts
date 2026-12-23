import { createClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined;

export const hasEnv = !!url && !!key;

// client-side · schema sys011 · publishable key (RLS + auth เป็นตัวคุมสิทธิ์)
// ใส่ placeholder กัน createClient throw ตอน key ยังว่าง (แอปจะขึ้นหน้า login แทน crash)
export const supabase = createClient(
  url || 'https://placeholder.supabase.co',
  key || 'placeholder-key',
  { db: { schema: 'sys011' } }
);

// ---- โหมดเบลอข้อมูลส่วนบุคคล (role "Audit (SC)") ----
// role นี้อ่านตารางจริงไม่ได้ (RLS ที่ DB) ต้องอ่านผ่าน view *_sc ที่เบลอมาแล้วจากฝั่ง server
// สลับชื่อตารางตรงนี้จุดเดียว → queries.ts / หน้าเว็บ ไม่ต้องรู้เรื่องนี้เลย
// role อื่น: piiMasked = false → ชื่อตารางเดิมทุกตัว ทำงานเหมือนเดิม 100%
// ความปลอดภัยไม่ได้พึ่งตรงนี้ — ถ้าตรงนี้พลาด role นี้แค่ได้ตารางว่าง (RLS ปิดไว้แล้ว) ไม่ใช่ข้อมูลจริง
export const PII_MASKED_ROLE = 'Audit (SC)';
// Academic (อาจารย์/นักวิจัยภายนอก · 14 ธ.ค. 69) = เบลอแบบเดียวกับ Audit (SC) + ไม่มีข้อมูลลาน/ใบชั่ง
export const ACADEMIC_ROLE = 'Academic';
export const isPiiMaskedRole = (role: string | null | undefined) => role === PII_MASKED_ROLE || role === ACADEMIC_ROLE;
const MASKED_TABLES = new Set([
  'farmers', 'yards', 'plots', 'weight_slips', 'cassava_seller_map',
  'cassava_yard_map', 'plot_history', 'activities',
]);
let piiMasked = false;
export function setPiiMasked(on: boolean) { piiMasked = on; }
export function isPiiMasked() { return piiMasked; }

const rawFrom = supabase.from.bind(supabase);
// cast: from() มี generic ผูกชื่อตาราง ใส่ string ที่คำนวณตอนรันไทม์แล้ว TS อนุมานไม่ได้
(supabase as unknown as { from: (t: string) => unknown }).from = (t: string) =>
  rawFrom(piiMasked && MASKED_TABLES.has(t) ? `${t}_sc` : t);
