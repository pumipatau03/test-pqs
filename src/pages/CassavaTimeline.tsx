import { useEffect, useMemo, useRef, useState } from 'react';
import { MapContainer, TileLayer, GeoJSON, CircleMarker, Circle, Tooltip, useMap, useMapEvents } from 'react-leaflet';
import L from 'leaflet';
import {
  Play, Pause, ChevronLeft, ChevronRight, CalendarRange, MapPin,
  TrendingUp, TrendingDown, Layers, Satellite, Map as MapIcon, Loader2, Maximize,
  Search, ChevronDown, Check, X, LocateFixed, Truck, Crosshair, Trophy,
} from 'lucide-react';
import { toast } from '@/lib/ui';
import { supabase } from '@/lib/supabase';
import { getYardsFull, type YardFull } from '@/lib/queries';
import { NETWORK_TYPES, networkColor } from '@/lib/colors';
import { haversineKm } from '@/lib/geo';
import GistdaLayer, { GISTDA_MIN_ZOOM, type GistdaStatus, type GistdaFeatureItem } from '@/components/GistdaLayer';

type DateInfo = {
  id: string;
  label: string;
  fullLabel: string;
  totalRai: number;
  totalFeatures: number;
  totalProvinces: number;
};

type AmphoeStat = { rai: number; features: number };

type ProvinceDateStat = {
  rai: number;
  yield: number;
  features: number;
  amphoes: Record<string, AmphoeStat>;
};

type ProvinceInfo = {
  code: string;
  name: string;
  center: [number, number];
  byDate: Record<string, ProvinceDateStat>;
};

type SummaryData = {
  dates: DateInfo[];
  provinces: ProvinceInfo[];
};

type FeatureProps = {
  a: string; // amphoe
  t: string; // tambon
  r: number; // rai
  y: number; // yield (tons)
  p: number; // product (tons/rai)
  sd: string;
  sn: string;
  hd: string;
  hn: string;
  age: number;
  lg: number;
};

type CassavaFeature = GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon, FeatureProps>;
type CassavaFC = GeoJSON.FeatureCollection<GeoJSON.Polygon | GeoJSON.MultiPolygon, FeatureProps>;

type ColorMode = 'age' | 'product';

const AGE_BUCKETS = [
  { label: 'มันเล็ก (< 26 สัปดาห์)', color: '#84cc16', test: (a: number) => a < 26 },
  { label: 'กำลังโต (26–40 สัปดาห์)', color: '#16a34a', test: (a: number) => a >= 26 && a <= 40 },
  { label: 'แก่/พร้อมเก็บ (> 40 สัปดาห์)', color: '#d97706', test: (a: number) => a > 40 },
];

const PROD_BUCKETS = [
  { label: 'น้อย (< 3.0 ตัน/ไร่)', color: '#f59e0b', test: (p: number) => p < 3.0 },
  { label: 'ปานกลาง (3.0–3.5 ตัน/ไร่)', color: '#10b981', test: (p: number) => p >= 3.0 && p <= 3.5 },
  { label: 'สูง (> 3.5 ตัน/ไร่)', color: '#047857', test: (p: number) => p > 3.5 },
];

function colorOfFeature(props: FeatureProps, mode: ColorMode): string {
  if (mode === 'product') {
    return PROD_BUCKETS.find((b) => b.test(props.p))?.color ?? '#10b981';
  }
  return AGE_BUCKETS.find((b) => b.test(props.age))?.color ?? '#16a34a';
}

function fmtNum(n: number, dec = 0): string {
  return n.toLocaleString('th-TH', { maximumFractionDigits: dec, minimumFractionDigits: dec });
}

function yardCatColor(type: string | null | undefined): string {
  const key = type || 'ไม่ทราบสถานะ';
  const c = networkColor(key);
  if (key === 'โรงงานคู่แข่ง' && c === networkColor('นอกเครือ')) return '#7c3aed';
  return c;
}

function featureCenter(f: CassavaFeature): [number, number] | null {
  const g = f.geometry;
  const ring = g.type === 'Polygon' ? g.coordinates[0] : g.coordinates[0]?.[0];
  if (!ring || !ring.length) return null;
  let minLat = Infinity, maxLat = -Infinity, minLng = Infinity, maxLng = -Infinity;
  for (const [lng, lat] of ring) {
    if (lat < minLat) minLat = lat;
    if (lat > maxLat) maxLat = lat;
    if (lng < minLng) minLng = lng;
    if (lng > maxLng) maxLng = lng;
  }
  return [(minLat + maxLat) / 2, (minLng + maxLng) / 2];
}

function YardPicker({
  yards,
  value,
  onChange,
  loading,
}: {
  yards: YardFull[];
  value: string;
  onChange: (yardId: string) => void;
  loading: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const boxRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    const t = setTimeout(() => inputRef.current?.focus(), 20);
    return () => {
      clearTimeout(t);
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const active = value ? yards.find((y) => y.yard_id === value) ?? null : null;
  const filtered = useMemo(() => {
    const term = q.trim().toLowerCase();
    if (!term) return yards;
    return yards.filter((y) =>
      `${y.yard_name ?? ''} ${y.province ?? ''} ${y.district ?? ''} ${y.subdistrict ?? ''}`.toLowerCase().includes(term),
    );
  }, [yards, q]);

  const pick = (id: string) => {
    onChange(id);
    setOpen(false);
    setQ('');
  };

  return (
    <div ref={boxRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex items-center gap-2 rounded-xl border border-neutral-200 bg-neutral-50 px-3 py-1.5 text-sm font-bold text-neutral-800 transition hover:bg-neutral-100"
        aria-haspopup="listbox"
        aria-expanded={open}
      >
        <Truck size={15} className="shrink-0 text-amber-600" />
        <span className="max-w-[230px] truncate">
          {loading ? 'กำลังโหลดลาน…' : active ? `${active.yard_name ?? active.yard_id} (${active.province ?? '-'})` : `เลือกลานรับซื้อ (${yards.length} ลาน)`}
        </span>
        <ChevronDown size={14} className={`shrink-0 text-neutral-400 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div className="absolute left-0 top-full z-[1200] mt-1.5 w-80 overflow-hidden rounded-2xl border border-neutral-200 bg-white shadow-xl sm:w-96">
          <div className="flex items-center gap-2 border-b border-neutral-100 px-3 py-2">
            <Search size={14} className="shrink-0 text-neutral-400" />
            <input
              ref={inputRef}
              type="text"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="พิมพ์ชื่อลาน จังหวัด หรืออำเภอ…"
              className="w-full bg-transparent text-sm text-neutral-800 outline-none placeholder:text-neutral-400"
            />
            {q && (
              <button type="button" onClick={() => setQ('')} className="text-neutral-400 hover:text-neutral-600">
                <X size={14} />
              </button>
            )}
          </div>

          <div className="max-h-72 overflow-y-auto p-1.5" role="listbox">
            {!q.trim() && value && (
              <button
                type="button"
                onClick={() => pick('')}
                className="flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-left text-xs font-bold text-neutral-600 hover:bg-neutral-50"
              >
                <span>ดูหมุดลานทั้งหมดบนแผนที่ ({yards.length} ลาน)</span>
              </button>
            )}

            {filtered.length === 0 ? (
              <div className="px-3 py-4 text-center text-xs text-neutral-400">
                ไม่พบลานที่ตรงกับ “{q}”
              </div>
            ) : (
              filtered.slice(0, 120).map((y) => {
                const on = value === y.yard_id;
                return (
                  <button
                    key={y.yard_id}
                    type="button"
                    onClick={() => pick(y.yard_id)}
                    className={`flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left text-xs transition ${
                      on ? 'bg-amber-50 font-bold text-amber-900' : 'text-neutral-700 hover:bg-neutral-50'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="truncate font-semibold">{y.yard_name ?? y.yard_id}</div>
                      <div className="truncate text-[10px] text-neutral-500">
                        {[y.district ? `อ.${y.district}` : '', y.province ? `จ.${y.province}` : '', y.network_type ?? ''].filter(Boolean).join(' · ')}
                      </div>
                    </div>
                    {on && <Check size={14} className="shrink-0 text-amber-600" />}
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function FitBounds({ bounds, fitTick }: { bounds: L.LatLngBounds | null; fitTick: number }) {
  const map = useMap();
  useEffect(() => {
    if (bounds?.isValid()) {
      map.fitBounds(bounds, { padding: [28, 28], maxZoom: 14 });
    }
  }, [fitTick]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}

function FlyToLocation({ pos, locTick }: { pos: [number, number] | null; locTick: number }) {
  const map = useMap();
  useEffect(() => {
    if (pos && locTick > 0) {
      map.flyTo(pos, Math.max(map.getZoom(), 13), { duration: 0.7 });
    }
  }, [locTick]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}

function FocusFeatureBounds({ bounds, tick }: { bounds: L.LatLngBounds | null; tick: number }) {
  const map = useMap();
  useEffect(() => {
    if (tick > 0 && bounds?.isValid()) {
      map.fitBounds(bounds, { padding: [40, 40], maxZoom: 15 });
    }
  }, [tick]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}

function ZoomToMinLevel({ minZoom, tick }: { minZoom: number; tick: number }) {
  const map = useMap();
  useEffect(() => {
    if (tick > 0 && map.getZoom() < minZoom) {
      map.setZoom(minZoom);
    }
  }, [tick, minZoom, map]);
  return null;
}

function ResizeObserverHelper({ dep }: { dep: unknown }) {
  const map = useMap();
  useEffect(() => {
    const t = setTimeout(() => map.invalidateSize(), 60);
    return () => clearTimeout(t);
  }, [dep, map]);
  return null;
}

type S2ItemInfo = { id: string; date: string; cloud: number; mgrs: string };

function shiftYyyymmdd(yyyymmdd: string, deltaDays: number): string {
  const d = new Date(`${yyyymmdd.slice(0, 4)}-${yyyymmdd.slice(4, 6)}-${yyyymmdd.slice(6, 8)}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + deltaDays);
  return d.toISOString().slice(0, 10);
}

function fmtThShortDate(isoDate: string): string {
  const mNames = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
  const [y, m, d] = isoDate.slice(0, 10).split('-').map(Number);
  return `${d} ${mNames[m - 1]} ${String((y + 543) % 100).padStart(2, '0')}`;
}

function Sentinel2Layer({
  dateId,
  onStatus,
}: {
  dateId: string;
  onStatus: (s: { loading: boolean; text: string }) => void;
}) {
  const map = useMap();
  const [items, setItems] = useState<S2ItemInfo[]>([]);
  const [tick, setTick] = useState(0);
  const cache = useRef(new Map<string, S2ItemInfo[]>());

  useMapEvents({
    moveend: () => setTick((t) => t + 1),
    zoomend: () => setTick((t) => t + 1),
  });

  useEffect(() => {
    if (!dateId) return;
    const zoom = map.getZoom();
    if (zoom < 8) {
      setItems([]);
      onStatus({ loading: false, text: 'ซูมเข้า (ระดับ 8+) เพื่อโหลดภาพ Sentinel-2 ตามวันที่' });
      return;
    }

    const timer = setTimeout(async () => {
      const b = map.getBounds();
      const bbox = [
        Math.round(b.getWest() * 100) / 100,
        Math.round(b.getSouth() * 100) / 100,
        Math.round(b.getEast() * 100) / 100,
        Math.round(b.getNorth() * 100) / 100,
      ];
      const key = `${dateId}|${bbox.join(',')}`;
      const cached = cache.current.get(key);
      if (cached) {
        setItems(cached);
        if (cached.length > 0) {
          const best = cached[0];
          onStatus({
            loading: false,
            text: `Sentinel-2: ${fmtThShortDate(best.date)} (เมฆ ${best.cloud.toFixed(0)}%, ${cached.length} ระวาง)`,
          });
        } else {
          onStatus({ loading: false, text: 'ไม่พบภาพ Sentinel-2 ที่เมฆน้อยในช่วงนี้' });
        }
        return;
      }

      onStatus({ loading: true, text: 'กำลังค้นหาภาพ Sentinel-2…' });
      const endIso = shiftYyyymmdd(dateId, 0);
      const startIso = shiftYyyymmdd(dateId, -15);
      try {
        const search = async (from: string, maxCloud: number) => {
          const res = await fetch('https://planetarycomputer.microsoft.com/api/stac/v1/search', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              collections: ['sentinel-2-l2a'],
              bbox,
              datetime: `${from}T00:00:00Z/${endIso}T23:59:59Z`,
              query: { 'eo:cloud_cover': { lt: maxCloud } },
              limit: 24,
            }),
          });
          if (!res.ok) throw new Error(`STAC ${res.status}`);
          return (await res.json()) as {
            features: Array<{
              id: string;
              properties: { datetime: string; 'eo:cloud_cover'?: number; 's2:mgrs_tile'?: string };
            }>;
          };
        };

        let data = await search(startIso, 35);
        if (!data.features.length) {
          data = await search(shiftYyyymmdd(dateId, -30), 70);
        }

        // Pick best (lowest cloud cover) scene per MGRS tile
        const byTile = new Map<string, S2ItemInfo>();
        for (const f of data.features) {
          const cloud = f.properties['eo:cloud_cover'] ?? 100;
          const mgrs = f.properties['s2:mgrs_tile'] ?? f.id.split('_')[3] ?? f.id;
          const date = (f.properties.datetime ?? '').slice(0, 10);
          const prev = byTile.get(mgrs);
          if (!prev || cloud < prev.cloud) {
            byTile.set(mgrs, { id: f.id, date, cloud, mgrs });
          }
        }
        const picked = [...byTile.values()].sort((a, b) => a.cloud - b.cloud).slice(0, 6);
        cache.current.set(key, picked);
        setItems(picked);

        if (picked.length > 0) {
          const best = picked[0];
          onStatus({
            loading: false,
            text: `Sentinel-2: ${fmtThShortDate(best.date)} (เมฆ ${best.cloud.toFixed(0)}%, ${picked.length} ระวาง)`,
          });
        } else {
          onStatus({ loading: false, text: 'ไม่พบภาพ Sentinel-2 ในช่วง 30 วัน' });
        }
      } catch (e) {
        onStatus({ loading: false, text: `โหลดภาพ Sentinel-2 ไม่สำเร็จ` });
      }
    }, 400);

    return () => clearTimeout(timer);
  }, [dateId, tick, map, onStatus]);

  return (
    <>
      {items.map((it) => (
        <TileLayer
          key={it.id}
          url={`https://planetarycomputer.microsoft.com/api/data/v1/item/tiles/WebMercatorQuad/{z}/{x}/{y}.png?collection=sentinel-2-l2a&item=${encodeURIComponent(it.id)}&assets=visual&nodata=0`}
          maxZoom={18}
          opacity={0.95}
          attribution="Microsoft Planetary Computer (Sentinel-2 L2A)"
        />
      ))}
    </>
  );
}

function ProvincePicker({
  provinces,
  value,
  onChange,
  curDateId,
}: {
  provinces: ProvinceInfo[];
  value: string;
  onChange: (code: string) => void;
  curDateId: string;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const boxRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    const t = setTimeout(() => inputRef.current?.focus(), 20);
    return () => {
      clearTimeout(t);
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const active = value === 'ALL' ? null : provinces.find((p) => p.code === value) ?? null;
  const filtered = useMemo(() => {
    const term = q.trim().toLowerCase();
    if (!term) return provinces;
    return provinces.filter((p) => p.name.toLowerCase().includes(term) || p.code.includes(term));
  }, [provinces, q]);

  const pick = (code: string) => {
    onChange(code);
    setOpen(false);
    setQ('');
  };

  return (
    <div ref={boxRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex items-center gap-2 rounded-xl border border-neutral-200 bg-neutral-50 px-3 py-1.5 text-sm font-bold text-neutral-800 transition hover:bg-neutral-100"
        aria-haspopup="listbox"
        aria-expanded={open}
      >
        <MapPin size={15} className="shrink-0 text-emerald-600" />
        <span className="max-w-[210px] truncate">
          {active ? `จ.${active.name}` : `ทุกจังหวัด (ภาพรวม ${provinces.length} จังหวัด)`}
        </span>
        <ChevronDown size={14} className={`shrink-0 text-neutral-400 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div className="absolute left-0 top-full z-[1200] mt-1.5 w-72 overflow-hidden rounded-2xl border border-neutral-200 bg-white shadow-xl sm:w-80">
          <div className="flex items-center gap-2 border-b border-neutral-100 px-3 py-2">
            <Search size={14} className="shrink-0 text-neutral-400" />
            <input
              ref={inputRef}
              type="text"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="พิมพ์ค้นหาจังหวัด…"
              className="w-full bg-transparent text-sm text-neutral-800 outline-none placeholder:text-neutral-400"
            />
            {q && (
              <button type="button" onClick={() => setQ('')} className="text-neutral-400 hover:text-neutral-600">
                <X size={14} />
              </button>
            )}
          </div>

          <div className="max-h-72 overflow-y-auto p-1.5" role="listbox">
            {!q.trim() && (
              <button
                type="button"
                onClick={() => pick('ALL')}
                className={`flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-left text-xs font-bold transition ${
                  value === 'ALL' ? 'bg-emerald-50 text-emerald-800' : 'text-neutral-700 hover:bg-neutral-50'
                }`}
              >
                <span>ทุกจังหวัด (ภาพรวม {provinces.length} จังหวัด)</span>
                {value === 'ALL' && <Check size={14} className="text-emerald-600" />}
              </button>
            )}

            {filtered.length === 0 ? (
              <div className="px-3 py-4 text-center text-xs text-neutral-400">
                ไม่พบจังหวัดที่ตรงกับ “{q}”
              </div>
            ) : (
              filtered.map((p) => {
                const rai = curDateId ? p.byDate[curDateId]?.rai ?? 0 : 0;
                const on = value === p.code;
                return (
                  <button
                    key={p.code}
                    type="button"
                    onClick={() => pick(p.code)}
                    className={`flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-left text-xs transition ${
                      on ? 'bg-emerald-50 font-bold text-emerald-800' : 'text-neutral-700 hover:bg-neutral-50'
                    }`}
                  >
                    <span className="truncate font-semibold">จ.{p.name}</span>
                    <span className="flex items-center gap-1.5 text-[11px] text-neutral-500">
                      {rai > 0 && <span>{fmtNum(rai)} ไร่</span>}
                      {on && <Check size={14} className="text-emerald-600" />}
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}

type BasemapId = 'sat' | 's2' | 'street' | 'terrain' | 'osm';

const BASEMAPS: Record<BasemapId, { label: string; url: string; maxZoom: number; attribution: string }> = {
  sat: {
    label: 'ดาวเทียม (Google)',
    url: 'https://mt1.google.com/vt/lyrs=y&x={x}&y={y}&z={z}',
    maxZoom: 21,
    attribution: 'Google Maps',
  },
  s2: {
    label: 'ดาวเทียมตามวันที่ (Sentinel-2)',
    url: 'https://mt1.google.com/vt/lyrs=m&x={x}&y={y}&z={z}',
    maxZoom: 20,
    attribution: 'Google Maps / Sentinel-2',
  },
  street: {
    label: 'แผนที่ถนน (Google)',
    url: 'https://mt1.google.com/vt/lyrs=m&x={x}&y={y}&z={z}',
    maxZoom: 21,
    attribution: 'Google Maps',
  },
  terrain: {
    label: 'ภูมิประเทศ (Google)',
    url: 'https://mt1.google.com/vt/lyrs=p&x={x}&y={y}&z={z}',
    maxZoom: 20,
    attribution: 'Google Maps',
  },
  osm: {
    label: 'OpenStreetMap',
    url: 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
    maxZoom: 19,
    attribution: '&copy; OpenStreetMap',
  },
};

export default function CassavaTimeline() {
  const [summary, setSummary] = useState<SummaryData | null>(null);
  const [sumErr, setSumErr] = useState('');
  const [viewMode, setViewMode] = useState<'province' | 'yard'>('province');
  const [dateIdx, setDateIdx] = useState(0);
  const [selectedProv, setSelectedProv] = useState<string>('ALL');
  const [selectedAmphoe, setSelectedAmphoe] = useState<string>('ALL');
  const [selectedTambon, setSelectedTambon] = useState<string>('ALL');
  const [yards, setYards] = useState<YardFull[]>([]);
  const [yardsLoading, setYardsLoading] = useState(false);
  const [selectedYardId, setSelectedYardId] = useState<string>('');
  const [yardNetwork, setYardNetwork] = useState<string>('ALL');
  const [radiusKm, setRadiusKm] = useState<number>(20);
  const [yardGeoFeatures, setYardGeoFeatures] = useState<CassavaFeature[]>([]);
  const [yardGeoLoading, setYardGeoLoading] = useState(false);
  const [rankPointsDate, setRankPointsDate] = useState<string>('');
  const [rankPoints, setRankPoints] = useState<{ lat: number; lng: number; r: number; y: number; age: number }[]>([]);
  const [rankLoading, setRankLoading] = useState(false);
  const [rankProgress, setRankProgress] = useState<{ done: number; total: number }>({ done: 0, total: 0 });
  const [rankSort, setRankSort] = useState<'rai' | 'plots' | 'ready'>('rai');
  const [yardPlotSort, setYardPlotSort] = useState<'dist' | 'rai' | 'plots'>('dist');
  const [pickedTambonKey, setPickedTambonKey] = useState<string | null>(null);
  const mapSectionRef = useRef<HTMLElement | null>(null);
  const [rankRadiusKm, setRankRadiusKm] = useState<number>(20);
  const [rankNetwork, setRankNetwork] = useState<string>('ALL');
  const [playing, setPlaying] = useState(false);
  const [basemap, setBasemap] = useState<BasemapId>('sat');
  const [s2Status, setS2Status] = useState<{ loading: boolean; text: string }>({ loading: false, text: '' });
  const [colorMode, setColorMode] = useState<ColorMode>('age');
  const [ageFilter, setAgeFilter] = useState<'ALL' | 'b0' | 'b1' | 'b2' | number>('ALL');
  const [listSearch, setListSearch] = useState('');
  const [yardQuery, setYardQuery] = useState('');
  const [focusBounds, setFocusBounds] = useState<L.LatLngBounds | null>(null);
  const [focusTick, setFocusTick] = useState(0);
  const [fitTick, setFitTick] = useState(0);
  const [myPos, setMyPos] = useState<[number, number] | null>(null);
  const [locating, setLocating] = useState(false);
  const [locTick, setLocTick] = useState(0);
  const [gistdaLatestDate, setGistdaLatestDate] = useState<string>('');
  const [gistdaStatus, setGistdaStatus] = useState<GistdaStatus | null>(null);
  const [gistdaFeatures, setGistdaFeatures] = useState<GistdaFeatureItem[]>([]);
  const [pickedGistdaId, setPickedGistdaId] = useState<string | null>(null);
  const [zoomInTick, setZoomInTick] = useState(0);

  const locateMe = () => {
    if (!navigator.geolocation) {
      toast('เบราว์เซอร์นี้ไม่รองรับการระบุตำแหน่ง', 'error');
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (p) => {
        setMyPos([p.coords.latitude, p.coords.longitude]);
        setLocTick((t) => t + 1);
        setLocating(false);
      },
      (err) => {
        setLocating(false);
        toast(
          err.code === err.PERMISSION_DENIED
            ? 'กรุณาอนุญาตการเข้าถึงตำแหน่ง (Location) ในเบราว์เซอร์'
            : 'ไม่สามารถระบุตำแหน่งปัจจุบันได้',
          'error',
        );
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 30000 },
    );
  };

  // Cache loaded GeoJSON by `${dateId}/${provCode}`
  const geoCache = useRef(new Map<string, CassavaFC>());
  const [geoData, setGeoData] = useState<CassavaFC | null>(null);
  const [geoLoading, setGeoLoading] = useState(false);
  const [geoErr, setGeoErr] = useState('');
  const [picked, setPicked] = useState<FeatureProps | null>(null);

  // 1. Load summary.json + latest stored GISTDA round date once
  useEffect(() => {
    fetch('/casanalysis/summary.json')
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json() as Promise<SummaryData>;
      })
      .then((data) => {
        setSummary(data);
        setDateIdx(Math.max(0, data.dates.length - 1)); // start at latest static round
      })
      .catch((e) => setSumErr(e instanceof Error ? e.message : String(e)));

    supabase
      .from('gistda_round')
      .select('data_date')
      .order('data_date', { ascending: false })
      .limit(1)
      .then(({ data }) => {
        if (data?.[0]?.data_date) setGistdaLatestDate(String(data[0].data_date));
      }, () => {});
  }, []);

  const dates = useMemo<DateInfo[]>(() => {
    const base = summary?.dates ?? [];
    if (!base.length) return base;
    return [
      ...base,
      {
        id: 'GISTDA_LIVE',
        label: 'ล่าสุด (API)',
        fullLabel: 'รอบล่าสุด · ดึงอัตโนมัติจาก GISTDA API',
        totalRai: 0,
        totalFeatures: 0,
        totalProvinces: base[base.length - 1]?.totalProvinces ?? 0,
      },
    ];
  }, [summary]);
  const provinces = summary?.provinces ?? [];
  const curDate = dates[dateIdx] ?? null;
  const isLiveGistda = curDate?.id === 'GISTDA_LIVE';
  const prevDate = dateIdx > 0 ? dates[dateIdx - 1] : null;

  // Reset amphoe, tambon, ageFilter & picked feature when province changes
  useEffect(() => {
    setSelectedAmphoe('ALL');
    setSelectedTambon('ALL');
    setAgeFilter('ALL');
    setListSearch('');
    setPicked(null);
    setFitTick((t) => t + 1);
  }, [selectedProv]);

  // 2. Load GeoJSON when a specific province & static date is selected (Province Mode)
  useEffect(() => {
    if (viewMode !== 'province' || !curDate || curDate.id === 'GISTDA_LIVE' || selectedProv === 'ALL') {
      setGeoData(null);
      setGeoErr('');
      return;
    }
    const key = `${curDate.id}/${selectedProv}`;
    const cached = geoCache.current.get(key);
    if (cached) {
      setGeoData(cached);
      setGeoErr('');
      return;
    }
    let cancelled = false;
    setGeoLoading(true);
    setGeoErr('');
    fetch(`/casanalysis/${key}.geojson`)
      .then((r) => {
        if (!r.ok) {
          if (r.status === 404) return { type: 'FeatureCollection', features: [] } as CassavaFC;
          throw new Error(`HTTP ${r.status}`);
        }
        return r.json() as Promise<CassavaFC>;
      })
      .then((fc) => {
        geoCache.current.set(key, fc);
        if (!cancelled) setGeoData(fc);
      })
      .catch((e) => {
        if (!cancelled) setGeoErr(e instanceof Error ? e.message : String(e));
      })
      .finally(() => {
        if (!cancelled) setGeoLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [curDate, selectedProv, viewMode]);

  // 2b. Load Yards once when switching to Yard Radius mode
  useEffect(() => {
    if (viewMode !== 'yard' || yards.length > 0) return;
    let cancelled = false;
    setYardsLoading(true);
    getYardsFull()
      .then((rows) => {
        if (cancelled) return;
        const valid = rows
          .filter((y) => y.active !== false && y.latitude != null && y.longitude != null)
          .sort((a, b) => (a.yard_name ?? '').localeCompare(b.yard_name ?? '', 'th'));
        setYards(valid);
      })
      .catch((e) => {
        if (!cancelled) toast(`โหลดข้อมูลลานไม่สำเร็จ: ${e instanceof Error ? e.message : String(e)}`, 'error');
      })
      .finally(() => {
        if (!cancelled) setYardsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [viewMode, yards.length]);

  const yardNetworkOptions = useMemo(() => {
    const set = new Set<string>(NETWORK_TYPES);
    for (const y of yards) {
      set.add(y.network_type || 'ไม่ทราบสถานะ');
    }
    return [...set];
  }, [yards]);

  const filteredYards = useMemo(() => {
    if (yardNetwork === 'ALL') return yards;
    return yards.filter((y) => (y.network_type || 'ไม่ทราบสถานะ') === yardNetwork);
  }, [yards, yardNetwork]);

  const selectedYard = useMemo(
    () => (selectedYardId ? filteredYards.find((y) => y.yard_id === selectedYardId) ?? null : null),
    [filteredYards, selectedYardId],
  );

  // When picking a yard, default radius to its radius_km (or 20 km) & zoom to circle
  const pickYard = (id: string) => {
    setSelectedYardId(id);
    setPicked(null);
    setListSearch('');
    const y = yards.find((r) => r.yard_id === id);
    if (y?.radius_km && y.radius_km >= 5 && y.radius_km <= 80) {
      setRadiusKm(Math.round(y.radius_km));
    }
    setFitTick((t) => t + 1);
  };

  // Show a yard from the bottom ranking box on the map (without affecting bottom box filters)
  const showYardOnMap = (y: YardFull) => {
    if (yardNetwork !== 'ALL' && (y.network_type || 'ไม่ทราบสถานะ') !== yardNetwork) {
      setYardNetwork('ALL');
    }
    setSelectedYardId(y.yard_id);
    setRadiusKm(rankRadiusKm);
    setAgeFilter('ALL');
    setPickedTambonKey(null);
    setPicked(null);
    setListSearch('');
    mapSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setTimeout(() => setFitTick((t) => t + 1), 60);
  };

  useEffect(() => {
    if (viewMode === 'yard') {
      setFitTick((t) => t + 1);
    }
  }, [viewMode, radiusKm]);

  // 2c. Load nearby province GeoJSONs when a yard & static date are selected
  useEffect(() => {
    if (viewMode !== 'yard' || !selectedYard || !curDate || curDate.id === 'GISTDA_LIVE') {
      setYardGeoFeatures([]);
      return;
    }
    const yLat = Number(selectedYard.latitude);
    const yLng = Number(selectedYard.longitude);
    const maxProvDist = radiusKm + 140; // cover large provinces & cross-border circles
    const targetProvs = provinces.filter((p) => {
      if (selectedYard.province && p.name === selectedYard.province) return true;
      return haversineKm([yLat, yLng], p.center) <= maxProvDist;
    });
    if (!targetProvs.length) {
      setYardGeoFeatures([]);
      return;
    }

    let cancelled = false;
    const loadAll = async () => {
      setYardGeoLoading(true);
      try {
        const chunks = await Promise.all(
          targetProvs.map(async (p) => {
            const key = `${curDate.id}/${p.code}`;
            const cached = geoCache.current.get(key);
            if (cached) return cached.features;
            const res = await fetch(`/casanalysis/${key}.geojson`);
            if (!res.ok) return [] as CassavaFeature[];
            const fc = (await res.json()) as CassavaFC;
            geoCache.current.set(key, fc);
            return fc.features;
          }),
        );
        if (!cancelled) {
          setYardGeoFeatures(chunks.flat());
        }
      } finally {
        if (!cancelled) setYardGeoLoading(false);
      }
    };
    loadAll();
    return () => {
      cancelled = true;
    };
  }, [viewMode, selectedYard, curDate, provinces, radiusKm]);

  // 3. Auto-play timer
  useEffect(() => {
    if (!playing || dates.length <= 1) return;
    const t = setInterval(() => {
      setDateIdx((i) => (i + 1) % dates.length);
    }, 1500);
    return () => clearInterval(t);
  }, [playing, dates.length]);

  const activeProvObj = useMemo(
    () => (selectedProv === 'ALL' ? null : provinces.find((p) => p.code === selectedProv) ?? null),
    [selectedProv, provinces],
  );

  // Available tambons in current province / amphoe
  const tambonOptions = useMemo(() => {
    if (!geoData) return [] as { name: string; amphoe: string; rai: number }[];
    const map = new Map<string, { name: string; amphoe: string; rai: number }>();
    for (const f of geoData.features) {
      if (selectedAmphoe !== 'ALL' && f.properties.a !== selectedAmphoe) continue;
      const key = selectedAmphoe === 'ALL' ? `${f.properties.t}|${f.properties.a}` : f.properties.t;
      const cur = map.get(key) ?? { name: f.properties.t, amphoe: f.properties.a, rai: 0 };
      cur.rai += f.properties.r;
      map.set(key, cur);
    }
    return [...map.values()].sort((x, y) => y.rai - x.rai);
  }, [geoData, selectedAmphoe]);

  // Auto-load all province centroids for current static date when in Yard mode
  useEffect(() => {
    if (viewMode !== 'yard' || !curDate || curDate.id === 'GISTDA_LIVE' || !provinces.length) return;
    if (rankPointsDate === curDate.id) return;
    let cancelled = false;
    const targetDateId = curDate.id;
    const run = async () => {
      setRankLoading(true);
      setRankProgress({ done: 0, total: provinces.length });
      const pts: { lat: number; lng: number; r: number; y: number; age: number }[] = [];
      let done = 0;
      const BATCH = 6;
      try {
        for (let i = 0; i < provinces.length; i += BATCH) {
          if (cancelled) return;
          const chunk = provinces.slice(i, i + BATCH);
          await Promise.all(
            chunk.map(async (p) => {
              const key = `${targetDateId}/${p.code}`;
              let fc = geoCache.current.get(key);
              if (!fc) {
                try {
                  const res = await fetch(`/casanalysis/${key}.geojson`);
                  if (res.ok) {
                    fc = (await res.json()) as CassavaFC;
                    geoCache.current.set(key, fc);
                  }
                } catch { /* ignore */ }
              }
              if (fc) {
                for (const f of fc.features) {
                  const c = featureCenter(f);
                  if (c) pts.push({ lat: c[0], lng: c[1], r: f.properties.r, y: f.properties.y, age: f.properties.age });
                }
              }
              done++;
              if (!cancelled) setRankProgress({ done, total: provinces.length });
            }),
          );
        }
        if (!cancelled) {
          setRankPoints(pts);
          setRankPointsDate(targetDateId);
        }
      } finally {
        if (!cancelled) setRankLoading(false);
      }
    };
    run();
    return () => {
      cancelled = true;
    };
  }, [viewMode, curDate, provinces, rankPointsDate]);

  const rankFilteredYards = useMemo(() => {
    if (rankNetwork === 'ALL') return yards;
    return yards.filter((y) => (y.network_type || 'ไม่ทราบสถานะ') === rankNetwork);
  }, [yards, rankNetwork]);

  const yardRankings = useMemo(() => {
    if (!curDate || curDate.id === 'GISTDA_LIVE' || rankPointsDate !== curDate.id || !rankPoints.length) {
      return [];
    }
    const degLat = rankRadiusKm / 110.574;
    const rows = rankFilteredYards.map((y) => {
      const yLat = Number(y.latitude);
      const yLng = Number(y.longitude);
      const degLng = rankRadiusKm / (111.32 * Math.cos((yLat * Math.PI) / 180));
      let rai = 0;
      let plots = 0;
      let yld = 0;
      let readyRai = 0;
      for (let i = 0; i < rankPoints.length; i++) {
        const pt = rankPoints[i];
        if (Math.abs(pt.lat - yLat) > degLat || Math.abs(pt.lng - yLng) > degLng) continue;
        if (haversineKm([yLat, yLng], [pt.lat, pt.lng]) <= rankRadiusKm) {
          rai += pt.r;
          plots += 1;
          yld += pt.y;
          if (pt.age > 40) readyRai += pt.r;
        }
      }
      return { yard: y, rai, plots, yld, readyRai };
    });
    return rows
      .filter((r) => r.plots > 0)
      .sort((a, b) => {
        if (rankSort === 'plots') return b.plots - a.plots || b.rai - a.rai;
        if (rankSort === 'ready') return b.readyRai - a.readyRai || b.rai - a.rai;
        return b.rai - a.rai;
      });
  }, [curDate, rankPointsDate, rankPoints, rankFilteredYards, rankRadiusKm, rankSort]);

  const maxRankVal = useMemo(() => {
    if (!yardRankings.length) return 1;
    return Math.max(
      1,
      ...yardRankings.map((r) => (rankSort === 'plots' ? r.plots : rankSort === 'ready' ? r.readyRai : r.rai)),
    );
  }, [yardRankings, rankSort]);

  // Features within selected yard's radius (for Yard mode)
  const yardRadiusItems = useMemo(() => {
    if (viewMode !== 'yard' || !selectedYard || !yardGeoFeatures.length) {
      return [] as { feature: CassavaFeature; distKm: number }[];
    }
    const center: [number, number] = [Number(selectedYard.latitude), Number(selectedYard.longitude)];
    const out: { feature: CassavaFeature; distKm: number }[] = [];
    for (const f of yardGeoFeatures) {
      const c = featureCenter(f);
      if (!c) continue;
      const distKm = haversineKm(center, c);
      if (distKm <= radiusKm) {
        out.push({ feature: f, distKm });
      }
    }
    return out.sort((a, b) => a.distKm - b.distKm);
  }, [viewMode, selectedYard, yardGeoFeatures, radiusKm]);

  const yardRadiusFiltered = useMemo(() => {
    if (ageFilter === 'ALL') return yardRadiusItems;
    return yardRadiusItems.filter(({ feature: f }) => {
      if (typeof ageFilter === 'number') return f.properties.age === ageFilter;
      const bIdx = Number(ageFilter.slice(1));
      return AGE_BUCKETS[bIdx]?.test(f.properties.age) ?? true;
    });
  }, [yardRadiusItems, ageFilter]);

  const yardRadiusGeo = useMemo<CassavaFC | null>(() => {
    if (viewMode !== 'yard' || !selectedYard) return null;
    return {
      type: 'FeatureCollection',
      features: yardRadiusFiltered.map((x) => x.feature),
    };
  }, [viewMode, selectedYard, yardRadiusFiltered]);

  const yardSearchList = useMemo(() => {
    const term = listSearch.trim().toLowerCase();
    const list = term
      ? yardRadiusFiltered.filter(
          ({ feature: f }) =>
            f.properties.t.toLowerCase().includes(term) || f.properties.a.toLowerCase().includes(term),
        )
      : yardRadiusFiltered;
    if (yardPlotSort === 'rai') {
      return [...list].sort((a, b) => b.feature.properties.r - a.feature.properties.r || a.distKm - b.distKm);
    }
    return list;
  }, [yardRadiusFiltered, listSearch, yardPlotSort]);

  const yardTambonGroups = useMemo(() => {
    if (yardPlotSort !== 'plots') return [];
    const map = new Map<
      string,
      { key: string; t: string; a: string; plots: number; rai: number; minDist: number; features: CassavaFeature[] }
    >();
    for (const { feature: f, distKm } of yardSearchList) {
      const k = `${f.properties.t}|${f.properties.a}`;
      const cur = map.get(k) ?? {
        key: k,
        t: f.properties.t,
        a: f.properties.a,
        plots: 0,
        rai: 0,
        minDist: distKm,
        features: [],
      };
      cur.plots += 1;
      cur.rai += f.properties.r;
      if (distKm < cur.minDist) cur.minDist = distKm;
      cur.features.push(f);
      map.set(k, cur);
    }
    return [...map.values()].sort((a, b) => b.plots - a.plots || b.rai - a.rai);
  }, [yardPlotSort, yardSearchList]);

  // Available age buckets & exact weeks in current province/amphoe/tambon OR yard radius
  const ageStats = useMemo(() => {
    const bucketRai = [0, 0, 0];
    const weekMap = new Map<number, { age: number; rai: number; count: number }>();
    const sourceFeatures =
      viewMode === 'yard'
        ? yardRadiusItems.map((x) => x.feature)
        : geoData?.features ?? [];
    if (!sourceFeatures.length) return { bucketRai, weeks: [] as { age: number; rai: number; count: number }[] };
    for (const f of sourceFeatures) {
      if (viewMode === 'province') {
        if (selectedAmphoe !== 'ALL' && f.properties.a !== selectedAmphoe) continue;
        if (selectedTambon !== 'ALL' && f.properties.t !== selectedTambon) continue;
      }
      const a = f.properties.age;
      const r = f.properties.r;
      const bIdx = AGE_BUCKETS.findIndex((b) => b.test(a));
      if (bIdx >= 0) bucketRai[bIdx] += r;
      const cur = weekMap.get(a) ?? { age: a, rai: 0, count: 0 };
      cur.rai += r;
      cur.count += 1;
      weekMap.set(a, cur);
    }
    const weeks = [...weekMap.values()].sort((x, y) => x.age - y.age);
    return { bucketRai, weeks };
  }, [viewMode, yardRadiusItems, geoData, selectedAmphoe, selectedTambon]);

  // Filtered GeoJSON by Amphoe, Tambon & Age
  const filteredGeo = useMemo<CassavaFC | null>(() => {
    if (!geoData) return null;
    if (selectedAmphoe === 'ALL' && selectedTambon === 'ALL' && ageFilter === 'ALL') return geoData;
    return {
      type: 'FeatureCollection',
      features: geoData.features.filter((f) => {
        if (selectedAmphoe !== 'ALL' && f.properties.a !== selectedAmphoe) return false;
        if (selectedTambon !== 'ALL' && f.properties.t !== selectedTambon) return false;
        if (ageFilter === 'ALL') return true;
        if (typeof ageFilter === 'number') return f.properties.age === ageFilter;
        const bIdx = Number(ageFilter.slice(1));
        return AGE_BUCKETS[bIdx]?.test(f.properties.age) ?? true;
      }),
    };
  }, [geoData, selectedAmphoe, selectedTambon, ageFilter]);

  const ageFilterLabel = useMemo(() => {
    if (ageFilter === 'ALL') return '';
    if (typeof ageFilter === 'number') return `อายุ ${ageFilter} สัปดาห์`;
    const idx = Number(ageFilter.slice(1));
    return AGE_BUCKETS[idx]?.label ?? '';
  }, [ageFilter]);

  const ageFilteredList = useMemo(() => {
    if (!filteredGeo || ageFilter === 'ALL') return [];
    const term = listSearch.trim().toLowerCase();
    const list = term
      ? filteredGeo.features.filter(
          (f) => f.properties.t.toLowerCase().includes(term) || f.properties.a.toLowerCase().includes(term),
        )
      : filteredGeo.features;
    return [...list].sort((a, b) => b.properties.r - a.properties.r);
  }, [filteredGeo, ageFilter, listSearch]);

  const ageFilteredTotalRai = useMemo(
    () => ageFilteredList.reduce((s, f) => s + f.properties.r, 0),
    [ageFilteredList],
  );
  // Zoom to filtered polygons when age filter changes
  useEffect(() => {
    if (selectedProv !== 'ALL') {
      setFitTick((t) => t + 1);
    }
  }, [ageFilter, selectedProv]);

  // Compute map bounds
  const mapBounds = useMemo(() => {
    if (viewMode === 'yard') {
      if (selectedYard?.latitude != null && selectedYard?.longitude != null) {
        const lat = Number(selectedYard.latitude);
        const lng = Number(selectedYard.longitude);
        const dLat = radiusKm / 110.574;
        const dLng = radiusKm / (111.32 * Math.cos((lat * Math.PI) / 180));
        return L.latLngBounds([
          [lat - dLat, lng - dLng],
          [lat + dLat, lng + dLng],
        ]);
      }
      if (yards.length) {
        return L.latLngBounds(yards.map((y) => [Number(y.latitude), Number(y.longitude)] as [number, number]));
      }
      return null;
    }
    if (selectedProv === 'ALL') {
      if (!provinces.length) return null;
      return L.latLngBounds(provinces.map((p) => p.center));
    }
    if (filteredGeo && filteredGeo.features.length > 0) {
      try {
        const b = L.geoJSON(filteredGeo).getBounds();
        if (b.isValid()) return b;
      } catch { /* fallback to province center */ }
    }
    if (activeProvObj) {
      const [lat, lng] = activeProvObj.center;
      return L.latLngBounds([
        [lat - 0.35, lng - 0.35],
        [lat + 0.35, lng + 0.35],
      ]);
    }
    return null;
  }, [viewMode, selectedYard, radiusKm, yards, selectedProv, provinces, filteredGeo, activeProvObj]);

  // Timeline series (for selected province or all)
  const timelineSeries = useMemo(() => {
    return dates.map((d) => {
      if (d.id === 'GISTDA_LIVE') {
        return { ...d, rai: gistdaStatus?.rai ?? 0, features: gistdaStatus?.plots ?? 0 };
      }
      const rai = activeProvObj
        ? activeProvObj.byDate[d.id]?.rai ?? 0
        : d.totalRai;
      const features = activeProvObj
        ? activeProvObj.byDate[d.id]?.features ?? 0
        : d.totalFeatures;
      return { ...d, rai, features };
    });
  }, [dates, activeProvObj, gistdaStatus]);

  const maxTimelineRai = useMemo(
    () => Math.max(1, ...timelineSeries.filter((s) => s.id !== 'GISTDA_LIVE').map((s) => s.rai)),
    [timelineSeries],
  );

  // Current & previous stats for KPI
  const curStats = useMemo(() => {
    if (!curDate) return { rai: 0, yield: 0, features: 0, diffRai: null as number | null, diffPct: null as number | null };
    if (curDate.id === 'GISTDA_LIVE') {
      return {
        rai: gistdaStatus?.rai ?? 0,
        yield: 0,
        features: gistdaStatus?.plots ?? 0,
        diffRai: null,
        diffPct: null,
      };
    }
    if (viewMode === 'yard' && selectedYard) {
      const rai = yardRadiusFiltered.reduce((s, x) => s + x.feature.properties.r, 0);
      const yld = yardRadiusFiltered.reduce((s, x) => s + x.feature.properties.y, 0);
      return {
        rai,
        yield: yld,
        features: yardRadiusFiltered.length,
        diffRai: null,
        diffPct: null,
      };
    }
    const curItem = timelineSeries[dateIdx];
    const prevItem = dateIdx > 0 ? timelineSeries[dateIdx - 1] : null;
    const yld = activeProvObj
      ? activeProvObj.byDate[curDate.id]?.yield ?? 0
      : provinces.reduce((s, p) => s + (p.byDate[curDate.id]?.yield ?? 0), 0);
    const diffRai = prevItem ? curItem.rai - prevItem.rai : null;
    const diffPct = prevItem && prevItem.rai > 0 ? ((curItem.rai - prevItem.rai) / prevItem.rai) * 100 : null;
    return {
      rai: curItem?.rai ?? 0,
      yield: yld,
      features: curItem?.features ?? 0,
      diffRai,
      diffPct,
    };
  }, [curDate, dateIdx, timelineSeries, activeProvObj, provinces]);

  // Breakdown list (provinces when ALL, amphoes when province selected)
  // When in GISTDA_LIVE mode and zoomed out, fall back to the latest static round so the list isn't blank
  const breakdownDate = useMemo(() => {
    if (!curDate) return null;
    if (curDate.id === 'GISTDA_LIVE') {
      return dates.length >= 2 ? dates[dates.length - 2] : null;
    }
    return curDate;
  }, [curDate, dates]);

  const breakdownPrevDate = useMemo(() => {
    if (!breakdownDate) return null;
    const i = dates.findIndex((d) => d.id === breakdownDate.id);
    return i > 0 ? dates[i - 1] : null;
  }, [breakdownDate, dates]);

  const breakdownRows = useMemo(() => {
    if (!breakdownDate) return [];
    if (!activeProvObj) {
      return provinces
        .map((p) => {
          const cur = p.byDate[breakdownDate.id];
          const prev = breakdownPrevDate ? p.byDate[breakdownPrevDate.id] : undefined;
          const rai = cur?.rai ?? 0;
          const prevRai = prev?.rai ?? 0;
          const diffPct = prev && prevRai > 0 ? ((rai - prevRai) / prevRai) * 100 : null;
          return { key: p.code, name: p.name, rai, features: cur?.features ?? 0, diffPct };
        })
        .filter((r) => r.rai > 0)
        .sort((a, b) => b.rai - a.rai);
    }
    const curAmphoes = activeProvObj.byDate[breakdownDate.id]?.amphoes ?? {};
    const prevAmphoes = breakdownPrevDate ? activeProvObj.byDate[breakdownPrevDate.id]?.amphoes ?? {} : {};
    return Object.entries(curAmphoes)
      .map(([name, st]) => {
        const prevRai = prevAmphoes[name]?.rai ?? 0;
        const diffPct = breakdownPrevDate && prevRai > 0 ? ((st.rai - prevRai) / prevRai) * 100 : null;
        return { key: name, name, rai: st.rai, features: st.features, diffPct };
      })
      .sort((a, b) => b.rai - a.rai);
  }, [breakdownDate, breakdownPrevDate, activeProvObj, provinces]);

  const gistdaSortedList = useMemo(
    () => [...gistdaFeatures].sort((a, b) => b.rai - a.rai),
    [gistdaFeatures],
  );

  const maxRowRai = useMemo(() => Math.max(1, ...breakdownRows.map((r) => r.rai)), [breakdownRows]);
  const maxTambonRai = useMemo(() => Math.max(1, ...tambonOptions.map((t) => t.rai)), [tambonOptions]);

  if (sumErr) {
    return (
      <div className="p-6">
        <div className="rounded-2xl border border-red-200 bg-red-50 p-6 text-center text-red-700">
          โหลดข้อมูลพื้นที่มันสำปะหลังไม่สำเร็จ: {sumErr}
        </div>
      </div>
    );
  }

  if (!summary) {
    return (
      <div className="grid h-96 place-items-center text-neutral-500">
        <div className="flex items-center gap-2 text-sm">
          <Loader2 className="animate-spin" size={18} />
          <span>กำลังโหลดข้อมูลไทม์ไลน์พื้นที่มันสำปะหลัง…</span>
        </div>
      </div>
    );
  }

  const geoKey = `${curDate?.id ?? ''}|${selectedProv}|${selectedAmphoe}|${selectedTambon}|${colorMode}|${ageFilter}|${filteredGeo?.features.length ?? 0}`;

  return (
    <div className="mx-auto max-w-[1600px] space-y-4 p-4 sm:p-6">
      {/* Header + Filters */}
      <div className="flex flex-col gap-3 rounded-2xl border border-neutral-200 bg-white p-4 shadow-sm lg:flex-row lg:items-center lg:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <span className="grid h-9 w-9 place-items-center rounded-xl bg-emerald-50 text-emerald-700">
              <CalendarRange size={20} />
            </span>
            <div>
              <h1 className="text-lg font-extrabold text-neutral-900 sm:text-xl">
                ไทม์ไลน์พื้นที่ปลูกมันสำปะหลัง (40 ม.)
              </h1>
              <p className="text-xs text-neutral-500">
                ติดตามการเปลี่ยนแปลงพื้นที่ปลูกย้อนหลังตามรอบวันที่ · ครอบคลุม {provinces.length} จังหวัด
              </p>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Mode Tabs */}
          <div className="flex items-center gap-1 rounded-xl border border-neutral-200 bg-neutral-100 p-1 text-xs font-bold">
            <button
              type="button"
              onClick={() => { setViewMode('province'); setPicked(null); setAgeFilter('ALL'); setFitTick((t) => t + 1); }}
              className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 transition ${
                viewMode === 'province' ? 'bg-white text-emerald-700 shadow-sm' : 'text-neutral-600 hover:text-neutral-900'
              }`}
            >
              <MapPin size={13} />
              รายจังหวัด
            </button>
            <button
              type="button"
              onClick={() => { setViewMode('yard'); setPicked(null); setAgeFilter('ALL'); setFitTick((t) => t + 1); }}
              className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 transition ${
                viewMode === 'yard' ? 'bg-white text-amber-700 shadow-sm' : 'text-neutral-600 hover:text-neutral-900'
              }`}
            >
              <Crosshair size={13} />
              รัศมีรอบลาน
            </button>
          </div>

          {viewMode === 'province' ? (
            <>
              {/* Searchable Province Selector */}
              <ProvincePicker
                provinces={provinces}
                value={selectedProv}
                onChange={setSelectedProv}
                curDateId={curDate?.id ?? ''}
              />

              {/* Amphoe Selector when province is chosen */}
              {activeProvObj && (
                <select
                  value={selectedAmphoe}
                  onChange={(e) => {
                    setSelectedAmphoe(e.target.value);
                    setSelectedTambon('ALL');
                    setFitTick((t) => t + 1);
                  }}
                  className="rounded-xl border border-neutral-200 bg-neutral-50 px-3 py-1.5 text-sm font-semibold text-neutral-700 outline-none"
                  aria-label="เลือกอำเภอ"
                >
                  <option value="ALL">ทุกอำเภอ ({breakdownRows.length} อำเภอ)</option>
                  {breakdownRows.map((a) => (
                    <option key={a.key} value={a.key}>
                      อ.{a.name} ({fmtNum(a.rai)} ไร่)
                    </option>
                  ))}
                </select>
              )}

              {/* Tambon Selector when province is chosen */}
              {activeProvObj && tambonOptions.length > 0 && (
                <select
                  value={selectedTambon}
                  onChange={(e) => {
                    setSelectedTambon(e.target.value);
                    setFitTick((t) => t + 1);
                  }}
                  className="rounded-xl border border-neutral-200 bg-neutral-50 px-3 py-1.5 text-sm font-semibold text-neutral-700 outline-none"
                  aria-label="เลือกตำบล"
                >
                  <option value="ALL">ทุกตำบล ({tambonOptions.length} ตำบล)</option>
                  {tambonOptions.map((tb) => (
                    <option key={`${tb.name}|${tb.amphoe}`} value={tb.name}>
                      ต.{tb.name}{selectedAmphoe === 'ALL' ? ` (อ.${tb.amphoe})` : ''} · {fmtNum(tb.rai)} ไร่
                    </option>
                  ))}
                </select>
              )}
            </>
          ) : (
            <>
              {/* Network Filter (ทุกหมวดหมู่) */}
              <div className="flex flex-wrap items-center gap-1 rounded-xl border border-neutral-200 bg-neutral-50 p-1 text-xs font-bold">
                {(['ALL', ...yardNetworkOptions] as const).map((net) => {
                  const active = yardNetwork === net;
                  const c = net === 'ALL' ? '#1f2937' : yardCatColor(net);
                  return (
                    <button
                      key={net}
                      type="button"
                      onClick={() => {
                        setYardNetwork(net);
                        if (selectedYardId && net !== 'ALL') {
                          const cur = yards.find((y) => y.yard_id === selectedYardId);
                          if (cur && (cur.network_type || 'ไม่ทราบสถานะ') !== net) {
                            setSelectedYardId('');
                            setPicked(null);
                          }
                        }
                        setFitTick((t) => t + 1);
                      }}
                      style={active ? { backgroundColor: c, color: '#ffffff' } : undefined}
                      className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 transition ${
                        active ? 'shadow-sm' : 'text-neutral-600 hover:bg-neutral-200/60'
                      }`}
                    >
                      {net !== 'ALL' && (
                        <span
                          className="h-2 w-2 rounded-full"
                          style={{ backgroundColor: active ? '#ffffff' : c }}
                        />
                      )}
                      <span>{net === 'ALL' ? 'ทั้งหมด' : net}</span>
                    </button>
                  );
                })}
              </div>

              {/* Searchable Yard Selector + Radius Control */}
              <YardPicker
                yards={filteredYards}
                value={selectedYardId}
                onChange={pickYard}
                loading={yardsLoading}
              />

              <div className="flex items-center gap-1.5 rounded-xl border border-neutral-200 bg-neutral-50 px-2.5 py-1 text-xs font-bold text-neutral-700">
                <span>รัศมี:</span>
                {[5, 10, 20, 30, 50].map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => setRadiusKm(r)}
                    className={`rounded-lg px-2 py-0.5 transition ${
                      radiusKm === r ? 'bg-amber-600 text-white shadow-sm' : 'hover:bg-neutral-200/70'
                    }`}
                  >
                    {r}
                  </button>
                ))}
                <input
                  type="number"
                  min={1}
                  max={100}
                  value={radiusKm}
                  onChange={(e) => setRadiusKm(Math.max(1, Math.min(100, Number(e.target.value) || 10)))}
                  aria-label="กำหนดรัศมี (กม.)"
                  className="w-12 rounded-lg border border-neutral-200 bg-white px-1.5 py-0.5 text-center text-xs font-bold outline-none"
                />
                <span>กม.</span>
              </div>
            </>
          )}

          {/* Color Mode */}
          {((viewMode === 'province' && selectedProv !== 'ALL') || (viewMode === 'yard' && selectedYard)) && (
            <div className="flex items-center gap-1 rounded-xl border border-neutral-200 bg-neutral-50 p-1 text-xs font-semibold">
              <button
                type="button"
                onClick={() => setColorMode('age')}
                className={`rounded-lg px-2.5 py-1 transition ${colorMode === 'age' ? 'bg-white text-emerald-700 shadow-sm' : 'text-neutral-500 hover:text-neutral-800'}`}
              >
                สีตามอายุ
              </button>
              <button
                type="button"
                onClick={() => setColorMode('product')}
                className={`rounded-lg px-2.5 py-1 transition ${colorMode === 'product' ? 'bg-white text-emerald-700 shadow-sm' : 'text-neutral-500 hover:text-neutral-800'}`}
              >
                สีตามผลผลิต/ไร่
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={() => setFitTick((t) => t + 1)}
            title="ซูมให้เห็นทั้งหมด"
            className="inline-flex items-center gap-1 rounded-xl border border-neutral-200 bg-white px-2.5 py-1.5 text-xs font-bold text-neutral-700 hover:bg-neutral-50"
          >
            <Maximize size={14} />
          </button>
        </div>
      </div>

      {/* KPI + Interactive Timeline Bar */}
      <div className="grid gap-4 lg:grid-cols-12">
        {/* KPI Card */}
        <div className={`flex flex-col justify-between rounded-2xl border p-4 shadow-sm lg:col-span-4 ${
          isLiveGistda ? 'border-sky-200 bg-sky-50/40' : 'border-neutral-200 bg-white'
        }`}>
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="flex flex-wrap items-center gap-1.5 text-xs font-semibold text-neutral-500">
                <span>
                  {viewMode === 'yard'
                    ? selectedYard
                      ? `${selectedYard.yard_name ?? selectedYard.yard_id} (รัศมี ${radiusKm} กม.)`
                      : `โหมดรัศมีรอบลาน (${yards.length} ลาน)`
                    : activeProvObj
                      ? `จังหวัด${activeProvObj.name}`
                      : 'รวมทุกจังหวัด'}{' '}
                  · {curDate?.fullLabel}
                </span>
                {isLiveGistda && (
                  <span className="rounded-md bg-sky-600 px-1.5 py-0.5 text-[10px] font-extrabold text-white">
                    GISTDA API ล่าสุด
                  </span>
                )}
              </div>
              <div className="mt-1 text-2xl font-black text-neutral-900 sm:text-3xl">
                {fmtNum(curStats.rai)} <span className="text-sm font-bold text-neutral-500">ไร่</span>
              </div>
              {isLiveGistda && (
                <div className="mt-0.5 text-[11px] font-semibold text-sky-700">
                  {gistdaStatus?.state === 'ok'
                    ? `เฉพาะพื้นที่ในกรอบแผนที่ · อัปเดต ${gistdaStatus.update ? fmtThShortDate(gistdaStatus.update) : 'ล่าสุด'}${gistdaStatus.stale ? ' (สำเนาสำรอง)' : ''}`
                    : gistdaStatus?.state === 'loading'
                      ? `กำลังดึงข้อมูลจาก GISTDA (${gistdaStatus.done ?? 0}/${gistdaStatus.total ?? 0} ช่อง)…`
                      : `ซูมเข้าระดับ ${GISTDA_MIN_ZOOM}+ เพื่อดึงข้อมูล GISTDA อัตโนมัติ`}
                </div>
              )}
            </div>
            {curStats.diffPct !== null && (
              <span
                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-bold ${
                  curStats.diffPct >= 0
                    ? 'bg-emerald-50 text-emerald-700'
                    : 'bg-rose-50 text-rose-700'
                }`}
              >
                {curStats.diffPct >= 0 ? <TrendingUp size={13} /> : <TrendingDown size={13} />}
                {curStats.diffPct >= 0 ? '+' : ''}
                {curStats.diffPct.toFixed(1)}%
              </span>
            )}
          </div>

          <div className="mt-3 grid grid-cols-2 gap-2 border-t border-neutral-100 pt-3 text-xs">
            <div>
              <div className="text-neutral-400">ผลผลิตคาดการณ์</div>
              <div className="font-bold text-neutral-800">{fmtNum(curStats.yield)} ตัน</div>
            </div>
            <div>
              <div className="text-neutral-400">จำนวนกลุ่มแปลง</div>
              <div className="font-bold text-neutral-800">{fmtNum(curStats.features)} แปลง</div>
            </div>
          </div>
        </div>

        {/* Timeline Controls + Bar Chart */}
        <div className="flex flex-col justify-between rounded-2xl border border-neutral-200 bg-white p-4 shadow-sm lg:col-span-8">
          <div className="mb-2 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setPlaying((p) => !p)}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold text-white shadow-sm transition ${
                  playing ? 'bg-amber-600 hover:bg-amber-500' : 'bg-emerald-600 hover:bg-emerald-500'
                }`}
              >
                {playing ? <Pause size={14} /> : <Play size={14} />}
                {playing ? 'หยุด' : 'เล่นไทม์ไลน์'}
              </button>
              <button
                type="button"
                onClick={() => { setPlaying(false); setDateIdx((i) => Math.max(0, i - 1)); }}
                disabled={dateIdx === 0}
                className="rounded-lg border border-neutral-200 p-1.5 text-neutral-600 hover:bg-neutral-50 disabled:opacity-40"
                aria-label="รอบก่อนหน้า"
              >
                <ChevronLeft size={16} />
              </button>
              <button
                type="button"
                onClick={() => { setPlaying(false); setDateIdx((i) => Math.min(dates.length - 1, i + 1)); }}
                disabled={dateIdx === dates.length - 1}
                className="rounded-lg border border-neutral-200 p-1.5 text-neutral-600 hover:bg-neutral-50 disabled:opacity-40"
                aria-label="รอบถัดไป"
              >
                <ChevronRight size={16} />
              </button>
            </div>
            <div className="text-xs font-semibold text-neutral-500">
              รอบที่ {dateIdx + 1} / {dates.length} · คลิกแท่งเพื่อเลือกวันที่
            </div>
          </div>

          <div
            className="grid items-end gap-1.5 pt-2"
            style={{ gridTemplateColumns: `repeat(${Math.max(1, timelineSeries.length)}, minmax(0, 1fr))` }}
          >
            {timelineSeries.map((item, idx) => {
              const active = idx === dateIdx;
              const isLive = item.id === 'GISTDA_LIVE';
              const pct = isLive ? 68 : Math.max(12, Math.round((item.rai / maxTimelineRai) * 100));
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => { setPlaying(false); setDateIdx(idx); }}
                  className={`group flex flex-col items-center gap-1 rounded-xl p-1.5 transition ${
                    active
                      ? isLive
                        ? 'bg-sky-50 ring-2 ring-sky-500'
                        : 'bg-emerald-50 ring-2 ring-emerald-500'
                      : 'hover:bg-neutral-50'
                  }`}
                >
                  <span className={`text-[10px] font-bold ${isLive ? 'text-sky-600' : 'text-neutral-500 group-hover:text-neutral-800'}`}>
                    {isLive
                      ? 'GISTDA'
                      : item.rai >= 1_000_000
                        ? `${(item.rai / 1_000_000).toFixed(2)}M`
                        : item.rai >= 1_000
                          ? `${Math.round(item.rai / 1_000)}k`
                          : fmtNum(item.rai)}
                  </span>
                  <div className="flex h-14 w-full items-end justify-center">
                    <div
                      style={{ height: `${pct}%` }}
                      className={`w-full max-w-[36px] rounded-t-md transition-all ${
                        isLive
                          ? active
                            ? 'bg-sky-600'
                            : 'bg-sky-200 group-hover:bg-sky-400'
                          : active
                            ? 'bg-emerald-600'
                            : 'bg-emerald-200 group-hover:bg-emerald-400'
                      }`}
                    />
                  </div>
                  <span className={`text-[11px] font-bold ${
                    active
                      ? isLive
                        ? 'text-sky-800'
                        : 'text-emerald-800'
                      : isLive
                        ? 'text-sky-700'
                        : 'text-neutral-600'
                  }`}>
                    {item.label}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Main Map + Breakdown Sidebar */}
      <div className="grid gap-4 lg:grid-cols-12">
        {/* Map Container */}
        <section ref={mapSectionRef} className="overflow-hidden rounded-2xl border border-neutral-200 bg-white shadow-sm lg:col-span-8">
          <div className="relative h-[68vh] min-h-[440px] w-full">
            <MapContainer center={[15.8, 102.8]} zoom={6} className="h-full w-full" preferCanvas>
              <TileLayer
                key={basemap}
                url={BASEMAPS[basemap].url}
                maxZoom={BASEMAPS[basemap].maxZoom}
                attribution={BASEMAPS[basemap].attribution}
              />
              {basemap === 's2' && curDate && (
                <Sentinel2Layer dateId={curDate.id} onStatus={setS2Status} />
              )}

              {/* Mode 1: All Provinces Overview (CircleMarkers) — static rounds */}
              {viewMode === 'province' &&
                !isLiveGistda &&
                selectedProv === 'ALL' &&
                curDate &&
                provinces.map((p) => {
                  const st = p.byDate[curDate.id];
                  if (!st || st.rai <= 0) return null;
                  const prevSt = prevDate ? p.byDate[prevDate.id] : undefined;
                  const diffPct = prevSt && prevSt.rai > 0 ? ((st.rai - prevSt.rai) / prevSt.rai) * 100 : null;
                  const radius = Math.max(7, Math.min(28, Math.sqrt(st.rai / 1200)));
                  const fillColor =
                    diffPct === null ? '#10b981' : diffPct >= 0 ? '#16a34a' : '#e11d48';
                  return (
                    <CircleMarker
                      key={`${curDate.id}-${p.code}`}
                      center={p.center}
                      radius={radius}
                      pathOptions={{
                        color: '#ffffff',
                        weight: 1.5,
                        fillColor,
                        fillOpacity: 0.78,
                      }}
                      eventHandlers={{
                        click: () => setSelectedProv(p.code),
                      }}
                    >
                      <Tooltip direction="top" sticky>
                        <div className="text-xs">
                          <div className="font-bold">จ.{p.name}</div>
                          <div>พื้นที่: {fmtNum(st.rai)} ไร่ ({fmtNum(st.features)} แปลง)</div>
                          {diffPct !== null && (
                            <div className={diffPct >= 0 ? 'text-emerald-700' : 'text-rose-700'}>
                              เทียบ {prevDate?.label}: {diffPct >= 0 ? '+' : ''}{diffPct.toFixed(1)}%
                            </div>
                          )}
                          <div className="mt-0.5 text-[10px] text-neutral-500">คลิกเพื่อดูแปลงในจังหวัด</div>
                        </div>
                      </Tooltip>
                    </CircleMarker>
                  );
                })}

              {/* Mode 2: Province Polygons (GeoJSON) — static rounds */}
              {viewMode === 'province' && !isLiveGistda && selectedProv !== 'ALL' && filteredGeo && (
                <GeoJSON
                  key={geoKey}
                  data={filteredGeo}
                  style={(feature) => {
                    const props = feature?.properties as FeatureProps | undefined;
                    const c = props ? colorOfFeature(props, colorMode) : '#16a34a';
                    return {
                      color: c,
                      weight: 1,
                      fillColor: c,
                      fillOpacity: 0.55,
                    };
                  }}
                  onEachFeature={(feature, layer) => {
                    const props = feature.properties as FeatureProps;
                    layer.bindTooltip(
                      `<div style="font-size:12px">
                        <b>ต.${props.t} อ.${props.a}</b><br/>
                        พื้นที่: <b>${fmtNum(props.r, 1)}</b> ไร่ · อายุ ${props.age} สัปดาห์<br/>
                        ปลูก: ${props.sn || props.sd}<br/>
                        เก็บเกี่ยว: ${props.hn || props.hd}
                      </div>`,
                      { sticky: true },
                    );
                    layer.on('click', () => setPicked(props));
                  }}
                />
              )}

              {/* Mode 2b: Yard Radius Mode (Yards Pins + Radius Circle + Nearby Polygons) */}
              {viewMode === 'yard' &&
                filteredYards.map((y) => {
                  const isSel = y.yard_id === selectedYardId;
                  if (selectedYard && !isSel) return null;
                  const netColor = yardCatColor(y.network_type);
                  return (
                    <CircleMarker
                      key={y.yard_id}
                      center={[Number(y.latitude), Number(y.longitude)]}
                      radius={isSel ? 9 : 6}
                      pathOptions={{
                        color: '#ffffff',
                        weight: 2,
                        fillColor: netColor,
                        fillOpacity: 1,
                      }}
                      eventHandlers={{
                        click: () => pickYard(y.yard_id),
                      }}
                    >
                      <Tooltip direction="top" sticky>
                        <div className="text-xs">
                          <div className="font-bold">{y.yard_name ?? y.yard_id}</div>
                          <div>{[y.district ? `อ.${y.district}` : '', y.province ? `จ.${y.province}` : ''].filter(Boolean).join(' ')}</div>
                          {y.network_type && <div className="text-neutral-500">{y.network_type}</div>}
                          {!isSel && <div className="mt-0.5 text-[10px] text-amber-700">คลิกเพื่อดูแปลงมันในรัศมี</div>}
                        </div>
                      </Tooltip>
                    </CircleMarker>
                  );
                })}

              {viewMode === 'yard' && selectedYard && (
                <Circle
                  center={[Number(selectedYard.latitude), Number(selectedYard.longitude)]}
                  radius={radiusKm * 1000}
                  pathOptions={{
                    color: '#d97706',
                    weight: 2,
                    dashArray: '6 4',
                    fillColor: '#f59e0b',
                    fillOpacity: 0.06,
                  }}
                />
              )}

              {viewMode === 'yard' && !isLiveGistda && selectedYard && yardRadiusGeo && (
                <GeoJSON
                  key={`yard|${curDate?.id}|${selectedYardId}|${radiusKm}|${colorMode}|${ageFilter}|${yardRadiusGeo.features.length}`}
                  data={yardRadiusGeo}
                  style={(feature) => {
                    const props = feature?.properties as FeatureProps | undefined;
                    const c = props ? colorOfFeature(props, colorMode) : '#16a34a';
                    return {
                      color: c,
                      weight: 1,
                      fillColor: c,
                      fillOpacity: 0.6,
                    };
                  }}
                  onEachFeature={(feature, layer) => {
                    const props = feature.properties as FeatureProps;
                    const fc = featureCenter(feature as CassavaFeature);
                    const dist = fc
                      ? haversineKm([Number(selectedYard.latitude), Number(selectedYard.longitude)], fc)
                      : null;
                    layer.bindTooltip(
                      `<div style="font-size:12px">
                        <b>ต.${props.t} อ.${props.a}</b>${dist != null ? ` · <b style="color:#b45309">${dist.toFixed(1)} กม.</b>` : ''}<br/>
                        พื้นที่: <b>${fmtNum(props.r, 1)}</b> ไร่ · อายุ ${props.age} สัปดาห์<br/>
                        ปลูก: ${props.sn || props.sd}<br/>
                        เก็บเกี่ยว: ${props.hn || props.hd}
                      </div>`,
                      { sticky: true },
                    );
                    layer.on('click', () => setPicked(props));
                  }}
                />
              )}

              {/* Mode 3: Live GISTDA API round */}
              {isLiveGistda && (
                <GistdaLayer
                  round={gistdaLatestDate ? { date: gistdaLatestDate, latest: true } : undefined}
                  onStatus={setGistdaStatus}
                  onFeatures={setGistdaFeatures}
                  color="#ea580c"
                  interactive
                />
              )}

              <FitBounds bounds={mapBounds} fitTick={fitTick} />
              <FocusFeatureBounds bounds={focusBounds} tick={focusTick} />
              <FlyToLocation pos={myPos} locTick={locTick} />
              <ZoomToMinLevel minZoom={GISTDA_MIN_ZOOM} tick={zoomInTick} />
              {myPos && (
                <>
                  <CircleMarker
                    center={myPos}
                    radius={16}
                    pathOptions={{ color: '#0284c7', weight: 1, fillColor: '#38bdf8', fillOpacity: 0.25 }}
                  />
                  <CircleMarker
                    center={myPos}
                    radius={6}
                    pathOptions={{ color: '#ffffff', weight: 2, fillColor: '#0284c7', fillOpacity: 1 }}
                  >
                    <Tooltip direction="top">ตำแหน่งปัจจุบันของคุณ</Tooltip>
                  </CircleMarker>
                </>
              )}
              <ResizeObserverHelper dep={`${selectedProv}|${picked ? 1 : 0}`} />
            </MapContainer>

            {/* Loading Overlay */}
            {(geoLoading || yardGeoLoading) && (
              <div className="pointer-events-none absolute inset-0 z-[500] grid place-items-center bg-black/20 backdrop-blur-[1px]">
                <div className="flex items-center gap-2 rounded-xl bg-white px-4 py-2.5 text-sm font-bold text-neutral-800 shadow-lg">
                  <Loader2 size={16} className="animate-spin text-emerald-600" />
                  {yardGeoLoading
                    ? `กำลังค้นหาแปลงในรัศมี ${radiusKm} กม. รอบ${selectedYard?.yard_name ?? 'ลาน'}…`
                    : `กำลังโหลดแปลง จ.${activeProvObj?.name}…`}
                </div>
              </div>
            )}

            {/* Error Overlay */}
            {geoErr && (
              <div className="absolute left-4 top-4 z-[500] rounded-xl border border-red-200 bg-white px-3 py-2 text-xs font-bold text-red-600 shadow">
                โหลด GeoJSON ไม่สำเร็จ: {geoErr}
              </div>
            )}

            {/* Top-Right Map Controls: Basemap + Current Location + Sentinel-2 Status */}
            <div className="absolute right-3 top-3 z-[500] flex flex-col items-end gap-1.5">
              <div className="flex flex-wrap items-center justify-end gap-1.5">
                <div className="inline-flex items-center gap-1.5 rounded-xl border border-neutral-200 bg-white/95 px-2.5 py-1.5 text-xs font-bold text-neutral-700 shadow-md backdrop-blur">
                  {basemap === 'sat' || basemap === 's2' ? (
                    <Satellite size={14} className="text-sky-600" />
                  ) : (
                    <MapIcon size={14} className="text-emerald-600" />
                  )}
                  <select
                    value={basemap}
                    onChange={(e) => setBasemap(e.target.value as BasemapId)}
                    aria-label="เลือก Basemap"
                    className="bg-transparent text-xs font-bold text-neutral-700 outline-none"
                  >
                    {(Object.entries(BASEMAPS) as [BasemapId, (typeof BASEMAPS)[BasemapId]][]).map(([id, bm]) => (
                      <option key={id} value={id}>
                        {bm.label}
                      </option>
                    ))}
                  </select>
                </div>

                <button
                  type="button"
                  onClick={locateMe}
                  disabled={locating}
                  title="ไปยังตำแหน่งปัจจุบัน"
                  className="inline-flex items-center gap-1.5 rounded-xl border border-neutral-200 bg-white/95 px-2.5 py-1.5 text-xs font-bold text-neutral-700 shadow-md backdrop-blur hover:bg-white disabled:opacity-50"
                >
                  {locating ? <Loader2 size={14} className="animate-spin text-sky-600" /> : <LocateFixed size={14} className="text-sky-600" />}
                  <span className="hidden sm:inline">ตำแหน่งปัจจุบัน</span>
                </button>
              </div>

              {basemap === 's2' && s2Status.text && (
                <div className="pointer-events-none flex items-center gap-1.5 rounded-xl border border-sky-200 bg-white/95 px-3 py-1.5 text-xs font-bold text-sky-800 shadow-md backdrop-blur">
                  {s2Status.loading ? (
                    <Loader2 size={13} className="animate-spin text-sky-600" />
                  ) : (
                    <Satellite size={13} className="text-sky-600" />
                  )}
                  <span>{s2Status.text}</span>
                </div>
              )}

              {isLiveGistda && gistdaStatus && (
                <div className="flex items-center gap-2 rounded-xl border border-orange-200 bg-white/95 px-3 py-1.5 text-xs font-bold text-orange-800 shadow-md backdrop-blur">
                  {gistdaStatus.state === 'loading' && (
                    <>
                      <Loader2 size={13} className="animate-spin text-orange-600" />
                      <span>กำลังดึง GISTDA ล่าสุด ({gistdaStatus.done ?? 0}/{gistdaStatus.total ?? 0})…</span>
                    </>
                  )}
                  {gistdaStatus.state === 'zoom' && (
                    <>
                      <span>ซูมเข้า (ระดับ {GISTDA_MIN_ZOOM}+) เพื่อดึง GISTDA ล่าสุด</span>
                      <button
                        type="button"
                        onClick={() => setZoomInTick((t) => t + 1)}
                        className="rounded-lg bg-orange-600 px-2 py-0.5 text-[11px] font-bold text-white hover:bg-orange-500"
                      >
                        ซูมเข้า
                      </button>
                    </>
                  )}
                  {gistdaStatus.state === 'ok' && (
                    <span>
                      GISTDA ล่าสุด: {fmtNum(gistdaStatus.rai)} ไร่
                      {gistdaStatus.update ? ` (อัปเดต ${fmtThShortDate(gistdaStatus.update)})` : ''}
                    </span>
                  )}
                  {(gistdaStatus.state === 'down' || gistdaStatus.state === 'error') && (
                    <>
                      <span className="text-rose-700">
                        {gistdaStatus.state === 'down' ? 'GISTDA ขัดข้องชั่วคราว' : 'ดึง GISTDA ไม่สำเร็จ'}
                      </span>
                      {gistdaStatus.retry && (
                        <button
                          type="button"
                          onClick={gistdaStatus.retry}
                          className="rounded-lg bg-rose-600 px-2 py-0.5 text-[11px] font-bold text-white hover:bg-rose-500"
                        >
                          ลองใหม่
                        </button>
                      )}
                    </>
                  )}
                </div>
              )}
            </div>

            {/* Bottom-Left Map Overlay: Selected Feature Card + Compact Age Filter Box */}
            <div className="absolute bottom-3 left-3 z-[500] flex max-w-[260px] flex-col gap-2">
              {picked && (
                <div className="rounded-xl border border-neutral-200 bg-white/95 p-3 text-xs shadow-lg backdrop-blur">
                  <div className="flex items-start justify-between gap-2">
                    <div className="font-extrabold text-neutral-900">
                      ต.{picked.t} อ.{picked.a}
                    </div>
                    <button
                      type="button"
                      onClick={() => setPicked(null)}
                      className="text-neutral-400 hover:text-neutral-700"
                    >
                      ✕
                    </button>
                  </div>
                  <div className="mt-1.5 space-y-0.5 text-neutral-600">
                    <div>พื้นที่ปลูก: <b className="text-neutral-900">{fmtNum(picked.r, 2)} ไร่</b></div>
                    <div>ผลผลิตคาดการณ์: <b className="text-neutral-900">{fmtNum(picked.y, 1)} ตัน</b> ({picked.p.toFixed(2)} ตัน/ไร่)</div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span>อายุ: <b className="text-neutral-900">{picked.age} สัปดาห์</b></span>
                      <button
                        type="button"
                        onClick={() => setAgeFilter((cur) => (cur === picked.age ? 'ALL' : picked.age))}
                        className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold transition ${
                          ageFilter === picked.age
                            ? 'bg-emerald-600 text-white'
                            : 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                        }`}
                      >
                        {ageFilter === picked.age ? 'เฉพาะอายุนี้ (คลิกยกเลิก)' : `ดูเฉพาะ ${picked.age} สัปดาห์`}
                      </button>
                    </div>
                    <div>ช่วงปลูก: {picked.sn || picked.sd}</div>
                    <div>ช่วงเก็บเกี่ยว: {picked.hn || picked.hd}</div>
                  </div>
                </div>
              )}

              {!isLiveGistda && ((viewMode === 'province' && selectedProv !== 'ALL') || (viewMode === 'yard' && selectedYard)) && colorMode === 'age' && (
                <div className="w-fit min-w-[210px] rounded-xl border border-neutral-200 bg-white/95 p-2 text-[11px] shadow-md backdrop-blur">
                  <div className="mb-1 flex items-center justify-between gap-2 px-0.5">
                    <span className="inline-flex items-center gap-1 font-extrabold text-neutral-700">
                      <Layers size={12} className="text-emerald-600" />
                      อายุต้นมัน
                    </span>
                    {ageFilter !== 'ALL' && (
                      <button
                        type="button"
                        onClick={() => setAgeFilter('ALL')}
                        className="text-[10px] font-bold text-emerald-700 hover:underline"
                      >
                        ทั้งหมด
                      </button>
                    )}
                  </div>

                  <div className="flex flex-col gap-1">
                    {AGE_BUCKETS.map((b, idx) => {
                      const key = `b${idx}` as 'b0' | 'b1' | 'b2';
                      const active = ageFilter === key;
                      return (
                        <button
                          key={b.label}
                          type="button"
                          onClick={() => setAgeFilter((cur) => (cur === key ? 'ALL' : key))}
                          className={`flex items-center justify-between gap-2 rounded-lg px-1.5 py-1 text-left transition ${
                            active
                              ? 'bg-emerald-50 font-bold text-emerald-900 ring-1 ring-emerald-400'
                              : 'text-neutral-700 hover:bg-neutral-100/80'
                          }`}
                        >
                          <span className="inline-flex items-center gap-1.5 truncate">
                            <span className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ backgroundColor: b.color }} />
                            <span className="truncate">{b.label}</span>
                          </span>
                          <span className="shrink-0 text-[10px] text-neutral-500">
                            {fmtNum(ageStats.bucketRai[idx] ?? 0)} ไร่
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  {ageStats.weeks.length > 0 && (
                    <select
                      value={typeof ageFilter === 'number' ? String(ageFilter) : ''}
                      onChange={(e) => setAgeFilter(e.target.value ? Number(e.target.value) : 'ALL')}
                      aria-label="เลือกอายุเฉพาะสัปดาห์"
                      className="mt-1.5 w-full rounded-lg border border-neutral-200 bg-neutral-50 px-1.5 py-1 text-[11px] font-semibold text-neutral-700 outline-none"
                    >
                      <option value="">รายสัปดาห์ (ทั้งหมด)…</option>
                      {ageStats.weeks.map((w) => (
                        <option key={w.age} value={w.age}>
                          {w.age} สัปดาห์ ({fmtNum(w.rai)} ไร่)
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Legend */}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-neutral-100 px-4 py-2.5 text-xs text-neutral-600">
            {isLiveGistda ? (
              <>
                <span className="inline-flex items-center gap-1.5 font-bold text-orange-700">
                  <span className="h-3 w-3 rounded-sm bg-[#ea580c]" />
                  พื้นที่ปลูกมันสำปะหลังรอบล่าสุด (ดึงอัตโนมัติจาก GISTDA API 40 ม.)
                </span>
                <span className="text-neutral-400">· แสดงผลเฉพาะบริเวณที่ซูมดู (ระดับ {GISTDA_MIN_ZOOM}+)</span>
              </>
            ) : viewMode === 'yard' ? (
              !selectedYard ? (
                <>
                  <span className="font-bold text-neutral-700">หมวดหมู่ลาน:</span>
                  {yardNetworkOptions.map((net) => (
                    <span key={net} className="inline-flex items-center gap-1.5">
                      <span className="h-3 w-3 rounded-full" style={{ backgroundColor: yardCatColor(net) }} />
                      {net}
                    </span>
                  ))}
                  <span className="text-neutral-400">· คลิกหมุดลานเพื่อดูแปลงมันในรัศมี</span>
                </>
              ) : colorMode === 'age' ? (
                <span className="text-neutral-500">
                  แสดงแปลงมันในรัศมี <b>{radiusKm} กม.</b> รอบลาน · คลิกกล่อง <b>อายุต้นมัน</b> มุมซ้ายล่างเพื่อกรองอายุได้
                </span>
              ) : (
                <>
                  <span className="inline-flex items-center gap-1 font-bold text-neutral-700">
                    <Layers size={13} />
                    ผลผลิตคาดการณ์:
                  </span>
                  {PROD_BUCKETS.map((b) => (
                    <span key={b.label} className="inline-flex items-center gap-1.5">
                      <span className="h-3 w-3 rounded-sm" style={{ backgroundColor: b.color }} />
                      {b.label}
                    </span>
                  ))}
                </>
              )
            ) : selectedProv === 'ALL' ? (
              <>
                <span className="font-bold text-neutral-700">คำอธิบาย (ภาพรวมจังหวัด):</span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-3 w-3 rounded-full bg-emerald-600" /> พื้นที่เพิ่มขึ้น / คงที่
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-3 w-3 rounded-full bg-rose-600" /> พื้นที่ลดลงเทียบกับรอบก่อน
                </span>
                <span className="text-neutral-400">· คลิกวงกลมจังหวัดเพื่อเจาะดูแปลง 40 ม.</span>
              </>
            ) : colorMode === 'age' ? (
              <span className="text-neutral-500">
                คลิกที่กล่อง <b>อายุต้นมัน</b> มุมซ้ายล่างของแผนที่เพื่อกรองและซูมดูเฉพาะอายุที่ต้องการ · คลิกแปลงเพื่อดูรายละเอียด
              </span>
            ) : (
              <>
                <span className="inline-flex items-center gap-1 font-bold text-neutral-700">
                  <Layers size={13} />
                  ผลผลิตคาดการณ์:
                </span>
                {PROD_BUCKETS.map((b) => (
                  <span key={b.label} className="inline-flex items-center gap-1.5">
                    <span className="h-3 w-3 rounded-sm" style={{ backgroundColor: b.color }} />
                    {b.label}
                  </span>
                ))}
              </>
            )}
          </div>
        </section>

        {/* Breakdown Table (GISTDA Live, Provinces, Amphoes, or Age-filtered Cassava List) */}
        <aside className="flex max-h-[74vh] flex-col rounded-2xl border border-neutral-200 bg-white shadow-sm lg:col-span-4">
          {isLiveGistda && gistdaSortedList.length > 0 ? (
            <>
              <div className="flex items-start justify-between gap-2 border-b border-neutral-100 px-4 py-3">
                <div className="min-w-0">
                  <h2 className="truncate text-sm font-extrabold text-orange-800">
                    รายการแปลง GISTDA API ล่าสุด
                  </h2>
                  <p className="text-[11px] text-neutral-500">
                    ในกรอบแผนที่ · {fmtNum(gistdaSortedList.length)} แปลง ({fmtNum(gistdaStatus?.rai ?? 0)} ไร่)
                  </p>
                </div>
                {activeProvObj && (
                  <button
                    type="button"
                    onClick={() => setSelectedProv('ALL')}
                    className="shrink-0 rounded-lg border border-neutral-200 px-2.5 py-1 text-xs font-bold text-neutral-600 hover:bg-neutral-50"
                  >
                    ดูทุกจังหวัด
                  </button>
                )}
              </div>

              <div className="flex-1 divide-y divide-neutral-100 overflow-auto p-2">
                {gistdaSortedList.slice(0, 200).map((item, idx) => {
                  const isSel = pickedGistdaId === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        if (isSel) {
                          setPickedGistdaId(null);
                          setFitTick((t) => t + 1);
                          return;
                        }
                        setPickedGistdaId(item.id);
                        try {
                          const b = L.geoJSON(item.geometry).getBounds();
                          if (b.isValid()) {
                            setFocusBounds(b);
                            setFocusTick((t) => t + 1);
                          }
                        } catch { /* ignore */ }
                      }}
                      className={`w-full rounded-xl p-2.5 text-left transition ${
                        isSel ? 'bg-orange-50 ring-1 ring-orange-400' : 'hover:bg-neutral-50'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="truncate font-bold text-neutral-800">
                          {idx + 1}. แปลง GISTDA #{idx + 1}
                        </span>
                        <span className="shrink-0 font-extrabold text-orange-700">
                          {fmtNum(item.rai, 2)} ไร่
                        </span>
                      </div>
                      <div className="mt-1 flex items-center justify-between gap-2 text-[11px] text-neutral-500">
                        <span>อัปเดต: {item.update ? fmtThShortDate(item.update) : '-'}</span>
                        <span>{item.age != null && item.age !== '' ? `อายุ ${item.age}` : 'GISTDA 40 ม.'}</span>
                      </div>
                    </button>
                  );
                })}
                {gistdaSortedList.length > 200 && (
                  <div className="px-3 py-2 text-center text-[11px] text-neutral-400">
                    แสดง 200 แปลงแรกจาก {fmtNum(gistdaSortedList.length)} แปลงในกรอบแผนที่
                  </div>
                )}
              </div>
            </>
          ) : viewMode === 'yard' ? (
            !selectedYard ? (
              <>
                <div className="border-b border-neutral-100 px-4 py-3">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-sm font-extrabold text-neutral-900">
                      {yardNetwork === 'ALL' ? 'ลานรับซื้อทั้งหมด' : `ลาน${yardNetwork}`} ({filteredYards.length} ลาน)
                    </h2>
                  </div>
                  <p className="text-[11px] text-neutral-500">
                    เลือกลานเพื่อค้นหาพื้นที่ปลูกมันสำปะหลังในรัศมี {radiusKm} กม.
                  </p>
                </div>
                <div className="space-y-2 border-b border-neutral-100 px-3 py-2">
                  <div className="flex flex-wrap items-center gap-1 rounded-xl border border-neutral-200 bg-neutral-50 p-1 text-[11px] font-bold">
                    {(['ALL', ...yardNetworkOptions] as const).map((net) => {
                      const active = yardNetwork === net;
                      const c = net === 'ALL' ? '#1f2937' : yardCatColor(net);
                      return (
                        <button
                          key={net}
                          type="button"
                          onClick={() => {
                            setYardNetwork(net);
                            setFitTick((t) => t + 1);
                          }}
                          style={active ? { backgroundColor: c, color: '#ffffff' } : undefined}
                          className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 transition ${
                            active ? 'shadow-sm' : 'text-neutral-600 hover:bg-neutral-200/60'
                          }`}
                        >
                          {net !== 'ALL' && (
                            <span
                              className="h-2 w-2 rounded-full"
                              style={{ backgroundColor: active ? '#ffffff' : c }}
                            />
                          )}
                          <span>{net === 'ALL' ? `ทั้งหมด (${yards.length})` : net}</span>
                        </button>
                      );
                    })}
                  </div>
                  <div className="flex items-center gap-2 rounded-xl border border-neutral-200 bg-neutral-50 px-2.5 py-1.5">
                    <Search size={13} className="shrink-0 text-neutral-400" />
                    <input
                      type="text"
                      value={yardQuery}
                      onChange={(e) => setYardQuery(e.target.value)}
                      placeholder="พิมพ์ค้นหาชื่อลาน จังหวัด หรืออำเภอ…"
                      className="w-full bg-transparent text-xs text-neutral-800 outline-none placeholder:text-neutral-400"
                    />
                    {yardQuery && (
                      <button type="button" onClick={() => setYardQuery('')} className="text-neutral-400 hover:text-neutral-600">
                        <X size={13} />
                      </button>
                    )}
                  </div>
                </div>
                <div className="flex-1 divide-y divide-neutral-100 overflow-auto p-2">
                  {(() => {
                    const term = yardQuery.trim().toLowerCase();
                    const list = term
                      ? filteredYards.filter((y) =>
                          `${y.yard_name ?? ''} ${y.province ?? ''} ${y.district ?? ''} ${y.subdistrict ?? ''}`
                            .toLowerCase()
                            .includes(term),
                        )
                      : filteredYards;
                    if (!list.length) {
                      return (
                        <div className="px-3 py-8 text-center text-xs text-neutral-400">
                          ไม่พบลานที่ตรงกับ “{yardQuery}”
                        </div>
                      );
                    }
                    return list.map((y, idx) => (
                      <button
                        key={y.yard_id}
                        type="button"
                        onClick={() => pickYard(y.yard_id)}
                        className="w-full rounded-xl p-2.5 text-left transition hover:bg-amber-50/70"
                      >
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="truncate font-bold text-neutral-800">
                            {idx + 1}. {y.yard_name ?? y.yard_id}
                          </span>
                          {(() => {
                            const netLabel = y.network_type || 'ไม่ทราบสถานะ';
                            const c = yardCatColor(netLabel);
                            return (
                              <span
                                className="inline-flex shrink-0 items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10px] font-bold"
                                style={{ borderColor: `${c}44`, backgroundColor: `${c}15`, color: c }}
                              >
                                <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: c }} />
                                {netLabel}
                              </span>
                            );
                          })()}
                        </div>
                        <div className="mt-0.5 text-[11px] text-neutral-500">
                          {[y.district ? `อ.${y.district}` : '', y.province ? `จ.${y.province}` : ''].filter(Boolean).join(' · ')}
                        </div>
                      </button>
                    ));
                  })()}
                </div>
              </>
            ) : (
              <>
                <div className="flex items-start justify-between gap-2 border-b border-neutral-100 px-4 py-3">
                  <div className="min-w-0">
                    <h2 className="truncate text-sm font-extrabold text-amber-900">
                      มันใกล้ลาน · รัศมี {radiusKm} กม.
                    </h2>
                    <p className="truncate text-[11px] text-neutral-500">
                      {selectedYard.yard_name ?? selectedYard.yard_id} · {fmtNum(yardSearchList.length)} แปลง ({fmtNum(curStats.rai)} ไร่)
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => { setSelectedYardId(''); setPicked(null); setFitTick((t) => t + 1); }}
                    className="shrink-0 rounded-lg border border-neutral-200 px-2.5 py-1 text-xs font-bold text-neutral-600 hover:bg-neutral-50"
                  >
                    เปลี่ยนลาน
                  </button>
                </div>

                <div className="space-y-2 border-b border-neutral-100 px-3 py-2">
                  <div className="flex items-center gap-1 rounded-xl border border-neutral-200 bg-neutral-50 p-1 text-[11px] font-bold">
                    <button
                      type="button"
                      onClick={() => { setYardPlotSort('dist'); setPickedTambonKey(null); }}
                      className={`flex-1 rounded-lg px-2 py-1 transition ${
                        yardPlotSort === 'dist' ? 'bg-amber-600 text-white shadow-sm' : 'text-neutral-500 hover:text-neutral-800'
                      }`}
                    >
                      ใกล้สุด (กม.)
                    </button>
                    <button
                      type="button"
                      onClick={() => { setYardPlotSort('rai'); setPickedTambonKey(null); }}
                      className={`flex-1 rounded-lg px-2 py-1 transition ${
                        yardPlotSort === 'rai' ? 'bg-emerald-600 text-white shadow-sm' : 'text-neutral-500 hover:text-neutral-800'
                      }`}
                    >
                      ไร่มากสุด
                    </button>
                    <button
                      type="button"
                      onClick={() => { setYardPlotSort('plots'); setPicked(null); }}
                      className={`flex-1 rounded-lg px-2 py-1 transition ${
                        yardPlotSort === 'plots' ? 'bg-sky-600 text-white shadow-sm' : 'text-neutral-500 hover:text-neutral-800'
                      }`}
                    >
                      แปลงมากสุด
                    </button>
                  </div>
                  <div className="flex items-center gap-2 rounded-xl border border-neutral-200 bg-neutral-50 px-2.5 py-1.5">
                    <Search size={13} className="shrink-0 text-neutral-400" />
                    <input
                      type="text"
                      value={listSearch}
                      onChange={(e) => setListSearch(e.target.value)}
                      placeholder="ค้นหาตำบล หรือ อำเภอ…"
                      className="w-full bg-transparent text-xs text-neutral-800 outline-none placeholder:text-neutral-400"
                    />
                    {listSearch && (
                      <button type="button" onClick={() => setListSearch('')} className="text-neutral-400 hover:text-neutral-600">
                        <X size={13} />
                      </button>
                    )}
                  </div>
                </div>

                <div className="flex-1 divide-y divide-neutral-100 overflow-auto p-2">
                  {yardSearchList.length === 0 ? (
                    <div className="px-3 py-8 text-center text-xs text-neutral-400">
                      {yardGeoLoading ? 'กำลังค้นหาแปลงมันใกล้ลาน…' : `ไม่พบพื้นที่ปลูกมันในรัศมี ${radiusKm} กม.`}
                    </div>
                  ) : yardPlotSort === 'plots' ? (
                    yardTambonGroups.map((g, idx) => {
                      const isSel = pickedTambonKey === g.key;
                      return (
                        <button
                          key={g.key}
                          type="button"
                          onClick={() => {
                            if (isSel) {
                              setPickedTambonKey(null);
                              setFitTick((t) => t + 1);
                              return;
                            }
                            setPickedTambonKey(g.key);
                            try {
                              const b = L.geoJSON({ type: 'FeatureCollection', features: g.features } as CassavaFC).getBounds();
                              if (b.isValid()) {
                                setFocusBounds(b);
                                setFocusTick((t) => t + 1);
                              }
                            } catch { /* ignore */ }
                          }}
                          className={`w-full rounded-xl p-2.5 text-left transition ${
                            isSel ? 'bg-sky-50 ring-1 ring-sky-400' : 'hover:bg-neutral-50'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="truncate font-bold text-neutral-800">
                              {idx + 1}. ต.{g.t} อ.{g.a}
                            </span>
                            <div className="flex shrink-0 items-center gap-1.5">
                              <span className="rounded-md bg-sky-100 px-1.5 py-0.5 text-[10px] font-extrabold text-sky-800">
                                {fmtNum(g.plots)} แปลง
                              </span>
                              <span className="font-extrabold text-emerald-700">{fmtNum(g.rai, 1)} ไร่</span>
                            </div>
                          </div>
                          <div className="mt-1 text-[11px] text-neutral-500">
                            ใกล้สุด {g.minDist.toFixed(1)} กม. จากลาน
                          </div>
                        </button>
                      );
                    })
                  ) : (
                    yardSearchList.slice(0, 200).map(({ feature: f, distKm }, idx) => {
                      const pr = f.properties;
                      const isPicked = picked === pr;
                      return (
                        <button
                          key={`${pr.a}-${pr.t}-${pr.sd}-${idx}`}
                          type="button"
                          onClick={() => {
                            if (isPicked) {
                              setPicked(null);
                              setFitTick((t) => t + 1);
                              return;
                            }
                            setPicked(pr);
                            try {
                              const b = L.geoJSON(f).getBounds();
                              if (b.isValid()) {
                                setFocusBounds(b);
                                setFocusTick((t) => t + 1);
                              }
                            } catch { /* ignore */ }
                          }}
                          className={`w-full rounded-xl p-2.5 text-left transition ${
                            isPicked ? 'bg-amber-50 ring-1 ring-amber-400' : 'hover:bg-neutral-50'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="truncate font-bold text-neutral-800">
                              {idx + 1}. ต.{pr.t} อ.{pr.a}
                            </span>
                            <div className="flex shrink-0 items-center gap-1.5">
                              <span className="rounded-md bg-amber-100 px-1.5 py-0.5 text-[10px] font-extrabold text-amber-800">
                                {distKm.toFixed(1)} กม.
                              </span>
                              <span className="font-extrabold text-emerald-700">{fmtNum(pr.r, 1)} ไร่</span>
                            </div>
                          </div>
                          <div className="mt-1 flex flex-wrap items-center justify-between gap-1 text-[11px] text-neutral-500">
                            <span>อายุ {pr.age} สัปดาห์ · {pr.p.toFixed(2)} ตัน/ไร่</span>
                            <span className="truncate">ปลูก {pr.sn || pr.sd}</span>
                          </div>
                        </button>
                      );
                    })
                  )}
                  {yardSearchList.length > 200 && (
                    <div className="px-3 py-2 text-center text-[11px] text-neutral-400">
                      แสดง 200 รายการแรกที่ใกล้ที่สุด (จาก {fmtNum(yardSearchList.length)} รายการ)
                    </div>
                  )}
                </div>
              </>
            )
          ) : activeProvObj && !isLiveGistda && ageFilter !== 'ALL' ? (
            <>
              <div className="flex items-start justify-between gap-2 border-b border-neutral-100 px-4 py-3">
                <div className="min-w-0">
                  <h2 className="truncate text-sm font-extrabold text-neutral-900">
                    รายการแปลง · {ageFilterLabel}
                  </h2>
                  <p className="text-[11px] text-neutral-500">
                    จ.{activeProvObj.name} · {fmtNum(ageFilteredList.length)} รายการ ({fmtNum(ageFilteredTotalRai)} ไร่)
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => { setAgeFilter('ALL'); setListSearch(''); }}
                  className="shrink-0 rounded-lg border border-neutral-200 px-2.5 py-1 text-xs font-bold text-neutral-600 hover:bg-neutral-50"
                >
                  ดูรายอำเภอ
                </button>
              </div>

              <div className="border-b border-neutral-100 px-3 py-2">
                <div className="flex items-center gap-2 rounded-xl border border-neutral-200 bg-neutral-50 px-2.5 py-1.5">
                  <Search size={13} className="shrink-0 text-neutral-400" />
                  <input
                    type="text"
                    value={listSearch}
                    onChange={(e) => setListSearch(e.target.value)}
                    placeholder="ค้นหาตำบล หรือ อำเภอ…"
                    className="w-full bg-transparent text-xs text-neutral-800 outline-none placeholder:text-neutral-400"
                  />
                  {listSearch && (
                    <button type="button" onClick={() => setListSearch('')} className="text-neutral-400 hover:text-neutral-600">
                      <X size={13} />
                    </button>
                  )}
                </div>
              </div>

              <div className="flex-1 divide-y divide-neutral-100 overflow-auto p-2">
                {ageFilteredList.length === 0 ? (
                  <div className="px-3 py-8 text-center text-xs text-neutral-400">
                    ไม่พบแปลงที่ตรงกับเงื่อนไข
                  </div>
                ) : (
                  ageFilteredList.slice(0, 200).map((f, idx) => {
                    const pr = f.properties;
                    const isPicked = picked === pr;
                    return (
                      <button
                        key={`${pr.a}-${pr.t}-${pr.sd}-${idx}`}
                        type="button"
                        onClick={() => {
                          if (isPicked) {
                            setPicked(null);
                            setFitTick((t) => t + 1);
                            return;
                          }
                          setPicked(pr);
                          try {
                            const b = L.geoJSON(f).getBounds();
                            if (b.isValid()) {
                              setFocusBounds(b);
                              setFocusTick((t) => t + 1);
                            }
                          } catch { /* ignore */ }
                        }}
                        className={`w-full rounded-xl p-2.5 text-left transition ${
                          isPicked ? 'bg-emerald-50 ring-1 ring-emerald-400' : 'hover:bg-neutral-50'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="truncate font-bold text-neutral-800">
                            {idx + 1}. ต.{pr.t} อ.{pr.a}
                          </span>
                          <span className="shrink-0 font-extrabold text-emerald-700">
                            {fmtNum(pr.r, 1)} ไร่
                          </span>
                        </div>
                        <div className="mt-1 flex flex-wrap items-center justify-between gap-1 text-[11px] text-neutral-500">
                          <span>อายุ {pr.age} สัปดาห์ · {pr.p.toFixed(2)} ตัน/ไร่</span>
                          <span className="truncate">ปลูก {pr.sn || pr.sd}</span>
                        </div>
                      </button>
                    );
                  })
                )}
                {ageFilteredList.length > 200 && (
                  <div className="px-3 py-2 text-center text-[11px] text-neutral-400">
                    แสดง 200 รายการแรก (จากทั้งหมด {fmtNum(ageFilteredList.length)} รายการ) · พิมพ์ค้นหาด้านบนเพื่อกรองเพิ่ม
                  </div>
                )}
              </div>
            </>
          ) : activeProvObj && selectedAmphoe !== 'ALL' && !isLiveGistda ? (
            <>
              <div className="flex items-center justify-between gap-2 border-b border-neutral-100 px-4 py-3">
                <div className="min-w-0">
                  <h2 className="truncate text-sm font-extrabold text-neutral-900">
                    รายตำบล · อ.{selectedAmphoe}
                  </h2>
                  <p className="text-[11px] text-neutral-500">
                    จ.{activeProvObj.name} · {tambonOptions.length} ตำบล
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedAmphoe('ALL');
                    setSelectedTambon('ALL');
                    setFitTick((t) => t + 1);
                  }}
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-neutral-200 px-2.5 py-1 text-xs font-bold text-neutral-700 hover:bg-neutral-50"
                >
                  <ChevronLeft size={14} />
                  กลับไปเลือกอำเภอ
                </button>
              </div>

              <div className="flex-1 divide-y divide-neutral-100 overflow-auto p-2">
                {tambonOptions.length === 0 ? (
                  <div className="px-3 py-8 text-center text-xs text-neutral-400">
                    {geoLoading ? 'กำลังโหลดข้อมูลตำบล…' : 'ไม่พบข้อมูลตำบลในอำเภอนี้'}
                  </div>
                ) : (
                  tambonOptions.map((tb, i) => {
                    const barPct = Math.max(4, Math.round((tb.rai / maxTambonRai) * 100));
                    const isSel = selectedTambon === tb.name;
                    return (
                      <button
                        key={tb.name}
                        type="button"
                        onClick={() => {
                          setSelectedTambon((cur) => (cur === tb.name ? 'ALL' : tb.name));
                          setFitTick((t) => t + 1);
                        }}
                        className={`w-full rounded-xl p-2.5 text-left transition ${
                          isSel ? 'bg-emerald-50 ring-1 ring-emerald-400' : 'hover:bg-neutral-50'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="font-bold text-neutral-800">
                            {i + 1}. ต.{tb.name}
                          </span>
                          <span className="font-extrabold text-neutral-900">{fmtNum(tb.rai)} ไร่</span>
                        </div>
                        <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-neutral-100">
                          <div className="h-full rounded-full bg-emerald-500" style={{ width: `${barPct}%` }} />
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            </>
          ) : (
            <>
              <div className="flex items-center justify-between border-b border-neutral-100 px-4 py-3">
                <div>
                  <h2 className="text-sm font-extrabold text-neutral-900">
                    {activeProvObj ? `รายอำเภอ · จ.${activeProvObj.name}` : 'พื้นที่ปลูกแยกตามจังหวัด'}
                  </h2>
                  <p className="text-[11px] text-neutral-500">
                    ณ {breakdownDate?.fullLabel} ({breakdownRows.length} {activeProvObj ? 'อำเภอ' : 'จังหวัด'})
                  </p>
                </div>
                {activeProvObj && (
                  <button
                    type="button"
                    onClick={() => setSelectedProv('ALL')}
                    className="rounded-lg border border-neutral-200 px-2.5 py-1 text-xs font-bold text-neutral-600 hover:bg-neutral-50"
                  >
                    ดูทุกจังหวัด
                  </button>
                )}
              </div>

              <div className="flex-1 divide-y divide-neutral-100 overflow-auto p-2">
                {breakdownRows.map((row, i) => {
                  const barPct = Math.max(4, Math.round((row.rai / maxRowRai) * 100));
                  const isSelected = activeProvObj && selectedAmphoe === row.key;
                  return (
                    <button
                      key={row.key}
                      type="button"
                      onClick={() => {
                        if (!activeProvObj) {
                          setSelectedProv(row.key);
                        } else {
                          setSelectedAmphoe((cur) => (cur === row.key ? 'ALL' : row.key));
                          setSelectedTambon('ALL');
                          setFitTick((t) => t + 1);
                        }
                      }}
                      className={`w-full rounded-xl p-2.5 text-left transition ${
                        isSelected ? 'bg-emerald-50 ring-1 ring-emerald-400' : 'hover:bg-neutral-50'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-bold text-neutral-800">
                          {i + 1}. {activeProvObj ? `อ.${row.name}` : `จ.${row.name}`}
                        </span>
                        <div className="flex items-center gap-2">
                          {row.diffPct !== null && (
                            <span className={`text-[11px] font-bold ${row.diffPct >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>
                              {row.diffPct >= 0 ? '+' : ''}{row.diffPct.toFixed(1)}%
                            </span>
                          )}
                          <span className="font-extrabold text-neutral-900">{fmtNum(row.rai)} ไร่</span>
                        </div>
                      </div>
                      <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-neutral-100">
                        <div className="h-full rounded-full bg-emerald-500" style={{ width: `${barPct}%` }} />
                      </div>
                    </button>
                  );
                })}
              </div>
            </>
          )}
        </aside>
      </div>

      {/* Bottom Ranking + Mini-Dashboard for Yard Radius Mode */}
      {viewMode === 'yard' && !isLiveGistda && (
        <section className="rounded-2xl border border-neutral-200 bg-white p-4 shadow-sm">
          <div className="flex flex-col gap-3 border-b border-neutral-100 pb-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-2.5">
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-amber-50 text-amber-600">
                <Trophy size={19} />
              </span>
              <div>
                <h2 className="text-sm font-extrabold text-neutral-900 sm:text-base">
                  อันดับลานรับซื้อที่มีพื้นที่ปลูกมันสำปะหลังมากที่สุด (รัศมี {rankRadiusKm} กม.)
                </h2>
                <p className="text-xs text-neutral-500">
                  ข้อมูล ณ {curDate?.fullLabel} · {rankNetwork === 'ALL' ? 'ทุกลาน' : `ลาน${rankNetwork}`} ({rankFilteredYards.length} ลาน) · แยกอิสระจากแผนที่
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {rankPointsDate === curDate?.id && (
                <div className="flex items-center gap-1 rounded-xl border border-neutral-200 bg-neutral-50 p-1 text-xs font-bold">
                  {(
                    [
                      ['rai', 'เรียงตามไร่'],
                      ['plots', 'เรียงตามแปลง'],
                      ['ready', 'พร้อมเก็บ (>40 สัปดาห์)'],
                    ] as const
                  ).map(([k, lbl]) => (
                    <button
                      key={k}
                      type="button"
                      onClick={() => setRankSort(k)}
                      className={`rounded-lg px-2.5 py-1 transition ${
                        rankSort === k ? 'bg-white text-amber-700 shadow-sm' : 'text-neutral-500 hover:text-neutral-800'
                      }`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              )}

              {rankLoading && (
                <div className="inline-flex items-center gap-1.5 rounded-xl border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-bold text-amber-800">
                  <Loader2 size={14} className="animate-spin text-amber-600" />
                  กำลังคำนวณ ({rankProgress.done}/{rankProgress.total} จังหวัด)…
                </div>
              )}
            </div>
          </div>

          {/* Independent Filters for Bottom Box (Radius + Category) */}
          <div className="mt-3 flex flex-wrap items-center gap-2 border-b border-neutral-100 pb-3">
            <div className="flex flex-wrap items-center gap-1 rounded-xl border border-neutral-200 bg-neutral-50 p-1 text-xs font-bold">
              {(['ALL', ...yardNetworkOptions] as const).map((net) => {
                const active = rankNetwork === net;
                const c = net === 'ALL' ? '#1f2937' : yardCatColor(net);
                return (
                  <button
                    key={net}
                    type="button"
                    onClick={() => setRankNetwork(net)}
                    style={active ? { backgroundColor: c, color: '#ffffff' } : undefined}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 transition ${
                      active ? 'shadow-sm' : 'text-neutral-600 hover:bg-neutral-200/60'
                    }`}
                  >
                    {net !== 'ALL' && (
                      <span
                        className="h-2 w-2 rounded-full"
                        style={{ backgroundColor: active ? '#ffffff' : c }}
                      />
                    )}
                    <span>{net === 'ALL' ? `ทั้งหมด (${yards.length})` : net}</span>
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-1.5 rounded-xl border border-neutral-200 bg-neutral-50 px-2.5 py-1 text-xs font-bold text-neutral-700">
              <span>รัศมี:</span>
              {[5, 10, 20, 30, 50].map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => setRankRadiusKm(r)}
                  className={`rounded-lg px-2 py-0.5 transition ${
                    rankRadiusKm === r ? 'bg-amber-600 text-white shadow-sm' : 'hover:bg-neutral-200/70'
                  }`}
                >
                  {r}
                </button>
              ))}
              <input
                type="number"
                min={1}
                max={100}
                value={rankRadiusKm}
                onChange={(e) => setRankRadiusKm(Math.max(1, Math.min(100, Number(e.target.value) || 10)))}
                aria-label="กำหนดรัศมีตารางอันดับ (กม.)"
                className="w-12 rounded-lg border border-neutral-200 bg-white px-1.5 py-0.5 text-center text-xs font-bold outline-none"
              />
              <span>กม.</span>
            </div>
          </div>

          {rankPointsDate !== curDate?.id ? (
            <div className="flex items-center justify-center gap-2 py-8 text-xs font-semibold text-neutral-500">
              <Loader2 size={16} className="animate-spin text-amber-600" />
              <span>กำลังคำนวณอันดับลานทั้งหมดในรัศมี {rankRadiusKm} กม. ({rankProgress.done}/{rankProgress.total} จังหวัด)…</span>
            </div>
          ) : yardRankings.length === 0 ? (
            <div className="py-8 text-center text-xs text-neutral-400">
              ไม่พบลานที่มีพื้นที่ปลูกมันสำปะหลังในรัศมี {rankRadiusKm} กม.
            </div>
          ) : (
            <div className="mt-4 space-y-4">
              {/* Mini-Dashboard Summary Strip */}
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <button
                  type="button"
                  onClick={() => showYardOnMap(yardRankings[0].yard)}
                  className="rounded-xl border border-amber-200 bg-amber-50/50 p-3 text-left transition hover:bg-amber-100/60"
                  title="คลิกเพื่อแสดงลานนี้บนแผนที่"
                >
                  <div className="text-[11px] font-semibold text-amber-800">อันดับ 1 (พื้นที่มากสุด)</div>
                  <div className="mt-0.5 truncate text-sm font-extrabold text-neutral-900 underline-offset-2 hover:underline">
                    {yardRankings[0].yard.yard_name ?? yardRankings[0].yard.yard_id}
                  </div>
                  <div className="text-xs font-bold text-amber-700">
                    {fmtNum(yardRankings[0].rai)} ไร่ · {fmtNum(yardRankings[0].plots)} แปลง
                  </div>
                </button>

                <div className="rounded-xl border border-neutral-200 bg-neutral-50/60 p-3">
                  <div className="text-[11px] font-semibold text-neutral-500">ลานที่มีมันในรัศมี {rankRadiusKm} กม.</div>
                  <div className="mt-0.5 text-lg font-black text-neutral-900">
                    {fmtNum(yardRankings.length)} <span className="text-xs font-bold text-neutral-500">/ {rankFilteredYards.length} ลาน</span>
                  </div>
                </div>

                <div className="rounded-xl border border-neutral-200 bg-neutral-50/60 p-3">
                  <div className="text-[11px] font-semibold text-neutral-500">เฉลี่ยพื้นที่มันต่อลาน</div>
                  <div className="mt-0.5 text-lg font-black text-neutral-900">
                    {fmtNum(yardRankings.reduce((s, r) => s + r.rai, 0) / yardRankings.length)} <span className="text-xs font-bold text-neutral-500">ไร่</span>
                  </div>
                </div>

                {(() => {
                  const topReady = [...yardRankings].sort((a, b) => b.readyRai - a.readyRai)[0];
                  return (
                    <button
                      type="button"
                      onClick={() => showYardOnMap(topReady.yard)}
                      className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-3 text-left transition hover:bg-emerald-100/60"
                      title="คลิกเพื่อแสดงลานนี้บนแผนที่"
                    >
                      <div className="text-[11px] font-semibold text-emerald-800">มันแก่พร้อมเก็บ (&gt;40 สัปดาห์) อันดับ 1</div>
                      <div className="mt-0.5 truncate text-sm font-extrabold text-neutral-900 underline-offset-2 hover:underline">
                        {topReady.yard.yard_name ?? topReady.yard.yard_id}
                      </div>
                      <div className="text-xs font-bold text-emerald-700">{fmtNum(topReady.readyRai)} ไร่</div>
                    </button>
                  );
                })()}
              </div>

              {/* Ranked Table */}
              <div className="max-h-96 overflow-auto rounded-xl border border-neutral-100">
                <table className="w-full text-left text-xs">
                  <thead className="sticky top-0 bg-neutral-50 text-[11px] font-bold text-neutral-500">
                    <tr>
                      <th className="px-3 py-2">อันดับ</th>
                      <th className="px-3 py-2">ชื่อลานรับซื้อ</th>
                      <th className="px-3 py-2">ที่ตั้ง</th>
                      <th className="px-3 py-2 text-right">พื้นที่ปลูก (ไร่)</th>
                      <th className="px-3 py-2 text-right">จำนวนแปลง</th>
                      <th className="px-3 py-2 text-right">พร้อมเก็บ (&gt;40 สัปดาห์)</th>
                      <th className="px-3 py-2 text-right">ผลผลิตคาดการณ์</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-neutral-100">
                    {yardRankings.slice(0, 50).map((row, idx) => {
                      const y = row.yard;
                      const netLabel = y.network_type || 'ไม่ทราบสถานะ';
                      const c = yardCatColor(netLabel);
                      const val = rankSort === 'plots' ? row.plots : rankSort === 'ready' ? row.readyRai : row.rai;
                      const barPct = Math.max(4, Math.round((val / maxRankVal) * 100));
                      const isSel = selectedYardId === y.yard_id;
                      return (
                        <tr
                          key={y.yard_id}
                          onClick={() => showYardOnMap(y)}
                          className={`cursor-pointer transition ${isSel ? 'bg-amber-50/70' : 'hover:bg-neutral-50'}`}
                          title="คลิกเพื่อแสดงลานนี้บนแผนที่"
                        >
                          <td className="px-3 py-2 font-black text-neutral-700">#{idx + 1}</td>
                          <td className="px-3 py-2">
                            <div className="flex items-center gap-2">
                              <span className="font-bold text-neutral-900 underline-offset-2 hover:text-amber-700 hover:underline">
                                {y.yard_name ?? y.yard_id}
                              </span>
                              <span
                                className="inline-flex shrink-0 items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10px] font-bold"
                                style={{ borderColor: `${c}44`, backgroundColor: `${c}15`, color: c }}
                              >
                                <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: c }} />
                                {netLabel}
                              </span>
                            </div>
                            <div className="mt-1 h-1 w-full max-w-[220px] overflow-hidden rounded-full bg-neutral-100">
                              <div className="h-full rounded-full bg-amber-500" style={{ width: `${barPct}%` }} />
                            </div>
                          </td>
                          <td className="px-3 py-2 text-neutral-500">
                            {[y.district ? `อ.${y.district}` : '', y.province ? `จ.${y.province}` : ''].filter(Boolean).join(' ')}
                          </td>
                          <td className="px-3 py-2 text-right font-extrabold text-emerald-700">
                            {fmtNum(row.rai)}
                          </td>
                          <td className="px-3 py-2 text-right font-bold text-neutral-700">
                            {fmtNum(row.plots)}
                          </td>
                          <td className="px-3 py-2 text-right font-bold text-amber-700">
                            {fmtNum(row.readyRai)} ไร่
                          </td>
                          <td className="px-3 py-2 text-right font-semibold text-neutral-600">
                            {fmtNum(row.yld)} ตัน
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
