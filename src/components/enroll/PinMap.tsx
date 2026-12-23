import 'leaflet/dist/leaflet.css';
import { useEffect, useMemo, useRef } from 'react';
import L from 'leaflet';
import { LocateFixed } from 'lucide-react';
import { MapContainer, TileLayer, Marker, useMap, useMapEvents } from 'react-leaflet';

// ปักหมุดตำแหน่ง: แตะบนแผนที่ = วางหมุด · ลากหมุดเพื่อขยับ · ปุ่ม "ตำแหน่งฉัน" ใช้ GPS เครื่อง
// (ตัวเบาสำหรับใบสมัคร — ไม่โหลดแปลง/ลานมาซ้อนแบบ MiniMapPicker เพราะหน้าสาธารณะไม่มีสิทธิ์อ่านข้อมูลเหล่านั้น)
const pinIcon = L.divIcon({
  className: '',
  html: '<div style="width:26px;height:26px;border-radius:50% 50% 50% 0;background:#dc2626;border:3px solid #fff;transform:rotate(-45deg);box-shadow:0 2px 6px rgba(0,0,0,.4)"></div>',
  iconSize: [26, 26],
  iconAnchor: [13, 26],
});

function Clicker({ onPick }: { onPick: (lat: number, lng: number) => void }) {
  useMapEvents({ click: (e) => onPick(e.latlng.lat, e.latlng.lng) });
  return null;
}
// พิกัดเปลี่ยนจากช่องกรอก X/Y → เลื่อนแผนที่ไปหา (ลากหมุดเองไม่สะดุด เพราะจุดยังอยู่ในจอ)
function Follow({ lat, lng }: { lat: number | null; lng: number | null }) {
  const map = useMap();
  useEffect(() => {
    if (lat == null || lng == null) return;
    const p = L.latLng(lat, lng);
    if (!map.getBounds().contains(p)) map.setView(p, Math.max(map.getZoom(), 16));
  }, [map, lat, lng]);
  return null;
}
function Resizer() {
  const map = useMap();
  useEffect(() => {
    const t = setTimeout(() => map.invalidateSize(), 150);
    return () => clearTimeout(t);
  }, [map]);
  return null;
}

export default function PinMap({ lat, lng, onPick, height = 'h-64' }: {
  lat: number | null; lng: number | null; onPick: (lat: number, lng: number) => void; height?: string;
}) {
  const has = lat != null && lng != null;
  const mapRef = useRef<L.Map | null>(null);
  const center: [number, number] = has ? [lat!, lng!] : [16.543, 104.717]; // จ.มุกดาหาร
  const handlers = useMemo(() => ({
    dragend: (e: L.LeafletEvent) => { const p = (e.target as L.Marker).getLatLng(); onPick(p.lat, p.lng); },
  }), [onPick]);

  function locateMe() {
    if (!navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition(
      (pos) => { const la = pos.coords.latitude, ln = pos.coords.longitude; mapRef.current?.setView([la, ln], 17); onPick(la, ln); },
      () => {},
      { enableHighAccuracy: true, timeout: 10000 },
    );
  }

  return (
    <div className="relative overflow-hidden rounded-xl border border-neutral-200">
      <button type="button" onClick={locateMe}
        className="absolute right-2 top-2 z-[500] inline-flex items-center gap-1 rounded-lg bg-white/95 px-2.5 py-1.5 text-xs font-medium text-neutral-700 shadow hover:bg-white">
        <LocateFixed size={14} className="text-emerald-600" /> ตำแหน่งฉัน
      </button>
      <MapContainer ref={mapRef} center={center} zoom={has ? 16 : 10} className={`${height} w-full`} scrollWheelZoom>
        <TileLayer url="https://mt1.google.com/vt/lyrs=y&x={x}&y={y}&z={z}" maxZoom={21} attribution="Google Maps" />
        <Resizer />
        <Follow lat={lat} lng={lng} />
        <Clicker onPick={onPick} />
        {has && <Marker position={[lat!, lng!]} icon={pinIcon} draggable eventHandlers={handlers} />}
      </MapContainer>
      <div className="border-t border-neutral-100 bg-neutral-50 px-3 py-1.5 text-[11px] text-neutral-500">
        {has ? `พิกัด ${lat!.toFixed(6)}, ${lng!.toFixed(6)} · ลากหมุดเพื่อขยับ` : 'แตะบนแผนที่เพื่อปักหมุด หรือกด "ตำแหน่งฉัน"'}
      </div>
    </div>
  );
}
