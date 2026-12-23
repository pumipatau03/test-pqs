import { useState } from 'react';
import { useAsync } from '@/lib/useAsync';
import { getRecentActivities, getPlots, getFarmers, type ActivityRow } from '@/lib/queries';
import { detailPairs as pairs } from '@/lib/activityTemplates';
import ActivityDetailModal, { type PlotInfo } from '@/components/ActivityDetailModal';
import ExportActivitiesButton from '@/components/ExportActivitiesButton';
import {
  Sprout,
  Clock,
  MapPin,
  User,
  Banknote,
  FileText,
  Activity,
  Layers,
  Droplet,
  ShieldAlert,
  AlertTriangle,
  CheckCircle2,
  Tag,
} from 'lucide-react';

const ACT_BADGE_STYLE: Record<
  string,
  { bg: string; text: string; border: string; icon: typeof Activity }
> = {
  'เตรียมดิน': { bg: 'bg-amber-50', text: 'text-amber-900', border: 'border-amber-200', icon: Layers },
  'ปลูก': { bg: 'bg-emerald-50', text: 'text-emerald-900', border: 'border-emerald-200', icon: Sprout },
  'วันงอก': { bg: 'bg-emerald-50', text: 'text-emerald-900', border: 'border-emerald-200', icon: Sprout },
  'การซ่อม': { bg: 'bg-emerald-50', text: 'text-emerald-900', border: 'border-emerald-200', icon: Sprout },
  'ใส่ปุ๋ย': { bg: 'bg-cyan-50', text: 'text-cyan-900', border: 'border-cyan-200', icon: Droplet },
  'ให้น้ำ': { bg: 'bg-cyan-50', text: 'text-cyan-900', border: 'border-cyan-200', icon: Droplet },
  'กำจัดวัชพืช': { bg: 'bg-purple-50', text: 'text-purple-900', border: 'border-purple-200', icon: ShieldAlert },
  'พ่นยา': { bg: 'bg-purple-50', text: 'text-purple-900', border: 'border-purple-200', icon: ShieldAlert },
  'วันพบแมลง': { bg: 'bg-rose-50', text: 'text-rose-900', border: 'border-rose-200', icon: AlertTriangle },
  'วันพบโรค': { bg: 'bg-rose-50', text: 'text-rose-900', border: 'border-rose-200', icon: AlertTriangle },
  'เก็บเกี่ยว': { bg: 'bg-yellow-50', text: 'text-yellow-900', border: 'border-yellow-200', icon: CheckCircle2 },
};

export default function Activities() {
  const { data, error, loading } = useAsync(async () => {
    const [acts, plots, farmers] = await Promise.all([getRecentActivities(), getPlots(), getFarmers()]);
    const fName = new Map(farmers.map((f) => [f.farmer_id, f.full_name]));
    const plotMap = new Map<string, PlotInfo>(
      plots.map((p) => [p.plot_id, {
        name: p.plot_name,
        farmer: p.farmer_id ? (fName.get(p.farmer_id) ?? null) : null,
        loc: [p.subdistrict, p.district, p.province].filter(Boolean).join(' · '),
      }])
    );
    return { acts, plotMap };
  });
  const acts = data?.acts ?? [];
  const [sel, setSel] = useState<ActivityRow | null>(null);

  return (
    <main className="mx-auto max-w-[1600px] px-4 sm:px-6 pt-1.5 sm:pt-2 pb-6">
      {/* Header Bar */}
      <div className="mb-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-neutral-200 pb-2.5">
        <div>
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold mb-1">
            <Activity size={13} className="text-emerald-600" />
            <span>Agricultural Logs</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-bold text-neutral-900 tracking-tight">
            กิจกรรมล่าสุด
          </h1>
        </div>
        <div className="flex items-center gap-2 self-start sm:self-auto">
          {acts.length > 0 && (
            <span className="rounded-xl bg-neutral-100 border border-neutral-200 px-3 py-1 text-xs font-bold text-neutral-700">
              ทั้งหมด {acts.length} รายการ
            </span>
          )}
          <ExportActivitiesButton />
        </div>
      </div>

      {loading && (
        <div className="py-12 text-center text-neutral-400">
          <div className="mx-auto mb-3 grid h-12 w-12 place-items-center rounded-full bg-neutral-100 text-neutral-500 animate-pulse">
            <Clock size={24} />
          </div>
          <p className="text-sm font-medium">กำลังโหลดรายการกิจกรรม…</p>
        </div>
      )}

      {error && (
        <div className="rounded-2xl border border-red-200 bg-red-50 p-4 text-sm font-semibold text-red-700">
          {error}
        </div>
      )}

      {data && acts.length === 0 && (
        <div className="rounded-3xl border border-dashed border-neutral-300 bg-white p-12 text-center shadow-sm">
          <div className="mx-auto mb-3 grid h-14 w-14 place-items-center rounded-full bg-neutral-100 text-neutral-400">
            <Activity size={28} />
          </div>
          <h2 className="text-lg font-bold text-neutral-800">ยังไม่มีประวัติกิจกรรม</h2>
          <p className="mt-1 text-xs text-neutral-500">
            เมื่อมีการบันทึกกิจกรรมทางการเกษตรในแปลงปลูก รายการจะแสดงที่นี่โดยอัตโนมัติ
          </p>
        </div>
      )}

      {data && (
        <div className="space-y-3.5">
          {acts.map((a) => {
            const ps = pairs(a.details);
            const style = ACT_BADGE_STYLE[a.activity_type ?? ''] || {
              bg: 'bg-neutral-50',
              text: 'text-neutral-900',
              border: 'border-neutral-200',
              icon: Activity,
            };
            const IconComponent = style.icon;

            return (
              <div
                key={a.activity_id}
                onClick={() => setSel(a)}
                className="group cursor-pointer rounded-2xl border border-neutral-200 bg-white p-4.5 shadow-sm transition-all duration-200 hover:border-emerald-300 hover:shadow-md"
              >
                {/* Header Row */}
                <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                  <div
                    className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1 text-xs font-bold ${style.bg} ${style.text} ${style.border}`}
                  >
                    <IconComponent size={14} />
                    <span>{a.activity_type || 'กิจกรรม'}</span>
                  </div>

                  {a.activity_date && (
                    <div className="inline-flex items-center gap-1 text-xs font-medium text-neutral-500 bg-neutral-100 px-2.5 py-1 rounded-lg">
                      <Clock size={13} />
                      <span>{a.activity_date}</span>
                    </div>
                  )}
                </div>

                {/* Plot, Worker, Cost Info Row */}
                <div className="flex flex-wrap items-center gap-3 text-xs text-neutral-600 mb-3">
                  {a.plot_id && (
                    <div className="inline-flex items-center gap-1 font-bold text-neutral-800 bg-neutral-100 px-2.5 py-1 rounded-md">
                      <MapPin size={13} className="text-emerald-600" />
                      <span>แปลง: {a.plot_id}</span>
                    </div>
                  )}

                  {a.worker && (
                    <div className="inline-flex items-center gap-1 font-medium text-neutral-600">
                      <User size={13} className="text-neutral-400" />
                      <span>โดย <strong className="text-neutral-800">{a.worker}</strong></span>
                    </div>
                  )}

                  {a.cost != null && a.cost > 0 && (
                    <div className="inline-flex items-center gap-1 font-bold text-emerald-800 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-md">
                      <Banknote size={13} className="text-emerald-600" />
                      <span>ค่าใช้จ่าย: ฿{Number(a.cost).toLocaleString()}</span>
                    </div>
                  )}
                </div>

                {/* Specific Activity Details Pills */}
                {ps.length > 0 && (
                  <div className="mb-2 flex flex-wrap gap-2 text-xs">
                    {ps.map((p) => (
                      <div
                        key={p.label}
                        className="inline-flex items-center gap-1 rounded-lg border border-neutral-200 bg-neutral-50 px-2.5 py-1 text-neutral-700 font-medium"
                      >
                        <Tag size={12} className="text-neutral-400" />
                        <span>{p.label}:</span>
                        <strong className="text-neutral-900">{p.val}</strong>
                      </div>
                    ))}
                  </div>
                )}

                {/* Notes */}
                {a.notes && (
                  <div className="mt-2.5 pt-2 border-t border-neutral-100 flex items-start gap-1.5 text-xs text-neutral-500">
                    <FileText size={13} className="shrink-0 mt-0.5 text-neutral-400" />
                    <span className="italic">{a.notes}</span>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
      {sel && <ActivityDetailModal act={sel} plot={sel.plot_id ? data?.plotMap.get(sel.plot_id) : undefined} onClose={() => setSel(null)} />}
    </main>
  );
}

