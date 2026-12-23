import { haversineKm } from './geo';

// วางเส้นทางแวะหลายจุด (คุณตั้ม 8 ธ.ค. 69)
// ไม่มีข้อมูลถนนในระบบ → จัดลำดับด้วยระยะเส้นตรง (nearest neighbour + 2-opt)
// แล้วให้ Google Maps คิดเส้นทางถนนจริงตามลำดับนั้น
export type LL = [number, number]; // [lat, lng]

function pathKm(start: LL | null, pts: LL[], order: number[], roundTrip: boolean): number {
  let d = 0;
  let prev: LL | null = start;
  for (const i of order) { if (prev) d += haversineKm(prev, pts[i]); prev = pts[i]; }
  if (roundTrip && start && prev) d += haversineKm(prev, start);
  else if (roundTrip && !start && order.length > 1) d += haversineKm(pts[order[order.length - 1]], pts[order[0]]);
  return d;
}

function nearestFrom(from: LL, pts: LL[], first: number | null): number[] {
  const left = new Set(pts.map((_, i) => i));
  const order: number[] = [];
  let cur = from;
  if (first != null) { order.push(first); left.delete(first); cur = pts[first]; }
  while (left.size) {
    let best = -1; let bd = Infinity;
    for (const i of left) { const d = haversineKm(cur, pts[i]); if (d < bd) { bd = d; best = i; } }
    order.push(best); left.delete(best); cur = pts[best];
  }
  return order;
}

function twoOpt(start: LL | null, pts: LL[], order: number[], roundTrip: boolean): number[] {
  let best = order.slice();
  let bestD = pathKm(start, pts, best, roundTrip);
  // ถ้าไม่มีจุดเริ่ม จุดแรกในลำดับก็ย้ายได้ · มีจุดเริ่ม → ทุกจุดย้ายได้ (จุดเริ่มอยู่นอก array)
  let improved = true; let guard = 0;
  while (improved && guard++ < 200) {
    improved = false;
    for (let i = 0; i < best.length - 1; i++) {
      for (let k = i + 1; k < best.length; k++) {
        const cand = best.slice(0, i).concat(best.slice(i, k + 1).reverse(), best.slice(k + 1));
        const d = pathKm(start, pts, cand, roundTrip);
        if (d + 1e-9 < bestD) { best = cand; bestD = d; improved = true; }
      }
    }
  }
  return best;
}

export function optimizeRoute(start: LL | null, pts: LL[], roundTrip: boolean): { order: number[]; km: number } {
  if (pts.length === 0) return { order: [], km: 0 };
  let best: number[] = [];
  let bestD = Infinity;
  const seeds = start ? [null] : pts.map((_, i) => i); // ไม่มีจุดเริ่ม: ลองเริ่มทุกจุด เลือกสั้นสุด
  for (const s of seeds) {
    const o = twoOpt(start, pts, nearestFrom(start ?? pts[s as number], pts, s), roundTrip);
    const d = pathKm(start, pts, o, roundTrip);
    if (d < bestD) { bestD = d; best = o; }
  }
  return { order: best, km: bestD };
}

export function legKm(start: LL | null, ordered: LL[], roundTrip: boolean): number[] {
  const out: number[] = [];
  let prev = start;
  for (const p of ordered) { out.push(prev ? haversineKm(prev, p) : 0); prev = p; }
  if (roundTrip && start && prev) out.push(haversineKm(prev, start));
  return out;
}

const fmt = (p: LL) => `${p[0].toFixed(6)},${p[1].toFixed(6)}`;

// ลิงก์ Google Maps แบบหลายจุดแวะ · 1 ลิงก์รับได้ปลายทาง 1 + จุดแวะ 9 = 10 จุด → เกินนั้นแบ่งเป็นช่วง
// start = null → ไม่ส่ง origin ให้ Google ใช้ตำแหน่งปัจจุบันของเครื่อง
export function googleRouteLinks(start: LL | null, ordered: LL[], roundTrip: boolean, perLink = 10): { from: number; to: number; href: string }[] {
  const stops = roundTrip && start ? [...ordered, start] : ordered.slice();
  const links: { from: number; to: number; href: string }[] = [];
  let origin: LL | null = start;
  for (let i = 0; i < stops.length; i += perLink) {
    const chunk = stops.slice(i, i + perLink);
    const dest = chunk[chunk.length - 1];
    const way = chunk.slice(0, -1);
    const qs = new URLSearchParams({ api: '1', destination: fmt(dest), travelmode: 'driving' });
    if (origin) qs.set('origin', fmt(origin));
    if (way.length) qs.set('waypoints', way.map(fmt).join('|'));
    links.push({ from: i + 1, to: Math.min(i + perLink, ordered.length), href: `https://www.google.com/maps/dir/?${qs.toString()}` });
    origin = dest;
  }
  return links;
}
