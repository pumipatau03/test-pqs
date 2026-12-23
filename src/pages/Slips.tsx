import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ChevronUp, ChevronDown, Download, FileText, FileDown } from 'lucide-react';
import { useAsync } from '@/lib/useAsync';
import { getSlips, type Slip } from '@/lib/queries';
import { exportExcel } from '@/lib/exportExcel';
import { exportPdf } from '@/lib/exportPdf';

function slipRows(rows: Slip[]) {
  return rows.map((s) => ({
    วันที่: s.slip_date ?? '',
    ผู้ขาย: s.seller_name ?? '',
    ทะเบียนรถ: s.vehicle_plate ?? '',
    น้ำหนักรวม: s.gross_kg ?? 0,
    หักน้ำหนักรถ: s.tare_kg ?? 0,
    น้ำหนักสุทธิกก: s.net_kg ?? 0,
    เปอร์เซ็นต์แป้ง: s.starch_pct ?? '',
    ยอดเงิน: s.amount ?? '',
    ลาน: s.yard_name_match ?? '',
  }));
}
import Pagination from '@/components/Pagination';

type SortKey = 'slip_date' | 'seller_name' | 'net_kg' | 'starch_pct';
const PAGE_SIZE = 50;

export default function Slips() {
  const { data, error, loading } = useAsync(getSlips);
  const [sp, setSp] = useSearchParams();
  const q = sp.get('q') ?? ''; // ค้นหาจากช่องบน header
  const [month, setMonth] = useState(new Date().toISOString().slice(0, 7)); // เดือนปัจจุบัน
  const [sort, setSort] = useState<{ k: SortKey; dir: 1 | -1 }>({ k: 'slip_date', dir: -1 });
  const [page, setPage] = useState(1);

  const { rows, total, tons } = useMemo(() => {
    let r = (data ?? []).filter((x) => String(x.slip_date ?? '').slice(0, 7) === month);
    const t = r.reduce((s, x) => s + (Number(x.net_kg) || 0), 0) / 1000;
    const s = q.trim().toLowerCase();
    if (s)
      r = r.filter(
        (x) =>
          (x.seller_name ?? '').toLowerCase().includes(s) ||
          (x.vehicle_plate ?? '').toLowerCase().includes(s) ||
          (x.slip_date ?? '').includes(s)
      );
    r = [...r].sort((a, b) => {
      const av = a[sort.k] ?? '';
      const bv = b[sort.k] ?? '';
      if (sort.k === 'net_kg' || sort.k === 'starch_pct') return ((Number(av) || 0) - (Number(bv) || 0)) * sort.dir;
      return String(av).localeCompare(String(bv)) * sort.dir;
    });
    return { rows: r, total: r.length, tons: t };
  }, [data, q, sort, month]);

  useEffect(() => setPage(1), [q, sort, month]);
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const pageRows = rows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  // ตัวเลขกดได้ (คุณตั้ม 12 ธ.ค. 69) · ยังไม่มีหน้ารายละเอียดใบชั่ง → กดแล้วกรองเฉพาะใบของผู้ขายรายนี้ (ช่องค้นบน header)
  const pickSeller = (name: string | null) => {
    const v = (name ?? '').trim();
    if (!v) return;
    setSp((p) => { const n = new URLSearchParams(p); n.set('q', v); return n; }, { replace: true });
  };
  const num = (s: Slip, children: ReactNode) =>
    s.seller_name?.trim() ? (
      <button type="button" title="กดดูรายละเอียด" onClick={(e) => { e.stopPropagation(); pickSeller(s.seller_name); }}
        className="text-emerald-700 hover:underline decoration-dotted underline-offset-2">
        {children}
      </button>
    ) : children;

  const th = (k: SortKey, label: string, extra = '') => (
    <th
      className={`cursor-pointer select-none px-3.5 py-3 font-bold text-neutral-700 hover:text-emerald-700 transition-colors ${extra}`}
      onClick={() => setSort((s) => ({ k, dir: s.k === k ? (s.dir === 1 ? -1 : 1) : -1 }))}
    >
      <span className="inline-flex items-center gap-1">
        {label}
        {sort.k === k && (sort.dir === 1 ? <ChevronUp size={14} className="text-emerald-600" /> : <ChevronDown size={14} className="text-emerald-600" />)}
      </span>
    </th>
  );

  return (
    <main className="mx-auto max-w-[1600px] px-4 sm:px-6 pt-1.5 sm:pt-2 pb-6">
      {/* Header & Controls Toolbar */}
      <div className="mb-3 flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-neutral-200 pb-2.5">
        <div>
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold mb-1">
            <FileText size={13} className="text-emerald-600" />
            <span>Weighbridge Slips & Transactions</span>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-2xl sm:text-3xl font-extrabold text-neutral-900 tracking-tight">ใบชั่งสินค้า</h1>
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

        <div className="flex items-center justify-between sm:justify-end gap-3">
          <div className="inline-flex items-center gap-2 rounded-xl bg-emerald-50 border border-emerald-200/80 px-3.5 py-1.5 text-xs font-bold text-emerald-800">
            <span>{total.toLocaleString()} ใบ</span>
            <span className="text-emerald-300">•</span>
            <span>{Math.round(tons).toLocaleString()} ตัน</span>
          </div>

          <button
            onClick={() =>
              exportExcel(
                `ใบชั่ง_${month}.xlsx`,
                'ใบชั่ง',
                slipRows(rows)
              )
            }
            disabled={rows.length === 0}
            className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl border border-emerald-300 bg-emerald-600 px-4 py-2 text-xs font-bold text-white shadow-sm transition-all hover:bg-emerald-700 hover:shadow-md disabled:opacity-40"
          >
            <Download size={15} />
            <span>Export Excel</span>
          </button>
          <button
            onClick={() => exportPdf(`ใบชั่ง_${month}.pdf`, `ใบชั่งสินค้า — ${month}`, slipRows(rows))}
            disabled={rows.length === 0}
            className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl border border-neutral-300 bg-white px-4 py-2 text-xs font-bold text-neutral-700 shadow-sm transition-all hover:bg-neutral-50 hover:shadow-md disabled:opacity-40"
          >
            <FileDown size={15} />
            <span>Export PDF</span>
          </button>
        </div>
      </div>

      {loading && (
        <div className="py-12 text-center text-neutral-400">
          <p className="text-sm font-medium">กำลังโหลดข้อมูลใบชั่งสินค้า…</p>
        </div>
      )}

      {error && (
        <div className="rounded-2xl border border-red-200 bg-red-50 p-4 text-sm font-semibold text-red-700">
          {error}
        </div>
      )}

      {data && total === 0 && (
        <div className="rounded-3xl border border-dashed border-neutral-300 bg-white p-12 text-center text-sm font-medium text-neutral-400 shadow-sm">
          เดือน {month} ไม่มีใบชั่ง — เลือกเดือนอื่น
        </div>
      )}

      {data && total > 0 && (
        <>
          <div className="overflow-x-auto rounded-2xl border border-neutral-200 bg-white shadow-sm">
            <table className="w-full min-w-[760px] text-xs">
              <thead className="bg-neutral-50 text-left border-b border-neutral-200">
                <tr>
                  {th('slip_date', 'วันที่')}
                  {th('seller_name', 'ผู้ขาย')}
                  <th className="px-3.5 py-3 font-bold text-neutral-700">ทะเบียนรถ</th>
                  <th className="px-3.5 py-3 text-right font-bold text-neutral-700">รวม (กก.)</th>
                  <th className="px-3.5 py-3 text-right font-bold text-neutral-700">หักรถ (กก.)</th>
                  {th('net_kg', 'สุทธิ (กก.)', 'text-right')}
                  {th('starch_pct', '%แป้ง', 'text-right')}
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100">
                {pageRows.map((s) => (
                  <tr key={s.slip_id} className="hover:bg-neutral-50/80 transition-colors">
                    <td className="px-3.5 py-2.5 text-neutral-500 font-mono">{s.slip_date ?? '-'}</td>
                    <td className="px-3.5 py-2.5 font-bold text-neutral-900">{s.seller_name ?? '-'}</td>
                    <td className="px-3.5 py-2.5 text-neutral-600 font-medium">{s.vehicle_plate ?? '-'}</td>
                    <td className="px-3.5 py-2.5 text-right text-neutral-400">
                      {num(s, (Number(s.gross_kg) || 0).toLocaleString())}
                    </td>
                    <td className="px-3.5 py-2.5 text-right text-neutral-400">
                      {num(s, (Number(s.tare_kg) || 0).toLocaleString())}
                    </td>
                    <td className="px-3.5 py-2.5 text-right font-extrabold text-emerald-800 text-sm">
                      {num(s, (Number(s.net_kg) || 0).toLocaleString())}
                    </td>
                    <td className="px-3.5 py-2.5 text-right">
                      {s.starch_pct != null && Number(s.starch_pct) > 0 ? (
                        <span className="inline-block rounded-md bg-amber-50 px-2 py-0.5 font-bold text-amber-900 border border-amber-200/80">
                          {num(s, `${(Number(s.starch_pct) || 0).toFixed(1)}%`)}
                        </span>
                      ) : (
                        <span className="text-neutral-400">-</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="mt-4">
            <Pagination page={page} totalPages={totalPages} onChange={setPage} />
          </div>
        </>
      )}
    </main>
  );
}

