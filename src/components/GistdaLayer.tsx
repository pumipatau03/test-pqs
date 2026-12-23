// ชั้นแผนที่ "พื้นที่ปลูกมัน (GISTDA)" — คุณเบนส์สั่ง 20 พ.ย. 2569
// ดึงทีละช่องตาราง (~4 กม.) ผ่าน /api/gistda-cassava (key อยู่ฝั่ง server) เฉพาะช่องที่อยู่ในจอ
// ซูมไกลเกินไป = ไม่ดึง (ช่องในจอเยอะเกิน) · วาดใต้แปลงของเรา (pane แยก) และคลิกทะลุได้
// 9 ธ.ค. 69 (คุณตั้ม): อ่านจากสำเนาในฐานเรา (sys011.gistda_cassava_tile) ก่อน → เร็วกว่า + เลือกรอบย้อนหลังได้
//   รอบล่าสุดแต่ช่องยังไม่ได้เก็บ → ดึงสดจาก GISTDA แทน · รอบเก่าที่ไม่มีช่องนั้น = ไม่มีข้อมูล
import { useEffect, useRef } from 'react';
import L from 'leaflet';
import { useMap, useMapEvents } from 'react-leaflet';
import { supabase } from '@/lib/supabase';

export const GISTDA_MIN_ZOOM = 12;
const STEP = 0.0375; // ต้องตรงกับ api/gistda-cassava.js
const MAX_TILES = 80;
const PARALLEL = 8;

// down = ต้นทาง GISTDA ล่ม (ไม่มีสำเนาสำรอง) · stale = บางช่องใช้สำเนาสำรอง · failed/total = จำนวนช่องที่โหลดไม่ได้
export type GistdaStatus = { state: 'zoom' | 'loading' | 'ok' | 'error' | 'down'; rai: number; plots: number; update: string | null; done?: number; total?: number; failed?: number; stale?: boolean; retry?: () => void };
export type GistdaFeatureItem = { id: string; rai: number; update: string | null; age: number | string | null; geometry: GeoJSON.Geometry };
const RETRY_MS = 2 * 60 * 1000; // ล่ม → ลองใหม่เองทุก 2 นาที

type FC = { type: 'FeatureCollection'; stale?: boolean; features: { type: 'Feature'; properties: { rai: number; update: string | null; age?: number | string | null }; geometry: GeoJSON.Geometry }[] };
// จำไว้ทั้งหน้าเว็บ (เปิด/ปิดชั้นซ้ำไม่ต้องดึงใหม่)
const tileCache = new Map<string, Promise<FC>>();

// สำเนาในฐานเรา: key = `${date}|${tx}_${ty}` · null = ไม่มีในฐาน
export type GistdaRound = { date: string; latest: boolean };
const dbCache = new Map<string, FC | null>();
async function loadDbTiles(date: string, keys: [number, number][]): Promise<void> {
  const need = keys.filter(([x, y]) => !dbCache.has(`${date}|${x}_${y}`));
  for (let i = 0; i < need.length; i += 40) {
    const chunk = need.slice(i, i + 40);
    const or = chunk.map(([x, y]) => `and(tx.eq.${x},ty.eq.${y})`).join(',');
    const { data, error } = await supabase.from('gistda_cassava_tile').select('tx, ty, fc').eq('data_date', date).or(or);
    if (error) return; // อ่านฐานไม่ได้ → ไปทางเดิม (ดึงสด)
    const got = new Map((data ?? []).map((r: { tx: number; ty: number; fc: FC }) => [`${r.tx}_${r.ty}`, r.fc]));
    for (const [x, y] of chunk) dbCache.set(`${date}|${x}_${y}`, got.get(`${x}_${y}`) ?? null);
  }
}
const EMPTY: FC = { type: 'FeatureCollection', features: [] };

async function loadTile(tx: number, ty: number, round?: GistdaRound | null): Promise<FC> {
  if (round) {
    const hit = dbCache.get(`${round.date}|${tx}_${ty}`);
    if (hit) return hit;
    if (hit === null && !round.latest) return EMPTY; // รอบเก่า ไม่ได้เก็บช่องนี้
  }
  const k = `${tx}_${ty}`;
  let p = tileCache.get(k);
  if (!p) {
    p = (async () => {
      const { data } = await supabase.auth.getSession();
      const r = await fetch(`/api/gistda-cassava?tx=${tx}&ty=${ty}`, { headers: { Authorization: `Bearer ${data.session?.access_token ?? ''}` } });
      if (!r.ok) throw new Error(r.status === 503 ? 'down' : String(r.status));
      return (await r.json()) as FC;
    })();
    tileCache.set(k, p);
    p.then((fc) => { if (fc.stale) tileCache.delete(k); }, () => tileCache.delete(k)); // พลาด/สำเนาสำรอง → ลองใหม่ได้รอบหน้า
  }
  return p;
}

export default function GistdaLayer({ onStatus, onFeatures, round, color = '#ffffff', interactive = false }: { onStatus?: (s: GistdaStatus) => void; onFeatures?: (items: GistdaFeatureItem[]) => void; round?: GistdaRound | null; color?: string; interactive?: boolean }) {
  const roundRef = useRef(round);
  roundRef.current = round;
  const colorRef = useRef(color);
  colorRef.current = color;
  const interactiveRef = useRef(interactive);
  interactiveRef.current = interactive;
  const map = useMap();
  const group = useRef<L.LayerGroup | null>(null);
  const renderer = useRef<L.Renderer | null>(null);
  const drawn = useRef(new Map<string, L.Layer>());
  const run = useRef(0);
  const statusRef = useRef(onStatus);
  statusRef.current = onStatus;
  const featuresRef = useRef(onFeatures);
  featuresRef.current = onFeatures;
  const retryTimer = useRef<number | null>(null);
  const clearRetry = () => { if (retryTimer.current != null) { window.clearTimeout(retryTimer.current); retryTimer.current = null; } };

  useEffect(() => {
    if (!map.getPane('gistda')) {
      const pane = map.createPane('gistda');
      pane.style.zIndex = interactive ? '420' : '350'; // interactive: เหนือ overlayPane (400) เพื่อให้ชี้/คลิกได้
      pane.style.pointerEvents = interactive ? 'auto' : 'none';
    } else {
      const pane = map.getPane('gistda')!;
      pane.style.zIndex = interactive ? '420' : '350';
      pane.style.pointerEvents = interactive ? 'auto' : 'none';
    }
    renderer.current = L.canvas({ pane: 'gistda' });
    group.current = L.layerGroup().addTo(map);
    refresh();
    const d = drawn.current;
    return () => {
      run.current++;
      clearRetry();
      if (group.current) map.removeLayer(group.current);
      group.current = null;
      d.clear();
      const pane = map.getPane('gistda');
      if (pane) {
        pane.style.pointerEvents = 'none';
        pane.style.zIndex = '350';
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map]);

  // เปลี่ยนรอบ → ล้างที่วาดไว้แล้ววาดใหม่
  useEffect(() => {
    if (!group.current) return;
    group.current.clearLayers();
    drawn.current.clear();
    refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [round?.date]);

  useMapEvents({ moveend: () => refresh() });

  function report(state: GistdaStatus['state'], keys: string[], done?: number, total?: number, failed?: number) {
    let rai = 0, plots = 0, update: string | null = null, stale = false;
    const list: GistdaFeatureItem[] = [];
    keys.forEach((k) => {
      const l = drawn.current.get(k) as (L.Layer & { _sum?: { rai: number; n: number; update: string | null; stale?: boolean; items?: GistdaFeatureItem[] } }) | undefined;
      if (!l?._sum) return;
      rai += l._sum.rai; plots += l._sum.n;
      if (l._sum.stale) stale = true;
      if (l._sum.update && (!update || l._sum.update > update)) update = l._sum.update;
      if (featuresRef.current && l._sum.items) list.push(...l._sum.items);
    });
    statusRef.current?.({ state, rai: Math.round(rai), plots, update, done, total, failed, stale, retry: () => { refresh(true); } });
    if (featuresRef.current) featuresRef.current(list);
  }

  // ช่องที่เป็นสำเนาสำรอง → ดึงใหม่ทุกครั้งที่ลอง (ถ้า GISTDA กลับมาแล้วจะได้ข้อมูลล่าสุด)
  function isStale(k: string) { return !!(drawn.current.get(k) as { _sum?: { stale?: boolean } } | undefined)?._sum?.stale; }

  async function refresh(force = false) {
    const my = ++run.current;
    clearRetry();
    if (map.getZoom() < GISTDA_MIN_ZOOM) { statusRef.current?.({ state: 'zoom', rai: 0, plots: 0, update: null }); featuresRef.current?.([]); return; }
    const b = map.getBounds();
    const x0 = Math.floor(b.getWest() / STEP), x1 = Math.floor(b.getEast() / STEP);
    const y0 = Math.floor(b.getSouth() / STEP), y1 = Math.floor(b.getNorth() / STEP);
    const keys: [number, number][] = [];
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) keys.push([x, y]);
    if (keys.length > MAX_TILES) { statusRef.current?.({ state: 'zoom', rai: 0, plots: 0, update: null }); featuresRef.current?.([]); return; }
    const want = keys.map(([x, y]) => `${x}_${y}`);
    const todo = keys.filter(([x, y]) => { const k = `${x}_${y}`; return !drawn.current.has(k) || (force && isStale(k)); });
    if (todo.length) report('loading', want, 0, todo.length);
    const rd = roundRef.current;
    if (rd && todo.length) { await loadDbTiles(rd.date, todo); if (my !== run.current) return; }
    let failed = 0, down = 0;
    let done = 0;
    for (let i = 0; i < todo.length; i += PARALLEL) {
      await Promise.all(todo.slice(i, i + PARALLEL).map(async ([x, y]) => {
        try {
          const fc = await loadTile(x, y, rd);
          const k = `${x}_${y}`;
          if (!group.current) return;
          const prev = drawn.current.get(k);
          if (prev && !(isStale(k) && !fc.stale)) return; // มีแล้ว (แทนเฉพาะสำเนาสำรองด้วยข้อมูลใหม่)
          if (prev) { group.current.removeLayer(prev); drawn.current.delete(k); }
          const isInter = interactiveRef.current;
          const layer = L.geoJSON(fc as unknown as GeoJSON.GeoJsonObject, {
            pane: 'gistda',
            interactive: isInter,
            style: { pane: 'gistda', interactive: isInter, color: colorRef.current, weight: 1.5, fillColor: colorRef.current, fillOpacity: 0.5, renderer: renderer.current ?? undefined } as L.PathOptions,
            onEachFeature: isInter
              ? (feature, lyr) => {
                  const pr = (feature.properties ?? {}) as { rai?: number; update?: string | null; age?: number | string | null };
                  const raiTxt = Number(pr.rai || 0).toLocaleString('th-TH', { maximumFractionDigits: 2 });
                  const updTxt = pr.update ? String(pr.update) : '-';
                  const ageTxt = pr.age != null && pr.age !== '' ? `${pr.age}` : 'ไม่ระบุ (API ไม่ได้ส่ง)';
                  const html = `<div style="font-size:12px;line-height:1.45">
                    <b>ข้อมูล GISTDA API</b><br/>
                    พื้นที่: <b>${raiTxt}</b> ไร่<br/>
                    อัปเดต: ${updTxt}<br/>
                    อายุ: ${ageTxt}
                  </div>`;
                  lyr.bindTooltip(html, { sticky: true });
                  lyr.bindPopup(html);
                }
              : undefined,
          }) as L.GeoJSON & { _sum?: { rai: number; n: number; update: string | null } };
          layer._sum = {
            rai: fc.features.reduce((s, f) => s + (Number(f.properties?.rai) || 0), 0),
            n: fc.features.length,
            update: fc.features.reduce<string | null>((u, f) => (f.properties?.update && (!u || f.properties.update > u) ? f.properties.update : u), null),
            stale: !!fc.stale,
            items: featuresRef.current
              ? fc.features.map((f, idx) => ({
                  id: `${k}-${idx}`,
                  rai: Number(f.properties?.rai) || 0,
                  update: f.properties?.update ?? null,
                  age: f.properties?.age ?? null,
                  geometry: f.geometry,
                }))
              : undefined,
          } as { rai: number; n: number; update: string | null; stale?: boolean; items?: GistdaFeatureItem[] };
          layer.addTo(group.current);
          drawn.current.set(k, layer);
        } catch (e) {
          failed++;
          if ((e as Error)?.message === 'down') down++;
        }
        done++;
      }));
      if (my !== run.current) return;
      if (done < todo.length) report('loading', want, done, todo.length);
    }
    if (failed || want.some(isStale)) retryTimer.current = window.setTimeout(() => { if (my === run.current) refresh(true); }, RETRY_MS);
    report(failed ? (down ? 'down' : 'error') : 'ok', want, undefined, keys.length, failed);
  }

  return null;
}
