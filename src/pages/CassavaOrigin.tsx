import { Fragment, lazy, Suspense, useMemo, useState, type ReactNode } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { BarChart3, ChevronRight, Download, Info, Layers, Lock, MapPinned, Search, Sprout, Warehouse, X } from 'lucide-react';
import { toast } from '@/lib/ui';
import { exportExcelSheets } from '@/lib/exportExcel';
import { useAsync } from '@/lib/useAsync';
import { getCassavaOrigin, getYardsFull, normName, type CassavaOriginRow, type OriginBranch, type YardFull } from '@/lib/queries';
const YardDetail = lazy(() => import('@/components/YardDetail'));
import { usePermissions } from '@/lib/permissions';
import { FarmSellers, LanYears, YearCompare } from '@/components/OriginYears';

// หน้า "ที่มาหัวมัน" (SYS-011 · คุณตั้ม 4/8 ธ.ค. 69) — มันแต่ละตันมาจากจังหวัด/อำเภอ/ตำบลไหน
// แหล่ง 1 = ลานปักหมุดแล้ว (รู้ถึงตำบล) · 2 = มีชื่อลานแต่ยังไม่ปักหมุด · 3 = ผู้ขายรายย่อย
// พื้นที่มาจากหมุดเท่านั้น (คุณตั้ม 8 ธ.ค. 69) — 2,3 ไม่มีหมุด จึงอยู่แถว 'ยังไม่มีหมุด' ไม่ใช้ที่อยู่ผู้ขาย
// ปี/เดือน/โรงงาน ส่งเข้า RPC · แหล่ง กรองฝั่งหน้า

const PLANTS = [
  { v: '', label: 'ทั้งหมด' },
  { v: 'KAL', label: 'กาฬสินธุ์' },
  { v: 'MUK', label: 'มุกดาหาร' },
  { v: 'SKN', label: 'สกลนคร' },
];
const SRC = {
  1: { label: 'ลานปักหมุดแล้ว', hint: 'รู้ถึงตำบล', bar: 'bg-emerald-500', top: 'border-t-emerald-500', text: 'text-emerald-700' },
  2: { label: 'ลานยังไม่ปักหมุด', hint: 'มีชื่อลาน แต่ยังไม่ปักหมุด', bar: 'bg-amber-500', top: 'border-t-amber-500', text: 'text-amber-700' },
  3: { label: 'ผู้ขายรายย่อย', hint: 'ไม่มีลาน — ไม่รู้พื้นที่', bar: 'bg-neutral-400', top: 'border-t-neutral-400', text: 'text-neutral-600' },
} as const;
type Src = keyof typeof SRC;
const SRCS: Src[] = [1, 2, 3];
const CURRENT_YEAR = new Date().getFullYear();
const YEARS = [CURRENT_YEAR, CURRENT_YEAR - 1, CURRENT_YEAR - 2, CURRENT_YEAR - 3];
const MONTHS = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
const LIMIT = 50;
const fmtT = (t: number) => Math.round(t).toLocaleString();
const pct = (a: number, b: number) => (b > 0 ? `${((a / b) * 100).toFixed(1)}%` : '—');
const t3 = (t: number) => Math.round(t * 1000) / 1000;
const maxDate = (a: string | null, b: string | null) => (!a ? b : !b ? a : a > b ? a : b);
const thDate = (d: string | null) => (d ? new Date(d + 'T00:00:00').toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: '2-digit' }) : '—');

type BySrc = Record<Src, number>;
const zero = (): BySrc => ({ 1: 0, 2: 0, 3: 0 });
type Node = { name: string; tons: number; slips: number; by: BySrc };
type District = Node & { subs: Node[] };
type Province = Node & { districts: District[] };
type YardGroup = { key: string; name: string; tons: number; slips: number; sellers: number; last: string | null; branches: OriginBranch[]; plants: Set<string> };
type Unpinned = { key: string; name: string; tons: number; slips: number; sellers: number; last: string | null; areas: { name: string; tons: number }[]; plants: Set<string> };

function SrcBar({ by, total }: { by: BySrc; total: number }) {
  return (
    <div className="flex h-2 w-full min-w-[80px] overflow-hidden rounded-full bg-neutral-100" title={SRCS.map((s) => `${SRC[s].label} ${fmtT(by[s])} ตัน`).join(' · ')}>
      {total > 0 && SRCS.map((s) => by[s] > 0 && <div key={s} className={SRC[s].bar} style={{ width: `${(by[s] / total) * 100}%` }} />)}
    </div>
  );
}

function Seg({ value, options, onChange }: { value: string; options: { v: string; label: string }[]; onChange: (v: string) => void }) {
  return (
    <div className="inline-flex rounded-xl border border-neutral-300 bg-white p-0.5">
      {options.map((o) => (
        <button key={o.v || 'all'} type="button" onClick={() => onChange(o.v)}
          className={`rounded-lg px-3 py-1.5 text-sm font-medium ${value === o.v ? 'bg-emerald-600 text-white' : 'text-neutral-600 hover:bg-neutral-50'}`}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

function buildTree(rows: CassavaOriginRow[]): Province[] {
  const pm = new Map<string, { n: Node; dm: Map<string, { n: Node; sm: Map<string, Node> }> }>();
  const node = (name: string): Node => ({ name, tons: 0, slips: 0, by: zero() });
  for (const r of rows) {
    const p = pm.get(r.province) ?? { n: node(r.province), dm: new Map() };
    pm.set(r.province, p);
    const d = p.dm.get(r.district) ?? { n: node(r.district), sm: new Map() };
    p.dm.set(r.district, d);
    for (const n of [p.n, d.n]) { n.tons += r.tons; n.slips += r.slips; n.by[r.src] += r.tons; }
    // ตำบลมาจากแหล่ง 1 (หมุดลาน) เท่านั้น
    if (r.src === 1) {
      const sname = r.subdistrict || '(ไม่ระบุ)';
      const s = d.sm.get(sname) ?? node(sname);
      d.sm.set(sname, s);
      s.tons += r.tons; s.slips += r.slips; s.by[1] += r.tons;
    }
  }
  const desc = <T extends Node>(a: T, b: T) => b.tons - a.tons;
  const NOPIN = 'ยังไม่มีหมุด';
  return [...pm.values()].map((p) => ({
    ...p.n,
    districts: [...p.dm.values()].map((d) => ({ ...d.n, subs: [...d.sm.values()].sort(desc) })).sort(desc),
  })).sort((a, b) => (a.name === NOPIN ? 1 : 0) - (b.name === NOPIN ? 1 : 0) || desc(a, b));
}

function buildYardGroups(rows: CassavaOriginRow[]): YardGroup[] {
  const m = new Map<string, YardGroup & { top: number }>();
  for (const r of rows) {
    if (r.src !== 1) continue;
    const key = r.yard_group || r.yard_id || r.yard_name || '';
    const g = m.get(key) ?? { key, name: r.yard_name || key, tons: 0, slips: 0, sellers: 0, last: null, branches: r.branches ?? [], plants: new Set<string>(), top: -1 };
    m.set(key, g);
    g.tons += r.tons; g.slips += r.slips; g.sellers += r.sellers; g.last = maxDate(g.last, r.last_date); g.plants.add(r.plant);
    if (r.tons > g.top) { g.top = r.tons; g.name = r.yard_name || g.name; }
    if (!g.branches.length && r.branches?.length) g.branches = r.branches;
  }
  return [...m.values()].sort((a, b) => b.tons - a.tons);
}

function buildUnpinned(rows: CassavaOriginRow[]): Unpinned[] {
  const m = new Map<string, Unpinned & { top: number; am: Map<string, number> }>();
  for (const r of rows) {
    if (r.src !== 2) continue;
    const key = normName(r.lan_name) || (r.lan_name ?? '');
    const u = m.get(key) ?? { key, name: r.lan_name ?? '', tons: 0, slips: 0, sellers: 0, last: null, areas: [], plants: new Set<string>(), top: -1, am: new Map() };
    m.set(key, u);
    u.tons += r.tons; u.slips += r.slips; u.sellers += r.sellers; u.last = maxDate(u.last, r.last_date); u.plants.add(r.plant);
    if (r.tons > u.top) { u.top = r.tons; u.name = r.lan_name ?? u.name; }
    const a = PLANTS.find((p) => p.v === r.plant)?.label ?? r.plant;
    u.am.set(a, (u.am.get(a) ?? 0) + r.tons);
  }
  return [...m.values()].map((u) => ({
    ...u, areas: [...u.am.entries()].map(([name, tons]) => ({ name, tons })).sort((a, b) => b.tons - a.tons),
  })).sort((a, b) => b.tons - a.tons);
}

// กราฟ (คุณตั้ม 12 ธ.ค. 69: กรองรายเดือน + มีกราฟ)
// จังหวัดที่ไม่รู้พื้นที่ (ไม่มีหมุด / หมุดใหม่ยังไม่หาตำบล) รวมเป็นกลุ่มเดียว
const NOAREA = 'ยังไม่รู้พื้นที่';
const KINDS = [{ v: '', label: 'ทั้งหมด' }, { v: 'มันลาน', label: 'มันลาน' }, { v: 'มันไร่', label: 'มันไร่' }];
const isNoArea = (p: string) => p === 'ยังไม่มีหมุด' || p.startsWith('หมุดใหม่');
const provKey = (p: string) => (isNoArea(p) ? NOAREA : p);
const PROV_COLORS = ['#059669', '#0284c7', '#d97706', '#7c3aed', '#db2777', '#dc2626'];
const OTHER_COLOR = '#94a3b8';
const NOAREA_COLOR = '#d4d4d4';
const TOP_PROV = 6;
type MonthRow = { prov: string; rprov: string; dist: string; sub: string; src: Src; tons: number; slips: number };
type MonthAgg = MonthRow[];

// โหลด 12 เดือนของปี ทีละ 3 เดือน (ไม่ยิงพร้อมกันทั้งหมด) · เดือนที่ยังไม่ถึงไม่เรียก
async function loadMonthly(year: number, plant: string, kind: string): Promise<MonthAgg[]> {
  const now = new Date();
  const last = year < now.getFullYear() ? 12 : year === now.getFullYear() ? now.getMonth() + 1 : 0;
  const out: MonthAgg[] = Array.from({ length: 12 }, () => []);
  const ms = Array.from({ length: last }, (_, i) => i + 1);
  for (let i = 0; i < ms.length; i += 3) {
    await Promise.all(ms.slice(i, i + 3).map(async (m) => {
      const rows = await getCassavaOrigin(year, m, plant, kind);
      const agg = new Map<string, MonthRow>();
      rows.forEach((r) => {
        const sub = r.src === 1 ? (r.subdistrict || '(ไม่ระบุ)') : '';
        const k = `${r.province}|${r.district}|${sub}|${r.src}`;
        const a = agg.get(k) ?? { prov: provKey(r.province), rprov: r.province, dist: r.district, sub, src: r.src, tons: 0, slips: 0 };
        a.tons += r.tons; a.slips += r.slips; agg.set(k, a);
      });
      out[m - 1] = [...agg.values()];
    }));
  }
  return out;
}

function MonthlyChart({ data, loading, year, month, src, onPick }: {
  data: MonthAgg[] | undefined; loading: boolean; year: number; month: number | null; src: Src | null; onPick: (m: number | null) => void;
}) {
  const months = (data ?? []).map((m) => m.filter((r) => !src || r.src === src));
  const yearTot = new Map<string, number>();
  months.flat().forEach((r) => yearTot.set(r.prov, (yearTot.get(r.prov) ?? 0) + r.tons));
  const top = [...yearTot.entries()].filter(([p]) => p !== NOAREA).sort((a, b) => b[1] - a[1]).slice(0, TOP_PROV).map(([p]) => p);
  const groups = [
    ...top.map((p, i) => ({ key: p, label: p, color: PROV_COLORS[i] })),
    { key: '__other', label: 'จังหวัดอื่น', color: OTHER_COLOR },
    { key: NOAREA, label: NOAREA, color: NOAREA_COLOR },
  ];
  const keyOf = (p: string) => (p === NOAREA ? NOAREA : top.includes(p) ? p : '__other');
  const bars = months.map((rows) => {
    const by = new Map<string, number>();
    rows.forEach((r) => by.set(keyOf(r.prov), (by.get(keyOf(r.prov)) ?? 0) + r.tons));
    return { by, total: rows.reduce((a, r) => a + r.tons, 0) };
  });
  const max = Math.max(1, ...bars.map((b) => b.total));
  const used = groups.filter((g) => bars.some((b) => (b.by.get(g.key) ?? 0) > 0));
  return (
    <section className="mb-4 rounded-2xl border border-neutral-200 bg-white p-4 shadow-sm">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-neutral-100 pb-2">
        <h2 className="inline-flex items-center gap-2 font-extrabold text-neutral-900"><BarChart3 size={16} className="text-emerald-600" /> ตันรายเดือน ปี {year} แยกจังหวัด</h2>
        {month && <button type="button" onClick={() => onPick(null)} className="text-xs font-bold text-emerald-700 hover:underline">ดูทั้งปี</button>}
      </div>
      {loading ? <div className="py-10 text-center text-sm text-neutral-400">กำลังโหลดรายเดือน…</div> : (
        <>
          <div className="flex h-48 items-end gap-1.5">
            {bars.map((b, i) => {
              const on = !month || month === i + 1;
              return (
                <button key={i} type="button" onClick={() => onPick(month === i + 1 ? null : i + 1)}
                  title={`${MONTHS[i]}: ${fmtT(b.total)} ตัน\n${used.map((g) => `${g.label} ${fmtT(b.by.get(g.key) ?? 0)}`).join('\n')}\nกดเพื่อดูเดือนนี้`}
                  className={`flex h-full min-w-0 flex-1 flex-col justify-end ${on ? '' : 'opacity-35'}`}>
                  {b.total > 0 && <div className="mb-0.5 truncate text-center text-[10px] font-bold text-neutral-600">{b.total >= 1000 ? `${(b.total / 1000).toFixed(1)}k` : fmtT(b.total)}</div>}
                  <div className="flex w-full flex-col-reverse overflow-hidden rounded-t-md" style={{ height: `${(b.total / max) * 100}%`, minHeight: b.total ? 2 : 0 }}>
                    {groups.map((g) => {
                      const t = b.by.get(g.key) ?? 0;
                      return t ? <div key={g.key} style={{ height: `${(t / b.total) * 100}%`, background: g.color }} /> : null;
                    })}
                  </div>
                  <div className={`mt-1 text-center text-[10px] ${month === i + 1 ? 'font-bold text-emerald-700' : 'text-neutral-500'}`}>{MONTHS[i]}</div>
                </button>
              );
            })}
          </div>
          <div className="mt-3 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-neutral-600">
            {used.map((g) => <span key={g.key} className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: g.color }} />{g.label}</span>)}
            <span className="ml-auto text-neutral-500">กดที่แท่งเพื่อดูเฉพาะเดือนนั้น</span>
          </div>
        </>
      )}
    </section>
  );
}

// 10 อำเภอที่ส่งมันมากสุดในช่วงที่เลือก (เฉพาะลานที่ปักหมุดแล้ว)
function TopDistrictChart({ tree, period, onPick }: { tree: Province[]; period: string; onPick: (prov: string, dist: string) => void }) {
  const list = tree.filter((p) => !isNoArea(p.name))
    .flatMap((p) => p.districts.filter((d) => d.by[1] > 0).map((d) => ({ name: `อ.${d.name}`, prov: p.name, tons: d.by[1] })))
    .sort((a, b) => b.tons - a.tons).slice(0, 10);
  const max = Math.max(1, ...list.map((x) => x.tons));
  return (
    <section className="rounded-2xl border border-neutral-200 bg-white p-4 shadow-sm">
      <h2 className="mb-1 font-extrabold text-neutral-900">10 อำเภอที่ส่งมันมากสุด</h2>
      <p className="mb-3 text-[11px] text-neutral-500">{period} · เฉพาะลานที่ปักหมุดแล้ว</p>
      {list.length === 0 ? <div className="py-6 text-center text-sm text-neutral-400">{period} ยังไม่มีใบชั่งจากลานที่ปักหมุด</div> : (
        <div className="space-y-1.5">
          {list.map((x) => (
            <button type="button" key={`${x.prov}|${x.name}`} onClick={() => onPick(x.prov, x.name)} title="กดดูรายละเอียดและกราฟ"
              className="grid w-full grid-cols-[minmax(0,9rem)_1fr_auto] items-center gap-2 rounded-lg px-1 py-0.5 text-left text-xs hover:bg-emerald-50">
              <div className="min-w-0 truncate" title={`${x.name} จ.${x.prov}`}><span className="font-medium text-neutral-800">{x.name}</span> <span className="text-neutral-400">{x.prov}</span></div>
              <div className="h-3 rounded-full bg-neutral-100"><div className="h-3 rounded-full bg-emerald-500" style={{ width: `${(x.tons / max) * 100}%` }} /></div>
              <div className="w-16 text-right font-bold text-emerald-700">{fmtT(x.tons)}</div>
            </button>
          ))}
        </div>
      )}
    </section>
  );
}

const branchLabel = (b: OriginBranch) => `${b.subdistrict || '(ไม่ระบุ)'} · ${b.district || '—'}`;

// รายละเอียดพื้นที่ (คุณตั้ม 12 ธ.ค. 69: กดเข้าไปดูลึกได้ + มีกราฟ)
type Area = { prov: string; dist?: string; sub?: string };
const inArea = (a: Area, prov: string, dist: string, sub: string | null) =>
  prov === a.prov && (a.dist == null || dist === a.dist) && (a.sub == null || (sub || '(ไม่ระบุ)') === a.sub);

function AreaDetail({ area, rows, monthly, year, month, onArea, onClose, onGroup }: {
  area: Area; rows: CassavaOriginRow[]; monthly: MonthAgg[] | undefined; year: number; month: number | null;
  onArea: (a: Area) => void; onClose: () => void; onGroup: (g: { name: string; branches: OriginBranch[] }) => void;
}) {
  const mine = rows.filter((r) => inArea(area, r.province, r.district, area.sub != null ? (r.src === 1 ? r.subdistrict : '__none') : null));
  const tons = mine.reduce((a, r) => a + r.tons, 0);
  const slips = mine.reduce((a, r) => a + r.slips, 0);
  const all = rows.reduce((a, r) => a + r.tons, 0);
  const by = zero(); mine.forEach((r) => { by[r.src] += r.tons; });
  // รายเดือนของพื้นที่นี้ (ทั้งปี)
  const months = (monthly ?? []).map((m) => m.filter((r) => inArea(area, r.rprov, r.dist, area.sub != null ? (r.src === 1 ? r.sub : '__none') : null)));
  const mTot = months.map((m) => ({ tons: m.reduce((a, r) => a + r.tons, 0), by: SRCS.map((s) => m.filter((r) => r.src === s).reduce((a, r) => a + r.tons, 0)) }));
  const mMax = Math.max(1, ...mTot.map((m) => m.tons));
  // พื้นที่ย่อย
  const childLevel = area.sub != null ? null : area.dist != null ? 'sub' : 'dist';
  const kids = new Map<string, number>();
  if (childLevel) for (const r of mine) {
    if (childLevel === 'sub' && r.src !== 1) continue;
    const k = childLevel === 'dist' ? r.district : (r.subdistrict || '(ไม่ระบุ)');
    kids.set(k, (kids.get(k) ?? 0) + r.tons);
  }
  const kidList = [...kids.entries()].sort((a, b) => b[1] - a[1]);
  const kMax = Math.max(1, ...kidList.map((k) => k[1]));
  const yards = buildYardGroups(mine);
  const [q, setQ] = useState('');
  const yShown = yards.filter((g) => !q || g.name.toLowerCase().includes(q.toLowerCase()));
  const title = area.sub != null ? `ต.${area.sub}` : area.dist != null ? `อ.${area.dist}` : area.prov;
  const crumbs: { label: string; a: Area }[] = [{ label: area.prov, a: { prov: area.prov } }];
  if (area.dist != null) crumbs.push({ label: `อ.${area.dist}`, a: { prov: area.prov, dist: area.dist } });
  if (area.sub != null) crumbs.push({ label: `ต.${area.sub}`, a: area });
  const noArea = isNoArea(area.prov);

  return (
    <div className="fixed inset-0 z-[1000] flex justify-end bg-black/30" onClick={onClose}>
      <div className="h-full w-full max-w-3xl overflow-auto bg-neutral-50 shadow-xl" onClick={(e) => e.stopPropagation()}>
        <div className="sticky top-0 z-10 flex items-start gap-2 border-b border-neutral-200 bg-white px-4 py-3">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1 text-xs text-neutral-500">
              {crumbs.map((c, i) => (
                <Fragment key={c.label}>
                  {i > 0 && <ChevronRight size={12} />}
                  <button type="button" onClick={() => onArea(c.a)} className={i === crumbs.length - 1 ? 'font-bold text-neutral-800' : 'hover:text-emerald-700 hover:underline'}>{c.label}</button>
                </Fragment>
              ))}
            </div>
            <h2 className="text-xl font-extrabold text-neutral-900">{title}</h2>
            <div className="text-xs text-neutral-500">ปี {year}{month ? ` เดือน ${MONTHS[month - 1]}` : ' ทั้งปี'} · ตามตัวกรองโรงงาน/แหล่งบนหน้า</div>
          </div>
          <button type="button" onClick={onClose} aria-label="ปิด" className="rounded-lg p-1.5 text-neutral-500 hover:bg-neutral-100"><X size={18} /></button>
        </div>

        <div className="space-y-4 p-4">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {[
              { l: 'ตัน', v: fmtT(tons) }, { l: 'ใบชั่ง', v: slips.toLocaleString() },
              { l: 'กลุ่มลาน', v: yards.length.toLocaleString() }, { l: 'สัดส่วนของทั้งหมด', v: pct(tons, all) },
            ].map((k) => (
              <div key={k.l} className="rounded-xl border border-neutral-200 bg-white p-3">
                <div className="text-xs text-neutral-500">{k.l}</div>
                <div className="text-xl font-extrabold text-neutral-900">{k.v}</div>
              </div>
            ))}
          </div>

          <section className="rounded-2xl border border-neutral-200 bg-white p-4">
            <h3 className="mb-2 text-sm font-extrabold text-neutral-900">ตันรายเดือน ปี {year}</h3>
            {!monthly ? <div className="py-6 text-center text-sm text-neutral-400">กำลังโหลดรายเดือน…</div> : (
              <>
                <div className="flex h-40 items-end gap-1.5">
                  {mTot.map((m, i) => (
                    <div key={i} title={`${MONTHS[i]}: ${fmtT(m.tons)} ตัน`} className={`flex h-full min-w-0 flex-1 flex-col justify-end ${!month || month === i + 1 ? '' : 'opacity-35'}`}>
                      {m.tons > 0 && <div className="mb-0.5 truncate text-center text-[10px] font-bold text-neutral-600">{m.tons >= 1000 ? `${(m.tons / 1000).toFixed(1)}k` : fmtT(m.tons)}</div>}
                      <div className="flex w-full flex-col-reverse overflow-hidden rounded-t-md" style={{ height: `${(m.tons / mMax) * 100}%`, minHeight: m.tons ? 2 : 0 }}>
                        {SRCS.map((s, j) => m.by[j] > 0 && <div key={s} className={SRC[s].bar} style={{ height: `${(m.by[j] / m.tons) * 100}%` }} />)}
                      </div>
                      <div className="mt-1 text-center text-[10px] text-neutral-500">{MONTHS[i]}</div>
                    </div>
                  ))}
                </div>
                <div className="mt-2 flex flex-wrap gap-3 text-[11px] text-neutral-500">
                  {SRCS.map((s) => <span key={s} className="inline-flex items-center gap-1"><span className={`h-2.5 w-2.5 rounded-sm ${SRC[s].bar}`} />{SRC[s].label}</span>)}
                </div>
              </>
            )}
          </section>

          {!noArea && (
            <section className="rounded-2xl border border-neutral-200 bg-white p-4">
              <h3 className="mb-2 text-sm font-extrabold text-neutral-900">ที่มาของตัน</h3>
              <SrcBar by={by} total={tons} />
              <div className="mt-2 flex flex-wrap gap-3 text-xs text-neutral-600">
                {SRCS.filter((s) => by[s] > 0).map((s) => <span key={s}>{SRC[s].label} {fmtT(by[s])} ตัน ({pct(by[s], tons)})</span>)}
              </div>
            </section>
          )}

          {childLevel && kidList.length > 0 && (
            <section className="rounded-2xl border border-neutral-200 bg-white p-4">
              <h3 className="mb-2 text-sm font-extrabold text-neutral-900">{childLevel === 'dist' ? 'แยกอำเภอ' : 'แยกตำบล (เฉพาะลานที่ปักหมุดแล้ว)'} · กดเพื่อดูลึกลงไป</h3>
              <div className="space-y-1.5">
                {kidList.map(([name, t]) => (
                  <button key={name} type="button" onClick={() => onArea(childLevel === 'dist' ? { prov: area.prov, dist: name } : { prov: area.prov, dist: area.dist, sub: name })}
                    className="grid w-full grid-cols-[minmax(0,10rem)_1fr_auto] items-center gap-2 rounded-lg px-1 py-0.5 text-left text-xs hover:bg-emerald-50">
                    <span className="truncate font-medium text-neutral-800">{childLevel === 'dist' ? `อ.${name}` : `ต.${name}`}</span>
                    <span className="h-3 rounded-full bg-neutral-100"><span className="block h-3 rounded-full bg-emerald-500" style={{ width: `${(t / kMax) * 100}%` }} /></span>
                    <span className="w-24 text-right font-bold text-neutral-800">{fmtT(t)} <span className="font-normal text-neutral-400">{pct(t, tons)}</span></span>
                  </button>
                ))}
              </div>
            </section>
          )}

          <section className="rounded-2xl border border-neutral-200 bg-white p-4">
            <div className="mb-2 flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-extrabold text-neutral-900">กลุ่มลานในพื้นที่นี้ ({yards.length.toLocaleString()})</h3>
              {yards.length > 8 && (
                <label className="ml-auto flex items-center gap-1 rounded-lg border border-neutral-300 px-2 text-xs">
                  <Search size={13} className="text-neutral-400" />
                  <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="ค้นชื่อลาน" className="w-32 py-1 outline-none" />
                </label>
              )}
            </div>
            {yards.length === 0 ? <div className="py-4 text-center text-sm text-neutral-400">{noArea ? 'ยังไม่มีหมุด จึงไม่รู้ว่ามาจากลานไหนในพื้นที่' : 'ช่วงนี้ยังไม่มีใบชั่งจากลานในพื้นที่นี้'}</div> : (
              <div className="max-h-[50vh] overflow-auto">
                <table className="w-full text-sm">
                  <thead className="sticky top-0 bg-white text-xs text-neutral-500">
                    <tr className="border-b"><th className="py-1.5 pr-2 text-left font-medium">กลุ่มลาน</th><th className="px-2 py-1.5 text-left font-medium">สาขา</th><th className="px-2 py-1.5 text-right font-medium">ตัน</th><th className="px-2 py-1.5 text-right font-medium">ใบ</th><th className="py-1.5 pl-2 text-right font-medium">ส่งล่าสุด</th></tr>
                  </thead>
                  <tbody>
                    {yShown.map((g) => (
                      <tr key={g.key} className="border-b border-neutral-50 align-top">
                        <td className="py-1.5 pr-2 font-medium text-neutral-900">{g.name}<div className="mt-0.5 h-1.5 rounded-full bg-neutral-100"><div className="h-1.5 rounded-full bg-emerald-500" style={{ width: `${(g.tons / (yards[0]?.tons || 1)) * 100}%` }} /></div></td>
                        <td className="px-2 py-1.5 text-xs text-neutral-600">{g.branches.length ? g.branches.map((b) => <div key={b.yard_id}>{branchLabel(b)}</div>) : '—'}</td>
                        <td className="px-2 py-1.5 text-right font-bold"><Num onClick={() => onGroup(g)}>{fmtT(g.tons)}</Num></td>
                        <td className="px-2 py-1.5 text-right"><Num className="text-emerald-600/80" onClick={() => onGroup(g)}>{g.slips.toLocaleString()}</Num></td>
                        <td className="whitespace-nowrap py-1.5 pl-2 text-right text-xs text-neutral-500">{thDate(g.last)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <p className="mt-2 text-[11px] text-neutral-500">กลุ่มลานที่มีหลายสาขา ตันรวมทั้งกลุ่ม (ใบชั่งเขียนชื่อลานเดียวกันทุกสาขา)</p>
          </section>
        </div>
      </div>
    </div>
  );
}

// ตารางว่าง: บอกเหตุผล (ตัวกรองแหล่งซ่อนอยู่ / ช่วงที่เลือกยังไม่มีใบชั่ง) แทนคำว่า "ไม่มีข้อมูล"
function EmptyRow({ colSpan, need, src, period, onShowAll }: { colSpan: number; need: Src | null; src: Src | null; period: string; onShowAll: () => void }) {
  const hidden = need != null && src != null && src !== need;
  return (
    <tr><td colSpan={colSpan} className="px-2 py-6 text-center text-sm text-neutral-500">
      {hidden ? (
        <>
          <div>ตอนนี้เลือกดูเฉพาะแหล่ง “{src} {SRC[src].label}” อยู่ ตารางนี้แสดงเฉพาะ “{need} {SRC[need].label}” จึงไม่แสดง</div>
          <button type="button" onClick={onShowAll} className="mt-2 rounded-lg border border-emerald-600 px-3 py-1 text-xs font-bold text-emerald-700 hover:bg-emerald-50">ดูทั้งหมด</button>
        </>
      ) : (
        <div>{period} ยังไม่มีใบชั่ง{need ? `จาก${SRC[need].label}` : ''}</div>
      )}
    </td></tr>
  );
}

function MoreButton({ shown, total, onClick }: { shown: boolean; total: number; onClick: () => void }) {
  if (total <= LIMIT) return null;
  return (
    <button type="button" onClick={onClick} className="mt-2 text-xs font-bold text-emerald-700 hover:underline">
      {shown ? `แสดง ${LIMIT} อันดับแรก` : `แสดงทั้งหมด ${total.toLocaleString()} รายการ`}
    </button>
  );
}

// ตัวเลขกดดูรายละเอียดได้ทุกช่อง แทนปุ่ม "ดู" (คุณตั้ม 12 ธ.ค. 69)
function Num({ onClick, children, className = '' }: { onClick: () => void; children: ReactNode; className?: string }) {
  return (
    <button type="button" onClick={(e) => { e.stopPropagation(); onClick(); }} title="กดดูรายละเอียดและกราฟ"
      className={`tabular-nums text-emerald-700 decoration-dotted underline-offset-2 hover:underline ${className}`}>
      {children}
    </button>
  );
}

export default function CassavaOrigin() {
  const { isAuditSC, loading: permLoading } = usePermissions();
  // ตัวกรองเก็บใน URL (?y=&mo=&p=&s=) → refresh/แชร์ลิงก์คงค่า
  const [sp, setSp] = useSearchParams();
  const year = Number(sp.get('y')) || CURRENT_YEAR;
  const month = sp.get('mo') ? Number(sp.get('mo')) : null;
  const navigate = useNavigate();
  const [yardOpen, setYardOpen] = useState<YardFull | null>(null);
  // กดตัวเลขของกลุ่มลาน: ปักหมุดแล้ว → เปิดหน้าลาน (ใบชั่งทุกใบ) · ยังไม่ปักหมุด → รายการใบชั่งค้นด้วยชื่อลาน
  async function onGroup(g: { name: string; branches: OriginBranch[] }) {
    const id = g.branches[0]?.yard_id;
    if (id) {
      try {
        const y = (await getYardsFull()).find((r) => r.yard_id === id);
        if (y) { setYardOpen(y); return; }
      } catch (e) { toast(e instanceof Error ? e.message : String(e), 'error'); return; }
    }
    const qs = new URLSearchParams({ y: String(year), q: g.name });
    if (month) qs.set('mo', String(month));
    navigate(`/cassava-weighing?${qs.toString()}`);
  }
  const plant = sp.get('p') ?? '';
  // ประเภทมัน (คุณตั้ม 12 ธ.ค. 69): มันลาน ตามตำแหน่งหมุดลานได้ · มันไร่ ตามยาก จึงแยกดู
  const kindRaw = sp.get('k') ?? '';
  const kind = KINDS.some((x) => x.v === kindRaw) ? kindRaw : '';
  const srcRaw = Number(sp.get('s'));
  const src: Src | null = srcRaw === 1 || srcRaw === 2 || srcRaw === 3 ? srcRaw : null;
  const setParams = (patch: Record<string, string | null>) => setSp((p) => {
    const n = new URLSearchParams(p);
    Object.entries(patch).forEach(([k, v]) => { if (v == null || v === '') n.delete(k); else n.set(k, v); });
    return n;
  }, { replace: true });

  const { data, loading, error } = useAsync(
    () => (isAuditSC ? Promise.resolve([] as CassavaOriginRow[]) : getCassavaOrigin(year, month, plant, kind)),
    [year, month, plant, kind, isAuditSC]
  );
  const monthly = useAsync(
    () => (isAuditSC ? Promise.resolve([] as MonthAgg[]) : loadMonthly(year, plant, kind)),
    [year, plant, kind, isAuditSC]
  );
  const all = useMemo(() => data ?? [], [data]);
  const rows = useMemo(() => (src ? all.filter((r) => r.src === src) : all), [all, src]);

  // การ์ดคิดจากทุกแหล่ง (ตามปี/เดือน/โรงงาน) — คลิกการ์ด = กรองแหล่ง
  const card = useMemo(() => {
    const c = { tons: zero(), slips: zero() };
    all.forEach((r) => { c.tons[r.src] += r.tons; c.slips[r.src] += r.slips; });
    return { ...c, total: SRCS.reduce((s, k) => s + c.tons[k], 0), totalSlips: SRCS.reduce((s, k) => s + c.slips[k], 0) };
  }, [all]);
  const tree = useMemo(() => buildTree(rows), [rows]);
  const groups = useMemo(() => buildYardGroups(rows), [rows]);
  const unpinned = useMemo(() => buildUnpinned(rows), [rows]);
  const unpinnedTons = useMemo(() => unpinned.reduce((s, u) => s + u.tons, 0), [unpinned]);

  const [openProv, setOpenProv] = useState<Set<string>>(new Set());
  const [openDist, setOpenDist] = useState<Set<string>>(new Set());
  const [allGroups, setAllGroups] = useState(false);
  const [allUnpinned, setAllUnpinned] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [area, setArea] = useState<Area | null>(null);
  const toggle = (set: Set<string>, setter: (s: Set<string>) => void, k: string) => {
    const n = new Set(set);
    if (n.has(k)) n.delete(k); else n.add(k);
    setter(n);
  };
  const expandAll = () => {
    setOpenProv(new Set(tree.map((p) => p.name)));
    setOpenDist(new Set(tree.flatMap((p) => p.districts.filter((d) => d.subs.length).map((d) => `${p.name}|${d.name}`))));
  };
  const collapseAll = () => { setOpenProv(new Set()); setOpenDist(new Set()); };

  const periodText = `ปี ${year}${month ? ` เดือน ${MONTHS[month - 1]}` : ''}${plant ? ` โรงงาน ${PLANTS.find((x) => x.v === plant)?.label ?? plant}` : ''}${kind ? ` ${kind}` : ''}`;
  const showAll = () => setParams({ s: null });
  const scopeText = `ปี ${year}${month ? ` เดือน ${MONTHS[month - 1]}` : ' ทั้งปี'} · โรงงาน ${plant || 'ทั้งหมด'} · ประเภท ${kind || 'มันไร่ + มันลาน'} · แหล่ง ${src ? `${src} ${SRC[src].label}` : 'ทั้งหมด'}`;

  async function runExport() {
    setExporting(true);
    try {
      const tot = rows.reduce((s, r) => s + r.tons, 0);
      const summary = [
        ...SRCS.filter((s) => !src || s === src).map((s) => {
          const t = rows.filter((r) => r.src === s);
          const tons = t.reduce((a, r) => a + r.tons, 0);
          return { 'แหล่ง': `${s} ${SRC[s].label}`, 'ระดับที่รู้': SRC[s].hint, 'ตัน': t3(tons), '% ของตัน': tot > 0 ? Math.round((tons / tot) * 1000) / 10 : 0, 'ใบชั่ง': t.reduce((a, r) => a + r.slips, 0) };
        }),
        { 'แหล่ง': 'รวม', 'ระดับที่รู้': '', 'ตัน': t3(tot), '% ของตัน': tot > 0 ? 100 : 0, 'ใบชั่ง': rows.reduce((a, r) => a + r.slips, 0) },
        { 'แหล่ง': '' },
        { 'แหล่ง': 'ขอบเขต', 'ระดับที่รู้': scopeText },
        { 'แหล่ง': 'หมายเหตุ', 'ระดับที่รู้': 'พื้นที่มาจากหมุดลานเท่านั้น · แหล่ง 2 และ 3 ยังไม่มีหมุด จึงไม่ระบุพื้นที่ (ไม่ใช้ที่อยู่ผู้ขาย)' },
        { 'แหล่ง': 'หมายเหตุ', 'ระดับที่รู้': 'ใบชั่งเขียนชื่อลานเดียวกันทุกสาขา จึงแยกตันรายสาขาไม่ได้ — แสดงตันรวมทั้งกลุ่ม' },
        { 'แหล่ง': 'ออกเมื่อ', 'ระดับที่รู้': new Date().toLocaleString('th-TH') },
      ];
      const dist = tree.flatMap((p) => p.districts.map((d) => ({
        'จังหวัด': p.name, 'อำเภอ': d.name, 'ตัน': t3(d.tons), 'ใบชั่ง': d.slips,
        'ตัน แหล่ง1 ลานปักหมุด': t3(d.by[1]), 'ตัน แหล่ง2 ลานยังไม่ปักหมุด': t3(d.by[2]), 'ตัน แหล่ง3 ผู้ขายรายย่อย': t3(d.by[3]),
      })));
      const subs = tree.flatMap((p) => p.districts.flatMap((d) => d.subs.map((s) => ({
        'จังหวัด': p.name, 'อำเภอ': d.name, 'ตำบล': s.name, 'ตัน': t3(s.tons), 'ใบชั่ง': s.slips,
      }))));
      const grp = groups.map((g) => ({
        'กลุ่มลาน': g.name, 'จำนวนสาขา': g.branches.length || 1,
        'สาขา (ตำบล · อำเภอ · จังหวัด)': g.branches.map((b) => `${branchLabel(b)} · ${b.province || '—'}`).join(' / '),
        'โรงงานที่ส่ง': [...g.plants].sort().join(', '),
        'ตันรวมทั้งกลุ่ม': t3(g.tons), 'ใบชั่ง': g.slips, 'ส่งล่าสุด': g.last ?? '',
      }));
      const unp = unpinned.map((u) => ({
        'ชื่อลาน': u.name,
        'โรงงานที่ส่ง': [...u.plants].sort().join(', '),
        'ตัน': t3(u.tons), 'ใบชั่ง': u.slips, 'ส่งล่าสุด': u.last ?? '',
      }));
      const scope = `${year}${month ? '-' + String(month).padStart(2, '0') : ''}${plant ? '_' + plant : ''}${kind ? '_' + kind : ''}${src ? '_แหล่ง' + src : ''}`;
      await exportExcelSheets(`ที่มาหัวมัน_${scope}.xlsx`, [
        { name: 'สรุป', rows: summary },
        { name: 'จังหวัด-อำเภอ', rows: dist },
        { name: 'ตำบล', rows: subs },
        { name: 'กลุ่มลาน', rows: grp },
        { name: 'ลานยังไม่ปักหมุด', rows: unp },
      ]);
      toast('ดาวน์โหลด Excel แล้ว', 'success');
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Export ไม่สำเร็จ', 'error');
    } finally { setExporting(false); }
  }

  if (permLoading) return null;
  if (isAuditSC) {
    return (
      <main className="mx-auto max-w-3xl px-4 py-6">
        <h1 className="mb-4 text-2xl font-extrabold text-neutral-900">ที่มาหัวมัน</h1>
        <div className="flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-900">
          <Lock size={18} className="mt-0.5 shrink-0" />
          <span>บัญชี Audit (SC) ไม่มีสิทธิ์ดูข้อมูลที่มาหัวมันรายลาน/รายพื้นที่</span>
        </div>
      </main>
    );
  }

  const shownGroups = allGroups ? groups : groups.slice(0, LIMIT);
  const shownUnpinned = allUnpinned ? unpinned : unpinned.slice(0, LIMIT);

  return (
    <main className="mx-auto max-w-[1600px] px-4 sm:px-6 pt-1.5 sm:pt-2 pb-6">
      <div className="mb-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-neutral-200 pb-2.5">
        <div>
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold mb-1">
            <MapPinned size={13} className="text-emerald-600" />
            <span>Cassava Origin</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-neutral-900 tracking-tight">ที่มาหัวมัน — มันมาจากพื้นที่ไหน</h1>
          <p className="mt-0.5 text-xs text-neutral-500">ใบชั่งหัวมันตามปี/เดือน/โรงงาน · ลานจากหมุดในระบบเกษตร · พื้นที่มาจากหมุดเท่านั้น · ไม่มีหมุด = ยังไม่รู้พื้นที่</p>
        </div>
        <button onClick={runExport} disabled={exporting || loading || !rows.length} title="ตามตัวกรองปี/เดือน/โรงงาน/แหล่งบนจอ"
          className="inline-flex items-center gap-1.5 self-start rounded-xl border border-emerald-600 bg-white px-3 py-2 text-sm font-medium text-emerald-700 hover:bg-emerald-50 disabled:opacity-60">
          <Download size={15} /> {exporting ? 'กำลังสร้างไฟล์…' : 'Export Excel'}
        </button>
      </div>

      {/* แยกมันลาน / มันไร่ ให้ชัด (คุณตั้ม 16 ธ.ค. 69) */}
      <div className="mb-3 flex flex-wrap items-center gap-2">
        {[
          { v: 'มันลาน', label: 'มันลาน', sub: 'ผ่านลานรวบรวม · รู้ลาน/พื้นที่', Icon: Warehouse, on: 'border-emerald-500 bg-emerald-50 text-emerald-900' },
          { v: 'มันไร่', label: 'มันไร่', sub: 'เกษตรกรส่งตรง · ดูว่ามีใครบ้าง', Icon: Sprout, on: 'border-amber-500 bg-amber-50 text-amber-900' },
          { v: '', label: 'รวมทั้งสองแบบ', sub: 'เทียบมันลานกับมันไร่', Icon: Layers, on: 'border-sky-500 bg-sky-50 text-sky-900' },
        ].map((t) => (
          <button key={t.v || 'all'} type="button" onClick={() => setParams({ k: t.v || null })}
            className={`flex items-center gap-2 rounded-xl border-2 px-4 py-2 text-left transition ${kind === t.v ? t.on : 'border-neutral-200 bg-white text-neutral-700 hover:bg-neutral-50'}`}>
            <t.Icon size={20} />
            <span><span className="block text-base font-extrabold leading-tight">{t.label}</span><span className="block text-[11px] opacity-75">{t.sub}</span></span>
          </button>
        ))}
        <span className="ml-2 text-xs font-semibold text-neutral-500">โรงงาน</span>
        <Seg value={plant} options={PLANTS} onChange={(v) => setParams({ p: v || null })} />
      </div>

      <YearCompare plant={plant} kind={kind} />

      {kind === 'มันไร่' ? <FarmSellers plant={plant} /> : (<>
      <h2 className="mb-2 mt-2 text-lg font-extrabold text-neutral-900">{kind ? 'มันลาน' : 'มันลาน + มันไร่'} — มาจากพื้นที่ไหน (เลือกปี/เดือน)</h2>
      <div className="mb-3 flex flex-wrap items-center gap-2 text-sm">
        <select value={year} onChange={(e) => setParams({ y: e.target.value })}
          className="rounded-lg border border-neutral-300 px-3 py-1.5 font-medium outline-none focus:border-emerald-500">
          {YEARS.map((y) => <option key={y} value={y}>ปี {y}</option>)}
        </select>
        <select value={month ?? ''} onChange={(e) => setParams({ mo: e.target.value || null })}
          className="rounded-lg border border-neutral-300 px-3 py-1.5 font-medium outline-none focus:border-emerald-500">
          <option value="">ทุกเดือน (ทั้งปี)</option>
          {MONTHS.map((m, i) => <option key={m} value={i + 1}>เดือน {m}</option>)}
        </select>
        <span className="ml-1 text-xs font-semibold text-neutral-500">แหล่ง</span>
        <Seg value={src ? String(src) : ''} options={[{ v: '', label: 'ทั้งหมด' }, ...SRCS.map((s) => ({ v: String(s), label: `${s} ${SRC[s].label}` }))]}
          onChange={(v) => setParams({ s: v || null })} />
      </div>

      <div className="mb-3 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
        <Info size={14} className="mt-0.5 shrink-0" />
        <span>จังหวัด/อำเภอ/ตำบล มาจากหมุดลานในระบบเท่านั้น · แหล่ง 2 และ 3 ยังไม่มีหมุด จึงรวมอยู่แถว “ยังไม่มีหมุด” (ไม่ใช้ที่อยู่ผู้ขาย) — ปักหมุดลานเพิ่มเมื่อไร ตันจะย้ายไปอยู่พื้นที่จริงเอง</span>
      </div>

      {error && <div className="mb-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">โหลดข้อมูลไม่สำเร็จ: {error}</div>}

      {/* การ์ด 4 ใบ: รวม + 3 แหล่ง */}
      <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <button type="button" onClick={() => setParams({ s: null })}
          className={`rounded-2xl border border-t-4 border-t-sky-600 bg-white p-4 text-left shadow-sm transition ${!src ? 'ring-2 ring-sky-100' : 'hover:shadow-md'}`}>
          <div className="text-xs font-semibold text-neutral-500">รวมทั้งหมด</div>
          <div className="mt-1 text-2xl font-extrabold text-neutral-900">{loading ? '…' : fmtT(card.total)} <span className="text-sm font-semibold text-neutral-500">ตัน</span></div>
          <div className="mt-1 text-xs text-neutral-500">{card.totalSlips.toLocaleString()} ใบชั่ง</div>
        </button>
        {SRCS.map((s) => (
          <button key={s} type="button" onClick={() => setParams({ s: src === s ? null : String(s) })}
            className={`rounded-2xl border border-t-4 ${SRC[s].top} bg-white p-4 text-left shadow-sm transition ${src === s ? 'ring-2 ring-emerald-100 border-emerald-300' : 'hover:shadow-md'}`}>
            <div className="text-xs font-semibold text-neutral-500">{s}. {SRC[s].label}</div>
            <div className="mt-1 text-2xl font-extrabold text-neutral-900">{loading ? '…' : fmtT(card.tons[s])} <span className="text-sm font-semibold text-neutral-500">ตัน</span></div>
            <div className="mt-1 text-xs text-neutral-500">{pct(card.tons[s], card.total)} · {card.slips[s].toLocaleString()} ใบ</div>
            <span className="mt-2 inline-block rounded-md bg-neutral-100 px-1.5 py-0.5 text-[10px] font-bold text-neutral-600">{SRC[s].hint}</span>
          </button>
        ))}
      </div>

      <MonthlyChart data={monthly.data} loading={monthly.loading} year={year} month={month} src={src}
        onPick={(m) => setParams({ mo: m ? String(m) : null })} />
      {monthly.error && <div className="mb-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">โหลดกราฟรายเดือนไม่สำเร็จ: {monthly.error}</div>}

      {loading ? (
        <div className="rounded-2xl border border-neutral-200 bg-white p-8 text-center text-sm text-neutral-400">กำลังโหลด…</div>
      ) : (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
          {/* จังหวัด → อำเภอ → ตำบล */}
          <section className="rounded-2xl border border-neutral-200 bg-white p-4 shadow-sm">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-extrabold text-neutral-900">ตามจังหวัด → อำเภอ → ตำบล</h2>
              <div className="flex gap-2 text-xs font-bold">
                <button type="button" onClick={expandAll} className="text-emerald-700 hover:underline">ขยายทั้งหมด</button>
                <button type="button" onClick={collapseAll} className="text-neutral-500 hover:underline">ยุบทั้งหมด</button>
              </div>
            </div>
            <div className="max-h-[640px] overflow-auto">
              <table className="w-full text-sm">
                <thead className="sticky top-0 z-10 bg-neutral-50 text-xs text-neutral-600">
                  <tr>
                    <th className="px-2 py-2 text-left font-bold">พื้นที่</th>
                    <th className="px-2 py-2 text-right font-bold">ตัน</th>
                    <th className="px-2 py-2 text-right font-bold">ใบ</th>
                    <th className="w-[35%] px-2 py-2 text-left font-bold">สัดส่วนที่มา</th>
                  </tr>
                </thead>
                <tbody>
                  {tree.length === 0 && <EmptyRow colSpan={4} need={null} src={src} period={periodText} onShowAll={showAll} />}
                  {tree.map((p) => {
                    const po = openProv.has(p.name);
                    return (
                      <Fragment key={p.name}>
                        <tr className="cursor-pointer border-t border-neutral-100 hover:bg-neutral-50" onClick={() => toggle(openProv, setOpenProv, p.name)}>
                          <td className="px-2 py-2 font-bold text-neutral-900">
                            <span className="inline-flex items-center gap-1"><ChevronRight size={14} className={`shrink-0 text-neutral-400 transition-transform ${po ? 'rotate-90' : ''}`} />{p.name}</span>
                          </td>
                          <td className="px-2 py-2 text-right font-bold"><Num onClick={() => setArea({ prov: p.name })}>{fmtT(p.tons)}</Num></td>
                          <td className="px-2 py-2 text-right"><Num className="text-emerald-600/80" onClick={() => setArea({ prov: p.name })}>{p.slips.toLocaleString()}</Num></td>
                          <td className="cursor-pointer px-2 py-2" title="กดดูรายละเอียดและกราฟ" onClick={(e) => { e.stopPropagation(); setArea({ prov: p.name }); }}><SrcBar by={p.by} total={p.tons} /></td>
                        </tr>
                        {po && p.districts.map((d) => {
                          const dk = `${p.name}|${d.name}`;
                          const dO = openDist.has(dk);
                          return (
                            <Fragment key={dk}>
                              <tr className={`border-t border-neutral-50 ${d.subs.length ? 'cursor-pointer hover:bg-neutral-50' : ''}`}
                                onClick={() => d.subs.length && toggle(openDist, setOpenDist, dk)}>
                                <td className="py-1.5 pl-7 pr-2 text-neutral-800">
                                  <span className="inline-flex items-center gap-1">
                                    {d.subs.length ? <ChevronRight size={13} className={`shrink-0 text-neutral-400 transition-transform ${dO ? 'rotate-90' : ''}`} /> : <span className="w-[13px]" />}
                                    อ.{d.name}
                                  </span>
                                </td>
                                <td className="px-2 py-1.5 text-right"><Num onClick={() => setArea({ prov: p.name, dist: d.name })}>{fmtT(d.tons)}</Num></td>
                                <td className="px-2 py-1.5 text-right"><Num className="text-emerald-600/80" onClick={() => setArea({ prov: p.name, dist: d.name })}>{d.slips.toLocaleString()}</Num></td>
                                <td className="cursor-pointer px-2 py-1.5" title="กดดูรายละเอียดและกราฟ" onClick={(e) => { e.stopPropagation(); setArea({ prov: p.name, dist: d.name }); }}><SrcBar by={d.by} total={d.tons} /></td>
                              </tr>
                              {dO && d.subs.map((s) => (
                                <tr key={`${dk}|${s.name}`} className="bg-neutral-50/60 text-xs text-neutral-600">
                                  <td className="py-1 pl-14 pr-2">ต.{s.name}</td>
                                  <td className="px-2 py-1 text-right"><Num onClick={() => setArea({ prov: p.name, dist: d.name, sub: s.name })}>{fmtT(s.tons)}</Num></td>
                                  <td className="px-2 py-1 text-right"><Num className="text-emerald-600/80" onClick={() => setArea({ prov: p.name, dist: d.name, sub: s.name })}>{s.slips.toLocaleString()}</Num></td>
                                  <td className="px-2 py-1" />
                                </tr>
                              ))}
                            </Fragment>
                          );
                        })}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-neutral-500">
              <span>แถบสี:</span>
              {SRCS.map((s) => <span key={s} className="inline-flex items-center gap-1"><span className={`h-2 w-2 rounded-sm ${SRC[s].bar}`} />{SRC[s].label}</span>)}
              <span>· ตำบลมีเฉพาะลานที่ปักหมุดแล้ว</span>
            </div>
          </section>

          <div className="space-y-4">
            {(!src || src === 1) && <TopDistrictChart tree={tree} period={periodText} onPick={(prov, dist) => setArea({ prov, dist })} />}
            {/* กลุ่มลาน (แหล่ง 1) */}
            <section className="rounded-2xl border border-neutral-200 bg-white p-4 shadow-sm">
              <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="font-extrabold text-neutral-900">กลุ่มลาน (รวมทุกสาขา)</h2>
                <span className="text-xs font-bold text-neutral-500">{groups.length.toLocaleString()} กลุ่ม · ตันรวมทั้งกลุ่ม</span>
              </div>
              <div className="max-h-[520px] overflow-auto">
                <table className="w-full text-sm">
                  <thead className="sticky top-0 z-10 bg-neutral-50 text-xs text-neutral-600">
                    <tr>
                      <th className="px-2 py-2 text-left font-bold">กลุ่มลาน</th>
                      <th className="px-2 py-2 text-left font-bold">สาขา (ตำบล · อำเภอ)</th>
                      <th className="px-2 py-2 text-right font-bold">ตัน</th>
                      <th className="px-2 py-2 text-right font-bold">ใบ</th>
                      <th className="px-2 py-2 text-right font-bold">ส่งล่าสุด</th>
                    </tr>
                  </thead>
                  <tbody>
                    {groups.length === 0 && <EmptyRow colSpan={5} need={1} src={src} period={periodText} onShowAll={showAll} />}
                    {shownGroups.map((g) => (
                      <tr key={g.key} className="border-t border-neutral-100 align-top">
                        <td className="px-2 py-1.5 font-medium text-neutral-900">
                          {g.name}
                          {g.branches.length > 1 && <span className="ml-1.5 rounded-md bg-sky-50 px-1.5 py-0.5 text-[10px] font-bold text-sky-700">{g.branches.length} สาขา</span>}
                        </td>
                        <td className="px-2 py-1.5 text-xs text-neutral-600">
                          {g.branches.length ? g.branches.map((b) => <div key={b.yard_id}>{branchLabel(b)}</div>) : '—'}
                        </td>
                        <td className="px-2 py-1.5 text-right font-bold"><Num onClick={() => onGroup(g)}>{fmtT(g.tons)}</Num></td>
                        <td className="px-2 py-1.5 text-right"><Num className="text-emerald-600/80" onClick={() => onGroup(g)}>{g.slips.toLocaleString()}</Num></td>
                        <td className="whitespace-nowrap px-2 py-1.5 text-right text-xs text-neutral-500">{thDate(g.last)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <MoreButton shown={allGroups} total={groups.length} onClick={() => setAllGroups((x) => !x)} />
              <p className="mt-2 text-[11px] text-neutral-500">ใบชั่งเขียนชื่อลานเดียวกันทุกสาขา จึงแยกตันรายสาขาไม่ได้ — แสดงตันรวมทั้งกลุ่ม</p>
            </section>

            {/* ลานยังไม่ปักหมุด (แหล่ง 2) */}
            <section className="rounded-2xl border border-neutral-200 bg-white p-4 shadow-sm">
              <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="font-extrabold text-neutral-900">ลานที่ส่งมัน แต่ยังไม่ได้ปักหมุด</h2>
                <span className="text-xs font-bold text-neutral-500">{unpinned.length.toLocaleString()} ลาน · {fmtT(unpinnedTons)} ตัน</span>
              </div>
              <div className="max-h-[520px] overflow-auto">
                <table className="w-full text-sm">
                  <thead className="sticky top-0 z-10 bg-neutral-50 text-xs text-neutral-600">
                    <tr>
                      <th className="px-2 py-2 text-left font-bold">ชื่อลาน</th>
                      <th className="px-2 py-2 text-left font-bold">โรงงานที่ส่ง</th>
                      <th className="px-2 py-2 text-right font-bold">ตัน</th>
                      <th className="px-2 py-2 text-right font-bold">ใบ</th>
                      <th className="px-2 py-2 text-right font-bold">ส่งล่าสุด</th>
                    </tr>
                  </thead>
                  <tbody>
                    {unpinned.length === 0 && <EmptyRow colSpan={5} need={2} src={src} period={periodText} onShowAll={showAll} />}
                    {shownUnpinned.map((u) => (
                      <tr key={u.key} className="border-t border-neutral-100 align-top">
                        <td className="px-2 py-1.5 font-medium text-neutral-900">{u.name}</td>
                        <td className="px-2 py-1.5 text-xs text-neutral-600">
                          {u.areas.slice(0, 2).map((a) => <div key={a.name}>{a.name}</div>)}
                          {u.areas.length > 2 && <div className="text-neutral-400" title={u.areas.slice(2).map((a) => a.name).join(' / ')}>+{u.areas.length - 2} โรงงาน</div>}
                        </td>
                        <td className="px-2 py-1.5 text-right font-bold"><Num onClick={() => onGroup({ name: u.name, branches: [] })}>{fmtT(u.tons)}</Num></td>
                        <td className="px-2 py-1.5 text-right"><Num className="text-emerald-600/80" onClick={() => onGroup({ name: u.name, branches: [] })}>{u.slips.toLocaleString()}</Num></td>
                        <td className="whitespace-nowrap px-2 py-1.5 text-right text-xs text-neutral-500">{thDate(u.last)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <MoreButton shown={allUnpinned} total={unpinned.length} onClick={() => setAllUnpinned((x) => !x)} />
              <p className="mt-2 text-[11px] text-neutral-500">ชื่อลานจากวงเล็บในชื่อผู้ขาย (ล.…) · ให้ทีมภาคสนามใช้ไปปักหมุดลาน</p>
            </section>
          </div>
        </div>
      )}
      <LanYears plant={plant} />
      </>)}
      {area && <AreaDetail area={area} rows={all.filter((r) => !src || r.src === src)} monthly={monthly.data?.map((m) => m.filter((r) => !src || r.src === src))}
        year={year} month={month} onArea={setArea} onClose={() => setArea(null)} onGroup={onGroup} />}
      {yardOpen && (
        <Suspense fallback={null}>
          <YardDetail yard={yardOpen} onClose={() => setYardOpen(null)} onEdit={() => { setYardOpen(null); navigate('/yards'); }} onChanged={() => {}} />
        </Suspense>
      )}
    </main>
  );
}
