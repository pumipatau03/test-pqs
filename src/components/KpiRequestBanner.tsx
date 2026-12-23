import { Link } from 'react-router-dom';
import { BarChart3 } from 'lucide-react';
import { useAsync } from '@/lib/useAsync';
import { usePermissions } from '@/lib/permissions';
import { getKpiPendingCount } from '@/lib/kpiAccess';

// แถบเตือน Power Admin: มีคำขอสิทธิ์ดู KPI รออนุมัติขั้น 1 → ลิงก์ไป ตั้งค่า › คำขอสิทธิ์ KPI
export default function KpiRequestBanner() {
  const { isPowerAdmin } = usePermissions();
  const { data: n } = useAsync(() => (isPowerAdmin ? getKpiPendingCount().catch(() => 0) : Promise.resolve(0)), [isPowerAdmin]);
  if (!isPowerAdmin || !n) return null;
  return (
    <div className="flex flex-wrap items-center justify-center gap-2 bg-sky-100 px-4 py-1.5 text-center text-xs text-sky-900">
      <BarChart3 size={14} />
      <span>มีคำขอสิทธิ์ดู KPI รอคุณอนุมัติ (ขั้น 1) <b>{n} รายการ</b></span>
      <Link to="/settings?tab=kpi" className="rounded-md bg-white/60 px-2 py-0.5 font-bold underline-offset-2 hover:underline">ตรวจคำขอ →</Link>
    </div>
  );
}
