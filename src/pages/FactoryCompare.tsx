import { useMemo } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Factory, Scale } from 'lucide-react';
import { useAsync } from '@/lib/useAsync';
import { getCassavaWeighingSummary, getCassavaWeighingMonthly } from '@/lib/queries';
import { Skeleton, EmptyState } from '@/components/States';
import KpiLinkButton from '@/components/KpiLinkButton';

const CURRENT_YEAR = new Date().getFullYear();
const YEARS = [CURRENT_YEAR, CURRENT_YEAR - 1, CURRENT_YEAR - 2, CURRENT_YEAR - 3];
const PLANT_LABEL: Record<string, string> = { MUK: 'มุกดาหาร', SKN: 'สกลนคร', KAL: 'กาฬสินธุ์' };
const PLANT_COLOR: Record<string, string> = { MUK: '#0ea5e9', SKN: '#10b981', KAL: '#f59e0b' };
// ตัวเลขกดได้ (คุณตั้ม 12 ธ.ค. 69) → ไปหน้าใบชั่ง (/cassava-weighing) กรองปี/สาขา/เดือนให้
const NUM_BTN = 'text-emerald-700 hover:underline decoration-dotted underline-offset-2';
const MONTHS = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];

export default function FactoryCompare() {
  const [sp, setSp] = useSearchParams();
  const nav = useNavigate();
  const openSlips = (extra: Record<string, string>) => nav(`/cassava-weighing?${new URLSearchParams({ y: String(year), ...extra })}`);
  const year = Number(sp.get('y')) || CURRENT_YEAR;
  const setYear = (y: number) => setSp((p) => { const n = new URLSearchParams(p); n.set('y', String(y)); return n; }, { replace: true });

  const { data, loading, error } = useAsync(
    async () => ({ summary: await getCassavaWeighingSummary(year), monthly: await getCassavaWeighingMonthly(year) }),
    [year]
  );

  const summary = useMemo(() => (data?.summary ?? []).filter((s) => s.plant).sort((a, b) => b.tons - a.tons), [data]);
  const totalTons = summary.reduce((s, r) => s + Number(r.tons), 0);
  const maxTons = Math.max(1, ...summary.map((r) => Number(r.tons)));
  const monthly = data?.monthly ?? [];
  const maxMonth = Math.max(1, ...monthly.map((m) => Number(m.tons)));

  return (
    <main className="mx-auto max-w-[1600px] px-4 sm:px-6 pt-2 pb-6">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-neutral-200 pb-2.5">
        <div>
          <div className="mb-1 inline-flex items-center gap-1.5 rounded-full border border-sky-200 bg-sky-50 px-3 py-1 text-xs font-semibold text-sky-800">
            <Factory size={13} className="text-sky-600" /> Factory Comparison
          </div>
          <h1 className="text-2xl font-extrabold text-neutral-900 sm:text-3xl">เทียบโรงงาน · รับซื้อมัน</h1>
          <p className="mt-1 text-xs text-neutral-500">ข้อมูลจริงจากระบบชั่ง · 3 โรงงาน MUK / SKN / KAL</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {/* รายละเอียดเพิ่มใน KPI › เทียบข้ามโรงงาน (มัน+ชีวมวล · เป้าเทียบจริง · %แป้ง · ยอดเงิน) · ไม่มีสิทธิ์ = ขอสิทธิ์ 2 ขั้น */}
          <KpiLinkButton view="plant_compare" />
          <select value={year} onChange={(e) => setYear(Number(e.target.value))} className="rounded-lg border border-neutral-300 px-3 py-1.5 text-sm font-medium">
            {YEARS.map((y) => <option key={y} value={y}>ปี {y}</option>)}
          </select>
        </div>
      </div>

      {loading && <Skeleton rows={4} />}
      {error && <div className="text-red-600">{error}</div>}
      {!loading && summary.length === 0 && <EmptyState title="ไม่มีข้อมูลปีนี้" desc={`ปี ${year} ยังไม่มีใบชั่งในระบบ`} icon={<Scale size={40} />} />}

      {!loading && summary.length > 0 && (
        <>
          <div className="mb-6 grid grid-cols-1 gap-3 sm:grid-cols-3">
            {summary.map((s) => {
              const tons = Number(s.tons);
              return (
                <div key={s.plant} className="rounded-2xl border border-neutral-200 bg-white p-4 shadow-sm">
                  <div className="flex items-center gap-2">
                    <span className="h-3 w-3 rounded-full" style={{ background: PLANT_COLOR[s.plant] ?? '#888' }} />
                    <span className="font-bold">{PLANT_LABEL[s.plant] ?? s.plant}</span>
                    <span className="ml-auto text-xs text-neutral-400">{totalTons > 0 ? Math.round((tons / totalTons) * 100) : 0}%</span>
                  </div>
                  <div className="mt-2 text-2xl font-extrabold text-neutral-800"><button type="button" title="กดดูรายละเอียด" onClick={() => openSlips({ p: s.plant })} className={NUM_BTN}>{Math.round(tons).toLocaleString()}</button> <span className="text-sm font-medium text-neutral-400">ตัน</span></div>
                  <div className="text-xs text-neutral-400"><button type="button" title="กดดูรายละเอียด" onClick={() => openSlips({ p: s.plant })} className={NUM_BTN}>{Number(s.slips).toLocaleString()}</button> ใบ</div>
                  <div className="mt-2 h-2 overflow-hidden rounded bg-neutral-100"><div className="h-full rounded" style={{ width: `${(tons / maxTons) * 100}%`, background: PLANT_COLOR[s.plant] ?? '#888' }} /></div>
                </div>
              );
            })}
          </div>

          <div className="rounded-2xl border border-neutral-200 bg-white p-4 shadow-sm">
            <div className="mb-2 font-bold">รับซื้อรายเดือน (ตัน) · ปี {year}</div>
            {monthly.length === 0 ? <div className="text-sm text-neutral-400">ไม่มีข้อมูลรายเดือน</div> : (
              <div className="space-y-1">
                {monthly.sort((a, b) => a.month - b.month).map((m) => (
                  <div key={m.month} className="flex items-center gap-2 text-sm">
                    <span className="w-10 shrink-0 text-neutral-500">{MONTHS[m.month - 1]}</span>
                    <div className="h-4 flex-1 overflow-hidden rounded bg-neutral-100"><div className="h-full rounded bg-sky-400" style={{ width: `${(Number(m.tons) / maxMonth) * 100}%` }} /></div>
                    <span className="w-20 shrink-0 text-right font-medium"><button type="button" title="กดดูรายละเอียด" onClick={() => openSlips({ mo: String(m.month) })} className={NUM_BTN}>{Math.round(Number(m.tons)).toLocaleString()}</button></span>
                    <span className="w-12 shrink-0 text-right text-xs text-neutral-400"><button type="button" title="กดดูรายละเอียด" onClick={() => openSlips({ mo: String(m.month) })} className={NUM_BTN}>{Number(m.slips).toLocaleString()}</button> ใบ</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      )}
    </main>
  );
}
