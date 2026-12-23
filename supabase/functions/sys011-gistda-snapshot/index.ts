// เก็บพื้นที่ปลูกมันจาก GISTDA ไว้ที่เราทุกรอบ — คุณตั้ม 8–9 ธ.ค. 2569
// ขอบเขต: ทุกช่อง 0.0375° ใน "จังหวัดที่เปิด" (sys011.gistda_area · 11 จังหวัด ~5,400 ช่อง) + ช่องที่ทับแปลงของเรา
// GISTDA (cassava-weekly-40m) ให้เฉพาะรอบล่าสุด อัปเดตทุก ~2 สัปดาห์
// pg_cron เรียกทุก 10 นาที ช่วง 01:00–06:59 น.:
//   - มีรอบที่กำลังเก็บ (status collecting) → ดึงช่องในคิวครั้งละไม่เกิน ~300 ช่อง / ~5 นาที
//   - ไม่มี → เช็ครอบใหม่วันละครั้ง (ดึง 1 ช่องดูวันที่) · ถ้ามีช่องที่ยังไม่ได้เก็บของรอบนั้น → ใส่คิว แล้วเริ่มดึง
//   - ไม่มีอะไรต้องทำ → ออกทันที (ไม่เรียก GISTDA · ไม่บันทึก monitor)
// deploy แบบ verify_jwt = false · ไม่รับคำสั่งจาก body · กันรันซ้อน 9 นาที (sys011.gistda_job_log_server)
// key อ่านจาก Vault (sys011.get_gistda_api_key_server) · ผลทุกครั้งที่ทำงานจริงบันทึก monitor.job_run (SYS011_GISTDA_Snapshot)
import { createClient } from 'jsr:@supabase/supabase-js@2';

const STEP = 0.0375;
const BASE = 'https://api-gateway.gistda.or.th/api/2.0/resources/gi-service/v2.2/agriculture/cassava-weekly-40m';
const CONCURRENCY = 4;
const BATCH = 320;              // ช่องต่อครั้ง (เผื่อ ~1 วินาที/ช่อง · ขนาน 4)
const TIME_BUDGET_MS = 300_000; // หยุดรับช่องใหม่หลัง 5 นาที (Edge Function จำกัด 400 วินาที)
const PROBE_EVERY_H = 20;
const MAX_TRIES = 5;

type Feat = { type: 'Feature'; properties: Record<string, unknown>; geometry: unknown };
type FC = { type: 'FeatureCollection'; features: Feat[] };
type Key = [number, number];

const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'Content-Type': 'application/json' } });
const r2 = (n: number) => Math.round(n * 100) / 100;
const k = (t: Key) => `${t[0]},${t[1]}`;

async function fetchTile(tx: number, ty: number, key: string): Promise<{ fc: FC; bytes: number }> {
  const w = +(tx * STEP).toFixed(6), s = +(ty * STEP).toFixed(6);
  const e = +(w + STEP).toFixed(6), n = +(s + STEP).toFixed(6);
  const areaQ = JSON.stringify({ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [[[w, s], [e, s], [e, n], [w, n], [w, s]]] } });
  const url = `${BASE}?${new URLSearchParams({ area: areaQ, api_key: key })}`;
  let lastErr = '';
  for (let i = 0; i < 2; i++) {
    try {
      const r = await fetch(url, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(30_000) });
      if (!r.ok) throw new Error(`gistda ${r.status}`);
      const text = await r.text();
      const j = JSON.parse(text);
      const list = Array.isArray(j) ? j : [];
      const features: Feat[] = list.filter((f) => f && f.geom).map((f) => ({
        type: 'Feature',
        properties: { rai: r2(Number(f.area) || 0), update: f.update ?? null, age: f.age ?? null },
        geometry: f.geom,
      }));
      return { fc: { type: 'FeatureCollection', features }, bytes: text.length };
    } catch (e) {
      lastErr = String((e as Error)?.message ?? e);
      await new Promise((res) => setTimeout(res, 1500 * (i + 1)));
    }
  }
  throw new Error(lastErr);
}

function roundDate(fcs: FC[]): string | null {
  const cnt = new Map<string, number>();
  for (const fc of fcs) for (const f of fc.features) {
    const u = String(f.properties.update ?? '').slice(0, 10);
    if (/^\d{4}-\d{2}-\d{2}$/.test(u)) cnt.set(u, (cnt.get(u) ?? 0) + 1);
  }
  let best: string | null = null; let bc = 0;
  for (const [d, v] of cnt) if (v > bc) { best = d; bc = v; }
  return best;
}

function geomBBox(g: { type?: string; coordinates?: unknown }): [number, number, number, number] | null {
  const polys = g?.type === 'Polygon' ? [g.coordinates as number[][][]] : g?.type === 'MultiPolygon' ? (g.coordinates as number[][][][]) : null;
  if (!polys) return null;
  let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
  for (const p of polys) for (const [x, y] of p?.[0] ?? []) {
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    w = Math.min(w, x); e = Math.max(e, x); s = Math.min(s, y); n = Math.max(n, y);
  }
  return Number.isFinite(w) ? [w, s, e, n] : null;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type DB = any;

async function selectAll<T>(q: (from: number, to: number) => Promise<{ data: T[] | null; error: { message: string } | null }>): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await q(from, from + 999);
    if (error) throw new Error(error.message);
    out.push(...(data ?? []));
    if (!data || data.length < 1000) break;
  }
  return out;
}

// ช่องทั้งหมดที่ต้องเก็บ: จังหวัดที่เปิด + ช่องทับแปลงเรา · เรียงช่องที่มีแปลงเรามากสุดก่อน (ใช้ดูวันที่รอบ)
async function wantedTiles(sys: DB): Promise<Key[]> {
  const perTile = new Map<string, number>();
  const plots = await selectAll<{ geojson: { type?: string; geometry?: unknown } }>((a, b) =>
    sys.from('plots').select('geojson').eq('is_active', true).not('geojson', 'is', null).range(a, b));
  for (const p of plots) {
    const g = p.geojson?.type === 'Feature' ? p.geojson.geometry : p.geojson;
    const bb = geomBBox(g as never);
    if (!bb) continue;
    for (let tx = Math.floor(bb[0] / STEP); tx <= Math.floor(bb[2] / STEP); tx++)
      for (let ty = Math.floor(bb[1] / STEP); ty <= Math.floor(bb[3] / STEP); ty++) perTile.set(`${tx},${ty}`, (perTile.get(`${tx},${ty}`) ?? 0) + 1);
  }
  const areas = await selectAll<{ province: string }>((a, b) => sys.from('gistda_area').select('province').eq('enabled', true).range(a, b));
  if (areas.length) {
    const at = await selectAll<{ tx: number; ty: number }>((a, b) =>
      sys.from('gistda_area_tile').select('tx, ty').in('province', areas.map((x) => x.province)).order('tx').order('ty').range(a, b));
    for (const t of at) { const key = `${t.tx},${t.ty}`; if (!perTile.has(key)) perTile.set(key, 0); }
  }
  return [...perTile.entries()].sort((a, b) => b[1] - a[1]).map(([key]) => key.split(',').map(Number) as Key);
}

async function pool<T>(items: T[], n: number, deadline: number, fn: (t: T) => Promise<void>): Promise<void> {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length && Date.now() < deadline) { const t = items[i++]; await fn(t); }
  }));
}

Deno.serve(async (req) => {
  if (req.method !== 'POST' && req.method !== 'GET') return json({ error: 'method' }, 405);
  const t0 = Date.now();
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
  const sys = db.schema('sys011');

  // 1) มีงานไหม
  const { data: coll } = await sys.from('gistda_round').select('data_date').eq('status', 'collecting').order('data_date', { ascending: false }).limit(1).maybeSingle();
  const { data: meta } = await sys.from('gistda_meta').select('last_probe_at').eq('id', 1).maybeSingle();
  const probeDue = !meta?.last_probe_at || Date.now() - new Date(meta.last_probe_at).getTime() > PROBE_EVERY_H * 3600_000;
  if (!coll && !probeDue) return json({ status: 'idle' });

  const { data: runId, error: lErr } = await sys.rpc('gistda_job_log_server', {});
  if (lErr) return json({ status: 'fail', error: `log: ${lErr.message}` }, 500);
  if (!runId) return json({ status: 'skip', reason: 'another run in progress' });
  const finish = (status: 'pass' | 'fail' | 'skip', msg: string | null, kind: 'transient' | 'permanent' | null = null) =>
    sys.rpc('gistda_job_log_server', { p_run_id: runId, p_status: status, p_msg: msg, p_kind: kind });

  try {
    const { data: key, error: kErr } = await sys.rpc('get_gistda_api_key_server');
    if (kErr || !key) { await finish('fail', 'ไม่พบ key GISTDA ใน Vault', 'permanent'); return json({ status: 'fail', error: 'no key' }, 500); }

    let date: string | null = coll?.data_date ?? null;
    let note = '';

    // 2) เช็ครอบใหม่ + ใส่คิวช่องที่ยังขาด
    if (!date) {
      await sys.from('gistda_meta').update({ last_probe_at: new Date().toISOString() }).eq('id', 1);
      const tiles = await wantedTiles(sys);
      if (!tiles.length) { await finish('skip', 'ไม่มีพื้นที่/แปลงให้เก็บ'); return json({ status: 'skip' }); }
      const probe = await fetchTile(tiles[0][0], tiles[0][1], key);
      const pDate = roundDate([probe.fc]);
      if (!pDate) { await finish('fail', 'GISTDA ไม่ส่งวันที่ข้อมูล (ช่องตัวอย่าง)', 'transient'); return json({ status: 'fail', error: 'no date' }, 502); }
      await sys.from('gistda_meta').update({ last_probe_date: pDate }).eq('id', 1);
      const have = new Set((await selectAll<{ tx: number; ty: number }>((a, b) =>
        sys.from('gistda_cassava_tile').select('tx, ty').eq('data_date', pDate).order('tx').order('ty').range(a, b))).map((t) => `${t.tx},${t.ty}`));
      const missing = tiles.filter((t) => !have.has(k(t)));
      const { data: exists } = await sys.from('gistda_round').select('data_date, status').eq('data_date', pDate).maybeSingle();
      // รอบที่เก็บครบแล้ว ขาดไม่กี่ช่อง = ช่องที่ GISTDA ตอบผิดซ้ำ (เช่น ช่องริมโขง) → ไม่ลองซ้ำทุกวัน · ขาดเยอะ (เพิ่มจังหวัด/แปลงใหม่) → เก็บเพิ่ม
      if (exists?.status === 'complete' && missing.length <= 5) { await finish('skip', `รอบ ${pDate} ครบแล้ว (${have.size} ช่อง · ข้าม ${missing.length} ช่องที่ GISTDA ตอบผิด)`); return json({ status: 'skip', reason: 'round complete', date: pDate, missing: missing.length }); }
      if (!missing.length) { await finish('skip', `รอบ ${pDate} ครบแล้ว (${have.size} ช่อง)`); return json({ status: 'skip', reason: 'round complete', date: pDate }); }
      if (exists) await sys.from('gistda_round').update({ status: 'collecting', tiles_total: have.size + missing.length }).eq('data_date', pDate);
      else {
        const { error } = await sys.from('gistda_round').insert({ data_date: pDate, status: 'collecting', tiles_total: missing.length, started_at: new Date().toISOString() });
        if (error) throw new Error(`round: ${error.message}`);
      }
      for (let i = 0; i < missing.length; i += 1000) {
        const { error } = await sys.from('gistda_queue').upsert(missing.slice(i, i + 1000).map(([tx, ty]) => ({ data_date: pDate, tx, ty })), { onConflict: 'data_date,tx,ty', ignoreDuplicates: true });
        if (error) throw new Error(`queue: ${error.message}`);
      }
      // ช่องตัวอย่างดึงแล้ว เก็บเลย
      if (!have.has(k(tiles[0]))) {
        await sys.from('gistda_cassava_tile').upsert({ data_date: pDate, tx: tiles[0][0], ty: tiles[0][1], fc: probe.fc, polygons: probe.fc.features.length, rai: r2(probe.fc.features.reduce((b, f) => b + (Number(f.properties.rai) || 0), 0)) }, { onConflict: 'data_date,tx,ty', ignoreDuplicates: true });
        await sys.from('gistda_queue').delete().eq('data_date', pDate).eq('tx', tiles[0][0]).eq('ty', tiles[0][1]);
      }
      date = pDate;
      note = `เริ่มรอบ ${pDate}: ใส่คิว ${missing.length} ช่อง (มีแล้ว ${have.size}) · `;
    }

    // 3) ดึงช่องในคิว
    const { data: q, error: qErr } = await sys.from('gistda_queue').select('tx, ty, tries').eq('data_date', date).order('tries').order('tx').order('ty').limit(BATCH);
    if (qErr) throw new Error(`queue read: ${qErr.message}`);
    const ok: { tx: number; ty: number; fc: FC }[] = [];
    const bad: { tx: number; ty: number; tries: number; err: string }[] = [];
    await pool(q ?? [], CONCURRENCY, t0 + TIME_BUDGET_MS, async (t: { tx: number; ty: number; tries: number }) => {
      try { ok.push({ tx: t.tx, ty: t.ty, fc: (await fetchTile(t.tx, t.ty, key)).fc }); }
      catch (e) { bad.push({ ...t, err: String((e as Error)?.message ?? e) }); }
    });

    for (let i = 0; i < ok.length; i += 25) {
      const rows = ok.slice(i, i + 25).map((t) => ({ data_date: date, tx: t.tx, ty: t.ty, fc: t.fc, polygons: t.fc.features.length, rai: r2(t.fc.features.reduce((b, f) => b + (Number(f.properties.rai) || 0), 0)) }));
      const { error } = await sys.from('gistda_cassava_tile').upsert(rows, { onConflict: 'data_date,tx,ty', ignoreDuplicates: true });
      if (error) throw new Error(`tiles: ${error.message}`);
      const or = rows.map((r) => `and(tx.eq.${r.tx},ty.eq.${r.ty})`).join(',');
      const { error: dErr } = await sys.from('gistda_queue').delete().eq('data_date', date).or(or);
      if (dErr) throw new Error(`queue delete: ${dErr.message}`);
    }
    let gaveUp = 0;
    for (const b of bad) {
      if (b.tries + 1 >= MAX_TRIES) { gaveUp++; await sys.from('gistda_queue').delete().eq('data_date', date).eq('tx', b.tx).eq('ty', b.ty); }
      else await sys.from('gistda_queue').update({ tries: b.tries + 1, last_error: b.err.slice(0, 300) }).eq('data_date', date).eq('tx', b.tx).eq('ty', b.ty);
    }

    // 4) สรุปรอบ (ครบ → complete)
    await sys.rpc('gistda_finalize_round_server', { p_date: date });
    const { count: left } = await sys.from('gistda_queue').select('tx', { count: 'exact', head: true }).eq('data_date', date);
    const { data: rd } = await sys.from('gistda_round').select('status, tiles, polygons, cassava_rai, bytes').eq('data_date', date).maybeSingle();
    const msg = `${note}รอบ ${date}: ดึงได้ ${ok.length} ช่อง · ผิดพลาด ${bad.length}${gaveUp ? ` (เลิก ${gaveUp})` : ''} · เหลือคิว ${left ?? '?'} · ในฐาน ${rd?.tiles ?? '?'} ช่อง ${Math.round((rd?.bytes ?? 0) / 1024)} KB · ${rd?.status}`;
    // ล้มทั้งชุด (≥ 3 ช่อง ไม่ได้สักช่อง) = แจ้งเตือน · เหลือ 1–2 ช่องที่ GISTDA ตอบผิด = ไม่ถือว่าล้ม
    const failedAll = ok.length === 0 && bad.length >= 3;
    await finish(failedAll ? 'fail' : 'pass', msg, failedAll ? 'transient' : null);
    return json({ status: failedAll ? 'fail' : 'pass', date, fetched: ok.length, errors: bad.length, gaveUp, left, round: rd, sec: Math.round((Date.now() - t0) / 1000) });
  } catch (e) {
    const m = String((e as Error)?.message ?? e);
    console.error('sys011-gistda-snapshot', m);
    await finish('fail', m, /gistda 5\d\d|fetch|network|timed out|timeout/i.test(m) ? 'transient' : 'permanent');
    return json({ status: 'fail', error: m }, 500);
  }
});
