// reverse geocode: พิกัด → ตำบล/อำเภอ/จังหวัด (OpenStreetMap Nominatim, ฟรี)
// หมายเหตุ: ความละเอียดระดับตำบลอาจไม่เป๊ะ → เติมให้ ผู้ใช้แก้ได้
export type AdminArea = { province: string; district: string; subdistrict: string };

export async function reverseGeocode(lat: number, lng: number): Promise<AdminArea> {
  const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}&accept-language=th&zoom=14`;
  const res = await fetch(url, { headers: { 'Accept': 'application/json' } });
  if (!res.ok) throw new Error('ดึงที่ตั้งไม่สำเร็จ');
  const j = await res.json();
  const a = j.address ?? {};
  const strip = (s: string) => String(s || '').replace(/^(จังหวัด|อำเภอ|เขต|ตำบล|แขวง)\s*/, '').trim();
  return {
    province: strip(a.province || a.state || ''),
    district: strip(a.county || a.city_district || a.district || a.city || a.town || ''),
    subdistrict: strip(a.suburb || a.subdistrict || a.village || a.neighbourhood || a.hamlet || ''),
  };
}

// centroid ง่ายๆ (เฉลี่ยจุด) — พอสำหรับหาที่ตั้ง
export function centroid(points: [number, number][]): [number, number] {
  const n = points.length || 1;
  const s = points.reduce((acc, [la, ln]) => [acc[0] + la, acc[1] + ln], [0, 0]);
  return [s[0] / n, s[1] / n];
}
