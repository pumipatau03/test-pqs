import polygonClipping from 'polygon-clipping';

type LL = [number, number]; // [lat, lng]
type Ring = LL[];

// ระยะทางตรง 2 จุด (กม.) — Haversine, ใช้เทียบระยะลาน/ตำแหน่งจริงจากพิกัด lat/lng
export function haversineKm(a: LL, b: LL): number {
  const R = 6371;
  const dLat = ((b[0] - a[0]) * Math.PI) / 180;
  const dLng = ((b[1] - a[1]) * Math.PI) / 180;
  const la1 = (a[0] * Math.PI) / 180;
  const la2 = (b[0] * Math.PI) / 180;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(la1) * Math.cos(la2) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.asin(Math.sqrt(h));
}

// GeoJSON (Feature/Polygon) → ring [lat,lng][]
type GeoObj = { geometry?: { coordinates?: number[][][] }; coordinates?: number[][][] };
export function parseRing(geojson: unknown): LL[] {
  let g: GeoObj | null = null;
  if (typeof geojson === 'string') { try { g = JSON.parse(geojson) as GeoObj; } catch { return []; } }
  else if (geojson && typeof geojson === 'object') g = geojson as GeoObj;
  if (!g) return [];
  const coords = g.geometry?.coordinates ?? g.coordinates;
  if (!coords || !coords[0]) return [];
  return coords[0].map(([lng, lat]) => [lat, lng] as LL);
}

// จุดอยู่ในโพลิกอนมั้ย (ray casting)
export function pointInPolygon(p: LL, ring: LL[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [yi, xi] = ring[i], [yj, xj] = ring[j];
    if ((xi > p[1]) !== (xj > p[1]) && p[0] < ((yj - yi) * (p[1] - xi)) / (xj - xi) + yi) inside = !inside;
  }
  return inside;
}

// จุดที่ใกล้สุดบนเส้นขอบ (project ลงแต่ละ segment)
function nearestOnSeg(p: LL, a: LL, b: LL): { pt: LL; d2: number } {
  const ay = a[0], ax = a[1], by = b[0], bx = b[1];
  const dy = by - ay, dx = bx - ax;
  const len2 = dx * dx + dy * dy || 1e-12;
  let t = ((p[1] - ax) * dx + (p[0] - ay) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  const pt: LL = [ay + t * dy, ax + t * dx];
  const d2 = (p[0] - pt[0]) ** 2 + (p[1] - pt[1]) ** 2;
  return { pt, d2 };
}

export function nearestOnRing(p: LL, ring: LL[]): LL {
  let best: LL = ring[0], bd = Infinity;
  for (let i = 0; i < ring.length - 1; i++) {
    const r = nearestOnSeg(p, ring[i], ring[i + 1]);
    if (r.d2 < bd) { bd = r.d2; best = r.pt; }
  }
  return best;
}

// snap: อยู่ในแปลงหลัก → คงเดิม · อยู่นอก → ดึงมาที่ขอบใกล้สุด
export function snapInside(p: LL, ring: LL[]): LL {
  if (ring.length < 3) return p;
  return pointInPolygon(p, ring) ? p : nearestOnRing(p, ring);
}

// ---------- polygon boolean (ตัด/หด/ทับ) ด้วย polygon-clipping ----------
// coord ใช้ [lat,lng] ตรงๆ (treat lat=x, lng=y) — boolean ops ไม่สนหน่วย ขอแค่สม่ำเสมอ
function closed(r: Ring): [number, number][] {
  const c = r.map((p) => [p[0], p[1]] as [number, number]);
  if (c.length && (c[0][0] !== c[c.length - 1][0] || c[0][1] !== c[c.length - 1][1])) c.push([c[0][0], c[0][1]]);
  return c;
}
function toPoly(r: Ring): [number, number][][][] { return [[closed(r)]]; }
function shoelace(r: number[][]): number {
  let s = 0;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) s += r[j][0] * r[i][1] - r[i][0] * r[j][1];
  return Math.abs(s / 2);
}
// เอา ring นอกของ polygon ชิ้นใหญ่สุด (difference/intersection อาจได้หลายชิ้น)
function biggestRing(mp: [number, number][][][]): Ring {
  if (!mp || !mp.length) return [];
  let best: [number, number][] | null = null, bestA = -1;
  for (const poly of mp) { const outer = poly[0]; const a = shoelace(outer); if (a > bestA) { bestA = a; best = outer; } }
  if (!best) return [];
  const r = best.map((p) => [p[0], p[1]] as LL);
  if (r.length > 1 && r[0][0] === r[r.length - 1][0] && r[0][1] === r[r.length - 1][1]) r.pop(); // ตัดจุดปิดซ้ำ
  return r;
}
export function ringAreaDeg(r: Ring): number { return shoelace(closed(r)); }
// clip ให้อยู่ในแปลงหลัก (วาดออกนอก → โดนตัดเข้าขอบตัวเอง)
export function clipToMaster(drawn: Ring, master: Ring): Ring {
  if (drawn.length < 3 || master.length < 3) return drawn;
  try { return biggestRing(polygonClipping.intersection(toPoly(drawn), toPoly(master))); } catch { return drawn; }
}
// a − b (a หดหลบ b)
export function subtractRing(a: Ring, b: Ring): Ring {
  if (a.length < 3 || b.length < 3) return a;
  try { return biggestRing(polygonClipping.difference(toPoly(a), toPoly(b))); } catch { return a; }
}
// พื้นที่ทับ (deg²) ระหว่าง a,b
export function overlapAreaDeg(a: Ring, b: Ring): number {
  if (a.length < 3 || b.length < 3) return 0;
  try { const r = polygonClipping.intersection(toPoly(a), toPoly(b)); let s = 0; for (const poly of r) s += shoelace(poly[0]); return s; } catch { return 0; }
}
// ดูดจุดเข้ามุมที่ใกล้สุดของ rings (ขอบชนพอดี) ถ้าอยู่ในระยะ thresh (องศา)
export function snapVertex(p: LL, rings: Ring[], thresh: number): LL | null {
  let best: LL | null = null, bd = thresh * thresh;
  for (const r of rings) for (const v of r) {
    const d2 = (p[0] - v[0]) ** 2 + (p[1] - v[1]) ** 2;
    if (d2 < bd) { bd = d2; best = v; }
  }
  return best;
}

// จุดวางป้ายกลางแปลง: จุดศูนย์ถ่วงพื้นที่ · ถ้าแปลงเว้า (จุดหลุดออกนอกแปลง) → หาจุดในแปลงที่ใกล้ศูนย์ถ่วงที่สุดจากตาราง 15×15
export function labelPoint(ring: LL[]): LL | null {
  const n = ring.length;
  if (n < 3) return null;
  let a = 0, cy = 0, cx = 0;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const [y0, x0] = ring[j], [y1, x1] = ring[i];
    const f = x0 * y1 - x1 * y0;
    a += f; cx += (x0 + x1) * f; cy += (y0 + y1) * f;
  }
  let c: LL;
  if (Math.abs(a) < 1e-14) {
    c = [ring.reduce((s, p) => s + p[0], 0) / n, ring.reduce((s, p) => s + p[1], 0) / n];
  } else {
    c = [cy / (3 * a), cx / (3 * a)];
  }
  if (pointInPolygon(c, ring)) return c;
  const lats = ring.map((p) => p[0]), lngs = ring.map((p) => p[1]);
  const [s, w, nn, e] = [Math.min(...lats), Math.min(...lngs), Math.max(...lats), Math.max(...lngs)];
  let best: LL | null = null, bd = Infinity;
  for (let i = 1; i < 15; i++) for (let k = 1; k < 15; k++) {
    const p: LL = [s + ((nn - s) * i) / 15, w + ((e - w) * k) / 15];
    if (!pointInPolygon(p, ring)) continue;
    const d = (p[0] - c[0]) ** 2 + (p[1] - c[1]) ** 2;
    if (d < bd) { bd = d; best = p; }
  }
  return best ?? c;
}
