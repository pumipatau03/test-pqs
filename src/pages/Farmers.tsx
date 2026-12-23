import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Download, FileDown, Users, Plus, Phone, MapPin } from 'lucide-react';
import { useAsync } from '@/lib/useAsync';
import { getFarmers, type FarmerWithStats } from '@/lib/queries';
import { matchArea } from '@/lib/areaFilter';
import { Skeleton } from '@/components/States';
import { usePermissions } from '@/lib/permissions';
import { exportExcel } from '@/lib/exportExcel';
import ExportPlotsButton from '@/components/ExportPlotsButton';
import { exportPdf } from '@/lib/exportPdf';
import Pagination from '@/components/Pagination';
import FarmerPlotsModal from '@/components/FarmerPlotsModal';

const PAGE_SIZE = 50;

function farmerRows(list: FarmerWithStats[]) {
  return list.map((f) => ({
    รหัส: f.farmer_id,
    ชื่อ: f.full_name ?? '',
    เล่นชื่อ: f.nickname ?? '',
    เบอร์: f.phone ?? '',
    ประเภท: f.farmer_type ?? '',
    ตำบล: f.subdistrict ?? '',
    อำเภอ: f.district ?? '',
    จังหวัด: f.province ?? '',
    จำนวนแปลง: f.plot_count,
    พื้นที่รวมไร่: f.area_rai,
  }));
}

export default function Farmers() {
  const { canWrite } = usePermissions();
  const { data, error, loading } = useAsync(getFarmers);
  const [sp] = useSearchParams();
  const q = sp.get('q') ?? ''; // ค้นหาจากช่องบน header (scope ตามหน้า)
  const gp = sp.get('gp') ?? ''; // ตัวกรองรวม: จังหวัด
  const gd = sp.get('gd') ?? ''; // ตัวกรองรวม: อำเภอ
  const gs = sp.get('gs') ?? ''; // ตัวกรองรวม: ตำบล
  const [page, setPage] = useState(1);
  const [modalFarmer, setModalFarmer] = useState<FarmerWithStats | null>(null);

  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    let all = data ?? [];
    if (gp || gd || gs) all = all.filter((f) => matchArea(f, gp, gd, gs));
    if (!s) return all;
    return all.filter(
      (f) =>
        (f.full_name ?? '').toLowerCase().includes(s) ||
        (f.phone ?? '').includes(s) ||
        f.farmer_id.toLowerCase().includes(s)
    );
  }, [q, gp, gd, gs, data]);

  useEffect(() => setPage(1), [q, gp, gd, gs]);
  const totalPages = Math.max(1, Math.ceil(list.length / PAGE_SIZE));
  const pageList = list.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  return (
    <main className="mx-auto max-w-[1600px] px-4 sm:px-6 pt-1.5 sm:pt-2 pb-6">
      {/* Header Bar */}
      <div className="mb-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-neutral-200 pb-2.5">
        <div>
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold mb-1">
            <Users size={13} className="text-emerald-600" />
            <span>Farmers & Growers Directory</span>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-2xl sm:text-3xl font-extrabold text-neutral-900 tracking-tight">เกษตรกร</h1>
            <span className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-50 border border-emerald-200/80 px-3 py-1 text-xs font-bold text-emerald-800">
              <span>{list.length.toLocaleString()} คน</span>
              {gp && <span className="text-emerald-400">· {gp}</span>}
              {gd && <span className="text-emerald-400">· อ.{gd}</span>}
              {gs && <span className="text-emerald-400">· ต.{gs}</span>}
              {q && <span className="text-emerald-600">· ค้นหา "{q}"</span>}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <ExportPlotsButton />
          <button
            onClick={() => exportExcel(`เกษตรกร_${new Date().toISOString().slice(0, 10)}.xlsx`, 'เกษตรกร', farmerRows(list))}
            disabled={list.length === 0}
            className="inline-flex items-center justify-center gap-2 rounded-xl border border-emerald-300 bg-white px-3.5 py-2 text-xs font-bold text-emerald-800 shadow-sm transition-all hover:bg-emerald-50 disabled:opacity-40"
          >
            <Download size={15} className="text-emerald-600" />
            <span>Export Excel</span>
          </button>
          <button
            onClick={() => exportPdf(`เกษตรกร_${new Date().toISOString().slice(0, 10)}.pdf`, 'รายชื่อเกษตรกร', farmerRows(list))}
            disabled={list.length === 0}
            className="inline-flex items-center justify-center gap-2 rounded-xl border border-neutral-300 bg-white px-3.5 py-2 text-xs font-bold text-neutral-700 shadow-sm transition-all hover:bg-neutral-50 disabled:opacity-40"
          >
            <FileDown size={15} />
            <span>Export PDF</span>
          </button>

          {canWrite() && (
            <Link
              to="/farmers/new"
              className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white shadow transition-all hover:bg-emerald-700 active:scale-[0.98]"
            >
              <Plus size={15} />
              <span>เพิ่มเกษตรกร</span>
            </Link>
          )}
        </div>
      </div>

      {loading && <Skeleton rows={8} className="mt-2" />}

      {error && (
        <div className="rounded-2xl border border-red-200 bg-red-50 p-4 text-sm font-semibold text-red-700">
          {error}
        </div>
      )}

      {data && (
        <div className="overflow-x-auto rounded-2xl border border-neutral-200 bg-white shadow-sm">
          <table className="w-full min-w-[520px] text-xs">
            <thead className="bg-neutral-50 text-left border-b border-neutral-200">
              <tr>
                <th className="px-4 py-3 font-bold text-neutral-700">ชื่อ-นามสกุล เกษตรกร</th>
                <th className="px-4 py-3 font-bold text-neutral-700">เบอร์โทรศัพท์</th>
                <th className="hidden px-4 py-3 font-bold text-neutral-700 sm:table-cell">ที่ตั้ง (ตำบล · อำเภอ · จังหวัด)</th>
                <th className="px-4 py-3 text-center font-bold text-neutral-700">จำนวนแปลง</th>
                <th className="px-4 py-3 text-right font-bold text-neutral-700">พื้นที่รวม (ไร่)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-100">
              {pageList.map((f) => (
                <tr key={f.farmer_id} className="hover:bg-neutral-50/80 transition-colors">
                  <td className="px-4 py-2.5">
                    <Link
                      to={`/farmers/${f.farmer_id}`}
                      className="font-bold text-emerald-700 hover:text-emerald-800 hover:underline transition-colors"
                    >
                      {f.full_name ?? f.farmer_id}
                    </Link>
                    {f.farmer_type && (
                      <span className="ml-2 rounded-lg bg-neutral-100 px-2 py-0.5 text-[11px] font-medium text-neutral-600 border border-neutral-200">
                        {f.farmer_type}
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-2.5 font-medium text-neutral-600">
                    {f.phone ? (
                      <span className="inline-flex items-center gap-1">
                        <Phone size={12} className="text-neutral-400 shrink-0" />
                        <span>{f.phone}</span>
                      </span>
                    ) : (
                      <span className="text-neutral-400">-</span>
                    )}
                  </td>
                  <td className="hidden px-4 py-2.5 text-neutral-500 sm:table-cell">
                    <span className="inline-flex items-center gap-1">
                      <MapPin size={12} className="text-neutral-400 shrink-0" />
                      <span>{[f.subdistrict, f.district, f.province].filter(Boolean).join(' · ') || '-'}</span>
                    </span>
                  </td>
                  <td className="px-4 py-2.5 text-center">
                    <button onClick={() => setModalFarmer(f)} className="rounded-lg px-2 py-0.5 font-bold text-neutral-800 hover:bg-emerald-50 hover:text-emerald-700" title="ดูแปลงที่เป็นเจ้าของ">
                      {f.plot_count} แปลง
                    </button>
                  </td>
                  <td className="px-4 py-2.5 text-right font-extrabold text-emerald-800 text-sm">
                    {f.area_rai.toFixed(1)}
                  </td>
                </tr>
              ))}
              {list.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-xs font-medium text-neutral-400">
                    ไม่พบรายชื่อเกษตรกร
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      <div className="mt-4">
        <Pagination page={page} totalPages={totalPages} onChange={setPage} />
      </div>
      {modalFarmer && <FarmerPlotsModal farmer={modalFarmer} onClose={() => setModalFarmer(null)} />}
    </main>
  );
}

