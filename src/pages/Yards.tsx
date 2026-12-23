import { networkColor } from '@/lib/colors';
import { toast } from "@/lib/ui";
import { lazy, Suspense, useMemo, useState, type ReactNode } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Trophy, Link2, MapPin, Map as MapIcon, Flag, Sprout, Plus, Scale, FileText, Percent, Users, Building2, Wand2, Download, FileDown, Banknote, Tag, Filter, X } from 'lucide-react';
import { useAsync } from '@/lib/useAsync';
import { getCassavaLanMonthly2, getYardsFull, autoMatchSlips, computePartDAlerts, setYardAlert, autoFlagStaleYards, type YardFull, type PartDAlert } from '@/lib/queries';
import { matchArea } from '@/lib/areaFilter';
// modal ทั้งหมดเปิดจากปุ่มเท่านั้น → lazy โหลดตอนกด (YardForm ลาก Leaflet ~180KB มาด้วย ไม่ควรติด initial load)
const YardForm = lazy(() => import('@/components/YardForm'));
const ImportSlips = lazy(() => import('@/components/ImportSlips'));
const ImportKml = lazy(() => import('@/components/ImportKml'));
const YardTiers = lazy(() => import('@/components/YardTiers'));
const YardDetail = lazy(() => import('@/components/YardDetail'));
const MatchPlots = lazy(() => import('@/components/MatchPlots'));
const MatchFuzzy = lazy(() => import('@/components/MatchFuzzy'));
const MatchCassavaYard = lazy(() => import('@/components/MatchCassavaYard'));
import { usePermissions } from '@/lib/permissions';
import YardsLocked from '@/components/YardsLocked';
import { exportExcel } from '@/lib/exportExcel';
import { exportPdf } from '@/lib/exportPdf';

function yardRows(list: YardFull[]) {
  return list.map((y) => ({
    รหัส: y.yard_id,
    ชื่อลาน: y.yard_name ?? '',
    เจ้าของ: y.owner_name ?? '',
    เบอร์: y.phone ?? '',
    อำเภอ: y.district ?? '',
    จังหวัด: y.province ?? '',
    เครือ: y.network_type ?? '',
    ราคารับซื้อ: y.buy_price_default ?? '',
    กำลังซื้อตันวัน: y.capacity_ton_day ?? '',
    สถานะ: y.active === false ? 'ปิด' : 'เปิด',
  }));
}

function Card({
  label,
  value,
  sub,
  accent,
  icon: Icon,
  bg,
}: {
  label: string;
  value: string;
  sub: string;
  accent: string;
  icon: typeof Scale;
  bg: string;
}) {
  return (
    <div className="rounded-2xl border border-neutral-200 bg-white p-4.5 shadow-sm hover:shadow-md transition-all flex items-start justify-between">
      <div>
        <div className="text-xs font-semibold text-neutral-500 mb-1">{label}</div>
        <div className={`text-2xl sm:text-3xl font-extrabold ${accent}`}>{value}</div>
        <div className="text-xs text-neutral-400 mt-1 font-medium">{sub}</div>
      </div>
      <div className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${bg}`}>
        <Icon size={20} className={accent} />
      </div>
    </div>
  );
}

// ตัวเลขกดได้ (คุณตั้ม 12 ธ.ค. 69: ทุกตัวเลขกดดูรายละเอียดได้ ไม่ต้องมีปุ่ม "ดู")
function NumBtn({ onClick, children, className = '' }: { onClick: () => void; children: ReactNode; className?: string }) {
  return (
    <button type="button" title="กดดูรายละเอียด" onClick={(e) => { e.stopPropagation(); onClick(); }}
      className={`text-emerald-700 hover:underline decoration-dotted underline-offset-2 ${className}`}>
      {children}
    </button>
  );
}

// Audit (SC): รู้ว่ามีลาน แต่ไม่เห็นข้อมูล → หน้าล็อกแทน (ข้อมูลลานถูกตัดที่ DB อยู่แล้ว)
export default function Yards() {
  const { isAuditSC, loading } = usePermissions();
  if (loading) return null;
  if (isAuditSC) return <YardsLocked title="ลานรับซื้อ" />;
  return <YardsInner />;
}

function YardsInner() {
  const { canWrite } = usePermissions();
  const canEdit = canWrite();
  const [sp, setSp] = useSearchParams();
  const navigate = useNavigate();
  const [reload, setReload] = useState(0);
  const [form, setForm] = useState<{ open: boolean; edit: YardFull | null }>({ open: false, edit: null });
  const [detail, setDetail] = useState<YardFull | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [kmlOpen, setKmlOpen] = useState(false);
  const [tiersOpen, setTiersOpen] = useState(false);
  const [matchPlotsOpen, setMatchPlotsOpen] = useState(false);
  const [matchFuzzyOpen, setMatchFuzzyOpen] = useState(false);
  const [matchYardOpen, setMatchYardOpen] = useState(false);
  const [busy, setBusy] = useState('');
  const [alerts, setAlerts] = useState<PartDAlert[] | null>(null);

  async function runMatch() {
    setBusy('match');
    try { const r = await autoMatchSlips(); toast(`จับคู่แล้ว · ลาน ${r.yard} ใบ · เกษตรกร ${r.farmer} ใบ (จาก ${r.scanned})`, "success"); setReload((x) => x + 1); }
    catch (e) { toast(e instanceof Error ? e.message : String(e), 'error'); }
    finally { setBusy(''); }
  }
  async function runAlerts() {
    setBusy('alert');
    try { setAlerts(await computePartDAlerts()); }
    catch (e) { toast(e instanceof Error ? e.message : String(e), 'error'); }
    finally { setBusy(''); }
  }
  async function applyAlert(a: PartDAlert) {
    try { await setYardAlert(a.yard_id, true, a.reason); setAlerts((prev) => (prev ?? []).filter((x) => x.yard_id !== a.yard_id)); setReload((x) => x + 1); }
    catch (e) { toast(e instanceof Error ? e.message : String(e), 'error'); }
  }
  async function applyAllAlerts() {
    setBusy('flagall');
    try { const n = await autoFlagStaleYards(); setAlerts([]); setReload((x) => x + 1); toast(`ปักธงอัตโนมัติ ${n} ลาน`, 'success'); }
    catch (e) { toast(e instanceof Error ? e.message : String(e), 'error'); }
    finally { setBusy(''); }
  }
  // เดือนเก็บใน URL (?m=YYYY-MM) → refresh/แชร์ลิงก์คงค่า
  const month = sp.get('m') || new Date().toISOString().slice(0, 7);
  const setMonth = (m: string) => setSp((p) => { const n = new URLSearchParams(p); n.set('m', m); return n; }, { replace: true });
  const gpProv = sp.get('gp') ?? ''; // จังหวัด (ใช้กรองทั้งลานและใบชั่ง)
  const selYear = Number(month.slice(0, 4)); // ปีจากเดือนที่เลือก → ดึงทั้งปีจาก server
  const { data, error, loading } = useAsync(
    // ใบชั่ง = เฉพาะข้อมูลลาน (sys022 · seller มี "(ล.)") · กรองรายปีที่ server + จังหวัด
    async () => { const [slips, yards] = await Promise.all([getCassavaLanMonthly2(selYear, gpProv), getYardsFull()]); return { slips, yards }; },
    [reload, gpProv, selYear]
  );

  // ตัวกรองใบชั่ง (คุณตั้ม 27 พ.ย. 69: กรองได้หลายแบบ + แยกสาขา) · เก็บใน URL เหมือนเดือน
  const fBr = sp.get('br') ?? '';   // สาขา MUK/SKN/KAL
  const fLe = sp.get('le') ?? '';   // นิติบุคคล
  const fPt = sp.get('pt') ?? '';   // ประเภทมัน
  const fSq = sp.get('sq') ?? '';   // ค้นชื่อผู้ขาย
  const fMin = Number(sp.get('mt') ?? '') || 0; // ผู้ขายที่ขาย ≥ x ตัน/เดือน
  const topN = Number(sp.get('tn') ?? '15') || 15;
  const setF = (k: string, v: string) => setSp((p) => { const n = new URLSearchParams(p); if (v) n.set(k, v); else n.delete(k); return n; }, { replace: true });
  const clearF = () => setSp((p) => { const n = new URLSearchParams(p); ['br', 'le', 'pt', 'sq', 'mt', 'tn'].forEach((k) => n.delete(k)); return n; }, { replace: true });
  const anyF = !!(fBr || fLe || fPt || fSq || fMin);

  const allSlips = data?.slips ?? [];
  const opts = useMemo(() => {
    const u = (k: 'plant' | 'legal_entity' | 'product_type') => [...new Set(allSlips.map((s) => s[k]).filter(Boolean))].sort();
    return { plant: u('plant'), le: u('legal_entity'), pt: u('product_type') };
  }, [allSlips]);

  const slips = useMemo(() => {
    const q = fSq.trim().toLowerCase();
    return allSlips.filter((s) => (!fBr || s.plant === fBr) && (!fLe || s.legal_entity === fLe) && (!fPt || s.product_type === fPt)
      && (!q || (s.seller_name ?? '').toLowerCase().includes(q)));
  }, [allSlips, fBr, fLe, fPt, fSq]);

  const PLANT_COLOR: Record<string, string> = { MUK: '#16a34a', SKN: '#0284c7', KAL: '#d97706' };
  const plantColor = (p: string) => PLANT_COLOR[p] ?? '#94a3b8';
  const PLANT_NAME: Record<string, string> = { MUK: 'มุกดาหาร', SKN: 'สกลนคร', KAL: 'กาฬสินธุ์' };

  const byMonthAll = useMemo(() => {
    const m = new Map<string, { tons: number; parts: Map<string, number> }>();
    slips.forEach((s) => {
      const o = m.get(s.month) ?? { tons: 0, parts: new Map<string, number>() };
      o.tons += s.tons; o.parts.set(s.plant, (o.parts.get(s.plant) ?? 0) + s.tons); m.set(s.month, o);
    });
    return [...m.entries()].map(([month, v]) => ({ month, tons: v.tons, parts: [...v.parts.entries()].sort() }))
      .sort((a, b) => (a.month < b.month ? -1 : 1));
  }, [slips]);

  const mo = useMemo(() => {
    const rows = slips.filter((s) => s.month === month);
    let tons = 0, count = 0, starchSum = 0, starchN = 0, amount = 0;
    const sellers = new Map<string, { tons: number; slips: number; amount: number; starchSum: number; starchN: number; plants: Set<string> }>();
    const plants = new Map<string, { tons: number; slips: number; amount: number; starchSum: number; starchN: number; sellers: Set<string> }>();
    rows.forEach((s) => {
      tons += s.tons; count += s.slips; amount += s.amount_thb;
      starchSum += s.starch_sum; starchN += s.starch_n;
      const name = (s.seller_name ?? '').trim() || '(ไม่ระบุ)';
      const o = sellers.get(name) ?? { tons: 0, slips: 0, amount: 0, starchSum: 0, starchN: 0, plants: new Set<string>() };
      o.tons += s.tons; o.slips += s.slips; o.amount += s.amount_thb; o.starchSum += s.starch_sum; o.starchN += s.starch_n;
      if (s.plant) o.plants.add(s.plant);
      sellers.set(name, o);
      const pk = s.plant || '-';
      const p = plants.get(pk) ?? { tons: 0, slips: 0, amount: 0, starchSum: 0, starchN: 0, sellers: new Set<string>() };
      p.tons += s.tons; p.slips += s.slips; p.amount += s.amount_thb; p.starchSum += s.starch_sum; p.starchN += s.starch_n; p.sellers.add(name);
      plants.set(pk, p);
    });
    const sellerList = [...sellers.entries()].map(([name, v]) => ({ name, ...v })).filter((v) => v.tons >= fMin).sort((a, b) => b.tons - a.tons);
    return {
      tons, count, amount,
      price: tons > 0 ? amount / (tons * 1000) : 0,
      starchAvg: starchN ? starchSum / starchN : 0,
      sellers: sellers.size,
      sellerCount: sellerList.length,
      top: topN > 0 ? sellerList.slice(0, topN) : sellerList,
      plants: [...plants.entries()].map(([plant, v]) => ({ plant, ...v })).sort((a, b) => b.tons - a.tons),
    };
  }, [slips, month, fMin, topN]);

  const q = sp.get('q') ?? ''; // ค้นหาจากช่องบน header
  const gp = sp.get('gp') ?? ''; // ตัวกรองรวม: จังหวัด
  const gd = sp.get('gd') ?? ''; // ตัวกรองรวม: อำเภอ
  const gs = sp.get('gs') ?? ''; // ตัวกรองรวม: ตำบล
  const yards = useMemo(() => {
    let all = data?.yards ?? [];
    if (gp || gd || gs) all = all.filter((y) => matchArea(y, gp, gd, gs));
    const s = q.trim().toLowerCase();
    if (!s) return all;
    return all.filter((y) => (y.yard_name ?? '').toLowerCase().includes(s) || (y.owner_name ?? '').toLowerCase().includes(s));
  }, [data?.yards, q, gp, gd, gs]);

  if (loading) return <main className="p-6 text-neutral-400">กำลังโหลด…</main>;
  if (error) return <main className="p-6 text-red-600">{error}</main>;

  const maxMonth = Math.max(...byMonthAll.map((m) => m.tons), 1);

  return (
    <main className="mx-auto max-w-[1600px] px-4 sm:px-6 pt-1.5 sm:pt-2 pb-6">
      {/* Header Bar */}
      <div className="mb-3 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border-b border-neutral-200 pb-2.5">
        <div>
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold mb-1">
            <Building2 size={13} className="text-emerald-600" />
            <span>Purchasing Yards & Operations</span>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-2xl font-extrabold text-neutral-900 tracking-tight">ลานรับซื้อ · ใบชั่ง</h1>
            <div className="flex items-center gap-2 rounded-xl bg-neutral-100 p-1 border border-neutral-200">
              <span className="pl-2.5 text-xs font-semibold text-neutral-500">ประจำเดือน</span>
              <input
                type="month"
                value={month}
                onChange={(e) => setMonth(e.target.value)}
                className="rounded-lg border-0 bg-white px-2.5 py-1 text-xs font-bold text-neutral-800 shadow-sm outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>
          </div>
        </div>

        {canEdit && (
          <button
            onClick={() => setForm({ open: true, edit: null })}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2 text-sm font-bold text-white shadow transition-all hover:bg-emerald-700 active:scale-[0.98]"
          >
            <Plus size={16} />
            <span>เพิ่มลานรับซื้อ</span>
          </button>
        )}
      </div>

      {/* Action Toolbar Grouped Cleanly */}
      <div className="mb-6 rounded-2xl border border-neutral-200 bg-white p-3.5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          {/* Smart Matching & Analysis */}
          <div className="flex flex-wrap items-center gap-2">
            {canEdit && (
              <button
                onClick={runMatch}
                disabled={busy === 'match'}
                className="inline-flex items-center gap-1.5 rounded-xl border border-sky-200 bg-sky-50 px-3.5 py-2 text-xs font-bold text-sky-800 transition-all hover:bg-sky-100 hover:border-sky-300 disabled:opacity-50"
              >
                <Link2 size={15} className="text-sky-600" />
                <span>{busy === 'match' ? 'กำลังจับคู่…' : 'จับคู่ลาน/เกษตรกร'}</span>
              </button>
            )}

            {canEdit && (
              <button
                onClick={() => setMatchPlotsOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-teal-200 bg-teal-50 px-3.5 py-2 text-xs font-bold text-teal-800 transition-all hover:bg-teal-100 hover:border-teal-300"
              >
                <Sprout size={15} className="text-teal-600" />
                <span>จับคู่แปลงปลูก</span>
              </button>
            )}

            {canEdit && (
              <button
                onClick={() => setMatchFuzzyOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-purple-200 bg-purple-50 px-3.5 py-2 text-xs font-bold text-purple-800 transition-all hover:bg-purple-100 hover:border-purple-300"
              >
                <Wand2 size={15} className="text-purple-600" />
                <span>จับคู่ชื่อพิมพ์เพี้ยน</span>
              </button>
            )}

            {canEdit && (
              <button
                onClick={() => setMatchYardOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2 text-xs font-bold text-red-800 transition-all hover:bg-red-100 hover:border-red-300"
              >
                <MapPin size={15} className="text-red-600" />
                <span>จับคู่ลาน (ใบชั่งจริง)</span>
              </button>
            )}

            {canEdit && (
              <button
                onClick={runAlerts}
                disabled={busy === 'alert'}
                className="inline-flex items-center gap-1.5 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2 text-xs font-bold text-amber-900 transition-all hover:bg-amber-100 hover:border-amber-300 disabled:opacity-50"
              >
                <Flag size={15} className="text-amber-600" />
                <span>{busy === 'alert' ? 'กำลังตรวจ…' : 'ตรวจธงเตือน'}</span>
              </button>
            )}

            <button
              onClick={() => setTiersOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-neutral-200 bg-neutral-50 px-3.5 py-2 text-xs font-bold text-neutral-800 transition-all hover:bg-neutral-100 hover:border-neutral-300"
            >
              <Trophy size={15} className="text-amber-500" />
              <span>จัดอันดับลาน (Tier)</span>
            </button>
          </div>

          {/* Imports */}
          {canEdit && (
            <div className="flex items-center gap-2 pt-2 sm:pt-0 border-t sm:border-t-0 border-neutral-100 w-full sm:w-auto">
              <button
                onClick={() => setKmlOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-bold text-rose-800 transition-all hover:bg-rose-100 hover:border-rose-300"
              >
                <MapPin size={15} className="text-rose-600" />
                <span>นำเข้า KML</span>
              </button>
              {/* ใบชั่งดึงจาก sys022 อัตโนมัติแล้ว — ไม่ต้อง import Excel (กันข้อมูลซ้ำ) */}
            </div>
          )}

          {/* Export */}
          <div className="flex items-center gap-2 pt-2 sm:pt-0 border-t sm:border-t-0 border-neutral-100 w-full sm:w-auto">
            <button
              onClick={() => exportExcel(`ลานรับซื้อ_${new Date().toISOString().slice(0, 10)}.xlsx`, 'ลาน', yardRows(yards))}
              disabled={yards.length === 0}
              className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-300 bg-white px-3.5 py-2 text-xs font-bold text-emerald-800 shadow-sm transition-all hover:bg-emerald-50 disabled:opacity-40"
            >
              <Download size={15} className="text-emerald-600" />
              <span>Export Excel</span>
            </button>
            <button
              onClick={() => exportPdf(`ลานรับซื้อ_${new Date().toISOString().slice(0, 10)}.pdf`, 'ลานรับซื้อ', yardRows(yards))}
              disabled={yards.length === 0}
              className="inline-flex items-center gap-1.5 rounded-xl border border-neutral-300 bg-white px-3.5 py-2 text-xs font-bold text-neutral-700 shadow-sm transition-all hover:bg-neutral-50 disabled:opacity-40"
            >
              <FileDown size={15} />
              <span>Export PDF</span>
            </button>
          </div>
        </div>
      </div>

      {/* Flag Alert Box */}
      {alerts && (
        <div className="mb-6 rounded-2xl border border-amber-300 bg-amber-50/90 p-4 shadow-sm">
          <div className="mb-2 flex items-center justify-between gap-2">
            <span className="text-xs font-bold text-amber-900 flex items-center gap-1.5">
              <Flag size={14} className="text-amber-600" />
              <span>ธงเตือน — ลานในเครือสงสัยขายที่อื่น ({alerts.length})</span>
            </span>
            {alerts.length > 0 && (
              <button
                onClick={applyAllAlerts}
                disabled={busy === 'flagall'}
                className="rounded-lg bg-amber-700 px-2.5 py-1 text-xs font-bold text-white shadow-sm hover:bg-amber-800 disabled:opacity-50"
              >
                {busy === 'flagall' ? 'ปัก…' : 'ปักธงทั้งหมด'}
              </button>
            )}
          </div>
          {alerts.length === 0 ? (
            <div className="text-xs text-amber-700">ไม่พบลานที่ต้องเตือน</div>
          ) : (
            alerts.map((a) => (
              <div
                key={a.yard_id}
                className={`flex items-center gap-2 border-t py-2 text-xs ${
                  a.rivalName ? 'border-red-200' : 'border-amber-200'
                }`}
              >
                {a.rivalName && <Flag size={13} className="shrink-0 text-red-600" />}
                <span
                  className={`min-w-0 flex-1 truncate ${
                    a.rivalName ? 'font-bold text-red-800' : 'text-amber-900'
                  }`}
                >
                  {a.yard_name ?? a.yard_id} — {a.reason}
                </span>
                <button
                  onClick={() => applyAlert(a)}
                  className={`shrink-0 rounded-lg px-2.5 py-1 text-xs font-bold text-white shadow-sm ${
                    a.rivalName ? 'bg-red-600 hover:bg-red-700' : 'bg-amber-600 hover:bg-amber-700'
                  }`}
                >
                  ปักธง
                </button>
              </div>
            ))
          )}
        </div>
      )}

      {/* ตัวกรองใบชั่ง */}
      <div className="mb-5 rounded-2xl border border-neutral-200 bg-white p-3.5 shadow-sm">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2.5 text-xs">
          <span className="inline-flex items-center gap-1.5 font-bold text-neutral-700"><Filter size={14} className="text-emerald-600" />กรองใบชั่ง</span>
          <div className="flex flex-wrap items-center gap-1">
            <span className="font-semibold text-neutral-500 mr-1">สาขา</span>
            {['', ...opts.plant].map((p) => (
              <button key={p || 'all'} type="button" onClick={() => setF('br', p)}
                className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 font-bold transition-colors ${fBr === p ? 'border-emerald-600 bg-emerald-600 text-white' : 'border-neutral-200 bg-neutral-50 text-neutral-700 hover:bg-neutral-100'}`}>
                {p && <span className="h-2 w-2 rounded-full" style={{ background: plantColor(p) }} />}
                {p ? `${PLANT_NAME[p] ?? p} (${p})` : 'ทุกสาขา'}
              </button>
            ))}
          </div>
          {opts.le.length > 1 && (
            <label className="flex items-center gap-1.5"><span className="font-semibold text-neutral-500">นิติบุคคล</span>
              <select value={fLe} onChange={(e) => setF('le', e.target.value)} className="rounded-lg border border-neutral-200 bg-white px-2 py-1 font-semibold">
                <option value="">ทั้งหมด</option>{opts.le.map((v) => <option key={v} value={v}>{v}</option>)}
              </select></label>
          )}
          {opts.pt.length > 1 && (
            <label className="flex items-center gap-1.5"><span className="font-semibold text-neutral-500">ประเภทมัน</span>
              <select value={fPt} onChange={(e) => setF('pt', e.target.value)} className="rounded-lg border border-neutral-200 bg-white px-2 py-1 font-semibold">
                <option value="">ทั้งหมด</option>{opts.pt.map((v) => <option key={v} value={v}>{v}</option>)}
              </select></label>
          )}
          <label className="flex items-center gap-1.5"><span className="font-semibold text-neutral-500">ผู้ขาย</span>
            <input value={fSq} onChange={(e) => setF('sq', e.target.value)} placeholder="ค้นชื่อผู้ขาย…" className="w-40 rounded-lg border border-neutral-200 px-2 py-1" /></label>
          <label className="flex items-center gap-1.5"><span className="font-semibold text-neutral-500">ขายขั้นต่ำ</span>
            <input type="number" min={0} value={fMin || ''} onChange={(e) => setF('mt', e.target.value)} placeholder="0" className="w-20 rounded-lg border border-neutral-200 px-2 py-1 text-right" />
            <span className="text-neutral-500">ตัน/เดือน</span></label>
          <label className="flex items-center gap-1.5"><span className="font-semibold text-neutral-500">แสดงผู้ขาย</span>
            <select value={String(topN)} onChange={(e) => setF('tn', e.target.value === '15' ? '' : e.target.value)} className="rounded-lg border border-neutral-200 bg-white px-2 py-1 font-semibold">
              <option value="15">Top 15</option><option value="30">Top 30</option><option value="50">Top 50</option><option value="-1">ทั้งหมด</option>
            </select></label>
          {anyF && (
            <button type="button" onClick={clearF} className="inline-flex items-center gap-1 rounded-lg border border-neutral-200 px-2.5 py-1 font-bold text-neutral-600 hover:bg-neutral-50">
              <X size={13} />ล้างตัวกรอง</button>
          )}
        </div>
      </div>

      {/* Stat Cards */}
      <div className="grid grid-cols-2 gap-3.5 md:grid-cols-3 xl:grid-cols-6 mb-8">
        <Card
          label="น้ำหนักรับซื้อ"
          value={Math.round(mo.tons).toLocaleString()}
          sub="ตัน (เดือนนี้)"
          accent="text-emerald-700"
          bg="bg-emerald-50"
          icon={Scale}
        />
        <Card
          label="ใบชั่งสินค้า"
          value={mo.count.toLocaleString()}
          sub="ใบชั่ง"
          accent="text-violet-700"
          bg="bg-violet-50"
          icon={FileText}
        />
        <Card
          label="%แป้งเฉลี่ย"
          value={mo.starchAvg.toFixed(1)}
          sub="เปอร์เซ็นต์"
          accent="text-amber-700"
          bg="bg-amber-50"
          icon={Percent}
        />
        <Card
          label="เกษตรกรผู้ขาย"
          value={mo.sellers.toLocaleString()}
          sub="ราย (เดือนนี้)"
          accent="text-sky-700"
          bg="bg-sky-50"
          icon={Users}
        />
        <Card
          label="ยอดเงินรับซื้อ"
          value={mo.amount > 0 ? Math.round(mo.amount).toLocaleString() : '-'}
          sub="บาท (เดือนนี้)"
          accent="text-rose-700"
          bg="bg-rose-50"
          icon={Banknote}
        />
        <Card
          label="ราคาเฉลี่ย"
          value={mo.price > 0 ? mo.price.toFixed(2) : '-'}
          sub="บาท/กก."
          accent="text-teal-700"
          bg="bg-teal-50"
          icon={Tag}
        />
      </div>

      {/* แยกตามสาขา (เดือนที่เลือก) */}
      {mo.plants.length > 0 && mo.plants.some((p) => p.plant !== '-') && (
        <section className="mb-8">
          <h2 className="mb-3 font-bold text-neutral-900 text-sm">แยกตามสาขา · เดือน {month}</h2>
          <div className="overflow-x-auto rounded-2xl border border-neutral-200 bg-white shadow-sm">
            <table className="w-full min-w-[640px] text-xs">
              <thead className="bg-neutral-50 text-left text-neutral-500 border-b border-neutral-200">
                <tr>
                  <th className="px-4 py-2.5 font-bold">สาขา</th>
                  <th className="px-4 py-2.5 text-right font-bold">ตัน</th>
                  <th className="px-4 py-2.5 text-right font-bold">สัดส่วน</th>
                  <th className="px-4 py-2.5 text-right font-bold">ใบชั่ง</th>
                  <th className="px-4 py-2.5 text-right font-bold">ผู้ขาย</th>
                  <th className="px-4 py-2.5 text-right font-bold">%แป้งเฉลี่ย</th>
                  <th className="px-4 py-2.5 text-right font-bold">ยอดเงิน (บาท)</th>
                  <th className="px-4 py-2.5 text-right font-bold">บาท/กก.</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100">
                {mo.plants.map((p) => (
                  <tr key={p.plant} onClick={() => p.plant !== '-' && setF('br', fBr === p.plant ? '' : p.plant)} className="cursor-pointer hover:bg-neutral-50/80">
                    <td className="px-4 py-2.5 font-bold text-neutral-800">
                      <span className="mr-1.5 inline-block h-2.5 w-2.5 rounded-full align-middle" style={{ background: plantColor(p.plant) }} />
                      {PLANT_NAME[p.plant] ?? p.plant} {p.plant !== '-' && <span className="text-neutral-400 font-medium">({p.plant})</span>}
                    </td>
                    <td className="px-4 py-2.5 text-right font-bold text-emerald-800"><NumBtn onClick={() => p.plant !== '-' && setF('br', fBr === p.plant ? '' : p.plant)}>{Math.round(p.tons).toLocaleString()}</NumBtn></td>
                    <td className="px-4 py-2.5 text-right text-neutral-600">{mo.tons > 0 ? ((p.tons / mo.tons) * 100).toFixed(1) : '0'}%</td>
                    <td className="px-4 py-2.5 text-right text-neutral-600"><NumBtn onClick={() => p.plant !== '-' && setF('br', fBr === p.plant ? '' : p.plant)}>{p.slips.toLocaleString()}</NumBtn></td>
                    <td className="px-4 py-2.5 text-right text-neutral-600"><NumBtn onClick={() => p.plant !== '-' && setF('br', fBr === p.plant ? '' : p.plant)}>{p.sellers.size.toLocaleString()}</NumBtn></td>
                    <td className="px-4 py-2.5 text-right text-neutral-600">{p.starchN ? (p.starchSum / p.starchN).toFixed(1) : '-'}</td>
                    <td className="px-4 py-2.5 text-right text-neutral-700">{p.amount > 0 ? <NumBtn onClick={() => p.plant !== '-' && setF('br', fBr === p.plant ? '' : p.plant)}>{Math.round(p.amount).toLocaleString()}</NumBtn> : '-'}</td>
                    <td className="px-4 py-2.5 text-right text-neutral-700">{p.amount > 0 && p.tons > 0 ? (p.amount / (p.tons * 1000)).toFixed(2) : '-'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {mo.count === 0 && (
        <div className="mt-4 rounded-2xl border border-dashed border-neutral-300 bg-white p-8 text-center text-sm font-medium text-neutral-400">
          เดือน {month} ไม่มีใบชั่ง — เลือกเดือนอื่น หรือแตะแท่งกราฟด้านล่าง
        </div>
      )}

      {/* กราฟทุกเดือน (ภาพรวม) */}
      <section className="mt-8">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-bold text-neutral-900 text-sm">รับซื้อทุกเดือน (ตัน) · แตะเพื่อเลือกดูข้อมูล</h2>
          <div className="flex flex-wrap items-center gap-3 text-xs text-neutral-500">
            {opts.plant.map((p) => (
              <span key={p} className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-full" style={{ background: plantColor(p) }} />{PLANT_NAME[p] ?? p}</span>
            ))}
          </div>
        </div>
        <div className="rounded-2xl border border-neutral-200 bg-white p-4 shadow-sm space-y-1">
          {byMonthAll.map((m) => (
            <button
              key={m.month}
              onClick={() => setMonth(m.month)}
              className="flex w-full items-center gap-3 py-1.5 px-2 rounded-xl text-xs transition-colors hover:bg-neutral-50"
            >
              <span
                className={`w-16 shrink-0 text-left font-semibold ${
                  m.month === month ? 'font-extrabold text-emerald-700' : 'text-neutral-500'
                }`}
              >
                {m.month}
              </span>
              <div className="flex h-3.5 flex-1 overflow-hidden rounded-lg bg-neutral-100" title={m.parts.map(([p, t]) => `${PLANT_NAME[p] ?? (p || 'ไม่ระบุ')} ${Math.round(t).toLocaleString()} ตัน`).join(' · ')}>
                {m.parts.map(([p, t]) => (
                  <div
                    key={p}
                    className="h-full transition-all"
                    style={{ width: `${(t / maxMonth) * 100}%`, background: plantColor(p), opacity: m.month === month ? 1 : 0.45 }}
                  />
                ))}
              </div>
              <span className="w-16 shrink-0 text-right font-bold text-neutral-700">
                {Math.round(m.tons).toLocaleString()}
              </span>
            </button>
          ))}
        </div>
      </section>

      {/* Top ผู้ขายเดือนนี้ */}
      {mo.top.length > 0 && (
        <section className="mt-8">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-bold text-neutral-900 text-sm">
              ผู้ขายรายใหญ่ · เดือน {month} ({topN > 0 ? `Top ${Math.min(topN, mo.sellerCount)}` : 'ทั้งหมด'} จาก {mo.sellerCount.toLocaleString()} ราย)
            </h2>
            <button
              type="button"
              onClick={() => exportExcel(`ผู้ขายลาน_${month}${fBr ? '_' + fBr : ''}.xlsx`, 'ผู้ขาย', mo.top.map((s) => ({
                ผู้ขาย: s.name, สาขา: [...s.plants].join(', '), จำนวนใบ: s.slips, ตัน: Math.round(s.tons * 100) / 100,
                แป้งเฉลี่ย: s.starchN ? Math.round((s.starchSum / s.starchN) * 10) / 10 : '', ยอดเงิน: Math.round(s.amount),
              })))}
              className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-300 bg-white px-3 py-1.5 text-xs font-bold text-emerald-800 hover:bg-emerald-50"
            >
              <Download size={14} className="text-emerald-600" />Excel รายชื่อนี้
            </button>
          </div>
          <div className="overflow-x-auto rounded-2xl border border-neutral-200 bg-white shadow-sm">
            <table className="w-full min-w-[640px] text-xs">
              <thead className="bg-neutral-50 text-left text-neutral-500 border-b border-neutral-200">
                <tr>
                  <th className="px-4 py-2.5 font-bold">ผู้ขาย</th>
                  <th className="px-4 py-2.5 font-bold">สาขา</th>
                  <th className="px-4 py-2.5 text-right font-bold">จำนวนใบ</th>
                  <th className="px-4 py-2.5 text-right font-bold">%แป้งเฉลี่ย</th>
                  <th className="px-4 py-2.5 text-right font-bold">ยอดเงิน (บาท)</th>
                  <th className="px-4 py-2.5 text-right font-bold">ปริมาณ (ตัน)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100">
                {mo.top.map((s, i) => (
                  <tr key={s.name} className="hover:bg-neutral-50/80 transition-colors">
                    <td className="px-4 py-2.5 font-semibold text-neutral-800">
                      {i === 0 && <Trophy size={13} className="mr-1.5 inline text-amber-500" />}
                      {s.name}
                    </td>
                    <td className="px-4 py-2.5">
                      <span className="flex flex-wrap gap-1">
                        {[...s.plants].sort().map((p) => (
                          <span key={p} className="inline-flex items-center gap-1 rounded-md bg-neutral-100 px-1.5 py-0.5 font-semibold text-neutral-600">
                            <span className="h-1.5 w-1.5 rounded-full" style={{ background: plantColor(p) }} />{p}
                          </span>
                        ))}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-right text-neutral-500 font-medium">
                      <NumBtn onClick={() => setF('sq', s.name === '(ไม่ระบุ)' ? '' : s.name)}>{s.slips.toLocaleString()}</NumBtn>
                    </td>
                    <td className="px-4 py-2.5 text-right text-neutral-600">{s.starchN ? (s.starchSum / s.starchN).toFixed(1) : '-'}</td>
                    <td className="px-4 py-2.5 text-right text-neutral-600">{s.amount > 0 ? <NumBtn onClick={() => setF('sq', s.name === '(ไม่ระบุ)' ? '' : s.name)}>{Math.round(s.amount).toLocaleString()}</NumBtn> : '-'}</td>
                    <td className="px-4 py-2.5 text-right font-bold text-emerald-800">
                      <NumBtn onClick={() => setF('sq', s.name === '(ไม่ระบุ)' ? '' : s.name)}>{Math.round(s.tons).toLocaleString()}</NumBtn>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* รายการลานรับซื้อ */}
      <section className="mt-8">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="font-bold text-neutral-900 text-sm">รายการลานรับซื้อทั้งหมด ({yards.length})</h2>
        </div>
        <div className="grid gap-3.5 sm:grid-cols-2">
          {yards.map((y) => (
            <div
              key={y.yard_id}
              role="button"
              tabIndex={0}
              onClick={() => setDetail(y)}
              onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setDetail(y); } }}
              className="group cursor-pointer rounded-2xl border border-neutral-200 bg-white p-4 text-left shadow-sm transition-all duration-200 hover:border-emerald-400 hover:shadow-md"
            >
              <div className="flex items-center justify-between gap-2 mb-1">
                <span className="min-w-0 flex-1 truncate font-bold text-neutral-900 group-hover:text-emerald-700 transition-colors">
                  {y.yard_name ?? y.yard_id}
                </span>
                {y.alert_flag && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 px-2 py-0.5 text-xs font-bold text-rose-700">
                    <Flag size={11} /> เตือน
                  </span>
                )}
              </div>

              <div className="text-xs text-neutral-500 mb-2 flex items-center gap-1">
                <MapPin size={13} className="text-neutral-400 shrink-0" />
                <span>{[y.district, y.province].filter(Boolean).join(' · ') || '-'}</span>
                {y.phone && <span className="text-neutral-400">· {y.phone}</span>}
              </div>

              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                {y.network_type && (
                  <span className="inline-flex items-center gap-1 rounded-lg bg-neutral-100 px-2 py-0.5 font-medium text-neutral-600 border border-neutral-200">
                    <span className="h-2 w-2 rounded-full" style={{ background: networkColor(y.network_type) }} />
                    {y.network_type}
                  </span>
                )}
                {y.buy_price_default != null && (
                  <span className="rounded-lg bg-emerald-50 px-2 py-0.5 font-bold text-emerald-700 border border-emerald-200">
                    ฿{y.buy_price_default}/กก.
                  </span>
                )}
                {y.capacity_ton_day != null && (
                  <span className="rounded-lg bg-sky-50 px-2 py-0.5 font-medium text-sky-700 border border-sky-200">
                    {y.capacity_ton_day} ตัน/วัน
                  </span>
                )}
                {y.distance_km != null && (
                  <span className="rounded-lg bg-neutral-100 px-2 py-0.5 text-neutral-500">
                    {y.distance_km} กม.
                  </span>
                )}
                {/* ml-auto = ดันไปขวาสุดของแถว · stopPropagation กันไปเปิด YardDetail ของการ์ด */}
                <button
                  type="button"
                  onClick={(e) => { e.stopPropagation(); navigate(`/map?yard=${y.yard_id}`); }}
                  disabled={y.latitude == null || y.longitude == null}
                  title={y.latitude == null || y.longitude == null ? 'ลานนี้ยังไม่มีพิกัด' : 'ดูตำแหน่งบนแผนที่'}
                  className="ml-auto inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2 py-0.5 font-medium text-emerald-700 hover:bg-emerald-100 disabled:cursor-not-allowed disabled:border-neutral-200 disabled:bg-neutral-50 disabled:text-neutral-400"
                >
                  <MapIcon size={12} /> ดูแผนที่
                </button>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Suspense fallback ว่าง — modal โผล่ช้ากว่าเดิมเสี้ยววิแรกที่กดครั้งแรกเท่านั้น (chunk cache แล้ว) */}
      <Suspense fallback={null}>
      {detail && <YardDetail yard={detail} onClose={() => setDetail(null)} onEdit={(y) => { setDetail(null); setForm({ open: true, edit: y }); }} onChanged={() => setReload((r) => r + 1)} />}
      {form.open && <YardForm yard={form.edit} onClose={() => setForm({ open: false, edit: null })} onSaved={() => setReload((r) => r + 1)} />}
      {importOpen && <ImportSlips onClose={() => setImportOpen(false)} onDone={() => setReload((r) => r + 1)} />}
      {kmlOpen && <ImportKml onClose={() => setKmlOpen(false)} onDone={() => setReload((r) => r + 1)} />}
      {tiersOpen && <YardTiers onClose={() => setTiersOpen(false)} />}
      {matchPlotsOpen && <MatchPlots onClose={() => setMatchPlotsOpen(false)} onChanged={() => setReload((r) => r + 1)} />}
      {matchFuzzyOpen && <MatchFuzzy onClose={() => setMatchFuzzyOpen(false)} onChanged={() => setReload((r) => r + 1)} />}
      {matchYardOpen && <MatchCassavaYard onClose={() => setMatchYardOpen(false)} onChanged={() => setReload((r) => r + 1)} />}
      </Suspense>
    </main>
  );
}
