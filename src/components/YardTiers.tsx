import { useState } from 'react';
import { Trophy, X, AlertTriangle } from 'lucide-react';
import { useAsync } from '@/lib/useAsync';
import { getYardTiers } from '@/lib/queries';
import { backdropClick } from '@/lib/ui';
import { YARD_TIER_CLASS } from '@/lib/colors';

const TIER_COLOR = YARD_TIER_CLASS;

export default function YardTiers({ onClose }: { onClose: () => void }) {
  const { data, error, loading } = useAsync(getYardTiers);
  const [open, setOpen] = useState<string | null>(null);

  return (
    <div className="fixed inset-0 z-[1400] grid place-items-center bg-black/40 p-4" onClick={backdropClick(onClose)}>
      <div className="flex max-h-[90vh] w-full max-w-2xl flex-col rounded-2xl bg-white" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center border-b border-neutral-100 p-4">
          <h2 className="inline-flex items-center gap-2 text-lg font-bold"><Trophy size={18} className="text-amber-500" /> จัดอันดับลาน (คะแนน 100)</h2>
          <button onClick={onClose} className="ml-auto text-neutral-400 hover:text-neutral-700"><X size={18} /></button>
        </div>

        <div className="overflow-y-auto p-4">
          {loading && <p className="text-neutral-400">กำลังคำนวณ…</p>}
          {error && <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</div>}
          {data && data.length === 0 && <p className="text-neutral-400">ยังไม่มีข้อมูลใบชั่งพอคำนวณ</p>}

          <div className="space-y-2">
            {(data ?? []).slice(0, 100).map((r, i) => (
              <div key={r.name} className="rounded-xl border border-neutral-200">
                <button onClick={() => setOpen(open === r.name ? null : r.name)} className="flex w-full items-center gap-3 p-3 text-left">
                  <span className="w-6 text-center text-sm text-neutral-400">{i + 1}</span>
                  <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-lg text-sm font-bold text-white ${TIER_COLOR[r.tier]}`}>{r.tier}</span>
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-medium">{r.name}</div>
                    <div className="text-xs text-neutral-400">
                      {r.tons.toFixed(1)} ตัน · {r.monthsActive}/12 เดือน · แป้ง {r.starch.toFixed(1)}%
                      {r.capReason && (
                        <span className="ml-1 inline-flex items-center gap-0.5 text-amber-600">
                          · <AlertTriangle size={11} /> {r.capReason}
                        </span>
                      )}
                    </div>
                  </div>
                  <span className="text-lg font-bold text-neutral-700">{r.score}</span>
                </button>
                {open === r.name && (
                  <div className="border-t border-neutral-100 p-3">
                    <div className="flex flex-wrap gap-2 text-xs">
                      {r.breakdown.map((b) => (
                        <span key={b.k} className="rounded bg-neutral-100 px-2 py-1">
                          {b.k}: <b>{b.v}</b>
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
          <p className="mt-3 text-xs text-neutral-400">
            ปริมาณ30 · ต่อเนื่อง20 · แป้ง20 · เครือข่าย15 · เติบโต10 · ระยะทาง5 · เพดาน: นอกเครือ84 · ไม่ส่ง&gt;180วัน 39
          </p>
        </div>
      </div>
    </div>
  );
}
