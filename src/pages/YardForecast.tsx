// คาดการณ์มันรายลาน (คุณตั้ม 16 ธ.ค. 69)
// หน้าเดียว: แผนที่อยู่กลาง → กดจุดลาน หรือ "กรองตามกรอบแผนที่" แล้วตัวเลข กราฟฤดู ปฏิทิน และอันดับ 1–สุดท้าย เปลี่ยนตามทันที
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { MapContainer, TileLayer, CircleMarker, Rectangle, Circle, Tooltip, useMap, useMapEvents } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { CalendarRange, Crosshair, Layers, MapPinOff, Search, TrendingDown, TrendingUp, Minus, X, ArrowDownWideNarrow, ArrowUpNarrowWide, PhoneCall } from 'lucide-react';
import { useAsync } from '@/lib/useAsync';
import { getLanYardSeries } from '@/lib/queries';
import { Skeleton } from '@/components/States';
import { PLANTS, UNPINNED, fmtT, plantLabel } from '@/lib/lanTracking';
import {
  GISTDA_STEP, DEFAULT_RADIUS_KM, FLAG_LABEL, TH_MONTHS, applyFlags, buildYards, entityKey, forecastAfter, getGistdaTiles, getYardGeo,
  monthsOf, scoreYards, seasonOf, type Fc, type YardRow,
} from '@/lib/yardForecast';

const CURRENT_YEAR = new Date().getFullYear();
const YEARS = [CURRENT_YEAR, CURRENT_YEAR - 1, CURRENT_YEAR - 2];
const GROUPS = ['ทั้งหมด', 'ในเครือ', 'นอกเครือ', 'ไม่ทราบสถานะ', UNPINNED];
const FROM = `${CURRENT_YEAR - 3}-01-01`;
const TO = `${CURRENT_YEAR}-12-31`;
const CENTER: [number, number] = [16.6, 104.1];

const UP = '#059669', DOWN = '#dc2626', FLAT = '#64748b', NEW = '#2563eb';
function changeColor(e: YardRow): string {
  if (e.tons === 0 && e.tonsLY === 0) return '#a3a3a3';
  if (e.changePct == null) return NEW;
  return e.changePct > 10 ? UP : e.changePct < -10 ? DOWN : FLAT;
}

function Change({ pct, ly }: { pct: number | null; ly: number }) {
  if (pct == null) return <span className="text-neutral-400">{ly === 0 ? 'ใหม่' : '-'}</span>;
  const Icon = pct > 10 ? TrendingUp : pct < -10 ? TrendingDown : Minus;
  return (
    <span className={`inline-flex items-center gap-1 tabular-nums ${pct > 10 ? 'text-emerald-700' : pct < -10 ? 'text-red-600' : 'text-neutral-500'}`}>
      <Icon size={13} aria-hidden /> {pct > 0 ? '+' : ''}{pct.toFixed(0)}%
    </span>
  );
}

function Stat({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: 'down' | 'warn' }) {
  return (
    <div className="rounded-xl border border-neutral-200 bg-white px-4 py-3">
      <div className="text-xs text-neutral-500">{label}</div>
      <div className={`text-xl font-bold tabular-nums ${tone === 'down' ? 'text-red-600' : tone === 'warn' ? 'text-amber-600' : 'text-neutral-900'}`}>{value}</div>
      {sub && <div className="text-[11px] text-neutral-400">{sub}</div>}
    </div>
  );
}

// จับกรอบแผนที่ (ใช้กรองตามที่เห็น) + บินไปลานที่เลือกจากตาราง
function MapSync({ onBounds, flyTo }: { onBounds: (b: L.LatLngBounds) => void; flyTo: { lat: number; lng: number; n: number } | null }) {
  const map = useMap();
  useMapEvents({ moveend: () => onBounds(map.getBounds()) });
  useEffect(() => { onBounds(map.getBounds()); }, [map, onBounds]);
  useEffect(() => { if (flyTo) map.flyTo([flyTo.lat, flyTo.lng], Math.max(map.getZoom(), 11), { duration: 0.6 }); }, [flyTo, map]);
  return null;
}

// กราฟฤดู: แท่ง = ปีที่เลือก · เส้น = ปีก่อน · เส้นประ = เฉลี่ยปีก่อน ๆ · แท่งขอบประ = คาดการณ์เดือนถัดไป
function SeasonChart({ season, year, fc }: { season: Map<number, number[]>; year: number; fc: Fc[] }) {
  const cur = season.get(year) ?? Array(12).fill(0);
  const ly = season.get(year - 1) ?? Array(12).fill(0);
  const prevYears = [...season.keys()].filter((y) => y < year);
  const avg = Array.from({ length: 12 }, (_, i) => (prevYears.length ? prevYears.reduce((s, y) => s + (season.get(y)?.[i] ?? 0), 0) / prevYears.length : 0));
  const fcHere = fc.filter((f) => f.y === year);
  const max = Math.max(1, ...cur, ...ly, ...avg, ...fcHere.map((f) => f.tons));
  const W = 640, H = 180, P = 28, bw = (W - P) / 12;
  const y = (v: number) => H - 18 - (v / max) * (H - 30);
  const line = (a: number[]) => a.map((v, i) => `${i ? 'L' : 'M'}${P + i * bw + bw / 2},${y(v)}`).join(' ');
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label="มันเข้ารายเดือน เทียบปีก่อน">
      {[0.5, 1].map((f) => (
        <g key={f}>
          <line x1={P} x2={W} y1={y(max * f)} y2={y(max * f)} stroke="#e5e5e5" />
          <text x={P - 4} y={y(max * f) + 4} textAnchor="end" fontSize="10" fill="#a3a3a3">{fmtT(max * f / 1000)}k</text>
        </g>
      ))}
      {cur.map((v, i) => (
        <rect key={i} x={P + i * bw + 4} y={y(v)} width={bw - 8} height={Math.max(0, H - 18 - y(v))} rx={3} fill="#10b981">
          <title>{`${TH_MONTHS[i]} ${year + 543}: ${fmtT(v)} ตัน · ปีก่อน ${fmtT(ly[i])} ตัน`}</title>
        </rect>
      ))}
      {fcHere.map((f) => (
        <rect key={f.m} x={P + f.m * bw + 4} y={y(f.tons)} width={bw - 8} height={Math.max(0, H - 18 - y(f.tons))} rx={3} fill="#10b98122" stroke="#047857" strokeDasharray="4 3">
          <title>{`คาดการณ์ ${TH_MONTHS[f.m]} ทั้งเดือน: ~${fmtT(f.tons)} ตัน`}</title>
        </rect>
      ))}
      <path d={line(avg)} fill="none" stroke="#a3a3a3" strokeWidth={1.5} strokeDasharray="4 3" />
      <path d={line(ly)} fill="none" stroke="#f59e0b" strokeWidth={2} />
      {TH_MONTHS.map((m, i) => <text key={m} x={P + i * bw + bw / 2} y={H - 4} textAnchor="middle" fontSize="10" fill="#737373">{m}</text>)}
    </svg>
  );
}

// ปฏิทินมันเข้า: แถว = ลาน · ช่อง = เดือน (เฉลี่ยทุกปีที่มี) · เข้ม = เดือนที่ลานนั้นส่งเยอะ
function SeasonHeat({ rows }: { rows: YardRow[] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[520px] border-separate text-[11px]" style={{ borderSpacing: 2 }}>
        <thead><tr><th className="w-40" />{TH_MONTHS.map((m) => <th key={m} className="font-normal text-neutral-400">{m}</th>)}</tr></thead>
        <tbody>
          {rows.map((e) => {
            const yrs = [...e.byYM.values()];
            const avg = Array.from({ length: 12 }, (_, i) => (yrs.length ? yrs.reduce((s, a) => s + a[i], 0) / yrs.length : 0));
            const mx = Math.max(1, ...avg);
            return (
              <tr key={e.key}>
                <td className="truncate pr-2 text-neutral-700" title={e.name}>{e.name}</td>
                {avg.map((v, i) => (
                  <td key={i} className="h-5 rounded" style={{ background: v > 0 ? `rgba(16,185,129,${(0.12 + 0.88 * (v / mx)).toFixed(2)})` : '#f5f5f5' }}
                    title={`${e.name} · ${TH_MONTHS[i]} เฉลี่ย ${fmtT(v)} ตัน/ปี`} />
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export default function YardForecast() {
  const [sp, setSp] = useSearchParams();
  const plant = sp.get('plant') ?? 'ALL';
  const year = Number(sp.get('y')) || CURRENT_YEAR;
  const month = Number(sp.get('m')) || 0;
  const set = (k: string, v: string) => setSp((p) => { const n = new URLSearchParams(p); n.set(k, v); return n; }, { replace: true });

  const [group, setGroup] = useState('ทั้งหมด');
  const [text, setText] = useState('');
  const [asc, setAsc] = useState(false);
  const [byMap, setByMap] = useState(false);
  const [showGistda, setShowGistda] = useState(true);
  const [sel, setSel] = useState<string | null>(null);
  const [bounds, setBounds] = useState<L.LatLngBounds | null>(null);
  const [flyTo, setFlyTo] = useState<{ lat: number; lng: number; n: number } | null>(null);
  const [showAll, setShowAll] = useState(false);
  const rowRefs = useRef(new Map<string, HTMLTableRowElement>());

  const series = useAsync(() => getLanYardSeries(FROM, TO, 'month', plant === 'ALL' ? null : plant), [plant]);
  const geo = useAsync(() => getYardGeo(), []);
  const gis = useAsync(() => getGistdaTiles(), []);
  const tiles = useMemo(() => gis.data?.tiles ?? [], [gis.data]);

  const lastData = useMemo(() => {
    const ps = (series.data ?? []).map((r) => r.period).sort();
    const d = ps.length ? new Date(ps[ps.length - 1] + 'T00:00:00') : new Date();
    return { y: d.getFullYear(), m: d.getMonth() };
  }, [series.data]);
  // เดือนล่าสุดยังไม่จบ → หาวันล่าสุดที่มีใบชั่ง แล้วดึงยอดปีก่อนช่วงวันเดียวกัน (เทียบให้แฟร์)
  const partialQ = useAsync(async () => {
    if (!series.data?.length) return null;
    const { y, m } = lastData;
    const mm = String(m + 1).padStart(2, '0');
    const days = await getLanYardSeries(`${y}-${mm}-01`, `${y}-${mm}-31`, 'day', plant === 'ALL' ? null : plant);
    const lastDay = days.reduce((mx, r) => (r.period > mx ? r.period : mx), '');
    if (!lastDay) return null;
    const dd = Number(lastDay.slice(8, 10));
    const monthEnd = new Date(y, m + 1, 0).getDate();
    if (dd >= monthEnd) return { lastDay, partial: null };
    const lyRows = await getLanYardSeries(`${y - 1}-${mm}-01`, `${y - 1}-${mm}-${String(dd).padStart(2, '0')}`, 'month', plant === 'ALL' ? null : plant);
    const ly = new Map<string, number>();
    lyRows.forEach((r) => ly.set(entityKey(r), (ly.get(entityKey(r)) ?? 0) + (Number(r.tons) || 0)));
    return { lastDay, partial: { y, m, ly, dd } };
  }, [series.data, plant]);
  const partial = partialQ.data?.partial ?? null;
  const lastDone = useMemo(() => (partial ? (lastData.m === 0 ? { y: lastData.y - 1, m: 11 } : { y: lastData.y, m: lastData.m - 1 }) : lastData), [partial, lastData]);

  const base = useMemo(() => (series.data && geo.data ? buildYards(series.data, geo.data) : []), [series.data, geo.data]);
  const months = useMemo(() => monthsOf(year, month, lastData), [year, month, lastData]);
  const scored = useMemo(() => {
    const s = scoreYards(base, year, months, tiles, partial);
    applyFlags(s, lastDone);
    return s;
  }, [base, year, months, tiles, partial, lastDone]);

  // ชุดที่ใช้ทั้งหน้า: กลุ่ม + ค้นชื่อ + (กรองตามกรอบแผนที่)
  const scope = useMemo(() => scored.filter((e) =>
    (group === 'ทั้งหมด' || e.group === group) &&
    (!text || e.name.includes(text) || e.amphoe.includes(text) || e.province.includes(text)) &&
    (!byMap || (bounds && e.lat != null && e.lng != null && bounds.contains([e.lat, e.lng])))), [scored, group, text, byMap, bounds]);

  const ranked = useMemo(() => {
    const r = [...scope].sort((a, b) => b.tons - a.tons || b.tonsLY - a.tonsLY);
    return r.map((e, i) => ({ e, rank: i + 1 }));
  }, [scope]);
  const shown = useMemo(() => {
    const r = asc ? [...ranked].reverse() : ranked;
    return showAll ? r : r.slice(0, 100);
  }, [ranked, asc, showAll]);

  const selRow = sel ? scored.find((e) => e.key === sel) ?? null : null;
  const focus = useMemo(() => (selRow ? [selRow] : scope), [selRow, scope]);
  const yearsAvail = useMemo(() => [CURRENT_YEAR - 3, CURRENT_YEAR - 2, CURRENT_YEAR - 1, CURRENT_YEAR], []);
  const season = useMemo(() => seasonOf(focus, yearsAvail.filter((y) => y <= year)), [focus, yearsAvail, year]);
  // เดือนที่ยังไม่จบ: คาดการณ์ทั้งเดือน = ยอดจริงถึงวันนี้ + ส่วนที่เหลือของเดือนตามสูตร (สมมติว่ามันเข้าเฉลี่ยเท่ากันทุกวัน)
  const fc = useMemo(() => {
    if (year !== lastData.y) return [];
    const all = seasonOf(focus, yearsAvail);
    const out = forecastAfter(all, lastDone, partial ? 2 : 1);
    if (partial && out[0] && out[0].m === partial.m) {
      const sofar = all.get(partial.y)?.[partial.m] ?? 0;
      const monthEnd = new Date(partial.y, partial.m + 1, 0).getDate();
      out[0] = { ...out[0], tons: sofar + out[0].tons * (1 - partial.dd / monthEnd) };
    }
    return out;
  }, [focus, yearsAvail, lastDone, lastData, year, partial]);

  const total = focus.reduce((s, e) => s + e.tons, 0);
  const totalLY = focus.reduce((s, e) => s + e.tonsLY, 0);
  const sending = focus.filter((e) => e.tons > 0).length;
  const follow = scope.filter((e) => e.flag && e.flag !== 'nomatch').sort((a, b) => (b.tonsLY - b.tons) - (a.tonsLY - a.tons));
  const noMatch = scope.filter((e) => e.flag === 'nomatch').length;
  const pinned = scope.filter((e) => e.lat != null && e.lng != null);
  const maxT = Math.max(1, ...pinned.map((e) => e.tons));
  const maxRai = Math.max(1, ...tiles.map((t) => t.rai));
  const upTo = partial && year === partial.y ? `${partial.dd} ${TH_MONTHS[partial.m]}` : TH_MONTHS[lastData.m];
  const periodText = month ? `${partial && year === partial.y && month - 1 === partial.m ? `1–${upTo}` : TH_MONTHS[month - 1]} ${year + 543}` : year === lastData.y ? `ม.ค.–${upTo} ${year + 543}` : `ปี ${year + 543}`;

  function pick(e: YardRow, fly: boolean) {
    setSel((s) => (s === e.key ? null : e.key));
    if (fly && e.lat != null && e.lng != null) setFlyTo({ lat: e.lat, lng: e.lng, n: Date.now() });
    if (!fly) setTimeout(() => rowRefs.current.get(e.key)?.scrollIntoView({ block: 'center', behavior: 'smooth' }), 50);
  }

  const loading = series.loading || geo.loading;
  const err = series.error || geo.error;

  return (
    <main className="mx-auto max-w-[1600px] px-4 sm:px-6 pt-2 pb-6">
      <div className="mb-3 flex flex-wrap items-end justify-between gap-3 border-b border-neutral-200 pb-2.5">
        <div>
          <div className="mb-1 inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-800">
            <CalendarRange size={13} aria-hidden /> คาดการณ์มันรายลาน
          </div>
          <h1 className="text-2xl font-extrabold text-neutral-900 sm:text-3xl">มันเข้ารายลาน เทียบพื้นที่ปลูก</h1>
          <p className="mt-1 text-xs text-neutral-500">ใบชั่ง D365 (มันลาน) ถึง {partialQ.data?.lastDay ? new Date(partialQ.data.lastDay + 'T00:00:00').toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: '2-digit' }) : `${TH_MONTHS[lastData.m]} ${lastData.y + 543}`} · พื้นที่มันจาก GISTDA รอบ {gis.data?.date ?? '-'} · กดจุดลานบนแผนที่หรือแถวในตาราง แล้วทุกส่วนเปลี่ยนตาม</p>
        </div>
        <Link to="/lan-tracking" className="rounded-lg border border-neutral-300 bg-white px-3 py-1.5 text-sm font-medium text-neutral-700 hover:bg-neutral-50">ติดตามลาน</Link>
      </div>

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="flex gap-1">
          {[['ALL', 'ทุกโรงงาน'], ...PLANTS.map((p) => [p.code, p.label])].map(([c, l]) => (
            <button key={c} onClick={() => { set('plant', c); setSel(null); }} className={`rounded-lg px-3 py-1.5 text-sm font-medium ${plant === c ? 'bg-neutral-800 text-white' : 'border bg-white text-neutral-600'}`}>{l}</button>
          ))}
        </div>
        <select value={year} onChange={(e) => set('y', e.target.value)} className="rounded-lg border border-neutral-300 px-3 py-1.5 text-sm" aria-label="ปี">
          {YEARS.map((y) => <option key={y} value={y}>ปี {y + 543}</option>)}
        </select>
        <select value={month} onChange={(e) => set('m', e.target.value)} className="rounded-lg border border-neutral-300 px-3 py-1.5 text-sm" aria-label="เดือน">
          <option value={0}>ทั้งปี</option>
          {TH_MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
        </select>
        <select value={group} onChange={(e) => setGroup(e.target.value)} className="rounded-lg border border-neutral-300 px-3 py-1.5 text-sm" aria-label="กลุ่มลาน">
          {GROUPS.map((g) => <option key={g}>{g}</option>)}
        </select>
        <label className="relative">
          <Search size={14} className="absolute left-2.5 top-2.5 text-neutral-400" aria-hidden />
          <input value={text} onChange={(e) => setText(e.target.value)} placeholder="ค้นชื่อลาน / อำเภอ / จังหวัด" className="rounded-lg border border-neutral-300 py-1.5 pl-8 pr-3 text-sm" />
        </label>
        <button onClick={() => setByMap((v) => !v)} className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium ${byMap ? 'bg-emerald-700 text-white' : 'border bg-white text-neutral-600'}`}>
          <Crosshair size={14} aria-hidden /> กรองตามกรอบแผนที่
        </button>
        {selRow && (
          <button onClick={() => setSel(null)} className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-sm text-emerald-800">
            <X size={14} aria-hidden /> เลือกอยู่: {selRow.name}
          </button>
        )}
      </div>

      {loading && <Skeleton rows={10} />}
      {err && <div className="text-red-600">{err}</div>}

      {!loading && !err && (
        <>
          <div className="mb-3 grid grid-cols-2 gap-3 md:grid-cols-4">
            <Stat label={`มันเข้า ${selRow ? selRow.name : plant === 'ALL' ? 'ทุกโรงงาน' : plantLabel(plant)} · ${periodText}`} value={`${fmtT(total)} ตัน`} sub={`ช่วงเดียวกันปีก่อน ${fmtT(totalLY)} ตัน`} />
            <Stat label="เทียบช่วงเดียวกันปีก่อน" value={totalLY > 0 ? `${total >= totalLY ? '+' : ''}${(((total - totalLY) / totalLY) * 100).toFixed(0)}%` : '-'} tone={totalLY > 0 && total < totalLY ? 'down' : undefined} />
            <Stat label="ลาน/ผู้ขายที่ส่งในช่วงนี้" value={selRow ? (selRow.tons > 0 ? 'ส่ง' : 'ไม่ส่ง') : `${sending} / ${focus.length}`} sub={byMap ? 'เฉพาะลานในกรอบแผนที่' : undefined} />
            <Stat label={fc[0] ? `คาดการณ์ ${TH_MONTHS[fc[0].m]} ${fc[0].y + 543} ทั้งเดือน` : 'คาดการณ์'} value={fc[0] ? `~${fmtT(fc[0].tons)} ตัน` : '-'}
              sub={fc[0] ? `${fc[1] ? `${TH_MONTHS[fc[1].m]} ~${fmtT(fc[1].tons)} ตัน · ` : ''}ปีนี้${fc[0].ratio >= 1 ? 'สูง' : 'ต่ำ'}กว่าปีก่อน ๆ ${Math.abs((fc[0].ratio - 1) * 100).toFixed(0)}%` : 'เลือกปีปัจจุบันเพื่อดูคาดการณ์'} />
          </div>

          <div className="grid gap-3 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
            <section className="rounded-xl border border-neutral-200 bg-white p-2">
              <div className="mb-1 flex flex-wrap items-center gap-3 px-1 text-[11px] text-neutral-500">
                <span>จุดใหญ่ = ส่งเยอะ</span>
                <span className="inline-flex items-center gap-1"><i className="h-2.5 w-2.5 rounded-full" style={{ background: UP }} />เพิ่ม</span>
                <span className="inline-flex items-center gap-1"><i className="h-2.5 w-2.5 rounded-full" style={{ background: FLAT }} />ทรงตัว</span>
                <span className="inline-flex items-center gap-1"><i className="h-2.5 w-2.5 rounded-full" style={{ background: DOWN }} />ลดลง</span>
                <span className="inline-flex items-center gap-1"><i className="h-2.5 w-2.5 rounded-full" style={{ background: NEW }} />ใหม่</span>
                <label className="ml-auto inline-flex items-center gap-1"><input type="checkbox" checked={showGistda} onChange={(e) => setShowGistda(e.target.checked)} /><Layers size={12} aria-hidden /> พื้นที่มัน GISTDA</label>
              </div>
              <div className="h-[460px] overflow-hidden rounded-lg">
                <MapContainer center={CENTER} zoom={8} preferCanvas className="h-full w-full">
                  <TileLayer url="https://mt1.google.com/vt/lyrs=m&x={x}&y={y}&z={z}" maxZoom={20} attribution="Google Maps" />
                  <MapSync onBounds={setBounds} flyTo={flyTo} />
                  {showGistda && tiles.map((t) => (
                    <Rectangle key={`${t.tx}_${t.ty}`} bounds={[[t.ty * GISTDA_STEP, t.tx * GISTDA_STEP], [(t.ty + 1) * GISTDA_STEP, (t.tx + 1) * GISTDA_STEP]]}
                      pathOptions={{ stroke: false, fillColor: '#ca8a04', fillOpacity: 0.08 + 0.5 * Math.sqrt(t.rai / maxRai) }} interactive={false} />
                  ))}
                  {selRow && selRow.lat != null && selRow.lng != null && (
                    <Circle center={[selRow.lat, selRow.lng]} radius={(selRow.radiusKm ?? DEFAULT_RADIUS_KM) * 1000} pathOptions={{ color: '#047857', weight: 1.5, fillOpacity: 0.05, dashArray: '5 4' }} interactive={false} />
                  )}
                  {pinned.map((e) => (
                    <CircleMarker key={e.key} center={[e.lat as number, e.lng as number]} radius={4 + 16 * Math.sqrt(e.tons / maxT)}
                      pathOptions={{ color: sel === e.key ? '#111827' : '#ffffff', weight: sel === e.key ? 2.5 : 1, fillColor: changeColor(e), fillOpacity: sel && sel !== e.key ? 0.35 : 0.85 }}
                      eventHandlers={{ click: () => pick(e, false) }}>
                      <Tooltip>{`${e.name} · ${fmtT(e.tons)} ตัน${e.changePct != null ? ` (${e.changePct > 0 ? '+' : ''}${e.changePct.toFixed(0)}%)` : ''}${e.rai ? ` · มัน ${fmtT(e.rai)} ไร่ในรัศมี` : ''}`}</Tooltip>
                    </CircleMarker>
                  ))}
                </MapContainer>
              </div>
              <p className="mt-1 px-1 text-[11px] text-neutral-400">สีเหลืองจาง–เข้ม = ไร่มันต่อช่อง ~4 กม. · วงประ = รัศมีลานที่ใช้นับไร่มัน (ยังไม่ตั้งรัศมี ใช้ {DEFAULT_RADIUS_KM} กม.) · ลานที่ยังไม่ปักหมุดไม่อยู่บนแผนที่</p>
            </section>

            <section className="flex flex-col gap-3">
              <div className="rounded-xl border border-neutral-200 bg-white p-3">
                <h2 className="text-sm font-semibold text-neutral-800">มันเข้ารายเดือน {selRow ? `· ${selRow.name}` : byMap ? '· ลานในกรอบแผนที่' : ''}</h2>
                <div className="mb-1 flex flex-wrap gap-3 text-[11px] text-neutral-500">
                  <span className="inline-flex items-center gap-1"><i className="h-2.5 w-3 rounded-sm bg-emerald-500" />ปี {year + 543}</span>
                  <span className="inline-flex items-center gap-1"><i className="h-0.5 w-4 bg-amber-500" />ปี {year + 542}</span>
                  <span className="inline-flex items-center gap-1"><i className="h-0 w-4 border-t border-dashed border-neutral-400" />เฉลี่ยปีก่อน ๆ</span>
                  {fc.some((f) => f.y === year) && <span className="inline-flex items-center gap-1"><i className="h-2.5 w-3 rounded-sm border border-dashed border-emerald-700" />คาดการณ์</span>}
                </div>
                <SeasonChart season={season} year={year} fc={fc} />
              </div>
              <div className="rounded-xl border border-neutral-200 bg-white p-3">
                <h2 className="mb-1 text-sm font-semibold text-neutral-800">ปฏิทินมันเข้า (เข้ม = เดือนที่ลานนั้นส่งเยอะ เฉลี่ยทุกปี)</h2>
                <SeasonHeat rows={selRow ? [selRow] : ranked.slice(0, 10).map((r) => r.e)} />
              </div>
            </section>
          </div>

          <section className="mt-3 rounded-xl border border-neutral-200 bg-white">
            <div className="flex flex-wrap items-center gap-2 border-b border-neutral-100 px-3 py-2">
              <h2 className="text-sm font-semibold text-neutral-800">อันดับลาน / ผู้ขาย · {periodText}</h2>
              <span className="text-xs text-neutral-400">{ranked.length} รายการ</span>
              <button onClick={() => setAsc((v) => !v)} className="ml-auto inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs text-neutral-600">
                {asc ? <ArrowUpNarrowWide size={13} aria-hidden /> : <ArrowDownWideNarrow size={13} aria-hidden />} {asc ? 'สุดท้ายขึ้นก่อน' : 'อันดับ 1 ขึ้นก่อน'}
              </button>
            </div>
            <div className="max-h-[560px] overflow-auto">
              <table className="w-full min-w-[980px] text-sm">
                <thead className="sticky top-0 bg-neutral-50 text-xs text-neutral-500">
                  <tr>
                    <th className="px-3 py-2 text-right">อันดับ</th>
                    <th className="px-3 py-2 text-left">ลาน</th>
                    <th className="px-3 py-2 text-left">อำเภอ</th>
                    <th className="px-3 py-2 text-right">ตัน</th>
                    <th className="px-3 py-2 text-right">สัดส่วน</th>
                    <th className="px-3 py-2 text-right">เทียบปีก่อน</th>
                    <th className="px-3 py-2 text-right" title="ไร่มัน GISTDA ที่จุดกลางช่องอยู่ในรัศมีลาน">ไร่มันในรัศมี</th>
                    <th className="px-3 py-2 text-right" title="ตัน 12 เดือนล่าสุด ÷ ไร่มันในรัศมี × 1,000">ตัน/1,000 ไร่</th>
                    <th className="px-3 py-2 text-left">ต้องดู</th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map(({ e, rank }) => (
                    <tr key={e.key} ref={(el) => { if (el) rowRefs.current.set(e.key, el); else rowRefs.current.delete(e.key); }}
                      onClick={() => pick(e, true)}
                      className={`cursor-pointer border-t border-neutral-100 ${sel === e.key ? 'bg-emerald-50' : 'hover:bg-neutral-50'}`}>
                      <td className="px-3 py-2 text-right tabular-nums text-neutral-400">{rank}</td>
                      <td className="px-3 py-2">
                        <div className="flex items-center gap-2">
                          {e.yardId ? <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: changeColor(e) }} aria-hidden /> : <MapPinOff size={13} className="shrink-0 text-amber-500" aria-label={UNPINNED} />}
                          <span className="font-medium text-neutral-900">{e.name}</span>
                        </div>
                        <div className="pl-[18px] text-[11px] text-neutral-400">{e.group}{plant === 'ALL' && e.plants.length ? ` · ${e.plants.map(plantLabel).join(', ')}` : ''}</div>
                      </td>
                      <td className="px-3 py-2 text-neutral-600">{e.amphoe || '-'}</td>
                      <td className="px-3 py-2 text-right font-semibold tabular-nums">{fmtT(e.tons)}</td>
                      <td className="px-3 py-2 text-right tabular-nums text-neutral-500">{(e.share * 100).toFixed(1)}%</td>
                      <td className="px-3 py-2 text-right"><Change pct={e.changePct} ly={e.tonsLY} /></td>
                      <td className="px-3 py-2 text-right tabular-nums text-neutral-600">{e.rai == null ? <span className="text-neutral-300">-</span> : fmtT(e.rai)}</td>
                      <td className="px-3 py-2 text-right tabular-nums text-neutral-600">{e.perKRai == null ? <span className="text-neutral-300">-</span> : fmtT(e.perKRai)}</td>
                      <td className="px-3 py-2">{e.flag && <span className={`rounded-md px-2 py-0.5 text-[11px] ${e.flag === 'lowshare' ? 'bg-amber-50 text-amber-800' : 'bg-red-50 text-red-700'}`}>{FLAG_LABEL[e.flag]}</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {ranked.length > 100 && (
              <button onClick={() => setShowAll((v) => !v)} className="w-full border-t border-neutral-100 py-2 text-xs text-neutral-600 hover:bg-neutral-50">
                {showAll ? 'แสดงแค่ 100 แถว' : `แสดงครบทั้ง ${ranked.length} รายการ`}
              </button>
            )}
          </section>

          <section className="mt-3 rounded-xl border border-neutral-200 bg-white p-3">
            <h2 className="mb-2 inline-flex items-center gap-1.5 text-sm font-semibold text-neutral-800"><PhoneCall size={15} aria-hidden /> ลานที่ควรตาม ({follow.length})</h2>
            {noMatch > 0 && (
              <p className="mb-2 text-xs text-amber-700">อีก {noMatch} ลานที่ปักหมุดแล้วแต่ยังไม่มีใบชั่งที่จับคู่ จึงยังเทียบไม่ได้ · จับคู่ได้ที่ <Link to="/yards" className="underline">ลานรับซื้อ</Link> ปุ่ม &quot;จับคู่ลาน (ใบชั่งจริง)&quot;</p>
            )}
            {follow.length === 0 ? <p className="text-xs text-neutral-400">ไม่มีลานที่เข้าเกณฑ์ในชุดที่เลือก</p> : (
              <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
                {follow.slice(0, 30).map((e) => (
                  <button key={e.key} onClick={() => pick(e, true)} className="rounded-lg border border-neutral-200 px-3 py-2 text-left hover:bg-neutral-50">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate font-medium text-neutral-900">{e.name}</span>
                      <span className={`shrink-0 rounded-md px-2 py-0.5 text-[11px] ${e.flag === 'lowshare' ? 'bg-amber-50 text-amber-800' : 'bg-red-50 text-red-700'}`}>{e.flag && FLAG_LABEL[e.flag]}</span>
                    </div>
                    <div className="text-[11px] text-neutral-500">
                      {e.amphoe || '-'} · ช่วงนี้ {fmtT(e.tons)} ตัน · ปีก่อน {fmtT(e.tonsLY)} ตัน{e.rai ? ` · มัน ${fmtT(e.rai)} ไร่ในรัศมี` : ''}
                    </div>
                  </button>
                ))}
              </div>
            )}
            <p className="mt-2 text-[11px] text-neutral-400">
              เกณฑ์: ลดลง = ต่ำกว่าปีก่อนเกิน 30% (ปีก่อน ≥ 50 ตัน) · ปีก่อนส่ง ปีนี้ยังไม่ส่ง = ปีก่อน ≥ 50 ตัน ช่วงนี้ 0 · พื้นที่เยอะแต่ส่งน้อย = ไร่มันในรัศมีสูงกว่าค่ากลาง แต่ตัน/1,000 ไร่ ต่ำกว่า 1/4 ของค่ากลาง ·
              คาดการณ์ = เฉลี่ยเดือนเดียวกันปีก่อน ๆ × ระดับของปีนี้ (จำกัด ±50%) · ไร่มันในรัศมีของลานที่อยู่ใกล้กันนับซ้ำกันได้ · ชื่อในใบชั่งที่ยังไม่จับคู่กับลานแสดงเป็น "{UNPINNED}"
            </p>
          </section>
        </>
      )}
    </main>
  );
}
