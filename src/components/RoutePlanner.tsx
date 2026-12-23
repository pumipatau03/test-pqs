import { useMemo, useState } from 'react';
import { X, Search, Route as RouteIcon, Warehouse, TreePine, Trash2, ExternalLink, Copy, LocateFixed } from 'lucide-react';
import { toast } from '@/lib/ui';
import type { Plot, Farmer, YardFull, BranchPin } from '@/lib/queries';
import { labelPoint, parseRing } from '@/lib/geo';
import { optimizeRoute, legKm, googleRouteLinks, type LL } from '@/lib/route';

// วางเส้นทางแวะหลายจุด แบบจุดแวะใน Google Maps (คุณตั้ม 8 ธ.ค. 69)
// ค้นหาลาน/แปลง → ติ๊กเลือก → จัดลำดับให้ระยะรวมสั้นที่สุด → เปิดนำทางใน Google Maps
export type RouteStop = { key: string; kind: 'yard' | 'plot'; name: string; sub: string; at: LL };
export type RouteDraw = { start: LL | null; stops: RouteStop[]; roundTrip: boolean } | null;

const MAX_STOPS = 40;
const norm = (s: string | null | undefined) => (s ?? '').toLowerCase().replace(/\s+/g, '');
const km = (n: number) => (n < 10 ? n.toFixed(1) : Math.round(n).toLocaleString());

export default function RoutePlanner({ yards, plots, farmers, branches, userLoc, onLocate, onRoute, onClose }: {
  yards: YardFull[]; plots: Plot[]; farmers: Farmer[]; branches: BranchPin[];
  userLoc: LL | null; onLocate: () => void; onRoute: (r: RouteDraw) => void; onClose: () => void;
}) {
  const [tab, setTab] = useState<'yard' | 'plot'>('yard');
  const [q, setQ] = useState('');
  const [sel, setSel] = useState<Map<string, RouteStop>>(new Map());
  const [startKey, setStartKey] = useState<string>('me');
  const [roundTrip, setRoundTrip] = useState(false);
  const [result, setResult] = useState<{ start: LL | null; ordered: RouteStop[]; km: number } | null>(null);

  const fname = useMemo(() => new Map(farmers.map((f) => [f.farmer_id, [f.full_name, f.nickname].filter(Boolean).join(' · ')])), [farmers]);
  const yardStops = useMemo<RouteStop[]>(() => yards
    .filter((y) => y.latitude != null && y.longitude != null && Number.isFinite(Number(y.latitude)) && Number.isFinite(Number(y.longitude)))
    .map((y) => ({
      key: `y:${y.yard_id}`, kind: 'yard' as const, name: y.yard_name ?? y.yard_id,
      sub: [y.owner_name, y.subdistrict, y.district, y.province].filter(Boolean).join(' · '),
      at: [Number(y.latitude), Number(y.longitude)] as LL,
    })), [yards]);
  const plotStops = useMemo<RouteStop[]>(() => plots.flatMap((p) => {
    const c = labelPoint(parseRing(p.geojson));
    if (!c || !Number.isFinite(c[0]) || !Number.isFinite(c[1])) return [];
    return [{
      key: `p:${p.plot_id}`, kind: 'plot' as const, name: p.plot_name ?? p.plot_id,
      sub: [p.farmer_id ? fname.get(p.farmer_id) : null, p.area_rai != null ? `${Number(p.area_rai).toLocaleString()} ไร่` : null, p.subdistrict, p.district].filter(Boolean).join(' · '),
      at: c as LL,
    }];
  }), [plots, fname]);

  const pool = tab === 'yard' ? yardStops : plotStops;
  const hits = useMemo(() => {
    const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) return pool;
    return pool.filter((s) => { const t = norm(`${s.name} ${s.sub}`); return words.every((w) => t.includes(w)); });
  }, [pool, q]);

  const startOpts = useMemo(() => [
    { key: 'me', label: 'ตำแหน่งปัจจุบันของฉัน', at: userLoc },
    ...branches.filter((b) => b.latitude != null && b.longitude != null).map((b) => ({ key: `b:${b.branch_id}`, label: `โรงงาน ${b.branch_name ?? b.branch_id}`, at: [Number(b.latitude), Number(b.longitude)] as LL })),
    { key: 'none', label: 'ไม่กำหนด (เริ่มที่จุดแรกของเส้นทาง)', at: null },
  ], [branches, userLoc]);

  function toggle(s: RouteStop) {
    setResult(null); onRoute(null);
    setSel((m) => {
      const n = new Map(m);
      if (n.has(s.key)) n.delete(s.key);
      else if (n.size >= MAX_STOPS) toast(`เลือกได้สูงสุด ${MAX_STOPS} จุด`, 'error');
      else n.set(s.key, s);
      return n;
    });
  }
  function addAll() {
    setResult(null); onRoute(null);
    setSel((m) => {
      const n = new Map(m);
      for (const s of hits) { if (n.size >= MAX_STOPS) { toast(`เลือกได้สูงสุด ${MAX_STOPS} จุด`, 'error'); break; } n.set(s.key, s); }
      return n;
    });
  }
  function clearAll() { setSel(new Map()); setResult(null); onRoute(null); }

  function plan() {
    const stops = [...sel.values()];
    if (stops.length < 2) { toast('เลือกอย่างน้อย 2 จุด', 'error'); return; }
    const so = startOpts.find((o) => o.key === startKey);
    if (startKey === 'me' && !userLoc) { toast('กำลังหาตำแหน่งของคุณ — กดจัดเส้นทางอีกครั้งเมื่อเห็นจุดสีส้มบนแผนที่', 'info'); onLocate(); return; }
    const start = so?.at ?? null;
    const { order, km: total } = optimizeRoute(start, stops.map((s) => s.at), roundTrip && !!start);
    const ordered = order.map((i) => stops[i]);
    setResult({ start, ordered, km: total });
    onRoute({ start, stops: ordered, roundTrip: roundTrip && !!start });
  }

  const legs = result ? legKm(result.start, result.ordered.map((s) => s.at), roundTrip && !!result.start) : [];
  const links = result ? googleRouteLinks(startKey === 'me' ? null : result.start, result.ordered.map((s) => s.at), roundTrip && !!result.start) : [];
  async function copyList() {
    if (!result) return;
    const lines = result.ordered.map((s, i) => `${i + 1}. ${s.name} (${s.at[0].toFixed(6)},${s.at[1].toFixed(6)})`);
    const text = [`เส้นทาง ${result.ordered.length} จุด · ประมาณ ${km(result.km)} กม. (ระยะเส้นตรง)`, ...lines, ...links.map((l) => l.href)].join('\n');
    try { await navigator.clipboard.writeText(text); toast('คัดลอกรายการเส้นทางแล้ว'); } catch { toast('คัดลอกไม่สำเร็จ', 'error'); }
  }

  return (
    <div className="absolute right-0 top-0 z-[1300] flex h-full w-full max-w-sm flex-col border-l border-neutral-200 bg-white shadow-xl">
      <div className="flex items-center gap-2 border-b border-neutral-100 px-4 py-3">
        <RouteIcon size={18} className="text-emerald-600" />
        <span className="font-bold">วางเส้นทาง (จุดแวะ)</span>
        <button onClick={() => { onRoute(null); onClose(); }} aria-label="ปิด" className="ml-auto text-neutral-400 hover:text-neutral-700"><X size={18} /></button>
      </div>

      <div className="flex-1 overflow-y-auto">
        {!result && (
          <div className="space-y-2 p-3">
            <div className="flex rounded-lg bg-neutral-100 p-1 text-sm">
              {([['yard', 'ลาน', Warehouse], ['plot', 'แปลง / ไร่', TreePine]] as const).map(([k, label, Icon]) => (
                <button key={k} onClick={() => setTab(k)} className={`flex flex-1 items-center justify-center gap-1 rounded-md py-1.5 ${tab === k ? 'bg-white font-semibold text-emerald-700 shadow-sm' : 'text-neutral-600'}`}>
                  <Icon size={14} /> {label}
                </button>
              ))}
            </div>
            <div className="relative">
              <Search size={15} className="absolute left-2.5 top-2.5 text-neutral-400" />
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={tab === 'yard' ? 'ชื่อลาน / เจ้าของ / ตำบล / อำเภอ' : 'ชื่อแปลง / เกษตรกร / ตำบล / อำเภอ'}
                className="w-full rounded-lg border border-neutral-300 py-2 pl-8 pr-2 text-sm outline-none focus:border-emerald-500" />
            </div>
            <div className="flex items-center justify-between text-xs text-neutral-500">
              <span>พบ {hits.length.toLocaleString()} จุด</span>
              <button onClick={addAll} disabled={!hits.length} className="font-semibold text-emerald-700 disabled:opacity-40">เลือกทั้งหมดที่ค้นเจอ</button>
            </div>
            <ul className="max-h-64 divide-y divide-neutral-100 overflow-y-auto rounded-lg border border-neutral-200">
              {hits.slice(0, 200).map((s) => (
                <li key={s.key}>
                  <label className="flex cursor-pointer items-start gap-2 px-2.5 py-2 hover:bg-neutral-50">
                    <input type="checkbox" checked={sel.has(s.key)} onChange={() => toggle(s)} className="mt-0.5 h-4 w-4 accent-emerald-600" />
                    <span className="min-w-0"><span className="block truncate text-sm text-neutral-800">{s.name}</span><span className="block truncate text-xs text-neutral-500">{s.sub || '—'}</span></span>
                  </label>
                </li>
              ))}
              {hits.length === 0 && <li className="px-3 py-4 text-center text-xs text-neutral-400">ไม่พบ{tab === 'yard' ? 'ลานที่มีหมุด' : 'แปลงที่มีขอบเขต'}ตามคำค้น</li>}
              {hits.length > 200 && <li className="px-3 py-2 text-center text-xs text-neutral-400">แสดง 200 จุดแรก — พิมพ์คำค้นให้แคบลง</li>}
            </ul>
          </div>
        )}

        <div className="space-y-2 border-t border-neutral-100 p-3">
          <div className="flex items-center justify-between text-sm">
            <span className="font-semibold text-neutral-800">จุดที่เลือก {sel.size} / {MAX_STOPS}</span>
            {sel.size > 0 && <button onClick={clearAll} className="inline-flex items-center gap-1 text-xs text-red-600"><Trash2 size={12} /> ล้าง</button>}
          </div>
          {!result && sel.size > 0 && (
            <div className="flex flex-wrap gap-1">
              {[...sel.values()].map((s) => (
                <button key={s.key} onClick={() => toggle(s)} title="เอาออก" className="inline-flex max-w-full items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-xs text-emerald-800">
                  {s.kind === 'yard' ? <Warehouse size={11} /> : <TreePine size={11} />}<span className="truncate">{s.name}</span><X size={11} />
                </button>
              ))}
            </div>
          )}
          <label className="block text-xs text-neutral-500">จุดเริ่มต้น
            <select value={startKey} onChange={(e) => { setStartKey(e.target.value); setResult(null); onRoute(null); }} className="mt-1 w-full rounded-lg border border-neutral-300 bg-white px-2 py-2 text-sm text-neutral-800">
              {startOpts.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}
            </select>
          </label>
          {startKey === 'me' && !userLoc && (
            <button onClick={onLocate} className="inline-flex items-center gap-1 text-xs font-semibold text-orange-600"><LocateFixed size={13} /> หาตำแหน่งของฉันก่อน</button>
          )}
          <label className="flex items-center gap-2 text-sm text-neutral-700">
            <input type="checkbox" checked={roundTrip} disabled={startKey === 'none'} onChange={(e) => { setRoundTrip(e.target.checked); setResult(null); onRoute(null); }} className="h-4 w-4 accent-emerald-600" />
            วนกลับจุดเริ่มต้น
          </label>
          {!result ? (
            <button onClick={plan} disabled={sel.size < 2} className="w-full rounded-xl bg-emerald-600 py-2.5 text-sm font-semibold text-white disabled:opacity-40">
              จัดลำดับเส้นทางที่สั้นที่สุด
            </button>
          ) : (
            <button onClick={() => { setResult(null); onRoute(null); }} className="w-full rounded-xl border border-neutral-300 py-2 text-sm text-neutral-700">แก้ไขจุดที่เลือก</button>
          )}
        </div>

        {result && (
          <div className="space-y-2 border-t border-neutral-100 p-3">
            <div className="rounded-xl bg-emerald-50 px-3 py-2 text-sm text-emerald-900">
              <b>{result.ordered.length} จุด</b> · ประมาณ <b>{km(result.km)} กม.</b>
              <div className="text-[11px] text-emerald-700">ระยะเส้นตรง ใช้จัดลำดับ · ระยะถนนจริงและเวลาดูใน Google Maps</div>
            </div>
            <ol className="space-y-1 text-sm">
              {result.start && <li className="flex items-center gap-2 text-neutral-500"><span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-orange-500 text-[11px] font-bold text-white">เริ่ม</span>{startOpts.find((o) => o.key === startKey)?.label}</li>}
              {result.ordered.map((s, i) => (
                <li key={s.key} className="flex items-start gap-2">
                  <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-emerald-600 text-[11px] font-bold text-white">{i + 1}</span>
                  <span className="min-w-0 flex-1"><span className="block truncate">{s.name}</span><span className="block truncate text-xs text-neutral-500">{s.sub}</span></span>
                  {legs[i] > 0 && <span className="shrink-0 text-xs text-neutral-500">+{km(legs[i])} กม.</span>}
                </li>
              ))}
              {roundTrip && result.start && <li className="flex items-center gap-2 text-neutral-500"><span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-orange-500 text-[11px] font-bold text-white">จบ</span>กลับจุดเริ่มต้น <span className="ml-auto text-xs">+{km(legs[legs.length - 1] ?? 0)} กม.</span></li>}
            </ol>
            <div className="space-y-1.5 pt-1">
              {links.map((l, i) => (
                <a key={i} href={l.href} target="_blank" rel="noopener noreferrer" className="flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 py-2.5 text-sm font-semibold text-white">
                  <ExternalLink size={15} /> เปิดใน Google Maps{links.length > 1 ? ` · ช่วงที่ ${i + 1} (จุด ${l.from}–${l.to})` : ''}
                </a>
              ))}
              {links.length > 1 && <p className="text-[11px] text-neutral-500">Google Maps รับได้ครั้งละ 10 จุด จึงแบ่งเป็นช่วง · จบช่วงแรกแล้วกดช่วงถัดไป</p>}
              <button onClick={copyList} className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-neutral-300 py-2 text-sm text-neutral-700"><Copy size={14} /> คัดลอกรายการเส้นทาง</button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
