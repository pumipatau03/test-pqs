import { toast, confirmDialog } from "@/lib/ui";
import NavigateButton from '@/components/NavigateButton';
import RoutePlanner, { type RouteDraw } from '@/components/RoutePlanner';
import ExportPlotsButton from '@/components/ExportPlotsButton';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import type L from 'leaflet';
import { Pencil, Warehouse, Undo2, ArrowRight, X, Users, Maximize2, Building2, Satellite, Map as MapIcon, Info, LocateFixed, Flower2, ArrowUpRight, TreePine, ChevronLeft, ChevronRight, CircleDashed, Wheat, Tags, BookOpen, Clock, FileText, AlertTriangle, Route as RouteIcon, SlidersHorizontal, Layers3, Hash, Palette, MapPin, MapPinPlus } from 'lucide-react';
import MapGuide from '@/components/MapGuide';
import { daysAgo, hoverCard, newCard, factoryCard, UI2, type PlotBadgeInfo, type YardBadgeInfo } from '@/components/MapBadges';
import { plotColor } from '@/lib/colors';
import { GISTDA_MIN_ZOOM, type GistdaStatus } from '@/components/GistdaLayer';
import { supabase } from '@/lib/supabase';
import OwnerPicker, { type OwnerOption } from '@/components/OwnerPicker';
import { useAsync } from '@/lib/useAsync';
import { getCycleSpans, cycleBEYears, getPlots, getFarmers, getYardsFull, getBranches, createPlot, updatePlotGeometry, polygonAreaRai, getPlotLastMovement, getPlotBadgeCounts, getYardBadgeStats, getLatestFactoryPrices, getOurAvgPrice, daysSince, STALE_DAYS, PERMANENT_STATUS, type Plot, type YardFull } from '@/lib/queries';
import { matchArea } from '@/lib/areaFilter';
import YardDetail from '@/components/YardDetail';
import YardForm from '@/components/YardForm';
import { STATUS_COLORS as SC, PLANT_COLORS as PC } from '@/lib/colors';
import { STATUS_COLORS, PLANT_COLORS, networkColor } from '@/lib/colors';
import { labelPoint, parseRing, snapInside, snapVertex, clipToMaster, subtractRing, overlapAreaDeg, ringAreaDeg } from '@/lib/geo';
import { reverseGeocode, centroid } from '@/lib/geocode';
import PlotsMap, { type RadiusMode } from '@/components/PlotsMap';
import PlotPanel from '@/components/PlotPanel';
import FarmerSidebar from '@/components/FarmerSidebar';
import { usePermissions } from '@/lib/permissions';


export default function MapPage() {
  // Academic (คุณตั้ม 14 ธ.ค. 69): ไม่มีเลเยอร์ลาน / โรงงานคู่แข่ง / ป้ายลาน — DB ส่งค่าว่างอยู่แล้ว ตรงนี้ไม่ยิงและซ่อนปุ่ม
  const { canWrite, noYardData } = usePermissions();
  const STATUS = Object.keys(STATUS_COLORS);
  const PLANTS = Object.keys(PLANT_COLORS);
  const [reloadKey, setReloadKey] = useState(0);
  const { data, error, loading } = useAsync(getPlots, [reloadKey]);
  const farmersState = useAsync(getFarmers, []);
  const [yardReload, setYardReload] = useState(0);
  const yardsState = useAsync(() => (noYardData ? Promise.resolve([] as YardFull[]) : getYardsFull()), [yardReload, noYardData]);
  const [selYard, setSelYard] = useState<YardFull | null>(null);
  const [yardForm, setYardForm] = useState<YardFull | null>(null);
  // ปักหมุดลาน/โรงงานคู่แข่งบนแผนที่ (คุณเบนส์ 23 พ.ย. 2569): เลือกปุ่ม → แตะแผนที่ → ฟอร์มเพิ่มพร้อมพิกัด
  const [pinMode, setPinMode] = useState(false);
  const [newYardAt, setNewYardAt] = useState<{ latitude: number; longitude: number; network_type?: string } | null>(null);
  const branchesState = useAsync(getBranches, []);
  const [showYards, setShowYards] = useState(true);
  // วงรัศมีรับซื้อ — default ปิด (40 ลาน × 10 กม. ทับกันจนอ่านไม่ออก)
  const [radiusMode, setRadiusMode] = useState<RadiusMode>('off');
  const [showBranches, setShowBranches] = useState(false);
  // ชั้นพื้นที่ปลูกมันจาก GISTDA (ดาวเทียม) — เปิดเมื่อกดเท่านั้น
  const [showGistda, setShowGistda] = useState(false);
  const [gistdaStatus, setGistdaStatus] = useState<GistdaStatus | null>(null);
  // รอบข้อมูล GISTDA ที่เก็บไว้ในฐานเรา (เลือกดูย้อนหลังได้ · คุณตั้ม 9 ธ.ค. 69)
  const [gistdaRounds, setGistdaRounds] = useState<{ data_date: string; status: string }[]>([]);
  const [gistdaDate, setGistdaDate] = useState<string | null>(null);
  useEffect(() => {
    if (!showGistda || gistdaRounds.length) return;
    supabase.from('gistda_round').select('data_date, status').order('data_date', { ascending: false }).limit(60).then(({ data }) => {
      if (data?.length) { setGistdaRounds(data); setGistdaDate((d) => d ?? data[0].data_date); }
    });
  }, [showGistda, gistdaRounds.length]);
  const gistdaRound = useMemo(() => (gistdaDate ? { date: gistdaDate, latest: gistdaDate === gistdaRounds[0]?.data_date } : null), [gistdaDate, gistdaRounds]);
  const [satellite, setSatellite] = useState(true);
  const [legend, setLegend] = useState(false);
  const [showGuide, setShowGuide] = useState(false);
  // มือถือ: ปุ่มเปิด/ปิดชั้นแผนที่ทั้งหมดรวมในแผ่นเลื่อนขึ้นจากล่าง (คุณเบนส์ 21 พ.ย. 2569)
  const [layerSheet, setLayerSheet] = useState(false);
  // คอม (UI2): แผงชั้นแผนที่เล็กข้างปุ่มไอคอน
  const [layerPop, setLayerPop] = useState(false);
  // มือถือ: แตะหมุด/แปลง → การ์ดสรุปเลื่อนขึ้นจากล่าง (ส่งล่าสุด · เดือนนี้ · ปีนี้ · ปุ่มดูข้อมูลเต็ม/นำทาง)
  const [tapCard, setTapCard] = useState<{ kind: 'yard' | 'plot'; id: string } | null>(null);
  const isPhone = () => { try { return window.matchMedia('(max-width: 639px)').matches; } catch { return false; } };
  // หน้ามือถือแบบใหม่: เปิดให้ทุกคนแล้ว (คุณเบนส์ 21 พ.ย. 2569) · ?ui=old = กลับแบบเดิมเฉพาะเครื่องนั้น
  const [newMobile] = useState(() => {
    try {
      const u = new URLSearchParams(window.location.search).get('ui');
      if (u === 'old') localStorage.setItem('sys011.mobileUi', 'old');
      if (u === 'mobile2') localStorage.removeItem('sys011.mobileUi');
      return localStorage.getItem('sys011.mobileUi') !== 'old';
    } catch { return true; }
  });
  const mainRef = useRef<HTMLElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const [locating, setLocating] = useState(false);
  const [userLoc, setUserLoc] = useState<[number, number] | null>(null);
  // วางเส้นทางแวะหลายจุด (คุณตั้ม 8 ธ.ค. 69)
  const [routeOpen, setRouteOpen] = useState(false);
  const [route, setRoute] = useState<RouteDraw>(null);
  function toggleFull() {
    if (document.fullscreenElement) document.exitFullscreen();
    else mainRef.current?.requestFullscreen?.();
  }
  function locateMe() {
    if (!navigator.geolocation) { toast('เบราว์เซอร์ไม่รองรับการหาตำแหน่ง', 'error'); return; }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const { latitude, longitude } = pos.coords;
        setUserLoc([latitude, longitude]);
        // ซูมให้เห็นพื้นที่รัศมี ~500 ม. รอบตำแหน่งจริง (แปลงเมตร → องศา ตาม latitude ปัจจุบัน)
        const dLat = 500 / 111320;
        const dLng = 500 / (111320 * Math.cos((latitude * Math.PI) / 180));
        mapRef.current?.fitBounds([
          [latitude - dLat, longitude - dLng],
          [latitude + dLat, longitude + dLng],
        ]);
        setLocating(false);
      },
      (err) => {
        // แยกสาเหตุจริง — เดิมขึ้น "เช็คสิทธิ์" ทุกกรณีทั้งที่บางทีแค่ timeout/หาสัญญาณไม่เจอ ไม่ใช่เรื่องสิทธิ์เลย
        const msg =
          err.code === err.PERMISSION_DENIED
            ? 'ไม่ได้รับอนุญาตเข้าถึงตำแหน่ง — เช็คสิทธิ์ตำแหน่งของเบราว์เซอร์/ระบบปฏิบัติการ (เช่น macOS System Settings > Privacy > Location Services)'
            : err.code === err.TIMEOUT
              ? 'หาตำแหน่งไม่ทันเวลา — สัญญาณ GPS/Wi-Fi อ่อน ลองใหม่อีกครั้ง'
              : 'หาตำแหน่งไม่สำเร็จ — อุปกรณ์อาจไม่มีสัญญาณระบุตำแหน่งตอนนี้';
        toast(msg, 'error');
        setLocating(false);
      },
      { timeout: 15000, enableHighAccuracy: true, maximumAge: 0 }
    );
  }
  const [sp, setSp] = useSearchParams();
  const plantFilter = sp.get('plant');
  const [farmerId, setFarmerId] = useState<string | null>(null);
  const [sidebar, setSidebar] = useState(false);
  const allPlots = data ?? [];
  // useMemo: ref คงที่ (ไม่งั้น filter สร้าง array ใหม่ทุก render → PlotLayers refit → ซูมออกทุกครั้งที่คลิก)
  const gp = sp.get('gp') ?? ''; // ตัวกรองรวม: จังหวัด
  const gd = sp.get('gd') ?? ''; // ตัวกรองรวม: อำเภอ
  const gs = sp.get('gs') ?? ''; // ตัวกรองรวม: ตำบล
  const gy = sp.get('gy') ?? ''; // ตัวกรองรวม: ปีปลูก (พ.ศ.)
  // ไม่เลือกปี = สถานะตอนนี้ (ฐานข้อมูลคิดจากรอบปลูกที่ยังไม่ปิดให้แล้ว)
  // เลือกปี = แปลงแสดงครบทุกแปลง แต่สีตามรอบปลูกของปีนั้น · ไม่มีรอบในปีนั้น = แปลงว่าง
  // (เดิมกรองด้วยปีขึ้นทะเบียน — แปลงเก่า 520/524 ไม่มีปีนี้ เลือกปีแล้วแปลงหายเกือบหมด · ผู้ใช้แจ้ง 17 พ.ย. 2569)
  // สถานะถาวร (ที่อยู่อาศัย/บ่อน้ำ/ขายแล้ว ฯลฯ) คงเดิม · แผงรายละเอียดยังใช้ข้อมูลจริงจาก allPlots
  const spansState = useAsync(() => (gy ? getCycleSpans(true) : Promise.resolve([])), [gy, reloadKey]);
  const yearPlots = useMemo(() => {
    if (!gy) return allPlots;
    const year = Number(gy);
    const best = new Map<string, { plant: string | null; d: string }>();
    (spansState.data ?? []).forEach((c) => {
      if (!cycleBEYears(c).includes(year)) return;
      const d = c.start_date ?? '';
      const cur = best.get(c.plot_id);
      if (!cur || d > cur.d) best.set(c.plot_id, { plant: c.plant_type, d });
    });
    return allPlots.map((p) => {
      if (p.plot_status && p.plot_status !== 'ปลูก' && p.plot_status !== 'ว่าง') return p;
      const c = best.get(p.plot_id);
      return c ? { ...p, plot_status: 'ปลูก', plant_type: c.plant } : { ...p, plot_status: 'ว่าง', plant_type: null };
    });
  }, [allPlots, gy, spansState.data]);
  const moveState = useAsync(getPlotLastMovement, [reloadKey]);
  // ป้ายบนแผนที่: นาฬิกา (วันนับจากครั้งล่าสุด) · เดือนนี้ · ปีนี้ — เปิดเป็นค่าเริ่มต้น จำค่าในเครื่อง
  // โหมดป้าย: แค่ลาน (ค่าเริ่มต้น) / ลาน+แปลง / ปิด — จำในเครื่อง
  // ป้ายตัวเลข: ทั้งหมด (ลาน+แปลง) · ลาน · แปลง · ปิด — คุณเบนส์ 23 พ.ย. 2569
  type BadgeMode = 'all' | 'yards' | 'plots' | 'off';
  const BADGE_MODES: { v: BadgeMode; label: string }[] = [{ v: 'all', label: 'ทั้งหมด' }, { v: 'yards', label: 'ลาน' }, { v: 'plots', label: 'แปลง' }, { v: 'off', label: 'ปิด' }].filter((b) => !noYardData || b.v !== 'yards') as { v: BadgeMode; label: string }[];
  // เปิดหน้ามาเป็น "ทั้งหมด" ทุกครั้ง (คุณเบนส์ 23 พ.ย. 2569) — ไม่จำค่าที่เลือกไว้ครั้งก่อน
  const [badgeMode, setBadgeMode] = useState<BadgeMode>('all');
  const pickBadge = (m: BadgeMode) => setBadgeMode(m);
  const badgeCountState = useAsync(getPlotBadgeCounts, [reloadKey]);
  const yardStatState = useAsync(() => (noYardData ? Promise.resolve(null) : getYardBadgeStats()), [noYardData]);
  const plotBadgeInfo = useMemo(() => {
    const out = new Map<string, PlotBadgeInfo>();
    const last = moveState.data;
    const counts = badgeCountState.data;
    allPlots.forEach((p) => {
      const l = last?.get(p.plot_id) ?? null;
      const c = counts?.get(p.plot_id) ?? { month: 0, year: 0 };
      if (!l && !c.year) return;
      const d = daysAgo(l);
      const what = p.plot_status === 'ปลูก' && p.plant_type ? `แปลง${p.plant_type}` : `แปลง${p.plot_status ?? ''}`;
      const tip = [
        `${p.plot_name ?? p.plot_id} · ${what} ${(Number(p.area_rai) || 0).toFixed(1)} ไร่`,
        d === null ? 'ยังไม่มีบันทึก' : d === 0 ? 'บันทึกล่าสุดวันนี้' : `บันทึกล่าสุด ${d.toLocaleString()} วันก่อน`,
        `เดือนนี้ ${c.month} ครั้ง`, `ปีนี้ ${c.year} ครั้ง`,
      ].join(' · ');
      const owner = farmersState.data?.find((f) => f.farmer_id === p.farmer_id)?.full_name;
      const card = UI2 ? newCard({
        kind: 'plot', title: p.plot_name ?? p.plot_id, color: plotColor(p),
        typeText: p.plot_status === 'ปลูก' && p.plant_type ? p.plant_type : (p.plot_status ?? 'ว่าง'),
        area: Number(p.area_rai) || 0, owner, tambon: p.subdistrict, amphoe: p.district,
        last: l, month: c.month, year: c.year,
      }) : hoverCard({
        title: p.plot_name ?? p.plot_id,
        chip: { text: p.plot_status === 'ปลูก' && p.plant_type ? p.plant_type : (p.plot_status ?? 'ว่าง'), color: plotColor(p) },
        sub: `${(Number(p.area_rai) || 0).toFixed(1)} ไร่`,
        lastLabel: 'บันทึกล่าสุด', last: l, month: c.month, year: c.year,
        rows: [
          ['เจ้าของ', owner ?? 'ไม่ทราบ'],
          ...((p.subdistrict || p.district) ? [['ที่ตั้ง', [p.subdistrict && `ต.${p.subdistrict}`, p.district && `อ.${p.district}`].filter(Boolean).join(' ')] as [string, string]] : []),
        ],
        warn: d !== null && d > 90 ? `ไม่ได้อัปเดต ${d.toLocaleString()} วัน · ควรลงพื้นที่` : undefined,
      });
      out.set(p.plot_id, { last: l, month: c.month, year: c.year, tip, card });
    });
    return out;
  }, [allPlots, moveState.data, badgeCountState.data, farmersState.data]);
  const yardBadgeInfo = useMemo(() => {
    const out = new Map<string, YardBadgeInfo>();
    const stats = yardStatState.data;
    if (!stats) return out;
    (yardsState.data ?? []).forEach((y) => {
      const st = stats.get(y.yard_id);
      if (!st || !st.last_date) return;
      const d = daysAgo(st.last_date);
      const parts = [
        `${y.yard_name ?? y.yard_id}`,
        y.network_type ?? 'ไม่ระบุเครือ',
        d === null ? '' : d === 0 ? 'ส่งล่าสุดวันนี้' : `ส่งล่าสุด ${d.toLocaleString()} วันก่อน`,
        st.month !== null ? `เดือนนี้ ${st.month}` : '',
        st.year !== null ? `ปีนี้ ${st.year}` : '',
        st.tons != null ? `(เคยส่ง ${Math.round(Number(st.tons)).toLocaleString()} ตัน)` : '',
      ].filter(Boolean);
      const card = UI2 ? newCard({
        kind: 'yard', title: y.yard_name ?? y.yard_id, color: networkColor(y.network_type),
        typeText: y.network_type || 'ไม่ทราบสถานะ', place: [y.district && `อ.${y.district}`, y.province].filter(Boolean).join(' '),
        last: st.last_date, month: st.month, year: st.year, tons: st.tons, flagged: !!y.alert_flag,
      }) : hoverCard({
        title: y.yard_name ?? y.yard_id,
        chip: { text: y.network_type || 'ไม่ทราบสถานะ', color: networkColor(y.network_type) },
        sub: [y.district && `อ.${y.district}`, y.province].filter(Boolean).join(' '),
        lastLabel: 'ส่งล่าสุด', last: st.last_date, month: st.month, year: st.year,
        rows: [
          ...(st.tons != null ? [['ส่งรวมทั้งหมด', `${Math.round(Number(st.tons)).toLocaleString()} ตัน`] as [string, string]] : []),
          ...(st.slips != null ? [['ใบชั่งทั้งหมด', `${Number(st.slips).toLocaleString()} ใบ`] as [string, string]] : []),
        ],
        warn: y.alert_flag ? (y.alert_reason || 'ลานติดธงเตือน') : d !== null && d > 90 ? `เงียบ ${d.toLocaleString()} วัน · ควรโทรตาม` : undefined,
      });
      out.set(y.yard_id, { last: st.last_date, month: st.month, year: st.year, tip: parts.join(' · '), card });
    });
    return out;
  }, [yardStatState.data, yardsState.data]);
  // โรงงานคู่แข่ง: การ์ดราคา (แทนสถิติส่งมัน) — ราคาล่าสุดจากแท็บราคารับซื้อ + เทียบราคาเฉลี่ยเรา
  const factoryIds = useMemo(() => (yardsState.data ?? []).filter((y) => y.network_type === 'โรงงานคู่แข่ง').map((y) => y.yard_id), [yardsState.data]);
  const factoryState = useAsync(async () => ({ prices: await getLatestFactoryPrices(factoryIds), ours: await getOurAvgPrice() }), [factoryIds.join(','), yardReload]);
  const yardCards = useMemo(() => {
    const out = new Map(yardBadgeInfo);
    (yardsState.data ?? []).filter((y) => y.network_type === 'โรงงานคู่แข่ง').forEach((y) => {
      const p = factoryState.data?.prices.get(y.yard_id);
      const o = factoryState.data?.ours;
      out.set(y.yard_id, { last: null, month: null, year: null, tip: y.yard_name ?? y.yard_id, card: factoryCard({
        title: y.yard_name ?? y.yard_id, color: networkColor(y.network_type), place: [y.district && `อ.${y.district}`, y.province].filter(Boolean).join(' '),
        rai: p?.rai ?? null, lan: p?.lan ?? null, starch: p?.starch ?? null, date: p?.date ?? null,
        ourRai: o?.rai ?? null, ourLan: o?.lan ?? null, ourLabel: o?.label ?? '',
      }) });
    });
    return out;
  }, [yardBadgeInfo, yardsState.data, factoryState.data]);
  // กล่อง "แสดงบนแผนที่" แบบ A1 (คุณเบนส์ 23 พ.ย. 2569): การ์ดแยกทีละเรื่อง — พื้นหลัง · ลานรับซื้อ · ข้อมูลอื่น · ป้ายตัวเลข
  function layerCards(big = false) {
    const row = big ? 'py-2.5' : 'py-2';
    const Toggle = ({ on }: { on: boolean }) => (
      <span className={`relative h-5 w-9 shrink-0 rounded-full transition ${on ? 'bg-emerald-600' : 'bg-neutral-300'}`}>
        <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-all ${on ? 'left-[18px]' : 'left-0.5'}`} />
      </span>
    );
    const Card = ({ icon: Icon, title, children }: { icon: typeof MapIcon; title: string; children: React.ReactNode }) => (
      <div className="mb-2 rounded-xl bg-white p-3">
        <div className="mb-2 flex items-center gap-1.5 text-xs font-medium text-neutral-500"><Icon size={14} />{title}</div>
        {children}
      </div>
    );
    const Seg = <T extends string>({ items, value, onPick }: { items: { v: T; label: string }[]; value: T; onPick: (v: T) => void }) => (
      <div className="grid gap-1 rounded-lg bg-neutral-100 p-1" style={{ gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))` }}>
        {items.map((it) => (
          <button key={it.v} onClick={() => onPick(it.v)} className={`rounded-md ${big ? 'py-2 text-sm' : 'py-1.5 text-xs'} font-medium ${value === it.v ? 'bg-white text-emerald-800 shadow' : 'text-neutral-500 hover:text-neutral-700'}`}>{it.label}</button>
        ))}
      </div>
    );
    const gistdaAct = () => { const on = !showGistda; setShowGistda(on); setGistdaStatus(null); const m = mapRef.current; if (on && m && m.getZoom() < GISTDA_MIN_ZOOM) m.setZoom(GISTDA_MIN_ZOOM); };
    return (
      <>
        <Card icon={MapIcon} title="พื้นหลังแผนที่">
          <div className="grid grid-cols-2 gap-2">
            {([[false, 'แผนที่ถนน', 'bg-[#e8efdc]'], [true, 'ดาวเทียม', 'bg-[#4a4a44]']] as const).map(([v, label, bg]) => (
              <button key={label} onClick={() => setSatellite(v)} className={`rounded-lg p-1 text-center text-xs font-medium ${satellite === v ? 'border-2 border-emerald-600 text-emerald-800' : 'border border-neutral-200 text-neutral-600'}`}>
                <span className={`mb-1 block h-8 rounded-md ${bg}`} />{label}
              </button>
            ))}
          </div>
        </Card>
        {!noYardData && <Card icon={Warehouse} title="ลานรับซื้อ">
          <button onClick={() => setShowYards((v) => !v)} className={`flex w-full items-center gap-2.5 text-left ${row}`}>
            <span className="flex-1"><span className="block text-neutral-800">แสดงหมุดลาน</span><span className="block text-[11px] text-neutral-500">สีตามประเภทลาน</span></span>
            <Toggle on={showYards} />
          </button>
          {showYards && (
            <>
              <div className="mb-1 mt-1 text-[11px] text-neutral-500">วงรัศมีรับซื้อ</div>
              <Seg items={[{ v: 'off', label: 'ปิด' }, { v: 'selected', label: 'ลานที่เลือก' }, { v: 'all', label: 'ทุกลาน' }]} value={radiusMode} onPick={(v) => setRadiusMode(v as RadiusMode)} />
            </>
          )}
        </Card>}
        <Card icon={Layers3} title="ข้อมูลอื่น">
          <button onClick={() => setShowBranches((v) => !v)} className={`flex w-full items-center gap-2.5 text-left ${row}`}>
            <Building2 size={17} className="shrink-0 text-violet-600" />
            <span className="flex-1 text-neutral-800">สาขาโรงงานเรา</span>
            <Toggle on={showBranches} />
          </button>
          <button onClick={gistdaAct} className={`flex w-full items-center gap-2.5 border-t border-neutral-100 text-left ${row}`}>
            <Wheat size={17} className="shrink-0 text-emerald-700" />
            <span className="flex-1"><span className="block text-neutral-800">พื้นที่ปลูกมัน</span><span className="block text-[11px] text-neutral-500">ดาวเทียม GISTDA · ต้องซูมเข้าใกล้</span></span>
            <Toggle on={showGistda} />
          </button>
        </Card>
        <Card icon={Hash} title="ป้ายตัวเลขบนหมุด">
          <Seg items={BADGE_MODES} value={badgeMode} onPick={pickBadge} />
        </Card>
        <button onClick={() => { setLegend((v) => !v); setLayerPop(false); setLayerSheet(false); }} className="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left text-emerald-700 hover:bg-white">
          <Palette size={16} /> สีแต่ละอย่างหมายถึงอะไร
        </button>
      </>
    );
  }

  const badges = useMemo(() => (badgeMode === 'off' ? null : { plots: plotBadgeInfo, yards: yardBadgeInfo, showPlots: badgeMode === 'all' || badgeMode === 'plots', showYards: badgeMode === 'all' || badgeMode === 'yards' }), [badgeMode, plotBadgeInfo, yardBadgeInfo]);

  const staleIds = useMemo(() => {
    const out = new Set<string>();
    const nowBE = String(new Date().getFullYear() + 543);
    if ((gy && gy !== nowBE) || !moveState.data) return out;
    allPlots.forEach((p) => {
      if (PERMANENT_STATUS.includes(p.plot_status ?? '')) return;
      const d = daysSince(moveState.data!.get(p.plot_id));
      if (d === null || d >= STALE_DAYS) out.add(p.plot_id);
    });
    return out;
  }, [allPlots, moveState.data, gy]);
  const plots = useMemo(
    () => yearPlots.filter((p) =>
      (!plantFilter || p.plant_type === plantFilter) &&
      (!farmerId || p.farmer_id === farmerId) &&
      matchArea(p, gp, gd, gs)
    ),
    [yearPlots, plantFilter, farmerId, gp, gd, gs]
  );
  const selFarmer = farmersState.data?.find((f) => f.farmer_id === farmerId);
  // ลานก็ตามตัวกรองจังหวัดด้วย (เดิมกรองแค่แปลง — เลือกจังหวัดแล้วหมุดลานจังหวัดอื่นยังโชว์)
  const yardsFiltered = useMemo(
    () => (yardsState.data ?? []).filter((y) => matchArea(y, gp, gd, gs)),
    [yardsState.data, gp, gd, gs]
  );
  // เลือกพื้นที่ที่ไม่มีแปลง (เช่น ยโสธร/ร้อยเอ็ด มีแต่ลาน) → ซูมไปที่ลานในพื้นที่นั้นแทน (แม้ปุ่มลานซ่อนอยู่)
  const areaFitFallback = useMemo<[number, number][]>(
    () => (gp || gd || gs)
      ? yardsFiltered.map((y) => [Number(y.latitude), Number(y.longitude)] as [number, number]).filter(([a, b]) => a && b)
      : [],
    [yardsFiltered, gp, gd, gs]
  );

  const [drawing, setDrawing] = useState(false);
  const [points, setPoints] = useState<[number, number][]>([]);
  const [showForm, setShowForm] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveErr, setSaveErr] = useState('');
  const thisBEYear = String(new Date().getFullYear() + 543);
  const emptyForm = { plot_name: '', farmer_id: '', plot_status: 'ปลูก', plant_type: '', province: '', district: '', subdistrict: '', year_registered: thisBEYear, notes: '' };
  const [form, setForm] = useState(emptyForm);
  // เกษตรกรที่เพิ่งเพิ่มจากฟอร์มวาดแปลง (ยังไม่อยู่ใน farmersState จนกว่าจะโหลดหน้าใหม่)
  const [newFarmers, setNewFarmers] = useState<OwnerOption[]>([]);
  const [geoBusy, setGeoBusy] = useState(false);
  async function fillLocationFromCoords(force = false) {
    if (points.length < 3) return;
    if (!force && (form.province || form.district)) return;
    setGeoBusy(true);
    try {
      const c = centroid(points);
      const a = await reverseGeocode(c[0], c[1]);
      setForm((f) => ({ ...f, province: force ? a.province : f.province || a.province, district: force ? a.district : f.district || a.district, subdistrict: force ? a.subdistrict : f.subdistrict || a.subdistrict }));
    } catch { /* เงียบ — ผู้ใช้กรอกเองได้ */ } finally { setGeoBusy(false); }
  }
  const [selId, setSelId] = useState<string | null>(null);
  const [parent, setParent] = useState<{ id: string; name: string; ring: [number, number][] } | null>(null);
  const [editGeoId, setEditGeoId] = useState<string | null>(null);
  const [split, setSplit] = useState(false); // แยกแปลง: วาดแปลงรองต่อเนื่อง
  const [splitCount, setSplitCount] = useState(0);
  // หา selPlot จาก allPlots (ไม่ใช่ plots ที่ถูก filter) → เปิดแปลงหลัก/รองข้าม filter ได้
  const selPlot = allPlots.find((p) => p.plot_id === selId) ?? null;

  // เกษตรกรที่เลือกมีหลายแปลง → เลื่อนดูทีละแปลงได้ (บินกล้องไปแต่ละแปลง)
  const farmerPlots = useMemo(
    () => (farmerId ? allPlots.filter((p) => p.farmer_id === farmerId) : []),
    [farmerId, allPlots]
  );
  function flyToPlot(p: Plot) {
    const ring = parseRing(p.geojson);
    if (ring.length > 2) mapRef.current?.flyTo(centroid(ring), 17);
  }
  function goToFarmerPlot(step: 1 | -1) {
    if (farmerPlots.length === 0) return;
    const curIdx = farmerPlots.findIndex((p) => p.plot_id === selId);
    const next = farmerPlots[(curIdx + step + farmerPlots.length) % farmerPlots.length] ?? farmerPlots[0];
    setSelId(next.plot_id);
    flyToPlot(next);
  }

  // ค้นหาจากช่องบน header: เกษตรกร → แปลง → ลาน (ตัวแรกที่เจอ)
  const qSearch = sp.get('q');
  const qYard = sp.get('yard'); // ?yard=Y-001 — มาจากปุ่ม "ดูแผนที่" บนการ์ดหน้าลาน (ใช้ id ไม่ใช่ชื่อ กันลานชื่อซ้ำ)
  const notFoundRef = useRef<string>(''); // กัน toast "ไม่พบ" ซ้ำต่อคำค้นเดียว
  const [flyPlotId, setFlyPlotId] = useState<string | null>(null);

  // บิน+ซูมไปแปลงเป้าหมาย (จากการค้นหา/คลิกจาก modal) — หน่วง 450ms ให้ map mount + auto-fit จบก่อน จะได้ไม่โดนซูมออกทับ
  useEffect(() => {
    if (!flyPlotId) return;
    const p = allPlots.find((x) => x.plot_id === flyPlotId);
    if (!p) return; // แปลงยังไม่โหลด — รอ allPlots เปลี่ยนแล้ว effect รันใหม่
    const ring = parseRing(p.geojson);
    if (ring.length < 3) { setFlyPlotId(null); return; }
    // อย่า setFlyPlotId(null) ก่อน timeout — จะ re-render → cleanup clearTimeout ตัดทิ้งก่อนบิน
    const t = setTimeout(() => {
      const m = mapRef.current;
      if (m) { m.invalidateSize(); m.fitBounds(ring as [number, number][], { padding: [50, 50], maxZoom: 18 }); }
      setFlyPlotId(null);
    }, 450);
    return () => clearTimeout(t);
  }, [flyPlotId, allPlots]);
  // เปิดแผนที่พร้อม ?yard=<id> → บินไปหมุดลานนั้น + เปิด YardDetail ให้เลย
  useEffect(() => {
    if (!qYard || yardsState.loading) return;
    const y = (yardsState.data ?? []).find((v) => v.yard_id === qYard);
    if (!y) return;
    if (y.latitude != null && y.longitude != null) {
      const t = setTimeout(() => {
        mapRef.current?.invalidateSize();
        mapRef.current?.flyTo([Number(y.latitude), Number(y.longitude)], 14);
      }, 450); // รอ map mount + auto-fit จบก่อน ไม่งั้นโดนซูมออกทับ
      setSelYard(y);
      return () => clearTimeout(t);
    }
    setSelYard(y); // ไม่มีพิกัด → เปิดรายละเอียดอย่างเดียว
  }, [qYard, yardsState.loading, yardsState.data]);

  useEffect(() => {
    const s = qSearch?.trim().toLowerCase();
    if (!s) return;
    // รอ data ครบก่อน (plots/farmers/yards โหลด async ทีละชุด) ไม่งั้นตัดสิน "ไม่พบ" ผิดตอนยังโหลด → เด้งซ้ำ
    if (loading || farmersState.loading || yardsState.loading) return;
    const farmerMatch = (farmersState.data ?? []).find((f) => (f.full_name ?? '').toLowerCase().includes(s));
    if (farmerMatch) {
      setFarmerId(farmerMatch.farmer_id); setSidebar(false); // ไม่เด้งลิสต์เกษตรกร 172 คน — แค่กรอง+บินไปแปลงเขา (pill/nav ขึ้นเอง)
      const fp = allPlots.find((p) => p.farmer_id === farmerMatch.farmer_id && parseRing(p.geojson).length > 2);
      if (fp) setFlyPlotId(fp.plot_id);
      return;
    }
    const plotMatch = allPlots.find((p) => p.plot_id.toLowerCase() === s) // ตรงรหัสก่อน (จาก suggestion — กันชื่อซ้ำ)
      ?? allPlots.find((p) => (p.plot_name ?? '').toLowerCase().includes(s) || p.plot_id.toLowerCase().includes(s));
    if (plotMatch) {
      setFarmerId(null); setSidebar(false); // ล้าง farmer filter ที่ค้าง ไม่งั้นแปลงที่หาไม่อยู่ในชั้นที่วาด = มองไม่เห็น
      setSelId(plotMatch.plot_id);
      setFlyPlotId(plotMatch.plot_id); // บินไปหาใน focus effect (หน่วงให้ชนะ auto-fit/mount)
      return;
    }
    const yardMatch = (yardsState.data ?? []).find((y) => (y.yard_name ?? '').toLowerCase().includes(s));
    if (yardMatch?.latitude && yardMatch?.longitude) { mapRef.current?.flyTo([yardMatch.latitude, yardMatch.longitude], 14); return; }
    if (notFoundRef.current !== s) { notFoundRef.current = s; toast(`ไม่พบ "${qSearch}"`, 'error'); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [qSearch, loading, farmersState.loading, yardsState.loading, farmersState.data, allPlots, yardsState.data]);

  // เข้าหน้าแผนที่ครั้งแรก (ไม่มี filter/ค้นหาค้างมาจากไหน) → หาตำแหน่งฉันอัตโนมัติ (เหมือนกดปุ่มตำแหน่งของฉัน)
  const autoLocatedRef = useRef(false);
  useEffect(() => {
    if (loading || autoLocatedRef.current) return;
    if (farmerId || plantFilter || gp || gd || gs || gy || qSearch) return; // มี filter/ค้นหาอยู่แล้ว ไม่ทับมุมมองที่ตั้งใจเปิดมา
    autoLocatedRef.current = true;
    locateMe();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading]);

  const area = useMemo(() => polygonAreaRai(points), [points]);
  // เปิดฟอร์มบันทึกแปลง → ดึงตำบล/อำเภอ/จังหวัดจากพิกัดให้เอง (ถ้ายังว่าง)
  useEffect(() => { if (showForm) fillLocationFromCoords(false); /* eslint-disable-line */ }, [showForm]);
  const PROTECTED = ['ขายแล้ว', 'โอน/มรดก'];
  // แปลงรองพี่น้องในแปลงหลัก (id + ring + สถานะ + protected)
  const siblings = useMemo(
    () => (parent ? allPlots.filter((p) => p.parent_plot_id === parent.id && p.geojson).map((p) => ({
      id: p.plot_id, ring: parseRing(p.geojson), status: p.plot_status ?? '', protected: PROTECTED.includes(p.plot_status ?? ''),
    })) : []),
    [parent, allPlots]
  );
  const siblingRings = useMemo(() => siblings.map((s) => s.ring), [siblings]);
  // แก้ขอบเขตแปลงรองเดิม (editGeoId ไม่ผ่าน parent state) → หา ring แปลงหลักของมันเอง ให้ snap ระหว่างวาดเหมือนวาดแปลงรองใหม่
  const editMasterRing = useMemo(() => {
    if (!editGeoId) return null;
    const p = allPlots.find((pp) => pp.plot_id === editGeoId);
    if (!p?.parent_plot_id) return null;
    const m = allPlots.find((pp) => pp.plot_id === p.parent_plot_id);
    return m?.geojson ? parseRing(m.geojson) : null;
  }, [editGeoId, allPlots]);
  // พื้นที่แปลงหลัก + แบ่งไปแล้ว + เหลือ (ไร่) — โชว์ตอนแบ่ง
  const masterRai = useMemo(() => (parent ? polygonAreaRai(parent.ring) : 0), [parent]);
  const usedRai = useMemo(() => siblings.reduce((s, x) => s + polygonAreaRai(x.ring), 0), [siblings]);
  const remainRai = Math.max(0, masterRai - usedRai - area);

  useEffect(() => {
    const el = mapRef.current?.getContainer();
    if (el) el.style.cursor = pinMode ? 'crosshair' : '';
    if (!pinMode) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setPinMode(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [pinMode]);
  // ปุ่มเดียว "ปักหมุด" → แตะแผนที่ → ฟอร์มให้เลือก ลานรับซื้อ / โรงงานคู่แข่ง
  function startPin() {
    setLayerPop(false); setLayerSheet(false); setTapCard(null);
    setPinMode((m) => !m);
  }
  function dropPin(p: [number, number]) {
    setPinMode(false);
    if (!showYards) setShowYards(true);
    setNewYardAt({ latitude: p[0], longitude: p[1] });
  }

  function startDraw() {
    setPinMode(false);
    setParent(null);
    setEditGeoId(null);
    setDrawing(true);
    setPoints([]);
    setShowForm(false);
    setSaveErr('');
  }
  // คลิกขวา "วาดตรงนี้" → เริ่มวาดโดยมีจุดแรก
  function startDrawAt(p: [number, number]) {
    setParent(null);
    setEditGeoId(null);
    setDrawing(true);
    setPoints([p]);
    setShowForm(false);
    setSaveErr('');
  }
  // วาดแปลงรอง (parent = แปลงหลัก · สืบเจ้าของ · snap ในขอบ)
  function startDrawSub(id: string, farmerId: string | null, name: string, geojson: unknown) {
    setParent({ id, name, ring: parseRing(geojson) });
    setForm((f) => ({ ...f, farmer_id: farmerId ?? '', plot_name: '' }));
    setSelId(null);
    setSplit(false);
    setEditGeoId(null);
    setDrawing(true);
    setPoints([]);
    setShowForm(false);
    setSaveErr('');
  }
  // แยกแปลง: วาดแปลงรองหลายอันติดกันในแปลงหลักเดียว (เสร็จ 1 → วาดต่อ)
  function startSplit(id: string, farmerId: string | null, name: string, geojson: unknown) {
    setParent({ id, name, ring: parseRing(geojson) });
    setForm((f) => ({ ...f, farmer_id: farmerId ?? '', plot_name: '' }));
    setSelId(null);
    setSplit(true);
    setSplitCount(0);
    setEditGeoId(null);
    setDrawing(true);
    setPoints([]);
    setShowForm(false);
    setSaveErr('');
  }
  // แก้ขอบเขตแปลงเดิม (วาดใหม่)
  function startEditGeo(id: string) {
    setEditGeoId(id);
    setParent(null);
    setSelId(null);
    setDrawing(true);
    setPoints([]);
    setShowForm(false);
    setSaveErr('');
  }
  function cancel() {
    setDrawing(false);
    setPoints([]);
    setShowForm(false);
    setParent(null);
    setEditGeoId(null);
    setSplit(false);
    setSplitCount(0);
  }
  // แตะแผนที่: ดูดมุมเดิม → กันออกนอกหลัก → auto-close เมื่อใกล้จุดแรก
  const SNAP = 0.00025; // ~25 ม.
  // ปิดรูปได้แค่ 2 ทาง (ตั้งใจเท่านั้น): แตะจุดแรก (จุดเขียว) หรือกดปุ่ม "บันทึก" ที่ toolbar
  // เดิมมี auto-close ตอนคลิกใกล้จุดแรก แต่ snapVertex ดูดคลิกไปชนมุมแปลงหลักได้ →
  // คลิกที่ "ดูเหมือน" ไม่ใกล้จุดแรกเลย กลับโดน snap ไปทับพิกัดเดียวกับจุดแรกโดยไม่ตั้งใจ ฟอร์มเลยเด้งเอง
  function handleMapClick(p: [number, number]) {
    const masterRing = parent?.ring ?? editMasterRing;
    let np = p;
    if (masterRing?.length) {
      np = snapVertex(p, [masterRing, ...siblingRings], SNAP) ?? snapInside(p, masterRing);
    } else {
      np = snapVertex(p, siblingRings, SNAP) ?? p;
    }
    setPoints((prev) => [...prev, np]);
  }
  function handleMovePoint(i: number, ll: [number, number]) {
    const masterRing = parent?.ring ?? editMasterRing;
    const np = masterRing?.length ? snapInside(ll, masterRing) : ll;
    setPoints((prev) => prev.map((q, idx) => (idx === i ? np : q)));
  }

  async function save() {
    if (editGeoId) {
      if (!(await confirmDialog('ยืนยันการแก้ไขขอบเขตแปลงนี้?'))) return;
    }
    setSaving(true);
    setSaveErr('');
    try {
      if (editGeoId) {
        const editedPlot = allPlots.find((p) => p.plot_id === editGeoId);
        if (!editedPlot) throw new Error('ไม่พบแปลง');
        if (editedPlot.parent_plot_id) {
          // ---- แก้ขอบเขตแปลงรอง: ต้องอยู่ในแปลงหลัก + ห้ามทับพี่น้องที่ขาย/โอนแล้ว ----
          const masterRing = editMasterRing;
          if (masterRing?.length) {
            const clipped = clipToMaster(points, masterRing);
            if (clipped.length < 3 || ringAreaDeg(clipped) < ringAreaDeg(points) * 0.999) {
              throw new Error('ขอบเขตที่แก้ไขยื่นออกนอกแปลงหลัก — ไม่อนุญาตให้บันทึกพื้นที่เกินขอบเขตแปลงหลัก');
            }
          }
          const editedSiblings = allPlots.filter(
            (p) => p.parent_plot_id === editedPlot.parent_plot_id && p.plot_id !== editGeoId && p.geojson
          );
          for (const s of editedSiblings) {
            if (!PROTECTED.includes(s.plot_status ?? '')) continue;
            const sRing = parseRing(s.geojson);
            if (overlapAreaDeg(points, sRing) > ringAreaDeg(points) * 0.001) {
              throw new Error(`ขอบเขตทับแปลง "${s.plot_name ?? s.plot_id}" ที่ ${s.plot_status} ไปแล้ว — ห้ามแก้ไขให้ไปทับพื้นที่นั้น`);
            }
          }
        } else {
          // ---- แก้ขอบเขตแปลงหลัก: ห้ามทับแปลงหลักอื่น + ต้องคุมพื้นที่แปลงรองเดิมให้ครบ (รวมที่ขาย/โอนแล้ว) ----
          const drawnArea = ringAreaDeg(points);
          // เทียบ % ทับกับพื้นที่ "เล็กกว่า" ของสองแปลง ไม่ใช่แค่พื้นที่ที่วาด —
          // ไม่งั้นแปลงหลักใหม่ที่วาดใหญ่มากจะกลืนแปลงหลักเล็กข้างในได้ทั้งแปลงโดย % ทับยังต่ำกว่า threshold อยู่
          const hitMaster = allPlots.find((p) => {
            if (p.parent_plot_id || p.plot_id === editGeoId || !p.geojson) return false;
            const otherRing = parseRing(p.geojson);
            const otherArea = ringAreaDeg(otherRing);
            const overlap = overlapAreaDeg(points, otherRing);
            return overlap > Math.min(drawnArea, otherArea) * 0.05;
          });
          if (hitMaster) throw new Error(`ขอบเขตใหม่ทับแปลงหลัก "${hitMaster.plot_name ?? hitMaster.plot_id}" — แปลงหลักซ้อนกันไม่ได้`);
          const ownSubs = allPlots.filter((p) => p.parent_plot_id === editGeoId && p.geojson);
          for (const s of ownSubs) {
            const sRing = parseRing(s.geojson);
            const sArea = ringAreaDeg(sRing);
            if (overlapAreaDeg(points, sRing) < sArea * 0.999) {
              throw new Error(`ขอบเขตใหม่เล็กกว่าแปลงรอง "${s.plot_name ?? s.plot_id}" ที่มีอยู่ (${s.plot_status ?? ''}) — แปลงหลักต้องคุมพื้นที่แปลงรองเดิมทั้งหมด`);
            }
          }
        }
        await updatePlotGeometry(editGeoId, points);
      } else if (parent) {
        // ---- แก้ทับ: clip เข้าแปลงหลัก → จัดการทับแปลงรองพี่น้อง ----
        let drawn = clipToMaster(points, parent.ring);
        if (drawn.length < 3) throw new Error('แปลงที่วาดอยู่นอกแปลงหลัก');
        const shrinkSibs: { id: string; ring: [number, number][] }[] = [];
        for (const s of siblings) {
          if (overlapAreaDeg(drawn, s.ring) < ringAreaDeg(drawn) * 0.001) continue; // ทับน้อยมาก ข้าม
          if (s.protected) {
            // ทับแปลงที่ขาย/โอน → แปลงที่วาดหดหลบเอง
            drawn = subtractRing(drawn, s.ring);
            if (drawn.length < 3) throw new Error(`พื้นที่ถูกแปลง "${s.status}" กินหมด — วาดที่อื่น`);
          } else {
            // ทับแปลงรองปกติ → แปลงรองเดิมหดให้
            const nr = subtractRing(s.ring, drawn);
            if (nr.length >= 3) shrinkSibs.push({ id: s.id, ring: nr });
          }
        }
        // สร้างแปลงใหม่ให้สำเร็จก่อน แล้วค่อยหดแปลงพี่น้อง
        // เดิมหดก่อน → ถ้า createPlot ล้ม (เน็ต/timeout/รหัสชน) แปลงเดิมถูกหดไปแล้วแต่ไม่มีแปลงใหม่มาแทน
        // = พื้นที่ของเกษตรกรหายเงียบๆ · สลับลำดับแล้วเคสแย่สุดคือแปลงทับกันชั่วคราว (เห็นได้ แก้ได้ ไม่หาย)
        await createPlot({ ...form, area_rai: polygonAreaRai(drawn), coords: drawn, parent_plot_id: parent.id });
        for (const ss of shrinkSibs) await updatePlotGeometry(ss.id, ss.ring);
      } else {
        // แปลงหลักใหม่: กันวาดทับแปลงหลักเดิม (แปลงหลักซ้อนกันไม่ได้)
        // เทียบ % ทับกับพื้นที่เล็กกว่าของสองแปลง (เหตุผลเดียวกับตอนแก้ขอบเขตแปลงหลักด้านบน)
        const drawnArea = ringAreaDeg(points);
        const hit = allPlots.find((p) => {
          if (p.parent_plot_id || !p.geojson) return false;
          const otherRing = parseRing(p.geojson);
          const otherArea = ringAreaDeg(otherRing);
          const overlap = overlapAreaDeg(points, otherRing);
          return overlap > Math.min(drawnArea, otherArea) * 0.05;
        });
        if (hit) throw new Error(`ทับแปลงหลัก "${hit.plot_name ?? hit.plot_id}" — แปลงหลักซ้อนกันไม่ได้ · ถ้าจะแบ่งในแปลงนั้นใช้ "วาดแปลงรอง/แยกแปลง" แทน`);
        await createPlot({ ...form, area_rai: area, coords: points, parent_plot_id: null });
      }
      setReloadKey((k) => k + 1);
      // แยกแปลง: บันทึกแล้ววาดแปลงรองถัดไปในแปลงหลักเดิม
      if (split && parent) {
        setSplitCount((n) => n + 1);
        setForm((f) => ({ ...f, plot_name: '' }));
        setPoints([]);
        setShowForm(false);
        setSaveErr('');
      } else {
        cancel();
        setForm(emptyForm);
      }
    } catch (e) {
      setSaveErr(e instanceof Error ? e.message : String(e));
      // ล้มกลางทางอาจเขียน DB ไปบางส่วนแล้ว → โหลดใหม่ให้แผนที่ตรงกับ DB เสมอ
      // เดิมไม่รีโหลดในเคส error ผู้ใช้จึงเห็นขอบเขตเดิมทั้งที่ DB เปลี่ยนไปแล้ว
      setReloadKey((k) => k + 1);
    } finally {
      setSaving(false);
    }
  }

  return (
    <main ref={mainRef} className="relative h-full w-full bg-neutral-200">
      {/* info */}
      <div className={newMobile ? "absolute left-2 right-14 top-2 z-[1000] flex flex-wrap items-center gap-1.5 sm:left-3 sm:right-auto sm:top-3 sm:gap-2" : "absolute left-3 top-3 z-[1000] flex max-w-[200px] flex-wrap items-center gap-2 sm:max-w-none"}>
        <button onClick={() => setSidebar((s) => !s)} aria-label="รายชื่อเกษตรกร" className="inline-flex items-center gap-1.5 rounded-lg bg-white px-2.5 py-1.5 text-sm font-medium text-neutral-700 shadow sm:px-3">
          <Users size={15} /> <span className={newMobile ? "hidden sm:inline" : ""}>เกษตรกร</span>
        </button>
        <div className="rounded-lg bg-white/90 px-2.5 py-1.5 text-sm font-medium shadow sm:px-3">
          {loading ? 'กำลังโหลด…' : `${plots.length.toLocaleString()} แปลง`}
        </div>
        {staleIds.size > 0 && (
          <div className="inline-flex items-center gap-1.5 rounded-lg bg-white/90 px-2.5 py-1.5 text-sm font-medium text-amber-700 shadow sm:px-3 sm:text-neutral-600" title={`ไม่ได้อัปเดตเกิน ${STALE_DAYS} วัน`}>
            {newMobile && <Clock size={14} className="sm:hidden" />}
            <span className={`plot-stale-swatch h-3.5 w-3.5 rounded-sm border border-neutral-400 ${newMobile ? "hidden sm:inline-block" : "inline-block"}`} />
            <span className={newMobile ? "hidden sm:inline" : ""}>ไม่ได้อัปเดตนาน</span> {staleIds.size.toLocaleString()}
          </div>
        )}
        {selFarmer && (
          <button onClick={() => setFarmerId(null)} className="inline-flex items-center gap-1 rounded-lg bg-sky-600 px-3 py-1.5 text-sm font-medium text-white shadow">
            {selFarmer.full_name ?? selFarmer.farmer_id} <X size={14} />
          </button>
        )}
        {farmerPlots.length > 1 && (
          <div className="flex items-center gap-1 rounded-lg bg-white px-1 py-1 text-sm shadow">
            <button onClick={() => goToFarmerPlot(-1)} title="แปลงก่อนหน้า" className="grid h-7 w-7 place-items-center rounded text-neutral-600 hover:bg-neutral-100"><ChevronLeft size={16} /></button>
            <span className="px-1 text-xs text-neutral-500">
              แปลง {Math.max(1, farmerPlots.findIndex((p) => p.plot_id === selId) + 1)}/{farmerPlots.length}
            </span>
            <button onClick={() => goToFarmerPlot(1)} title="แปลงถัดไป" className="grid h-7 w-7 place-items-center rounded text-neutral-600 hover:bg-neutral-100"><ChevronRight size={16} /></button>
          </div>
        )}
        {plantFilter && (
          <button onClick={() => setSp({})} className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-sm font-medium text-white shadow">
            พืช: {plantFilter} <X size={14} />
          </button>
        )}
      </div>

      {sidebar && (
        <FarmerSidebar
          farmers={farmersState.data ?? []}
          selectedId={farmerId}
          onSelect={(id) => setFarmerId(id)}
          onClose={() => setSidebar(false)}
        />
      )}

      {/* toolbar */}
      <div className="absolute right-3 top-3 z-[1000] flex flex-col items-end gap-2">
        {!drawing && (
          // มือถือ: ปุ่มไอคอน 3 ปุ่ม (ชั้นแผนที่ · ตำแหน่งฉัน · คู่มือ) — ที่เหลือย้ายเข้าแผ่นชั้นแผนที่
          <div className={newMobile ? "flex flex-col gap-2 sm:hidden" : "hidden"}>
            <button onClick={() => setLayerSheet(true)} aria-label="เลือกสิ่งที่แสดงบนแผนที่" className="flex h-12 w-12 flex-col items-center justify-center gap-0.5 rounded-xl bg-white text-neutral-700 shadow"><SlidersHorizontal size={18} /><span className="text-[9px] font-medium leading-none">แสดงผล</span></button>
            <button onClick={locateMe} disabled={locating} aria-label="ตำแหน่งของฉัน" className="flex h-12 w-12 flex-col items-center justify-center gap-0.5 rounded-xl bg-white text-neutral-700 shadow disabled:opacity-50"><LocateFixed size={18} className={locating ? 'animate-pulse' : ''} /><span className="text-[9px] font-medium leading-none">ที่อยู่ฉัน</span></button>
            <button onClick={() => setShowGuide(true)} aria-label="คู่มือวิธีอ่านแผนที่" className="flex h-12 w-12 flex-col items-center justify-center gap-0.5 rounded-xl bg-white text-emerald-700 shadow"><BookOpen size={18} /><span className="text-[9px] font-medium leading-none">คู่มือ</span></button>
            <button onClick={() => setRouteOpen(true)} aria-label="วางเส้นทางแวะหลายจุด" className="flex h-12 w-12 flex-col items-center justify-center gap-0.5 rounded-xl bg-white text-neutral-700 shadow"><RouteIcon size={18} /><span className="text-[9px] font-medium leading-none">เส้นทาง</span></button>
          </div>
        )}
        {!drawing && UI2 && (
          // คอมแบบใหม่: ปุ่มวาดแปลง + ไอคอน 5 ปุ่ม (ชั้นแผนที่ · ตำแหน่ง · คู่มือ | เต็มจอ · Export) — คุณเบนส์ 21 พ.ย. 2569
          <div className="relative hidden flex-col items-end gap-2 sm:flex">
            {canWrite() && (
              // ปุ่มเพิ่มข้อมูล: วาดแปลง · ปักลาน · ปักโรงงานคู่แข่ง (คุณเบนส์ 23 พ.ย. 2569)
              <div className="flex flex-col overflow-hidden rounded-xl bg-white shadow">
                <button onClick={startDraw} title="วาดแปลงใหม่" aria-label="วาดแปลงใหม่" className="flex h-12 w-12 flex-col items-center justify-center gap-0.5 bg-emerald-600 text-white hover:bg-emerald-700"><Pencil size={18} /><span className="text-[9px] font-medium leading-none">วาดแปลง</span></button>
                <button onClick={startPin} title="ปักหมุดลาน / โรงงานคู่แข่ง" aria-label="ปักหมุดลานหรือโรงงานคู่แข่ง" className={`flex h-12 w-12 flex-col items-center justify-center gap-0.5 border-t border-neutral-100 ${pinMode ? 'bg-amber-50 text-amber-800' : 'text-neutral-700 hover:bg-neutral-50'}`}><MapPinPlus size={18} /><span className="text-[9px] font-medium leading-none">ปักหมุด</span></button>
              </div>
            )}
            <div className="flex flex-col overflow-hidden rounded-xl bg-white shadow">
              <button onClick={() => setLayerPop((v) => !v)} title="เลือกสิ่งที่แสดงบนแผนที่" aria-label="เลือกสิ่งที่แสดงบนแผนที่" className={`flex h-12 w-12 flex-col items-center justify-center gap-0.5 ${layerPop ? 'bg-emerald-50 text-emerald-700' : 'text-neutral-700 hover:bg-neutral-50'}`}><SlidersHorizontal size={18} /><span className="text-[9px] font-medium leading-none">แสดงผล</span></button>
              <button onClick={locateMe} disabled={locating} title="ตำแหน่งของฉัน" aria-label="ตำแหน่งของฉัน" className="flex h-12 w-12 flex-col items-center justify-center gap-0.5 border-t border-neutral-100 text-neutral-700 hover:bg-neutral-50 disabled:opacity-50"><LocateFixed size={18} className={locating ? 'animate-pulse' : ''} /><span className="text-[9px] font-medium leading-none">ที่อยู่ฉัน</span></button>
              <button onClick={() => setShowGuide(true)} title="คู่มือ: วิธีอ่านแผนที่" aria-label="คู่มือ" className="flex h-12 w-12 flex-col items-center justify-center gap-0.5 border-t border-neutral-100 text-emerald-700 hover:bg-neutral-50"><BookOpen size={18} /><span className="text-[9px] font-medium leading-none">คู่มือ</span></button>
              <button onClick={() => setRouteOpen(true)} title="วางเส้นทางแวะหลายจุด" aria-label="วางเส้นทางแวะหลายจุด" className={`flex h-12 w-12 flex-col items-center justify-center gap-0.5 border-t border-neutral-100 ${routeOpen ? 'bg-emerald-50 text-emerald-700' : 'text-neutral-700 hover:bg-neutral-50'}`}><RouteIcon size={18} /><span className="text-[9px] font-medium leading-none">เส้นทาง</span></button>
            </div>
            <div className="flex flex-col items-center rounded-xl bg-white shadow">
              <button onClick={toggleFull} title="เต็มจอ" aria-label="เต็มจอ" className="flex h-12 w-12 flex-col items-center justify-center gap-0.5 rounded-t-xl text-neutral-700 hover:bg-neutral-50"><Maximize2 size={18} /><span className="text-[9px] font-medium leading-none">เต็มจอ</span></button>
              <div className="border-t border-neutral-100"><ExportPlotsButton iconOnly /></div>
            </div>
            {layerPop && (
              <>
                <div className="fixed inset-0 z-[-1]" onClick={() => setLayerPop(false)} />
                <div className="absolute right-14 top-0 max-h-[calc(100vh-6rem)] w-72 overflow-y-auto rounded-2xl bg-neutral-100 p-2 text-sm shadow-xl">
                  <div className="flex items-center px-2 pb-2 pt-1">
                    <span className="flex-1 font-semibold text-neutral-800">แสดงบนแผนที่</span>
                    <button onClick={() => setLayerPop(false)} aria-label="ปิด" className="grid h-7 w-7 place-items-center rounded-lg text-neutral-500 hover:bg-white"><X size={16} /></button>
                  </div>
                  {layerCards()}
                </div>
              </>
            )}
          </div>
        )}
        {!drawing && UI2 ? null : !drawing ? (
          <div className={newMobile ? "hidden flex-col items-end gap-2 sm:flex" : "flex flex-col items-end gap-2"}>
            {canWrite() && (
              <button onClick={startDraw} className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2 text-sm font-medium text-white shadow hover:bg-emerald-700">
                <Pencil size={15} /> วาดแปลงใหม่
              </button>
            )}
            <button onClick={() => setRouteOpen(true)} className="inline-flex items-center gap-1.5 rounded-lg bg-white px-3 py-1.5 text-xs font-medium text-neutral-700 shadow">
              <RouteIcon size={14} /> วางเส้นทาง
            </button>
            {!noYardData && <button
              onClick={() => setShowYards((s) => !s)}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium shadow ${showYards ? 'bg-red-600 text-white' : 'bg-white text-neutral-600'}`}
            >
              <Warehouse size={14} /> ลาน {showYards ? 'ซ่อน' : 'แสดง'}
            </button>}
            {showYards && !noYardData && (
              <button
                onClick={() => setRadiusMode((m) => (m === 'off' ? 'selected' : m === 'selected' ? 'all' : 'off'))}
                title="วงรัศมีรับซื้อของลาน"
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium shadow ${radiusMode === 'off' ? 'bg-white text-neutral-600' : 'bg-amber-500 text-white'}`}
              >
                <CircleDashed size={14} /> รัศมี {radiusMode === 'off' ? 'ปิด' : radiusMode === 'selected' ? 'เฉพาะที่ชี้' : 'ทั้งหมด'}
              </button>
            )}
            <button
              onClick={() => setShowBranches((s) => !s)}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium shadow ${showBranches ? 'bg-violet-600 text-white' : 'bg-white text-neutral-600'}`}
            >
              <Building2 size={14} /> สาขา {showBranches ? 'ซ่อน' : 'แสดง'}
            </button>
            <button
              onClick={() => setBadgeMode((m) => { return m === 'all' ? 'yards' : m === 'yards' ? 'plots' : m === 'plots' ? 'off' : 'all'; })}
              title="กดเพื่อสลับ: ป้ายลาน → ป้ายลาน+แปลง → ปิดป้าย · นาฬิกา = กี่วันนับจากครั้งล่าสุด (แดง = เกิน 90 วัน) · วงกลม = เดือนนี้ · ดาว = ปีนี้ · ป้ายแปลงขึ้นเฉพาะแปลงที่เงียบเกิน 90 วัน"
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium shadow ${badgeMode !== 'off' ? 'bg-sky-700 text-white' : 'bg-white text-neutral-600'}`}
            >
              <Tags size={14} /> ป้าย: {BADGE_MODES.find((b) => b.v === badgeMode)?.label}
            </button>
            <button
              onClick={() => {
                const on = !showGistda;
                setShowGistda(on);
                setGistdaStatus(null);
                // เปิดตอนซูมไกล → ซูมเข้าให้เอง (กดแล้วต้องเห็นทันที — คุณเบนส์แจ้ง 20 พ.ย. 2569)
                const m = mapRef.current;
                if (on && m && m.getZoom() < GISTDA_MIN_ZOOM) m.setZoom(GISTDA_MIN_ZOOM);
              }}
              title="พื้นที่ปลูกมันสำปะหลังจากดาวเทียม GISTDA (อัปเดตทุก 2 สัปดาห์)"
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium shadow ${showGistda ? 'bg-neutral-800 text-white' : 'bg-white text-neutral-600'}`}
            >
              <Wheat size={14} /> พื้นที่ปลูกมัน (GISTDA) {showGistda ? 'ซ่อน' : 'แสดง'}
            </button>
            <div className="flex gap-1">
              <button onClick={() => setSatellite((s) => !s)} title="ดาวเทียม/ถนน" className="inline-flex items-center gap-1 rounded-lg bg-white px-2 py-1.5 text-xs text-neutral-600 shadow">
                {satellite ? <MapIcon size={14} /> : <Satellite size={14} />}
              </button>
              <button onClick={locateMe} disabled={locating} title="ตำแหน่งของฉัน" className="rounded-lg bg-white px-2 py-1.5 text-neutral-600 shadow disabled:opacity-50">
                <LocateFixed size={14} className={locating ? 'animate-pulse' : ''} />
              </button>
              <button onClick={() => setLegend((s) => !s)} title="คำอธิบายสี" className="rounded-lg bg-white px-2 py-1.5 text-neutral-600 shadow"><Info size={14} /></button>
              <button onClick={() => setShowGuide(true)} title="คู่มือ: วิธีอ่านแผนที่" className="inline-flex items-center gap-1 rounded-lg bg-white px-2 py-1.5 text-xs font-medium text-emerald-700 shadow"><BookOpen size={14} /> คู่มือ</button>
              <button onClick={toggleFull} title="เต็มจอ" className="rounded-lg bg-white px-2 py-1.5 text-neutral-600 shadow"><Maximize2 size={14} /></button>
              <ExportPlotsButton compact />
            </div>
          </div>
        ) : (
          <div className="flex flex-col items-end gap-2 rounded-xl bg-white/95 p-2 shadow">
            <div className="px-1 text-xs text-neutral-500">
              {editGeoId ? `แก้ขอบเขต ${editGeoId} · ` : split ? `แยกแปลง ${parent?.name} · แยกแล้ว ${splitCount} · ` : parent ? `แปลงรองของ ${parent.name} · ` : ''}
              แตะวางจุด · {points.length} จุด · {area.toFixed(2)} ไร่
              {points.length >= 3 && <span className="text-emerald-600"> · แตะจุดแรกเพื่อปิดรูป</span>}
            </div>
            {parent && (
              <div className="px-1 text-xs">
                <span className="text-neutral-500">แปลงหลัก {masterRai.toFixed(2)} ไร่ · แบ่งแล้ว {usedRai.toFixed(2)}</span>
                <span className={remainRai < 0.01 ? 'text-red-600' : 'text-emerald-700'}> · เหลือ {remainRai.toFixed(2)} ไร่ ({masterRai > 0 ? Math.round((remainRai / masterRai) * 100) : 0}%)</span>
              </div>
            )}
            {saveErr && (
              <div className="max-w-[240px] rounded-lg bg-red-50 px-2 py-1.5 text-xs text-red-700">{saveErr}</div>
            )}
            <div className="flex gap-2">
              <button onClick={() => setPoints((p) => p.slice(0, -1))} disabled={!points.length} className="inline-flex items-center gap-1 rounded-lg border px-2 py-1.5 text-xs disabled:opacity-40">
                <Undo2 size={13} /> ลบจุดล่าสุด
              </button>
              <button onClick={cancel} className="rounded-lg border px-2 py-1.5 text-xs">{split && splitCount > 0 ? 'เสร็จ' : 'ยกเลิก'}</button>
              <button onClick={() => (editGeoId ? save() : setShowForm(true))} disabled={points.length < 3 || saving} className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2 py-1.5 text-xs font-medium text-white disabled:opacity-40">
                {editGeoId ? 'บันทึกขอบเขต' : <>บันทึก <ArrowRight size={13} /></>}
              </button>
            </div>
          </div>
        )}
        {showGistda && gistdaRounds.length > 1 && (
          <label className="flex items-center gap-1.5 rounded-lg bg-white/95 px-2 py-1 text-[11px] text-neutral-600 shadow">
            รอบดาวเทียม
            <select value={gistdaDate ?? ''} onChange={(e) => setGistdaDate(e.target.value)} className="rounded border border-neutral-200 bg-white px-1 py-0.5 text-[11px] text-neutral-800">
              {gistdaRounds.map((r, i) => (
                <option key={r.data_date} value={r.data_date}>
                  {new Date(r.data_date).toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: '2-digit' })}{i === 0 ? ' (ล่าสุด)' : ''}{r.status === 'collecting' ? ' · กำลังเก็บ' : ''}
                </option>
              ))}
            </select>
          </label>
        )}
        {showGistda && gistdaStatus && (
              <div className="max-w-[14rem] rounded-lg bg-white/95 px-3 py-1.5 text-right text-[11px] leading-snug text-neutral-600 shadow">
                {gistdaStatus.state === 'zoom' && (
                  <button onClick={() => mapRef.current?.setZoom(GISTDA_MIN_ZOOM)} className="font-medium text-emerald-700 hover:underline">
                    แผนที่ไกลเกินไป · กดเพื่อซูมเข้าไปดูพื้นที่ปลูกมัน
                  </button>
                )}
                {gistdaStatus.state === 'loading' && (
                  <>กำลังโหลดพื้นที่ปลูกมัน{gistdaStatus.total ? ` ${gistdaStatus.done ?? 0}/${gistdaStatus.total}` : ''}…</>
                )}
                {(gistdaStatus.state === 'error' || gistdaStatus.state === 'down') && (
                  <span className="block">
                    <span className="flex items-center justify-end gap-1 font-medium text-amber-700"><AlertTriangle size={12} />{gistdaStatus.state === 'down' ? 'ระบบ GISTDA (ต้นทาง) ขัดข้องชั่วคราว' : 'โหลดพื้นที่ปลูกมันไม่ครบ'}</span>
                    {gistdaStatus.total != null && gistdaStatus.failed != null && gistdaStatus.failed < gistdaStatus.total && (
                      <span className="block">แสดงได้ {gistdaStatus.total - gistdaStatus.failed}/{gistdaStatus.total} ช่อง{gistdaStatus.plots > 0 && <> · ≈ {gistdaStatus.rai.toLocaleString()} ไร่</>}</span>
                    )}
                    <span className="block">ระบบจะลองใหม่เองทุก 2 นาที · <button onClick={() => gistdaStatus.retry?.()} className="font-medium text-emerald-700 hover:underline">ลองใหม่ตอนนี้</button></span>
                  </span>
                )}
                {gistdaStatus.state === 'ok' && (gistdaStatus.plots > 0
                  ? <>ในจอนี้ปลูกมัน ≈ <b className="text-neutral-800">{gistdaStatus.rai.toLocaleString()} ไร่</b>{gistdaStatus.update && <> · ข้อมูล {new Date(gistdaStatus.update).toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: '2-digit' })}</>}</>
                  : <>ในจอนี้ GISTDA ไม่พบพื้นที่ปลูกมัน</>)}
                {gistdaStatus.state === 'ok' && gistdaStatus.stale && (
                  <span className="block text-amber-700">GISTDA ขัดข้อง · แสดงข้อมูลที่เก็บไว้ล่าสุด · <button onClick={() => gistdaStatus.retry?.()} className="font-medium text-emerald-700 hover:underline">ลองใหม่</button></span>
                )}
              </div>
            )}
      </div>

      {/* มือถือ: ปุ่มวาดแปลงลอยขวาล่าง (นิ้วโป้งกดถึง) */}
      {newMobile && !drawing && canWrite() && (
        <div className="absolute bottom-8 right-3 z-[1000] flex flex-col items-center gap-2 sm:hidden">
          <button onClick={startPin} aria-label="ปักหมุดลานหรือโรงงานคู่แข่ง" className={`flex h-14 w-14 flex-col items-center justify-center gap-0.5 rounded-full shadow-lg active:scale-95 ${pinMode ? 'bg-amber-500 text-white' : 'bg-white text-neutral-700'}`}><MapPinPlus size={20} /><span className="text-[9px] font-medium leading-none">ปักหมุด</span></button>
          <button onClick={startDraw} aria-label="วาดแปลงใหม่" className="flex h-14 w-14 flex-col items-center justify-center gap-0.5 rounded-full bg-emerald-600 text-white shadow-lg active:scale-95"><Pencil size={20} /><span className="text-[9px] font-medium leading-none">วาดแปลง</span></button>
        </div>
      )}

      {/* โหมดปักหมุด: แถบบอกวิธี + ยกเลิก */}
      {pinMode && (
        <div className="pointer-events-none absolute inset-x-0 top-3 z-[1100] flex justify-center px-3">
          <div className="pointer-events-auto flex items-center gap-2 rounded-xl bg-amber-600 px-3 py-2 text-sm font-medium text-white shadow-lg">
            <MapPin size={16} />
            <span>แตะบนแผนที่ตรงที่ตั้งลานหรือโรงงาน</span>
            <button onClick={() => setPinMode(false)} className="ml-1 rounded-lg bg-white/20 px-2 py-0.5 text-xs hover:bg-white/30">ยกเลิก</button>
          </div>
        </div>
      )}

      {/* มือถือ: แผ่นชั้นแผนที่ */}
      {newMobile && tapCard && (() => {
        const info = tapCard.kind === 'yard' ? yardCards.get(tapCard.id) : plotBadgeInfo.get(tapCard.id);
        let at: [number, number] | null = null;
        if (tapCard.kind === 'yard') {
          const y = yardsState.data?.find((v) => v.yard_id === tapCard.id);
          if (y?.latitude && y?.longitude) at = [Number(y.latitude), Number(y.longitude)];
        } else {
          const p = allPlots.find((v) => v.plot_id === tapCard.id);
          at = p ? labelPoint(parseRing(p.geojson)) : null;
        }
        const openFull = () => {
          if (tapCard.kind === 'yard') setSelYard(yardsState.data?.find((y) => y.yard_id === tapCard.id) ?? null);
          else setSelId(tapCard.id);
          setTapCard(null);
        };
        return (
          <div className="absolute inset-0 z-[1250] flex items-end sm:hidden" onClick={(e) => { if (e.target === e.currentTarget) setTapCard(null); }}>
            <div className="w-full rounded-t-2xl bg-white pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-[0_-8px_24px_rgba(0,0,0,.18)]">
              <div className="flex items-center px-3 pt-2">
                <div className="mx-auto h-1 w-10 rounded-full bg-neutral-300" />
                <button onClick={() => setTapCard(null)} aria-label="ปิด" className="absolute right-2 top-2 grid h-9 w-9 place-items-center rounded-lg text-neutral-500"><X size={18} /></button>
              </div>
              {/* ใช้กล่องเดียวกับตอนชี้บนคอม (ข้อความผู้ใช้ escape แล้วใน hoverCard) ขยายเต็มกว้าง */}
              <div className="[&_.nc]:w-full [&_.nc]:rounded-none [&_.nc]:border-0 [&_.nc]:shadow-none [&_.mbc]:w-full [&_.mbc]:rounded-none [&_.mbc]:border-0 [&_.mbc]:shadow-none [&_.mbc-f]:hidden [&_.mbc-n]:text-lg [&_.mbc-t]:pr-10 [&_.mbc-t]:text-base"
                dangerouslySetInnerHTML={{ __html: info?.card ?? '' }} />
              <div className="flex gap-2 px-3 pt-1">
                <button onClick={openFull} className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-emerald-600 py-3 text-sm font-medium text-white"><FileText size={16} /> ดูข้อมูลเต็ม</button>
                {at && <NavigateButton lat={at[0]} lng={at[1]} size="lg" className="flex-1" />}
              </div>
            </div>
          </div>
        );
      })()}

      {newMobile && layerSheet && (
        <div className="absolute inset-0 z-[1250] flex items-end bg-black/30 sm:hidden" onClick={(e) => { if (e.target === e.currentTarget) setLayerSheet(false); }}>
          <div className="w-full rounded-t-2xl bg-white p-4 pb-[max(1rem,env(safe-area-inset-bottom))] shadow-xl">
            <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-neutral-300" />
            <div className="mb-3 flex items-center gap-2">
              <SlidersHorizontal size={18} className="text-neutral-700" />
              <h2 className="flex-1 text-base font-bold">แสดงบนแผนที่</h2>
              <button onClick={() => setLayerSheet(false)} aria-label="ปิด" className="grid h-9 w-9 place-items-center rounded-lg text-neutral-500 hover:bg-neutral-100"><X size={18} /></button>
            </div>
            <div className="-mx-1 max-h-[65vh] overflow-y-auto rounded-2xl bg-neutral-100 p-2">
              {layerCards(true)}
            </div>
            <div className="mt-3 flex items-center gap-2 border-t border-neutral-100 pt-3">
              <ExportPlotsButton compact />
              <button onClick={() => { setLayerSheet(false); toggleFull(); }} className="inline-flex items-center gap-1.5 rounded-lg border border-neutral-200 px-3 py-2 text-sm text-neutral-700"><Maximize2 size={15} /> เต็มจอ</button>
            </div>
          </div>
        </div>
      )}

      {error && (
        <div className="absolute left-3 top-14 z-[1000] rounded-lg bg-red-50 px-3 py-1.5 text-sm text-red-700 shadow">{error}</div>
      )}

      {/* save form */}
      {showForm && (
        // มือถือ = แผ่นเลื่อนขึ้นจากล่างเต็มกว้าง · จอใหญ่ = กล่องกลางจอ
        <div className="absolute inset-0 z-[1200] flex items-end justify-center bg-black/30 sm:items-center sm:p-4">
          <div className="flex max-h-[92vh] w-full flex-col rounded-t-2xl bg-white p-4 pb-[max(1rem,env(safe-area-inset-bottom))] shadow-xl sm:max-h-[90vh] sm:max-w-md sm:rounded-2xl sm:p-5">
            <h2 className="mb-3 text-lg font-bold">{parent ? 'บันทึกแปลงรอง' : 'บันทึกแปลงใหม่'}</h2>
            {parent && (
              <div className="mb-2 rounded-lg bg-emerald-50 px-2 py-1 text-xs text-emerald-700">
                แปลงรองของ <b>{parent.name}</b> · เจ้าของสืบทอดจากแปลงหลัก
              </div>
            )}
            <div className="space-y-3 overflow-y-auto text-base sm:text-sm">
              <label className="block">
                <span className="text-neutral-500">ชื่อแปลง</span>
                <input value={form.plot_name} onChange={(e) => setForm({ ...form, plot_name: e.target.value })} className="mt-1 w-full rounded-lg border border-neutral-300 px-3 py-2 outline-none focus:border-emerald-500" placeholder="เช่น แปลงเหนือบ้าน" />
              </label>
              {!parent && (
                <div>
                  <span className="mb-1 block text-neutral-500">เจ้าของแปลง</span>
                  <OwnerPicker
                    farmers={[...newFarmers, ...(farmersState.data ?? [])]}
                    value={form.farmer_id}
                    onChange={(id) => setForm((f) => ({ ...f, farmer_id: id }))}
                    onCreated={(f) => { setNewFarmers((l) => [f, ...l]); toast(`เพิ่มเกษตรกร ${f.full_name} (${f.farmer_id}) แล้ว`); }}
                    area={{ province: form.province, district: form.district, subdistrict: form.subdistrict }}
                  />
                </div>
              )}
              <div className="grid grid-cols-2 gap-3">
                <label className="block">
                  <span className="text-neutral-500">สถานะ</span>
                  <select value={form.plot_status} onChange={(e) => setForm({ ...form, plot_status: e.target.value })} className="mt-1 w-full rounded-lg border border-neutral-300 px-3 py-2 outline-none focus:border-emerald-500">
                    {STATUS.map((s) => <option key={s}>{s}</option>)}
                  </select>
                </label>
                <label className="block">
                  <span className="text-neutral-500">พืช</span>
                  <select value={form.plant_type} onChange={(e) => setForm({ ...form, plant_type: e.target.value })} className="mt-1 w-full rounded-lg border border-neutral-300 px-3 py-2 outline-none focus:border-emerald-500">
                    <option value="">—</option>
                    {PLANTS.map((p) => <option key={p}>{p}</option>)}
                  </select>
                </label>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-neutral-500">ที่ตั้ง (ดึงจากพิกัด แก้ได้)</span>
                <button type="button" onClick={() => fillLocationFromCoords(true)} disabled={geoBusy} className="rounded border border-neutral-300 px-2 py-0.5 text-xs text-neutral-600 disabled:opacity-50">
                  {geoBusy ? 'กำลังดึง…' : 'ดึงจากพิกัด'}
                </button>
              </div>
              <div className="grid grid-cols-3 gap-2">
                <input value={form.subdistrict} onChange={(e) => setForm({ ...form, subdistrict: e.target.value })} placeholder="ตำบล" className="rounded-lg border border-neutral-300 px-2 py-2 outline-none focus:border-emerald-500" />
                <input value={form.district} onChange={(e) => setForm({ ...form, district: e.target.value })} placeholder="อำเภอ" className="rounded-lg border border-neutral-300 px-2 py-2 outline-none focus:border-emerald-500" />
                <input value={form.province} onChange={(e) => setForm({ ...form, province: e.target.value })} placeholder="จังหวัด" className="rounded-lg border border-neutral-300 px-2 py-2 outline-none focus:border-emerald-500" />
              </div>
              <label className="block">
                <span className="text-neutral-500">ปีขึ้นทะเบียน (พ.ศ.)</span>
                <select value={form.year_registered} onChange={(e) => setForm({ ...form, year_registered: e.target.value })} className="mt-1 w-full rounded-lg border border-neutral-300 px-3 py-2 outline-none focus:border-emerald-500">
                  {Array.from({ length: 21 }, (_, i) => Number(thisBEYear) - i).map((y) => <option key={y} value={String(y)}>{y}</option>)}
                </select>
              </label>
              <textarea value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} placeholder="หมายเหตุ" rows={2} className="w-full rounded-lg border border-neutral-300 px-3 py-2 outline-none focus:border-emerald-500" />
              <div className="text-neutral-500">พื้นที่: <b className="text-neutral-800">{area.toFixed(2)} ไร่</b></div>
              {saveErr && <p className="text-red-600">{saveErr}</p>}
            </div>
            <div className="mt-4 flex gap-2">
              <button onClick={() => setShowForm(false)} className="flex-1 rounded-lg border py-2 text-sm">ย้อนกลับ</button>
              <button onClick={save} disabled={saving} className="flex-1 rounded-lg bg-emerald-600 py-2 text-sm font-medium text-white disabled:opacity-60">
                {saving ? 'กำลังบันทึก…' : 'บันทึกแปลง'}
              </button>
            </div>
          </div>
        </div>
      )}

      {!loading && !error && (
        <PlotsMap
          ref={mapRef}
          plots={plots}
          staleIds={staleIds}
          yards={showYards ? yardsFiltered : []}
          yardRadiusMode={radiusMode}
          activeYardId={selYard?.yard_id ?? null}
          onYardClick={(id) => (UI2 && newMobile && isPhone() && yardCards.get(id)?.card ? setTapCard({ kind: 'yard', id }) : setSelYard(yardsState.data?.find((y) => y.yard_id === id) ?? null))}
          branches={showBranches ? (branchesState.data ?? []) : []}
          satellite={satellite}
          gistda={showGistda}
          badges={badges}
          yardCards={yardCards}
          plotCards={plotBadgeInfo}
          route={route}
          onGistdaStatus={setGistdaStatus}
          gistdaRound={gistdaRound}
          drawing={drawing}
          points={points}
          parentRing={parent?.ring}
          siblingRings={siblingRings}
          fitToPlots={!!(farmerId || plantFilter || gp || gd || gs || gy)}
          fitFallback={areaFitFallback}
          userLocation={userLoc}
          picking={pinMode}
          onMapClick={pinMode ? dropPin : handleMapClick}
          onMovePoint={handleMovePoint}
          onCloseRing={() => { if (points.length >= 3) { editGeoId ? save() : setShowForm(true); } }}
          onMapContext={drawing || pinMode || !canWrite() ? undefined : startDrawAt}
          onPlotClick={drawing || pinMode ? undefined : (id) => (UI2 && newMobile && isPhone() && plotBadgeInfo.get(id)?.card ? setTapCard({ kind: 'plot', id }) : setSelId(id))}
        />
      )}

      {showGuide && <MapGuide onClose={() => setShowGuide(false)} />}
      {legend && (
        <div className="absolute bottom-3 left-3 z-[1000] max-h-[60vh] w-56 overflow-y-auto rounded-xl bg-white/95 p-3 text-xs shadow">
          <div className="mb-2 flex items-center justify-between">
            <span className="font-bold">ป้ายกำกับสี</span>
            <button onClick={() => { setLegend(false); setShowGuide(true); }} className="ml-auto mr-2 text-[11px] font-medium text-emerald-700 hover:underline">คู่มือเต็ม</button>
            <button onClick={() => setLegend(false)} className="text-neutral-400 hover:text-neutral-700"><X size={14} /></button>
          </div>

          <div className="mb-2 flex items-center gap-2 text-neutral-500">
            <span className="h-0 w-4 border-t-2 border-dashed" style={{ borderColor: '#2563eb' }} />
            ขอบแปลงหลัก (มีแปลงรองข้างใน — คลิกเพื่อจัดการ)
          </div>

          <div className="mb-2 flex items-center gap-2 text-neutral-500">
            <span className="plot-stale-swatch h-3 w-4 rounded-sm border border-neutral-400" />
            ไม่ได้อัปเดตเกิน {STALE_DAYS} วัน
          </div>

          <div className="mb-1 flex items-center gap-1.5 font-semibold text-emerald-700"><Flower2 size={13} /> ทำเกษตรได้</div>
          <div className="flex items-center gap-2 py-0.5"><span className="h-3 w-3 rounded-full" style={{ background: SC['ว่าง'] }} /> ว่าง (พร้อมปลูก)</div>
          <div className="pl-4 text-neutral-400">ปลูกแล้ว → ดูสีตามชนิดพืชด้านล่าง</div>

          <div className="mb-1 mt-2 flex items-center gap-1.5 font-semibold text-red-700"><ArrowUpRight size={13} /> ไม่ใช่ของเราแล้ว</div>
          <div className="flex items-center gap-2 py-0.5"><span className="h-3 w-3 rounded-full" style={{ background: SC['ขายแล้ว'] }} /> ขายแล้ว</div>
          <div className="flex items-center gap-2 py-0.5"><span className="h-3 w-3 rounded-full" style={{ background: SC['โอน/มรดก'] }} /> โอน/มรดก</div>

          <div className="mt-2 text-neutral-400">อื่นๆ</div>
          <div className="flex items-center gap-2 py-0.5"><span className="h-3 w-3 rounded-full" style={{ background: SC['ที่อยู่อาศัย'] }} /> ที่อยู่อาศัย</div>
          <div className="flex items-center gap-2 py-0.5"><span className="h-3 w-3 rounded-full" style={{ background: SC['บ่อน้ำ'] }} /> บ่อน้ำ</div>

          <div className="mb-1 mt-2 font-semibold text-neutral-700">หมุดลานรับซื้อ</div>
          {['ในเครือ', 'นอกเครือ', 'โรงงานคู่แข่ง', 'ไม่ทราบสถานะ'].map((k) => (
            <div key={k} className="flex items-center gap-2 py-0.5"><span className="h-3 w-3 rounded-full" style={{ background: networkColor(k) }} />{k}</div>
          ))}

          <div className="mb-1 mt-2 flex items-center gap-1.5 font-semibold text-amber-700"><TreePine size={13} /> พืชที่ปลูก (จาก Master_Config)</div>
          {Object.entries(PC).map(([k, c]) => (
            <div key={k} className="flex items-center gap-2 py-0.5"><span className="h-3 w-3 rounded-full" style={{ background: c }} />{k}</div>
          ))}
        </div>
      )}

      {selPlot && (
        <PlotPanel
          plot={selPlot}
          lastMovedAt={moveState.data ? (moveState.data.get(selPlot.plot_id) ?? null) : undefined}
          farmers={farmersState.data ?? []}
          onClose={() => setSelId(null)}
          onChanged={() => setReloadKey((k) => k + 1)}
          onDrawSub={startDrawSub}
          onSplit={startSplit}
          onEditGeo={(id) => { setSelId(null); startEditGeo(id); }}
          onOpenPlot={(id) => setSelId(id)}
        />
      )}
      {routeOpen && (
        <RoutePlanner
          yards={yardsState.data ?? []}
          plots={allPlots}
          farmers={farmersState.data ?? []}
          branches={branchesState.data ?? []}
          userLoc={userLoc}
          onLocate={locateMe}
          onRoute={setRoute}
          onClose={() => setRouteOpen(false)}
        />
      )}
      {selYard && <YardDetail yard={selYard} onClose={() => setSelYard(null)} onEdit={(y) => { setSelYard(null); setYardForm(y); }} onChanged={() => setYardReload((r) => r + 1)} />}
      {yardForm && <YardForm yard={yardForm} onClose={() => setYardForm(null)} onSaved={() => setYardReload((r) => r + 1)} />}
      {newYardAt && <YardForm preset={newYardAt} onClose={() => setNewYardAt(null)} onSaved={() => { setYardReload((r) => r + 1); toast('บันทึกหมุดใหม่แล้ว'); }} />}
    </main>
  );
}
