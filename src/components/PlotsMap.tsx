import 'leaflet/dist/leaflet.css';
import { forwardRef, useEffect, useMemo, useState } from 'react';
import L from 'leaflet';
import { MapContainer, TileLayer, Polygon, Marker, Circle, Polyline, Tooltip, useMap, useMapEvents, ZoomControl } from 'react-leaflet';
import type { RouteDraw } from './RoutePlanner';
import type { GeoJsonObject } from 'geojson';
import type { Plot } from '@/lib/queries';
import { plotColor, MAP_COLORS, networkColor } from '@/lib/colors';
import GistdaLayer, { type GistdaStatus, type GistdaRound } from './GistdaLayer';
import MapBadges, { TooltipClamp, hoverCard, newCard, UI2, TIP_OPTS, HOVER_TIPS, type PlotBadgeInfo, type YardBadgeInfo } from './MapBadges';
import { parseRing, labelPoint } from '@/lib/geo';

// Leaflet เอา string ที่ส่งเข้า bindPopup/bindTooltip/divIcon ไปยัด innerHTML ตรงๆ
// (leaflet 1.9.4 · dist/leaflet-src.js `node.innerHTML = content`)
// ชื่อแปลง/ลาน/สาขา/เหตุผลธง มาจากผู้ใช้ (รวมชื่อที่ import จากไฟล์ KML ที่ใครส่งมาก็ได้)
// → ต้อง escape ก่อนเสมอ ไม่งั้นเป็น stored XSS ที่รันในเซสชันของคนที่เปิดแผนที่
function esc(v: unknown): string {
  return String(v ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function parseGeo(g: unknown): GeoJsonObject | null {
  if (!g) return null;
  if (typeof g === 'string') {
    try {
      return JSON.parse(g) as GeoJsonObject;
    } catch {
      return null;
    }
  }
  return g as GeoJsonObject;
}

function ClickCollector({ onClick }: { onClick: (p: [number, number]) => void }) {
  useMapEvents({ click: (e) => onClick([e.latlng.lat, e.latlng.lng]) });
  return null;
}

const dotIcon = L.divIcon({
  className: '',
  html: '<div style="width:12px;height:12px;border-radius:50%;background:#f59e0b;border:2px solid #fff;box-shadow:0 0 0 1px #f59e0b"></div>',
  iconSize: [12, 12], iconAnchor: [6, 6],
});
// จุดแรก: เขียว + วงนอก → กดเพื่อปิดรูป
const firstDotIcon = L.divIcon({
  className: '',
  html: '<div style="width:16px;height:16px;border-radius:50%;background:#10b981;border:3px solid #fff;box-shadow:0 0 0 2px #10b981;cursor:pointer"></div>',
  iconSize: [16, 16], iconAnchor: [8, 8],
});
// ตำแหน่งผู้ใช้ (จากปุ่มตำแหน่งของฉัน) — จุดส้ม
const userLocationIcon = L.divIcon({
  className: '',
  html: '<div style="width:16px;height:16px;border-radius:50%;background:#f97316;border:3px solid #fff;box-shadow:0 0 6px rgba(0,0,0,0.4)"></div>',
  iconSize: [16, 16], iconAnchor: [8, 8],
});
// จุดมุมที่ลากได้ (แก้รูปหลังวางจุด) · จุดแรกกด = ปิดรูป
function DraggableDots({ points, onMove, onClose }: { points: [number, number][]; onMove: (i: number, p: [number, number]) => void; onClose: () => void }) {
  return (
    <>
      {points.map((p, i) => (
        <Marker key={i} position={p} icon={i === 0 ? firstDotIcon : dotIcon} draggable
          eventHandlers={{
            dragend: (e) => { const ll = (e.target as L.Marker).getLatLng(); onMove(i, [ll.lat, ll.lng]); },
            click: () => { if (i === 0 && points.length >= 3) onClose(); },
          }} />
      ))}
    </>
  );
}

function ContextCollector({ onContext }: { onContext: (p: [number, number]) => void }) {
  useMapEvents({ contextmenu: (e) => onContext([e.latlng.lat, e.latlng.lng]) });
  return null;
}

// เปิดแผนที่ครั้งแรก (ไม่มี filter) → ซูมไปตำแหน่งผู้ใช้ ~60km (zoom 9)
// Leaflet init ก่อน container ได้ขนาดเต็ม → ต้อง invalidateSize หลัง layout settle
function Resizer() {
  const map = useMap();
  useEffect(() => {
    const inval = () => map.invalidateSize();
    const t0 = setTimeout(inval, 0);
    const t1 = setTimeout(inval, 250);
    // เก็บ ref ของ handler ไว้ถอดตอน cleanup — เดิมใส่ arrow inline แล้วไม่ removeEventListener
    // ทุกครั้งที่ออก/เข้าหน้าแผนที่ listener ค้างสะสมบน document (ยิง invalidateSize ซ้ำเท่าจำนวนรอบ)
    let fsTimer: number | undefined;
    const onFs = () => { fsTimer = window.setTimeout(inval, 100); };
    window.addEventListener('resize', inval);
    document.addEventListener('fullscreenchange', onFs);
    return () => {
      clearTimeout(t0); clearTimeout(t1);
      if (fsTimer) clearTimeout(fsTimer);
      window.removeEventListener('resize', inval);
      document.removeEventListener('fullscreenchange', onFs);
    };
  }, [map]);
  return null;
}

function BranchLayer({ branches }: { branches: { branch_id: string; branch_name: string | null; latitude: number | null; longitude: number | null; radius_km?: number | null }[] }) {
  const map = useMap();
  useEffect(() => {
    const group = L.layerGroup().addTo(map);
    branches.forEach((b) => {
      const lat = Number(b.latitude), lng = Number(b.longitude);
      if (!lat || !lng) return;
      // วงรัศมีสาขา (สีม่วงตามป้ายสาขา) — ถ้ากรอก radius_km
      const radiusKm = Number(b.radius_km) || 0;
      if (radiusKm > 0) {
        L.circle([lat, lng], { radius: radiusKm * 1000, color: '#7c3aed', weight: 1, fillColor: '#7c3aed', fillOpacity: 0.06, dashArray: '4 4', interactive: false }).addTo(group);
      }
      // หมุดสาขา = ไอคอนโรงงาน (lucide factory) วงกลมม่วง — สื่อถึงโรงงาน/บริษัท ไม่กินที่เท่าป้ายข้อความ
      L.marker([lat, lng], {
        icon: L.divIcon({
          className: '',
          iconSize: [28, 28],
          iconAnchor: [14, 14],
          html:
            `<div style="width:28px;height:28px;border-radius:50%;background:${MAP_COLORS.branch_pin ?? '#7c3aed'};border:2px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,.45);display:flex;align-items:center;justify-content:center">` +
            '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
            '<path d="M3 19a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V8.5a.5.5 0 0 0-.769-.422l-4.462 2.844A.5.5 0 0 1 15 10.5v-2a.5.5 0 0 0-.769-.422L9.77 10.922A.5.5 0 0 1 9 10.5V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2z"/>' +
            '<path d="M12 16h.01"/><path d="M16 16h.01"/><path d="M8 16h.01"/>' +
            '</svg></div>',
        }),
      })
        .bindTooltip(esc(b.branch_name ?? b.branch_id), { direction: 'top', offset: [0, -14] })
        .bindPopup(`<b>สาขา: ${esc(b.branch_name ?? b.branch_id)}</b>`)
        .addTo(group);
    });
    return () => { map.removeLayer(group); };
  }, [branches, map]);
  return null;
}

// culling: จำนวนแปลงขั้นต่ำก่อนเริ่มตัดแปลงนอกจอทิ้ง (dataset เล็ก/filter แคบแล้ว ไม่ต้องเสียเวลาเช็ค)
const CULL_THRESHOLD = 150;

// แปลง "ไม่มีความเคลื่อนไหว" = แบบ D (คุณเบนส์เลือก 20 พ.ย. 2569 แทนลายขีดถี่ที่ตาลาย):
// ขอบประสีพืช/สถานะ + ถมจางมาก (เห็นดินจริง) · เอานาฬิกาสีขาวกลางแปลงออกแล้ว (คุณเบนส์ 20 พ.ย. — รก)
// .plot-stale-swatch = ป้ายสี/แผงแปลง ให้หน้าตาเดียวกัน
function ensureStaleStyle() {
  if (typeof document === 'undefined' || document.getElementById('plot-stale-defs')) return;
  const st = document.createElement('style');
  st.id = 'plot-stale-defs';
  st.textContent = '.plot-stale-swatch{background:#f4f4f5!important;border:1.5px dashed #52525b!important}';
  document.head.appendChild(st);
}
ensureStaleStyle();


// วาดแปลงแบบ imperative (L.geoJSON addTo map) — เลี่ยงปัญหา <GeoJSON> component ไม่ render
// แยก 2 effect: fit (คำนวณจาก plots ทั้งหมดที่กรองอยู่ ไม่ผูกกับการ pan) กับ render (ตัดวาดเฉพาะแปลงในจอ ผูกกับ pan/zoom)
function PlotLayers({
  plots,
  staleIds,
  fit,
  fitFallback = [],
  drawing = false,
  hideStaleIcon = false,
  plotTips,
  onPlotClick,
}: {
  plots: Plot[];
  staleIds?: Set<string>;
  fit: boolean;
  fitFallback?: [number, number][];
  drawing?: boolean;
  onPlotClick?: (plotId: string) => void;
  hideStaleIcon?: boolean;
  plotTips?: Map<string, PlotBadgeInfo>;
}) {
  const map = useMap();
  const [tick, setTick] = useState(0);
  useMapEvents({
    moveend: () => setTick((t) => t + 1),
    zoomend: () => setTick((t) => t + 1),
  });

  // fit bounds — plots/fit เปลี่ยนจริงเท่านั้น (ไม่ใช่ทุกครั้งที่ pan ไม่งั้นกล้องจะดีดกลับ)
  useEffect(() => {
    if (!fit) return;
    const bounds = L.latLngBounds([]);
    plots.forEach((p) => {
      try {
        const geo = parseGeo(p.geojson);
        if (!geo) return;
        const b = L.geoJSON(geo).getBounds();
        const c = b.getCenter();
        if (c.lat > 5 && c.lat < 21 && c.lng > 97 && c.lng < 106) bounds.extend(b);
      } catch {
        // ข้ามแปลงพิกัดเสีย ไม่ให้กระทบแปลงอื่น
      }
    });
    // พื้นที่ที่ไม่มีแปลงเลย (เช่น จังหวัดที่มีแต่ลาน) → ไปที่ลานแทน ไม่งั้นกดเลือกจังหวัดแล้วแผนที่ไม่ขยับ (คุณเบนส์แจ้ง 18 พ.ย. 2569)
    if (bounds.isValid()) { map.fitBounds(bounds, { padding: [30, 30], maxZoom: 16 }); return; }
    fitFallback.forEach(([lat, lng]) => {
      if (lat > 5 && lat < 21 && lng > 97 && lng < 106) bounds.extend([lat, lng]);
    });
    if (bounds.isValid()) map.fitBounds(bounds, { padding: [40, 40], maxZoom: 13 });
  }, [plots, fit, fitFallback, map]);

  // วาดจริง — ตัดแปลงนอกจอทิ้งถ้าข้อมูลเยอะพอ (ลด layer บนจอ ไม่ลดข้อมูลที่โหลดมา) รันใหม่ตอน pan/zoom (tick)
  useEffect(() => {
    const group = L.layerGroup().addTo(map);
    const viewBounds = map.getBounds().pad(0.3); // เผื่อขอบ กัน layer แวบหาย/โผล่ตอน pan นิดเดียว
    const cullActive = !drawing && plots.length > CULL_THRESHOLD;
    // แปลงหลักที่มีแปลงรอง → วาดเป็นเส้นขอบอย่างเดียว (ไม่ถม) เห็นเส้นแบ่งชัด รองโผล่ข้างใน
    const masterHasSub = new Set(plots.filter((p) => p.parent_plot_id).map((p) => p.parent_plot_id));
    // วาดแปลงหลักก่อน แปลงรองทีหลัง → แปลงรองอยู่บนสุด คลิกโดน (ไม่ถูกหลักบัง)
    const ordered = [...plots].sort((a, b) => (a.parent_plot_id ? 1 : 0) - (b.parent_plot_id ? 1 : 0));
    ordered.forEach((p) => {
      // กันแปลงเดียวเสียทำทั้งแผนที่พัง — ห่อ try/catch ต่อแปลง
      try {
        const geo = parseGeo(p.geojson);
        if (!geo) return;
        const color = plotColor(p);
        const outlineOnly = masterHasSub.has(p.plot_id);
        const stale = !drawing && !outlineOnly && !!staleIds?.has(p.plot_id);
        const layer = L.geoJSON(geo, {
          // ตอนวาด: interactive:false → คลิกทะลุลงแผนที่ (วางจุดในแปลงได้ ไม่โดน popup บัง)
          interactive: !drawing,
          style: outlineOnly
            // แปลงหลักมีรอง: คงสีพืช/สถานะจางๆ (ไม่หาย) + ขอบน้ำเงินประเห็นเส้นแบ่ง · รองทับด้านบนสีเข้มกว่า
            ? { color: MAP_COLORS.master_outline, weight: 3, fill: true, fillColor: color, fillOpacity: 0.18, dashArray: '7 5' }
            : stale
              // ไม่มีความเคลื่อนไหวเกินกำหนด → ขอบประสีพืช/สถานะ + ถมจางมาก
              ? { color, fillColor: color, fillOpacity: 0.12, weight: 2.5, dashArray: '6 5' }
              : { color, fillColor: color, fillOpacity: 0.35, weight: p.parent_plot_id ? 1.5 : 2 },
        });
        const b = layer.getBounds();
        if (cullActive && !viewBounds.intersects(b)) return; // นอกจอ + ข้อมูลเยอะ → ข้ามวาด
        if (drawing) {
          // โหมดวาด → ไม่ผูก click/popup เลย
        } else if (onPlotClick) {
          layer.on('click', () => onPlotClick(p.plot_id));
          // ชี้ที่แปลง = รายละเอียดครั้งล่าสุด/เดือนนี้/ปีนี้ (ป้ายบนแผนที่แสดงแค่แปลงที่เงียบนาน)
          const card = plotTips?.get(p.plot_id)?.card;
          if (card && HOVER_TIPS) layer.bindTooltip(card, { ...TIP_OPTS, sticky: true, offset: [0, -10] });
        } else {
          layer.bindPopup(
            `<b>${esc(p.plot_name ?? p.plot_id)}</b><br>${(Number(p.area_rai) || 0).toFixed(2)} ไร่ · ${esc(p.plot_status ?? 'ว่าง')}` +
              (p.plant_type ? `<br>พืช: ${esc(p.plant_type)}` : '')
          );
        }
        layer.addTo(group);
      } catch (e) {
        console.warn('plot render fail', p.plot_id, e);
      }
    });
    return () => {
      map.removeLayer(group);
    };
  }, [plots, staleIds, map, onPlotClick, drawing, tick, hideStaleIcon, plotTips]);
  return null;
}

export type YardPin = { yard_id: string; yard_name: string | null; latitude: number | null; longitude: number | null; network_type: string | null; radius_km?: number | null; alert_flag?: boolean | null; alert_reason?: string | null };

// วงรัศมีรับซื้อ: ปิด / เฉพาะลานที่เลือก-ชี้เมาส์ / ทุกลาน
// (40 ลาน × วง 10 กม. ทับกันหมด อ่านอะไรไม่ออก → default ปิด)
export type RadiusMode = 'off' | 'selected' | 'all';
const CLUSTER_MAX_ZOOM = 9;

function YardLayer({ yards, onYardClick, radiusMode = 'off', activeYardId = null, cards }: {
  yards: YardPin[];
  cards?: Map<string, YardBadgeInfo>;
  onYardClick?: (id: string) => void;
  radiusMode?: RadiusMode;
  activeYardId?: string | null;
}) {
  const map = useMap();
  // ขนาดหมุดตามระดับซูม (คุณเบนส์ 23 พ.ย. 2569: ซูมออกแล้วหมุดใหญ่ทับกัน)
  //   ซูม ≤ 9 = จุดสีเล็ก (ไม่รวมกลุ่ม)
  //   ซูม 10–11 = หมุดเล็กมีไอคอน · ซูม ≥ 12 = หมุดขนาดเดิม
  const [zoom, setZoom] = useState(() => map.getZoom());
  useMapEvents({ zoomend: () => setZoom(map.getZoom()) });
  useEffect(() => {
    const group = L.layerGroup().addTo(map);
    const valid = yards.filter((y) => Number(y.latitude) && Number(y.longitude));
    if (zoom <= CLUSTER_MAX_ZOOM) {
      // ซูมออก: ทุกลานอยู่ตำแหน่งจริง เป็นจุดสีเล็ก (ไม่รวมกลุ่ม — คุณเบนส์ 23 พ.ย.: วงรวมกลุ่มทำให้ต้องซูมไปเรื่อยๆ งง)
      const dot = zoom <= 7 ? 7 : zoom === 8 ? 8 : 10;
      valid.forEach((y) => {
        const c = networkColor(y.network_type);
        const factory = y.network_type === 'โรงงานคู่แข่ง';
        const mk = L.marker([Number(y.latitude), Number(y.longitude)], {
          icon: L.divIcon({ className: '', iconSize: [dot + 4, dot + 4], iconAnchor: [(dot + 4) / 2, (dot + 4) / 2],
            html: `<div style="width:${dot}px;height:${dot}px;margin:2px;border-radius:${factory ? '2px' : '50%'};background:${c};border:1.5px solid #fff;box-shadow:0 1px 2px rgba(0,0,0,.5)"></div>` }),
        }).on('click', () => onYardClick?.(y.yard_id)).addTo(group);
        if (HOVER_TIPS) mk.bindTooltip(cards?.get(y.yard_id)?.card ?? (UI2
          ? newCard({ kind: 'yard', title: y.yard_name ?? y.yard_id, color: c, typeText: y.network_type || 'ไม่ทราบสถานะ', last: null, month: null, year: null, flagged: !!y.alert_flag })
          : esc(y.yard_name ?? y.yard_id)), { ...TIP_OPTS, offset: [0, -dot] });
      });
      return () => { map.removeLayer(group); };
    }
    const small = zoom < 12;
    valid.forEach((y) => {
      const lat = Number(y.latitude);
      const lng = Number(y.longitude);
      const flagged = !!y.alert_flag;
      // สีตามประเภทเครือ (networkColor): ในเครือ=เขียว · นอกเครือ=แดง · ไม่ทราบสถานะ/ว่าง=ส้มเหลือง (ใช้ทั้งหมุด+วงรัศมี)
      const netColor = networkColor(y.network_type);
      const radiusKm = Number(y.radius_km) || 0;
      // สร้างวงไว้ก่อน แต่ใส่ลงแผนที่ตาม radiusMode (โหมด selected เพิ่ม/ถอดตอน hover — ไม่ re-render React)
      const ring = radiusKm > 0
        ? L.circle([lat, lng], { radius: radiusKm * 1000, color: netColor, weight: 1, fillColor: netColor, fillOpacity: 0.06, dashArray: '4 4', interactive: false })
        : null;
      const pinned = radiusMode === 'all' || (radiusMode === 'selected' && y.yard_id === activeYardId);
      if (ring && pinned) ring.addTo(group);
      // หมุดลาน = ไอคอนโกดัง (lucide warehouse) ในวงกลมสีตามเครือ — ตรงกับไอคอนเมนู "ลานรับซื้อ"
      const rivalFactory = y.network_type === 'โรงงานคู่แข่ง';
      const size = small ? (flagged || rivalFactory ? 22 : 20) : (flagged || rivalFactory ? 30 : 26);
      const m = L.marker([lat, lng], {
        icon: L.divIcon({
          className: '',
          iconSize: [size, size],
          iconAnchor: [size / 2, size / 2],
          html: rivalFactory
            // โรงงานคู่แข่ง = ไอคอนโรงงานแบบหมุดสาขาเรา แต่สีแดง
            ? `<div style="width:${size}px;height:${size}px;border-radius:50%;background:${netColor};border:2px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,.45);display:flex;align-items:center;justify-content:center">` +
              `<svg width="${size - 13}" height="${size - 13}" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 19a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V8.5a.5.5 0 0 0-.769-.422l-4.462 2.844A.5.5 0 0 1 15 10.5v-2a.5.5 0 0 0-.769-.422L9.77 10.922A.5.5 0 0 1 9 10.5V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2z"/><path d="M12 16h.01"/><path d="M16 16h.01"/><path d="M8 16h.01"/></svg></div>`
            :
            `<div style="width:${size}px;height:${size}px;border-radius:50%;background:${netColor};border:2px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,.45);display:flex;align-items:center;justify-content:center">` +
            `<svg width="${size - (small ? 9 : 12)}" height="${size - (small ? 9 : 12)}" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">` +
            '<path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V8a2 2 0 0 1 1.132-1.803l7.95-3.974a2 2 0 0 1 1.837 0l7.948 3.974A2 2 0 0 1 22 8z"/>' +
            '<path d="M18 21V10a1 1 0 0 0-1-1H7a1 1 0 0 0-1 1v11"/><path d="M6 13h12"/><path d="M6 17h12"/>' +
            '</svg></div>',
        }),
      })
        // ชี้หมุด = กล่องรายละเอียด (ส่งล่าสุด · เดือนนี้ · ปีนี้ · ตันรวม · ธงเตือน)

        .addTo(group);
      if (HOVER_TIPS) m.bindTooltip(cards?.get(y.yard_id)?.card ?? (UI2 ? newCard({ kind: 'yard', title: y.yard_name ?? y.yard_id, color: netColor, typeText: y.network_type || 'ไม่ทราบสถานะ', last: null, month: null, year: null, flagged }) : hoverCard({
          title: y.yard_name ?? y.yard_id, chip: { text: y.network_type || 'ไม่ทราบสถานะ', color: netColor },
          lastLabel: 'ส่งล่าสุด', last: null, month: null, year: null,
          warn: flagged ? (y.alert_reason || 'ลานติดธงเตือน') : undefined, foot: 'ยังไม่มีใบชั่งที่จับคู่กับลานนี้ · แตะเพื่อดูข้อมูลเต็ม',
        })), { ...TIP_OPTS, offset: [0, -size / 2 - 2] });
      // ลานมีธงเตือน → หมุดธงชี้ (divIcon) + วงเตือน ให้เห็นชัดบนแผนที่
      if (flagged) {
        // วงเตือนต้องกว้างกว่าไอคอน (size/2) ไม่งั้นโดนหมุดบัง
        L.circleMarker([lat, lng], { radius: size / 2 + 5, color: '#b91c1c', weight: 1.5, fillOpacity: 0, dashArray: '3 3', interactive: false }).addTo(group);
        L.marker([lat, lng], {
          interactive: false,
          icon: L.divIcon({ className: '', iconSize: [14, 14], iconAnchor: [-3, 16], html: '<svg width="14" height="14" viewBox="0 0 24 24" fill="#b91c1c" stroke="#fff" stroke-width="1"><path d="M4 22V3h13l-2 4 2 4H6v11z"/></svg>' }),
        }).addTo(group);
      }
      // โหมด "เฉพาะที่เลือก": ชี้เมาส์ที่หมุด → วงของลานนั้นโผล่อันเดียว
      if (ring && radiusMode === 'selected' && !pinned) {
        m.on('mouseover', () => ring.addTo(group));
        m.on('mouseout', () => group.removeLayer(ring));
      }
      // คลิกหมุดลาน → เปิด YardDetail (ข้อมูลเต็ม) แทน popup เล็ก
      m.on('click', () => onYardClick?.(y.yard_id));
    });
    return () => {
      map.removeLayer(group);
    };
  }, [yards, map, onYardClick, radiusMode, activeYardId, cards, zoom]);
  return null;
}

// เส้นทางแวะหลายจุด (RoutePlanner) · เส้นประ + หมุดเลขลำดับ · ซูมให้เห็นทั้งเส้นทาง
const routeIcon = (n: string, start = false) => L.divIcon({
  className: '',
  html: `<div style="width:24px;height:24px;border-radius:9999px;background:${start ? '#f97316' : '#059669'};color:#fff;font:700 11px/24px system-ui;text-align:center;border:2px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,.35)">${n}</div>`,
  iconSize: [24, 24], iconAnchor: [12, 12],
});
function RouteLayer({ route }: { route: NonNullable<RouteDraw> }) {
  const map = useMap();
  const line = useMemo(() => {
    const pts = route.stops.map((s) => s.at as [number, number]);
    const all = route.start ? [route.start as [number, number], ...pts] : pts;
    return route.roundTrip && route.start ? [...all, route.start as [number, number]] : all;
  }, [route]);
  useEffect(() => { if (line.length > 1) map.fitBounds(L.latLngBounds(line), { padding: [40, 40], maxZoom: 15 }); }, [line, map]);
  return (
    <>
      <Polyline positions={line} interactive={false} pathOptions={{ color: '#059669', weight: 4, opacity: 0.85, dashArray: '8 8' }} />
      {route.start && <Marker position={route.start as [number, number]} icon={routeIcon('▶', true)} interactive={false} />}
      {route.stops.map((s, i) => (
        <Marker key={s.key} position={s.at as [number, number]} icon={routeIcon(String(i + 1))} zIndexOffset={1000}>
          <Tooltip direction="top" offset={[0, -12]}>{`${i + 1}. ${s.name}`}</Tooltip>
        </Marker>
      ))}
    </>
  );
}

const PlotsMap = forwardRef<L.Map, {
  plots: Plot[];
  staleIds?: Set<string>;
  yards?: YardPin[];
  branches?: { branch_id: string; branch_name: string | null; latitude: number | null; longitude: number | null; radius_km?: number | null }[];
  drawing?: boolean;
  points?: [number, number][];
  parentRing?: [number, number][];
  siblingRings?: [number, number][][];
  fitToPlots?: boolean;
  fitFallback?: [number, number][];
  satellite?: boolean;
  onMapClick?: (p: [number, number]) => void;
  picking?: boolean; // โหมดปักหมุดลาน/โรงงาน: รับคลิกบนแผนที่แม้ไม่ได้วาดแปลง
  onMovePoint?: (i: number, p: [number, number]) => void;
  onCloseRing?: () => void;
  onPlotClick?: (plotId: string) => void;
  onYardClick?: (yardId: string) => void;
  onMapContext?: (p: [number, number]) => void;
  userLocation?: [number, number] | null;
  yardRadiusMode?: RadiusMode;
  activeYardId?: string | null;
  gistda?: boolean;
  onGistdaStatus?: (s: GistdaStatus) => void;
  gistdaRound?: GistdaRound | null;
  // ป้ายนาฬิกา/เดือนนี้/ปีนี้ — null = ปิดป้าย
  badges?: { plots: Map<string, PlotBadgeInfo>; yards: Map<string, YardBadgeInfo>; showPlots: boolean; showYards?: boolean } | null;
  // กล่องรายละเอียดตอนชี้ (ใช้แม้ปิดป้าย)
  yardCards?: Map<string, YardBadgeInfo>;
  plotCards?: Map<string, PlotBadgeInfo>;
  route?: RouteDraw;
}>(function PlotsMap({
  plots,
  staleIds,
  yards = [],
  drawing = false,
  points = [],
  branches = [],
  parentRing,
  siblingRings = [],
  fitToPlots = false,
  fitFallback,
  satellite = true,
  onMapClick,
  picking = false,
  onMovePoint,
  onCloseRing,
  onPlotClick,
  onYardClick,
  onMapContext,
  userLocation,
  yardRadiusMode = 'off',
  activeYardId = null,
  gistda = false,
  onGistdaStatus,
  gistdaRound = null,
  badges = null,
  yardCards,
  plotCards,
  route = null,
}, ref) {
  // กรอบของแต่ละแปลง (ใช้วางป้ายที่มุมบนขวา) — คำนวณครั้งเดียวต่อชุดแปลง
  // จุดกลางแปลง (วางป้ายตรงกลางแปลงตัวเอง · คุณเบนส์แจ้ง 20 พ.ย. — เดิมวางมุมกรอบ หลุดไปแปลงข้างๆ)
  const plotBounds = useMemo(() => (badges ? plots.map((p) => {
    const lp = labelPoint(parseRing(p.geojson));
    return { plot_id: p.plot_id, center: lp && Number.isFinite(lp[0]) && Number.isFinite(lp[1]) ? L.latLng(lp[0], lp[1]) : null };
  }) : []), [plots, badges]);
  return (
    <MapContainer ref={ref} preferCanvas center={[16.543, 104.717]} zoom={10} className="h-full w-full" scrollWheelZoom zoomControl={false}>
      <ZoomControl position="bottomleft" />
      <TileLayer key={satellite ? 'sat' : 'street'} url={`https://mt1.google.com/vt/lyrs=${satellite ? 'y' : 'm'}&x={x}&y={y}&z={z}`} maxZoom={22} attribution="Google Maps" />
      <Resizer />
      <TooltipClamp />
      {gistda && !drawing && <GistdaLayer onStatus={onGistdaStatus} round={gistdaRound} />}
      <PlotLayers plots={plots} staleIds={staleIds} fit={!drawing && fitToPlots} fitFallback={fitFallback} drawing={drawing} onPlotClick={drawing ? undefined : onPlotClick} hideStaleIcon={!!badges?.showPlots} plotTips={plotCards} />
      {badges && !drawing && <MapBadges plots={plotBounds} plotInfo={badges.plots} yards={yards} yardInfo={badges.yards} showPlots={badges.showPlots} showYards={badges.showYards ?? true} onPlotClick={onPlotClick} onYardClick={onYardClick} />}
      {yards.length > 0 && <YardLayer yards={yards} onYardClick={onYardClick} radiusMode={yardRadiusMode} activeYardId={activeYardId} cards={yardCards} />}
      {branches.length > 0 && <BranchLayer branches={branches} />}
      {onMapContext && <ContextCollector onContext={onMapContext} />}
      {route && !drawing && <RouteLayer route={route} />}
      {userLocation && (
        <>
          <Circle center={userLocation} radius={500} pathOptions={{ color: '#f97316', weight: 1.5, fillColor: '#f97316', fillOpacity: 0.08 }} />
          <Marker position={userLocation} icon={userLocationIcon} />
        </>
      )}
      {drawing && parentRing && parentRing.length > 2 && (
        <Polygon positions={parentRing} interactive={false} pathOptions={{ color: '#2563eb', fill: false, weight: 2, dashArray: '6 6' }} />
      )}
      {drawing && siblingRings.map((r, i) => r.length > 2 && (
        <Polygon key={i} positions={r} interactive={false} pathOptions={{ color: '#64748b', fillColor: '#94a3b8', fillOpacity: 0.25, weight: 1 }} />
      ))}
      {(drawing || picking) && onMapClick && <ClickCollector onClick={onMapClick} />}
      {drawing && points.length > 0 && (
        <Polygon positions={points} interactive={false} pathOptions={{ color: '#f59e0b', fillColor: '#f59e0b', fillOpacity: 0.3, weight: 2 }} />
      )}
      {drawing && onMovePoint && points.length > 0 && <DraggableDots points={points} onMove={onMovePoint} onClose={onCloseRing ?? (() => {})} />}
    </MapContainer>
  );
});

export default PlotsMap;

