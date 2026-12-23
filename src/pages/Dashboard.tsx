// หน้ารวม (Dashboard) — ตัวกรองละเอียด (คุณตั้มสั่งผ่าน HUB-ตั้ม 20 พ.ย. 2569 · ทำ 21 พ.ย.)
// ตัวกรองทั้งหมดอยู่ในลิงก์ (?y=&m=&b=&k=&gp=&gd=&n=&s=&pl=) → แชร์ลิงก์แล้วอีกคนเห็นเหมือนกัน
//   ช่วงเวลา (ปี/เดือน) + สาขา + ประเภทมัน → ตัวเลขรับซื้อ (ใบชั่ง D365 ผ่าน get_cassava_breakdown)
//   จังหวัด/อำเภอ + สถานะแปลง + พืช → เกษตรกร แปลง รอบปลูก · จังหวัด/อำเภอ + ประเภทลาน → ลาน
//   สาขา → ใบชั่งของโรงงานนั้น + แปลง/ลาน/เกษตรกรที่อยู่ใกล้โรงงานนั้นที่สุด (คุณเบนส์แจ้ง 21 พ.ย.: เลือกสาขาแล้วการ์ดไม่ขยับ)
// ใช้ข้อมูล/ฟังก์ชันที่มีอยู่แล้วทั้งหมด ไม่แก้ฐาน
import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useAsync } from '@/lib/useAsync';
import { getPlotsTable, getPlots, getBranches, getFarmers, getYardsFull, getUsers, getCycleSpans, getCassavaBreakdown, type CassavaBreakdown } from '@/lib/queries';
import { haversineKm, labelPoint, parseRing } from '@/lib/geo';
import { usePermissions } from '@/lib/permissions';
import { normDistrict, normProvince } from '@/lib/areaFilter';
import { STATUS_COLORS, PLANT_COLORS, NETWORK_TYPES, networkColor } from '@/lib/colors';
import Logo from '@/components/Logo';
import {
  Users, Map as MapIcon, Truck, Sprout, FileText, Scale, TrendingUp, TrendingDown, Flag, Hourglass, LayoutDashboard,
  PieChart, BarChart3, ArrowRight, SlidersHorizontal, Link2, RotateCcw, Check, Factory, X, type LucideIcon,
} from 'lucide-react';

const CURRENT_YEAR = new Date().getFullYear();
const YEARS = [CURRENT_YEAR, CURRENT_YEAR - 1, CURRENT_YEAR - 2, CURRENT_YEAR - 3];
const MONTHS = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
const BRANCHES: { code: string; label: string; color: string }[] = [
  { code: 'MUK', label: 'มุกดาหาร', color: '#0ea5e9' },
  { code: 'SKN', label: 'สกลนคร', color: '#10b981' },
  { code: 'KAL', label: 'กาฬสินธุ์', color: '#f59e0b' },
];
const KINDS = ['มันไร่', 'มันลาน'] as const;
const YARD_CARDS = new Set(['ลานรับซื้อ', 'ใบชั่งรับซื้อ', 'น้ำหนักรับซื้อ']); // Academic ไม่เห็น
const FILTER_KEYS = ['m', 'b', 'k', 'gp', 'gd', 'n', 's', 'pl'];
const fmt = (n: number) => Math.round(n).toLocaleString();
// ตัวเลขกดได้ → เปิดรายละเอียด (คุณตั้ม 12 ธ.ค. 69: ทุกตัวเลขกดดูได้ ไม่ต้องมีปุ่ม "ดู")
const NUM = 'hover:underline decoration-dotted underline-offset-2 cursor-pointer';
const TIP = 'กดดูรายละเอียด';
const sel = 'h-9 rounded-lg border border-neutral-300 bg-white px-2.5 text-sm outline-none focus:border-emerald-500';

export default function Dashboard() {
  // Academic (คุณตั้ม 14 ธ.ค. 69): ไม่มีข้อมูลลาน/ใบชั่ง → ซ่อนการ์ด/ตัวกรอง/กราฟรับซื้อและลานทั้งหมด เหลือเกษตรกร แปลง รอบปลูก
  const { isPowerAdmin, noYardData } = usePermissions();
  const [sp, setSp] = useSearchParams();
  const year = Number(sp.get('y')) || CURRENT_YEAR;
  const month = Number(sp.get('m')) || 0; // 0 = ทั้งปี
  const branch = sp.get('b') ?? '';
  const kind = sp.get('k') ?? '';
  const gp = sp.get('gp') ?? '';
  const gd = sp.get('gd') ?? '';
  const net = sp.get('n') ?? '';
  const status = sp.get('s') ?? '';
  const plant = sp.get('pl') ?? '';
  const set = (k: string, v: string | number) => setSp((p) => {
    const n = new URLSearchParams(p);
    if (v === '' || v === 0) n.delete(k); else n.set(k, String(v));
    if (k === 'gp') n.delete('gd'); // เปลี่ยนจังหวัด → ล้างอำเภอ
    return n;
  }, { replace: true });
  const activeCount = FILTER_KEYS.filter((k) => sp.get(k)).length;
  const [copied, setCopied] = useState(false);
  const [showFilters, setShowFilters] = useState(false);

  // ข้อมูลพื้นที่ (โหลดครั้งเดียว กรองที่หน้าเว็บ)
  const base = useAsync(async () => {
    const [plots, farmers, yards, cycles, users, geoPlots, branches] = await Promise.all([
      getPlotsTable(), getFarmers(), (noYardData ? Promise.resolve([]) : getYardsFull()).catch(() => []), getCycleSpans().catch(() => []),
      isPowerAdmin ? getUsers().catch(() => []) : Promise.resolve([]),
      getPlots().catch(() => []), getBranches().catch(() => []),
    ]);
    // สาขาที่ใกล้ที่สุดของแต่ละแปลง/ลาน (ใช้พิกัดโรงงานในหน้าตั้งค่า → สาขา)
    const bpts = branches.map((b) => ({ code: BRANCHES.find((x) => (b.branch_name ?? '').includes(x.label))?.code, at: [Number(b.latitude), Number(b.longitude)] as [number, number] }))
      .filter((b) => b.code && b.at[0] && b.at[1]) as { code: string; at: [number, number] }[];
    const nearest = (at: [number, number] | null) => {
      if (!at || !bpts.length) return null;
      let best: string | null = null, bd = Infinity;
      bpts.forEach((b) => { const d = haversineKm(at, b.at); if (d < bd) { bd = d; best = b.code; } });
      return best;
    };
    const plotBranch = new Map<string, string | null>();
    geoPlots.forEach((p) => plotBranch.set(p.plot_id, nearest(labelPoint(parseRing(p.geojson)))));
    const yardBranch = new Map<string, string | null>();
    yards.forEach((y) => yardBranch.set(y.yard_id, y.latitude && y.longitude ? nearest([Number(y.latitude), Number(y.longitude)]) : null));
    return { plots, farmers, yards, cycles, users, plotBranch, yardBranch };
  }, [isPowerAdmin, noYardData]);

  // รับซื้อรายเดือน × สาขา × ประเภท ของปีที่เลือก + ช่วงก่อนหน้า (ไว้เทียบ)
  const buy = useAsync(async () => {
    if (noYardData) return { months: Array.from({ length: 12 }, () => [] as CassavaBreakdown[]), prevMonths: null };
    const months = await Promise.all(Array.from({ length: 12 }, (_, i) => getCassavaBreakdown(year, i + 1).catch(() => [] as CassavaBreakdown[])));
    // ปีก่อน รายเดือน (เทียบช่วงเดียวกัน: ปีนี้ยังไม่จบ → เทียบ ม.ค.–เดือนนี้ ของปีก่อน ไม่ใช่ทั้งปี)
    const prevMonths = month <= 1 ? await Promise.all(Array.from({ length: 12 }, (_, i) => getCassavaBreakdown(year - 1, i + 1).catch(() => [] as CassavaBreakdown[]))) : null;
    return { months, prevMonths };
  }, [year, month, noYardData]);

  // ---------- กรองพื้นที่ ----------
  const inArea = (r: { province?: string | null; district?: string | null }) =>
    (!gp || normProvince(r.province) === gp) && (!gd || normDistrict(r.district) === gd);
  const d = base.data;
  const plots = useMemo(() => (d?.plots ?? []).filter((p) => inArea(p) && (!branch || d?.plotBranch.get(p.plot_id) === branch) && (!status || (p.plot_status ?? 'ว่าง') === status) && (!plant || p.plant_type === plant)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [d, gp, gd, status, plant, branch]);
  const plotIds = useMemo(() => new Set(plots.map((p) => p.plot_id)), [plots]);
  const farmersN = useMemo(() => {
    if (!d) return 0;
    const ids = new Set(plots.map((p) => p.farmer_id).filter(Boolean) as string[]);
    if (!status && !plant && !branch) d.farmers.forEach((f) => { if ((gp || gd) && inArea(f)) ids.add(f.farmer_id); });
    return gp || gd || status || plant || branch ? ids.size : d.farmers.length;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [d, plots, gp, gd, status, plant, branch]);
  const yards = useMemo(() => (d?.yards ?? []).filter((y) => y.active !== false && inArea(y) && (!branch || d?.yardBranch.get(y.yard_id) === branch) && (!net || (y.network_type || 'ไม่ทราบสถานะ') === net)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [d, gp, gd, net, branch]);
  const inPeriod = (iso: string | null) => {
    if (!iso) return false;
    const y = Number(iso.slice(0, 4)), m = Number(iso.slice(5, 7));
    return y === year && (!month || m === month);
  };
  const cyclesN = useMemo(() => (d?.cycles ?? []).filter((c) => plotIds.has(c.plot_id) && inPeriod(c.start_date)).length,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [d, plotIds, year, month]);

  // ตัวเลือกจังหวัด/อำเภอ จากข้อมูลจริง
  const provinces = useMemo(() => {
    const s = new Set<string>();
    [...(d?.plots ?? []), ...(d?.yards ?? []), ...(d?.farmers ?? [])].forEach((r) => { const v = normProvince(r.province); if (v) s.add(v); });
    return [...s].sort((a, b) => a.localeCompare(b, 'th'));
  }, [d]);
  const districts = useMemo(() => {
    if (!gp) return [];
    const s = new Set<string>();
    [...(d?.plots ?? []), ...(d?.yards ?? []), ...(d?.farmers ?? [])].forEach((r) => { if (normProvince(r.province) === gp) { const v = normDistrict(r.district); if (v) s.add(v); } });
    return [...s].sort((a, b) => a.localeCompare(b, 'th'));
  }, [d, gp]);

  // ---------- รับซื้อ ----------
  const okRow = (r: CassavaBreakdown) => (!branch || r.plant === branch) && (!kind || r.kind === kind);
  const sum = (rows: CassavaBreakdown[]) => rows.filter(okRow).reduce((a, r) => ({ tons: a.tons + Number(r.tons || 0), slips: a.slips + Number(r.slips || 0) }), { tons: 0, slips: 0 });
  const monthly = (buy.data?.months ?? []).map((rows) => rows.filter(okRow));
  const periodRows = month ? (buy.data?.months[month - 1] ?? []) : (buy.data?.months ?? []).flat();
  const cur = sum(periodRows);
  const nowM = new Date().getMonth() + 1;
  const ytd = !month && year === CURRENT_YEAR; // ปีนี้ยังไม่จบ
  const prevRows = month
    ? (month === 1 ? buy.data?.prevMonths?.[11] : buy.data?.months[month - 2])
    : buy.data?.prevMonths?.slice(0, ytd ? nowM : 12).flat();
  const curCmp = ytd ? sum((buy.data?.months ?? []).slice(0, nowM).flat()) : null;
  const prev = prevRows ? sum(prevRows) : null;
  const growth = prev && prev.tons > 0 ? (((curCmp ?? cur).tons - prev.tons) / prev.tons) * 100 : null;
  const periodLabel = month ? `${MONTHS[month - 1]} ${year + 543}` : `ปี ${year + 543}`;
  const prevLabel = month ? (month === 1 ? `ธ.ค. ${year + 542}` : `${MONTHS[month - 2]} ${year + 543}`) : ytd ? `ม.ค.–${MONTHS[nowM - 1]} ${year + 542}` : `ปี ${year + 542}`;
  const byBranch = BRANCHES.map((b) => {
    const rows = periodRows.filter((r) => r.plant === b.code && (!kind || r.kind === kind));
    const k = Object.fromEntries(KINDS.map((t) => [t, rows.filter((r) => r.kind === t).reduce((a, r) => a + Number(r.tons || 0), 0)])) as Record<string, number>;
    return { ...b, tons: rows.reduce((a, r) => a + Number(r.tons || 0), 0), slips: rows.reduce((a, r) => a + Number(r.slips || 0), 0), k };
  }).filter((b) => !branch || b.code === branch);
  const maxMonth = Math.max(1, ...monthly.map((rows) => rows.reduce((a, r) => a + Number(r.tons || 0), 0)));

  // ---------- สัดส่วนแปลง ----------
  const statusCounts = useMemo(() => {
    const m = new Map<string, { n: number; rai: number }>();
    plots.forEach((p) => {
      const k = p.plot_status === 'ปลูก' && p.plant_type ? p.plant_type : (p.plot_status ?? 'ว่าง');
      const c = m.get(k) ?? { n: 0, rai: 0 };
      c.n += 1; c.rai += Number(p.area_rai) || 0; m.set(k, c);
    });
    return [...m.entries()].sort((a, b) => b[1].n - a[1].n);
  }, [plots]);
  const totalRai = plots.reduce((a, p) => a + (Number(p.area_rai) || 0), 0);
  const colorOf = (k: string) => PLANT_COLORS[k] ?? STATUS_COLORS[k] ?? '#a3a3a3';

  const flagged = yards.filter((y) => y.alert_flag);
  const pendingUsers = (d?.users ?? []).filter((u) => u.status === 'pending');
  const statusOpts = Object.keys(STATUS_COLORS);
  const plantOpts = Object.keys(PLANT_COLORS);

  const branchLabel = BRANCHES.find((b) => b.code === branch)?.label ?? '';
  // ลิงก์ไปหน้ารายละเอียด พร้อมตัวกรองที่หน้านั้นอ่านได้
  const qs = (o: Record<string, string | number | null | undefined>) => {
    const n = new URLSearchParams();
    Object.entries(o).forEach(([k, v]) => { if (v !== '' && v != null && v !== 0) n.set(k, String(v)); });
    const t = n.toString();
    return t ? `?${t}` : '';
  };
  const areaQ = { gp, gd: gp ? gd : '' };
  // หน้าใบชั่งอ่าน ?y=&mo=&p=&k=
  const wLink = (o: { p?: string; k?: string } = {}) => `/cassava-weighing${qs({ y: year, mo: month, p: o.p ?? branch, k: o.k ?? kind })}`;
  const mapLink = (pl = plant) => `/map${qs({ ...areaQ, plant: pl })}`;
  const cards: { label: string; value: string; sub: string; icon: LucideIcon; tone: string; link: string }[] = [
    { label: 'เกษตรกร', value: fmt(farmersN), sub: branchLabel ? `พื้นที่สาขา${branchLabel}` : gp || gd || status || plant ? 'ในพื้นที่/แปลงที่เลือก' : 'ทั้งระบบ', icon: Users, tone: 'text-sky-700 bg-sky-50 border-sky-200', link: `/farmers${qs(areaQ)}` },
    { label: 'แปลงเกษตร', value: fmt(plots.length), sub: `${fmt(totalRai)} ไร่`, icon: MapIcon, tone: 'text-emerald-700 bg-emerald-50 border-emerald-200', link: mapLink() },
    { label: 'ลานรับซื้อ', value: fmt(yards.length), sub: [branchLabel && `ใกล้สาขา${branchLabel}`, net || 'ทุกประเภท'].filter(Boolean).join(' · '), icon: Truck, tone: 'text-rose-700 bg-rose-50 border-rose-200', link: `/yards${qs(areaQ)}` },
    { label: 'รอบปลูกที่เริ่ม', value: fmt(cyclesN), sub: periodLabel, icon: Sprout, tone: 'text-amber-700 bg-amber-50 border-amber-200', link: '/activities' },
    { label: 'ใบชั่งรับซื้อ', value: buy.loading ? '…' : fmt(cur.slips), sub: `${periodLabel}${branch ? ` · ${BRANCHES.find((b) => b.code === branch)?.label}` : ''}`, icon: FileText, tone: 'text-indigo-700 bg-indigo-50 border-indigo-200', link: wLink() },
    { label: 'น้ำหนักรับซื้อ', value: buy.loading ? '…' : fmt(cur.tons), sub: `ตัน${kind ? ` · ${kind}` : ''}`, icon: Scale, tone: 'text-emerald-800 bg-emerald-100/70 border-emerald-300', link: wLink() },
  ].filter((c) => !noYardData || !YARD_CARDS.has(c.label));

  const chips: { k: string; label: string }[] = [
    month ? { k: 'm', label: `เดือน ${MONTHS[month - 1]}` } : null,
    branch ? { k: 'b', label: `สาขา ${BRANCHES.find((b) => b.code === branch)?.label ?? branch}` } : null,
    kind ? { k: 'k', label: kind } : null,
    gp ? { k: 'gp', label: `จ.${gp}` } : null,
    gd ? { k: 'gd', label: `อ.${gd}` } : null,
    net ? { k: 'n', label: `ลาน${net}` } : null,
    status ? { k: 's', label: `แปลง${status}` } : null,
    plant ? { k: 'pl', label: plant } : null,
  ].filter(Boolean) as { k: string; label: string }[];

  async function copyLink() {
    try { await navigator.clipboard.writeText(window.location.href); setCopied(true); setTimeout(() => setCopied(false), 1800); } catch { /* เบราว์เซอร์ไม่ให้คัดลอก */ }
  }

  return (
    <main className="mx-auto max-w-[1600px] px-4 pb-8 pt-1.5 sm:px-6 sm:pt-2 lg:px-8">
      {/* หัว */}
      <div className="mb-3 flex flex-col justify-between gap-3 border-b border-neutral-200 pb-2.5 sm:flex-row sm:items-center">
        <div>
          <div className="mb-2 inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-800">
            <LayoutDashboard size={13} className="text-emerald-600" /> <span>Enterprise Executive Overview</span>
          </div>
          <div className="flex items-center gap-3">
            <Logo size={42} />
            <div>
              <h1 className="text-2xl font-extrabold tracking-tight text-neutral-900 sm:text-3xl">PQS FARMER SYSTEM</h1>
              <p className="text-xs font-medium text-neutral-500">ภาพรวมระบบสารสนเทศเพื่อการบริหารจัดการเกษตรกรรมและลานรับซื้อ</p>
            </div>
          </div>
        </div>
      </div>

      {/* แถบตัวกรอง */}
      <div className="mb-4 rounded-2xl border border-neutral-200 bg-white p-3 shadow-sm">
        <div className="flex flex-wrap items-center gap-2">
          <select value={year} onChange={(e) => set('y', Number(e.target.value) === CURRENT_YEAR ? 0 : Number(e.target.value))} className={sel} aria-label="ปี">
            {YEARS.map((y) => <option key={y} value={y}>ปี {y + 543}</option>)}
          </select>
          <select value={month} onChange={(e) => set('m', Number(e.target.value))} className={sel} aria-label="เดือน">
            <option value={0}>ทั้งปี</option>
            {MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
          </select>
          <select value={branch} onChange={(e) => set('b', e.target.value)} className={sel} aria-label="สาขา">
            <option value="">ทุกสาขา</option>
            {BRANCHES.map((b) => <option key={b.code} value={b.code}>สาขา{b.label}</option>)}
          </select>
          <button onClick={() => setShowFilters((v) => !v)} className={`inline-flex h-9 items-center gap-1.5 rounded-lg border px-3 text-sm ${showFilters || activeCount > (month ? 1 : 0) + (branch ? 1 : 0) ? 'border-emerald-300 bg-emerald-50 text-emerald-800' : 'border-neutral-300 text-neutral-700'}`}>
            <SlidersHorizontal size={15} /> ตัวกรองเพิ่มเติม
          </button>
          <div className="ml-auto flex gap-2">
            {activeCount > 0 && (
              <button onClick={() => setSp((p) => { const n = new URLSearchParams(p); FILTER_KEYS.forEach((k) => n.delete(k)); return n; }, { replace: true })}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-sm text-neutral-600 hover:bg-neutral-100"><RotateCcw size={15} /> ล้าง</button>
            )}
            <button onClick={copyLink} title="คัดลอกลิงก์พร้อมตัวกรองนี้ ส่งให้คนอื่นเปิดแล้วเห็นเหมือนกัน"
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-neutral-300 px-3 text-sm text-neutral-700 hover:bg-neutral-50">
              {copied ? <><Check size={15} className="text-emerald-600" /> คัดลอกแล้ว</> : <><Link2 size={15} /> แชร์ลิงก์</>}
            </button>
          </div>
        </div>
        {showFilters && (
          <div className="mt-3 grid grid-cols-2 gap-2 border-t border-neutral-100 pt-3 sm:grid-cols-3 lg:grid-cols-6">
            {!noYardData && (
              <select value={kind} onChange={(e) => set('k', e.target.value)} className={sel} aria-label="ประเภทมัน">
                <option value="">มันไร่ + มันลาน</option>
                {KINDS.map((k) => <option key={k}>{k}</option>)}
              </select>
            )}
            <select value={gp} onChange={(e) => set('gp', e.target.value)} className={sel} aria-label="จังหวัด">
              <option value="">ทุกจังหวัด</option>
              {provinces.map((p) => <option key={p}>{p}</option>)}
            </select>
            <select value={gd} onChange={(e) => set('gd', e.target.value)} disabled={!gp} className={`${sel} disabled:bg-neutral-50 disabled:text-neutral-400`} aria-label="อำเภอ">
              <option value="">{gp ? 'ทุกอำเภอ' : 'เลือกจังหวัดก่อน'}</option>
              {districts.map((x) => <option key={x}>{x}</option>)}
            </select>
            {!noYardData && (
              <select value={net} onChange={(e) => set('n', e.target.value)} className={sel} aria-label="ประเภทลาน">
                <option value="">ลานทุกประเภท</option>
                {NETWORK_TYPES.map((t) => <option key={t}>{t}</option>)}
              </select>
            )}
            <select value={status} onChange={(e) => set('s', e.target.value)} className={sel} aria-label="สถานะแปลง">
              <option value="">แปลงทุกสถานะ</option>
              {statusOpts.map((t) => <option key={t}>{t}</option>)}
            </select>
            <select value={plant} onChange={(e) => set('pl', e.target.value)} className={sel} aria-label="พืช">
              <option value="">ทุกพืช</option>
              {plantOpts.map((t) => <option key={t}>{t}</option>)}
            </select>
          </div>
        )}
        {chips.length > 0 && (
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            {chips.map((c) => (
              <button key={c.k} onClick={() => set(c.k, '')} className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-800 hover:bg-emerald-100">
                {c.label} <X size={12} className="text-emerald-500" />
              </button>
            ))}
          </div>
        )}
        <p className="mt-2 text-[11px] text-neutral-400">สาขา = ใบชั่งของโรงงานนั้น + แปลง ลาน เกษตรกรที่อยู่ใกล้โรงงานนั้นที่สุด · ปี/เดือน · ประเภทมัน ใช้กับตัวเลขรับซื้อ (ใบชั่งไม่มีจังหวัด จึงไม่เปลี่ยนตามจังหวัด/อำเภอ) · จังหวัด/อำเภอ · สถานะแปลง · พืช ใช้กับเกษตรกร แปลง รอบปลูก · ประเภทลาน ใช้กับลาน</p>
      </div>

      {base.loading && <div className="py-16 text-center text-sm font-medium text-neutral-400">กำลังโหลดข้อมูลภาพรวมระบบ…</div>}
      {base.error && <div className="rounded-2xl border border-red-200 bg-red-50 p-4 text-sm font-semibold text-red-700">{base.error}</div>}

      {d && (
        <>
          {/* การ์ดตัวเลข */}
          <div className="grid grid-cols-2 gap-3.5 sm:gap-4 md:grid-cols-3 xl:grid-cols-6">
            {cards.map((c) => (
              <Link key={c.label} to={c.link} title={TIP} className="group flex flex-col justify-between rounded-2xl border border-neutral-200 bg-white p-4 shadow-sm transition-all hover:shadow-md">
                <div className="flex items-center justify-between">
                  <div className="text-xs font-bold text-neutral-600 sm:text-sm">{c.label}</div>
                  <div className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl border ${c.tone}`}><c.icon size={18} /></div>
                </div>
                <div className="mt-3">
                  <div className={`text-2xl font-extrabold tracking-tight sm:text-3xl ${c.tone.split(' ')[0]} group-hover:underline decoration-dotted underline-offset-4`}>{c.value}</div>
                  <div className="mt-1 flex items-center justify-between text-[11px] font-medium text-neutral-400">
                    <span className="truncate">{c.sub}</span>
                    <ArrowRight size={13} className="shrink-0 opacity-0 transition-all group-hover:opacity-100" />
                  </div>
                </div>
              </Link>
            ))}
          </div>

          <div className="mt-6 grid gap-4 lg:grid-cols-3">
            {/* รับซื้อรายเดือน */}
            {!noYardData && (<>
            <div className="rounded-2xl border border-neutral-200 bg-white p-5 shadow-sm lg:col-span-2">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-neutral-100 pb-2.5">
                <div className="flex items-center gap-2 text-xs font-bold text-neutral-800"><BarChart3 size={15} className="text-emerald-600" /> น้ำหนักรับซื้อรายเดือน ปี {year + 543} (ตัน)</div>
                {growth !== null && (
                  <span className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1 text-xs font-extrabold ${growth >= 0 ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-rose-200 bg-rose-50 text-rose-800'}`}>
                    {growth >= 0 ? <TrendingUp size={14} /> : <TrendingDown size={14} />}
                    {growth >= 0 ? '+' : ''}{growth.toFixed(1)}% เทียบ{prevLabel}
                  </span>
                )}
              </div>
              {buy.loading ? <div className="py-10 text-center text-sm text-neutral-400">กำลังโหลดใบชั่ง…</div> : (
                <>
                  <div className="flex h-44 items-end gap-1.5">
                    {monthly.map((rows, i) => {
                      const total = rows.reduce((a, r) => a + Number(r.tons || 0), 0);
                      const on = !month || month === i + 1;
                      return (
                        <button key={i} onClick={() => set('m', month === i + 1 ? 0 : i + 1)} title={`${MONTHS[i]}: ${fmt(total)} ตัน · กดเพื่อกรองเดือนนี้`}
                          className={`group flex h-full flex-1 flex-col justify-end ${on ? '' : 'opacity-35'}`}>
                          <div className="flex w-full flex-col-reverse overflow-hidden rounded-t-md" style={{ height: `${(total / maxMonth) * 100}%`, minHeight: total ? 2 : 0 }}>
                            {BRANCHES.map((b) => {
                              const t = rows.filter((r) => r.plant === b.code).reduce((a, r) => a + Number(r.tons || 0), 0);
                              return t ? <div key={b.code} style={{ height: `${(t / (total || 1)) * 100}%`, background: b.color }} /> : null;
                            })}
                          </div>
                          <div className={`mt-1 text-center text-[10px] ${month === i + 1 ? 'font-bold text-emerald-700' : 'text-neutral-500'}`}>{MONTHS[i]}</div>
                        </button>
                      );
                    })}
                  </div>
                  <div className="mt-3 flex flex-wrap gap-3 text-[11px] text-neutral-500">
                    {BRANCHES.filter((b) => !branch || b.code === branch).map((b) => <span key={b.code} className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: b.color }} />{b.label}</span>)}
                    <span className="ml-auto">กดที่แท่งเพื่อกรองเดือนนั้น</span>
                  </div>
                </>
              )}
            </div>

            {/* แยกสาขา */}
            <div className="rounded-2xl border border-neutral-200 bg-white p-5 shadow-sm">
              <div className="mb-3 flex items-center gap-2 border-b border-neutral-100 pb-2.5 text-xs font-bold text-neutral-800"><Factory size={15} className="text-emerald-600" /> รับซื้อแยกสาขา · {periodLabel}</div>
              <div className="space-y-2.5">
                {byBranch.map((b) => (
                  <div key={b.code} className="w-full rounded-xl border border-neutral-200 p-3 text-left hover:border-neutral-300">
                    <div className="flex items-center justify-between">
                      <button onClick={() => set('b', branch === b.code ? '' : b.code)} title="กดเพื่อกรองสาขานี้" className="inline-flex items-center gap-1.5 text-sm font-bold hover:text-emerald-700"><span className="h-2.5 w-2.5 rounded-full" style={{ background: b.color }} />{b.label}</button>
                      <span className="text-sm font-extrabold tabular-nums"><Link to={wLink({ p: b.code })} title={TIP} className={`text-emerald-700 ${NUM}`}>{fmt(b.tons)}</Link> <span className="text-xs font-medium text-neutral-500">ตัน</span></span>
                    </div>
                    <div className="mt-1 flex justify-between text-[11px] text-neutral-500">
                      <span><Link to={wLink({ p: b.code })} title={TIP} className={`text-emerald-700 ${NUM}`}>{fmt(b.slips)}</Link> ใบ</span>
                      <span>มันไร่ <Link to={wLink({ p: b.code, k: 'มันไร่' })} title={TIP} className={`text-emerald-700 ${NUM}`}>{fmt(b.k['มันไร่'] ?? 0)}</Link> · มันลาน <Link to={wLink({ p: b.code, k: 'มันลาน' })} title={TIP} className={`text-emerald-700 ${NUM}`}>{fmt(b.k['มันลาน'] ?? 0)}</Link></span>
                    </div>
                  </div>
                ))}
                {!buy.loading && byBranch.every((b) => !b.tons) && <div className="py-4 text-center text-sm text-neutral-400">ไม่มีใบชั่งในช่วงนี้</div>}
              </div>
            </div>

            </>)}

            {/* สัดส่วนแปลง */}
            <div className="rounded-2xl border border-neutral-200 bg-white p-5 shadow-sm">
              <div className="mb-3 flex items-center justify-between border-b border-neutral-100 pb-2.5">
                <div className="flex items-center gap-2 text-xs font-bold text-neutral-800"><PieChart size={15} className="text-emerald-600" /> แปลงตามสถานะ/พืช</div>
                <Link to={mapLink()} title={TIP} className={`text-[11px] font-bold text-emerald-700 ${NUM}`}>{fmt(plots.length)} แปลง · {fmt(totalRai)} ไร่</Link>
              </div>
              {plots.length === 0 ? <div className="py-6 text-center text-sm text-neutral-400">ไม่มีแปลงตามตัวกรองนี้</div> : (
                <>
                  <div className="flex h-3.5 overflow-hidden rounded-full bg-neutral-100">
                    {statusCounts.map(([k, v]) => <div key={k} style={{ width: `${(v.n / plots.length) * 100}%`, background: colorOf(k) }} title={`${k} ${v.n}`} />)}
                  </div>
                  <div className="mt-3 space-y-1.5">
                    {statusCounts.slice(0, 7).map(([k, v]) => (
                      <div key={k} className="flex items-center gap-2 text-xs">
                        <span className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: colorOf(k) }} />
                        <span className="flex-1 text-neutral-700">{k}</span>
                        {PLANT_COLORS[k] ? (
                          <>
                            <Link to={mapLink(k)} title={`${TIP} (เปิดแผนที่ ${k})`} className={`tabular-nums text-emerald-700 ${NUM}`}>{fmt(v.rai)} ไร่</Link>
                            <Link to={mapLink(k)} title={`${TIP} (เปิดแผนที่ ${k})`} className={`w-12 text-right font-bold tabular-nums text-emerald-700 ${NUM}`}>{v.n}</Link>
                          </>
                        ) : (
                          <>
                            <button onClick={() => set('s', status === k ? '' : k)} title={`กดกรองแปลงสถานะ${k}`} className={`tabular-nums text-emerald-700 ${NUM}`}>{fmt(v.rai)} ไร่</button>
                            <button onClick={() => set('s', status === k ? '' : k)} title={`กดกรองแปลงสถานะ${k}`} className={`w-12 text-right font-bold tabular-nums text-emerald-700 ${NUM}`}>{v.n}</button>
                          </>
                        )}
                      </div>
                    ))}
                  </div>
                </>
              )}
            </div>

            {/* ลานแยกประเภท */}
            {!noYardData && (<>
            <div className="rounded-2xl border border-neutral-200 bg-white p-5 shadow-sm">
              <div className="mb-3 flex items-center justify-between border-b border-neutral-100 pb-2.5">
                <div className="flex items-center gap-2 text-xs font-bold text-neutral-800"><Truck size={15} className="text-emerald-600" /> ลานรับซื้อตามประเภท</div>
                <Link to={`/yards${qs(areaQ)}`} title={TIP} className={`text-[11px] font-bold text-emerald-700 ${NUM}`}>{fmt(yards.length)} ลาน</Link>
              </div>
              <div className="space-y-1.5">
                {NETWORK_TYPES.map((t) => {
                  const n = yards.filter((y) => (y.network_type || 'ไม่ทราบสถานะ') === t).length;
                  return (
                    <button key={t} onClick={() => set('n', net === t ? '' : t)} title={`กดกรองลาน${t}`} className={`flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-sm hover:bg-neutral-50 ${net === t ? 'bg-neutral-100' : ''}`}>
                      <span className="h-3 w-3 shrink-0 rounded-full" style={{ background: networkColor(t) }} />
                      <span className="flex-1 text-left text-neutral-700">{t}</span>
                      <span className={`font-bold tabular-nums text-emerald-700 ${NUM}`}>{n}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* ลานปักธงเตือน */}
            <div className={`rounded-2xl border p-5 shadow-sm ${flagged.length ? 'border-rose-200 bg-rose-50/70' : 'border-neutral-200 bg-white'}`}>
              <div className="mb-2.5 flex items-center justify-between border-b border-rose-200/60 pb-2">
                <div className="flex items-center gap-1.5 text-xs font-bold text-rose-800"><Flag size={15} className="text-rose-600" /> ลานปักธงเตือน (<Link to={`/yards${qs(areaQ)}`} title={TIP} className={NUM}>{flagged.length}</Link>)</div>
                <Link to="/yards" className="text-xs font-bold text-rose-700 hover:underline">ดูทั้งหมด</Link>
              </div>
              {flagged.length === 0 ? <div className="py-4 text-center text-sm text-neutral-400">ไม่มีลานติดธงในตัวกรองนี้</div> : (
                <div className="space-y-1.5 text-xs font-medium text-rose-900">
                  {flagged.slice(0, 5).map((y) => (
                    <div key={y.yard_id} className="truncate rounded-lg border border-rose-200/80 bg-white/80 px-2.5 py-1.5">
                      <span className="font-bold">{y.yard_name ?? y.yard_id}</span>
                      {y.alert_reason && <span className="text-rose-700"> · {y.alert_reason}</span>}
                    </div>
                  ))}
                </div>
              )}
            </div>
            </>)}
          </div>

          {/* ผู้ใช้รออนุมัติ (Power Admin) */}
          {isPowerAdmin && pendingUsers.length > 0 && (
            <div className="mt-4 rounded-2xl border border-amber-200 bg-amber-50/70 p-5 shadow-sm">
              <div className="mb-2.5 flex items-center justify-between border-b border-amber-200/60 pb-2">
                <div className="flex items-center gap-1.5 text-xs font-bold text-amber-800"><Hourglass size={15} className="text-amber-600" /> คำขออนุมัติสิทธิ์ใช้งานผู้ใช้ (<Link to="/settings?tab=roles" title={TIP} className={NUM}>{pendingUsers.length}</Link>)</div>
                <Link to="/settings?tab=roles" className="text-xs font-bold text-amber-700 hover:underline">ไปจัดการสิทธิ์</Link>
              </div>
              <div className="space-y-1.5 text-xs font-medium text-amber-900">
                {pendingUsers.slice(0, 4).map((u) => (
                  <div key={u.id} className="truncate rounded-lg border border-amber-200/80 bg-white/80 px-2.5 py-1.5">
                    <span className="font-bold">{u.full_name ?? u.email}</span>
                    {u.requested_role && <span className="text-amber-700"> · ขอสิทธิ์: {u.requested_role}</span>}
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </main>
  );
}
