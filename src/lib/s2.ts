import { supabase } from '@/lib/supabase';

// ภาพดาวเทียม Sentinel-2 (คุณตั้ม 11 ธ.ค. 69) — ค่าความเขียวรายแปลงเก็บโดยงานบน Server (server/s2/s2_sync.py)
// รูปภาพดึงตรงจาก Microsoft Planetary Computer ตาม item_id ที่เก็บไว้ (ไม่เก็บรูปในฐาน)

export type S2Obs = { obs_date: string; ndvi: number | null; cloud_frac: number; item_id: string };
export type S2Verdict = {
  plot_id: string; cycle_id: string | null; verdict: 'match' | 'partial' | 'miss' | 'skip'; reason: string;
  sat_state: 'green' | 'bare' | 'mid' | null; last_obs_date: string | null; last_ndvi: number | null;
  bare_near_start: boolean | null; green_max: number | null; drop_date: string | null; n_obs: number; computed_at: string;
};
export type FieldSeen = 'cassava' | 'harvested' | 'bare' | 'other_crop' | 'unsure';
export type FieldCheck = {
  check_id: string; plot_id: string; check_date: string; seen: FieldSeen; note: string | null;
  sat_verdict: string | null; sat_state: string | null; sat_obs_date: string | null; picked_by: 'list' | 'random';
  created_by: string | null; created_at: string;
};

export const CLEAR = 0.05;   // ใช้เฉพาะวันที่เมฆบังแปลงไม่ถึง 5% (ตรงกับงานบน Server)
export const GREEN = 0.40;   // มันโตเต็มที่
export const BARE = 0.25;    // ดินเปล่า/ขุดแล้ว

export const VERDICT: Record<S2Verdict['verdict'], { label: string; chip: string; color: string }> = {
  match: { label: 'ตรงกัน', chip: 'bg-emerald-50 text-emerald-700 border-emerald-200', color: '#16a34a' },
  partial: { label: 'ตรงบางส่วน', chip: 'bg-amber-50 text-amber-700 border-amber-200', color: '#ca8a04' },
  miss: { label: 'ไม่ตรง', chip: 'bg-red-50 text-red-700 border-red-200', color: '#dc2626' },
  skip: { label: 'ตรวจไม่ได้', chip: 'bg-neutral-50 text-neutral-500 border-neutral-200', color: '#a3a3a3' },
};
export const STATE: Record<'green' | 'bare' | 'mid', string> = {
  green: 'พืชเขียวเต็มที่', mid: 'พืชกำลังขึ้นหรือกำลังโทรม', bare: 'ดินเปล่า / ขุดแล้ว',
};
export const SEEN: Record<FieldSeen, string> = {
  cassava: 'มีมันอยู่ในแปลง', harvested: 'ขุดแล้ว', bare: 'ดินเปล่า ไม่มีพืช', other_crop: 'ปลูกพืชอื่น', unsure: 'ไม่แน่ใจ',
};

export const thDate = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: '2-digit' });

export function thumbUrl(itemId: string, bbox: [number, number, number, number], size = 320) {
  const [a, b, c, d] = bbox.map((v) => v.toFixed(6));
  return `https://planetarycomputer.microsoft.com/api/data/v1/item/bbox/${a},${b},${c},${d}/${size}x${size}.png?collection=sentinel-2-l2a&item=${encodeURIComponent(itemId)}&assets=visual&nodata=0`;
}

export async function getS2Obs(plotId: string): Promise<S2Obs[]> {
  const { data, error } = await supabase.from('s2_plot_obs').select('obs_date, ndvi, cloud_frac, item_id')
    .eq('plot_id', plotId).order('obs_date');
  if (error) throw new Error(error.message);
  return (data ?? []).map((r) => ({ ...r, ndvi: r.ndvi == null ? null : Number(r.ndvi), cloud_frac: Number(r.cloud_frac) })) as S2Obs[];
}

export async function getS2Verdict(plotId: string): Promise<S2Verdict | null> {
  const { data, error } = await supabase.from('s2_plot_verdict').select('*').eq('plot_id', plotId).maybeSingle();
  if (error) throw new Error(error.message);
  return data as S2Verdict | null;
}

export async function getAllVerdicts(): Promise<S2Verdict[]> {
  const out: S2Verdict[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase.from('s2_plot_verdict').select('*').range(from, from + 999);
    if (error) throw new Error(error.message);
    out.push(...((data ?? []) as S2Verdict[]));
    if (!data || data.length < 1000) break;
  }
  return out;
}

export async function getFieldChecks(plotId?: string): Promise<FieldCheck[]> {
  let q = supabase.from('s2_field_check').select('*').order('check_date', { ascending: false }).order('created_at', { ascending: false });
  if (plotId) q = q.eq('plot_id', plotId);
  const { data, error } = await q.limit(5000);
  if (error) throw new Error(error.message);
  return (data ?? []) as FieldCheck[];
}

export async function addFieldCheck(v: S2Verdict | null, plotId: string, seen: FieldSeen, note: string, pickedBy: 'list' | 'random', checkDate: string) {
  const { data: u } = await supabase.auth.getUser();
  const { error } = await supabase.from('s2_field_check').insert({
    plot_id: plotId, check_date: checkDate, seen, note: note.trim() || null, picked_by: pickedBy,
    sat_verdict: v?.verdict ?? null, sat_state: v?.sat_state ?? null, sat_obs_date: v?.last_obs_date ?? null,
    created_by: u.user?.email ?? 'web',
  });
  if (error) throw new Error(error.message);
}

// แปลงที่สุ่มจากหน้าสรุป → ผลตรวจนับเป็น "สุ่ม" (เก็บในเครื่องนี้ 30 วัน)
const RKEY = 'sys011_s2_random';
export function markRandom(ids: string[]) {
  try {
    const old = JSON.parse(localStorage.getItem(RKEY) || '{}') as Record<string, number>;
    const now = Date.now();
    for (const id of ids) old[id] = now;
    for (const k of Object.keys(old)) if (now - old[k] > 30 * 86400000) delete old[k];
    localStorage.setItem(RKEY, JSON.stringify(old));
  } catch { /* ไม่มี storage ก็นับเป็นตรวจจากรายการ */ }
}
export function isRandom(id: string): boolean {
  try { return id in (JSON.parse(localStorage.getItem(RKEY) || '{}') as Record<string, number>); } catch { return false; }
}

// ดาวเทียมกับผลลงตรวจตรงกันไหม (ดูสภาพแปลงล่าสุดจากภาพ เทียบกับที่เห็นจริง)
// null = นับไม่ได้ (ไม่แน่ใจ / ภาพยังไม่มีค่า)
export function agrees(c: Pick<FieldCheck, 'seen' | 'sat_state'>): boolean | null {
  if (c.seen === 'unsure' || !c.sat_state) return null;
  if (c.sat_state === 'bare') return c.seen === 'harvested' || c.seen === 'bare';
  if (c.sat_state === 'green') return c.seen === 'cassava' || c.seen === 'other_crop';
  return c.seen === 'cassava' || c.seen === 'other_crop' || c.seen === 'harvested'; // mid = กำลังขึ้น/กำลังโทรม
}

// ช่วงความเชื่อมั่น 95% ของสัดส่วน (Wilson) → บอกว่าตัวเลขความแม่นยังแกว่งได้แค่ไหนจากจำนวนแปลงที่ตรวจ
export function wilson(ok: number, n: number): [number, number] | null {
  if (!n) return null;
  const z = 1.96, p = ok / n, d = 1 + (z * z) / n;
  const c = p + (z * z) / (2 * n), m = z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n));
  return [Math.max(0, (c - m) / d), Math.min(1, (c + m) / d)];
}
