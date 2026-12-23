import { useState } from 'react';
import { Download } from 'lucide-react';
import { toast } from '@/lib/ui';
import { supabase } from '@/lib/supabase';
import { exportExcelSheets } from '@/lib/exportExcel';
import { usePermissions } from '@/lib/permissions';

// Export กิจกรรมในแปลง (แถวละ 1 กิจกรรม) — RPC sys011.export_activities + รอบปลูก export_activity_cycles
// ใช้ได้ทุก role ที่อนุมัติแล้ว รวม Audit (SC): worker/notes = null จาก DB (ไม่ส่งคอลัมน์นั้นในไฟล์ด้วย)
// details (jsonb) แยกคอลัมน์ฝั่ง DB ตาม ACT_DETAIL_TEMPLATES · ปี พ.ศ. ที่หลุดในช่องวันที่ถูกแปลงเป็น ค.ศ. แล้ว
type Row = Record<string, string | number | null>;
type Col = { k: string; th: string; u?: string };

const ACT_COLS: Col[] = [
  { k: 'activity_id', th: 'รหัสกิจกรรม' },
  { k: 'activity_date', th: 'วันที่' },
  { k: 'activity_type', th: 'ประเภทกิจกรรม' },
  { k: 'plot_code', th: 'รหัสแปลง' },
  { k: 'cycle_id', th: 'รหัสรอบปลูก' },
  { k: 'farmer_code', th: 'รหัสเกษตรกร' },
  { k: 'crop', th: 'พืช' },
  { k: 'amount', th: 'ปริมาณ' },
  { k: 'unit', th: 'หน่วย' },
  { k: 'cost', th: 'ค่าใช้จ่าย', u: 'บาท' },
  { k: 'worker', th: 'ผู้ปฏิบัติ' },
  { k: 'notes', th: 'หมายเหตุ' },
  { k: 'n_attachments', th: 'จำนวนไฟล์แนบ' },
  { k: 'plow_method', th: 'เตรียมดิน: วิธีไถ' },
  { k: 'variety', th: 'ปลูก: พันธุ์' },
  { k: 'plant_source', th: 'ปลูก: แหล่งท่อนพันธุ์' },
  { k: 'stems_rai', th: 'ปลูก: ท่อน/ไร่', u: 'ท่อน/ไร่' },
  { k: 'plant_gap_cm', th: 'ปลูก: ระยะห่างต้น', u: 'ซม.' },
  { k: 'row_gap_cm', th: 'ปลูก: ระยะห่างร่อง', u: 'ซม.' },
  { k: 'germ_pct', th: 'วันงอก: % งอก', u: '%' },
  { k: 'refill_plants', th: 'การซ่อม: ต้นซ่อม', u: 'ต้น' },
  { k: 'damage_pct', th: 'การซ่อม: % เสียหาย', u: '%' },
  { k: 'fert_formula', th: 'ใส่ปุ๋ย: สูตร' },
  { k: 'fert_rate_kg_rai', th: 'ใส่ปุ๋ย: อัตรา', u: 'กก./ไร่' },
  { k: 'fert_method', th: 'ใส่ปุ๋ย: วิธีใส่' },
  { k: 'fert_round', th: 'ใส่ปุ๋ย: ครั้งที่' },
  { k: 'weed_method', th: 'กำจัดวัชพืช: วิธี' },
  { k: 'weed_chem_name', th: 'กำจัดวัชพืช: ชื่อสาร' },
  { k: 'weed_rate_cc_rai', th: 'กำจัดวัชพืช: อัตรา', u: 'ซีซี/ไร่' },
  { k: 'spray_chem_name', th: 'พ่นยา: ชื่อสาร' },
  { k: 'spray_rate_cc_rai', th: 'พ่นยา: อัตรา', u: 'ซีซี/ไร่' },
  { k: 'spray_target', th: 'พ่นยา: เป้าหมาย' },
  { k: 'spray_water_l', th: 'พ่นยา: ปริมาณน้ำ', u: 'ลิตร' },
  { k: 'pest_name', th: 'พบแมลง: ชนิด' },
  { k: 'pest_severity', th: 'พบแมลง: ความรุนแรง' },
  { k: 'pest_area_pct', th: 'พบแมลง: % พื้นที่', u: '%' },
  { k: 'disease_name', th: 'พบโรค: ชื่อโรค' },
  { k: 'disease_severity', th: 'พบโรค: ความรุนแรง' },
  { k: 'disease_area_pct', th: 'พบโรค: % พื้นที่', u: '%' },
  { k: 'water_method', th: 'ให้น้ำ: วิธี' },
  { k: 'water_duration_min', th: 'ให้น้ำ: ระยะเวลา', u: 'นาที' },
  { k: 'yield_ton', th: 'เก็บเกี่ยว: น้ำหนัก', u: 'ตัน' },
  { k: 'starch_pct', th: 'เก็บเกี่ยว: % แป้ง', u: '%' },
  { k: 'harvest_method', th: 'เก็บเกี่ยว: วิธีเก็บ' },
  { k: 'details_other', th: 'ช่องอื่นใน details (json)' },
];

const CYCLE_COLS: Col[] = [
  { k: 'cycle_id', th: 'รหัสรอบปลูก' },
  { k: 'plot_code', th: 'รหัสแปลง' },
  { k: 'crop', th: 'พืช' },
  { k: 'start_date', th: 'วันเริ่มปลูก' },
  { k: 'harvest_date', th: 'วันคาดเก็บเกี่ยว' },
  { k: 'status', th: 'สถานะ' },
  { k: 'plan_fertilizer', th: 'แผนใส่ปุ๋ย', u: 'ครั้ง' },
  { k: 'plan_weed', th: 'แผนกำจัดวัชพืช', u: 'ครั้ง' },
  { k: 'plan_pest', th: 'แผนพ่นยา', u: 'ครั้ง' },
  { k: 'done_fertilizer', th: 'บันทึกใส่ปุ๋ยจริง', u: 'ครั้ง' },
  { k: 'done_weed', th: 'บันทึกกำจัดวัชพืชจริง', u: 'ครั้ง' },
  { k: 'done_pest', th: 'บันทึกพ่นยาจริง', u: 'ครั้ง' },
  { k: 'n_activities', th: 'กิจกรรมทั้งหมด', u: 'รายการ' },
  { k: 'harvest_tons', th: 'ผลผลิต', u: 'ตัน' },
  { k: 'harvest_area_rai', th: 'พื้นที่เก็บเกี่ยว', u: 'ไร่' },
  { k: 'yield_ton_per_rai', th: 'ผลผลิตต่อไร่', u: 'ตัน/ไร่' },
  { k: 'sold_channel', th: 'ช่องทางขาย' },
  { k: 'sold_to_branch_id', th: 'รหัสสาขาที่ขาย' },
];

const PII_COLS = new Set(['worker', 'notes']);
const head = (c: Col) => `${c.th} (${c.k})`;

// ทีละ 1000 แถว (PostgREST max-rows) ไล่ด้วย keyset
async function fetchAll(fn: string, key: string, onProgress?: (n: number) => void): Promise<Row[]> {
  const out: Row[] = [];
  let after = '';
  for (;;) {
    const { data, error } = await supabase.rpc(fn, { p_after: after, p_limit: 1000 });
    if (error) throw new Error(error.message);
    const rows = (data ?? []) as Row[];
    out.push(...rows);
    onProgress?.(out.length);
    if (rows.length < 1000) break;
    after = String(rows[rows.length - 1][key]);
  }
  return out;
}

function toCsv(cols: Col[], rows: Row[]): string {
  const cell = (v: unknown) => {
    const s = v == null ? '' : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [cols.map((c) => c.k).join(','), ...rows.map((r) => cols.map((c) => cell(r[c.k])).join(','))].join('\r\n');
}

export default function ExportActivitiesButton() {
  const { isAuditSC } = usePermissions();
  const [open, setOpen] = useState(false);
  const [n, setN] = useState<number | null>(null);
  const stamp = new Date().toISOString().slice(0, 10);
  const actCols = isAuditSC ? ACT_COLS.filter((c) => !PII_COLS.has(c.k)) : ACT_COLS;

  async function run(kind: 'csv' | 'xlsx') {
    setOpen(false);
    setN(0);
    try {
      const rows = await fetchAll('export_activities', 'activity_id', setN);
      if (kind === 'xlsx') {
        const cycles = await fetchAll('export_activity_cycles', 'cycle_id');
        const pick = (cols: Col[], r: Row) => Object.fromEntries(cols.map((c) => [head(c), r[c.k] ?? '']));
        const notes = [
          { 'หัวข้อ (topic)': 'ขอบเขต (scope)', 'รายละเอียด (detail)': `กิจกรรมทั้งหมด ${rows.length.toLocaleString()} รายการ · รอบปลูก ${cycles.length.toLocaleString()} รอบ · ออกเมื่อ ${new Date().toLocaleString('th-TH')}` },
          { 'หัวข้อ (topic)': 'แถว (row)', 'รายละเอียด (detail)': 'ชีตกิจกรรม: 1 แถว = 1 กิจกรรมที่บันทึกในแปลง · One row per recorded field activity' },
          { 'หัวข้อ (topic)': 'รหัสเกษตรกร (farmer code)', 'รายละเอียด (detail)': 'ว่าง = แปลงที่ไม่ทราบผู้ถือครอง · Blank = plot owner unknown' },
          { 'หัวข้อ (topic)': 'ช่องเฉพาะประเภท (type-specific)', 'รายละเอียด (detail)': 'คอลัมน์ "ประเภท: ชื่อช่อง" มีค่าเฉพาะกิจกรรมประเภทนั้น · Columns prefixed by activity type are filled only for that type · ช่องอื่นที่ไม่อยู่ในแบบฟอร์มอยู่ใน details_other (json)' },
          { 'หัวข้อ (topic)': 'แผน ≠ ทำจริง (plan vs actual)', 'รายละเอียด (detail)': 'ชีตรอบปลูก: plan_* = จำนวนครั้งที่ "วางแผน" ไว้ตอนเปิดรอบ ไม่ใช่ที่ทำจริง · done_* = จำนวนกิจกรรมที่ "บันทึก" ไว้จริงในระบบ · plan_* are planned counts, done_* are recorded activities' },
          { 'หัวข้อ (topic)': 'วันคาดเก็บเกี่ยว (harvest_date)', 'รายละเอียด (detail)': 'วันที่คาดว่าจะเก็บ ไม่ใช่วันเก็บจริง · วันเก็บจริงดูจากกิจกรรม "เก็บเกี่ยว" · Expected date, not actual' },
          { 'หัวข้อ (topic)': 'วันที่ (dates)', 'รายละเอียด (detail)': 'ค.ศ. (YYYY-MM-DD) · ปี พ.ศ. ที่บันทึกผิดช่องถูกแปลงเป็น ค.ศ. แล้ว · Gregorian calendar' },
          { 'หัวข้อ (topic)': 'ข้อมูลส่วนบุคคล (privacy)', 'รายละเอียด (detail)': isAuditSC ? 'ไม่มีชื่อ/เบอร์/ที่อยู่ · ไม่รวมผู้ปฏิบัติและหมายเหตุ · No names, phones or addresses; worker and notes excluded' : 'ไม่มีชื่อ/เบอร์/ที่อยู่ของเกษตรกร · No farmer names, phones or addresses' },
          ...[...actCols, ...CYCLE_COLS].filter((c) => c.u).map((c) => ({ 'หัวข้อ (topic)': `หน่วย ${c.k}`, 'รายละเอียด (detail)': `${c.th} = ${c.u}` })),
        ];
        await exportExcelSheets(`กิจกรรมในแปลง_${stamp}.xlsx`, [
          { name: 'กิจกรรม (activities)', rows: rows.map((r) => pick(actCols, r)) },
          { name: 'รอบปลูก (cycles)', rows: cycles.map((r) => pick(CYCLE_COLS, r)) },
          { name: 'คำอธิบาย (notes)', rows: notes },
        ]);
      } else {
        // BOM ให้ Excel เปิดภาษาไทยได้ถูก
        const blob = new Blob(['﻿' + toCsv(actCols, rows)], { type: 'text/csv;charset=utf-8' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = `activities_${stamp}.csv`;
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      }
      toast(`Export กิจกรรม ${rows.length.toLocaleString()} รายการแล้ว`, 'success');
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Export ไม่สำเร็จ', 'error');
    } finally { setN(null); }
  }

  return (
    <div className="relative">
      <button onClick={() => setOpen((o) => !o)} disabled={n !== null} title="Export กิจกรรมทั้งหมด (แถวละ 1 กิจกรรม)"
        className="inline-flex items-center justify-center gap-2 rounded-xl border border-sky-300 bg-white px-3.5 py-2 text-xs font-bold text-sky-800 shadow-sm hover:bg-sky-50 disabled:opacity-40">
        <Download size={15} className="text-sky-600" />
        <span>{n === null ? 'Export กิจกรรม' : `กำลังดึง ${n.toLocaleString()} รายการ…`}</span>
      </button>
      {open && (
        <div className="absolute right-0 z-[1100] mt-1 w-60 overflow-hidden rounded-xl border border-neutral-200 bg-white text-sm shadow-lg">
          <button onClick={() => run('csv')} className="block w-full px-3 py-2 text-left hover:bg-neutral-50">CSV <span className="text-xs text-neutral-400">(กิจกรรมอย่างเดียว)</span></button>
          <button onClick={() => run('xlsx')} className="block w-full px-3 py-2 text-left hover:bg-neutral-50">Excel <span className="text-xs text-neutral-400">(+ รอบปลูก + คำอธิบาย)</span></button>
          <p className="border-t border-neutral-100 px-3 py-1.5 text-[11px] leading-snug text-neutral-400">แถวละ 1 กิจกรรม · ช่องรายละเอียดแยกคอลัมน์ · ไม่มีชื่อ/เบอร์</p>
        </div>
      )}
    </div>
  );
}
