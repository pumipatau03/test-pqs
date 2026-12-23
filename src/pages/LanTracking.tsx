import { useMemo, useState } from 'react';
import { useSearchParams, Link } from 'react-router-dom';
import { Activity, TrendingUp, TrendingDown, Minus, Search, MapPinOff, ListChecks } from 'lucide-react';
import { useAsync } from '@/lib/useAsync';
import { getLanYardSeries } from '@/lib/queries';
import { Skeleton, EmptyState } from '@/components/States';
import { networkColor } from '@/lib/colors';
import { PLANTS, UNPINNED, buildEntities, fmtT, periodList, periodLabel, plantLabel, type Grain, type LanEntity } from '@/lib/lanTracking';

const CURRENT_YEAR = new Date().getFullYear();
const YEARS = [CURRENT_YEAR, CURRENT_YEAR - 1, CURRENT_YEAR - 2];
const GROUPS = ['ทั้งหมด', 'ในเครือ', 'นอกเครือ', 'ไม่ทราบสถานะ', UNPINNED];

function Spark({ values }: { values: number[] }) {
  const max = Math.max(1, ...values);
  const w = 4, gap = 1, h = 22;
  return (
    <svg width={values.length * (w + gap)} height={h} className="block" aria-hidden>
      {values.map((v, i) => {
        const bh = v > 0 ? Math.max(2, (v / max) * h) : 1;
        return <rect key={i} x={i * (w + gap)} y={h - bh} width={w} height={bh} rx={1} className={v > 0 ? 'fill-emerald-500' : 'fill-neutral-200'} />;
      })}
    </svg>
  );
}

function Trend({ pct }: { pct: number | null }) {
  if (pct == null) return <span className="text-neutral-300">-</span>;
  const up = pct > 5, down = pct < -5;
  const Icon = up ? TrendingUp : down ? TrendingDown : Minus;
  return (
    <span className={`inline-flex items-center gap-1 tabular-nums ${up ? 'text-emerald-700' : down ? 'text-red-600' : 'text-neutral-500'}`}>
      <Icon size={13} /> {pct > 0 ? '+' : ''}{pct.toFixed(0)}%
    </span>
  );
}

function Stat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="rounded-xl border border-neutral-200 bg-white px-4 py-3">
      <div className="text-xs text-neutral-500">{label}</div>
      <div className="text-xl font-bold tabular-nums text-neutral-900">{value}</div>
      {sub && <div className="text-[11px] text-neutral-400">{sub}</div>}
    </div>
  );
}

export default function LanTracking() {
  const [sp, setSp] = useSearchParams();
  const plant = sp.get('plant') ?? 'MUK';
  const year = Number(sp.get('y')) || CURRENT_YEAR;
  const grain = (sp.get('g') === 'week' ? 'week' : 'month') as Grain;
  const set = (k: string, v: string) => setSp((p) => { const n = new URLSearchParams(p); n.set(k, v); return n; }, { replace: true });
  const [group, setGroup] = useState('ทั้งหมด');
  const [text, setText] = useState('');

  const from = `${year}-01-01`, to = `${year}-12-31`;
  const { data, loading, error } = useAsync(() => getLanYardSeries(from, to, grain, plant === 'ALL' ? null : plant), [from, to, grain, plant]);
  const periods = useMemo(() => periodList(from, to, grain), [from, to, grain]);
  const all = useMemo(() => (data ? buildEntities(data, periods) : []), [data, periods]);
  const list = useMemo(() => all.filter((e) =>
    (group === 'ทั้งหมด' || e.group === group) &&
    (!text || e.name.includes(text) || e.amphoe.includes(text))), [all, group, text]);

  const total = all.reduce((s, e) => s + e.tons, 0);
  const pinnedTons = all.filter((e) => e.yardId).reduce((s, e) => s + e.tons, 0);
  const activeNow = all.filter((e) => e.series[e.series.length - 1] > 0 || e.series[e.series.length - 2] > 0).length;
  const n = periods.length;
  const stopped = all.filter((e) => e.tons > 0 && n >= 3 && e.series.slice(n - 2).every((t) => t === 0)).length;
  const unit = grain === 'month' ? 'เดือน' : 'สัปดาห์';

  return (
    <main className="mx-auto max-w-[1600px] px-4 sm:px-6 pt-2 pb-6">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3 border-b border-neutral-200 pb-2.5">
        <div>
          <div className="mb-1 inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-800">
            <Activity size={13} /> ติดตามลาน
          </div>
          <h1 className="text-2xl font-extrabold text-neutral-900 sm:text-3xl">ติดตามการส่งมันลาน</h1>
          <p className="mt-1 text-xs text-neutral-500">ยอดจากใบชั่ง D365 (มันลาน) รวมเข้าหมุดลาน · อัปเดตทุก 10 นาที · ชื่อที่ยังไม่มีหมุดแสดงเป็น "{UNPINNED}"</p>
        </div>
        <Link to="/lan-screening" className="inline-flex items-center gap-1.5 rounded-lg border border-neutral-300 bg-white px-3 py-1.5 text-sm font-medium text-neutral-700 hover:bg-neutral-50">
          <ListChecks size={15} /> คัดกรองลาน
        </Link>
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="flex gap-1">
          {[...PLANTS.map((p) => [p.code, p.label]), ['ALL', 'ทุกโรงงาน']].map(([c, l]) => (
            <button key={c} onClick={() => set('plant', c)} className={`rounded-lg px-3 py-1.5 text-sm font-medium ${plant === c ? 'bg-neutral-800 text-white' : 'border bg-white text-neutral-600'}`}>{l}</button>
          ))}
        </div>
        <select value={year} onChange={(e) => set('y', e.target.value)} className="rounded-lg border border-neutral-300 px-3 py-1.5 text-sm">
          {YEARS.map((y) => <option key={y} value={y}>ปี {y + 543}</option>)}
        </select>
        <select value={grain} onChange={(e) => set('g', e.target.value)} className="rounded-lg border border-neutral-300 px-3 py-1.5 text-sm">
          <option value="month">รายเดือน</option>
          <option value="week">รายสัปดาห์</option>
        </select>
        <select value={group} onChange={(e) => setGroup(e.target.value)} className="rounded-lg border border-neutral-300 px-3 py-1.5 text-sm">
          {GROUPS.map((g) => <option key={g}>{g}</option>)}
        </select>
        <label className="relative">
          <Search size={14} className="absolute left-2.5 top-2.5 text-neutral-400" />
          <input value={text} onChange={(e) => setText(e.target.value)} placeholder="ค้นชื่อลาน / อำเภอ" className="rounded-lg border border-neutral-300 py-1.5 pl-8 pr-3 text-sm" />
        </label>
      </div>

      {loading && <Skeleton rows={10} />}
      {error && <div className="text-red-600">{error}</div>}
      {!loading && !error && all.length === 0 && <EmptyState title="ยังไม่มีข้อมูลมันลานในช่วงนี้" icon={<Activity size={40} />} />}

      {!loading && all.length > 0 && (
        <>
          <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
            <Stat label={`มันลาน ${plant === 'ALL' ? 'ทุกโรงงาน' : plantLabel(plant)} ปี ${year + 543}`} value={`${fmtT(total)} ตัน`} sub={`${all.length} ลาน/ชื่อ`} />
            <Stat label="ผูกเข้าหมุดลานได้" value={`${total ? ((pinnedTons / total) * 100).toFixed(0) : 0}%`} sub={`${fmtT(pinnedTons)} ตัน`} />
            <Stat label={`ส่งใน 2 ${unit}ล่าสุด`} value={`${activeNow} ลาน`} />
            <Stat label={`เคยส่ง แต่ 2 ${unit}ล่าสุดไม่ส่ง`} value={`${stopped} ลาน`} sub="ควรตามก่อน" />
          </div>

          <div className="overflow-x-auto rounded-xl border border-neutral-200 bg-white">
            <table className="w-full min-w-[980px] text-sm">
              <thead className="bg-neutral-50 text-xs text-neutral-500">
                <tr>
                  <th className="px-3 py-2 text-right">#</th>
                  <th className="px-3 py-2 text-left">ลาน</th>
                  <th className="px-3 py-2 text-left">อำเภอ</th>
                  <th className="px-3 py-2 text-right">ตัน</th>
                  <th className="px-3 py-2 text-right">สัดส่วน</th>
                  <th className="px-3 py-2 text-left" title={`แท่งละ 1 ${unit}`}>การส่งราย{unit}</th>
                  <th className="px-3 py-2 text-right" title={`จำนวน${unit}ที่ส่ง ÷ จำนวน${unit}ตั้งแต่เริ่มส่งครั้งแรกของปี`}>ส่งต่อเนื่อง</th>
                  <th className="px-3 py-2 text-right" title={`3 ${unit}ล่าสุดที่จบแล้ว เทียบ 3 ${unit}ก่อนหน้า`}>แนวโน้ม</th>
                  <th className="px-3 py-2 text-right" title="ตันของลานนี้ ÷ ค่ากลางของลานที่ปักหมุดในอำเภอเดียวกัน (แสดงเป็นข้อมูล ไม่มีเกณฑ์)">เทียบในอำเภอ</th>
                  <th className="px-3 py-2 text-left">ส่งล่าสุด</th>
                </tr>
              </thead>
              <tbody>
                {list.map((e: LanEntity, i) => (
                  <tr key={e.key} className="border-t border-neutral-100 hover:bg-neutral-50">
                    <td className="px-3 py-2 text-right tabular-nums text-neutral-400">{i + 1}</td>
                    <td className="px-3 py-2">
                      <div className="flex items-center gap-2">
                        {e.yardId
                          ? <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: networkColor(e.group) }} title={e.group} />
                          : <MapPinOff size={13} className="shrink-0 text-amber-500" aria-label={UNPINNED} />}
                        <span className="font-medium text-neutral-900">{e.name}</span>
                        {e.yardId && <span className="text-[11px] text-neutral-400">{e.yardId}</span>}
                      </div>
                      <div className="pl-[18px] text-[11px] text-neutral-400">{e.group}{plant === 'ALL' ? ` · ${e.plants.map(plantLabel).join(', ')}` : ''}</div>
                    </td>
                    <td className="px-3 py-2 text-neutral-600">{e.amphoe || '-'}</td>
                    <td className="px-3 py-2 text-right font-semibold tabular-nums">{fmtT(e.tons)}</td>
                    <td className="px-3 py-2 text-right tabular-nums text-neutral-500">{(e.share * 100).toFixed(1)}%</td>
                    <td className="px-3 py-2"><Spark values={e.series} /></td>
                    <td className="px-3 py-2 text-right tabular-nums">{(e.continuity * 100).toFixed(0)}%</td>
                    <td className="px-3 py-2 text-right"><Trend pct={e.trendPct} /></td>
                    <td className="px-3 py-2 text-right tabular-nums">{e.vsAmphoePct == null ? <span className="text-neutral-300">-</span> : `${e.vsAmphoePct.toFixed(0)}%`}</td>
                    <td className="px-3 py-2 text-neutral-600">{e.lastPeriod ? periodLabel(e.lastPeriod, grain) : '-'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-[11px] text-neutral-400">เทียบในอำเภอ 100% = เท่าค่ากลางของลานในอำเภอเดียวกัน · คิดเฉพาะอำเภอที่มีลานส่งอย่างน้อย 2 ลาน</p>
        </>
      )}
    </main>
  );
}
