// ประวัติแบบภาพเคลื่อนไหวตามเวลา (คุณเบนส์ 23 พ.ย. 2569 · ปรับรอบ 2 ให้ใช้ง่าย)
// - แปลงเป็น "จุด" ตอนซูมออก (มองเห็นทุกระดับ) · ซูมเข้าใกล้ = รูปแปลงจริง
// - แถบเดือนเป็นกราฟแท่ง: สูง = มีการเปลี่ยนเยอะ · กดเดือนไหนก็ไปเดือนนั้น
// - เปิดมาเจอเดือนล่าสุดที่มีการเปลี่ยนแปลง · สรุปเดือนนี้ตามประเภท · กดรายการ → ซูมไปแปลง
// สถานะ ณ เดือนใด = ไล่ plot_history ตามวันที่ (สถานะเดิมของเหตุการณ์แรก = สถานะตั้งต้น)
//   เหตุการณ์แรกเป็น "เปิดแปลง…" (ไม่มีสถานะเดิม) = ยังไม่มีแปลงก่อนวันนั้น → ไม่วาด · ไม่มีประวัติ = สถานะปัจจุบันตลอด
import { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import { MapContainer, TileLayer, useMap, useMapEvents } from 'react-leaflet';
import { Play, Pause, ChevronLeft, ChevronRight, Satellite, Map as MapIcon, Sprout, CircleOff, PlusSquare, Split, ArrowLeftRight, Maximize, type LucideIcon } from 'lucide-react';
import { useAsync } from '@/lib/useAsync';
import { getPlots, getTimeline } from '@/lib/queries';
import { parseRing } from '@/lib/geo';

type Ev = { date: string; month: string; type: string; old: string | null; neu: string | null; plotId: string; plotName: string };
const TH_M = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
const monthKey = (d: string) => d.slice(0, 7);
const yy = (y: number) => String((y + 543) % 100).padStart(2, '0');
const monthLabel = (k: string) => { const [y, m] = k.split('-').map(Number); return `${TH_M[m - 1]} ${yy(y)}`; };
const ICON: Record<string, LucideIcon> = { 'เปิดรอบปลูก': Sprout, 'ปรับเป็นแปลงว่าง': CircleOff, 'เปิดแปลงหลักใหม่': PlusSquare, 'เปิดแปลงรองใหม่': Split, 'เปลี่ยนพืช': Sprout };
// สีเฉพาะหน้านี้: ต้องเห็นชัดบนภาพดาวเทียม (สี "ว่าง" ของหน้าตั้งค่าเป็นสีอ่อน กลืนกับพื้น)
const PAL: Record<string, string> = { 'ปลูก': '#16a34a', 'ว่าง': '#f59e0b', 'บ่อน้ำ': '#0ea5e9', 'ที่อยู่อาศัย': '#8b5cf6' };
const color = (s: string | null | undefined) => PAL[s ?? 'ว่าง'] ?? '#a3a3a3';
const STEP_MS = 1200;
const DOT_MAX_ZOOM = 14; // ซูมน้อยกว่านี้ = แสดงเป็นจุด

function PlotLayer({ rings, statusOf, flash, focus, fitKey }: {
  rings: Map<string, [number, number][]>;
  statusOf: Map<string, string | null | undefined>;
  flash: Set<string>;
  focus: string | null;
  fitKey: number;
}) {
  const map = useMap();
  const polys = useRef(new Map<string, L.Polygon>());
  const dots = useRef(new Map<string, L.CircleMarker>());
  const group = useRef<L.LayerGroup | null>(null);
  const [zoom, setZoom] = useState(map.getZoom());
  useMapEvents({ zoomend: () => setZoom(map.getZoom()) });

  useEffect(() => {
    const ro = new ResizeObserver(() => map.invalidateSize());
    ro.observe(map.getContainer());
    return () => ro.disconnect();
  }, [map]);

  useEffect(() => {
    const renderer = L.canvas({ padding: 0.3 });
    const g = L.layerGroup().addTo(map);
    rings.forEach((ring, id) => {
      polys.current.set(id, L.polygon(ring, { renderer, weight: 1 }));
      const c = ring.reduce((a, p) => [a[0] + p[0] / ring.length, a[1] + p[1] / ring.length], [0, 0]);
      dots.current.set(id, L.circleMarker(c as [number, number], { renderer, radius: 5, weight: 1.5, color: '#1f2937', fillOpacity: 1 }));
    });
    group.current = g;
    return () => { map.removeLayer(g); polys.current.clear(); dots.current.clear(); group.current = null; };
  }, [map, rings]);

  // ซูมให้เห็นแปลงทั้งหมด (ตอนเปิด + กดปุ่มดูทั้งหมด)
  useEffect(() => {
    if (!rings.size) return;
    const b = L.latLngBounds([...rings.values()].flat());
    if (b.isValid()) { map.invalidateSize(); map.fitBounds(b, { padding: [30, 30], maxZoom: 15 }); }
  }, [fitKey, rings, map]);

  useEffect(() => {
    const g = group.current;
    if (!g) return;
    const asDot = zoom < DOT_MAX_ZOOM;
    rings.forEach((_, id) => {
      const pg = polys.current.get(id)!, dt = dots.current.get(id)!;
      const s = statusOf.get(id);
      const show = s !== undefined;
      const hot = flash.has(id);
      const shape = asDot ? dt : pg, other = asDot ? pg : dt;
      if (g.hasLayer(other)) g.removeLayer(other);
      if (!show) { if (g.hasLayer(shape)) g.removeLayer(shape); return; }
      if (!g.hasLayer(shape)) g.addLayer(shape);
      if (asDot) dt.setStyle({ fillColor: color(s), radius: hot ? 9 : 5, color: hot ? '#ffffff' : '#1f2937', weight: hot ? 3 : 1.5 });
      else pg.setStyle({ fillColor: color(s), fillOpacity: hot ? 0.9 : 0.7, color: hot ? '#ffffff' : 'rgba(255,255,255,.7)', weight: hot ? 4 : 1 });
      if (hot) shape.bringToFront();
    });
  }, [statusOf, flash, rings, zoom]);

  useEffect(() => {
    const pg = focus ? polys.current.get(focus) : null;
    if (pg) map.flyToBounds(pg.getBounds(), { maxZoom: 17, padding: [80, 80], duration: 0.8 });
  }, [focus, map]);
  return null;
}

export default function TimelapseMap() {
  const plotsS = useAsync(getPlots);
  const histS = useAsync(getTimeline);
  const [satellite, setSatellite] = useState(true);
  const [idx, setIdx] = useState(-1);
  const [playing, setPlaying] = useState(false);
  const [focus, setFocus] = useState<string | null>(null);
  const [fitKey, setFitKey] = useState(0);
  const barRef = useRef<HTMLDivElement>(null);

  const rings = useMemo(() => {
    const m = new Map<string, [number, number][]>();
    (plotsS.data ?? []).forEach((p) => { const r = parseRing(p.geojson); if (r.length >= 3) m.set(p.plot_id, r as [number, number][]); });
    return m;
  }, [plotsS.data]);
  const area = useMemo(() => new Map((plotsS.data ?? []).map((p) => [p.plot_id, Number(p.area_rai) || 0])), [plotsS.data]);

  const { events, months, start, perMonth } = useMemo(() => {
    const ev: Ev[] = (histS.data ?? [])
      .filter((h) => h.plot_id && h.change_date)
      .map((h) => ({ date: h.change_date as string, month: monthKey(h.change_date as string), type: h.change_type ?? 'เปลี่ยนแปลง', old: h.old_status, neu: h.new_status, plotId: h.plot_id as string, plotName: h.plot_name }))
      .sort((a, b) => (a.date < b.date ? -1 : 1));
    const ms: string[] = [];
    if (ev[0]) {
      const now = new Date();
      const endKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
      let [y, m] = ev[0].month.split('-').map(Number);
      for (let guard = 0; guard < 240; guard++) {
        const k = `${y}-${String(m).padStart(2, '0')}`;
        ms.push(k);
        if (k >= endKey) break;
        m++; if (m > 12) { m = 1; y++; }
      }
    }
    const st = new Map<string, string | null | undefined>();
    (plotsS.data ?? []).forEach((p) => st.set(p.plot_id, p.plot_status));
    const seen = new Set<string>();
    ev.forEach((e) => {
      if (seen.has(e.plotId)) return;
      seen.add(e.plotId);
      st.set(e.plotId, e.old == null && /เปิดแปลง/.test(e.type) ? undefined : (e.old ?? e.neu));
    });
    const pm = new Map<string, number>();
    ev.forEach((e) => pm.set(e.month, (pm.get(e.month) ?? 0) + 1));
    return { events: ev, months: ms, start: st, perMonth: pm };
  }, [histS.data, plotsS.data]);

  // เปิดมา = เดือนล่าสุดที่มีการเปลี่ยนแปลง
  useEffect(() => {
    if (!months.length || idx >= 0) return;
    let last = months.length - 1;
    while (last > 0 && !perMonth.get(months[last])) last--;
    setIdx(last);
  }, [months, perMonth, idx]);

  const i = Math.max(0, Math.min(idx, months.length - 1));
  const cur = months[i] ?? '';
  const { statusOf, monthEvents, flash } = useMemo(() => {
    const s = new Map(start);
    const me: Ev[] = [];
    for (const e of events) {
      if (e.month > cur) break;
      if (e.neu != null) s.set(e.plotId, e.neu);
      if (e.month === cur) me.push(e);
    }
    return { statusOf: s, monthEvents: me.reverse(), flash: new Set(me.map((e) => e.plotId)) };
  }, [events, start, cur]);

  const kpi = useMemo(() => {
    let plant = 0, empty = 0;
    statusOf.forEach((s, id) => { if (s === undefined) return; if (s === 'ปลูก') plant += area.get(id) ?? 0; else if (s === 'ว่าง') empty += area.get(id) ?? 0; });
    return { plant: Math.round(plant), empty: Math.round(empty) };
  }, [statusOf, area]);
  const byType = useMemo(() => {
    const m = new Map<string, number>();
    monthEvents.forEach((e) => m.set(e.type, (m.get(e.type) ?? 0) + 1));
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [monthEvents]);

  useEffect(() => {
    if (!playing) return;
    if (i >= months.length - 1) { setPlaying(false); return; }
    const t = window.setTimeout(() => setIdx(i + 1), STEP_MS);
    return () => window.clearTimeout(t);
  }, [playing, i, months.length]);
  // เดือนที่เลือกอยู่ในจอของแถบเดือนเสมอ
  useEffect(() => { barRef.current?.querySelector(`[data-m="${cur}"]`)?.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' }); }, [cur]);

  const maxCount = Math.max(1, ...perMonth.values());
  const loading = plotsS.loading || histS.loading;
  const err = plotsS.error || histS.error;
  const go = (n: number) => { setPlaying(false); setIdx(Math.max(0, Math.min(months.length - 1, n))); };

  return (
    <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_320px]">
      <div className="min-w-0">
        <div className="relative h-[52vh] min-h-[320px] overflow-hidden rounded-2xl border border-neutral-200 bg-neutral-800">
          <MapContainer center={[16.6, 104.4]} zoom={9} className="h-full w-full" zoomControl={false} preferCanvas>
            <TileLayer key={satellite ? 'sat' : 'street'} url={`https://mt1.google.com/vt/lyrs=${satellite ? 'y' : 'm'}&x={x}&y={y}&z={z}`} maxZoom={22} attribution="Google Maps" />
            <PlotLayer rings={rings} statusOf={statusOf} flash={flash} focus={focus} fitKey={fitKey} />
          </MapContainer>
          <div className="pointer-events-none absolute left-3 top-3 z-[500] rounded-xl bg-black/60 px-3 py-1.5 text-2xl font-bold text-white">{cur ? monthLabel(cur) : '—'}</div>
          <div className="absolute right-3 top-3 z-[500] flex flex-col overflow-hidden rounded-xl bg-white shadow">
            <button onClick={() => setSatellite((v) => !v)} className="flex h-12 w-12 flex-col items-center justify-center gap-0.5 text-neutral-700 hover:bg-neutral-50">
              {satellite ? <MapIcon size={18} /> : <Satellite size={18} />}<span className="text-[9px] font-medium leading-none">{satellite ? 'ถนน' : 'ดาวเทียม'}</span>
            </button>
            <button onClick={() => { setFocus(null); setFitKey((k) => k + 1); }} className="flex h-12 w-12 flex-col items-center justify-center gap-0.5 border-t border-neutral-100 text-neutral-700 hover:bg-neutral-50">
              <Maximize size={18} /><span className="text-[9px] font-medium leading-none">ดูทั้งหมด</span>
            </button>
          </div>
          <div className="absolute bottom-3 left-3 z-[500] flex flex-wrap gap-2 rounded-xl bg-white/95 px-3 py-1.5 text-xs text-neutral-700 shadow">
            {Object.entries(PAL).map(([k, c]) => <span key={k} className="inline-flex items-center gap-1.5"><span className="h-3 w-3 rounded-full border border-neutral-700" style={{ background: c }} />{k}</span>)}
            <span className="inline-flex items-center gap-1.5 text-neutral-500"><span className="h-3.5 w-3.5 rounded-full border-2 border-white bg-neutral-400 shadow" />ใหญ่ขอบขาว = เปลี่ยนเดือนนี้</span>
          </div>
          {(loading || err) && <div className="absolute inset-0 z-[600] grid place-items-center bg-black/40 text-sm text-white">{err ? `โหลดไม่สำเร็จ: ${err}` : 'กำลังโหลดแปลงและประวัติ…'}</div>}
        </div>

        {/* แถบเดือน: กราฟแท่ง (จำนวนการเปลี่ยนแปลง) — กดเดือนไหนก็ได้ */}
        <div className="mt-3 flex items-end gap-2">
          <button onClick={() => { if (!playing && i >= months.length - 1) setIdx(0); setPlaying((p) => !p); }} aria-label={playing ? 'หยุด' : 'เล่น'}
            className="mb-5 grid h-12 w-12 shrink-0 place-items-center rounded-full bg-emerald-600 text-white shadow hover:bg-emerald-700">
            {playing ? <Pause size={20} /> : <Play size={20} className="ml-0.5" />}
          </button>
          <button onClick={() => go(i - 1)} aria-label="เดือนก่อน" className="mb-7 grid h-8 w-8 shrink-0 place-items-center rounded-full border border-neutral-200 bg-white text-neutral-600 hover:bg-neutral-50"><ChevronLeft size={16} /></button>
          <div ref={barRef} className="flex min-w-0 flex-1 items-end gap-1 overflow-x-auto pb-1">
            {months.map((m, k) => {
              const n = perMonth.get(m) ?? 0;
              const on = k === i;
              return (
                <button key={m} data-m={m} onClick={() => go(k)} title={`${monthLabel(m)} · ${n} รายการ`} className="group flex min-w-[42px] flex-1 flex-col items-center gap-1">
                  <span className={`text-[10px] font-semibold ${on ? 'text-emerald-700' : 'text-neutral-400'}`}>{n || ''}</span>
                  <span className="flex h-12 w-full items-end justify-center">
                    <span className={`w-full max-w-[28px] rounded-t-md transition ${on ? 'bg-emerald-600' : n ? 'bg-emerald-200 group-hover:bg-emerald-300' : 'bg-neutral-200'}`} style={{ height: `${n ? 15 + (n / maxCount) * 85 : 8}%` }} />
                  </span>
                  <span className={`whitespace-nowrap rounded-md px-1 text-[11px] ${on ? 'bg-emerald-600 font-bold text-white' : 'text-neutral-500'}`}>{monthLabel(m)}</span>
                </button>
              );
            })}
          </div>
          <button onClick={() => go(i + 1)} aria-label="เดือนถัดไป" className="mb-7 grid h-8 w-8 shrink-0 place-items-center rounded-full border border-neutral-200 bg-white text-neutral-600 hover:bg-neutral-50"><ChevronRight size={16} /></button>
        </div>

        <div className="mt-2 grid grid-cols-3 gap-2">
          {([['ไร่ที่ปลูก ณ เดือนนี้', kpi.plant.toLocaleString(), 'text-emerald-700'], ['ไร่ที่ว่าง ณ เดือนนี้', kpi.empty.toLocaleString(), 'text-amber-600'], ['แปลงที่เปลี่ยนเดือนนี้', monthEvents.length.toLocaleString(), 'text-neutral-800']] as const).map(([l, v, c]) => (
            <div key={l} className="rounded-xl bg-neutral-100 px-3 py-2">
              <div className={`text-lg font-bold ${c}`}>{v}</div>
              <div className="text-[11px] text-neutral-500">{l}</div>
            </div>
          ))}
        </div>
      </div>

      {/* เกิดอะไรขึ้นเดือนนี้ */}
      <div className="flex max-h-[calc(52vh+12rem)] min-h-[220px] flex-col rounded-2xl border border-neutral-200 bg-white">
        <div className="border-b border-neutral-100 px-4 py-3">
          <div className="text-sm font-bold text-neutral-800">เกิดอะไรขึ้นเดือน {cur ? monthLabel(cur) : ''}</div>
          {byType.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {byType.map(([t, n]) => <span key={t} className="rounded-full bg-neutral-100 px-2 py-0.5 text-[11px] text-neutral-700">{t} <b>{n}</b></span>)}
            </div>
          )}
        </div>
        <div className="flex-1 overflow-y-auto p-2">
          {monthEvents.length === 0 && (
            <div className="px-2 py-6 text-center text-xs text-neutral-400">
              เดือนนี้ไม่มีการเปลี่ยนแปลง<br />กดแท่งเดือนที่มีตัวเลขด้านล่างแผนที่
            </div>
          )}
          {monthEvents.map((e, k) => {
            const I = ICON[e.type] ?? ArrowLeftRight;
            return (
              <button key={k} onClick={() => { setPlaying(false); setFocus(null); setTimeout(() => setFocus(e.plotId), 0); }} className="flex w-full items-start gap-2.5 rounded-lg px-2 py-2 text-left hover:bg-neutral-50">
                <span className="mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-lg text-white" style={{ background: color(e.neu) }}><I size={15} /></span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium text-neutral-800">{e.type}</span>
                  <span className="block truncate text-xs text-neutral-500">{e.plotName} · {Math.round(area.get(e.plotId) ?? 0)} ไร่ · {new Date(e.date).toLocaleDateString('th-TH', { day: 'numeric', month: 'short' })}</span>
                </span>
                <span className="mt-1 text-[11px] text-emerald-700">ดูบนแผนที่</span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
