// พื้นที่ปลูกมันสำปะหลังจาก GISTDA (ดาวเทียม 40 ม. อัปเดตทุก 2 สัปดาห์) — คุณเบนส์สั่ง 20 พ.ย. 2569
//   GET /api/gistda-cassava?tx=<int>&ty=<int>   → GeoJSON FeatureCollection ของช่องตาราง 1 ช่อง
//   header: Authorization: Bearer <Supabase token> (ผู้ใช้ที่อนุมัติแล้ว)
// ช่องตาราง = 0.0375° (~4 กม. ≈ 16 ตร.กม.) เพราะ GISTDA ถามได้ครั้งละ < 20 ตร.กม.
// key ของ GISTDA อยู่ฝั่ง server เท่านั้น (env GISTDA_API_KEY) · ไม่ส่งไปหน้าเว็บ
// จำผลไว้ที่ Cloudflare 3 วันต่อช่อง (ข้อมูลต้นทางเปลี่ยนทุก 2 สัปดาห์) → ผู้ใช้คนถัดไปโหลดทันที ไม่เรียก GISTDA ซ้ำ
// กัน GISTDA ล่ม (23 พ.ย. 2569 ตอบ 502 ทั้งวัน): เก็บสำเนาสำรอง 90 วันอีกชุด · ดึงใหม่ไม่ได้ → ส่งสำเนาสำรอง (stale: true)
//   ไม่มีสำเนาเลย → 503 { code: 'upstream_down' } ให้หน้าเว็บบอกว่าต้นทางขัดข้องและลองใหม่เอง
import { adminClient, staffFromRequest } from '../server/sharepoint.js';

export const STEP = 0.0375;
const BASE = 'https://api-gateway.gistda.or.th/api/2.0/resources/gi-service/v2.2/agriculture/cassava-weekly-40m';
const CACHE_SEC = 3 * 24 * 3600;
const BACKUP_SEC = 90 * 24 * 3600;
// กรอบประเทศไทยโดยประมาณ — กันเรียกช่องนอกประเทศ
const TX_MIN = Math.floor(97 / STEP), TX_MAX = Math.ceil(106 / STEP);
const TY_MIN = Math.floor(5 / STEP), TY_MAX = Math.ceil(21 / STEP);

async function fetchTileRetry(tx, ty, key) {
  try { return await fetchTile(tx, ty, key); } catch (e) {
    if (!/gistda 5\d\d|fetch|network/i.test(String(e?.message))) throw e;
    await new Promise((r) => setTimeout(r, 800));
    return fetchTile(tx, ty, key); // ลองซ้ำ 1 ครั้ง (502 ชั่วคราว)
  }
}

async function fetchTile(tx, ty, key) {
  const w = +(tx * STEP).toFixed(6), s = +(ty * STEP).toFixed(6);
  const e = +(w + STEP).toFixed(6), n = +(s + STEP).toFixed(6);
  const area = JSON.stringify({ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [[[w, s], [e, s], [e, n], [w, n], [w, s]]] } });
  const url = `${BASE}?${new URLSearchParams({ area, api_key: key })}`;
  const r = await fetch(url, { headers: { Accept: 'application/json' } });
  if (!r.ok) throw new Error(`gistda ${r.status}`);
  const j = await r.json();
  const list = Array.isArray(j) ? j : [];
  return {
    type: 'FeatureCollection',
    features: list.filter((f) => f && f.geom).map((f) => ({
      type: 'Feature',
      properties: { rai: Math.round((Number(f.area) || 0) * 100) / 100, update: f.update ?? null, age: f.age ?? null },
      geometry: f.geom,
    })),
  };
}

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Method not allowed' });
  }
  const key = process.env.GISTDA_API_KEY;
  if (!key) return res.status(500).json({ error: 'ยังไม่ได้ตั้งค่า GISTDA' });

  let admin;
  try { admin = adminClient(); } catch { return res.status(500).json({ error: 'ระบบยังตั้งค่าไม่ครบ' }); }
  const staff = await staffFromRequest(req, admin).catch(() => null);
  if (!staff?.ok) return res.status(401).json({ error: 'ต้องเข้าสู่ระบบด้วยบัญชีที่อนุมัติแล้ว' });

  const tx = Number.parseInt(String(req.query?.tx ?? ''), 10);
  const ty = Number.parseInt(String(req.query?.ty ?? ''), 10);
  if (!Number.isInteger(tx) || !Number.isInteger(ty) || tx < TX_MIN || tx > TX_MAX || ty < TY_MIN || ty > TY_MAX) {
    return res.status(400).json({ error: 'ช่องตารางไม่ถูกต้อง' });
  }

  // Cloudflare cache — key ไม่มี token ผู้ใช้ (ข้อมูลเหมือนกันทุกคน)
  const cache = globalThis.caches?.default;
  const cacheKey = new Request(`https://gistda-cache.local/cassava/v1/${tx}/${ty}`);
  const backupKey = new Request(`https://gistda-cache.local/cassava-backup/v1/${tx}/${ty}`);
  if (cache) {
    const hit = await cache.match(cacheKey).catch(() => null);
    if (hit) {
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Cache-Control', 'private, max-age=3600');
      res.setHeader('X-Cache', 'HIT');
      return res.status(200).send(await hit.text());
    }
  }
  let fc;
  try { fc = await fetchTileRetry(tx, ty, key); } catch (e) {
    console.error('gistda-cassava', tx, ty, e?.message);
    const old = cache ? await cache.match(backupKey).catch(() => null) : null;
    if (old) {
      const o = JSON.parse(await old.text());
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Cache', 'STALE');
      return res.status(200).send(JSON.stringify({ ...o, stale: true }));
    }
    return res.status(503).json({ code: 'upstream_down', error: 'ระบบ GISTDA ขัดข้องชั่วคราว' });
  }
  const body = JSON.stringify(fc);
  if (cache) {
    await cache.put(cacheKey, new Response(body, { headers: { 'Content-Type': 'application/json', 'Cache-Control': `public, max-age=${CACHE_SEC}` } })).catch(() => {});
    await cache.put(backupKey, new Response(body, { headers: { 'Content-Type': 'application/json', 'Cache-Control': `public, max-age=${BACKUP_SEC}` } })).catch(() => {});
  }
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'private, max-age=3600');
  res.setHeader('X-Cache', 'MISS');
  return res.status(200).send(body);
}
