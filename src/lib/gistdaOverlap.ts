import polygonClipping from 'polygon-clipping';

// ซ้อนแปลงของเรากับพื้นที่มันของ GISTDA → ไร่มันในแปลง (คุณตั้ม 8 ธ.ค. 69)
// คำนวณที่หน้าเว็บ (ข้อมูลดิบรายช่องเก็บใน sys011.gistda_cassava_tile โดย Edge Function sys011-gistda-snapshot)
// พิกัด GeoJSON [lng,lat] · พื้นที่คิดแบบ deg² แล้วแปลงเป็นตร.ม. ด้วย cos(lat) ของแปลง (แปลงเล็ก คลาดน้อยมาก)

export const GISTDA_STEP = 0.0375;
type Pos = [number, number];
type MultiPoly = Pos[][][];
type Geom = { type?: string; coordinates?: unknown };

const RAI_M2 = 1600;
const M_PER_DEG = 111320;

export function toMultiPoly(g: unknown): MultiPoly | null {
  let geom = g as Geom | null;
  if (geom && (geom as { type?: string }).type === 'Feature') geom = (geom as { geometry?: Geom }).geometry ?? null;
  if (!geom) return null;
  const close = (r: number[][]): Pos[] => {
    const c = r.filter((p) => Number.isFinite(p?.[0]) && Number.isFinite(p?.[1])).map((p) => [p[0], p[1]] as Pos);
    if (c.length && (c[0][0] !== c[c.length - 1][0] || c[0][1] !== c[c.length - 1][1])) c.push([c[0][0], c[0][1]]);
    return c;
  };
  if (geom.type === 'Polygon') return [(geom.coordinates as number[][][]).map(close)];
  if (geom.type === 'MultiPolygon') return (geom.coordinates as number[][][][]).map((p) => p.map(close));
  return null;
}

function ringArea(r: Pos[]): number {
  let s = 0;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) s += r[j][0] * r[i][1] - r[i][0] * r[j][1];
  return Math.abs(s / 2);
}
// พื้นที่ deg² (หักรู)
function mpAreaDeg(mp: MultiPoly): number {
  let s = 0;
  for (const poly of mp) poly.forEach((ring, i) => { s += i === 0 ? ringArea(ring) : -ringArea(ring); });
  return Math.max(0, s);
}

export function bboxOf(mp: MultiPoly): [number, number, number, number] {
  let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
  for (const poly of mp) for (const [x, y] of poly[0] ?? []) { w = Math.min(w, x); e = Math.max(e, x); s = Math.min(s, y); n = Math.max(n, y); }
  return [w, s, e, n];
}

// ช่องตาราง GISTDA ที่ทับแปลง
export function tilesOf(mp: MultiPoly): { tx: number; ty: number }[] {
  const [w, s, e, n] = bboxOf(mp);
  const out: { tx: number; ty: number }[] = [];
  for (let tx = Math.floor(w / GISTDA_STEP); tx <= Math.floor(e / GISTDA_STEP); tx++)
    for (let ty = Math.floor(s / GISTDA_STEP); ty <= Math.floor(n / GISTDA_STEP); ty++) out.push({ tx, ty });
  return out;
}

const raiPerDeg2 = (lat: number) => (M_PER_DEG * M_PER_DEG * Math.cos((lat * Math.PI) / 180)) / RAI_M2;

export type CassavaOverlap = { plotRai: number; cassavaRai: number; pct: number; polygons: number };

// รูปมันของ GISTDA ที่เตรียมแล้ว (แปลงรูป + กรอบ) · ตัดซ้ำรูปที่คร่อมช่อง
export type PreparedFeature = { mp: MultiPoly; bb: [number, number, number, number] };
export function prepareFeatures(features: { geometry?: unknown }[]): PreparedFeature[] {
  const seen = new Set<string>();
  const out: PreparedFeature[] = [];
  for (const f of features) {
    const key = JSON.stringify(f.geometry);
    if (seen.has(key)) continue;
    seen.add(key);
    const mp = toMultiPoly(f.geometry);
    if (mp) out.push({ mp, bb: bboxOf(mp) });
  }
  return out;
}

// features = แปลงมันของ GISTDA จากทุกช่องที่ทับแปลง (รอบเดียวกัน)
export function cassavaInPlot(plotGeo: unknown, features: { geometry?: unknown }[]): CassavaOverlap | null {
  return cassavaInPlotPrepared(plotGeo, prepareFeatures(features));
}

export function cassavaInPlotPrepared(plotGeo: unknown, prepared: PreparedFeature[]): CassavaOverlap | null {
  const plot = toMultiPoly(plotGeo);
  if (!plot) return null;
  const pb = bboxOf(plot);
  const k = raiPerDeg2((pb[1] + pb[3]) / 2);
  const plotDeg = mpAreaDeg(plot);
  const hits: MultiPoly[] = [];
  for (const { mp, bb: b } of prepared) {
    if (b[0] > pb[2] || b[2] < pb[0] || b[1] > pb[3] || b[3] < pb[1]) continue;
    hits.push(mp);
  }
  let casDeg = 0;
  if (hits.length) {
    try {
      // union ก่อน (กันนับซ้ำถ้ารูปจาก 2 ช่องซ้อนกัน) แล้วตัดกับแปลง
      const uni = polygonClipping.union(hits[0], ...hits.slice(1));
      casDeg = mpAreaDeg(polygonClipping.intersection(plot, uni) as MultiPoly);
    } catch {
      casDeg = 0;
      for (const h of hits) { try { casDeg += mpAreaDeg(polygonClipping.intersection(plot, h) as MultiPoly); } catch { /* ข้าม */ } }
    }
  }
  const plotRai = plotDeg * k;
  const cassavaRai = Math.min(plotRai, casDeg * k);
  return { plotRai, cassavaRai, pct: plotRai > 0 ? (cassavaRai / plotRai) * 100 : 0, polygons: hits.length };
}
