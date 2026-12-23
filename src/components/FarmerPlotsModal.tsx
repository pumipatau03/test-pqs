import { useState } from 'react';
import { Link } from 'react-router-dom';
import { X, MapPin, Phone, Map as MapIcon, ArrowRight, FileDown, ChevronUp, ChevronDown } from 'lucide-react';
import { useAsync } from '@/lib/useAsync';
import { Skeleton } from '@/components/States';
import { getPlotsByFarmer, type FarmerWithStats } from '@/lib/queries';
import { plotColor } from '@/lib/colors';
import { exportExcel } from '@/lib/exportExcel';
import { backdropClick } from '@/lib/ui';

type SortKey = 'plot_id' | 'plot_name' | 'area_rai' | 'plot_status' | 'plant_type';

// สรุปเกษตรกร + แปลงที่เป็นเจ้าของ (modal) — เปิดจากหน้ารายชื่อเกษตรกร ไม่ต้องเปลี่ยนหน้า
export default function FarmerPlotsModal({ farmer, onClose }: { farmer: FarmerWithStats; onClose: () => void }) {
  const { data: plots, loading, error } = useAsync(() => getPlotsByFarmer(farmer.farmer_id), [farmer.farmer_id]);
  const [sort, setSort] = useState<{ k: SortKey; dir: 1 | -1 }>({ k: 'plot_id', dir: 1 });
  const totalRai = (plots ?? []).reduce((s, p) => s + (Number(p.area_rai) || 0), 0);

  const rows = [...(plots ?? [])].sort((a, b) => {
    const av = a[sort.k], bv = b[sort.k];
    if (sort.k === 'area_rai') return ((Number(av) || 0) - (Number(bv) || 0)) * sort.dir;
    return String(av ?? '').localeCompare(String(bv ?? ''), 'th') * sort.dir;
  });
  const toggleSort = (k: SortKey) => setSort((s) => (s.k === k ? { k, dir: (s.dir * -1) as 1 | -1 } : { k, dir: 1 }));
  const SortH = ({ k, label, cls = '' }: { k: SortKey; label: string; cls?: string }) => (
    <th className={`cursor-pointer select-none px-2.5 py-2 font-bold hover:text-emerald-700 ${cls}`} onClick={() => toggleSort(k)}>
      <span className="inline-flex items-center gap-0.5">{label}{sort.k === k && (sort.dir === 1 ? <ChevronUp size={11} /> : <ChevronDown size={11} />)}</span>
    </th>
  );
  const doExport = () => exportExcel(
    `แปลง_${farmer.full_name ?? farmer.farmer_id}.xlsx`, 'แปลง',
    rows.map((p) => ({ รหัสแปลง: p.plot_id, ชื่อแปลง: p.plot_name ?? '', เจ้าของ: farmer.full_name ?? '', 'ขนาด(ไร่)': Number(p.area_rai) || 0, สถานะ: p.plot_status ?? '', พืช: p.plant_type ?? '', ตำบล: p.subdistrict ?? '', จังหวัด: p.province ?? '' })),
  );

  return (
    <div className="fixed inset-0 z-[1400] grid place-items-center bg-black/40 p-4" onClick={backdropClick(onClose)}>
      <div className="flex max-h-[85vh] w-full max-w-2xl flex-col rounded-2xl bg-white" onClick={(e) => e.stopPropagation()}>
        {/* header */}
        <div className="flex items-start gap-2 border-b border-neutral-100 p-4">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <h2 className="truncate text-lg font-bold">{farmer.full_name ?? farmer.farmer_id}</h2>
              {farmer.farmer_type && <span className="shrink-0 rounded bg-neutral-100 px-2 py-0.5 text-[11px] text-neutral-600">{farmer.farmer_type}</span>}
            </div>
            <div className="mt-0.5 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-neutral-500">
              {farmer.phone && <span className="inline-flex items-center gap-1"><Phone size={11} /> {farmer.phone}</span>}
              <span className="inline-flex items-center gap-1"><MapPin size={11} /> {[farmer.subdistrict, farmer.district, farmer.province].filter(Boolean).join(' · ') || '-'}</span>
            </div>
            <div className="mt-1 text-sm">เจ้าของ <b className="text-neutral-800">{farmer.plot_count}</b> แปลง · รวม <b className="text-emerald-700">{totalRai.toFixed(1)}</b> ไร่</div>
          </div>
          <Link to={`/farmers/${farmer.farmer_id}`} className="shrink-0 rounded-lg border px-2 py-1.5 text-xs text-neutral-600 hover:bg-neutral-50">
            รายละเอียดเต็ม <ArrowRight size={12} className="inline" />
          </Link>
          <button onClick={onClose} className="shrink-0 text-neutral-400 hover:text-neutral-700"><X size={18} /></button>
        </div>

        {/* plots */}
        <div className="flex-1 overflow-y-auto p-4">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-sm font-semibold text-neutral-700">แปลงที่เป็นเจ้าของ</span>
            {(plots ?? []).length > 0 && (
              <button onClick={doExport} className="inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-xs text-neutral-600 hover:bg-neutral-50">
                <FileDown size={12} /> ส่งออก Excel
              </button>
            )}
          </div>
          {loading && <Skeleton rows={4} />}
          {error && <div className="text-sm text-red-600">{error}</div>}
          {!loading && !error && (plots ?? []).length === 0 && (
            <div className="rounded-lg border border-dashed border-neutral-200 py-6 text-center text-sm text-neutral-400">ยังไม่มีแปลงในระบบ</div>
          )}
          {!loading && (plots ?? []).length > 0 && (
            <div className="overflow-x-auto rounded-lg border border-neutral-100">
              <table className="w-full min-w-[640px] text-left text-xs">
                <thead className="border-b border-neutral-200 bg-neutral-50 text-neutral-600">
                  <tr>
                    <SortH k="plot_id" label="รหัสแปลง" />
                    <SortH k="plot_name" label="ชื่อแปลง" />
                    <th className="px-2.5 py-2 font-bold">เกษตรกรเจ้าของ</th>
                    <SortH k="area_rai" label="ขนาด (ไร่)" cls="text-right" />
                    <SortH k="plot_status" label="สถานะ" />
                    <SortH k="plant_type" label="พืชที่ปลูก" />
                    <th className="px-2.5 py-2 font-bold">ที่ตั้ง (ตำบล · จังหวัด)</th>
                    <th className="px-2 py-2"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-100">
                  {rows.map((p) => (
                    <tr key={p.plot_id} className="hover:bg-neutral-50">
                      <td className="whitespace-nowrap px-2.5 py-1.5 font-mono text-neutral-500">{p.plot_id}</td>
                      <td className="px-2.5 py-1.5 font-medium">
                        <span className="inline-flex items-center gap-1.5">
                          <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: plotColor({ plant_type: p.plant_type, plot_status: p.plot_status }) }} />
                          {p.plot_name ?? '-'}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-2.5 py-1.5 text-neutral-600">{farmer.full_name ?? '-'}</td>
                      <td className="whitespace-nowrap px-2.5 py-1.5 text-right font-bold text-emerald-800">{(Number(p.area_rai) || 0).toFixed(1)}</td>
                      <td className="whitespace-nowrap px-2.5 py-1.5">{p.plot_status ?? '-'}</td>
                      <td className="whitespace-nowrap px-2.5 py-1.5">{p.plant_type ?? '-'}</td>
                      <td className="whitespace-nowrap px-2.5 py-1.5 text-neutral-500">{[p.subdistrict, p.province].filter(Boolean).join(' · ') || '-'}</td>
                      <td className="px-2 py-1.5">
                        <Link to={`/map?q=${encodeURIComponent(p.plot_name ?? '')}`} className="text-neutral-300 hover:text-emerald-600" title="ดูบนแผนที่"><MapIcon size={14} /></Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
