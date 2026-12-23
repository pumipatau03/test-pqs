import { useMemo, useState } from 'react';
import { useAsync } from '@/lib/useAsync';
import { getTimeline } from '@/lib/queries';
import { STATUS_COLORS } from '@/lib/colors';
import { Clock, Calendar, ArrowRight, MapPin, User, History, Sprout, ArrowLeftRight, FileText, PlusSquare, Split, CircleOff, PlayCircle, List as ListIcon, type LucideIcon } from 'lucide-react';

// ---- ตรวจหน้า 23 พ.ย. 2569 (คุณเบนส์) ----
// ปีในฐานมีหลายรูปแบบ ("2569" / "2569.0") → หน้าเดิมแตกปีเดียวกันเป็น 2 กลุ่ม และเรียงผิด
// ใหม่: ปี = ปี พ.ศ. ของวันที่เปลี่ยน (change_date) · ไม่มีวันที่ → ใช้ change_year ที่ตัด .0 ออก
function beYear(h: { change_date: string | null; change_year: string | null }): string {
  const d = h.change_date ? new Date(h.change_date) : null;
  if (d && !Number.isNaN(d.getTime())) return String(d.getFullYear() + 543);
  const y = Number.parseInt(String(h.change_year ?? ''), 10);
  return Number.isFinite(y) ? String(y < 2400 ? y + 543 : y) : 'ไม่ระบุปี';
}
const TYPE_ICON: Record<string, LucideIcon> = {
  'เปิดรอบปลูก': Sprout,
  'ปรับเป็นแปลงว่าง': CircleOff,
  'เปิดแปลงหลักใหม่': PlusSquare,
  'เปิดแปลงรองใหม่': Split,
  'เปลี่ยนพืช': Sprout,
};
import TimelapseMap from '@/components/TimelapseMap';
import HistoryDetailModal, { thDate, textOn, type TimelineItem } from '@/components/HistoryDetailModal';

export default function Timeline() {
  const { data, error, loading } = useAsync(getTimeline);
  const [sel, setSel] = useState<TimelineItem | null>(null);
  // แท็บ: ภาพเคลื่อนไหวตามเวลา (ค่าเริ่ม) · รายการ — คุณเบนส์ 23 พ.ย. 2569
  const [tab, setTab] = useState<'play' | 'list'>('play');

  const byYear = useMemo(() => {
    const g = new Map<string, NonNullable<typeof data>>();
    (data ?? []).forEach((h) => {
      const y = beYear(h);
      const arr = g.get(y) ?? [];
      arr.push(h);
      g.set(y, arr);
    });
    g.forEach((arr) => arr.sort((a, b) => ((a.change_date ?? '') < (b.change_date ?? '') ? 1 : -1)));
    return [...g.entries()].sort((a, b) => (a[0] === 'ไม่ระบุปี' ? 1 : b[0] === 'ไม่ระบุปี' ? -1 : a[0] < b[0] ? 1 : -1));
  }, [data]);

  return (
    <main className="mx-auto max-w-[1600px] px-4 sm:px-6 pt-1.5 sm:pt-2 pb-6">
      {/* Header Bar */}
      <div className="mb-3 border-b border-neutral-200 pb-2.5">
        <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold mb-2">
          <History size={13} className="text-emerald-600" />
          <span>บันทึกทุกการเปลี่ยนแปลงของแปลง</span>
        </div>
        <h1 className="text-2xl sm:text-3xl font-bold text-neutral-900 tracking-tight">
          ประวัติการเปลี่ยนแปลง
        </h1>
        <div className="mt-3 inline-grid grid-cols-2 gap-1 rounded-xl bg-neutral-100 p-1 text-sm">
          {([['play', 'ภาพเคลื่อนไหวบนแผนที่', PlayCircle], ['list', 'รายการ', ListIcon]] as const).map(([k, label, I]) => (
            <button key={k} onClick={() => setTab(k)} className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 font-medium ${tab === k ? 'bg-white text-emerald-800 shadow' : 'text-neutral-500 hover:text-neutral-700'}`}>
              <I size={15} />{label}
            </button>
          ))}
        </div>
      </div>

      {tab === 'play' && <TimelapseMap />}
      {tab === 'list' && (<>

      {loading && (
        <div className="py-12 text-center text-neutral-400">
          <div className="mx-auto mb-3 grid h-12 w-12 place-items-center rounded-full bg-neutral-100 text-neutral-500 animate-pulse">
            <Clock size={24} />
          </div>
          <p className="text-sm font-medium">กำลังโหลดข้อมูลประวัติ…</p>
        </div>
      )}

      {error && (
        <div className="rounded-2xl border border-red-200 bg-red-50 p-4 text-sm font-semibold text-red-700">
          {error}
        </div>
      )}

      {data && data.length === 0 && (
        <div className="rounded-3xl border border-dashed border-neutral-300 bg-white p-12 text-center shadow-sm">
          <div className="mx-auto mb-3 grid h-14 w-14 place-items-center rounded-full bg-neutral-100 text-neutral-400">
            <History size={28} />
          </div>
          <h2 className="text-lg font-bold text-neutral-800">ยังไม่มีประวัติการเปลี่ยนแปลง</h2>
          <p className="mt-1 text-xs text-neutral-500">
            เมื่อมีการปรับเปลี่ยนสถานะแปลงหรือบันทึกกิจกรรม ประวัติจะแสดงที่นี่โดยอัตโนมัติ
          </p>
        </div>
      )}

      {/* Vertical Timeline Container */}
      <div className="relative pl-3 sm:pl-6 space-y-8">
        {byYear.map(([year, items]) => (
          <section key={year} className="relative">
            {/* Year Section Badge (ใช้สีเขียวมรกตองค์กร แทนสีดำ) */}
            <div className="sticky top-2 z-10 mb-4 inline-flex items-center gap-2 rounded-xl bg-emerald-700 px-4 py-1.5 shadow-sm text-white">
              <Calendar size={15} />
              <span className="text-sm font-bold tracking-wide">{year === 'ไม่ระบุปี' ? year : `ปี ${year}`}</span>
              <span className="ml-1 rounded-md bg-emerald-800/80 px-2 py-0.5 text-[11px] font-bold text-emerald-100">
                {items.length} รายการ
              </span>
            </div>

            {/* Timeline Vertical Spine Line */}
            <div className="absolute top-8 bottom-0 left-[1.125rem] sm:left-[1.875rem] w-0.5 bg-gradient-to-b from-emerald-200 via-neutral-300 to-neutral-200" />

            {/* Timeline Items */}
            <div className="space-y-4 pl-8 sm:pl-10">
              {items.map((h) => {
                const statusOldColor = STATUS_COLORS[h.old_status ?? ''] ?? '#64748b';
                const statusNewColor = STATUS_COLORS[h.new_status ?? ''] ?? '#10b981';

                return (
                  <div
                    key={h.history_id}
                    onClick={() => setSel(h)}
                    className="group relative cursor-pointer rounded-2xl border border-neutral-200 bg-white p-4 shadow-sm transition-all duration-200 hover:border-emerald-300 hover:shadow-md"
                  >
                    {/* Node Dot on Vertical Line */}
                    <div className="absolute -left-[1.625rem] sm:-left-[2.375rem] top-4 grid h-5 w-5 place-items-center rounded-full bg-white border-2 border-emerald-600 shadow-sm group-hover:scale-125 transition-transform">
                      <div className="h-2 w-2 rounded-full bg-emerald-600" />
                    </div>

                    {/* Top Info Row */}
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-neutral-100 pb-2 mb-2.5">
                      <div className="inline-flex items-center gap-1.5 font-bold text-sm text-neutral-800">
                        {(() => { const I = TYPE_ICON[h.change_type ?? ''] ?? ArrowLeftRight; return <I size={15} className="text-emerald-600" />; })()}
                        <span>{h.change_type || 'บันทึกการเปลี่ยนแปลง'}</span>
                      </div>
                      
                      {h.change_date && (
                        <div className="inline-flex items-center gap-1 text-xs font-medium text-neutral-500 bg-neutral-100 px-2.5 py-1 rounded-lg">
                          <Clock size={13} />
                          <span>{thDate(h.change_date)}</span>
                        </div>
                      )}
                    </div>

                    {/* Plot & Farmer Detail Row */}
                    <div className="flex flex-wrap items-center gap-3 text-xs text-neutral-600 mb-3">
                      {h.plot_name && (
                        <div className="inline-flex items-center gap-1 font-bold text-neutral-800 bg-neutral-100 px-2.5 py-1 rounded-md">
                          <MapPin size={13} className="text-emerald-600" />
                          <span>แปลง: {h.plot_name}</span>
                        </div>
                      )}
                      
                      {h.farmer_name && (
                        <div className="inline-flex items-center gap-1 font-medium text-neutral-600">
                          <User size={13} className="text-neutral-400" />
                          <span>เกษตรกร: <strong className="text-neutral-800">{h.farmer_name}</strong></span>
                        </div>
                      )}
                    </div>

                    {/* Status / Plant Type Change Badges */}
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      {/* Status Transition */}
                      {!h.old_status && h.new_status && (
                        <div className="inline-flex items-center gap-1.5 rounded-lg border border-neutral-200 bg-neutral-50 px-2.5 py-1 font-semibold">
                          <span className="text-neutral-500">สถานะเริ่มต้น:</span>
                          <span className="rounded px-1.5 py-0.5 text-[11px] font-bold" style={{ backgroundColor: statusNewColor, color: textOn(statusNewColor) }}>{h.new_status}</span>
                        </div>
                      )}
                      {h.old_status && h.new_status && h.old_status !== h.new_status && (
                        <div className="inline-flex items-center gap-1.5 rounded-lg border border-neutral-200 bg-neutral-50 px-2.5 py-1 font-semibold">
                          <span className="text-neutral-500">สถานะ:</span>
                          <span
                            className="rounded px-1.5 py-0.5 text-[11px] font-bold"
                            style={{ backgroundColor: statusOldColor, color: textOn(statusOldColor) }}
                          >
                            {h.old_status}
                          </span>
                          <ArrowRight size={12} className="text-neutral-400" />
                          <span
                            className="rounded px-1.5 py-0.5 text-[11px] font-bold"
                            style={{ backgroundColor: statusNewColor, color: textOn(statusNewColor) }}
                          >
                            {h.new_status}
                          </span>
                        </div>
                      )}

                      {/* Plant Transition */}
                      {h.old_plant_type && h.new_plant_type && h.old_plant_type !== h.new_plant_type && (
                        <div className="inline-flex items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1 text-amber-900 font-semibold">
                          <Sprout size={13} className="text-amber-600" />
                          <span>พืช:</span>
                          <span className="line-through opacity-70">{h.old_plant_type}</span>
                          <ArrowRight size={12} className="text-amber-500" />
                          <span className="font-bold text-amber-800">{h.new_plant_type}</span>
                        </div>
                      )}

                      {/* Ownership Transfer */}
                      {h.transfer_to_name && (
                        <div className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-rose-800 font-semibold">
                          <User size={13} className="text-rose-600" />
                          <span>โอนสิทธิ์สืบทอด → <strong>{h.transfer_to_name}</strong></span>
                        </div>
                      )}
                    </div>

                    {/* Description Note */}
                    {h.description && (
                      <div className="mt-2.5 pt-2 border-t border-neutral-100 flex items-start gap-1.5 text-xs text-neutral-500">
                        <FileText size={13} className="shrink-0 mt-0.5 text-neutral-400" />
                        <span className="italic">{h.description}</span>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        ))}
      </div>
      </>)}
      {sel && <HistoryDetailModal h={sel} onClose={() => setSel(null)} />}
    </main>
  );
}


