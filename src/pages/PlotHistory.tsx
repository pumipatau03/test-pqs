import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft, MapPin, Sprout, ClipboardList, Paperclip, ArrowLeftRight, Pencil, Cpu, Clock, User, Map as MapIcon,
} from 'lucide-react';
import { useAsync } from '@/lib/useAsync';
import {
  getPlotTimeline, getPlotHeader, daysSince, thDate, STALE_DAYS, PERMANENT_STATUS, AUDIT_START,
  type PlotEvent, type PlotEventKind,
} from '@/lib/queries';
import { plotColor } from '@/lib/colors';

// ประวัติแปลง: ทุกอย่างที่เกิดกับแปลงหนึ่ง — ใครเพิ่ม/ใครแก้/เพิ่มกิจกรรม วันไหน ปีไหน เวลาไหน
// รวมจาก รอบปลูก · กิจกรรม · ไฟล์แนบ · การโอน/เปลี่ยนแปลง · บันทึกการแก้ไขรายช่อง (เริ่ม 17 พ.ย. 2569)

const KIND: Record<PlotEventKind, { label: string; Icon: typeof Sprout; dot: string; chip: string }> = {
  plot: { label: 'แก้ไขแปลง', Icon: Pencil, dot: 'bg-sky-500', chip: 'bg-sky-50 text-sky-700 border-sky-200' },
  cycle: { label: 'รอบปลูก', Icon: Sprout, dot: 'bg-emerald-500', chip: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  activity: { label: 'กิจกรรม', Icon: ClipboardList, dot: 'bg-amber-500', chip: 'bg-amber-50 text-amber-700 border-amber-200' },
  file: { label: 'ไฟล์แนบ', Icon: Paperclip, dot: 'bg-violet-500', chip: 'bg-violet-50 text-violet-700 border-violet-200' },
  change: { label: 'โอน/เปลี่ยนแปลง', Icon: ArrowLeftRight, dot: 'bg-rose-500', chip: 'bg-rose-50 text-rose-700 border-rose-200' },
  system: { label: 'ระบบ', Icon: Cpu, dot: 'bg-neutral-400', chip: 'bg-neutral-50 text-neutral-600 border-neutral-200' },
};
const ORDER: PlotEventKind[] = ['cycle', 'activity', 'plot', 'change', 'file', 'system'];

function timeOf(iso: string): string {
  const d = new Date(iso);
  return Number.isFinite(d.getTime()) ? d.toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit', hour12: false }) : '';
}
// วันที่ตามเวลาไทย (ไม่ใช่ UTC) — กดบันทึกตี 1 จะได้ไม่ตกไปวันก่อน
function localDay(iso: string): string {
  if (iso.length <= 10) return iso;
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return iso.slice(0, 10);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
function beYear(iso: string): string {
  return String(Number(localDay(iso).slice(0, 4)) + 543);
}

export default function PlotHistory() {
  const { id = '' } = useParams();
  const nav = useNavigate();
  const { data, error, loading } = useAsync(() => Promise.all([getPlotTimeline(id), getPlotHeader(id)]), [id]);
  const [year, setYear] = useState('');
  const [kinds, setKinds] = useState<Set<PlotEventKind>>(new Set());
  const [showSystem, setShowSystem] = useState(false);

  const tl = data?.[0];
  const head = data?.[1];
  const who = (w: string | null) => (w ? tl?.users.get(w.toLowerCase()) ?? w : 'ไม่ระบุ');

  const all = useMemo(() => (tl?.events ?? []).filter((e) => showSystem || e.kind !== 'system'), [tl, showSystem]);
  const years = useMemo(() => [...new Set(all.map((e) => beYear(e.at)))].sort((a, b) => b.localeCompare(a)), [all]);
  const counts = useMemo(() => {
    const c = new Map<PlotEventKind, number>();
    all.forEach((e) => c.set(e.kind, (c.get(e.kind) ?? 0) + 1));
    return c;
  }, [all]);
  const shown = useMemo(
    () => all.filter((e) => (!year || beYear(e.at) === year) && (kinds.size === 0 || kinds.has(e.kind))),
    [all, year, kinds]
  );
  // จัดกลุ่ม ปี → วัน
  const grouped = useMemo(() => {
    const byYear = new Map<string, Map<string, PlotEvent[]>>();
    shown.forEach((e) => {
      const y = beYear(e.at);
      const d = localDay(e.at);
      const ym = byYear.get(y) ?? new Map<string, PlotEvent[]>();
      const arr = ym.get(d) ?? [];
      arr.push(e);
      ym.set(d, arr);
      byYear.set(y, ym);
    });
    return [...byYear.entries()];
  }, [shown]);

  const days = daysSince(tl?.lastMovedAt);
  const stale = head && !PERMANENT_STATUS.includes(head.plot_status ?? '') && (days === null || days >= STALE_DAYS);
  const toggleKind = (k: PlotEventKind) => setKinds((s) => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n; });

  return (
    <main className="mx-auto max-w-4xl px-4 pb-10 pt-3 sm:px-6">
      <div className="mb-3 flex items-center gap-2">
        <button onClick={() => (window.history.length > 1 ? nav(-1) : nav('/map'))} className="inline-flex items-center gap-1 rounded-lg border border-neutral-200 bg-white px-3 py-1.5 text-sm text-neutral-600 hover:bg-neutral-50">
          <ArrowLeft size={15} /> กลับ
        </button>
        <Link to={`/map?q=${encodeURIComponent(head?.plot_name || id)}`} className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-sm font-medium text-emerald-700">
          <MapIcon size={15} /> ดูบนแผนที่
        </Link>
      </div>

      {loading && <div className="py-10 text-center text-neutral-400">กำลังโหลด…</div>}
      {error && <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">{error}</div>}
      {!loading && !error && !head && <div className="py-10 text-center text-neutral-500">ไม่พบแปลง {id}</div>}

      {head && tl && (
        <>
          {/* หัวแปลง */}
          <div className="mb-3 overflow-hidden rounded-2xl border border-neutral-200 bg-white shadow-sm">
            <div className="flex flex-wrap items-start gap-3 p-4">
              <span className="mt-1 h-4 w-4 shrink-0 rounded" style={{ background: plotColor(head) }} />
              <div className="min-w-0 flex-1">
                <h1 className="text-lg font-bold text-neutral-900">ประวัติแปลง {head.plot_name ?? head.plot_id}</h1>
                <div className="mt-0.5 flex flex-wrap gap-x-3 gap-y-0.5 text-sm text-neutral-500">
                  <span>{head.plot_id}</span>
                  <span className="inline-flex items-center gap-1"><User size={13} />{head.farmer_name ?? 'ยังไม่ทราบเจ้าของ'}</span>
                  {head.area_rai != null && <span>{Number(head.area_rai).toFixed(2)} ไร่</span>}
                  <span>{head.plot_status === 'ปลูก' && head.plant_type ? `ปลูก${head.plant_type}` : head.plot_status ?? 'ว่าง'}</span>
                  {(head.subdistrict || head.district) && <span className="inline-flex items-center gap-1"><MapPin size={13} />{[head.subdistrict, head.district, head.province].filter(Boolean).join(' ')}</span>}
                </div>
              </div>
            </div>
            <div className="grid grid-cols-2 border-t border-neutral-100 text-center sm:grid-cols-4">
              <div className={`p-3 ${stale ? 'bg-amber-50/70' : ''}`}>
                <div className={`text-xs ${stale ? 'text-amber-800' : 'text-neutral-500'}`}>อัปเดตล่าสุด</div>
                <div className={`text-base font-bold ${stale ? 'text-amber-800' : 'text-emerald-700'}`}>
                  {days === null ? 'ไม่มีบันทึก' : days === 0 ? 'วันนี้' : `${days.toLocaleString()} วันก่อน`}
                </div>
                {tl.lastMovedAt && <div className="text-[11px] text-neutral-400">{thDate(localDay(tl.lastMovedAt))}</div>}
              </div>
              <div className="p-3"><div className="text-xs text-neutral-500">รอบปลูก</div><div className="text-base font-bold">{(tl.events.filter((e) => e.key.startsWith('c-')).length).toLocaleString()}</div></div>
              <div className="p-3"><div className="text-xs text-neutral-500">กิจกรรม</div><div className="text-base font-bold">{(counts.get('activity') ?? 0).toLocaleString()}</div></div>
              <div className="p-3"><div className="text-xs text-neutral-500">แก้ไข/โอน</div><div className="text-base font-bold">{((counts.get('plot') ?? 0) + (counts.get('change') ?? 0)).toLocaleString()}</div></div>
            </div>
            {stale && (
              <div className="flex items-center gap-2 border-t border-amber-200 bg-amber-50/70 px-4 py-2.5 text-sm text-amber-900">
                <Clock size={16} className="shrink-0 text-amber-600" />
                <span>
                  {days === null
                    ? <><b>ยังไม่เคยอัปเดตแปลงนี้</b> · ควรลงพื้นที่ตรวจแปลง แล้วบันทึกกิจกรรมหรือรอบปลูก</>
                    : <><b>ไม่ได้อัปเดตเกิน {STALE_DAYS} วัน</b> · ควรลงพื้นที่ตรวจแปลง แล้วบันทึกกิจกรรมหรือรอบปลูก</>}
                </span>
              </div>
            )}
          </div>

          {/* ตัวกรอง */}
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <select value={year} onChange={(e) => setYear(e.target.value)} className="rounded-full border border-neutral-200 bg-white py-1.5 pl-3 pr-7 text-sm text-neutral-700">
              <option value="">ทุกปี</option>
              {years.map((y) => <option key={y} value={y}>ปี {y}</option>)}
            </select>
            {ORDER.filter((k) => k !== 'system' && (counts.get(k) ?? 0) > 0).map((k) => {
              const on = kinds.has(k);
              const K = KIND[k];
              return (
                <button key={k} onClick={() => toggleKind(k)} className={`inline-flex items-center gap-1 rounded-full border px-3 py-1 text-xs font-medium ${on ? K.chip : 'border-neutral-200 bg-white text-neutral-600'}`}>
                  <K.Icon size={12} /> {K.label} <span className="text-neutral-400">{counts.get(k)}</span>
                </button>
              );
            })}
            <label className="ml-auto inline-flex items-center gap-1.5 text-xs text-neutral-500">
              <input type="checkbox" checked={showSystem} onChange={(e) => setShowSystem(e.target.checked)} /> แสดงรายการจากระบบ
            </label>
          </div>

          {/* ไทม์ไลน์ */}
          {grouped.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-neutral-300 bg-white py-10 text-center text-sm text-neutral-400">ไม่มีรายการ</div>
          ) : (
            grouped.map(([y, byDay]) => (
              <section key={y} className="mb-4">
                <h2 className="sticky top-0 z-10 mb-2 bg-neutral-50/95 py-1 text-sm font-bold text-neutral-700 backdrop-blur">ปี {y}</h2>
                <div className="space-y-3">
                  {[...byDay.entries()].map(([d, items]) => (
                    <div key={d} className="rounded-2xl border border-neutral-200 bg-white">
                      <div className="border-b border-neutral-100 px-4 py-2 text-xs font-semibold text-neutral-500">{thDate(d)}</div>
                      <ol className="divide-y divide-neutral-100">
                        {items.map((e) => {
                          const K = KIND[e.kind];
                          return (
                            <li key={e.key} className="flex gap-3 px-4 py-2.5">
                              <div className="w-11 shrink-0 pt-0.5 text-right text-xs tabular-nums text-neutral-400">{e.hasTime ? timeOf(e.at) : '–'}</div>
                              <span className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${K.dot}`} />
                              <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-center gap-x-2 text-sm font-semibold text-neutral-800">
                                  {e.title}
                                  <span className={`rounded-full border px-1.5 py-px text-[10px] font-medium ${K.chip}`}>{K.label}</span>
                                </div>
                                {e.lines.filter(Boolean).map((l, i) => <div key={i} className="break-words text-sm text-neutral-600">{l}</div>)}
                                <div className="mt-0.5 flex flex-wrap items-center gap-x-3 text-xs text-neutral-400">
                                  <span className="inline-flex items-center gap-1"><User size={11} />{who(e.who)}</span>
                                  {e.recordedAt && localDay(e.recordedAt) !== localDay(e.at) && (
                                    <span className="inline-flex items-center gap-1"><Clock size={11} />บันทึกเมื่อ {thDate(localDay(e.recordedAt))} {e.recordedAt.length > 10 ? timeOf(e.recordedAt) : ''}</span>
                                  )}
                                  {e.recordedAt && localDay(e.recordedAt) === localDay(e.at) && !e.hasTime && e.recordedAt.length > 10 && (
                                    <span className="inline-flex items-center gap-1"><Clock size={11} />บันทึก {timeOf(e.recordedAt)}</span>
                                  )}
                                </div>
                              </div>
                            </li>
                          );
                        })}
                      </ol>
                    </div>
                  ))}
                </div>
              </section>
            ))
          )}
          <p className="mt-4 text-center text-xs text-neutral-400">
            บันทึกการแก้ไขรายช่อง (ค่าเดิม → ค่าใหม่) เริ่มเก็บตั้งแต่ {thDate(AUDIT_START)} · ก่อนหน้านั้นมีเฉพาะผู้บันทึกและวันที่
          </p>
        </>
      )}
    </main>
  );
}
