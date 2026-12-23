// นำเข้าลานจากไฟล์ KML (Google Earth/Maps) — ดึงชื่อ + พิกัดจุดของแต่ละ Placemark
import { supabase } from './supabase';

export type KmlPin = { name: string; lat: number; lng: number };

export function parseKml(text: string): KmlPin[] {
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  if (doc.querySelector('parsererror')) throw new Error('ไฟล์ KML ไม่ถูกต้อง');
  const out: KmlPin[] = [];
  doc.querySelectorAll('Placemark').forEach((pm) => {
    const name = (pm.querySelector('name')?.textContent ?? '').trim();
    // coordinates อาจอยู่ใน Point / LineString / Polygon — เอาจุดแรก (lng,lat,alt)
    const coordEl = pm.querySelector('coordinates');
    const raw = (coordEl?.textContent ?? '').trim();
    if (!raw) return;
    const first = raw.split(/\s+/)[0];
    const [lng, lat] = first.split(',').map(Number);
    if (!isFinite(lat) || !isFinite(lng) || (!lat && !lng)) return;
    out.push({ name: name || '(ไม่มีชื่อ)', lat, lng });
  });
  return out;
}

async function nextYardId(): Promise<number> {
  const { data } = await supabase.from('yards').select('yard_id');
  let max = 0;
  (data ?? []).forEach((r) => {
    const m = String(r.yard_id ?? '').match(/^Y-(\d{1,4})$/);
    if (m) max = Math.max(max, parseInt(m[1], 10));
  });
  return max;
}

export async function importKmlYards(
  pins: KmlPin[],
  networkType: string,
  onProgress?: (done: number, total: number) => void
): Promise<{ inserted: number; skipped: number }> {
  // ข้ามลานที่ชื่อซ้ำกับที่มีอยู่แล้ว
  const { data: exist, error } = await supabase.from('yards').select('yard_name');
  if (error) throw new Error(error.message);
  const seen = new Set((exist ?? []).map((r) => String(r.yard_name ?? '').trim().toLowerCase()).filter(Boolean));
  let seq = await nextYardId();
  const now = new Date().toISOString();
  let inserted = 0, skipped = 0;
  for (let i = 0; i < pins.length; i++) {
    const p = pins[i];
    if (seen.has(p.name.trim().toLowerCase())) { skipped++; onProgress?.(i + 1, pins.length); continue; }
    seq++;
    const yard_id = 'Y-' + String(seq).padStart(3, '0');
    const { error: e2 } = await supabase.from('yards').insert({
      yard_id, yard_name: p.name, latitude: p.lat, longitude: p.lng,
      network_type: networkType || null, active: true, created_date: now,
    });
    if (e2) throw new Error(e2.message);
    seen.add(p.name.trim().toLowerCase());
    inserted++;
    onProgress?.(i + 1, pins.length);
  }
  return { inserted, skipped };
}
