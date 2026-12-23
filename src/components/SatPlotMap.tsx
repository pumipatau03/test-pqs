import { useEffect, useMemo, type ReactNode } from 'react';
import { MapContainer, TileLayer, GeoJSON, useMap } from 'react-leaflet';
import L from 'leaflet';
import { X } from 'lucide-react';
import { parseRing } from '@/lib/geo';
import { toMultiPoly } from '@/lib/gistdaOverlap';

// แผนที่เต็มกว้างที่ใช้ร่วมกันระหว่างหน้า GISTDA และหน้าดาวเทียม Sentinel-2 (คุณตั้ม 12 ธ.ค. 69)
// แปลงลงสีตามผลเทียบ · กดแปลง = เลือก แล้วเปิดแผงไทม์ไลน์ด้านขวาของแผนที่ (จอเล็ก: ใต้แผนที่)

export type MapPlot = { id: string; geojson: unknown; color: string; tip: string };

const inThai = (lat: number, lng: number) => lat > 5 && lat < 21 && lng > 97 && lng < 106;

function FitTo({ bounds, tick }: { bounds: L.LatLngBounds | null; tick: number }) {
  const map = useMap();
  useEffect(() => { if (bounds?.isValid()) map.fitBounds(bounds, { padding: [30, 30], maxZoom: 17 }); }, [tick]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}

// แผงเปิด/ปิด → ขนาดแผนที่เปลี่ยน ต้องให้ Leaflet คำนวณใหม่
function Resize({ dep }: { dep: unknown }) {
  const map = useMap();
  useEffect(() => { const t = setTimeout(() => map.invalidateSize(), 50); return () => clearTimeout(t); }, [dep, map]);
  return null;
}

export default function SatPlotMap({ plots, sel, onSel, tick, overlay, legend, panel, panelTitle }: {
  plots: MapPlot[]; sel: string | null; onSel: (id: string | null) => void; tick: number;
  overlay?: ReactNode; legend?: ReactNode; panel?: ReactNode; panelTitle?: ReactNode;
}) {
  const fc = useMemo(() => ({
    type: 'FeatureCollection' as const,
    features: plots.filter((p) => toMultiPoly(p.geojson)).map((p) => ({
      type: 'Feature' as const, properties: { id: p.id },
      geometry: ((p.geojson as { geometry?: GeoJSON.Geometry }).geometry ?? p.geojson) as GeoJSON.Geometry,
    })),
  }), [plots]);
  const byId = useMemo(() => new Map(plots.map((p) => [p.id, p])), [plots]);
  const bounds = useMemo(() => {
    const target = sel ? plots.filter((p) => p.id === sel) : plots;
    const pts: L.LatLngTuple[] = [];
    for (const p of target) for (const [lat, lng] of parseRing(p.geojson)) if (inThai(lat, lng)) pts.push([lat, lng]);
    return pts.length ? L.latLngBounds(pts) : null;
  }, [sel, plots]);
  const key = `${plots.length}|${sel ?? ''}|${plots.map((p) => p.color).join('').length}|${plots[0]?.id ?? ''}|${plots[plots.length - 1]?.id ?? ''}`;
  const open = !!(sel && panel);

  return (
    <section className="overflow-hidden rounded-2xl border border-neutral-200 bg-white shadow-sm">
      <div className="flex flex-col lg:flex-row">
        <div className="relative h-[78vh] min-h-[460px] min-w-0 flex-1">
          <MapContainer center={[16.7, 104.3]} zoom={9} className="h-full w-full" preferCanvas>
            <TileLayer url="https://mt1.google.com/vt/lyrs=y&x={x}&y={y}&z={z}" maxZoom={22} attribution="Google Maps" />
            {overlay}
            <GeoJSON key={key} data={fc as GeoJSON.FeatureCollection}
              style={(f) => { const p = byId.get(String(f?.properties?.id)); const on = f?.properties?.id === sel; return { color: on ? '#facc15' : (p?.color ?? '#fff'), weight: on ? 4 : 2, fillOpacity: on ? 0.15 : 0.08, fillColor: p?.color }; }}
              onEachFeature={(f, layer) => {
                const p = byId.get(String(f.properties?.id));
                if (p) layer.bindTooltip(p.tip, { sticky: true });
                layer.on('click', () => onSel(String(f.properties?.id)));
              }} />
            <FitTo bounds={bounds} tick={tick} />
            <Resize dep={open} />
          </MapContainer>
        </div>
        {open && (
          <aside className="max-h-[78vh] w-full shrink-0 overflow-auto border-t border-neutral-200 p-3 lg:w-[400px] lg:border-l lg:border-t-0">
            <div className="mb-2 flex items-start gap-2">
              <div className="min-w-0 flex-1 text-sm">{panelTitle}</div>
              <button type="button" onClick={() => onSel(null)} aria-label="ปิดแผง" className="rounded-lg p-1 text-neutral-400 hover:bg-neutral-100 hover:text-neutral-700"><X size={16} /></button>
            </div>
            {panel}
          </aside>
        )}
      </div>
      {legend && <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t px-3 py-2 text-[11px] text-neutral-500">{legend}</div>}
    </section>
  );
}
