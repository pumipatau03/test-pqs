import 'leaflet/dist/leaflet.css';
import { useEffect, useRef, useState } from 'react';
import { MapContainer, TileLayer, Polygon, useMap } from 'react-leaflet';
import { X, Play, Pause, History } from 'lucide-react';
import { useAsync } from '@/lib/useAsync';
import { getPlotGeoHistory } from '@/lib/queries';
import { parseRing } from '@/lib/geo';
import { backdropClick } from '@/lib/ui';

function Fit({ ring }: { ring: [number, number][] }) {
  const map = useMap();
  useEffect(() => {
    setTimeout(() => map.invalidateSize(), 0);
    if (ring.length > 2) map.fitBounds(ring, { padding: [30, 30], maxZoom: 16 });
  }, [ring, map]);
  return null;
}

// เล่นย้อนประวัติขอบเขตแปลง (Timeline Replay จาก plot_history)
export default function PlotReplay({ plotId, plotName, onClose }: { plotId: string; plotName: string; onClose: () => void }) {
  const { data, loading } = useAsync(() => getPlotGeoHistory(plotId), [plotId]);
  const steps = data ?? [];
  const [i, setI] = useState(0);
  const [playing, setPlaying] = useState(false);
  const timer = useRef<number | null>(null);

  useEffect(() => { if (steps.length) setI(steps.length - 1); }, [steps.length]);
  useEffect(() => {
    if (!playing) { if (timer.current) clearInterval(timer.current); return; }
    timer.current = window.setInterval(() => {
      setI((prev) => { if (prev >= steps.length - 1) { setPlaying(false); return prev; } return prev + 1; });
    }, 1200);
    return () => { if (timer.current) clearInterval(timer.current); };
  }, [playing, steps.length]);

  const cur = steps[i];
  const ring = cur ? parseRing(cur.geojson) : [];

  return (
    <div className="fixed inset-0 z-[1400] grid place-items-center bg-black/40 p-4" onClick={backdropClick(onClose)}>
      <div className="flex max-h-[90vh] w-full max-w-2xl flex-col rounded-2xl bg-white" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-2 border-b border-neutral-100 p-4">
          <History size={18} className="text-emerald-600" />
          <h2 className="text-lg font-bold">ประวัติขอบเขต · {plotName}</h2>
          <button onClick={onClose} className="ml-auto text-neutral-400 hover:text-neutral-700"><X size={18} /></button>
        </div>

        {loading ? <div className="p-8 text-center text-neutral-400">กำลังโหลด…</div>
          : steps.length === 0 ? <div className="p-8 text-center text-sm text-neutral-400">ยังไม่มีประวัติแก้ขอบเขต (แปลงนี้ไม่เคยแก้ขอบเขต)</div>
          : (
            <div className="p-4">
              <div className="h-72 w-full overflow-hidden rounded-xl border border-neutral-200">
                <MapContainer preferCanvas center={[16.543, 104.717]} zoom={13} className="h-full w-full" zoomControl={false} attributionControl={false}>
                  <TileLayer url="https://mt1.google.com/vt/lyrs=y&x={x}&y={y}&z={z}" maxZoom={22} />
                  {ring.length > 2 && <Polygon positions={ring} pathOptions={{ color: '#10b981', fillColor: '#10b981', fillOpacity: 0.35, weight: 2 }} />}
                  {ring.length > 2 && <Fit ring={ring} />}
                </MapContainer>
              </div>

              <div className="mt-3 flex items-center gap-2 text-sm">
                <button onClick={() => setPlaying((p) => !p)} className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-white">
                  {playing ? <Pause size={14} /> : <Play size={14} />} {playing ? 'หยุด' : 'เล่น'}
                </button>
                <input type="range" min={0} max={steps.length - 1} value={i} onChange={(e) => { setPlaying(false); setI(Number(e.target.value)); }} className="flex-1" />
                <span className="w-16 shrink-0 text-right text-xs text-neutral-500">{i + 1}/{steps.length}</span>
              </div>

              {cur && (
                <div className="mt-2 rounded-lg bg-neutral-50 px-3 py-2 text-sm">
                  <b>{cur.type}</b> · {cur.date ?? '-'} · {(Number(cur.area) || 0).toFixed(2)} ไร่
                </div>
              )}
            </div>
          )}
      </div>
    </div>
  );
}
