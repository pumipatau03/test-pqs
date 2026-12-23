// คาดการณ์มันรายลาน (คุณตั้ม 16 ธ.ค. 69) — หน้าเดียว แผนที่อยู่กลาง กด/กรองบนแผนที่ แล้วกราฟ + อันดับเปลี่ยนตาม
// ข้อมูล: get_lan_yard_series (รายเดือน จาก lan_slip_daily) + yards (พิกัด/รัศมี) + gistda_cassava_tile (ไร่มันต่อช่อง ~4 กม.)
// ไม่มีตาราง/ฟังก์ชันใหม่ในฐาน · คำนวณทั้งหมดในหน้าเว็บ
import { supabase } from './supabase';
import type { LanSeriesRow } from './queries';
import { UNPINNED } from './lanTracking';

export const GISTDA_STEP = 0.0375; // ต้องตรงกับ api/gistda-cassava.js
export const DEFAULT_RADIUS_KM = 10; // ลานที่ยังไม่ตั้งรัศมี

export type YardGeo = { yard_id: string; yard_name: string | null; latitude: number | null; longitude: number | null; radius_km: number | null; network_type: string | null; province: string | null; district: string | null };
export type Tile = { tx: number; ty: number; rai: number; lat: number; lng: number };

export async function getYardGeo(): Promise<YardGeo[]> {
  const { data, error } = await supabase.from('yards').select('yard_id,yard_name,latitude,longitude,radius_km,network_type,province,district');
  if (error) throw new Error(error.message);
  return (data ?? []) as YardGeo[];
}

// ไร่มันต่อช่อง (รอบล่าสุดที่เก็บในฐาน) · จำไว้ทั้งหน้าเว็บ
let tilesP: Promise<{ date: string | null; tiles: Tile[] }> | null = null;
export function getGistdaTiles(): Promise<{ date: string | null; tiles: Tile[] }> {
  if (!tilesP) {
    tilesP = (async () => {
      const last = await supabase.from('gistda_cassava_tile').select('data_date').order('data_date', { ascending: false }).limit(1);
      const date = (last.data?.[0] as { data_date: string } | undefined)?.data_date ?? null;
      if (!date) return { date: null, tiles: [] };
      const out: Tile[] = [];
      for (let from = 0; ; from += 1000) {
        const { data, error } = await supabase.from('gistda_cassava_tile').select('tx,ty,rai').eq('data_date', date)
          .order('tx').order('ty').range(from, from + 999);
        if (error) throw new Error(error.message);
        for (const r of (data ?? []) as { tx: number; ty: number; rai: number }[]) {
          const rai = Number(r.rai) || 0;
          if (rai > 0) out.push({ tx: r.tx, ty: r.ty, rai, lng: (r.tx + 0.5) * GISTDA_STEP, lat: (r.ty + 0.5) * GISTDA_STEP });
        }
        if (!data || data.length < 1000) break;
      }
      return { date, tiles: out };
    })();
    tilesP.catch(() => { tilesP = null; });
  }
  return tilesP;
}

export function distKm(aLat: number, aLng: number, bLat: number, bLng: number): number {
  const R = 6371, r = Math.PI / 180;
  const dLat = (bLat - aLat) * r, dLng = (bLng - aLng) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(aLat * r) * Math.cos(bLat * r) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

// ไร่มันในรัศมีลาน = ผลรวมช่องที่จุดกลางช่องอยู่ในรัศมี (ช่องละ ~4 กม. จึงเป็นค่าประมาณ)
export function raiInRadius(lat: number, lng: number, radiusKm: number, tiles: Tile[]): number {
  let s = 0;
  const dLat = radiusKm / 111 + GISTDA_STEP, dLng = radiusKm / (111 * Math.cos((lat * Math.PI) / 180)) + GISTDA_STEP;
  for (const t of tiles) {
    if (Math.abs(t.lat - lat) > dLat || Math.abs(t.lng - lng) > dLng) continue;
    if (distKm(lat, lng, t.lat, t.lng) <= radiusKm) s += t.rai;
  }
  return s;
}

export type Flag = 'down' | 'silent' | 'lowshare' | 'nomatch' | null;
export const FLAG_LABEL: Record<Exclude<Flag, null>, string> = {
  down: 'ลดลงจากปีก่อน',
  silent: 'ปีก่อนส่ง ปีนี้ยังไม่ส่ง',
  lowshare: 'พื้นที่มันเยอะ แต่ส่งน้อย',
  nomatch: 'ยังไม่จับคู่ใบชั่ง',
};

export type YardRow = {
  key: string; yardId: string | null; name: string; group: string; province: string; amphoe: string; plants: string[];
  lat: number | null; lng: number | null; radiusKm: number | null;
  // byYearMonth[year][0..11] = ตัน
  byYM: Map<number, number[]>;
  tons: number; tonsLY: number; changePct: number | null; share: number;
  rai: number | null; perKRai: number | null; flag: Flag;
};

export function entityKey(r: LanSeriesRow) { return r.yard_id ? `Y:${r.yard_id}` : `N:${r.plant}:${r.lan_name ?? '-'}`; }

// รวมรายเดือนเป็นรายลาน (ทุกปีที่ดึงมา)
export function buildYards(rows: LanSeriesRow[], geo: YardGeo[]): YardRow[] {
  const g = new Map(geo.map((y) => [y.yard_id, y]));
  const m = new Map<string, YardRow>();
  for (const r of rows) {
    const key = entityKey(r);
    let e = m.get(key);
    if (!e) {
      const y = r.yard_id ? g.get(r.yard_id) : undefined;
      e = {
        key, yardId: r.yard_id, name: r.yard_id ? (r.yard_name || y?.yard_name || r.yard_id) : (r.lan_name || '-'),
        group: r.yard_id ? (r.network_type || y?.network_type || 'ไม่ทราบสถานะ') : UNPINNED,
        province: r.province || y?.province || '', amphoe: r.amphoe || y?.district || '', plants: [],
        lat: y?.latitude ?? null, lng: y?.longitude ?? null, radiusKm: y?.radius_km ?? null,
        byYM: new Map(), tons: 0, tonsLY: 0, changePct: null, share: 0, rai: null, perKRai: null, flag: null,
      };
      m.set(key, e);
    }
    if (!e.plants.includes(r.plant)) e.plants.push(r.plant);
    const d = new Date(r.period + 'T00:00:00');
    const yr = d.getFullYear();
    let arr = e.byYM.get(yr);
    if (!arr) { arr = Array(12).fill(0); e.byYM.set(yr, arr); }
    arr[d.getMonth()] += Number(r.tons) || 0;
  }
  // ลานที่ปักหมุดแต่ยังไม่มีใบชั่งเลย → ใส่ไว้ด้วย (อันดับท้าย ใช้ตามลาน)
  for (const y of geo) {
    const key = `Y:${y.yard_id}`;
    if (m.has(key) || y.latitude == null || y.longitude == null) continue;
    m.set(key, {
      key, yardId: y.yard_id, name: y.yard_name || y.yard_id, group: y.network_type || 'ไม่ทราบสถานะ',
      province: y.province || '', amphoe: y.district || '', plants: [], lat: y.latitude, lng: y.longitude, radiusKm: y.radius_km,
      byYM: new Map(), tons: 0, tonsLY: 0, changePct: null, share: 0, rai: null, perKRai: null, flag: null,
    });
  }
  return [...m.values()];
}

// เดือนที่นับ: month=0 → ทั้งปี (ปีปัจจุบันนับถึงเดือนล่าสุดที่มีข้อมูล) · month=1..12 → เดือนนั้น
export function monthsOf(year: number, month: number, lastDataMonth: { y: number; m: number }): number[] {
  if (month > 0) return [month - 1];
  const upto = year === lastDataMonth.y ? lastDataMonth.m : 11;
  return Array.from({ length: upto + 1 }, (_, i) => i);
}

const sumM = (e: YardRow, y: number, ms: number[]) => { const a = e.byYM.get(y); return a ? ms.reduce((s, i) => s + a[i], 0) : 0; };

// คิดค่าของช่วงที่เลือก + ไร่มัน + ธง
// partial = เดือนล่าสุดยังไม่จบ → ปีก่อนของเดือนนั้นใช้ยอดช่วงวันเดียวกัน (lyPartial ต่อ key) แทนทั้งเดือน
export function scoreYards(list: YardRow[], year: number, months: number[], tiles: Tile[], partial?: { y: number; m: number; ly: Map<string, number> } | null): YardRow[] {
  const raiCache = new Map<string, number>();
  const out = list.map((e) => {
    const tons = sumM(e, year, months);
    let tonsLY = sumM(e, year - 1, months);
    if (partial && partial.y === year && months.includes(partial.m)) tonsLY = tonsLY - (e.byYM.get(year - 1)?.[partial.m] ?? 0) + (partial.ly.get(e.key) ?? 0);
    let rai: number | null = null;
    if (e.lat != null && e.lng != null && tiles.length) {
      const k = `${e.lat},${e.lng},${e.radiusKm ?? DEFAULT_RADIUS_KM}`;
      rai = raiCache.get(k) ?? raiInRadius(e.lat, e.lng, e.radiusKm ?? DEFAULT_RADIUS_KM, tiles);
      raiCache.set(k, rai);
    }
    // ตันต่อ 1,000 ไร่ ใช้ 12 เดือนล่าสุดที่จบแล้ว (ไม่ขึ้นกับเดือนที่เลือก) เพื่อเทียบกันได้ทุกลาน
    return { ...e, tons, tonsLY, changePct: tonsLY > 0 ? ((tons - tonsLY) / tonsLY) * 100 : null, rai, perKRai: null as number | null, flag: null as Flag };
  });
  const total = out.reduce((s, e) => s + e.tons, 0) || 1;
  out.forEach((e) => { e.share = e.tons / total; });
  return out;
}

// ตัน 12 เดือนล่าสุด (นับจากเดือนล่าสุดที่มีข้อมูลย้อนไป)
export function last12(e: YardRow, last: { y: number; m: number }): number {
  let s = 0, y = last.y, m = last.m;
  for (let i = 0; i < 12; i++) {
    s += e.byYM.get(y)?.[m] ?? 0;
    m--; if (m < 0) { m = 11; y--; }
  }
  return s;
}

// ธงตามลาน: ลดลง > 30% (ปีก่อน ≥ 50 ตัน) · ปีก่อนส่งแต่ช่วงนี้ไม่ส่ง · ตัน/1,000 ไร่ ต่ำกว่า 1/4 ของค่ากลาง ทั้งที่ไร่มันรอบลาน ≥ ค่ากลาง
export function applyFlags(rows: YardRow[], last: { y: number; m: number }): void {
  rows.forEach((e) => {
    if (e.rai != null && e.rai > 0) e.perKRai = (last12(e, last) / e.rai) * 1000;
  });
  const withRai = rows.filter((e) => e.yardId && e.rai != null && e.rai > 0);
  const med = (a: number[]) => { if (!a.length) return 0; const s = [...a].sort((x, y) => x - y); return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2; };
  const medRai = med(withRai.map((e) => e.rai as number));
  const medPer = med(withRai.filter((e) => (e.perKRai ?? 0) > 0).map((e) => e.perKRai as number));
  rows.forEach((e) => {
    if (e.yardId && e.byYM.size === 0) e.flag = 'nomatch';
    else if (e.tonsLY >= 50 && e.tons === 0) e.flag = 'silent';
    else if (e.tonsLY >= 50 && e.changePct != null && e.changePct < -30) e.flag = 'down';
    else if (e.yardId && e.rai != null && e.rai >= medRai && medPer > 0 && (e.perKRai ?? 0) > 0 && (e.perKRai as number) < medPer / 4) e.flag = 'lowshare';
  });
}

// รวมรายเดือนของชุดลาน → { [year]: number[12] }
export function seasonOf(rows: YardRow[], years: number[]): Map<number, number[]> {
  const out = new Map<number, number[]>(years.map((y) => [y, Array(12).fill(0)]));
  rows.forEach((e) => years.forEach((y) => {
    const a = e.byYM.get(y); if (!a) return;
    const o = out.get(y)!; a.forEach((t, i) => { o[i] += t; });
  }));
  return out;
}

// คาดการณ์ = ค่าเฉลี่ยเดือนเดียวกันของปีก่อน ๆ × (ยอดปีนี้ถึงเดือนที่จบล่าสุด ÷ ค่าเฉลี่ยช่วงเดียวกันของปีก่อน ๆ)
// ตัวคูณจำกัด 0.5–1.5 กันต้นปีแกว่งแรง · คืน 2 เดือนถัดจากเดือนที่จบล่าสุด · ปีก่อนไม่มีข้อมูล → []
export type Fc = { y: number; m: number; tons: number; base: number; ratio: number };
export function forecastAfter(season: Map<number, number[]>, done: { y: number; m: number }, n = 2): Fc[] {
  const prev = [...season.keys()].filter((y) => y < done.y).sort();
  if (!prev.length) return [];
  const sumTo = (y: number) => (season.get(y) ?? []).slice(0, done.m + 1).reduce((a, b) => a + b, 0);
  const ytd = sumTo(done.y);
  const ytdPrev = prev.reduce((s, y) => s + sumTo(y), 0) / prev.length;
  const ratio = Math.min(1.5, Math.max(0.5, ytdPrev > 0 ? ytd / ytdPrev : 1));
  const out: Fc[] = [];
  let y = done.y, m = done.m;
  for (let i = 0; i < n; i++) {
    m++; if (m > 11) { m = 0; y++; }
    const base = prev.reduce((s, py) => s + (season.get(py)?.[m] ?? 0), 0) / prev.length;
    out.push({ y, m, tons: base * ratio, base, ratio });
  }
  return out;
}

export const TH_MONTHS = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
