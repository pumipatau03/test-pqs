import { useMemo, useState } from 'react';
import { X, Search } from 'lucide-react';
import type { FarmerWithStats } from '@/lib/queries';

export default function FarmerSidebar({
  farmers,
  selectedId,
  onSelect,
  onClose,
}: {
  farmers: FarmerWithStats[];
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  onClose: () => void;
}) {
  const [q, setQ] = useState('');
  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    const withPlots = farmers.filter((f) => f.plot_count > 0);
    if (!s) return withPlots;
    return withPlots.filter((f) => (f.full_name ?? '').toLowerCase().includes(s) || (f.phone ?? '').includes(s));
  }, [q, farmers]);

  return (
    <div className="absolute left-0 top-0 z-[1100] flex h-full w-72 max-w-[85vw] flex-col border-r border-neutral-200 bg-white shadow-lg">
      <div className="flex items-center gap-2 border-b border-neutral-100 p-3">
        <span className="font-bold">เกษตรกร ({list.length})</span>
        <button onClick={onClose} className="ml-auto text-neutral-400 hover:text-neutral-700"><X size={18} /></button>
      </div>
      <div className="border-b border-neutral-100 p-2">
        <div className="relative">
          <Search size={15} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-neutral-400" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="ค้นหา…"
            className="w-full rounded-lg border border-neutral-200 py-1.5 pl-8 pr-2 text-sm outline-none focus:border-emerald-500" />
        </div>
      </div>
      <div className="flex-1 overflow-y-auto">
        {list.map((f) => {
          const active = f.farmer_id === selectedId;
          return (
            <button key={f.farmer_id} onClick={() => onSelect(active ? null : f.farmer_id)}
              className={`flex w-full items-center gap-2 border-b border-neutral-50 px-3 py-2 text-left ${active ? 'bg-emerald-50' : 'hover:bg-neutral-50'}`}>
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-bold">{f.full_name ?? f.farmer_id}</div>
                <div className="truncate text-xs text-neutral-400">
                  {[f.phone, `${f.plot_count} แปลง`, `${f.area_rai.toFixed(1)} ไร่`].filter(Boolean).join(' | ')}
                </div>
              </div>
              <span className="shrink-0 rounded-full bg-emerald-600 px-2 py-0.5 text-xs font-medium text-white">{f.plot_count}</span>
            </button>
          );
        })}
        {list.length === 0 && <div className="p-4 text-center text-sm text-neutral-400">ไม่พบ</div>}
      </div>
    </div>
  );
}
