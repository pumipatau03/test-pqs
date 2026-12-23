// รวมข้อมูลจาก get_lan_yard_series เป็นรายลาน (หน้าติดตามลาน + คัดกรองลาน · คุณตั้ม 14 ธ.ค. 69)
import type { LanSeriesRow } from './queries';

export type Grain = 'month' | 'week';
export const PLANTS: { code: string; label: string; province: string }[] = [
  { code: 'MUK', label: 'มุกดาหาร', province: 'มุกดาหาร' },
  { code: 'SKN', label: 'สกลนคร', province: 'สกลนคร' },
  { code: 'KAL', label: 'กาฬสินธุ์', province: 'กาฬสินธุ์' },
];
export const plantLabel = (c: string) => PLANTS.find((p) => p.code === c)?.label ?? c;
export const UNPINNED = 'ยังไม่ปักหมุด';

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

// รายการงวด (วันแรกของเดือน / วันจันทร์) ตั้งแต่ from ถึง min(to, วันนี้) — ตรงกับ date_trunc ของ Postgres
export function periodList(from: string, to: string, grain: Grain): string[] {
  const end = new Date(Math.min(new Date(to + 'T00:00:00').getTime(), Date.now()));
  const d = new Date(from + 'T00:00:00');
  if (grain === 'month') d.setDate(1);
  else d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  const out: string[] = [];
  while (d <= end) {
    out.push(iso(d));
    if (grain === 'month') d.setMonth(d.getMonth() + 1); else d.setDate(d.getDate() + 7);
  }
  return out;
}

export type LanEntity = {
  key: string; yardId: string | null; name: string; group: string; province: string; amphoe: string;
  plants: string[]; tons: number; slips: number; amount: number; starchPct: number | null;
  series: number[]; activePeriods: number; continuity: number; lastPeriod: string | null;
  trendPct: number | null; vsAmphoePct: number | null; share: number;
};

export function buildEntities(rows: LanSeriesRow[], periods: string[]): LanEntity[] {
  const idx = new Map(periods.map((p, i) => [p, i]));
  const m = new Map<string, LanEntity & { _sw: number; _s: number }>();
  for (const r of rows) {
    const key = r.yard_id ? `Y:${r.yard_id}` : `N:${r.plant}:${r.lan_name ?? '-'}`;
    let e = m.get(key);
    if (!e) {
      e = {
        key, yardId: r.yard_id, name: r.yard_id ? (r.yard_name || r.yard_id) : (r.lan_name || '-'),
        group: r.yard_id ? (r.network_type || 'ไม่ทราบสถานะ') : UNPINNED,
        province: r.province || '', amphoe: r.amphoe || '', plants: [], tons: 0, slips: 0, amount: 0, starchPct: null,
        series: periods.map(() => 0), activePeriods: 0, continuity: 0, lastPeriod: null, trendPct: null, vsAmphoePct: null, share: 0,
        _sw: 0, _s: 0,
      };
      m.set(key, e);
    }
    if (!e.plants.includes(r.plant)) e.plants.push(r.plant);
    e.tons += r.tons; e.slips += r.slips; e.amount += r.amount_thb ?? 0;
    if (r.starch_pct != null) { e._sw += r.tons; e._s += r.starch_pct * r.tons; }
    const i = idx.get(r.period);
    if (i != null) e.series[i] += r.tons;
  }
  // งวดล่าสุดยังไม่จบ → แนวโน้มใช้ 3 งวดที่จบแล้ว เทียบ 3 งวดก่อนหน้า
  const n = periods.length;
  const total = [...m.values()].reduce((s, e) => s + e.tons, 0) || 1;
  const list = [...m.values()].map(({ _sw, _s, ...e }) => {
    e.starchPct = _sw > 0 ? _s / _sw : null;
    e.activePeriods = e.series.filter((t) => t > 0).length;
    const firstActive = e.series.findIndex((t) => t > 0);
    const span = firstActive < 0 ? 0 : n - firstActive;
    e.continuity = span > 0 ? e.activePeriods / span : 0;
    const lastI = e.series.map((t, i) => (t > 0 ? i : -1)).reduce((a, b) => Math.max(a, b), -1);
    e.lastPeriod = lastI >= 0 ? periods[lastI] : null;
    if (n >= 7) {
      const recent = e.series.slice(n - 4, n - 1).reduce((a, b) => a + b, 0);
      const prior = e.series.slice(n - 7, n - 4).reduce((a, b) => a + b, 0);
      e.trendPct = prior > 0 ? ((recent - prior) / prior) * 100 : null;
    }
    e.share = e.tons / total;
    return e;
  });
  // เทียบค่ากลางของลานที่ปักหมุดในอำเภอเดียวกัน (แสดงเป็นข้อมูล ไม่ตั้งเกณฑ์ · คุณตั้ม 14 ธ.ค.)
  const byAmphoe = new Map<string, number[]>();
  list.forEach((e) => { if (e.yardId && e.amphoe && e.tons > 0) byAmphoe.set(e.amphoe, [...(byAmphoe.get(e.amphoe) ?? []), e.tons]); });
  list.forEach((e) => {
    const arr = e.yardId && e.amphoe ? byAmphoe.get(e.amphoe) : undefined;
    if (arr && arr.length >= 2) {
      const s = [...arr].sort((a, b) => a - b);
      const med = s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
      e.vsAmphoePct = med > 0 ? (e.tons / med) * 100 : null;
    }
  });
  return list.sort((a, b) => b.tons - a.tons);
}

export const fmtT = (t: number) => t.toLocaleString('th-TH', { maximumFractionDigits: t >= 100 ? 0 : 1 });
export function periodLabel(p: string, grain: Grain): string {
  const d = new Date(p + 'T00:00:00');
  return grain === 'month'
    ? d.toLocaleDateString('th-TH', { month: 'short', year: '2-digit' })
    : d.toLocaleDateString('th-TH', { day: 'numeric', month: 'short' });
}
