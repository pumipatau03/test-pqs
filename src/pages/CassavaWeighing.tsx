import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ChevronUp, ChevronDown, UserCheck, MapPin, ChevronRight, Wand2, Scale, Search, Download } from 'lucide-react';
import { toast } from '@/lib/ui';
import { exportExcelSheets } from '@/lib/exportExcel';
import { useAsync } from '@/lib/useAsync';
import {
  getCassavaBreakdown, getCassavaSlipsPage, getCassavaWeighingMatchPreview, getPlotsByFarmer,
  exportCassavaSlips, exportSellerFarmerMap,
  type CassavaBreakdown,
} from '@/lib/queries';
import { usePermissions } from '@/lib/permissions';
import Pagination from '@/components/Pagination';
import MatchCassava from '@/components/MatchCassava';

// เวลาเข้า/ออกตาชั่ง (timestamptz) → HH:MM เวลาไทย · ใบที่นำเข้าจากไฟล์ไม่มีเวลา → null
const TIME_FMT = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Bangkok', hour: '2-digit', minute: '2-digit', hour12: false });
function hhmm(ts: string | null): string | null {
  if (!ts) return null;
  const d = new Date(ts);
  return Number.isNaN(d.getTime()) ? null : TIME_FMT.format(d);
}

const TIME_SEC = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Bangkok', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
const hms = (ts: string | null) => (ts ? TIME_SEC.format(new Date(ts)) : '');

// Export Excel ตามตัวกรองบนจอ (สาขา/ประเภท/ปี/เดือน — ไม่รวมคำค้น) · 3 ชีต: ใบชั่ง · รหัสผู้ขาย→รหัสเกษตรกร · คำอธิบาย
// หัวคอลัมน์ไทย (อังกฤษ) — ทีมวิจัย ม.เกษตรฯ ใช้ด้วย · Audit (SC) ไม่มีคอลัมน์ชื่อ/ทะเบียน (DB ส่ง null มาอยู่แล้ว)
function ExportSlipsButton({ plant, kind, year, month, day, isAuditSC }: { plant: string; kind: string; year: number; month: number | null; day: number | null; isAuditSC: boolean }) {
  const [n, setN] = useState<number | null>(null);
  async function run() {
    setN(0);
    try {
      const [rows, map] = await Promise.all([exportCassavaSlips({ plant, kind, year, month, day }, setN), exportSellerFarmerMap()]);
      const slips = rows.map((r) => ({
        'วันที่ (date)': r.weigh_date,
        'เวลาเข้า (weigh-in)': hms(r.time_in),
        'เวลาออก (weigh-out)': hms(r.time_out),
        'สาขา (branch)': r.plant,
        'ประเภท (type)': r.kind,
        'เลขใบชั่ง (ticket)': r.weigh_ticket_no ?? '',
        'รหัสผู้ขาย (seller code)': r.seller_key ?? '',
        'รหัสผู้ขาย D365': r.seller_code ?? '',
        'รหัสเกษตรกร (farmer code)': r.farmer_id ?? '',
        ...(isAuditSC ? {} : { 'ชื่อผู้ขาย': r.seller_name ?? '', 'ทะเบียนรถ': r.license_plate ?? '' }),
        'สุทธิ กก. (net kg)': r.net_weight_kg,
        '%แป้ง (starch %)': r.starch_pct_avg,
        'ยอดเงิน บาท (amount THB)': r.total_amount_thb,
      }));
      const mapRows = map.map((m) => ({
        'รหัสผู้ขาย (seller code)': m.seller_key, 'รหัสเกษตรกร (farmer code)': m.farmer_id,
        'วิธีจับคู่ (match)': m.match_kind ?? '', 'วันที่จับคู่ (matched)': m.matched_date ?? '',
      }));
      const scope = `${year}${month ? '-' + String(month).padStart(2, '0') : ''}${month && day ? '-' + String(day).padStart(2, '0') : ''}${plant ? '_' + plant : ''}${kind ? '_' + kind : ''}`;
      const notes = [
        { 'หัวข้อ (topic)': 'ขอบเขต (scope)', 'รายละเอียด (detail)': `ปี ${year}${month ? ` เดือน ${month}` : ''}${month && day ? ` วันที่ ${day}` : ''} · สาขา ${plant || 'ทั้งหมด'} · ประเภท ${kind || 'ทั้งหมด'} · ${rows.length.toLocaleString()} ใบ · ออกเมื่อ ${new Date().toLocaleString('th-TH')}` },
        { 'หัวข้อ (topic)': 'รหัสผู้ขาย (seller code)', 'รายละเอียด (detail)': 'S-xxxxxxxx = รหัสแทนชื่อผู้ขาย คงที่ตลอด (ผู้ขายเดิม = รหัสเดิมทุกเดือน) · Stable pseudonymous seller code; same seller keeps the same code' },
        { 'หัวข้อ (topic)': 'รหัส D365', 'รายละเอียด (detail)': 'มีในใบชั่งบางส่วนเท่านั้น (มันไร่ ปี 2569 ราว 1 ใน 4) · ใช้ "รหัสผู้ขาย S-" เป็นหลักแทน · Present on only some slips; use the S- seller code instead' },
        { 'หัวข้อ (topic)': 'รหัสเกษตรกร (farmer code)', 'รายละเอียด (detail)': `ใส่ให้เฉพาะผู้ขายที่ทีมยืนยันจับคู่แล้ว (ตอนนี้ ${mapRows.length} คู่) · ว่าง = ยังไม่ได้จับคู่ · Filled only for confirmed seller↔farmer matches` },
        { 'หัวข้อ (topic)': 'เวลา (time)', 'รายละเอียด (detail)': 'เวลาไทย · ใบนำเข้าจากไฟล์บางช่วงไม่มีเวลา · Thai time; some imported slips have no time' },
      ];
      await exportExcelSheets(`ใบชั่งซื้อมัน_${scope}.xlsx`, [
        { name: 'ใบชั่ง (slips)', rows: slips },
        { name: 'ผู้ขาย→เกษตรกร (map)', rows: mapRows },
        { name: 'คำอธิบาย (notes)', rows: notes },
      ]);
      toast(`ดาวน์โหลด ${rows.length.toLocaleString()} ใบแล้ว`, 'success');
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Export ไม่สำเร็จ', 'error');
    } finally { setN(null); }
  }
  return (
    <button onClick={run} disabled={n !== null} title="ตามตัวกรองปี/เดือน/สาขา/ประเภทบนจอ (ไม่รวมคำค้น)"
      className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-600 bg-white px-3 py-2 text-sm font-medium text-emerald-700 hover:bg-emerald-50 disabled:opacity-60">
      <Download size={15} /> {n === null ? 'Export Excel' : `กำลังดึง ${n.toLocaleString()} ใบ…`}
    </button>
  );
}

// ตัวเลขกดได้ → เปิดรายละเอียด (คุณตั้ม 12 ธ.ค. 69: ทุกตัวเลขกดดูได้ ไม่ต้องมีปุ่ม "ดู")
const NUM = 'hover:underline decoration-dotted underline-offset-2 cursor-pointer';
const TIP = 'กดดูรายละเอียด';
const scrollToSlips = () => setTimeout(() => document.getElementById('cw-slips')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50);

// เกษตรกรที่จับคู่ชื่อได้จริงกับ sys022 + แปลงของเกษตรกรคนนั้น (ข้อมูลจริงจาก sys011.plots)
// onSeller: กดจำนวนใบ/ตัน → ค้นใบชั่งของผู้ขายนั้นในตารางด้านล่าง (null = ค้นชื่อไม่ได้ เช่น Audit SC)
function MatchedPanel({ onSeller }: { onSeller: ((name: string) => void) | null }) {
  // lazy: default ปิด · คำนวณ match preview (48 RPC + fuzzy หนัก) เฉพาะตอนคลิกเปิด → หน้าโหลดเร็ว
  const [open, setOpen] = useState(false);
  const { data: matches, loading: mLoading } = useAsync(() => (open ? getCassavaWeighingMatchPreview() : Promise.resolve([])), [open]);
  const matched = useMemo(() => (matches ?? []).filter((m) => m.matchKind !== 'none'), [matches]);
  const farmerIds = useMemo(() => [...new Set(matched.map((m) => m.candidateFarmerId).filter((x): x is string => !!x))], [matched]);
  const { data: plotsByFarmer } = useAsync(
    async () => {
      const entries = await Promise.all(farmerIds.map(async (id) => [id, await getPlotsByFarmer(id)] as const));
      return new Map(entries);
    },
    [farmerIds.join(',')]
  );

  return (
    <div className="mb-4 rounded-2xl border border-emerald-200 bg-emerald-50/50 overflow-hidden">
      <button onClick={() => setOpen((o) => !o)} className="flex w-full items-center gap-2 px-4 py-3 text-left">
        <UserCheck size={16} className="text-emerald-600 shrink-0" />
        <span className="text-sm font-bold text-emerald-900">
          จับคู่กับเกษตรกร/แปลงในระบบ{open && !mLoading ? `แล้ว (${matched.length} ราย)` : ' · คลิกดู'}
        </span>
        <ChevronRight size={16} className={`ml-auto text-emerald-600 transition-transform ${open ? 'rotate-90' : ''}`} />
      </button>
      {open && mLoading && <div className="border-t border-emerald-200 bg-white px-4 py-3 text-sm text-neutral-400">กำลังจับคู่กับทะเบียนเกษตรกร…</div>}
      {open && !mLoading && matched.length === 0 && <div className="border-t border-emerald-200 bg-white px-4 py-3 text-sm text-neutral-400">— ยังไม่มีที่จับคู่ —</div>}
      {open && !mLoading && matched.length > 0 && (
        <div className="border-t border-emerald-200 divide-y divide-emerald-100 bg-white">
          {matched.map((m) => {
            const plots = (plotsByFarmer?.get(m.candidateFarmerId!) ?? []);
            const areaRai = plots.reduce((s, p) => s + (Number(p.area_rai) || 0), 0);
            return (
              <div key={m.sellerName} className="flex flex-wrap items-center gap-2 px-4 py-2.5 text-xs">
                <span className="min-w-0 flex-1">
                  <div className="truncate font-medium text-neutral-700">{m.sellerName}</div>
                  <Link to={`/farmers/${m.candidateFarmerId}`} className="inline-flex items-center gap-1 text-emerald-700 hover:underline font-bold">
                    → {m.candidateFarmerName}
                  </Link>
                </span>
                <span className={`shrink-0 rounded-md px-1.5 py-0.5 text-[10px] font-bold ${m.matchKind === 'exact' ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-700'}`}>
                  {m.matchKind === 'exact' ? 'ชื่อตรง' : `คล้าย ${(m.score * 100).toFixed(0)}%`}
                </span>
                <span className="shrink-0 text-neutral-500">{m.plants.join('/')} · {onSeller ? (
                  <button type="button" onClick={() => onSeller(m.sellerName)} title={`${TIP} (ใบชั่งของผู้ขายนี้)`} className={`text-emerald-700 ${NUM}`}>{m.slipCount.toLocaleString()} ใบ · {m.tons.toFixed(1)} ตัน</button>
                ) : <>{m.slipCount.toLocaleString()} ใบ · {m.tons.toFixed(1)} ตัน</>}</span>
                <span className="shrink-0 inline-flex items-center gap-1 text-neutral-500">
                  <MapPin size={12} />
                  {plots.length > 0
                    ? <Link to={`/farmers/${m.candidateFarmerId}`} title={`${TIP} (แปลงของเกษตรกร)`} className={`text-emerald-700 ${NUM}`}>{plots.length} แปลง · {areaRai.toFixed(1)} ไร่</Link>
                    : 'ไม่มีแปลงในระบบ'}
                </span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

type SortKey = 'date' | 'seller' | 'net' | 'starch';
const PAGE_SIZE = 50;
const PLANTS: { code: string; label: string }[] = [
  { code: 'MUK', label: 'มุกดาหาร' },
  { code: 'SKN', label: 'สกลนคร' },
  { code: 'KAL', label: 'กาฬสินธุ์' },
];
const PLANT_LABEL: Record<string, string> = Object.fromEntries(PLANTS.map((p) => [p.code, p.label]));
const KINDS = ['มันไร่', 'มันลาน'] as const;
const KIND_STYLE: Record<string, { chip: string; bar: string }> = {
  'มันไร่': { chip: 'bg-emerald-50 text-emerald-800 border-emerald-200', bar: 'bg-emerald-500' },
  'มันลาน': { chip: 'bg-amber-50 text-amber-800 border-amber-200', bar: 'bg-amber-500' },
};
const CURRENT_YEAR = new Date().getFullYear();
const YEARS = [CURRENT_YEAR, CURRENT_YEAR - 1, CURRENT_YEAR - 2, CURRENT_YEAR - 3];
const MONTHS = [
  'ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.',
];
const fmtT = (t: number) => Math.round(t).toLocaleString();

function useDebounced<T>(v: T, ms: number): T {
  const [d, setD] = useState(v);
  useEffect(() => { const t = setTimeout(() => setD(v), ms); return () => clearTimeout(t); }, [v, ms]);
  return d;
}

type Agg = { slips: number; tons: number };
// สรุปต่อสาขา: แยกมันไร่/มันลาน · คลิกการ์ด = กรองสาขา · คลิกแถวประเภท = กรองสาขา+ประเภท
function BranchCards({ data, plant, kind, onPick }: {
  data: CassavaBreakdown[]; plant: string; kind: string; onPick: (plant: string, kind: string) => void;
}) {
  const by = useMemo(() => {
    const m = new Map<string, Record<string, Agg>>();
    const add = (p: string, k: string, s: number, t: number) => {
      const r = m.get(p) ?? {};
      r[k] = { slips: (r[k]?.slips ?? 0) + s, tons: (r[k]?.tons ?? 0) + t };
      m.set(p, r);
    };
    data.forEach((d) => { add(d.plant, d.kind, Number(d.slips), Number(d.tons)); add('', d.kind, Number(d.slips), Number(d.tons)); });
    return m;
  }, [data]);

  const cards = [{ code: '', label: 'ทุกสาขา' }, ...PLANTS];
  return (
    <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
      {cards.map((c) => {
        const r = by.get(c.code) ?? {};
        const total = KINDS.reduce((s, k) => s + (r[k]?.tons ?? 0), 0);
        const slips = KINDS.reduce((s, k) => s + (r[k]?.slips ?? 0), 0);
        const active = plant === c.code;
        return (
          <div key={c.code || 'all'}
            className={`rounded-2xl border bg-white p-3.5 shadow-sm transition ${active ? 'border-sky-500 ring-2 ring-sky-100' : 'border-neutral-200 hover:border-sky-300'}`}>
            <button type="button" onClick={() => onPick(c.code, '')} className="block w-full text-left">
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-sm font-bold text-neutral-800">{c.label}{c.code && <span className="ml-1 text-xs font-medium text-neutral-400">{c.code}</span>}</span>
                <span className="text-xs text-neutral-400" title={TIP}><span className={`text-emerald-700 ${NUM}`}>{slips.toLocaleString()}</span> ใบ</span>
              </div>
              <div className="mt-0.5 text-xl font-extrabold text-sky-800" title={TIP}><span className={NUM}>{fmtT(total)}</span> <span className="text-xs font-semibold text-neutral-500">ตัน</span></div>
              <div className="mt-2 flex h-1.5 overflow-hidden rounded-full bg-neutral-100">
                {KINDS.map((k) => total > 0 && <div key={k} className={KIND_STYLE[k].bar} style={{ width: `${((r[k]?.tons ?? 0) / total) * 100}%` }} />)}
              </div>
            </button>
            <div className="mt-2 space-y-1">
              {KINDS.map((k) => {
                const a = r[k] ?? { slips: 0, tons: 0 };
                const on = active && kind === k;
                return (
                  <button key={k} type="button" onClick={() => onPick(c.code, k)}
                    className={`flex w-full items-center justify-between rounded-lg border px-2 py-1 text-xs ${on ? KIND_STYLE[k].chip + ' font-bold' : 'border-transparent text-neutral-600 hover:bg-neutral-50'}`}>
                    <span className="inline-flex items-center gap-1.5"><span className={`h-2 w-2 rounded-full ${KIND_STYLE[k].bar}`} />{k}</span>
                    <span title={TIP}><span className={NUM}>{fmtT(a.tons)}</span> ตัน · <span className={NUM}>{a.slips.toLocaleString()}</span> ใบ{total > 0 ? ` · ${Math.round((a.tons / total) * 100)}%` : ''}</span>
                  </button>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function Seg({ value, options, onChange }: { value: string; options: { v: string; label: string }[]; onChange: (v: string) => void }) {
  return (
    <div className="inline-flex rounded-xl border border-neutral-300 bg-white p-0.5">
      {options.map((o) => (
        <button key={o.v || 'all'} type="button" onClick={() => onChange(o.v)}
          className={`rounded-lg px-3 py-1.5 text-sm font-medium ${value === o.v ? 'bg-sky-600 text-white' : 'text-neutral-600 hover:bg-neutral-50'}`}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export default function CassavaWeighing() {
  // ตัวกรองเก็บใน URL (?y=&mo=&p=&k=) → refresh/แชร์ลิงก์คงค่า
  const [sp, setSp] = useSearchParams();
  const year = Number(sp.get('y')) || CURRENT_YEAR;
  const month = sp.get('mo') ? Number(sp.get('mo')) : null;
  // วัน: ใช้ได้เมื่อเลือกเดือนแล้ว · เกินจำนวนวันของเดือน (เช่น 31 → ก.พ.) ตัดเป็นวันสุดท้าย
  const daysInMonth = month ? new Date(year, month, 0).getDate() : 0;
  const day = month && sp.get('d') ? Math.min(Number(sp.get('d')) || 0, daysInMonth) || null : null;
  const plant = sp.get('p') ?? '';
  const kind = sp.get('k') ?? '';
  const setParams = (patch: Record<string, string | null>) => setSp((p) => {
    const n = new URLSearchParams(p);
    Object.entries(patch).forEach(([k, v]) => { if (v == null || v === '') n.delete(k); else n.set(k, v); });
    return n;
  }, { replace: true });

  // ?q= จากหน้าอื่น (เช่น ชื่อผู้ขาย/ลาน) → ค้นให้ทันทีเมื่อเปิดหน้า
  const [q, setQ] = useState(() => sp.get('q') ?? '');
  const dq = useDebounced(q, 350);
  const [sort, setSort] = useState<{ k: SortKey; desc: boolean }>({ k: 'date', desc: true });
  // เปลี่ยนตัวกรอง → กลับหน้า 1 ทันที (ไม่ยิงหน้าเดิมซ้ำก่อน)
  const filterKey = [plant, kind, year, month, day, dq, sort.k, sort.desc].join('|');
  const [pg, setPg] = useState({ key: filterKey, page: 1 });
  const page = pg.key === filterKey ? pg.page : 1;

  const [matchOpen, setMatchOpen] = useState(false);
  // Audit (SC): ชื่อผู้ขาย/ทะเบียนเบลอที่ DB และค้นได้เฉพาะเลขใบชั่ง
  const { canWrite, isAuditSC } = usePermissions();

  const bd = useAsync(() => getCassavaBreakdown(year, month ?? undefined, day), [year, month, day]);
  const list = useAsync(
    () => getCassavaSlipsPage({ plant, kind, year, month, day, q: dq, sort: sort.k, desc: sort.desc, page, pageSize: PAGE_SIZE }),
    [plant, kind, year, month, day, dq, sort.k, sort.desc, page]
  );
  const total = list.data?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  const th = (k: SortKey, label: string, extra = '') => (
    <th
      className={`cursor-pointer select-none px-3.5 py-3 font-bold text-neutral-700 hover:text-sky-700 transition-colors ${extra}`}
      onClick={() => setSort((s) => ({ k, desc: s.k === k ? !s.desc : true }))}
    >
      <span className="inline-flex items-center gap-1">
        {label}
        {sort.k === k && (sort.desc ? <ChevronDown size={14} className="text-sky-600" /> : <ChevronUp size={14} className="text-sky-600" />)}
      </span>
    </th>
  );

  return (
    <main className="mx-auto max-w-[1600px] px-4 sm:px-6 pt-1.5 sm:pt-2 pb-6">
      <div className="mb-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-neutral-200 pb-2.5">
        <div>
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold mb-1">
            <Scale size={13} className="text-emerald-600" />
            <span>Corporate Weighing Records</span>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-2xl sm:text-3xl font-extrabold text-neutral-900 tracking-tight">ใบชั่ง</h1>
            {list.data && (
              <span className="inline-flex items-center gap-1.5 rounded-xl bg-sky-50 border border-sky-200/80 px-3 py-1 text-xs font-bold text-sky-800">
                <button type="button" onClick={scrollToSlips} title={`${TIP} (รายการใบชั่งด้านล่าง)`} className={NUM}>{total.toLocaleString()} ใบ</button>
                <span className="text-sky-400">·</span>
                <button type="button" onClick={scrollToSlips} title={`${TIP} (รายการใบชั่งด้านล่าง)`} className={NUM}>{fmtT((list.data.totalKg ?? 0) / 1000)} ตัน</button>
              </span>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <ExportSlipsButton plant={plant} kind={kind} year={year} month={month} day={day} isAuditSC={isAuditSC} />
          {canWrite() && (
            <button onClick={() => setMatchOpen(true)} className="inline-flex items-center gap-1.5 rounded-xl bg-purple-600 px-3 py-2 text-sm font-medium text-white">
              <Wand2 size={15} /> จับคู่เกษตรกร
            </button>
          )}
          <div className="relative">
            <Search size={14} className="absolute left-2.5 top-2.5 text-neutral-400" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder={isAuditSC ? 'ค้นหาเลขใบชั่ง…' : 'ค้นหาผู้ขาย / ทะเบียนรถ / เลขใบชั่ง…'}
              className="w-64 rounded-xl border border-neutral-300 py-2 pl-8 pr-3 text-sm"
            />
          </div>
        </div>
      </div>

      <div className="mb-3 flex flex-wrap items-center gap-2 text-sm">
        <select value={year} onChange={(e) => setParams({ y: e.target.value })}
          className="rounded-lg border border-neutral-300 px-3 py-1.5 font-medium outline-none focus:border-sky-500">
          {YEARS.map((y) => <option key={y} value={y}>ปี {y}</option>)}
        </select>
        <select value={month ?? ''} onChange={(e) => setParams({ mo: e.target.value || null, d: null })}
          className="rounded-lg border border-neutral-300 px-3 py-1.5 font-medium outline-none focus:border-sky-500">
          <option value="">ทั้งปี</option>
          {MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
        </select>
        <select value={day ?? ''} onChange={(e) => setParams({ d: e.target.value || null })} disabled={!month}
          title={month ? 'เลือกวัน' : 'เลือกเดือนก่อน'}
          className="rounded-lg border border-neutral-300 px-3 py-1.5 font-medium outline-none focus:border-sky-500 disabled:bg-neutral-100 disabled:text-neutral-400">
          <option value="">{month ? 'ทั้งเดือน' : 'ทุกวัน'}</option>
          {Array.from({ length: daysInMonth }, (_, i) => <option key={i + 1} value={i + 1}>วันที่ {i + 1}</option>)}
        </select>
        <Seg value={plant} onChange={(v) => setParams({ p: v })}
          options={[{ v: '', label: 'ทุกสาขา' }, ...PLANTS.map((p) => ({ v: p.code, label: p.label }))]} />
        <Seg value={kind} onChange={(v) => setParams({ k: v })}
          options={[{ v: '', label: 'ทุกประเภท' }, ...KINDS.map((k) => ({ v: k, label: k }))]} />
      </div>

      {bd.data && <BranchCards data={bd.data} plant={plant} kind={kind} onPick={(p, k) => { setParams({ p, k }); scrollToSlips(); }} />}
      {bd.error && <div className="mb-3 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">{bd.error}</div>}

      <MatchedPanel onSeller={isAuditSC ? null : (name) => { setQ(name); scrollToSlips(); }} />

      <div id="cw-slips" className="scroll-mt-4" />

      {list.loading && (
        <div className="py-12 text-center text-neutral-400">
          <p className="text-sm font-medium">กำลังโหลดข้อมูลใบชั่ง…</p>
        </div>
      )}

      {list.error && (
        <div className="rounded-2xl border border-red-200 bg-red-50 p-4 text-sm font-semibold text-red-700">
          {list.error}
        </div>
      )}

      {list.data && list.data.rows.length === 0 && !list.loading && (
        <div className="rounded-3xl border border-dashed border-neutral-300 bg-white p-12 text-center text-sm font-medium text-neutral-400 shadow-sm">
          ไม่พบใบชั่ง — ลองเปลี่ยนตัวกรอง
        </div>
      )}

      {list.data && list.data.rows.length > 0 && (
        <>
          <div className="overflow-x-auto rounded-2xl border border-neutral-200 bg-white shadow-sm">
            <table className="w-full min-w-[820px] text-xs">
              <thead className="bg-neutral-50 text-left border-b border-neutral-200">
                <tr>
                  {th('date', 'วันที่ · เวลา')}
                  <th className="px-3.5 py-3 font-bold text-neutral-700">สาขา</th>
                  <th className="px-3.5 py-3 font-bold text-neutral-700">ประเภท</th>
                  {th('seller', 'ผู้ขาย')}
                  <th className="px-3.5 py-3 font-bold text-neutral-700">ทะเบียนรถ</th>
                  {th('net', 'สุทธิ (กก.)', 'text-right')}
                  {th('starch', '%แป้ง', 'text-right')}
                  <th className="px-3.5 py-3 text-right font-bold text-neutral-700">ยอดเงิน</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100">
                {list.data.rows.map((s, i) => (
                  <tr key={`${s.plant}-${s.weigh_ticket_no ?? i}`} className="hover:bg-neutral-50/80 transition-colors">
                    <td className="px-3.5 py-2.5 text-neutral-500 font-mono whitespace-nowrap">
                      <div>{s.weigh_date ?? '-'}</div>
                      {(s.time_in || s.time_out) && (
                        <div className="text-[11px] text-neutral-400" title="เวลาเข้า → ออกตาชั่ง">
                          {hhmm(s.time_in) ?? '–'} → {hhmm(s.time_out) ?? '–'}
                        </div>
                      )}
                    </td>
                    <td className="px-3.5 py-2.5">
                      <span title={PLANT_LABEL[s.plant] ?? s.plant} className="rounded-md bg-neutral-100 px-1.5 py-0.5 text-[11px] font-bold text-neutral-600">{s.plant ?? '-'}</span>
                    </td>
                    <td className="px-3.5 py-2.5">
                      <span className={`rounded-md border px-1.5 py-0.5 text-[11px] font-bold ${KIND_STYLE[s.kind]?.chip ?? ''}`}>{s.kind}</span>
                    </td>
                    <td className="px-3.5 py-2.5 font-bold text-neutral-900">{s.seller_name ?? '-'}</td>
                    <td className="px-3.5 py-2.5 text-neutral-600 font-medium">{s.license_plate ?? '-'}</td>
                    <td className="px-3.5 py-2.5 text-right font-extrabold text-sky-800 text-sm">
                      {(Number(s.net_weight_kg) || 0).toLocaleString()}
                    </td>
                    <td className="px-3.5 py-2.5 text-right">
                      {s.starch_pct_avg != null && Number(s.starch_pct_avg) > 0 ? (
                        <span className="inline-block rounded-md bg-amber-50 px-2 py-0.5 font-bold text-amber-900 border border-amber-200/80">
                          {(Number(s.starch_pct_avg) || 0).toFixed(1)}%
                        </span>
                      ) : (
                        <span className="text-neutral-400">-</span>
                      )}
                    </td>
                    <td className="px-3.5 py-2.5 text-right text-neutral-600">
                      {s.total_amount_thb != null ? `฿${Number(s.total_amount_thb).toLocaleString()}` : '-'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="mt-4">
            <Pagination page={page} totalPages={totalPages} onChange={(p) => setPg({ key: filterKey, page: p })} />
          </div>
        </>
      )}
      {matchOpen && <MatchCassava onClose={() => setMatchOpen(false)} onChanged={() => { /* preview รีเฟรชในตัว modal เอง */ }} />}
    </main>
  );
}
