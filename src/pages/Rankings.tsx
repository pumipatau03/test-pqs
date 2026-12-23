import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Trophy, Users, Truck, MapPin, Gauge, Lock, Medal } from 'lucide-react';
import { useAsync } from '@/lib/useAsync';
import { getRankings, type RankRow } from '@/lib/queries';
import { Skeleton, EmptyState } from '@/components/States';
import { usePermissions } from '@/lib/permissions';

const CURRENT_YEAR = new Date().getFullYear();
const YEARS = [CURRENT_YEAR, CURRENT_YEAR - 1, CURRENT_YEAR - 2, CURRENT_YEAR - 3];
type Tab = 'farmers' | 'yards' | 'provinces' | 'yield';
const TABS: [Tab, string, typeof Users][] = [['farmers', 'เกษตรกร', Users], ['yards', 'ลาน', Truck], ['provinces', 'จังหวัด', MapPin], ['yield', 'ต่อไร่', Gauge]];
// อันดับ 1–3 = ไอคอนเหรียญสีทอง/เงิน/ทองแดง (ห้ามอิโมจิบนเว็บ · คุณเบนส์ 21 พ.ย. 2569)
const MEDAL_COLOR = ['text-amber-500', 'text-slate-400', 'text-orange-700'];

export default function Rankings() {
  const [sp, setSp] = useSearchParams();
  const year = Number(sp.get('y')) || CURRENT_YEAR;
  const setYear = (y: number) => setSp((p) => { const n = new URLSearchParams(p); n.set('y', String(y)); return n; }, { replace: true });
  const [tab, setTab] = useState<Tab>('farmers');
  const { data, loading, error } = useAsync(() => getRankings(year), [year]);
  // Audit (SC): DB ไม่ส่งอันดับลานมาให้อยู่แล้ว · บอกให้ชัดว่าเป็นเรื่องสิทธิ์ ไม่ใช่ไม่มีข้อมูล
  const { isAuditSC } = usePermissions();
  const yardLocked = isAuditSC && tab === 'yards';

  const list: RankRow[] = data ? data[tab] : [];
  const isYield = tab === 'yield';
  const metric = (r: RankRow) => (isYield ? (r.tonsPerRai ?? 0) : r.tons);
  const max = Math.max(1, ...list.map(metric));

  return (
    <main className="mx-auto max-w-[1600px] px-4 sm:px-6 pt-2 pb-6">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-neutral-200 pb-2.5">
        <div>
          <div className="mb-1 inline-flex items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-800">
            <Trophy size={13} className="text-amber-600" /> Productivity Ranking
          </div>
          <h1 className="text-2xl font-extrabold text-neutral-900 sm:text-3xl">จัดอันดับผลผลิต</h1>
          <p className="mt-1 text-xs text-neutral-500">ข้อมูลจริงจากระบบชั่ง · ผ่านการจับคู่</p>
        </div>
        <select value={year} onChange={(e) => setYear(Number(e.target.value))} className="rounded-lg border border-neutral-300 px-3 py-1.5 text-sm font-medium">
          {YEARS.map((y) => <option key={y} value={y}>ปี {y}</option>)}
        </select>
      </div>

      <div className="mb-4 flex gap-1">
        {TABS.map(([k, label, Icon]) => (
          <button key={k} onClick={() => setTab(k)} className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium ${tab === k ? 'bg-neutral-800 text-white' : 'bg-white text-neutral-600 border'}`}>
            <Icon size={14} /> {label} {data ? `(${data[k].length})` : ''}
          </button>
        ))}
      </div>

      {loading && <Skeleton rows={8} />}
      {error && <div className="text-red-600">{error}</div>}
      {!loading && yardLocked && <EmptyState title="คุณไม่มีสิทธิ์เข้าถึงข้อมูลลานรับซื้อ" desc="สิทธิ์ของคุณไม่สามารถดูอันดับลานได้" icon={<Lock size={40} />} />}
      {!loading && !yardLocked && list.length === 0 && <EmptyState title="ยังไม่มีข้อมูลจัดอันดับ" desc="ต้องจับคู่ใบชั่ง → เกษตรกร/ลาน ก่อน" icon={<Trophy size={40} />} />}

      {!loading && list.length > 0 && (
        <div className="space-y-1.5">
          {list.slice(0, 50).map((r, i) => (
            <div key={r.key} className="flex items-center gap-3 rounded-xl border border-neutral-100 bg-white px-3 py-2 text-sm">
              <span className="w-7 shrink-0 text-center font-bold text-neutral-400">{i < 3 ? <Medal size={18} className={`mx-auto ${MEDAL_COLOR[i]}`} /> : i + 1}</span>
              <div className="min-w-0 flex-1">
                <div className="truncate font-medium">{r.name}</div>
                <div className="truncate text-xs text-neutral-400">
                  {isYield ? `${(r.areaRai ?? 0).toFixed(1)} ไร่ · ${Math.round(r.tons).toLocaleString()} ตัน` : (r.sub ? `${r.sub} · ` : '') + `${r.slips.toLocaleString()} ใบ`}
                </div>
                <div className="mt-1 h-1.5 overflow-hidden rounded bg-neutral-100"><div className="h-full rounded bg-amber-400" style={{ width: `${(metric(r) / max) * 100}%` }} /></div>
              </div>
              <span className="w-24 shrink-0 text-right font-bold">
                {isYield ? `${metric(r).toFixed(2)}` : Math.round(r.tons).toLocaleString()} <span className="text-xs font-medium text-neutral-400">{isYield ? 'ต/ไร่' : 'ตัน'}</span>
              </span>
            </div>
          ))}
        </div>
      )}
    </main>
  );
}
