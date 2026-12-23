import { useMemo, useState } from 'react';
import { AlertTriangle, Scale, Building2, ShieldAlert, ArrowUpDown, SlidersHorizontal } from 'lucide-react';
import { useAsync } from '@/lib/useAsync';
import { getYardsFull } from '@/lib/queries';
import { usePermissions } from '@/lib/permissions';
import YardsLocked from '@/components/YardsLocked';

// Audit (SC): ไม่เห็นราคา/ข้อมูลลาน → หน้าล็อกแทน
export default function PriceCompare() {
  const { isAuditSC, loading } = usePermissions();
  if (loading) return null;
  if (isAuditSC) return <YardsLocked title="เทียบราคา" />;
  return <PriceCompareInner />;
}

function PriceCompareInner() {
  const { data, error, loading } = useAsync(getYardsFull, []);
  const [sort, setSort] = useState<'price' | 'distance' | 'diff'>('price');
  const [onlyRival, setOnlyRival] = useState(false);
  const [nearKm, setNearKm] = useState(30);

  const yards = data ?? [];
  const priced = useMemo(() => yards.filter((y) => y.buy_price_default != null), [yards]);
  const inHouse = priced.filter((y) => y.network_type === 'ในเครือ');
  const ourAvg = inHouse.length ? inHouse.reduce((s, y) => s + Number(y.buy_price_default), 0) / inHouse.length : null;

  const rows = useMemo(() => {
    let r = priced.map((y) => {
      const price = Number(y.buy_price_default);
      const dist = y.distance_km != null ? Number(y.distance_km) : null;
      const diff = ourAvg != null ? price - ourAvg : null;
      const rival = y.network_type !== 'ในเครือ';
      const near = dist != null && dist <= nearKm;
      // อันตราย = คู่แข่งจ่ายสูงกว่าเรา + อยู่ใกล้ → เสี่ยงดึงเกษตรกร
      const danger = rival && ourAvg != null && price >= ourAvg && near;
      return { y, price, dist, diff, rival, danger };
    });
    if (onlyRival) r = r.filter((x) => x.rival);
    r.sort((a, b) => {
      if (sort === 'distance') return (a.dist ?? 1e9) - (b.dist ?? 1e9);
      if (sort === 'diff') return (b.diff ?? -1e9) - (a.diff ?? -1e9);
      return b.price - a.price;
    });
    return r;
  }, [priced, ourAvg, sort, onlyRival, nearKm]);

  const dangerCount = rows.filter((r) => r.danger).length;

  if (loading)
    return (
      <main className="mx-auto max-w-[1600px] p-6 text-neutral-400">
        <p className="text-sm font-medium">กำลังโหลดข้อมูลราคาสำรวจ…</p>
      </main>
    );
  if (error) return <main className="mx-auto max-w-[1600px] p-6 text-red-600">{error}</main>;

  return (
    <main className="mx-auto max-w-[1600px] px-4 sm:px-6 pt-1.5 sm:pt-2 pb-6">
      {/* Header Bar */}
      <div className="mb-3 border-b border-neutral-200 pb-2.5">
        <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold mb-1">
          <Scale size={13} className="text-emerald-600" />
          <span>Competitor Price Intelligence</span>
        </div>
        <h1 className="text-2xl sm:text-3xl font-extrabold text-neutral-900 tracking-tight">
          เปรียบเทียบราคา · ข่าวกรองคู่แข่ง
        </h1>
        <p className="text-xs text-neutral-500 mt-1">
          ราคารับซื้อจาก "ข้อมูลสำรวจ" ของแต่ละลาน · เทียบกับราคาเฉลี่ยลานในเครือ PQS
        </p>
      </div>

      {/* Summary KPI Cards */}
      <div className="mb-6 grid grid-cols-2 gap-3.5 sm:grid-cols-4">
        <div className="rounded-2xl border border-neutral-200 bg-white p-4 shadow-sm hover:shadow-md transition-all flex items-start justify-between">
          <div>
            <div className="text-xs font-semibold text-neutral-500 mb-1">ราคาเฉลี่ยเรา (ในเครือ)</div>
            <div className="text-2xl sm:text-3xl font-extrabold text-emerald-700">
              {ourAvg != null ? `฿${ourAvg.toFixed(2)}` : '—'}
            </div>
            <div className="text-xs text-neutral-400 mt-1 font-medium">{inHouse.length} ลานในเครือ</div>
          </div>
          <div className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-emerald-50 text-emerald-600">
            <Scale size={18} />
          </div>
        </div>

        <div className="rounded-2xl border border-neutral-200 bg-white p-4 shadow-sm hover:shadow-md transition-all flex items-start justify-between">
          <div>
            <div className="text-xs font-semibold text-neutral-500 mb-1">ลานมีราคาสำรวจ</div>
            <div className="text-2xl sm:text-3xl font-extrabold text-sky-700">{priced.length}</div>
            <div className="text-xs text-neutral-400 mt-1 font-medium">ลานทั้งหมด</div>
          </div>
          <div className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-sky-50 text-sky-600">
            <Building2 size={18} />
          </div>
        </div>

        <div className="rounded-2xl border border-neutral-200 bg-white p-4 shadow-sm hover:shadow-md transition-all flex items-start justify-between">
          <div>
            <div className="text-xs font-semibold text-neutral-500 mb-1">คู่แข่งเสี่ยง (ใกล้+จ่ายสูง)</div>
            <div className="text-2xl sm:text-3xl font-extrabold text-rose-600">{dangerCount}</div>
            <div className="text-xs text-neutral-400 mt-1 font-medium">ลานเตือนความเสี่ยง</div>
          </div>
          <div className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-rose-50 text-rose-600">
            <ShieldAlert size={18} />
          </div>
        </div>

        <div className="rounded-2xl border border-neutral-200 bg-white p-4 shadow-sm hover:shadow-md transition-all flex items-start justify-between">
          <div className="w-full">
            <div className="text-xs font-semibold text-neutral-500 mb-1">รัศมี "ใกล้" (กม.)</div>
            <input
              type="number"
              value={nearKm}
              onChange={(e) => setNearKm(Number(e.target.value) || 0)}
              className="mt-1 w-full rounded-xl border border-neutral-200 bg-neutral-50 px-2.5 py-1 text-lg font-bold text-neutral-800 outline-none focus:ring-2 focus:ring-emerald-500 focus:bg-white shadow-sm transition-all"
            />
          </div>
        </div>
      </div>

      {/* Controls & Filter Toolbar */}
      <div className="mb-4 rounded-2xl border border-neutral-200 bg-white p-3.5 shadow-sm flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-bold text-neutral-700 flex items-center gap-1">
            <ArrowUpDown size={14} className="text-emerald-600" />
            <span>เรียงตาม:</span>
          </span>
          {([
            ['price', 'ราคาสูงสุด'],
            ['diff', 'สูงกว่าราคาเรา'],
            ['distance', 'ระยะใกล้สุด'],
          ] as const).map(([k, l]) => (
            <button
              key={k}
              onClick={() => setSort(k)}
              className={`rounded-xl px-3 py-1.5 font-bold transition-all ${
                sort === k
                  ? 'bg-emerald-600 text-white shadow-sm'
                  : 'bg-neutral-100 text-neutral-600 hover:bg-neutral-200'
              }`}
            >
              {l}
            </button>
          ))}
        </div>

        <label className="flex items-center gap-2 cursor-pointer select-none font-bold text-neutral-700 bg-neutral-50 px-3 py-1.5 rounded-xl border border-neutral-200 hover:bg-neutral-100 transition-colors">
          <SlidersHorizontal size={14} className="text-neutral-500" />
          <input
            type="checkbox"
            checked={onlyRival}
            onChange={(e) => setOnlyRival(e.target.checked)}
            className="rounded border-neutral-300 text-emerald-600 focus:ring-emerald-500"
          />
          <span>เฉพาะลานนอกเครือ</span>
        </label>
      </div>

      {/* Comparison Table */}
      <div className="overflow-x-auto rounded-2xl border border-neutral-200 bg-white shadow-sm mb-4">
        <table className="w-full min-w-[560px] text-xs">
          <thead className="bg-neutral-50 text-left border-b border-neutral-200">
            <tr>
              <th className="px-4 py-3 font-bold text-neutral-700">ชื่อลานรับซื้อ</th>
              <th className="px-4 py-3 font-bold text-neutral-700">ประเภทเครือข่าย</th>
              <th className="px-4 py-3 text-right font-bold text-neutral-700">ราคาสำรวจ (฿/กก.)</th>
              <th className="px-4 py-3 text-right font-bold text-neutral-700">เทียบราคาเฉลี่ยเรา</th>
              <th className="px-4 py-3 text-right font-bold text-neutral-700">ระยะทาง (กม.)</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-neutral-100">
            {rows.map((r) => (
              <tr
                key={r.y.yard_id}
                className={`transition-colors ${
                  r.danger
                    ? 'bg-rose-50/70 hover:bg-rose-100/70 border-l-4 border-l-rose-500'
                    : 'hover:bg-neutral-50/80'
                }`}
              >
                <td className="px-4 py-3 font-bold text-neutral-900">
                  {r.danger && <AlertTriangle size={14} className="mr-1.5 inline text-rose-600" />}
                  {r.y.yard_name ?? r.y.yard_id}
                </td>
                <td className="px-4 py-3">
                  <span
                    className={`rounded-lg px-2.5 py-0.5 text-[11px] font-bold border ${
                      r.rival
                        ? 'bg-amber-50 text-amber-900 border-amber-200'
                        : 'bg-emerald-50 text-emerald-900 border-emerald-200'
                    }`}
                  >
                    {r.y.network_type ?? '—'}
                  </span>
                </td>
                <td className="px-4 py-3 text-right font-extrabold text-neutral-900 text-sm">
                  ฿{r.price.toFixed(2)}
                </td>
                <td
                  className={`px-4 py-3 text-right font-extrabold ${
                    r.diff == null
                      ? 'text-neutral-400'
                      : r.diff > 0
                      ? 'text-rose-600'
                      : r.diff < 0
                      ? 'text-emerald-600'
                      : 'text-neutral-500'
                  }`}
                >
                  {r.diff == null ? '—' : `${r.diff > 0 ? '+' : ''}${r.diff.toFixed(2)}`}
                </td>
                <td className="px-4 py-3 text-right font-medium text-neutral-600">
                  {r.dist != null ? `${r.dist} กม.` : '—'}
                </td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-xs font-medium text-neutral-400">
                  ยังไม่มีลานที่กรอกราคาสำรวจ — ไปหน้าลาน กรอก "ข้อมูลสำรวจ"
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {/* Warning Footer Note */}
      <div className="rounded-2xl border border-rose-200 bg-rose-50/60 p-3 text-xs font-semibold text-rose-800 flex items-center gap-2">
        <AlertTriangle size={15} className="shrink-0 text-rose-600" />
        <span>
          แถบสีแดง = ลานนอกเครือ (คู่แข่ง) ที่จ่ายราคารับซื้อ ≥ ราคาเฉลี่ยเรา และอยู่ในรัศมีระยะใกล้ → เสี่ยงดึงเกษตรกรไปจากระบบ PQS
        </span>
      </div>
    </main>
  );
}
