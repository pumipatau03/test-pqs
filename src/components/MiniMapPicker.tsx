import 'leaflet/dist/leaflet.css';
import { useEffect, useRef } from 'react';
import L from 'leaflet';
import { LocateFixed } from 'lucide-react';
import { MapContainer, TileLayer, CircleMarker, useMap, useMapEvents } from 'react-leaflet';
import { useAsync } from '@/lib/useAsync';
import { getPlots, getYardsFull } from '@/lib/queries';
import { parseRing } from '@/lib/geo';
import { plotColor } from '@/lib/colors';

function Clicker({ onPick }: { onPick: (lat: number, lng: number) => void }) {
  useMapEvents({ click: (e) => onPick(e.latlng.lat, e.latlng.lng) });
  return null;
}
function Resizer() {
  const map = useMap();
  useEffect(() => {
    const t = setTimeout(() => map.invalidateSize(), 120);
    return () => clearTimeout(t);
  }, [map]);
  return null;
}

// เปิดมาไม่มีพิกัด → เด้งไปตำแหน่งเรา (เหมือนหน้าแผนที่) ครั้งเดียว
function AutoLocate({ enabled }: { enabled: boolean }) {
  const map = useMap();
  const done = useRef(false);
  useEffect(() => {
    if (!enabled || done.current || !navigator.geolocation) return;
    done.current = true;
    navigator.geolocation.getCurrentPosition(
      (pos) => map.setView([pos.coords.latitude, pos.coords.longitude], 14),
      () => {},
      { enableHighAccuracy: true, timeout: 8000 }
    );
  }, [enabled, map]);
  return null;
}

// วางแปลง (โพลิกอน) + ลาน (หมุด) เป็นพื้นหลังอ้างอิง — interactive:false ให้คลิกทะลุไปวางหมุดได้
function ContextLayers({ plots, yards }: { plots: { plot_id: string; geojson: unknown; plot_status: string | null; plant_type: string | null }[]; yards: { latitude: number | null; longitude: number | null }[] }) {
  const map = useMap();
  useEffect(() => {
    const group = L.layerGroup().addTo(map);
    plots.forEach((p) => {
      const ring = parseRing(p.geojson);
      if (ring.length < 3) return;
      const c = plotColor({ plant_type: p.plant_type, plot_status: p.plot_status });
      L.polygon(ring as [number, number][], { color: c, weight: 1, fillColor: c, fillOpacity: 0.18, interactive: false }).addTo(group);
    });
    yards.forEach((y) => {
      const la = Number(y.latitude), ln = Number(y.longitude);
      if (!la || !ln) return;
      L.circleMarker([la, ln], { radius: 5, color: '#fff', weight: 1.5, fillColor: '#f59e0b', fillOpacity: 1, interactive: false }).addTo(group);
    });
    return () => { map.removeLayer(group); };
  }, [plots, yards, map]);
  return null;
}

export default function MiniMapPicker({
  lat,
  lng,
  onPick,
}: {
  lat: number | null;
  lng: number | null;
  onPick: (lat: number, lng: number) => void;
}) {
  const has = !!(lat && lng);
  const center: [number, number] = has ? [lat!, lng!] : [16.543, 104.717];
  const mapRef = useRef<L.Map | null>(null);
  const { data } = useAsync(async () => {
    const [plots, yards] = await Promise.all([getPlots(), getYardsFull()]);
    return { plots, yards };
  }, []);

  // ปุ่มตำแหน่งฉัน → geolocate + วางหมุดที่ตำแหน่งเรา
  function locateMe() {
    if (!navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition(
      (pos) => { const la = pos.coords.latitude, ln = pos.coords.longitude; mapRef.current?.setView([la, ln], 15); onPick(la, ln); },
      () => {},
      { enableHighAccuracy: true, timeout: 8000 }
    );
  }

  return (
    <div className="relative overflow-hidden rounded-lg border border-neutral-200">
      <button type="button" onClick={locateMe} title="ไปตำแหน่งฉัน + วางหมุด"
        className="absolute right-2 top-2 z-[500] inline-flex items-center gap-1 rounded-lg bg-white/95 px-2 py-1 text-xs font-medium text-neutral-700 shadow hover:bg-white">
        <LocateFixed size={13} className="text-emerald-600" /> ตำแหน่งฉัน
      </button>
      <MapContainer ref={mapRef} preferCanvas center={center} zoom={has ? 15 : 9} className="h-56 w-full" scrollWheelZoom>
        <TileLayer url="https://mt1.google.com/vt/lyrs=y&x={x}&y={y}&z={z}" maxZoom={22} attribution="Google Maps" />
        <Resizer />
        <AutoLocate enabled={!has} />
        {data && <ContextLayers plots={data.plots} yards={data.yards} />}
        <Clicker onPick={onPick} />
        {has && <CircleMarker center={[lat!, lng!]} radius={8} pathOptions={{ color: '#fff', weight: 2, fillColor: '#dc2626', fillOpacity: 1 }} />}
      </MapContainer>
    </div>
  );
}
