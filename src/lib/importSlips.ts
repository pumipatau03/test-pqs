import { supabase } from './supabase';

// หัวไทย (Excel) → คอลัมน์ weight_slips · ตัด นน.สินค้า/นน.สุทธิ (net คิดเอง)
const MAP: Record<string, string> = {
  'ลำดับ': 'seq', 'ชื่อผู้ขาย': 'seller_name', 'ทะเบียนรถ': 'vehicle_plate',
  'รหัสสินค้า': 'product_code', 'ชื่อสินค้า': 'product_name', 'ประเภทสินค้า': 'product_type',
  'วันที่': 'slip_date', 'เวลาเข้า': 'time_in', 'เวลาออก': 'time_out',
  'เลขที่ใบชั่ง': 'slip_no', 'เลขที่คิว': 'queue_no',
  'นน.รวม': 'gross_kg', 'นน.รถ': 'tare_kg', 'นน.หัก': 'deduct_kg',
  '%เฉลี่ย': 'starch_pct', 'ราคาซื้อ': 'buy_price', 'จำนวนเงิน': 'amount',
  'นน.แป้ง': 'starch_kg', 'นน.ดินที่รับได้': 'soil_allow_kg', 'นน.สุทธิหัวมัน': 'net_cassava_kg',
};
const NUM = new Set(['seq', 'gross_kg', 'tare_kg', 'deduct_kg', 'starch_pct', 'buy_price', 'amount', 'starch_kg', 'soil_allow_kg', 'net_cassava_kg']);

export type SlipRow = Record<string, string | number | null>;

function num(v: unknown): number | null {
  const n = parseFloat(String(v ?? '').replace(/,/g, ''));
  return isNaN(n) ? null : n;
}
function dateISO(v: unknown): string | null {
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  const s = String(v ?? '').trim();
  const m = s.match(/(\d{4})-(\d{2})-(\d{2})/);
  if (m) return m[0];
  const m2 = s.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (m2) return `${m2[3]}-${m2[2].padStart(2, '0')}-${m2[1].padStart(2, '0')}`;
  return null;
}

export async function parseSlipsFile(file: File): Promise<SlipRow[]> {
  // dynamic import xlsx — ฟังก์ชันนี้ async อยู่แล้ว โหลดตอนผู้ใช้เลือกไฟล์เท่านั้น
  const XLSX = await import('xlsx');
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: 'array', cellDates: true });
  const ws = wb.Sheets[wb.SheetNames[0]];
  const json = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, { defval: '' });
  return json
    .map((r) => {
      const out: SlipRow = {};
      Object.keys(r).forEach((k) => {
        const col = MAP[String(k).trim()];
        if (!col) return;
        if (col === 'slip_date') out[col] = dateISO(r[k]);
        else if (NUM.has(col)) out[col] = num(r[k]);
        else out[col] = String(r[k] ?? '').trim() || null;
      });
      return out;
    })
    .filter((r) => r.slip_no || r.gross_kg);
}

export async function importSlips(
  rows: SlipRow[],
  onProgress?: (done: number, total: number) => void
): Promise<{ inserted: number; skipped: number }> {
  // dedup ตามเลขที่ใบชั่ง (slip_no) — ไล่ทีละหน้าให้ครบทั้งตาราง
  // เดิม select('slip_no') ลอยๆ ไม่มี range → ถ้า API คืนแถวไม่ครบ (cap ฝั่ง PostgREST)
  // Set จะไม่ครบ แล้วใบเก่าถูก insert ซ้ำเงียบๆ เพราะ slip_id สร้างใหม่ทุกใบ (PK ไม่ฟ้อง)
  // ตอนนี้มี unique index weight_slips_slip_no_uniq ที่ DB เป็นด่านที่ 2 ด้วย
  const seen = new Set<string>();
  const PAGE = 1000;
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase
      .from('weight_slips')
      .select('slip_no')
      .not('slip_no', 'is', null)
      .order('slip_no')
      .range(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    (data ?? []).forEach((r) => { const s = String(r.slip_no ?? '').trim(); if (s) seen.add(s); });
    if (!data || data.length < PAGE) break;
  }

  const fresh = rows.filter((r) => {
    const sn = String(r.slip_no ?? '').trim();
    if (!sn) return true;
    if (seen.has(sn)) return false;
    seen.add(sn);
    return true;
  });

  const now = new Date().toISOString();
  const batchId = 'B-' + Date.now();
  const withId = fresh.map((r, i) => ({
    ...r,
    slip_id: `WS-${Date.now()}-${i}`,
    import_batch_id: batchId,
    import_source: 'web',
    created_date: now,
  }));

  const B = 300;
  let done = 0;
  for (let i = 0; i < withId.length; i += B) {
    const chunk = withId.slice(i, i + B);
    // upsert + ignoreDuplicates: ให้ DB (unique index บน slip_no) เป็นคนตัดสินซ้ำ
    // ใบที่ซ้ำถูกข้ามเงียบๆ แทนที่จะ throw ทำให้ import ค้างครึ่งทาง
    const { error: e2 } = await supabase
      .from('weight_slips')
      .upsert(chunk, { onConflict: 'slip_no', ignoreDuplicates: true });
    if (e2) throw new Error(e2.message);
    done += chunk.length;
    onProgress?.(done, withId.length);
  }
  return { inserted: withId.length, skipped: rows.length - withId.length };
}
