import { supabase } from './supabase';
import { haversineKm } from './geo';

export type Plot = {
  plot_id: string;
  plot_name: string | null;
  area_rai: number | null;
  geojson: unknown;
  plot_status: string | null;
  plant_type: string | null;
  farmer_id: string | null;
  parent_plot_id: string | null;
  is_active: boolean | null;
  province: string | null;
  district: string | null;
  subdistrict: string | null;
  year_registered: string | null;
  notes: string | null;
  owner_known: boolean | null;
};

const PLOT_COLS = 'plot_id,plot_name,area_rai,geojson,plot_status,plant_type,farmer_id,parent_plot_id,is_active,province,district,subdistrict,year_registered,notes,owner_known';

export type Farmer = {
  farmer_id: string;
  full_name: string | null;
  nickname: string | null;
  phone: string | null;
  phone2: string | null;
  id_card: string | null;
  birth_date: string | null;
  gender: string | null;
  farmer_type: string | null;
  email: string | null;
  line_id: string | null;
  province: string | null;
  district: string | null;
  subdistrict: string | null;
  address_full: string | null;
  address_note: string | null;
  bank: string | null;
  bank_account: string | null;
  is_active: boolean | null;
};

export type FarmerWithStats = Farmer & { plot_count: number; area_rai: number };

// แปลงเลข ≥ 0 (กันติดลบ/ตัวอักษร → null) ใช้กับ น้ำหนัก/ราคา/จำนวน
// ช่องว่าง/null → null (ห้ามคืน 0 — Number('')===0 จะทำให้ "ไม่ได้กรอก" กลายเป็น "ราคา 0" ในรายงานเทียบราคา)
function nn(x: unknown): number | null {
  if (x === '' || x == null) return null;
  const n = Number(x);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

async function q<T>(p: PromiseLike<{ data: T | null; error: { message: string } | null }>): Promise<T> {
  const { data, error } = await p;
  if (error) throw new Error(error.message);
  return (data ?? []) as T;
}

// ดึงให้ครบทุกแถว (คุณตั้ม 12 ธ.ค. 69) — API ของ Supabase ตอบได้ครั้งละไม่เกิน 1,000 แถว
// จึงขอทีละ 1,000 จนหมด · เรียงตามคอลัมน์ที่ให้ (ทุกคอลัมน์ที่คืน) เพื่อให้แต่ละหน้าไม่ซ้ำ/ไม่ตก
type Pageable = { order: (c: string, o?: { ascending?: boolean; nullsFirst?: boolean }) => Pageable; range: (a: number, b: number) => PromiseLike<{ data: unknown; error: { message: string } | null }> };
async function allRows<T>(make: () => unknown, orderBy: string[]): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    let b = make() as Pageable;
    for (const c of orderBy) b = b.order(c, { ascending: true, nullsFirst: true });
    const rows = await q<T[]>(b.range(from, from + 999) as PromiseLike<{ data: T[] | null; error: { message: string } | null }>);
    out.push(...rows);
    if (rows.length < 1000) break;
  }
  return out;
}

// activeCol: กรองเฉพาะแถวที่ยังใช้งาน (null = ถือว่า active ให้ตรง getGlobalStats)
export async function count(table: string, activeCol?: string): Promise<number> {
  let query = supabase.from(table).select('*', { count: 'exact', head: true });
  if (activeCol) query = query.or(`${activeCol}.is.null,${activeCol}.eq.true`);
  const { count, error } = await query;
  if (error) throw new Error(error.message);
  return count ?? 0;
}

export async function getPlots(): Promise<Plot[]> {
  const data = await q<Plot[]>(supabase.from('plots').select(PLOT_COLS));
  return data.filter((p) => p.is_active !== false && p.geojson);
}

export async function getFarmers(): Promise<FarmerWithStats[]> {
  const [farmers, plots] = await Promise.all([
    q<Farmer[]>(
      supabase
        .from('farmers')
        .select('farmer_id,full_name,nickname,phone,farmer_type,province,district,subdistrict,is_active')
    ),
    q<Pick<Plot, 'farmer_id' | 'area_rai' | 'is_active'>[]>(
      supabase.from('plots').select('farmer_id,area_rai,is_active')
    ),
  ]);
  const stat = new Map<string, { c: number; a: number }>();
  plots.forEach((p) => {
    if (p.is_active === false || !p.farmer_id) return;
    const s = stat.get(p.farmer_id) ?? { c: 0, a: 0 };
    s.c += 1;
    s.a += Number(p.area_rai) || 0;
    stat.set(p.farmer_id, s);
  });
  return farmers
    .filter((f) => f.is_active !== false)
    .map((f) => ({ ...f, plot_count: stat.get(f.farmer_id)?.c ?? 0, area_rai: stat.get(f.farmer_id)?.a ?? 0 }))
    .sort((a, b) => (a.farmer_id < b.farmer_id ? 1 : -1));
}

export async function getFarmer(id: string): Promise<Farmer | null> {
  const { data, error } = await supabase.from('farmers').select('*').eq('farmer_id', id).maybeSingle();
  if (error) throw new Error(error.message);
  return (data as Farmer) ?? null;
}

export async function getSubPlots(parentId: string): Promise<Plot[]> {
  const data = await q<Plot[]>(supabase.from('plots').select(PLOT_COLS).eq('parent_plot_id', parentId));
  return data.filter((p) => p.is_active !== false);
}

// Timeline Replay: ลำดับขอบเขตแปลงตามเวลา (จาก plot_history.old/new_geojson)
export type GeoStep = { date: string | null; type: string; area: number | null; geojson: unknown };
export async function getPlotGeoHistory(plotId: string): Promise<GeoStep[]> {
  const rows = await q<{ change_date: string | null; change_type: string | null; old_geojson: unknown; new_geojson: unknown; old_area_rai: number | null; new_area_rai: number | null }[]>(
    supabase.from('plot_history').select('change_date,change_type,old_geojson,new_geojson,old_area_rai,new_area_rai')
      .eq('plot_id', plotId).order('change_date', { ascending: true })
  );
  const geoRows = rows.filter((r) => r.new_geojson || r.old_geojson);
  const steps: GeoStep[] = [];
  if (geoRows.length && geoRows[0].old_geojson) steps.push({ date: geoRows[0].change_date, type: 'ขอบเขตเริ่มต้น', area: geoRows[0].old_area_rai, geojson: geoRows[0].old_geojson });
  geoRows.forEach((r) => { if (r.new_geojson) steps.push({ date: r.change_date, type: r.change_type ?? 'แก้ขอบเขต', area: r.new_area_rai, geojson: r.new_geojson }); });
  return steps;
}

export async function getPlotHistory(plotId: string): Promise<HistoryRow[]> {
  return q<HistoryRow[]>(
    supabase.from('plot_history')
      .select('history_id,plot_id,farmer_id,change_year,change_date,change_type,old_status,new_status,old_plant_type,new_plant_type,transfer_to_name,description')
      .eq('plot_id', plotId)
      .order('change_date', { ascending: false })
  );
}

export async function getPlotsByFarmer(id: string): Promise<Plot[]> {
  const data = await q<Plot[]>(supabase.from('plots').select(PLOT_COLS).eq('farmer_id', id));
  return data.filter((p) => p.is_active !== false);
}

// field เต็มของเกษตรกร (ใช้ร่วม create/update) — ตรงกับคอลัมน์ sys011.farmers
function farmerRow(input: Record<string, string>) {
  return {
    nickname: (input.nickname ?? '').trim() || null,
    phone: (input.phone ?? '').replace(/\D/g, '').slice(0, 10) || null,
    phone2: (input.phone2 ?? '').replace(/\D/g, '').slice(0, 10) || null,
    id_card: (input.id_card ?? '').replace(/\D/g, '').slice(0, 13) || null,
    birth_date: input.birth_date || null,
    gender: (input.gender ?? '').trim() || null,
    farmer_type: (input.farmer_type ?? '').trim() || null,
    email: (input.email ?? '').trim() || null,
    line_id: (input.line_id ?? '').trim() || null,
    province: (input.province ?? '').trim() || null,
    district: (input.district ?? '').trim() || null,
    subdistrict: (input.subdistrict ?? '').trim() || null,
    address_full: (input.address_full ?? '').trim() || null,
    address_note: (input.address_note ?? '').trim() || null,
    bank: (input.bank ?? '').trim() || null,
    bank_account: (input.bank_account ?? '').trim() || null,
  };
}

export async function updateFarmer(id: string, input: Record<string, string>): Promise<void> {
  const { error } = await supabase.from('farmers').update({
    full_name: (input.full_name ?? '').trim() || null,
    ...farmerRow(input),
    modified_date: new Date().toISOString(),
    modified_by: await whoami(),
  }).eq('farmer_id', id);
  if (error) throw new Error(error.message);
}

export async function deleteFarmer(id: string): Promise<void> {
  const { error } = await supabase.from('farmers').update({ is_active: false, modified_date: new Date().toISOString(), modified_by: await whoami() }).eq('farmer_id', id);
  if (error) throw new Error(error.message);
}

// กรอกผลผลิตต่อรอบ → yield = ตัน/ไร่ (ป้อนเข้า view วิเคราะห์)
export async function saveCycleYield(cycleId: string, tons: number, rai: number): Promise<void> {
  const y = rai > 0 ? Math.round((tons / rai) * 100) / 100 : null;
  const { error } = await supabase.from('cycles').update({
    harvest_tons: tons || null,
    harvest_area_rai: rai || null,
    yield_ton_per_rai: y,
    status: 'Completed',
    modified_date: new Date().toISOString(),
    modified_by: await whoami(),
  }).eq('cycle_id', cycleId);
  if (error) throw new Error(error.message);
}


// หา running number ตัวถัดไปจาก "แถวที่รหัสมากที่สุด" แถวเดียว
// เดิมดึงคอลัมน์รหัสทั้งตารางมาหา max ฝั่ง JS — เปลืองและพึ่งว่า API คืนแถวครบ
// ถ้าคืนไม่ครบ (cap/paging) max จะผิด → ออกรหัสซ้ำของเดิม → insert ชน PK
// order desc + limit 1 ให้ DB เป็นคนหา ไม่ขึ้นกับจำนวนแถว
async function maxSuffix(table: string, col: string, re: RegExp, likePrefix: string): Promise<number> {
  // cast: ชื่อคอลัมน์เป็น string ตอนรันไทม์ ทำให้ตัว type ของ supabase-js อนุมานไม่ได้
  const builder = supabase.from(table).select(col).like(col, likePrefix)
    .order(col, { ascending: false }).limit(50) as unknown as
    PromiseLike<{ data: Record<string, string>[] | null; error: { message: string } | null }>;
  const rows = await q<Record<string, string>[]>(builder);
  let max = 0;
  rows.forEach((r) => {
    const m = String(r[col] ?? '').match(re);
    if (m) max = Math.max(max, parseInt(m[1], 10));
  });
  return max;
}

export async function nextFarmerId(): Promise<string> {
  const max = await maxSuffix('farmers', 'farmer_id', /^F-(\d{1,4})$/, 'F-%');
  return 'F-' + String(max + 1).padStart(3, '0');
}

export async function createFarmer(input: Record<string, string>): Promise<string> {
  const full_name = (input.full_name ?? '').trim();
  if (!full_name) throw new Error('กรุณากรอกชื่อ-นามสกุล');
  const row = {
    farmer_id: await nextFarmerId(),
    full_name,
    ...farmerRow(input),
    is_active: true,
    created_date: new Date().toISOString(),
    created_by: await whoami(),
  };
  const { error } = await supabase.from('farmers').insert(row);
  if (error) throw new Error(error.message);
  return row.farmer_id;
}

export async function nextPlotId(): Promise<string> {
  const max = await maxSuffix('plots', 'plot_id', /^P-(\d{1,4})$/, 'P-%');
  return 'P-' + String(max + 1).padStart(3, '0');
}

// รหัสแปลงรอง = อิงแปลงหลัก: <รหัสหลัก>-01, -02 ... (เห็นความสัมพันธ์ทันที)
async function nextSubPlotId(parentId: string): Promise<string> {
  const data = await q<{ plot_id: string }[]>(supabase.from('plots').select('plot_id').eq('parent_plot_id', parentId));
  let max = 0;
  const re = new RegExp('^' + parentId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '-(\\d{1,3})$');
  data.forEach((r) => {
    const m = String(r.plot_id ?? '').match(re);
    if (m) max = Math.max(max, parseInt(m[1], 10));
  });
  return parentId + '-' + String(max + 1).padStart(2, '0');
}

// พื้นที่ polygon เป็นไร่ (geodesic · [lat,lng][]) — 1 ไร่ = 1600 ตร.ม.
export function polygonAreaRai(pts: [number, number][]): number {
  if (pts.length < 3) return 0;
  const R = 6378137;
  const rad = Math.PI / 180;
  let area = 0;
  for (let i = 0; i < pts.length; i++) {
    const [aLat, aLng] = pts[i];
    const [bLat, bLng] = pts[(i + 1) % pts.length];
    area += (bLng - aLng) * rad * (2 + Math.sin(aLat * rad) + Math.sin(bLat * rad));
  }
  return Math.abs((area * R * R) / 2) / 1600;
}

export async function getPlotOwner(plotId: string): Promise<string | null> {
  const r = await q<{ farmer_id: string | null }[]>(supabase.from('plots').select('farmer_id').eq('plot_id', plotId).limit(1));
  return r[0]?.farmer_id ?? null;
}

// เปลี่ยนเจ้าของแปลงหลัก → ไหลไปแปลงรองด้วย (ยกเว้นรองที่โอน/ขายไปแล้ว)
export async function propagateOwnerToSubs(masterId: string, farmerId: string | null): Promise<void> {
  const { error } = await supabase.from('plots').update({ farmer_id: farmerId })
    .eq('parent_plot_id', masterId)
    .not('plot_status', 'in', '("ขายแล้ว","โอน/มรดก")');
  if (error) throw new Error(error.message);
}

export async function createPlot(input: {
  plot_name: string;
  farmer_id: string;
  plot_status: string;
  plant_type: string;
  area_rai: number;
  coords: [number, number][]; // [lat,lng][]
  parent_plot_id?: string | null;
  province?: string;
  district?: string;
  subdistrict?: string;
  year_registered?: string;
  notes?: string;
}): Promise<string> {
  const plot_id = input.parent_plot_id ? await nextSubPlotId(input.parent_plot_id) : await nextPlotId();
  const ring = input.coords.map(([lat, lng]) => [lng, lat]);
  ring.push(ring[0]); // ปิด polygon
  const geojson = { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [ring] } };
  const isSub = !!input.parent_plot_id;
  // แปลงรอง = เจ้าของเดียวกับแปลงหลักเสมอ (สืบทอด) จนกว่าจะโอน/มรดก
  let ownerId = input.farmer_id || null;
  if (isSub) {
    const parent = await q<{ farmer_id: string | null }[]>(supabase.from('plots').select('farmer_id').eq('plot_id', input.parent_plot_id!).limit(1));
    ownerId = parent[0]?.farmer_id ?? ownerId;
  }
  const row = {
    plot_id,
    farmer_id: ownerId,
    plot_name: input.plot_name.trim() || plot_id,
    area_rai: Math.round(input.area_rai * 100) / 100,
    geojson,
    plot_status: input.plot_status || 'ว่าง',
    plant_type: input.plant_type || null,
    parent_plot_id: input.parent_plot_id ?? null,
    plot_level: isSub ? 'Sub' : 'Master',
    boundary_type: 'Survey',
    province: input.province?.trim() || null,
    district: input.district?.trim() || null,
    subdistrict: input.subdistrict?.trim() || null,
    year_registered: input.year_registered?.trim() || null,
    notes: input.notes?.trim() || null,
    owner_known: !!ownerId, // รู้เจ้าของ = มี farmer_id
    is_active: true,
    created_date: new Date().toISOString(),
    created_by: await whoami(),
  };
  const { error } = await supabase.from('plots').insert(row);
  if (error) throw new Error(error.message);
  return plot_id;
}

// generic next id (P-###, C-###, A-###) เรียงต่อ ไม่สุ่ม
async function nextId(table: string, col: string, prefix: string): Promise<string> {
  const max = await maxSuffix(table, col, new RegExp('^' + prefix + '-(\\d{1,4})$'), prefix + '-%');
  return prefix + '-' + String(max + 1).padStart(3, '0');
}

export type CycleInput = {
  plant_type: string; start_date: string; harvest_date: string; status: string;
  plan_fertilizer?: string; plan_weed?: string; plan_pest?: string;
  sold_to_yard_id?: string; sold_to_branch_id?: string; sold_channel?: string;
};

export async function createCycle(plotId: string, input: CycleInput): Promise<string> {
  const cycle_id = await nextId('cycles', 'cycle_id', 'C');
  const { error } = await supabase.from('cycles').insert({
    cycle_id,
    plot_id: plotId,
    plant_type: input.plant_type || null,
    start_date: input.start_date || null,
    harvest_date: input.harvest_date || null,
    status: input.status || 'Active',
    plan_fertilizer: input.plan_fertilizer ? Number(input.plan_fertilizer) : null,
    plan_weed: input.plan_weed ? Number(input.plan_weed) : null,
    plan_pest: input.plan_pest ? Number(input.plan_pest) : null,
    sold_to_yard_id: input.sold_to_yard_id || null,
    sold_to_branch_id: input.sold_to_branch_id || null,
    sold_channel: input.sold_channel?.trim() || null,
    created_date: new Date().toISOString(),
    created_by: await whoami(),
  });
  if (error) throw new Error(error.message);
  // เปิดรอบปลูก = แปลงถือว่า "ปลูก" พืชนั้น → อัปแปลงให้สีบนแผนที่เปลี่ยนตาม
  if (input.plant_type) {
    await supabase.from('plots').update({ plant_type: input.plant_type, plot_status: 'ปลูก', modified_by: await whoami() }).eq('plot_id', plotId);
  }
  return cycle_id;
}

// backfill: ตั้ง plant_type/สถานะของแปลงจากรอบปลูกล่าสุด (แก้แปลงเก่าที่เปิดรอบไว้แต่สียังเทา)
export async function backfillPlotPlantFromCycles(): Promise<number> {
  const cycles = await q<{ plot_id: string | null; plant_type: string | null; start_date: string | null }[]>(
    supabase.from('cycles').select('plot_id,plant_type,start_date').limit(20000)
  );
  const latest = new Map<string, { plant: string | null; d: string }>();
  cycles.forEach((c) => {
    if (!c.plot_id || !c.plant_type) return;
    const d = String(c.start_date ?? '');
    const cur = latest.get(c.plot_id);
    if (!cur || d > cur.d) latest.set(c.plot_id, { plant: c.plant_type, d });
  });
  const rows = [...latest.entries()].map(([plot_id, v]) => ({ plot_id, plant_type: v.plant, plot_status: 'ปลูก' }));
  for (let i = 0; i < rows.length; i += 500) {
    const { error } = await supabase.from('plots').upsert(rows.slice(i, i + 500), { onConflict: 'plot_id' });
    if (error) throw new Error(error.message);
  }
  return rows.length;
}

// ---------- ปีปลูก: แปลงคงอยู่ตลอด · แต่ละปีดูจากรอบปลูกว่าปีนั้นปลูกอะไร (ไม่มีรอบ = แปลงว่าง) ----------
// สถานะปัจจุบัน (ปลูก/ว่าง) ฐานข้อมูลคิดให้เองจากรอบปลูกที่ยังไม่ปิด (trigger cycles_sync_plot · 17 พ.ย. 2569)
export type CycleSpan = {
  cycle_id: string; plot_id: string; plant_type: string | null; start_date: string | null; harvest_date: string | null;
  status: string | null; created_date: string | null; modified_date: string | null;
};
let _spanCache: { at: number; p: Promise<CycleSpan[]> } | null = null;
export function getCycleSpans(force = false): Promise<CycleSpan[]> {
  if (!force && _spanCache && Date.now() - _spanCache.at < 60000) return _spanCache.p;
  const p = q<CycleSpan[]>(
    supabase.from('cycles').select('cycle_id,plot_id,plant_type,start_date,harvest_date,status,created_date,modified_date').not('plot_id', 'is', null).limit(20000)
  ).catch((e) => { if (_spanCache?.p === p) _spanCache = null; throw e; });
  _spanCache = { at: Date.now(), p };
  return p;
}
export const isCycleClosed = (c: { status: string | null }) => c.status === 'Closed';
// ปี พ.ศ. ที่รอบปลูกนี้อยู่ในแปลง: ปีที่เริ่มปลูก → ปีที่เก็บเกี่ยว
// รอบที่ยังไม่ปิด = ยังอยู่ในแปลงถึงปีนี้ (หรือถึงปีกำหนดเก็บเกี่ยว ถ้าเลยปีนี้ไป)
export function cycleBEYears(c: CycleSpan): number[] {
  const sy = c.start_date ? Number(c.start_date.slice(0, 4)) : NaN;
  if (!sy || sy < 1900) return [];
  const s = sy + 543;
  const hy = c.harvest_date ? Number(c.harvest_date.slice(0, 4)) + 543 : s;
  const e = isCycleClosed(c) ? hy : Math.max(hy, new Date().getFullYear() + 543);
  const out: number[] = [];
  for (let y = s; y <= Math.max(s, e); y++) out.push(y);
  return out;
}

// ---------- ความเคลื่อนไหวของแปลง (แก้แปลง/รอบปลูก/กิจกรรม/ไฟล์แนบ/โอน) ----------
export const STALE_DAYS = 60;
// สถานะถาวร — ไม่ต้องมีใครดูแลรายเดือน ไม่ขึ้นลายขีด
export const PERMANENT_STATUS = ['ที่อยู่อาศัย', 'บ่อน้ำ', 'ขายแล้ว', 'โอน/มรดก'];
export function daysSince(iso: string | null | undefined): number | null {
  if (!iso) return null;
  const t = new Date(iso.length <= 10 ? iso + 'T00:00:00' : iso).getTime();
  if (!Number.isFinite(t)) return null;
  return Math.max(0, Math.floor((Date.now() - t) / 86400000));
}
export async function getPlotLastMovement(): Promise<Map<string, string>> {
  const today = new Date().toISOString();
  const [plots, cycles, acts, hist, atts, audit] = await Promise.all([
    q<{ plot_id: string; created_date: string | null; modified_date: string | null }[]>(supabase.from('plots').select('plot_id,created_date,modified_date').limit(20000)),
    getCycleSpans(),
    q<{ activity_id: string; plot_id: string | null; activity_date: string | null; created_date: string | null }[]>(supabase.from('activities').select('activity_id,plot_id,activity_date,created_date').limit(20000)),
    q<{ plot_id: string | null; change_date: string | null; created_date: string | null }[]>(supabase.from('plot_history').select('plot_id,change_date,created_date').limit(20000)),
    q<{ entity_type: string; entity_id: string; uploaded_at: string | null }[]>(supabase.from('attachments').select('entity_type,entity_id,uploaded_at').limit(20000)).catch(() => []),
    // ระบบปรับสถานะเองไม่นับเป็นความเคลื่อนไหว
    q<{ plot_id: string; changed_at: string }[]>(supabase.from('audit_log').select('plot_id,changed_at').neq('changed_by', 'ระบบ').not('plot_id', 'is', null).order('changed_at', { ascending: false }).limit(5000)).catch(() => []),
  ]);
  const last = new Map<string, string>();
  const bump = (pid: string | null | undefined, at: string | null | undefined) => {
    if (!pid || !at) return;
    if (at > today) return; // วันที่ล่วงหน้า (กำหนดเก็บเกี่ยว/วันปลูกที่ยังไม่ถึง) ไม่นับ
    const cur = last.get(pid);
    if (!cur || at > cur) last.set(pid, at);
  };
  plots.forEach((p) => { bump(p.plot_id, p.created_date); bump(p.plot_id, p.modified_date); });
  const cyclePlot = new Map<string, string>();
  cycles.forEach((c) => {
    cyclePlot.set(c.cycle_id, c.plot_id);
    bump(c.plot_id, c.created_date); bump(c.plot_id, c.modified_date); bump(c.plot_id, c.start_date);
    if (isCycleClosed(c)) bump(c.plot_id, c.harvest_date);
  });
  const actPlot = new Map<string, string>();
  acts.forEach((a) => { if (a.plot_id) actPlot.set(a.activity_id, a.plot_id); bump(a.plot_id, a.activity_date); bump(a.plot_id, a.created_date); });
  hist.forEach((h) => { bump(h.plot_id, h.change_date); bump(h.plot_id, h.created_date); });
  atts.forEach((f) => {
    const pid = f.entity_type === 'plot' ? f.entity_id : f.entity_type === 'cycle' ? cyclePlot.get(f.entity_id) : f.entity_type === 'activity' ? actPlot.get(f.entity_id) : undefined;
    bump(pid, f.uploaded_at);
  });
  audit.forEach((a) => bump(a.plot_id, a.changed_at));
  return last;
}

// ---------- ประวัติแปลง: รวมทุกอย่างที่เกิดกับแปลงหนึ่ง (ใคร/ทำอะไร/เมื่อไร) ----------
export type PlotEventKind = 'plot' | 'cycle' | 'activity' | 'file' | 'change' | 'system';
export type PlotEvent = {
  key: string;
  at: string; // ใช้เรียง/จัดกลุ่มตามวัน · ยาว 10 ตัว = มีแต่วันที่ ไม่มีเวลา
  hasTime: boolean;
  kind: PlotEventKind;
  title: string;
  lines: string[];
  who: string | null;
  recordedAt: string | null; // เวลาที่กดบันทึกจริง (ถ้าต่างจาก at เช่น กิจกรรมทำวันหนึ่ง บันทึกอีกวัน)
};
// วันที่เริ่มเก็บบันทึกการแก้ไขรายช่อง (audit_log) — ก่อนหน้านี้มีแค่ "ใครแก้ล่าสุด"
export const AUDIT_START = '2026-11-17';
const FIELD_LABEL: Record<string, string> = {
  plot_name: 'ชื่อแปลง', farmer_id: 'เจ้าของ', area_rai: 'พื้นที่ (ไร่)', geojson: 'ขอบเขตแปลง', plot_status: 'สถานะ', plant_type: 'พืช',
  province: 'จังหวัด', district: 'อำเภอ', subdistrict: 'ตำบล', year_registered: 'ปีขึ้นทะเบียน', parent_plot_id: 'แปลงหลัก', plot_level: 'ระดับแปลง',
  owner_known: 'ทราบเจ้าของ', boundary_type: 'ชนิดขอบเขต', notes: 'หมายเหตุ', is_active: 'ใช้งาน', delete_type: 'ประเภทการลบ', delete_reason: 'เหตุผลที่ลบ',
  deleted_date: 'วันที่ลบ', start_date: 'วันปลูก', harvest_date: 'วันเก็บเกี่ยว', status: 'สถานะรอบ', harvest_tons: 'ผลผลิต (ตัน)',
  harvest_area_rai: 'พื้นที่เก็บเกี่ยว (ไร่)', yield_ton_per_rai: 'ตัน/ไร่', plan_fertilizer: 'แผนใส่ปุ๋ย', plan_weed: 'แผนกำจัดวัชพืช',
  plan_pest: 'แผนกำจัดศัตรูพืช', sold_to_yard_id: 'ขายให้ลาน', sold_to_branch_id: 'ขายให้โรงงาน', sold_channel: 'ช่องทางขาย',
  activity_type: 'ประเภทกิจกรรม', activity_date: 'วันที่ทำ', amount: 'ปริมาณ', unit: 'หน่วย', cost: 'ค่าใช้จ่าย', worker: 'ผู้ทำ',
  details: 'รายละเอียด', cycle_id: 'รอบปลูก', plot_id: 'แปลง', file_name: 'ชื่อไฟล์', deleted_at: 'ลบเมื่อ', deleted_by: 'ลบโดย',
};
export function thDate(d: string | null | undefined): string {
  if (!d) return '–';
  const [y, m, dd] = d.slice(0, 10).split('-').map(Number);
  if (!y) return d;
  const M = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
  return `${dd} ${M[m - 1] ?? m} ${y + 543}`;
}
function fmtVal(v: unknown): string {
  if (v === null || v === undefined || v === '') return '–';
  if (typeof v === 'boolean') return v ? 'ใช่' : 'ไม่ใช่';
  if (typeof v === 'object') return JSON.stringify(v).slice(0, 80);
  const s = String(v);
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return thDate(s.slice(0, 10));
  return s.length > 80 ? s.slice(0, 80) + '…' : s;
}
const TABLE_TH: Record<string, string> = { plots: 'แปลง', cycles: 'รอบปลูก', activities: 'กิจกรรม', attachments: 'ไฟล์แนบ' };
type AuditRow = {
  id: number; table_name: string; row_id: string; action: string; changed_at: string; changed_by: string | null;
  changed_fields: string[] | null; old_data: Record<string, unknown> | null; new_data: Record<string, unknown> | null;
};
type CycleFull = Cycle & { notes: string | null; created_date: string | null; created_by: string | null; modified_date: string | null; modified_by: string | null };
type ActFull = {
  activity_id: string; cycle_id: string | null; activity_type: string | null; activity_date: string | null; amount: number | null; unit: string | null;
  cost: number | null; worker: string | null; notes: string | null; created_date: string | null; created_by: string | null;
};
type HistFull = {
  history_id: string; change_type: string | null; change_date: string | null; description: string | null; old_status: string | null;
  new_status: string | null; transfer_to_name: string | null; created_date: string | null; created_by: string | null;
};
type FileRow = {
  attachment_id: string; entity_type: string; entity_id: string; file_name: string | null; uploaded_at: string | null;
  uploaded_by: string | null; deleted_at: string | null; deleted_by: string | null;
};
export async function getPlotTimeline(plotId: string): Promise<{ events: PlotEvent[]; users: Map<string, string>; lastMovedAt: string | null }> {
  const [plotRows, cycles, acts, hist, audit, users] = await Promise.all([
    q<{ plot_name: string | null; created_date: string | null; created_by: string | null; modified_date: string | null; modified_by: string | null }[]>(
      supabase.from('plots').select('plot_name,created_date,created_by,modified_date,modified_by').eq('plot_id', plotId).limit(1)),
    q<CycleFull[]>(supabase.from('cycles').select('cycle_id,plant_type,start_date,harvest_date,status,harvest_tons,harvest_area_rai,yield_ton_per_rai,plan_fertilizer,plan_weed,plan_pest,sold_to_yard_id,sold_to_branch_id,sold_channel,notes,created_date,created_by,modified_date,modified_by').eq('plot_id', plotId)),
    q<ActFull[]>(supabase.from('activities').select('activity_id,cycle_id,activity_type,activity_date,amount,unit,cost,worker,notes,created_date,created_by').eq('plot_id', plotId)),
    q<HistFull[]>(supabase.from('plot_history').select('history_id,change_type,change_date,description,old_status,new_status,transfer_to_name,created_date,created_by').eq('plot_id', plotId)),
    q<AuditRow[]>(supabase.from('audit_log').select('id,table_name,row_id,action,changed_at,changed_by,changed_fields,old_data,new_data').eq('plot_id', plotId).order('changed_at', { ascending: false }).limit(2000)).catch(() => [] as AuditRow[]),
    q<{ email: string | null; full_name: string | null }[]>(supabase.from('users').select('email,full_name')).catch(() => []),
  ]);
  const ids = [plotId, ...cycles.map((c) => c.cycle_id), ...acts.map((a) => a.activity_id)];
  const files = await q<FileRow[]>(
    supabase.from('attachments').select('attachment_id,entity_type,entity_id,file_name,uploaded_at,uploaded_by,deleted_at,deleted_by').in('entity_id', ids)
  ).catch(() => [] as FileRow[]);
  const userMap = new Map<string, string>();
  users.forEach((u) => { if (u.email && u.full_name) userMap.set(u.email.toLowerCase(), u.full_name); });

  const ev: PlotEvent[] = [];
  const add = (e: Omit<PlotEvent, 'hasTime'>) => {
    if (!e.at) return;
    ev.push({ ...e, hasTime: e.at.length > 10 });
  };
  const p = plotRows[0];
  const inserted = new Set(audit.filter((a) => a.action === 'insert').map((a) => `${a.table_name}:${a.row_id}`));
  if (p?.created_date && !inserted.has(`plots:${plotId}`)) add({ key: 'p-new', at: p.created_date, kind: 'plot', title: 'สร้างแปลง', lines: p.plot_name ? [p.plot_name] : [], who: p.created_by, recordedAt: null });
  // ก่อนเริ่มเก็บบันทึกละเอียด มีแค่ "แก้ล่าสุดเมื่อ/โดย"
  if (p?.modified_date && p.modified_date < AUDIT_START) add({ key: 'p-mod', at: p.modified_date, kind: 'plot', title: 'แก้ไขข้อมูลแปลง', lines: ['(บันทึกเดิม ไม่ระบุว่าแก้ช่องไหน)'], who: p.modified_by, recordedAt: null });

  cycles.forEach((c) => {
    const plan = [c.plant_type ?? 'ไม่ระบุพืช', c.harvest_date ? `กำหนดเก็บเกี่ยว ${thDate(c.harvest_date)}` : ''].filter(Boolean).join(' · ');
    if (c.start_date) add({ key: `c-${c.cycle_id}`, at: c.start_date, kind: 'cycle', title: `เริ่มรอบปลูก ${c.cycle_id}`, lines: [plan], who: c.created_by, recordedAt: c.created_date });
    if (isCycleClosed(c)) {
      const y = [c.harvest_tons != null ? `ผลผลิต ${c.harvest_tons} ตัน` : '', c.yield_ton_per_rai != null ? `${c.yield_ton_per_rai} ตัน/ไร่` : ''].filter(Boolean).join(' · ');
      add({ key: `ch-${c.cycle_id}`, at: c.harvest_date ?? c.modified_date ?? '', kind: 'cycle', title: `เก็บเกี่ยว/ปิดรอบ ${c.cycle_id}`, lines: y ? [y] : [], who: c.modified_by, recordedAt: c.modified_date });
    } else if (c.modified_date && c.modified_date < AUDIT_START) {
      add({ key: `cm-${c.cycle_id}`, at: c.modified_date, kind: 'cycle', title: `แก้ไขรอบปลูก ${c.cycle_id}`, lines: ['(บันทึกเดิม ไม่ระบุว่าแก้ช่องไหน)'], who: c.modified_by, recordedAt: null });
    }
  });
  acts.forEach((a) => {
    const l = [a.amount != null ? `${a.amount} ${a.unit ?? ''}`.trim() : '', a.cost ? `ค่าใช้จ่าย ${Number(a.cost).toLocaleString()} บาท` : '', a.worker ? `ผู้ทำ ${a.worker}` : ''].filter(Boolean).join(' · ');
    add({ key: `a-${a.activity_id}`, at: a.activity_date ?? a.created_date ?? '', kind: 'activity', title: a.activity_type ?? 'กิจกรรม', lines: [l, a.notes ?? ''].filter(Boolean), who: a.created_by, recordedAt: a.created_date });
  });
  hist.forEach((h) => {
    const l = [h.old_status || h.new_status ? `${h.old_status ?? '–'} → ${h.new_status ?? '–'}` : '', h.transfer_to_name ? `ผู้รับ ${h.transfer_to_name}` : '', h.description ?? ''].filter(Boolean);
    add({ key: `h-${h.history_id}`, at: h.change_date ?? h.created_date ?? '', kind: 'change', title: h.change_type ?? 'เปลี่ยนแปลง', lines: l, who: h.created_by, recordedAt: h.created_date });
  });
  files.forEach((f) => {
    const where = f.entity_type === 'plot' ? '' : f.entity_type === 'cycle' ? ` (รอบปลูก ${f.entity_id})` : ' (กิจกรรม)';
    add({ key: `f-${f.attachment_id}`, at: f.uploaded_at ?? '', kind: 'file', title: `แนบไฟล์${where}`, lines: [f.file_name ?? ''], who: f.uploaded_by, recordedAt: null });
    const loggedDel = audit.some((a) => a.table_name === 'attachments' && a.row_id === f.attachment_id && (a.changed_fields ?? []).includes('deleted_at'));
    if (f.deleted_at && !loggedDel) add({ key: `fd-${f.attachment_id}`, at: f.deleted_at, kind: 'file', title: 'ลบไฟล์แนบ', lines: [f.file_name ?? ''], who: f.deleted_by, recordedAt: null });
  });
  audit.forEach((a) => {
    // เพิ่มรอบปลูก/กิจกรรม/ไฟล์ แสดงเป็นเหตุการณ์ของมันเองอยู่แล้ว (มีคน+เวลา) — ไม่ซ้ำ
    if (a.action === 'insert' && a.table_name !== 'plots') return;
    const sys = a.changed_by === 'ระบบ';
    const fields = a.changed_fields ?? [];
    const isFileDel = a.table_name === 'attachments' && fields.includes('deleted_at');
    const lines = isFileDel ? [String(a.old_data?.file_name ?? a.new_data?.file_name ?? '')].filter(Boolean)
      : a.action === 'update' ? fields.map((k) => (k === 'geojson' ? 'แก้ขอบเขตแปลง' : `${FIELD_LABEL[k] ?? k}: ${fmtVal(a.old_data?.[k])} → ${fmtVal(a.new_data?.[k])}`))
      : a.action === 'delete' ? [String(a.old_data?.activity_type ?? a.old_data?.plant_type ?? a.old_data?.plot_name ?? a.row_id)]
      : [String(a.new_data?.plot_name ?? '')].filter(Boolean);
    const title = sys ? (a.table_name === 'plots' ? 'ระบบปรับสถานะตามรอบปลูก' : `ระบบแก้ไข${TABLE_TH[a.table_name] ?? a.table_name} ${a.row_id}`)
      : isFileDel ? 'ลบไฟล์แนบ'
      : a.action === 'insert' ? 'สร้างแปลง'
      : a.action === 'delete' ? `ลบ${TABLE_TH[a.table_name] ?? a.table_name} ${a.table_name !== 'plots' ? a.row_id : ''}`.trim()
      : `แก้ไข${TABLE_TH[a.table_name] ?? a.table_name}${a.table_name !== 'plots' ? ` ${a.row_id}` : ''}`;
    const kind: PlotEventKind = sys ? 'system' : a.table_name === 'attachments' ? 'file' : a.table_name === 'plots' ? 'plot' : a.table_name === 'cycles' ? 'cycle' : 'activity';
    add({ key: `l-${a.id}`, at: a.changed_at, kind, title, lines, who: a.changed_by, recordedAt: null });
  });
  ev.sort((x, y) => (x.at < y.at ? 1 : x.at > y.at ? -1 : 0));
  const now = new Date().toISOString();
  let lastMovedAt: string | null = null;
  ev.forEach((e) => {
    if (e.kind === 'system') return;
    [e.at, e.recordedAt].forEach((t) => { if (t && t <= now && (!lastMovedAt || t > lastMovedAt)) lastMovedAt = t; });
  });
  return { events: ev, users: userMap, lastMovedAt };
}

export type PlotHeader = {
  plot_id: string; plot_name: string | null; area_rai: number | null; plot_status: string | null; plant_type: string | null;
  farmer_id: string | null; farmer_name: string | null; province: string | null; district: string | null; subdistrict: string | null;
};
export async function getPlotHeader(plotId: string): Promise<PlotHeader | null> {
  const r = await q<Omit<PlotHeader, 'farmer_name'>[]>(
    supabase.from('plots').select('plot_id,plot_name,area_rai,plot_status,plant_type,farmer_id,province,district,subdistrict').eq('plot_id', plotId).limit(1)
  );
  if (!r[0]) return null;
  let farmer_name: string | null = null;
  if (r[0].farmer_id) {
    const f = await q<{ full_name: string | null }[]>(supabase.from('farmers').select('full_name').eq('farmer_id', r[0].farmer_id).limit(1)).catch(() => []);
    farmer_name = f[0]?.full_name ?? null;
  }
  return { ...r[0], farmer_name };
}

export async function createActivity(input: {
  plot_id: string;
  cycle_id: string | null;
  activity_type: string;
  activity_date: string;
  amount: string;
  unit: string;
  cost: string;
  worker: string;
  notes: string;
  details: Record<string, string>;
}): Promise<string> {
  const activity_id = await nextId('activities', 'activity_id', 'A');
  const { error } = await supabase.from('activities').insert({
    activity_id,
    plot_id: input.plot_id,
    cycle_id: input.cycle_id || null,
    activity_type: input.activity_type,
    activity_date: input.activity_date || null,
    amount: nn(input.amount),
    unit: input.unit || null,
    cost: nn(input.cost),
    worker: input.worker || null,
    notes: input.notes || null,
    details: Object.keys(input.details).length ? input.details : null,
    created_date: new Date().toISOString(),
    created_by: await whoami(),
  });
  if (error) throw new Error(error.message);
  return activity_id;
}

function beYear(dateStr: string): string {
  const y = new Date(dateStr || Date.now()).getFullYear();
  return String((isNaN(y) ? new Date().getFullYear() : y) + 543);
}

// เปลี่ยนพืช → เก็บ history (เก่า→ใหม่) + อัปเดตแปลง (สีตามพืช)
export async function changePlant(plotId: string, farmerId: string | null, oldPlant: string | null, newPlant: string, opts?: { date?: string; reason?: string }): Promise<void> {
  const history_id = await nextId('plot_history', 'history_id', 'H');
  const date = opts?.date || new Date().toISOString().slice(0, 10);
  const desc = `เปลี่ยนพืช ${oldPlant ?? '-'} → ${newPlant}` + (opts?.reason?.trim() ? ` · เหตุผล: ${opts.reason.trim()}` : '');
  const { error: e1 } = await supabase.from('plot_history').insert({
    history_id, plot_id: plotId, farmer_id: farmerId,
    change_type: 'เปลี่ยนพืช', change_date: date, change_year: beYear(date),
    old_plant_type: oldPlant, new_plant_type: newPlant,
    description: desc,
    created_date: new Date().toISOString(),
    created_by: await whoami(),
  });
  if (e1) throw new Error(e1.message);
  await updatePlot(plotId, { plant_type: newPlant, plot_status: 'ปลูก' });
}

// ขาย/โอน มรดก → เก็บ history (ชื่อผู้รับ) + เปลี่ยนสถานะแปลง
export async function transferPlot(
  plotId: string,
  farmerId: string | null,
  input: { newStatus: string; oldStatus: string | null; name: string; phone: string; date: string; price?: string; notes?: string }
): Promise<void> {
  const history_id = await nextId('plot_history', 'history_id', 'H');
  let desc = `${input.newStatus} → ${input.name || '(ไม่ระบุ)'}`;
  if (input.price?.trim()) desc += ` · ราคา ${Number(input.price).toLocaleString()} บาท`;
  if (input.notes?.trim()) desc += ` · ${input.notes.trim()}`;
  const { error: e1 } = await supabase.from('plot_history').insert({
    history_id, plot_id: plotId, farmer_id: farmerId,
    change_type: input.newStatus === 'ขายแล้ว' ? 'โอนกรรมสิทธิ์' : 'มรดก',
    change_date: input.date, change_year: beYear(input.date),
    old_status: input.oldStatus, new_status: input.newStatus,
    transfer_to_name: input.name || null, transfer_to_phone: input.phone || null,
    description: desc,
    created_date: new Date().toISOString(),
    created_by: await whoami(),
  });
  if (e1) throw new Error(e1.message);
  await updatePlot(plotId, { plot_status: input.newStatus });
}

// ตั้งพืช/สถานะแปลงจากรอบปลูกล่าสุดที่เหลือ (เรียกหลังแก้/ลบรอบ) — ไม่มีรอบ = ว่าง
async function resyncPlotFromCycles(plotId: string): Promise<void> {
  const cs = await q<{ plant_type: string | null; start_date: string | null }[]>(
    supabase.from('cycles').select('plant_type,start_date').eq('plot_id', plotId)
  );
  let latest: { plant: string | null; d: string } | null = null;
  cs.forEach((c) => { if (!c.plant_type) return; const d = String(c.start_date ?? ''); if (!latest || d > latest.d) latest = { plant: c.plant_type, d }; });
  const patch = latest ? { plant_type: (latest as { plant: string | null }).plant, plot_status: 'ปลูก' } : { plant_type: null, plot_status: 'ว่าง' };
  const { error } = await supabase.from('plots').update({ ...patch, modified_by: await whoami() }).eq('plot_id', plotId);
  if (error) throw new Error(error.message);
}

export async function updateCycle(cycleId: string, plotId: string, input: CycleInput): Promise<void> {
  const { error } = await supabase.from('cycles').update({
    plant_type: input.plant_type || null,
    start_date: input.start_date || null,
    harvest_date: input.harvest_date || null,
    status: input.status || null,
    plan_fertilizer: input.plan_fertilizer ? Number(input.plan_fertilizer) : null,
    plan_weed: input.plan_weed ? Number(input.plan_weed) : null,
    plan_pest: input.plan_pest ? Number(input.plan_pest) : null,
    sold_to_yard_id: input.sold_to_yard_id || null,
    sold_to_branch_id: input.sold_to_branch_id || null,
    sold_channel: input.sold_channel?.trim() || null,
    modified_by: await whoami(),
  }).eq('cycle_id', cycleId);
  if (error) throw new Error(error.message);
  await resyncPlotFromCycles(plotId);
}

export async function deleteCycle(cycleId: string, plotId: string): Promise<void> {
  const { error } = await supabase.from('cycles').delete().eq('cycle_id', cycleId);
  if (error) throw new Error(error.message);
  await resyncPlotFromCycles(plotId);
}

export async function updateActivity(activityId: string, input: {
  cycle_id: string | null; activity_type: string; activity_date: string;
  amount: string; unit: string; cost: string; worker: string; notes: string; details: Record<string, string>;
}): Promise<void> {
  const { error } = await supabase.from('activities').update({
    cycle_id: input.cycle_id || null,
    activity_type: input.activity_type || null,
    activity_date: input.activity_date || null,
    amount: nn(input.amount),
    unit: input.unit || null,
    cost: nn(input.cost),
    worker: input.worker.trim() || null,
    notes: input.notes.trim() || null,
    details: Object.keys(input.details).length ? input.details : null,
  }).eq('activity_id', activityId);
  if (error) throw new Error(error.message);
}

export async function deleteActivity(activityId: string): Promise<void> {
  const { error } = await supabase.from('activities').delete().eq('activity_id', activityId);
  if (error) throw new Error(error.message);
}

export type Cycle = {
  cycle_id: string;
  plant_type: string | null;
  start_date: string | null;
  harvest_date: string | null;
  status: string | null;
  harvest_tons: number | null;
  harvest_area_rai: number | null;
  yield_ton_per_rai: number | null;
  plan_fertilizer: number | null;
  plan_weed: number | null;
  plan_pest: number | null;
  sold_to_yard_id: string | null;
  sold_to_branch_id: string | null;
  sold_channel: string | null;
};

export async function getCyclesByPlot(plotId: string): Promise<Cycle[]> {
  return q<Cycle[]>(
    supabase
      .from('cycles')
      .select('cycle_id,plant_type,start_date,harvest_date,status,harvest_tons,harvest_area_rai,yield_ton_per_rai,plan_fertilizer,plan_weed,plan_pest,sold_to_yard_id,sold_to_branch_id,sold_channel')
      .eq('plot_id', plotId)
      .order('start_date', { ascending: false })
  );
}

export async function getActivitiesByPlot(plotId: string): Promise<ActivityRow[]> {
  return q<ActivityRow[]>(
    supabase
      .from('activities')
      .select('activity_id,activity_type,activity_date,plot_id,cycle_id,amount,unit,worker,cost,notes,details')
      .eq('plot_id', plotId)
      .order('activity_date', { ascending: false })
  );
}

export async function updatePlot(
  plotId: string,
  fields: {
    plot_name?: string; farmer_id?: string | null; plot_status?: string; plant_type?: string | null;
    province?: string | null; district?: string | null; subdistrict?: string | null;
    year_registered?: string | null; notes?: string | null; owner_known?: boolean;
  }
): Promise<void> {
  const { error } = await supabase
    .from('plots')
    .update({ ...fields, modified_date: new Date().toISOString(), modified_by: await whoami() })
    .eq('plot_id', plotId);
  if (error) throw new Error(error.message);
}

// เลื่อนแปลงรอง → แปลงหลัก
export async function promotePlot(plotId: string): Promise<void> {
  const { error } = await supabase.from('plots')
    .update({ parent_plot_id: null, plot_level: 'Master', modified_date: new Date().toISOString(), modified_by: await whoami() })
    .eq('plot_id', plotId);
  if (error) throw new Error(error.message);
}

// แก้ขอบเขตแปลง (วาดใหม่) → อัปเดต geojson + พื้นที่
export async function updatePlotGeometry(plotId: string, coords: [number, number][]): Promise<void> {
  // ดึงค่าเดิมก่อน → เก็บ history (กันข้อมูลขอบเขตเก่าหาย)
  const cur = await q<{ geojson: unknown; area_rai: number | null; farmer_id: string | null }[]>(
    supabase.from('plots').select('geojson,area_rai,farmer_id').eq('plot_id', plotId).limit(1)
  );
  const old = cur[0];
  const ring = coords.map(([lat, lng]) => [lng, lat]);
  ring.push(ring[0]);
  const geojson = { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [ring] } };
  const newArea = Math.round(polygonAreaRai(coords) * 100) / 100;
  const editor = await whoami();
  const { error } = await supabase.from('plots')
    .update({ geojson, area_rai: newArea, boundary_type: 'Accurate', modified_date: new Date().toISOString(), modified_by: editor })
    .eq('plot_id', plotId);
  if (error) throw new Error(error.message);
  // log ประวัติแก้ขอบเขต
  const history_id = await nextId('plot_history', 'history_id', 'H');
  const date = new Date().toISOString().slice(0, 10);
  await supabase.from('plot_history').insert({
    history_id, plot_id: plotId, farmer_id: old?.farmer_id ?? null,
    change_type: 'แก้ขอบเขต', change_date: date, change_year: beYear(date),
    old_area_rai: old?.area_rai ?? null, new_area_rai: newArea,
    old_geojson: old?.geojson ?? null, new_geojson: geojson,
    description: `แก้ขอบเขต ${(Number(old?.area_rai) || 0).toFixed(2)} → ${newArea.toFixed(2)} ไร่`,
    created_date: new Date().toISOString(),
    created_by: editor,
  });
}

// ลบแบบ soft (is_active = false) — เหมือนระบบเดิม
export async function deletePlot(plotId: string): Promise<void> {
  const { error } = await supabase
    .from('plots')
    .update({ is_active: false, deleted_date: new Date().toISOString().slice(0, 10), deleted_by: await whoami() })
    .eq('plot_id', plotId);
  if (error) throw new Error(error.message);
}

export type WeightSummary = {
  totalTons: number;
  slips: number;
  starchAvg: number;
  sellers: number;
  dateFrom: string;
  dateTo: string;
  topSellers: { name: string; tons: number; slips: number }[];
  byMonth: { month: string; tons: number }[];
};

export async function getWeightSummary(): Promise<WeightSummary> {
  const rows = await allRows<{ net_kg: number; seller_name: string | null; slip_date: string | null; starch_pct: number | null }>(
    () => supabase.from('weight_slips').select('net_kg,seller_name,slip_date,starch_pct,slip_id'), ['slip_id']
  );
  let totalKg = 0;
  let starchSum = 0;
  let starchN = 0;
  const sellerMap = new Map<string, { tons: number; slips: number }>();
  const monthMap = new Map<string, number>();
  const dates: string[] = [];
  rows.forEach((r) => {
    const net = Number(r.net_kg) || 0;
    totalKg += net;
    const sp = Number(r.starch_pct) || 0;
    if (sp > 0) {
      starchSum += sp;
      starchN += 1;
    }
    const name = (r.seller_name ?? '').trim() || '(ไม่ระบุ)';
    const s = sellerMap.get(name) ?? { tons: 0, slips: 0 };
    s.tons += net / 1000;
    s.slips += 1;
    sellerMap.set(name, s);
    const d = String(r.slip_date ?? '').slice(0, 10);
    if (d) {
      dates.push(d);
      const m = d.slice(0, 7);
      monthMap.set(m, (monthMap.get(m) ?? 0) + net / 1000);
    }
  });
  dates.sort();
  return {
    totalTons: totalKg / 1000,
    slips: rows.length,
    starchAvg: starchN ? starchSum / starchN : 0,
    sellers: sellerMap.size,
    dateFrom: dates[0] ?? '-',
    dateTo: dates[dates.length - 1] ?? '-',
    topSellers: [...sellerMap.entries()]
      .map(([name, v]) => ({ name, ...v }))
      .sort((a, b) => b.tons - a.tons)
      .slice(0, 15),
    byMonth: [...monthMap.entries()].map(([month, tons]) => ({ month, tons })).sort((a, b) => (a.month < b.month ? -1 : 1)),
  };
}

export type Yard = {
  yard_id: string;
  yard_name: string | null;
  province: string | null;
  district: string | null;
  network_type: string | null;
};

export type BranchPin = { branch_id: string; branch_name: string | null; latitude: number | null; longitude: number | null; radius_km?: number | null };
export async function getBranches(): Promise<BranchPin[]> {
  return q<BranchPin[]>(supabase.from('branches').select('branch_id,branch_name,latitude,longitude,radius_km'));
}

export async function getYards(): Promise<Yard[]> {
  return q<Yard[]>(supabase.from('yards').select('yard_id,yard_name,province,district,network_type'));
}

export type YardFull = {
  yard_id: string;
  yard_name: string | null;
  owner_name: string | null;
  phone: string | null;
  province: string | null;
  district: string | null;
  subdistrict: string | null;
  latitude: number | null;
  longitude: number | null;
  radius_km: number | null;
  network_type: string | null;
  active: boolean | null;
  alert_flag: boolean | null;
  alert_reason: string | null;
  buy_price_default: number | null;
  capacity_ton_day: number | null;
  distance_km: number | null;
};

export async function getYardsFull(): Promise<YardFull[]> {
  return q<YardFull[]>(
    supabase.from('yards').select('yard_id,yard_name,owner_name,phone,province,district,subdistrict,latitude,longitude,radius_km,network_type,active,alert_flag,alert_reason,buy_price_default,capacity_ton_day,distance_km')
  );
}

// หมายเหตุ: ไม่มี buy_price_default / capacity_ton_day โดยตั้งใจ
// 2 ค่านั้นมาจากแท็บ "ราคาสำรวจ" (yard_price_survey → sync กลับเข้า yards) เท่านั้น
// ถ้าเอากลับมาที่นี่ การแก้ลาน 1 ครั้งจะทับราคาที่สำรวจไว้หาย
export type YardInput = {
  yard_name: string; owner_name: string; phone: string;
  province: string; district: string; subdistrict: string;
  latitude: string; longitude: string; radius_km: string; network_type: string;
  distance_km: string;
};

function yardRow(input: YardInput) {
  return {
    yard_name: input.yard_name.trim() || null,
    owner_name: input.owner_name.trim() || null,
    phone: input.phone.replace(/\D/g, '').slice(0, 10) || null,
    province: input.province.trim() || null,
    district: input.district.trim() || null,
    subdistrict: input.subdistrict.trim() || null,
    latitude: input.latitude ? Number(input.latitude) : null,
    longitude: input.longitude ? Number(input.longitude) : null,
    radius_km: nn(input.radius_km),
    network_type: input.network_type.trim() || null,
    distance_km: nn(input.distance_km),
  };
}

export async function createYard(input: YardInput): Promise<string> {
  const yard_id = await nextId('yards', 'yard_id', 'Y');
  const { error } = await supabase.from('yards').insert({ yard_id, ...yardRow(input), active: true, created_date: new Date().toISOString(), created_by: await whoami() });
  if (error) throw new Error(error.message);
  return yard_id;
}

export async function updateYard(yardId: string, input: YardInput): Promise<void> {
  const { error } = await supabase.from('yards').update({ ...yardRow(input), modified_date: new Date().toISOString(), modified_by: await whoami() }).eq('yard_id', yardId);
  if (error) throw new Error(error.message);
}

// ลบลาน (คุณตั้ม 14 ธ.ค. 69): RPC delete_yard ตรวจที่ฐาน — Power Admin ลบได้ทันที · Agri/Sourcing ต้องใส่เหตุผล
// ลานที่ผูก D365 แล้ว (ชื่อผู้ขายในแท็บผู้ขาย / รหัสผู้ขาย D365 ยืนยันแล้ว) ห้ามลบทุกคน · แถวเดิม+เหตุผลเก็บใน audit_log
export async function deleteYard(yardId: string, reason?: string): Promise<void> {
  const { error } = await supabase.rpc('delete_yard', { p_yard_id: yardId, p_reason: reason?.trim() || null });
  if (error) throw new Error(error.message);
}

// เหตุที่ลบลานนี้ไม่ได้ (ผูก D365 แล้ว) · null = ลบได้
export async function getYardDeleteBlock(yardId: string): Promise<string | null> {
  const { data, error } = await supabase.rpc('yard_delete_block', { p_yard_id: yardId });
  if (error) throw new Error(error.message);
  return (data as string | null) ?? null;
}

// ปักธงอัตโนมัติทุกลานที่เข้าเงื่อน Part B (bulk)
// RPC-first: sys011.auto_flag_stale_yards ทำงานที่ DB (ชุดเดียวจบ + pg_cron เรียกเองรายวันได้)
// ถ้ายังไม่ได้รัน SQL สร้าง function → fallback คิดฝั่ง client แบบเดิม (ช้ากว่า ยิงทีละลาน)
export async function autoFlagStaleYards(days = 90): Promise<number> {
  const { data, error } = await supabase.rpc('auto_flag_stale_yards', { p_days: days });
  if (!error) {
    const row = Array.isArray(data) ? data[0] : data;
    return Number(row?.flagged ?? 0);
  }
  const list = await computePartDAlerts();
  for (const a of list) await setYardAlert(a.yard_id, true, a.reason);
  return list.length;
}

// เกษตรกรคนนี้ขายลานไหนบ้าง (จากใบชั่ง) — จัดกลุ่มตาม yard_name_match/yard_id
export type FarmerYard = { key: string; name: string; yardId: string | null; tons: number; slips: number; last: string };
export async function getFarmerYards(farmerId: string): Promise<FarmerYard[]> {
  const slips = await q<{ yard_id: string | null; yard_name_match: string | null; net_kg: number; slip_date: string | null }[]>(
    supabase.from('weight_slips').select('yard_id,yard_name_match,net_kg,slip_date').eq('farmer_id', farmerId).limit(10000)
  );
  const m = new Map<string, FarmerYard>();
  slips.forEach((s) => {
    const name = (s.yard_name_match || '').trim() || '(ไม่ระบุลาน)';
    const key = s.yard_id || normName(name) || name;
    const o = m.get(key) ?? { key, name, yardId: s.yard_id ?? null, tons: 0, slips: 0, last: '' };
    o.tons += (Number(s.net_kg) || 0) / 1000;
    o.slips++;
    const d = String(s.slip_date ?? '');
    if (d > o.last) o.last = d;
    if (s.yard_id && !o.yardId) o.yardId = s.yard_id;
    m.set(key, o);
  });
  return [...m.values()].sort((a, b) => b.tons - a.tons);
}

// ---- Part C: ประวัติผลผลิตรายปี (จากใบชั่งที่จับคู่แปลง/เกษตรกรแล้ว) ----
export type YieldYear = { year: string; tons: number; slips: number };
function groupYield(rows: { net_kg: number | null; slip_date: string | null }[]): YieldYear[] {
  const m = new Map<string, { tons: number; slips: number }>();
  rows.forEach((r) => {
    const y = String(r.slip_date ?? '').slice(0, 4);
    if (!/^\d{4}$/.test(y)) return;
    const o = m.get(y) ?? { tons: 0, slips: 0 };
    o.tons += (Number(r.net_kg) || 0) / 1000; o.slips++; m.set(y, o);
  });
  return [...m.entries()].map(([year, v]) => ({ year, ...v })).sort((a, b) => (a.year < b.year ? 1 : -1));
}
export async function getPlotYieldByYear(plotId: string): Promise<YieldYear[]> {
  const rows = await q<{ net_kg: number | null; slip_date: string | null }[]>(
    supabase.from('weight_slips').select('net_kg,slip_date').eq('plot_id', plotId).limit(5000)
  );
  return groupYield(rows);
}
// weight_slips (Excel) กับ cassava_weighing (sys022) = ข้อมูลชุดเดียวกัน → ห้ามบวกกัน (นับซ้ำ)
// ใช้ sys022 เป็นหลัก (source of truth) · ถ้าเกษตรกรนี้ยังไม่มีใน sys022 ค่อย fallback weight_slips
async function farmerAllSlipRows(farmerId: string): Promise<{ net_kg: number | null; slip_date: string | null }[]> {
  const cassava = await getCassavaWeighingByFarmer(farmerId).catch(() => []);
  if (cassava.length > 0) return cassava.map((c) => ({ net_kg: c.net_weight_kg, slip_date: c.weigh_date }));
  return q<{ net_kg: number | null; slip_date: string | null }[]>(
    supabase.from('weight_slips').select('net_kg,slip_date').eq('farmer_id', farmerId).limit(10000)
  );
}
export async function getFarmerYieldByYear(farmerId: string): Promise<YieldYear[]> {
  return groupYield(await farmerAllSlipRows(farmerId));
}

// ---- ผลผลิตรายเดือน (history สะสมจริงตาม slip_date ในใบชั่ง ไม่มีตารางแยก — ของเดิมสะสมไปเรื่อยๆ ทุกเดือน) ----
export type YieldMonth = { month: string; tons: number; slips: number };
function groupYieldMonthly(rows: { net_kg: number | null; slip_date: string | null }[]): YieldMonth[] {
  const m = new Map<string, { tons: number; slips: number }>();
  rows.forEach((r) => {
    const mo = String(r.slip_date ?? '').slice(0, 7);
    if (!/^\d{4}-\d{2}$/.test(mo)) return;
    const o = m.get(mo) ?? { tons: 0, slips: 0 };
    o.tons += (Number(r.net_kg) || 0) / 1000; o.slips++; m.set(mo, o);
  });
  return [...m.entries()].map(([month, v]) => ({ month, ...v })).sort((a, b) => (a.month < b.month ? 1 : -1));
}
export async function getFarmerYieldByMonth(farmerId: string): Promise<YieldMonth[]> {
  return groupYieldMonthly(await farmerAllSlipRows(farmerId));
}

export type PracticeRow = {
  cycle_id: string;
  yield_ton_per_rai: number | null;
  age_months: number | null;
  variety: string | null;
  row_gap_cm: string | null;
  fert_count: number | null;
  spray_count: number | null;
};

export async function getCyclePractice(): Promise<PracticeRow[]> {
  return q<PracticeRow[]>(supabase.from('v_cycle_practice').select('*'));
}

export type ActivityRow = {
  activity_id: string;
  activity_type: string | null;
  activity_date: string | null;
  plot_id: string | null;
  cycle_id?: string | null;
  amount?: number | null;
  unit?: string | null;
  worker: string | null;
  cost: number | null;
  notes: string | null;
  details: unknown;
};

export async function getRecentActivities(limit = 100): Promise<ActivityRow[]> {
  return q<ActivityRow[]>(
    supabase
      .from('activities')
      .select('activity_id,activity_type,activity_date,plot_id,worker,cost,notes,details')
      .order('activity_date', { ascending: false })
      .limit(limit)
  );
}

export type GlobalStats = {
  plots: number; plotsRai: number;
  planting: number; plantingRai: number;
  vacant: number; vacantRai: number;
  changed: number; farmers: number;
  plantCounts: { name: string; count: number }[];
  totalPlanted: number;
};

// cache หน้ารวม — ตัวเลขนิ่งช่วงสั้น ไม่ต้องดึงซ้ำทุกครั้งกลับหน้ารวม
// TTL สั้น (60 วิ) → กันค้างนานโดยไม่ต้อง wire clear ทุก mutation · เรียก clearGlobalCache() ถ้าอยากรีทันที
const GS_TTL = 60000;
let _gsCache: { at: number; data: GlobalStats } | null = null;
export function clearGlobalCache() { _gsCache = null; }

// นับ/รวมฝั่ง client — fallback ถ้า RPC get_global_stats ยังไม่มีใน DB
async function globalStatsClient(): Promise<GlobalStats> {
  const [rows, farmers, hist] = await Promise.all([
    q<{ plot_status: string | null; area_rai: number | null; is_active: boolean | null; plant_type: string | null }[]>(
      supabase.from('plots').select('plot_status,area_rai,is_active,plant_type')
    ),
    count('farmers'),
    q<{ change_year: string | null }[]>(supabase.from('plot_history').select('change_year')),
  ]);
  const active = rows.filter((p) => p.is_active !== false);
  const rai = (arr: typeof active) => arr.reduce((s, p) => s + (Number(p.area_rai) || 0), 0);
  const planting = active.filter((p) => p.plot_status === 'ปลูก');
  const vacant = active.filter((p) => p.plot_status === 'ว่าง' || !p.plot_status);
  const beNow = String(new Date().getFullYear() + 543);
  const changed = hist.filter((h) => String(h.change_year) === beNow).length;

  const pc = new Map<string, number>();
  active.forEach((p) => {
    if (p.plant_type) pc.set(p.plant_type, (pc.get(p.plant_type) ?? 0) + 1);
  });
  const plantCounts = [...pc.entries()].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count);

  return {
    plots: active.length, plotsRai: rai(active),
    planting: planting.length, plantingRai: rai(planting),
    vacant: vacant.length, vacantRai: rai(vacant),
    changed, farmers,
    plantCounts, totalPlanted: active.filter((p) => p.plant_type).length,
  };
}

export async function getGlobalStats(): Promise<GlobalStats> {
  if (_gsCache && Date.now() - _gsCache.at < GS_TTL) return _gsCache.data;
  let data: GlobalStats;
  try {
    // ทางเร็ว: นับ/รวมที่ DB คืน object เดียว (ไม่ดึงทั้งตาราง plots + plot_history มา browser)
    const { data: rpc, error } = await supabase.rpc('get_global_stats');
    if (error) throw new Error(error.message);
    if (!rpc) throw new Error('get_global_stats: empty');
    const r = rpc as Partial<GlobalStats>;
    data = {
      plots: r.plots ?? 0, plotsRai: r.plotsRai ?? 0,
      planting: r.planting ?? 0, plantingRai: r.plantingRai ?? 0,
      vacant: r.vacant ?? 0, vacantRai: r.vacantRai ?? 0,
      changed: r.changed ?? 0, farmers: r.farmers ?? 0,
      plantCounts: r.plantCounts ?? [], totalPlanted: r.totalPlanted ?? 0,
    };
  } catch {
    // fallback: RPC ยังไม่ได้สร้าง → นับฝั่ง client เหมือนเดิม (ช้ากว่า แต่ตัวเลขเท่ากัน)
    data = await globalStatsClient();
  }
  _gsCache = { at: Date.now(), data };
  return data;
}

export type HistoryRow = {
  history_id: string;
  plot_id: string | null;
  farmer_id: string | null;
  change_year: string | null;
  change_date: string | null;
  change_type: string | null;
  old_status: string | null;
  new_status: string | null;
  old_plant_type: string | null;
  new_plant_type: string | null;
  transfer_to_name: string | null;
  description: string | null;
};

export async function getTimeline(): Promise<(HistoryRow & { plot_name: string; farmer_name: string })[]> {
  const [hist, plots, farmers] = await Promise.all([
    q<HistoryRow[]>(
      supabase
        .from('plot_history')
        .select('history_id,plot_id,farmer_id,change_year,change_date,change_type,old_status,new_status,old_plant_type,new_plant_type,transfer_to_name,description')
        .order('change_date', { ascending: false })
    ),
    q<{ plot_id: string; plot_name: string | null }[]>(supabase.from('plots').select('plot_id,plot_name')),
    q<{ farmer_id: string; full_name: string | null }[]>(supabase.from('farmers').select('farmer_id,full_name')),
  ]);
  const pn = new Map(plots.map((p) => [p.plot_id, p.plot_name]));
  const fn = new Map(farmers.map((f) => [f.farmer_id, f.full_name]));
  return hist.map((h) => ({
    ...h,
    plot_name: (h.plot_id && pn.get(h.plot_id)) || h.plot_id || '-',
    farmer_name: (h.farmer_id && fn.get(h.farmer_id)) || '',
  }));
}

export type PlotRow = {
  plot_id: string;
  plot_name: string | null;
  area_rai: number | null;
  plot_status: string | null;
  plant_type: string | null;
  farmer_id: string | null;
  province: string | null;
  district: string | null;
  subdistrict: string | null;
  parent_plot_id: string | null;
  year_registered: string | null;
};

export async function getPlotsTable(): Promise<(PlotRow & { farmer_name: string })[]> {
  const [plots, farmers] = await Promise.all([
    q<(PlotRow & { is_active: boolean | null })[]>(
      supabase.from('plots').select('plot_id,plot_name,area_rai,plot_status,plant_type,farmer_id,province,district,subdistrict,parent_plot_id,year_registered,is_active')
    ),
    q<{ farmer_id: string; full_name: string | null }[]>(supabase.from('farmers').select('farmer_id,full_name')),
  ]);
  const fn = new Map(farmers.map((f) => [f.farmer_id, f.full_name]));
  return plots
    .filter((p) => p.is_active !== false)
    .map((p) => ({ ...p, farmer_name: (p.farmer_id && fn.get(p.farmer_id)) || '' }));
}

export type Slip = {
  slip_id: string;
  slip_date: string | null;
  seller_name: string | null;
  vehicle_plate: string | null;
  gross_kg: number | null;
  tare_kg: number | null;
  net_kg: number | null;
  starch_pct: number | null;
  amount: number | null;
  yard_name_match: string | null;
};

export async function getSlips(): Promise<Slip[]> {
  return q<Slip[]>(
    supabase
      .from('weight_slips')
      .select('slip_id,slip_date,seller_name,vehicle_plate,gross_kg,tare_kg,net_kg,starch_pct,amount,yard_name_match')
      .order('slip_date', { ascending: false })
      .limit(5000)
  );
}

// ---- สะพานเชื่อม sys022_prd.cassava_weighing (ระบบชั่งซื้อมันจริง 3 โรงงาน MUK/SKN/KAL) ----
// อ่านผ่าน RPC sys011.get_cassava_weighing() เท่านั้น — เช็คสิทธิ์ที่ sys011.users (ไม่แตะระบบ sys022 เลย)
export type CassavaWeighing = {
  weigh_date: string | null;
  plant: string | null;
  seller_name: string | null;
  seller_code: string | null;
  license_plate: string | null;
  weigh_ticket_no: string | null;
  net_weight_kg: number | null;
  starch_pct_avg: number | null;
  price_per_kg_thb: number | null;
  total_amount_thb: number | null;
};
// cache ชุดเต็ม (sys022 = ข้อมูลอดีต แทบไม่เปลี่ยนระหว่างวัน) — หลายหน้าดึงซ้ำ → แชร์ fetch เดียว 10 นาที
// ปลอดภัยขยาย TTL: เก็บแค่ "แถวใบชั่ง" (immutable) · การจับคู่อ่าน cassava_seller_map สด ไม่ผ่าน cache นี้
const CW_TTL = 600000; // 10 นาที (เดิม 90 วิ → เปิดหน้า ประวัติ/จัดอันดับ/จับคู่ ยิง 48 RPC ซ้ำบ่อย)
let _cwFullCache: { at: number; data: CassavaWeighing[] } | null = null;
export function clearCassavaCache() { _cwFullCache = null; }
export async function getCassavaWeighing(opts: { plant?: string; year?: number; month?: number; limit?: number } = {}): Promise<CassavaWeighing[]> {
  const isFull = !opts.plant && opts.year == null && opts.month == null;
  if (isFull) {
    // ชุดเต็ม: RPC order desc + limit → ดึงทีเดียวเหลือแค่เดือนใหม่สุด · ดึงราย ปี×เดือน (4 ปี) แล้วรวม
    if (_cwFullCache && Date.now() - _cwFullCache.at < CW_TTL) return _cwFullCache.data;
    const thisY = new Date().getFullYear();
    const calls: Promise<CassavaWeighing[]>[] = [];
    for (let i = 0; i < 4; i++) for (let m = 1; m <= 12; m++) calls.push(getCassavaWeighing({ year: thisY - i, month: m, limit: 20000 }));
    const data = (await Promise.all(calls)).flat();
    _cwFullCache = { at: Date.now(), data };
    return data;
  }
  return allRows<CassavaWeighing>(() =>
    supabase.rpc('get_cassava_weighing', {
      p_plant: opts.plant || null,
      p_year: opts.year ?? null,
      p_month: opts.month ?? null,
      p_limit: opts.limit ?? 20000,
    }), ['weigh_date', 'plant', 'weigh_ticket_no', 'seller_name', 'license_plate', 'net_weight_kg', 'starch_pct_avg', 'price_per_kg_thb', 'total_amount_thb']);
}

// สรุปยอดรวมตามโรงงาน (กรองปี/เดือนได้) — ใช้กับ card สรุปหน้ารวม ไม่ต้องดึงข้อมูลรายแถว
export type CassavaWeighingSummary = { plant: string; slips: number; tons: number };
export async function getCassavaWeighingSummary(year?: number, month?: number): Promise<CassavaWeighingSummary[]> {
  return q<CassavaWeighingSummary[]>(
    supabase.rpc('get_cassava_weighing_summary', { p_year: year ?? null, p_month: month ?? null })
  );
}

// ยอดรายเดือนของปีที่เลือก — ใช้เทียบเดือนนี้ vs เดือนก่อน
export type CassavaWeighingMonth = { month: number; slips: number; tons: number };
export async function getCassavaWeighingMonthly(year: number): Promise<CassavaWeighingMonth[]> {
  return q<CassavaWeighingMonth[]>(supabase.rpc('get_cassava_weighing_monthly', { p_year: year }));
}

// หน้า "ใบชั่ง": สรุปสาขา × มันไร่/มันลาน + รายการแบ่งหน้าที่ฝั่ง DB
// (ดึงรายแถวทีเดียวติดเพดาน API 1,000 แถว → ยอดรวมทั้งปีเคยผิด)
export type CassavaKind = 'มันไร่' | 'มันลาน';
export type CassavaBreakdown = { plant: string; kind: CassavaKind; slips: number; tons: number; amount: number; starch_avg: number | null };
export async function getCassavaBreakdown(year?: number, month?: number, day?: number | null): Promise<CassavaBreakdown[]> {
  return q<CassavaBreakdown[]>(supabase.rpc('get_cassava_breakdown', { p_year: year ?? null, p_month: month ?? null, p_day: month ? (day ?? null) : null }));
}
export type CassavaSlipRow = {
  weigh_date: string; time_in: string | null; time_out: string | null; plant: string; kind: CassavaKind; seller_name: string | null; license_plate: string | null;
  weigh_ticket_no: string | null; net_weight_kg: number | null; starch_pct_avg: number | null; total_amount_thb: number | null;
  total_count: number; total_kg: number;
};
export type CassavaSlipQuery = {
  plant?: string; kind?: string; year?: number; month?: number | null; day?: number | null; q?: string;
  sort?: 'date' | 'seller' | 'net' | 'starch'; desc?: boolean; page: number; pageSize: number;
};
export async function getCassavaSlipsPage(o: CassavaSlipQuery): Promise<{ rows: CassavaSlipRow[]; total: number; totalKg: number }> {
  const rows = await q<CassavaSlipRow[]>(supabase.rpc('get_cassava_slips_page', {
    p_plant: o.plant || null, p_kind: o.kind || null, p_year: o.year ?? null, p_month: o.month ?? null,
    p_q: o.q?.trim() || null, p_sort: o.sort ?? 'date', p_desc: o.desc ?? true,
    p_offset: (o.page - 1) * o.pageSize, p_limit: o.pageSize, p_day: o.month ? (o.day ?? null) : null,
  }));
  return { rows, total: Number(rows[0]?.total_count ?? 0), totalKg: Number(rows[0]?.total_kg ?? 0) };
}

// Export ใบชั่งตามตัวกรองหน้าจอ (ไม่รวมคำค้น) — RPC ทีละ 1000 แถว (PostgREST max-rows) ไล่ด้วย id
// รหัสผู้ขาย S-xxxxxxxx คงที่ต่อผู้ขาย (ใบ Excel ม.ค.–ก.ย. ไม่มีรหัส D365) · Audit (SC): ชื่อ/ทะเบียน = null จาก DB
export type CassavaExportRow = {
  id: number; weigh_date: string; time_in: string | null; time_out: string | null; plant: string; kind: string;
  weigh_ticket_no: string | null; seller_key: string | null; seller_code: string | null; farmer_id: string | null;
  seller_name: string | null; license_plate: string | null;
  net_weight_kg: number | null; starch_pct_avg: number | null; total_amount_thb: number | null;
};
export async function exportCassavaSlips(
  o: { plant?: string; kind?: string; year?: number; month?: number | null; day?: number | null },
  onProgress?: (n: number) => void,
): Promise<CassavaExportRow[]> {
  const out: CassavaExportRow[] = [];
  let after = 0;
  for (;;) {
    const rows = await q<CassavaExportRow[]>(supabase.rpc('export_cassava_slips', {
      p_plant: o.plant || null, p_kind: o.kind || null, p_year: o.year ?? null, p_month: o.month ?? null,
      p_after: after, p_limit: 1000, p_day: o.month ? (o.day ?? null) : null,
    }));
    out.push(...rows);
    onProgress?.(out.length);
    if (rows.length < 1000) break;
    after = rows[rows.length - 1].id;
  }
  return out;
}
export async function exportSellerFarmerMap(): Promise<{ seller_key: string; farmer_id: string; match_kind: string | null; matched_date: string | null }[]> {
  return allRows(() => supabase.rpc('export_seller_farmer_map'), ['seller_key', 'farmer_id']);
}

// ใบชั่งจริงของเกษตรกรคนหนึ่งจาก sys022_prd
//  - มีผลจับคู่ใน cassava_seller_map → ใช้ seller_name ที่ยืนยันไว้ (รวม exact/fuzzy/manual)
//  - ไม่มี map → fallback RPC ชื่อตรง (exact) เหมือนเดิม
// เก็บ license_plate ไว้ด้วย (ใช้นับทะเบียนรถไม่ซ้ำในประวัติส่งของ) · ตัดเฉพาะรหัส/เลขใบที่ไม่ใช้
export type CassavaWeighingRow = Omit<CassavaWeighing, 'seller_code' | 'weigh_ticket_no'>;

// ประวัติส่งของ: ใบชั่งของเกษตรกร (ผ่าน cassava_seller_map · normalize ชื่อรวมทุกสะกด = ตรง KPI)
// ทางเร็ว: RPC นับที่ DB (ทุกปี · คืนเฉพาะใบของคนนี้ ไม่กี่สิบแถว) — ไม่ดึงใบชั่ง 4 หมื่นแถวมา browser
// fallback: ถ้ายังไม่ได้สร้าง RPC → กรอง client จาก full cache (ช้ากว่า + จำกัด 4 ปี)
export async function getCassavaWeighingByFarmer(farmerId: string): Promise<CassavaWeighingRow[]> {
  try {
    return await allRows<CassavaWeighingRow>(() => supabase.rpc('get_farmer_cassava', { p_farmer_id: farmerId }), ['weigh_date', 'plant', 'seller_name', 'license_plate', 'net_weight_kg', 'starch_pct_avg', 'price_per_kg_thb', 'total_amount_thb']);
  } catch {
    const savedArr = await getCassavaSellerMap().catch(() => [] as CassavaSellerMap[]);
    const keys = new Set(savedArr.filter((s) => s.farmer_id === farmerId).map((s) => normName(s.seller_name)).filter(Boolean));
    if (keys.size === 0) return [];
    const rows = await getCassavaWeighing({ limit: 20000 });
    return (rows as CassavaWeighingRow[]).filter((r) => keys.has(normName(r.seller_name)));
  }
}

// normalize ชื่อ: ตัดคำนำหน้าบุคคล (นาย/นาง/นางสาว/น.ส./ด.ช./ด.ญ.) + prefix ลาน + ช่องว่าง + lower
// → "นางสมพรรณ โสดา" (ใบชั่ง) กับ "สมพรรณ โสดา" (ในระบบ) จับเป็นชื่อตรงกัน
export function normName(n: string | null): string {
  return String(n ?? '')
    .trim()
    .replace(/^(นางสาว|นาย|นาง|น\.?\s*ส\.?|นส\.?|เด็กชาย|เด็กหญิง|ด\.?\s*ช\.?|ด\.?\s*ญ\.?)\s*/, '')
    .replace(/^ล\s*\.\s*/, '')
    .replace(/^ลาน\s*/, '')
    .replace(/\s+/g, '')
    .toLowerCase();
}

export type TierRow = {
  name: string; tons: number; monthsActive: number; starch: number; prevTons: number;
  network: string; distance: number; daysSince: number;
  score: number; tier: string; capReason: string;
  breakdown: { k: string; v: number }[];
};

// จัดอันดับลาน (คะแนน 100) — port จาก app script getYardTiers · จัดกลุ่มตาม Yard_Name_Match (fallback ผู้ขาย)
export async function getYardTiers(): Promise<TierRow[]> {
  const [slips, yards] = await Promise.all([
    q<{ net_kg: number; slip_date: string | null; starch_pct: number | null; yard_name_match: string | null; seller_name: string | null }[]>(
      supabase.from('weight_slips').select('net_kg,slip_date,starch_pct,yard_name_match,seller_name').limit(5000)
    ),
    getYardsFull(),
  ]);
  const yardByName = new Map(yards.map((y) => [normName(y.yard_name), y]));

  type Acc = { name: string; yearKg: Record<string, number>; months: Record<string, Set<string>>; starchSum: number; starchN: number; last: string };
  const byKey = new Map<string, Acc>();
  slips.forEach((s) => {
    const raw = (s.yard_name_match || s.seller_name || '').trim();
    const key = normName(raw);
    if (!key) return;
    const d = String(s.slip_date ?? '');
    if (!/^\d{4}/.test(d)) return;
    const y = d.slice(0, 4), mo = d.slice(5, 7), net = Number(s.net_kg) || 0, st = Number(s.starch_pct) || 0;
    let a = byKey.get(key);
    if (!a) { a = { name: raw, yearKg: {}, months: {}, starchSum: 0, starchN: 0, last: '' }; byKey.set(key, a); }
    a.yearKg[y] = (a.yearKg[y] ?? 0) + net;
    (a.months[y] ??= new Set()).add(mo);
    if (st > 0) { a.starchSum += st; a.starchN++; }
    if (d > a.last) a.last = d;
  });

  const rows = [...byKey.entries()].map(([key, a]) => {
    const years = Object.keys(a.yearKg).sort();
    const lastY = years[years.length - 1], prevY = years[years.length - 2];
    const yd = yardByName.get(key);
    return {
      name: a.name,
      tons: lastY ? a.yearKg[lastY] / 1000 : 0,
      prevTons: prevY ? a.yearKg[prevY] / 1000 : 0,
      monthsActive: lastY ? a.months[lastY].size : 0,
      starch: a.starchN ? a.starchSum / a.starchN : 0,
      network: yd?.network_type ?? '',
      distance: Number(yd?.radius_km) || 0,
      daysSince: a.last ? Math.round((Date.now() - new Date(a.last).getTime()) / 86400000) : 99999,
    };
  });

  const maxTons = Math.max(1, ...rows.map((r) => r.tons));
  const maxDist = Math.max(1, ...rows.map((r) => r.distance));

  const out: TierRow[] = rows.map((r) => {
    const sVol = r.tons / maxTons;
    const sCont = r.monthsActive / 12;
    const sQual = r.starch > 0 ? Math.max(0, Math.min(1, (r.starch - 15) / 15)) : 0.5;
    const sNet = r.network === 'ในเครือ' ? 1 : (r.network === 'นอกเครือ' || r.network === 'โรงงานคู่แข่ง') ? 0.2 : 0.5;
    const sGrow = r.prevTons > 0 ? Math.max(0, Math.min(1, 0.5 + (r.tons - r.prevTons) / r.prevTons)) : 0.5;
    const sDist = 1 - Math.min(1, r.distance / maxDist);
    let score = sVol * 30 + sCont * 20 + sQual * 20 + sNet * 15 + sGrow * 10 + sDist * 5;
    let cap = 100, capReason = '';
    if (r.network === 'นอกเครือ' || r.network === 'โรงงานคู่แข่ง') { cap = 84; capReason = r.network; }
    if (r.daysSince > 180 && cap > 39) { cap = 39; capReason = 'ไม่ส่ง >180 วัน'; }
    if (score > cap) score = cap;
    return {
      ...r, score: Math.round(score), capReason,
      tier: score >= 85 ? 'S' : score >= 70 ? 'A' : score >= 55 ? 'B' : score >= 40 ? 'C' : 'D',
      breakdown: [
        { k: 'ปริมาณ', v: Math.round(sVol * 30) },
        { k: 'ต่อเนื่อง', v: Math.round(sCont * 20) },
        { k: 'แป้ง', v: Math.round(sQual * 20) },
        { k: 'เครือข่าย', v: Math.round(sNet * 15) },
        { k: 'เติบโต', v: Math.round(sGrow * 10) },
        { k: 'ระยะทาง', v: Math.round(sDist * 5) },
      ],
    };
  });
  return out.sort((a, b) => b.score - a.score);
}

// ---- Master_Config ----
export type ConfigRow = { config_type: string | null; config_key: string | null; display_text: string | null; color_code: string | null; sort_order: number | null; active?: boolean | null };
export async function getConfig(): Promise<ConfigRow[]> {
  return q<ConfigRow[]>(supabase.from('config').select('config_type,config_key,display_text,color_code,sort_order,active').eq('active', true).order('sort_order'));
}
export const getConfigColors = getConfig; // alias เดิม
export async function saveConfigColor(config_type: string, config_key: string, color_code: string, display_text?: string, sort_order?: number): Promise<void> {
  const { error } = await supabase.from('config').upsert(
    { config_type, config_key, color_code, display_text: display_text ?? config_key, sort_order: sort_order ?? 0, active: true },
    { onConflict: 'config_type,config_key' }
  );
  if (error) throw new Error(error.message);
}
// บันทึกชุดตัวเลือกทั้งชุดของ type (รองรับ เพิ่ม/ลบ): ปิดของเก่าทั้งหมด แล้ว upsert ชุดใหม่
export async function saveConfigOptions(config_type: string, items: { key: string; color?: string }[]): Promise<void> {
  const off = await supabase.from('config').update({ active: false }).eq('config_type', config_type);
  if (off.error) throw new Error(off.error.message);
  if (!items.length) return;
  const rows = items.map((it, i) => ({ config_type, config_key: it.key, display_text: it.key, color_code: it.color ?? null, sort_order: i, active: true }));
  const { error } = await supabase.from('config').upsert(rows, { onConflict: 'config_type,config_key' });
  if (error) throw new Error(error.message);
}

// ---- Branches CRUD ----
export type Branch = { branch_id: string; branch_name: string | null; address: string | null; latitude: number | null; longitude: number | null; radius_km: number | null; active: boolean | null };
export async function getBranchesFull(): Promise<Branch[]> {
  return q<Branch[]>(supabase.from('branches').select('branch_id,branch_name,address,latitude,longitude,radius_km,active').order('branch_id'));
}
export async function saveBranch(input: { branch_id?: string; branch_name: string; address: string; latitude: string; longitude: string; radius_km: string }): Promise<void> {
  const row = {
    branch_name: input.branch_name.trim() || null, address: input.address.trim() || null,
    latitude: input.latitude ? Number(input.latitude) : null, longitude: input.longitude ? Number(input.longitude) : null,
    radius_km: nn(input.radius_km),
  };
  if (input.branch_id) {
    const { error } = await supabase.from('branches').update(row).eq('branch_id', input.branch_id);
    if (error) throw new Error(error.message);
  } else {
    const branch_id = await nextId('branches', 'branch_id', 'BR');
    const { error } = await supabase.from('branches').insert({ branch_id, ...row, active: true, created_date: new Date().toISOString() });
    if (error) throw new Error(error.message);
  }
}
export async function deleteBranch(branchId: string): Promise<void> {
  const { error } = await supabase.from('branches').delete().eq('branch_id', branchId);
  if (error) throw new Error(error.message);
}

// ---- Locations CRUD ----
export type Location = { province: string | null; district: string | null; subdistrict: string | null; zipcode: string | null };
export async function getLocations(): Promise<Location[]> {
  // ทั้งตารางมี 77 จังหวัด ~7,500 แถว (ข้อมูลอ้างอิงทั้งประเทศ) — เดิม limit 5000 ตัดข้อมูลจริงทิ้งไปเงียบๆ
  // ห้ามกรอง active: ในตารางจริงมีแค่ 313 แถว/3 จังหวัดที่ active=true (กาฬสินธุ์ มุกดาหาร สกลนคร)
  // อีก 7,185 แถวเป็น false มาตั้งแต่ตอน seed → dropdown เลยเหลือ 3 จังหวัด ขัดกับเจตนาที่เขียนไว้ว่า
  // "ไม่ตัดจังหวัดอื่นทิ้ง กันเผื่อขยายพื้นที่" และทำให้ปักหมุดนอก 3 จังหวัดนี้เลือกจังหวัดไม่ได้เลย
  return q<Location[]>(supabase.from('locations').select('province,district,subdistrict,zipcode').order('province').limit(10000));
}
// จังหวัดที่มีข้อมูลจริงอยู่แล้ว (เกษตรกร/แปลง/ลาน) — ใช้จัดลำดับ dropdown ให้จังหวัดที่ใช้บ่อยขึ้นก่อน ไม่ตัดจังหวัดอื่นทิ้ง
export async function getUsedProvinces(): Promise<string[]> {
  const [f, p, y] = await Promise.all([
    q<{ province: string | null }[]>(supabase.from('farmers').select('province').not('province', 'is', null)),
    q<{ province: string | null }[]>(supabase.from('plots').select('province').not('province', 'is', null)),
    q<{ province: string | null }[]>(supabase.from('yards').select('province').not('province', 'is', null)),
  ]);
  const set = new Set<string>();
  [...f, ...p, ...y].forEach((r) => { if (r.province) set.add(r.province); });
  return [...set].sort();
}
export async function addLocation(input: { province: string; district: string; subdistrict: string; zipcode: string }): Promise<void> {
  const { error } = await supabase.from('locations').insert({
    province: input.province.trim() || null, district: input.district.trim() || null,
    subdistrict: input.subdistrict.trim() || null, zipcode: input.zipcode.trim() || null, active: true,
  });
  if (error) throw new Error(error.message);
}

// ---- ผู้ใช้ + สิทธิ์ (users ผูก Supabase Auth) ----
export const APP_ROLES = ['Power Admin', 'Agri', 'Sourcing', 'Audit', 'Audit (SC)', 'Academic'] as const;
export type AppUser = { id: string; email: string | null; full_name: string | null; provider: string | null; requested_role: string | null; role: string | null; status: string | null; active: boolean | null; last_login: string | null };
export type MyProfile = { role: string | null; status: string | null; requested_role: string | null; active: boolean | null };

export async function getUsers(): Promise<AppUser[]> {
  // เฉพาะคนที่เคย login เว็บนี้จริง (มี last_login) — กัน user จากระบบอื่นที่แชร์ Auth เดียวกันมาโผล่
  return q<AppUser[]>(supabase.from('users').select('id,email,full_name,provider,requested_role,role,status,active,last_login').not('last_login', 'is', null).order('status').order('email'));
}
// อนุมัติ + ตั้ง role
export async function approveUser(id: string, role: string): Promise<void> {
  const { error } = await supabase.from('users').update({ role, status: 'approved', active: true, modified_date: new Date().toISOString() }).eq('id', id);
  if (error) throw new Error(error.message);
}
export async function setUserRole(id: string, role: string): Promise<void> {
  const { error } = await supabase.from('users').update({ role, modified_date: new Date().toISOString() }).eq('id', id);
  if (error) throw new Error(error.message);
}
export async function setUserActive(id: string, active: boolean): Promise<void> {
  const { error } = await supabase.from('users').update({ active, modified_date: new Date().toISOString() }).eq('id', id);
  if (error) throw new Error(error.message);
}
export async function rejectUser(id: string): Promise<void> {
  const { error } = await supabase.from('users').update({ status: 'rejected', active: false, modified_date: new Date().toISOString() }).eq('id', id);
  if (error) throw new Error(error.message);
}
// ลบบัญชี Supabase Auth จริง (ไม่ใช่แค่ profile) ผ่าน edge function — ต้อง Power Admin เท่านั้น (เช็คซ้ำฝั่ง server ในฟังก์ชัน)
export async function deleteUser(id: string): Promise<void> {
  const { data, error } = await supabase.functions.invoke('delete-auth-user', { body: { userId: id } });
  if (error) throw new Error(error.message);
  if (data?.error) throw new Error(data.error);
}
// user ขอ role เอง (RPC · ตั้ง requested_role ตัวเอง)
export async function requestRole(role: string): Promise<void> {
  const { error } = await supabase.rpc('request_role', { p_role: role });
  if (error) throw new Error(error.message);
}

// สมัคร KPI Dashboard เป็น VIEWER อัตโนมัติ (ยิงผ่าน Edge Function — secret อยู่ฝั่ง server)
// best-effort: ล้มไม่บล็อกการสมัคร PQS
// บัญชีที่ได้จากตรงนี้ยังไม่มีสิทธิ์เห็นข้อมูลผู้ขายรายไหนเลย (ตั้งใจ) — สิทธิ์จะถูกให้
// ตอนกดดูจริงผ่าน getKpiSellerLink() ตามผู้ขายที่เปิดดู ไม่ใช่ผูกไว้กับบัญชีถาวร
export async function registerKpiViewer(): Promise<void> {
  const { error } = await supabase.functions.invoke('register-kpi-viewer');
  if (error) throw new Error(error.message);
}

// ขอลิงก์เปิดหน้า "ข้อมูลผู้ขายรายนี้" ใน KPI Dashboard โดยไม่ต้องล็อกอินซ้ำ
//
// Edge Function อ่าน JWT ของคนที่ล็อกอินอยู่เอง (ไม่รับ email จาก body) เช็คว่าเป็นผู้ใช้
// PQS ที่ approved + active จริง แล้วเซ็นลิงก์อายุ 5 นาทีที่มีชื่อผู้ขายอยู่ข้างในลายเซ็น
// ฝั่ง KPI ตรวจลายเซ็นแล้วเปิด session ที่ถูก RLS จำกัดให้เห็นเฉพาะผู้ขายรายนั้น
//
// sellerName ต้องตรงกับ cassava_weighing.seller_name เป๊ะ รวมวงเล็บท้ายชื่อลาน
export async function getKpiSellerLink(sellerName: string): Promise<string> {
  const { data, error } = await supabase.functions.invoke('kpi-seller-link', {
    body: { seller_name: sellerName },
  });
  if (error) throw new Error(error.message);
  if (!data?.redirectUrl) throw new Error(data?.error || 'สร้างลิงก์เข้า KPI ไม่สำเร็จ');
  return data.redirectUrl as string;
}
// โปรไฟล์ตัวเอง (role/status/requested_role)
export async function getMyProfile(): Promise<MyProfile | null> {
  // ต้อง throw เมื่ออ่านไม่สำเร็จ ห้ามคืน null — null แปลว่า "ยังไม่มีโปรไฟล์" (คนใหม่)
  // ถ้ากลืน error แล้วคืน null คนที่อนุมัติแล้วจะถูกโยนไปหน้าเลือกสิทธิ์ตอนเน็ตสะดุด
  const { data: u, error } = await supabase.auth.getUser();
  if (error) throw new Error(error.message);
  const id = u.user?.id;
  if (!id) return null;
  const rows = await q<MyProfile[]>(supabase.from('users').select('role,status,requested_role,active').eq('id', id).limit(1));
  return rows[0] ?? null;
}
export async function getMyRole(): Promise<string | null> {
  return (await getMyProfile())?.role ?? null;
}
// สร้าง/อัปเดตโปรไฟล์ตัวเองตอน login (เผื่อ trigger ไม่ทำงาน/ผู้ใช้เก่า) — ไม่แตะ role/status
export async function ensureProfile(): Promise<void> {
  const { data } = await supabase.auth.getUser();
  const u = data.user;
  if (!u) return;
  const meta = (u.user_metadata ?? {}) as Record<string, unknown>;
  const app = (u.app_metadata ?? {}) as Record<string, unknown>;
  const row = {
    id: u.id, email: u.email ?? null,
    full_name: (meta.full_name as string) || (meta.name as string) || null,
    avatar_url: (meta.avatar_url as string) || null,
    provider: (app.provider as string) || 'unknown',
    last_login: new Date().toISOString(),
  };
  // supabase-js คืน { data, error } ไม่ throw เอง — ถ้าไม่เช็ค error ตรงนี้ การสร้างโปรไฟล์
  // ล้มเหลวจะเงียบสนิท (เคยเป็นแบบนั้นตอน RLS บล็อก 403 ผู้ใช้ใหม่ทุกคนสมัครไม่ได้โดยไม่มีใครเห็น)
  const { error: insErr } = await supabase.from('users').upsert(row, { onConflict: 'id', ignoreDuplicates: true });
  if (insErr) throw new Error(insErr.message);
  // อัปเดต last_login: RLS ให้เฉพาะ Power Admin เขียนตาราง users ได้ คนทั่วไปจะได้ 0 แถวโดยไม่ error
  // (ค่า last_login แรกถูกเซ็ตตอน insert ด้านบนแล้ว) — ล้มไม่บล็อกการเข้าใช้งาน
  await supabase.from('users').update({ last_login: row.last_login }).eq('id', u.id);
}

// นับเฉพาะแถว active (soft-delete: farmers=is_active, yards=active, cycles=hard-delete)
// แปลง (plots) ใช้ getGlobalStats().plots แทน เพื่อให้การ์ด+โดนัทมาจากแหล่งเดียว
// farmers นับที่ getGlobalStats (RPC) แล้ว → ที่นี่เหลือ yards+cycles กันนับ farmers ซ้ำ
export async function dashboardStats() {
  const [yards, cycles] = await Promise.all([
    count('yards', 'active'),
    count('cycles'),
  ]);
  return { yards, cycles };
}

// ================= ลาน: จับคู่ / รายละเอียด / timeline / targets / deliveries / ธงเตือน =================

async function whoami(): Promise<string> {
  const { data } = await supabase.auth.getUser();
  return data.user?.email ?? 'web';
}

// จับคู่ใบชั่งอัตโนมัติ: เติม yard_id จาก yard_name_match, farmer_id จาก seller_name (index ด้วย normName)
export async function autoMatchSlips(): Promise<{ yard: number; farmer: number; scanned: number }> {
  const [yards, farmers, slips] = await Promise.all([
    q<{ yard_id: string; yard_name: string | null }[]>(supabase.from('yards').select('yard_id,yard_name')),
    q<{ farmer_id: string; full_name: string | null }[]>(supabase.from('farmers').select('farmer_id,full_name')),
    q<{ slip_id: string; yard_id: string | null; farmer_id: string | null; yard_name_match: string | null; seller_name: string | null }[]>(
      supabase.from('weight_slips').select('slip_id,yard_id,farmer_id,yard_name_match,seller_name').limit(20000)
    ),
  ]);
  const yMap = new Map<string, string>();
  yards.forEach((y) => { const k = normName(y.yard_name); if (k) yMap.set(k, y.yard_id); });
  const fMap = new Map<string, string>();
  farmers.forEach((f) => { const k = normName(f.full_name); if (k) fMap.set(k, f.farmer_id); });
  const today = new Date().toISOString().slice(0, 10);
  const yUpd: Record<string, string>[] = [];
  const fUpd: Record<string, string>[] = [];
  slips.forEach((s) => {
    if (!s.yard_id) {
      const yid = yMap.get(normName(s.yard_name_match));
      if (yid) yUpd.push({ slip_id: s.slip_id, yard_id: yid, match_status: 'auto', matched_date: today });
    }
    if (!s.farmer_id) {
      const fid = fMap.get(normName(s.seller_name));
      if (fid) fUpd.push({ slip_id: s.slip_id, farmer_id: fid, match_status: 'auto', matched_date: today });
    }
  });
  for (const batch of [yUpd, fUpd]) {
    for (let i = 0; i < batch.length; i += 500) {
      const { error } = await supabase.from('weight_slips').upsert(batch.slice(i, i + 500), { onConflict: 'slip_id' });
      if (error) throw new Error(error.message);
    }
  }
  return { yard: yUpd.length, farmer: fUpd.length, scanned: slips.length };
}

// Levenshtein edit distance (ใช้เทียบชื่อพิมพ์เพี้ยนหลัง exact-match ปกติล้มเหลว)
function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = a[i - 1] === b[j - 1]
        ? prev[j - 1]
        : 1 + Math.min(prev[j - 1], prev[j], cur[j - 1]);
    }
    prev = cur;
  }
  return prev[b.length];
}
function similarity(a: string, b: string): number {
  const maxLen = Math.max(a.length, b.length);
  if (maxLen === 0) return 0;
  return 1 - levenshtein(a, b) / maxLen;
}

export type FuzzyCandidate = {
  kind: 'farmer' | 'yard';
  rawName: string; // ชื่อดิบจากใบชั่ง (seller_name / yard_name_match)
  slipCount: number;
  totalKg: number;
  candidateId: string;
  candidateName: string;
  score: number; // 0..1 ความคล้าย
};

// เสนอรายการจับคู่แบบพิมพ์เพี้ยน (fuzzy) สำหรับใบชั่งที่ exact-match (autoMatchSlips) จับคู่ไม่ได้ —
// ไม่เขียนอะไรลง DB เอง แค่คำนวณให้ดู ผู้ใช้ต้องกดยืนยันทีละรายการผ่าน confirmFuzzyMatch()
export async function getFuzzyMatchCandidates(minScore = 0.72): Promise<FuzzyCandidate[]> {
  const [yards, farmers, slips] = await Promise.all([
    q<{ yard_id: string; yard_name: string | null }[]>(supabase.from('yards').select('yard_id,yard_name')),
    q<{ farmer_id: string; full_name: string | null }[]>(supabase.from('farmers').select('farmer_id,full_name')),
    q<{ yard_id: string | null; farmer_id: string | null; yard_name_match: string | null; seller_name: string | null; net_kg: number | null }[]>(
      supabase.from('weight_slips').select('yard_id,farmer_id,yard_name_match,seller_name,net_kg').or('farmer_id.is.null,yard_id.is.null').limit(20000)
    ),
  ]);

  // เฉพาะชื่อที่ normName ตรงกันเป๊ะจะมีคน match แล้วจาก autoMatchSlips — ที่ยัง unmatched คือพิมพ์เพี้ยนจริง
  const farmerGroups = new Map<string, { slipCount: number; totalKg: number }>();
  const yardGroups = new Map<string, { slipCount: number; totalKg: number }>();
  slips.forEach((s) => {
    const kg = Number(s.net_kg) || 0;
    if (!s.farmer_id) {
      const raw = (s.seller_name ?? '').trim();
      if (raw) {
        const g = farmerGroups.get(raw) ?? { slipCount: 0, totalKg: 0 };
        g.slipCount++; g.totalKg += kg;
        farmerGroups.set(raw, g);
      }
    }
    if (!s.yard_id) {
      const raw = (s.yard_name_match ?? '').trim();
      if (raw) {
        const g = yardGroups.get(raw) ?? { slipCount: 0, totalKg: 0 };
        g.slipCount++; g.totalKg += kg;
        yardGroups.set(raw, g);
      }
    }
  });

  type Best = { id: string; name: string; score: number };
  function bestMatch<T>(rawN: string, items: T[], toName: (t: T) => string | null, toId: (t: T) => string): Best | null {
    return items.reduce<Best | null>((acc, item) => {
      const score = similarity(rawN, normName(toName(item)));
      if (score < minScore) return acc;
      if (acc && score <= acc.score) return acc;
      return { id: toId(item), name: toName(item) ?? toId(item), score };
    }, null);
  }

  const out: FuzzyCandidate[] = [];
  farmerGroups.forEach((g, raw) => {
    const best = bestMatch(normName(raw), farmers, (f) => f.full_name, (f) => f.farmer_id);
    if (best) out.push({ kind: 'farmer', rawName: raw, ...g, candidateId: best.id, candidateName: best.name, score: best.score });
  });
  yardGroups.forEach((g, raw) => {
    const best = bestMatch(normName(raw), yards, (y) => y.yard_name, (y) => y.yard_id);
    if (best) out.push({ kind: 'yard', rawName: raw, ...g, candidateId: best.id, candidateName: best.name, score: best.score });
  });

  return out.sort((a, b) => b.score - a.score);
}

// ยืนยัน fuzzy match ทีละรายการ (ผู้ใช้กดเอง) — ผูกทุกใบชั่งที่มีชื่อดิบ (rawName) เดียวกันและยัง unmatched
export async function confirmFuzzyMatch(kind: 'farmer' | 'yard', rawName: string, candidateId: string): Promise<number> {
  const today = new Date().toISOString().slice(0, 10);
  const col = kind === 'farmer' ? 'seller_name' : 'yard_name_match';
  const idCol = kind === 'farmer' ? 'farmer_id' : 'yard_id';
  const { data, error } = await supabase
    .from('weight_slips')
    .update({ [idCol]: candidateId, match_status: 'fuzzy-confirmed', matched_date: today })
    .is(idCol, null)
    .eq(col, rawName)
    .select('slip_id');
  if (error) throw new Error(error.message);
  return data?.length ?? 0;
}

// ---- Preview การจับคู่ sys022_prd.cassava_weighing (seller_name) ↔ sys011.farmers ----
// อ่านอย่างเดียว ไม่เขียนที่ไหนเลย (ไม่แตะ sys022_prd, ยังไม่มีที่เก็บผลจับคู่ฝั่ง sys011)
// ตัดวงเล็บ "(ล.xxx)" ท้ายชื่อออกก่อนเทียบ — ส่วนนั้นคือชื่อเล่นลาน ไม่ใช่ส่วนของชื่อคน
const YARD_SUFFIX_RE = /\s*\(\s*(ล\.[^)]*)\)\s*$/;
export type CassavaMatchCandidate = {
  sellerName: string;
  yardNickname: string | null; // ส่วน "(ล.xxx)" ที่ตัดออกมา ถ้ามี
  plants: string[];
  slipCount: number;
  tons: number;
  matchKind: 'saved' | 'exact' | 'fuzzy' | 'none';
  candidateFarmerId: string | null;
  candidateFarmerName: string | null;
  score: number;
};
// ---- เก็บผลจับคู่ seller_name (sys022) ↔ farmer (sys011.cassava_seller_map) ----
export type CassavaSellerMap = { seller_name: string; farmer_id: string | null; match_kind: string | null; score: number | null };
export async function getCassavaSellerMap(): Promise<CassavaSellerMap[]> {
  return q<CassavaSellerMap[]>(supabase.from('cassava_seller_map').select('seller_name,farmer_id,match_kind,score'));
}
export async function saveCassavaSellerMap(sellerName: string, farmerId: string, matchKind: string, score = 1): Promise<void> {
  const { error } = await supabase.from('cassava_seller_map').upsert({
    seller_name: sellerName, farmer_id: farmerId, match_kind: matchKind, score,
    matched_by: await whoami(), matched_date: new Date().toISOString().slice(0, 10),
  }, { onConflict: 'seller_name' });
  if (error) throw new Error(error.message);
}

// ยืนยันจับคู่หลายรายการพร้อมกัน (ใช้กับปุ่ม "ยืนยันชื่อตรงทั้งหมด")
export async function saveCassavaSellerMapBulk(items: { sellerName: string; farmerId: string; matchKind: string; score: number }[]): Promise<number> {
  if (items.length === 0) return 0;
  const by = await whoami();
  const date = new Date().toISOString().slice(0, 10);
  const rows = items.map((it) => ({ seller_name: it.sellerName, farmer_id: it.farmerId, match_kind: it.matchKind, score: it.score, matched_by: by, matched_date: date }));
  for (let i = 0; i < rows.length; i += 500) {
    const { error } = await supabase.from('cassava_seller_map').upsert(rows.slice(i, i + 500), { onConflict: 'seller_name' });
    if (error) throw new Error(error.message);
  }
  return rows.length;
}
export async function deleteCassavaSellerMap(sellerName: string): Promise<void> {
  const { error } = await supabase.from('cassava_seller_map').delete().eq('seller_name', sellerName);
  if (error) throw new Error(error.message);
}

// ---- จับคู่ seller ที่เป็น "ลาน" (มี "(ล.xxx)") ↔ yards (sys011.cassava_yard_map) ----
export type CassavaYardMap = { seller_name: string; yard_id: string | null; match_kind: string | null; score: number | null };
export async function getCassavaYardMap(): Promise<CassavaYardMap[]> {
  return q<CassavaYardMap[]>(supabase.from('cassava_yard_map').select('seller_name,yard_id,match_kind,score'));
}
export async function saveCassavaYardMap(sellerName: string, yardId: string, matchKind: string, score = 1): Promise<void> {
  const { error } = await supabase.from('cassava_yard_map').upsert({
    seller_name: sellerName, yard_id: yardId, match_kind: matchKind, score,
    matched_by: await whoami(), matched_date: new Date().toISOString().slice(0, 10),
  }, { onConflict: 'seller_name' });
  if (error) throw new Error(error.message);
}
export async function deleteCassavaYardMap(sellerName: string): Promise<void> {
  const { error } = await supabase.from('cassava_yard_map').delete().eq('seller_name', sellerName);
  if (error) throw new Error(error.message);
}

// ใบชั่ง sys022 เฉพาะ "ลาน" (seller มี "(ล.)") · กรองจังหวัดจากลานที่จับคู่ไว้ (cassava_yard_map → yards.province)
export type LanSlipRow = { slip_date: string | null; seller_name: string | null; net_kg: number | null; starch_pct: number | null };
// ---- Ranking: เกษตรกร / ลาน / จังหวัด (ผลผลิตจาก sys022 · ผ่าน map) ----
export type RankRow = { key: string; name: string; sub: string; tons: number; slips: number; areaRai?: number; tonsPerRai?: number };
export async function getRankings(year?: number): Promise<{ farmers: RankRow[]; yards: RankRow[]; provinces: RankRow[]; yield: RankRow[] }> {
  // ทางเร็ว: RPC นับที่ DB (อ่านจาก matview mv_cassava_norm) → คืน top N ไม่ดึง 40k แถว
  try {
    const [rrows, plots] = await Promise.all([
      allRows<{ kind: string; key: string; name: string | null; sub: string | null; tons: number; slips: number }>(
        () => supabase.rpc('get_cassava_rankings', { p_year: year ?? null }), ['kind', 'key', 'name', 'sub']
      ),
      q<{ farmer_id: string | null; area_rai: number | null; is_active: boolean | null }[]>(supabase.from('plots').select('farmer_id,area_rai,is_active')),
    ]);
    if (!Array.isArray(rrows)) throw new Error('rpc-shape');
    const areaByFarmer = new Map<string, number>();
    plots.forEach((p) => { if (p.farmer_id && p.is_active !== false) areaByFarmer.set(p.farmer_id, (areaByFarmer.get(p.farmer_id) ?? 0) + (Number(p.area_rai) || 0)); });
    const pick = (kind: string): RankRow[] => rrows.filter((r) => r.kind === kind)
      .map((r) => ({ key: r.key, name: r.name ?? r.key, sub: r.sub ?? '', tons: Number(r.tons) || 0, slips: Number(r.slips) || 0 }))
      .sort((a, b) => b.tons - a.tons);
    const rankedFarmers = pick('farmer');
    const yieldRows: RankRow[] = rankedFarmers
      .map((r) => { const area = areaByFarmer.get(r.key) ?? 0; return { ...r, areaRai: area, tonsPerRai: area >= 1 ? r.tons / area : 0 }; })
      .filter((r) => (r.areaRai ?? 0) >= 1 && (r.tonsPerRai ?? 0) > 0)
      .sort((a, b) => (b.tonsPerRai ?? 0) - (a.tonsPerRai ?? 0));
    return { farmers: rankedFarmers, yards: pick('yard'), provinces: pick('province'), yield: yieldRows };
  } catch { /* RPC/matview ยังไม่มี → fallback client เดิม */ }

  const [rows, sellerMap, yardMap, farmers, yards, plots] = await Promise.all([
    getCassavaWeighing({ limit: 200000 }), // ชุดเต็ม (cached)
    getCassavaSellerMap().catch(() => [] as CassavaSellerMap[]),
    getCassavaYardMap().catch(() => [] as CassavaYardMap[]),
    q<{ farmer_id: string; full_name: string | null; province: string | null }[]>(supabase.from('farmers').select('farmer_id,full_name,province')),
    q<{ yard_id: string; yard_name: string | null; province: string | null }[]>(supabase.from('yards').select('yard_id,yard_name,province')),
    q<{ farmer_id: string | null; area_rai: number | null; is_active: boolean | null }[]>(supabase.from('plots').select('farmer_id,area_rai,is_active')),
  ]);
  // พื้นที่รวมต่อเกษตรกร (แปลง active)
  const areaByFarmer = new Map<string, number>();
  plots.forEach((p) => { if (p.farmer_id && p.is_active !== false) areaByFarmer.set(p.farmer_id, (areaByFarmer.get(p.farmer_id) ?? 0) + (Number(p.area_rai) || 0)); });
  const fById = new Map(farmers.map((f) => [f.farmer_id, f]));
  const yById = new Map(yards.map((y) => [y.yard_id, y]));
  const s2f = new Map(sellerMap.filter((m) => m.farmer_id).map((m) => [m.seller_name, m.farmer_id!]));
  const s2y = new Map(yardMap.filter((m) => m.yard_id).map((m) => [m.seller_name, m.yard_id!]));

  const farmerAcc = new Map<string, RankRow>();
  const yardAcc = new Map<string, RankRow>();
  const provAcc = new Map<string, RankRow>();
  const add = (m: Map<string, RankRow>, key: string, name: string, sub: string, tons: number) => {
    const r = m.get(key) ?? { key, name, sub, tons: 0, slips: 0 };
    r.tons += tons; r.slips += 1; m.set(key, r);
  };
  rows.forEach((r) => {
    const y4 = String(r.weigh_date ?? '').slice(0, 4);
    if (year && y4 !== String(year)) return;
    const seller = (r.seller_name ?? '').trim();
    const tons = (Number(r.net_weight_kg) || 0) / 1000;
    const fid = s2f.get(seller);
    if (fid) { const f = fById.get(fid); add(farmerAcc, fid, f?.full_name ?? fid, f?.province ?? '', tons); if (f?.province) add(provAcc, f.province, f.province, 'เกษตรกร', tons); }
    const yid = s2y.get(seller);
    if (yid) { const yy = yById.get(yid); add(yardAcc, yid, yy?.yard_name ?? yid, yy?.province ?? '', tons); if (yy?.province) add(provAcc, yy.province, yy.province, 'ลาน', tons); }
  });
  const sort = (m: Map<string, RankRow>) => [...m.values()].sort((a, b) => b.tons - a.tons);
  // ผลผลิต/ไร่: เกษตรกรที่มีพื้นที่ ≥ 1 ไร่ (กัน outlier พื้นที่จิ๋ว) เรียงตามตัน/ไร่
  const yieldRows: RankRow[] = [...farmerAcc.values()]
    .map((r) => { const area = areaByFarmer.get(r.key) ?? 0; return { ...r, areaRai: area, tonsPerRai: area >= 1 ? r.tons / area : 0 }; })
    .filter((r) => (r.areaRai ?? 0) >= 1 && (r.tonsPerRai ?? 0) > 0)
    .sort((a, b) => (b.tonsPerRai ?? 0) - (a.tonsPerRai ?? 0));
  return { farmers: sort(farmerAcc), yards: sort(yardAcc), provinces: sort(provAcc), yield: yieldRows };
}

export async function getCassavaLanSlips(year?: number, province = ''): Promise<LanSlipRow[]> {
  const y = year ?? new Date().getFullYear();
  // 1) ทางเร็ว: RPC aggregate ฝั่ง server (กรอง "(ล.)" + ปี + จังหวัด) → 1 call
  try {
    const rows = await allRows<{ weigh_date: string | null; seller_name: string | null; net_weight_kg: number | null; starch_pct_avg: number | null }>(
      () => supabase.rpc('get_cassava_lan_slips', { p_year: y, p_province: province || null }), ['weigh_date', 'seller_name', 'net_weight_kg', 'starch_pct_avg']
    );
    return rows.map((r) => ({ slip_date: r.weigh_date, seller_name: r.seller_name, net_kg: r.net_weight_kg, starch_pct: r.starch_pct_avg }));
  } catch {
    // 2) fallback (RPC ยังไม่ได้สร้าง): ดึงรายเดือน 12 ครั้ง + กรอง client
    const [perMonth, yardMap, yards] = await Promise.all([
      Promise.all(Array.from({ length: 12 }, (_, i) => getCassavaWeighing({ year: y, month: i + 1, limit: 20000 }))),
      getCassavaYardMap().catch(() => [] as CassavaYardMap[]),
      getYardsFull(),
    ]);
    const rows = perMonth.flat();
    const provById = new Map(yards.map((yd) => [yd.yard_id, yd.province ?? null]));
    const sellerProv = new Map<string, string | null>();
    yardMap.forEach((m) => { if (m.seller_name && m.yard_id) sellerProv.set(m.seller_name, provById.get(m.yard_id) ?? null); });
    return rows
      .filter((r) => YARD_SUFFIX_RE.test((r.seller_name ?? '').trim()))
      .filter((r) => !province || sellerProv.get((r.seller_name ?? '').trim()) === province)
      .map((r) => ({ slip_date: r.weigh_date, seller_name: r.seller_name, net_kg: r.net_weight_kg, starch_pct: r.starch_pct_avg }));
  }
}
// aggregate ใบชั่งลาน ต่อ เดือน×ผู้ขาย — นับที่ DB แล้วส่งกลับ ~436 แถว/ปี แทนแถวดิบ ~8,130 แถว/ปี
// (ลด payload ~19 เท่า + ไม่ต้อง reduce ที่ browser) · หน้าลานใช้แค่ยอดรวมรายเดือน/ผู้ขายอยู่แล้ว
export type LanMonthly = { month: string; seller_name: string | null; tons: number; slips: number; starch_sum: number; starch_n: number };
export async function getCassavaLanMonthly(year?: number, province = ''): Promise<LanMonthly[]> {
  const y = year ?? new Date().getFullYear();
  const data = await allRows<LanMonthly>(() => supabase.rpc('get_cassava_lan_monthly', { p_year: y, p_province: province || null }), ['month', 'seller_name']).catch(() => null);
  if (data) return data;
  // fallback: RPC ยังไม่มี → แถวดิบ (โดน cap เหมือนเดิม) รวมฝั่ง client ให้ shape เดียวกัน
  const raw = await getCassavaLanSlips(y, province);
  const m = new Map<string, LanMonthly>();
  raw.forEach((s) => {
    const mo = String(s.slip_date ?? '').slice(0, 7);
    if (!mo) return;
    const name = (s.seller_name ?? '').trim();
    const k = `${mo}|${name}`;
    const o = m.get(k) ?? { month: mo, seller_name: name, tons: 0, slips: 0, starch_sum: 0, starch_n: 0 };
    o.tons += (Number(s.net_kg) || 0) / 1000;
    o.slips++;
    const sp = Number(s.starch_pct) || 0;
    if (sp > 0) { o.starch_sum += sp; o.starch_n++; }
    m.set(k, o);
  });
  return [...m.values()];
}

// v2: แยกสาขา/นิติบุคคล/ประเภทมัน + ยอดเงิน (คุณตั้ม 27 พ.ย. 69) · RPC ยังไม่มี (เช่น sys011_edu) → ใช้ v1 แล้วเติมช่องว่าง
export type LanMonthly2 = LanMonthly & { plant: string; legal_entity: string; product_type: string; amount_thb: number };
export async function getCassavaLanMonthly2(year?: number, province = ''): Promise<LanMonthly2[]> {
  const y = year ?? new Date().getFullYear();
  const data = await allRows<LanMonthly2>(() => supabase.rpc('get_cassava_lan_monthly2', { p_year: y, p_province: province || null }),
    ['month', 'seller_name', 'plant', 'legal_entity', 'product_type']).catch(() => null);
  if (data) {
    return data.map((r) => ({
      ...r, tons: Number(r.tons) || 0, slips: Number(r.slips) || 0, starch_sum: Number(r.starch_sum) || 0,
      starch_n: Number(r.starch_n) || 0, amount_thb: Number(r.amount_thb) || 0,
    }));
  }
  const v1 = await getCassavaLanMonthly(y, province);
  return v1.map((r) => ({ ...r, plant: '', legal_entity: '', product_type: '', amount_thb: 0 }));
}

// หน้า "ที่มาหัวมัน" (คุณตั้ม 4/7 ธ.ค. 69) — แถวรวมแล้ว ไม่มีชื่อผู้ขาย · Audit (SC)/ไม่มีสิทธิ์ ได้ 0 แถว
// src: 1 = ลานปักหมุดแล้ว (ถึงตำบล) · 2 = มีชื่อลาน (ล.…) แต่ยังไม่ปักหมุด · 3 = ผู้ขายรายย่อย (2,3 = อำเภอจากที่อยู่ผู้ขาย D365)
export type OriginBranch = {
  yard_id: string; yard_name: string; subdistrict: string | null; district: string | null; province: string | null;
  network_type: string | null; lat: number | null; lng: number | null;
};
export type CassavaOriginRow = {
  src: 1 | 2 | 3; plant: string; province: string; district: string; subdistrict: string | null;
  yard_group: string | null; yard_id: string | null; yard_name: string | null; lan_name: string | null;
  tons: number; slips: number; sellers: number; last_date: string | null; branches: OriginBranch[] | null;
};
export async function getCassavaOrigin(year: number, month: number | null, plant: string, kind = ''): Promise<CassavaOriginRow[]> {
  // ดึงทีละ 1,000 แถว (เพดาน API) · เรียงคีย์กลุ่มครบทุกคอลัมน์ → แบ่งหน้าไม่ซ้ำ/ไม่ตก
  const out: CassavaOriginRow[] = [];
  for (let from = 0; ; from += 1000) {
    const rows = await q<CassavaOriginRow[]>(
      supabase.rpc('get_cassava_origin', { p_year: year, p_month: month, p_plant: plant || null, p_kind: kind || null })
        .order('src').order('plant').order('province').order('district').order('subdistrict')
        .order('yard_group').order('yard_id').order('lan_name')
        .range(from, from + 999)
    );
    out.push(...rows);
    if (rows.length < 1000) break;
  }
  return out.map((r) => ({ ...r, src: Number(r.src) as 1 | 2 | 3, tons: Number(r.tons) || 0, slips: Number(r.slips) || 0, sellers: Number(r.sellers) || 0 }));
}

// รายชื่อจังหวัดของลาน (สำหรับ dropdown)
export async function getYardProvinces(): Promise<string[]> {
  const yards = await getYardsFull();
  return [...new Set(yards.map((y) => y.province).filter((p): p is string => !!p))].sort();
}

export type CassavaYardCandidate = {
  sellerName: string; lanName: string; ownerName: string;
  plants: string[]; slipCount: number; tons: number;
  matchKind: 'saved' | 'exact' | 'fuzzy' | 'none';
  candidateYardId: string | null; candidateYardName: string | null; score: number;
};
// preview: เฉพาะ seller ที่มี "(ล.xxx)" → เทียบชื่อลานในวงเล็บกับ yards.yard_name
export async function getCassavaWeighingYardMatchPreview(minScore = 0.7): Promise<CassavaYardCandidate[]> {
  const [rows, yards, saved] = await Promise.all([
    getCassavaWeighing({ limit: 20000 }),
    q<{ yard_id: string; yard_name: string | null }[]>(supabase.from('yards').select('yard_id,yard_name')),
    getCassavaYardMap().catch(() => [] as CassavaYardMap[]),
  ]);
  const savedMap = new Map(saved.filter((s) => s.yard_id).map((s) => [s.seller_name, s]));
  const yName = new Map(yards.map((y) => [y.yard_id, y.yard_name ?? y.yard_id]));
  const yExact = new Map<string, { id: string; name: string }>();
  yards.forEach((y) => { const k = normName(y.yard_name); if (k) yExact.set(k, { id: y.yard_id, name: y.yard_name ?? y.yard_id }); });

  const groups = new Map<string, { plants: Set<string>; slipCount: number; tons: number }>();
  rows.forEach((r) => {
    const raw = (r.seller_name ?? '').trim();
    if (!raw || !YARD_SUFFIX_RE.test(raw)) return; // เฉพาะที่เป็นลาน
    const g = groups.get(raw) ?? { plants: new Set<string>(), slipCount: 0, tons: 0 };
    if (r.plant) g.plants.add(r.plant);
    g.slipCount++; g.tons += (Number(r.net_weight_kg) || 0) / 1000;
    groups.set(raw, g);
  });

  const out: CassavaYardCandidate[] = [];
  groups.forEach((g, sellerName) => {
    const m = sellerName.match(YARD_SUFFIX_RE);
    const lanName = m ? m[1].replace(/^ล\.\s*/, '').trim() : ''; // ตัด "ล." นำหน้า
    const ownerName = sellerName.replace(YARD_SUFFIX_RE, '').trim();
    const lanKey = normName(lanName);

    let matchKind: 'saved' | 'exact' | 'fuzzy' | 'none' = 'none';
    let candidateYardId: string | null = null, candidateYardName: string | null = null, score = 0;
    const savedRow = savedMap.get(sellerName);
    if (savedRow?.yard_id) {
      matchKind = 'saved'; candidateYardId = savedRow.yard_id;
      candidateYardName = yName.get(savedRow.yard_id) ?? savedRow.yard_id; score = Number(savedRow.score) || 1;
    } else {
      const exact = yExact.get(lanKey);
      if (exact) { matchKind = 'exact'; candidateYardId = exact.id; candidateYardName = exact.name; score = 1; }
      else {
        const best = yards.reduce<{ id: string; name: string; score: number } | null>((acc, y) => {
          const s = similarity(lanKey, normName(y.yard_name));
          if (s < minScore) return acc;
          if (acc && s <= acc.score) return acc;
          return { id: y.yard_id, name: y.yard_name ?? y.yard_id, score: s };
        }, null);
        if (best) { matchKind = 'fuzzy'; candidateYardId = best.id; candidateYardName = best.name; score = best.score; }
      }
    }
    out.push({ sellerName, lanName, ownerName, plants: [...g.plants].sort(), slipCount: g.slipCount, tons: g.tons, matchKind, candidateYardId, candidateYardName, score });
  });
  return out.sort((a, b) => b.tons - a.tons);
}

export async function getCassavaWeighingMatchPreview(minScore = 0.72): Promise<CassavaMatchCandidate[]> {
  const [rows, farmers, saved] = await Promise.all([
    getCassavaWeighing({ limit: 20000 }),
    q<{ farmer_id: string; full_name: string | null }[]>(supabase.from('farmers').select('farmer_id,full_name')),
    getCassavaSellerMap().catch(() => [] as CassavaSellerMap[]),
  ]);
  const savedMap = new Map(saved.filter((s) => s.farmer_id).map((s) => [s.seller_name, s]));
  const fName = new Map(farmers.map((f) => [f.farmer_id, f.full_name ?? f.farmer_id]));

  const groups = new Map<string, { plants: Set<string>; slipCount: number; tons: number }>();
  rows.forEach((r) => {
    const raw = (r.seller_name ?? '').trim();
    if (!raw || YARD_SUFFIX_RE.test(raw)) return; // มี "(ล.)" = ลาน → ไปจับที่ "จับคู่ลาน" ไม่ใช่เกษตรกร
    const g = groups.get(raw) ?? { plants: new Set<string>(), slipCount: 0, tons: 0 };
    if (r.plant) g.plants.add(r.plant);
    g.slipCount++;
    g.tons += (Number(r.net_weight_kg) || 0) / 1000;
    groups.set(raw, g);
  });

  const fExactMap = new Map<string, { id: string; name: string }>();
  farmers.forEach((f) => { const k = normName(f.full_name); if (k) fExactMap.set(k, { id: f.farmer_id, name: f.full_name ?? f.farmer_id }); });

  const out: CassavaMatchCandidate[] = [];
  groups.forEach((g, sellerName) => {
    const m = sellerName.match(YARD_SUFFIX_RE);
    const yardNickname = m ? m[1] : null;
    const cleanName = yardNickname ? sellerName.replace(YARD_SUFFIX_RE, '').trim() : sellerName;
    const cleanKey = normName(cleanName);

    const exact = fExactMap.get(cleanKey);
    let matchKind: 'saved' | 'exact' | 'fuzzy' | 'none' = 'none';
    let candidateFarmerId: string | null = null, candidateFarmerName: string | null = null, score = 0;
    const savedRow = savedMap.get(sellerName);
    if (savedRow?.farmer_id) {
      // จับคู่ที่ยืนยันไว้แล้ว (คนตั้ง) — ถือเป็นทางการ
      matchKind = 'saved'; candidateFarmerId = savedRow.farmer_id;
      candidateFarmerName = fName.get(savedRow.farmer_id) ?? savedRow.farmer_id; score = Number(savedRow.score) || 1;
    } else if (exact) {
      matchKind = 'exact'; candidateFarmerId = exact.id; candidateFarmerName = exact.name; score = 1;
    } else {
      const best = farmers.reduce<{ id: string; name: string; score: number } | null>((acc, f) => {
        const s = similarity(cleanKey, normName(f.full_name));
        if (s < minScore) return acc;
        if (acc && s <= acc.score) return acc;
        return { id: f.farmer_id, name: f.full_name ?? f.farmer_id, score: s };
      }, null);
      if (best) { matchKind = 'fuzzy'; candidateFarmerId = best.id; candidateFarmerName = best.name; score = best.score; }
    }

    out.push({
      sellerName, yardNickname, plants: [...g.plants].sort(),
      slipCount: g.slipCount, tons: g.tons,
      matchKind, candidateFarmerId, candidateFarmerName, score,
    });
  });

  return out.sort((a, b) => b.tons - a.tons);
}

// จับคู่แปลงอัตโนมัติ: เกษตรกรที่มีแปลง "แปลงเดียว" → ผูก plot_id ให้เลย (ที่เหลือกำกวมทำมือ)
export async function autoMatchSlipPlots(): Promise<{ matched: number; ambiguous: number; noPlot: number }> {
  const [slips, plots] = await Promise.all([
    q<{ slip_id: string; farmer_id: string | null }[]>(
      supabase.from('weight_slips').select('slip_id,farmer_id').not('farmer_id', 'is', null).is('plot_id', null).limit(20000)
    ),
    q<{ plot_id: string; farmer_id: string | null; plot_name: string | null; is_active: boolean | null }[]>(
      supabase.from('plots').select('plot_id,farmer_id,plot_name,is_active')
    ),
  ]);
  const byFarmer = new Map<string, { plot_id: string; name: string | null }[]>();
  plots.forEach((p) => {
    if (!p.farmer_id || p.is_active === false) return;
    const a = byFarmer.get(p.farmer_id) ?? [];
    a.push({ plot_id: p.plot_id, name: p.plot_name });
    byFarmer.set(p.farmer_id, a);
  });
  const today = new Date().toISOString().slice(0, 10);
  const upd: Record<string, string>[] = [];
  let ambiguous = 0, noPlot = 0;
  slips.forEach((s) => {
    const list = byFarmer.get(s.farmer_id!) ?? [];
    if (list.length === 1) upd.push({ slip_id: s.slip_id, plot_id: list[0].plot_id, plot_name_match: list[0].name ?? '', matched_by: 'auto-single', matched_date: today });
    else if (list.length === 0) noPlot++;
    else ambiguous++;
  });
  for (let i = 0; i < upd.length; i += 500) {
    const { error } = await supabase.from('weight_slips').upsert(upd.slice(i, i + 500), { onConflict: 'slip_id' });
    if (error) throw new Error(error.message);
  }
  return { matched: upd.length, ambiguous, noPlot };
}

// ใบชั่งที่มีเกษตรกรแล้วแต่ยังไม่รู้แปลง (ทำมือ) + แปลงของเกษตรกรแต่ละคนให้เลือก
export type UnmatchedPlotSlip = { slip_id: string; slip_date: string | null; slip_no: string | null; net_kg: number | null; farmer_id: string | null; seller_name: string | null };
export async function getUnmatchedPlotSlips(): Promise<{ slips: (UnmatchedPlotSlip & { farmer_name: string })[]; plotsByFarmer: Record<string, { plot_id: string; name: string }[]> }> {
  const slips = await q<UnmatchedPlotSlip[]>(
    supabase.from('weight_slips').select('slip_id,slip_date,slip_no,net_kg,farmer_id,seller_name').not('farmer_id', 'is', null).is('plot_id', null).order('slip_date', { ascending: false }).limit(2000)
  );
  const fids = [...new Set(slips.map((s) => s.farmer_id).filter(Boolean) as string[])];
  const [farmers, plots] = await Promise.all([
    fids.length ? q<{ farmer_id: string; full_name: string | null }[]>(supabase.from('farmers').select('farmer_id,full_name').in('farmer_id', fids)) : Promise.resolve([]),
    fids.length ? q<{ plot_id: string; farmer_id: string | null; plot_name: string | null; is_active: boolean | null }[]>(supabase.from('plots').select('plot_id,farmer_id,plot_name,is_active').in('farmer_id', fids)) : Promise.resolve([]),
  ]);
  const fn = new Map(farmers.map((f) => [f.farmer_id, f.full_name ?? f.farmer_id]));
  const plotsByFarmer: Record<string, { plot_id: string; name: string }[]> = {};
  plots.forEach((p) => {
    if (!p.farmer_id || p.is_active === false) return;
    (plotsByFarmer[p.farmer_id] ??= []).push({ plot_id: p.plot_id, name: p.plot_name ?? p.plot_id });
  });
  return { slips: slips.map((s) => ({ ...s, farmer_name: (s.farmer_id && fn.get(s.farmer_id)) || s.seller_name || '(ไม่ระบุ)' })), plotsByFarmer };
}

export async function assignSlipPlot(slipId: string, plotId: string, plotName: string): Promise<void> {
  const { error } = await supabase.from('weight_slips').update({
    plot_id: plotId, plot_name_match: plotName, matched_by: 'manual', matched_date: new Date().toISOString().slice(0, 10),
  }).eq('slip_id', slipId);
  if (error) throw new Error(error.message);
}

// ใบชั่งของลานหนึ่ง — อ่านข้อมูล D365 (sys022_prd.cassava_weighing ซิงก์ทุก 30 นาที) ผ่าน RPC get_yard_cassava_slips
// ลาน↔ผู้ขาย: cassava_yard_map (ผูกไว้) + ชื่อลานตรงกับป้าย "(ล.xxx)" · ไม่อ่าน weight_slips (Excel ค้าง เม.ย. 69) แล้ว
export async function getSlipsByYard(yardId: string, _yardName?: string | null): Promise<Slip[]> {
  return allRows<Slip>(() => supabase.rpc('get_yard_cassava_slips', { p_yard_id: yardId }), ['slip_date', 'slip_id']);
}

// ใบชั่งของลานแบบละเอียด (แท็บใบชั่งแบบ KPI) — RPC get_yard_slips_detail · Audit (SC) ได้ []
export type YardSlip = {
  slip_id: string; slip_date: string | null; plant: string | null; seller_name: string | null; vehicle_plate: string | null;
  product_type: string | null; product_code: string | null; product_name: string | null;
  gross_kg: number | null; tare_kg: number | null; product_kg: number | null; deduct_kg: number | null; soil_kg: number | null; net_kg: number | null;
  starch_pct: number | null; price_per_kg: number | null; amount: number | null; time_in: string | null; time_out: string | null;
};
export async function getYardSlipsDetail(yardId: string): Promise<YardSlip[]> {
  // ดึงทีละ 1,000 แถว (เพดาน API) — เดิมดึงครั้งเดียว ลานที่มีเกิน 1,000 ใบจึงขาด (คุณตั้ม 12 ธ.ค. 69)
  const out: YardSlip[] = [];
  for (let from = 0; ; from += 1000) {
    const rows = await q<YardSlip[]>(
      supabase.rpc('get_yard_slips_detail', { p_yard_id: yardId })
        .order('slip_date', { ascending: false, nullsFirst: false }).order('slip_id', { ascending: false })
        .range(from, from + 999)
    );
    out.push(...rows);
    if (rows.length < 1000) break;
  }
  return out;
}

// สถานะดึงใบชั่งจาก D365 (ตัวดึงอัตโนมัติทุก 30 นาที) — เวลาดึงสำเร็จล่าสุด + วันที่ชั่งล่าสุดในระบบ
export type D365SyncStatus = { last_sync: string | null; last_status: string | null; last_weigh_date: string | null };
export async function getD365SyncStatus(): Promise<D365SyncStatus | null> {
  const rows = await q<D365SyncStatus[]>(supabase.rpc('get_d365_sync_status'));
  return rows[0] ?? null;
}

export type YardHistory = {
  history_id: string; yard_id: string; change_date: string | null; change_type: string | null;
  old_status: string | null; new_status: string | null; close_reason: string | null; description: string | null;
};
export async function getYardHistory(yardId: string): Promise<YardHistory[]> {
  return q<YardHistory[]>(supabase.from('yard_history').select('history_id,yard_id,change_date,change_type,old_status,new_status,close_reason,description').eq('yard_id', yardId).order('change_date', { ascending: false }));
}
export async function addYardHistory(input: { yard_id: string; change_type: string; new_status: string; close_reason: string; description: string }): Promise<void> {
  const history_id = await nextId('yard_history', 'history_id', 'YH');
  const now = new Date();
  const { error } = await supabase.from('yard_history').insert({
    history_id, yard_id: input.yard_id, change_year: String(now.getFullYear()), change_date: now.toISOString().slice(0, 10),
    change_type: input.change_type || null, new_status: input.new_status || null, close_reason: input.close_reason || null,
    description: input.description || null, created_date: now.toISOString(), created_by: await whoami(),
  });
  if (error) throw new Error(error.message);
}

export type YardTarget = { target_id: string; year: string; yard_id: string; target_tons: number | null; target_amount: number | null; notes: string | null };
export async function getYardTargets(yardId: string): Promise<YardTarget[]> {
  return q<YardTarget[]>(supabase.from('yard_targets').select('target_id,year,yard_id,target_tons,target_amount,notes').eq('yard_id', yardId).order('year', { ascending: false }));
}
export async function saveYardTarget(input: { yard_id: string; year: string; target_tons: string; target_amount: string; notes: string }): Promise<void> {
  const target_id = await nextId('yard_targets', 'target_id', 'YT');
  const { error } = await supabase.from('yard_targets').insert({
    target_id, yard_id: input.yard_id, year: input.year.trim(),
    target_tons: nn(input.target_tons),
    target_amount: nn(input.target_amount),
    notes: input.notes.trim() || null, created_date: new Date().toISOString(), created_by: await whoami(),
  });
  if (error) throw new Error(error.message);
}

export type YardDelivery = { delivery_id: string; delivery_date: string | null; yard_id: string; vehicle: string | null; driver: string | null; weight_kg: number | null; price_per_kg: number | null; total_amount: number | null; notes: string | null };
export async function getYardDeliveries(yardId: string): Promise<YardDelivery[]> {
  return q<YardDelivery[]>(supabase.from('yard_deliveries').select('delivery_id,delivery_date,yard_id,vehicle,driver,weight_kg,price_per_kg,total_amount,notes').eq('yard_id', yardId).order('delivery_date', { ascending: false }));
}
export async function deleteYardHistory(id: string): Promise<void> {
  const { error } = await supabase.from('yard_history').delete().eq('history_id', id);
  if (error) throw new Error(error.message);
}
export async function deleteYardTarget(id: string): Promise<void> {
  const { error } = await supabase.from('yard_targets').delete().eq('target_id', id);
  if (error) throw new Error(error.message);
}
export async function deleteYardDelivery(id: string): Promise<void> {
  const { error } = await supabase.from('yard_deliveries').delete().eq('delivery_id', id);
  if (error) throw new Error(error.message);
}
export async function deletePriceSurvey(id: string): Promise<void> {
  const { error } = await supabase.from('yard_price_survey').delete().eq('survey_id', id);
  if (error) throw new Error(error.message);
}

export async function addYardDelivery(input: { yard_id: string; delivery_date: string; vehicle: string; driver: string; weight_kg: string; price_per_kg: string; notes: string }): Promise<void> {
  const delivery_id = await nextId('yard_deliveries', 'delivery_id', 'DLV');
  const w = nn(input.weight_kg);
  const p = nn(input.price_per_kg);
  const { error } = await supabase.from('yard_deliveries').insert({
    delivery_id, yard_id: input.yard_id, delivery_date: input.delivery_date || null,
    vehicle: input.vehicle.trim() || null, driver: input.driver.trim() || null,
    weight_kg: w, price_per_kg: p, total_amount: w != null && p != null ? w * p : null,
    notes: input.notes.trim() || null, created_date: new Date().toISOString(), created_by: await whoami(),
  });
  if (error) throw new Error(error.message);
}

// ---- ราคาสำรวจ (P2) ----
export type PriceSurvey = {
  survey_id: string; yard_id: string; survey_date: string | null;
  price_per_kg: number | null; starch_pct: number | null; capacity_ton_day: number | null;
  surveyed_by: string | null; source: string | null; notes: string | null;
  cassava_type?: string | null; // มันไร่/มันลาน (โรงงานคู่แข่ง) · ว่าง = ราคาสำรวจลานทั่วไป
};
export async function getPriceSurveys(yardId: string): Promise<PriceSurvey[]> {
  return q<PriceSurvey[]>(supabase.from('yard_price_survey').select('survey_id,yard_id,survey_date,price_per_kg,starch_pct,capacity_ton_day,surveyed_by,source,notes,cassava_type').eq('yard_id', yardId).order('survey_date', { ascending: false }));
}
export async function addPriceSurvey(input: { yard_id: string; survey_date: string; price_per_kg: string; starch_pct: string; capacity_ton_day: string; source: string; notes: string }): Promise<void> {
  const survey_id = await nextId('yard_price_survey', 'survey_id', 'PS');
  const { error } = await supabase.from('yard_price_survey').insert({
    survey_id, yard_id: input.yard_id, survey_date: input.survey_date || null,
    price_per_kg: nn(input.price_per_kg),
    starch_pct: nn(input.starch_pct),
    capacity_ton_day: nn(input.capacity_ton_day),
    surveyed_by: await whoami(), source: input.source.trim() || null, notes: input.notes.trim() || null,
    created_date: new Date().toISOString(),
  });
  if (error) throw new Error(error.message);
  // sync ราคาล่าสุด + กำลังซื้อ เข้าทะเบียนลาน (snapshot)
  const patch: Record<string, number> = {};
  if (input.price_per_kg) patch.buy_price_default = Number(input.price_per_kg);
  if (input.capacity_ton_day) patch.capacity_ton_day = Number(input.capacity_ton_day);
  if (Object.keys(patch).length) await supabase.from('yards').update(patch).eq('yard_id', input.yard_id);
}

// ---- ราคารับซื้อของโรงงานคู่แข่ง (คุณเบนส์ 23 พ.ย. 2569) ----
// ตาราง yard_price_survey: 1 ครั้ง = แถวมันไร่ + แถวมันลาน · ประเภทมัน = cassava_type (คุณตั้มเลือก "ข" 23 พ.ย. 2569)
// source = ได้ข้อมูลจาก · notes = หมายเหตุ · migration 20261123a_price_survey_cassava_type.sql
export const FACTORY_KINDS = ['มันไร่', 'มันลาน'] as const;
export type FactoryPrice = { date: string; rai: number | null; lan: number | null; starch: number | null; from: string; note: string; ids: string[] };
export function groupFactoryPrices(rows: PriceSurvey[]): FactoryPrice[] {
  const m = new Map<string, FactoryPrice>();
  rows.filter((r) => r.cassava_type === 'มันไร่' || r.cassava_type === 'มันลาน').forEach((r) => {
    const k = `${r.survey_date ?? ''}|${r.source ?? ''}|${r.notes ?? ''}|${r.starch_pct ?? ''}`;
    const g = m.get(k) ?? { date: r.survey_date ?? '', rai: null, lan: null, starch: r.starch_pct, from: r.source ?? '', note: r.notes ?? '', ids: [] };
    if (r.cassava_type === 'มันไร่') g.rai = r.price_per_kg; else g.lan = r.price_per_kg;
    g.ids.push(r.survey_id); m.set(k, g);
  });
  return [...m.values()].sort((a, b) => (a.date < b.date ? 1 : -1));
}
export async function addFactoryPrice(input: { yard_id: string; date: string; rai: string; lan: string; starch: string; from: string; note: string }): Promise<void> {
  const by = await whoami();
  const rows: Record<string, unknown>[] = [];
  for (const [kind, v] of [['มันไร่', input.rai], ['มันลาน', input.lan]] as const) {
    const price = nn(v);
    if (price == null) continue;
    rows.push({ survey_id: '', yard_id: input.yard_id, survey_date: input.date || null, price_per_kg: price, starch_pct: nn(input.starch), capacity_ton_day: null, surveyed_by: by, cassava_type: kind, source: input.from.trim() || null, notes: input.note.trim() || null, created_date: new Date().toISOString() });
  }
  if (!rows.length) throw new Error('ใส่ราคามันไร่หรือมันลานอย่างน้อย 1 ช่อง');
  for (const r of rows) {
    r.survey_id = await nextId('yard_price_survey', 'survey_id', 'PS');
    const { error } = await supabase.from('yard_price_survey').insert(r);
    if (error) throw new Error(error.message);
  }
  const rai = nn(input.rai) ?? nn(input.lan);
  if (rai != null) await supabase.from('yards').update({ buy_price_default: rai }).eq('yard_id', input.yard_id);
}
export async function deleteFactoryPrice(ids: string[]): Promise<void> {
  const { error } = await supabase.from('yard_price_survey').delete().in('survey_id', ids);
  if (error) throw new Error(error.message);
}
// ราคาล่าสุดของโรงงานคู่แข่งทุกโรง (การ์ดบนแผนที่)
export async function getLatestFactoryPrices(yardIds: string[]): Promise<Map<string, FactoryPrice>> {
  if (!yardIds.length) return new Map();
  const rows = await q<PriceSurvey[]>(supabase.from('yard_price_survey').select('survey_id,yard_id,survey_date,price_per_kg,starch_pct,capacity_ton_day,surveyed_by,source,notes,cassava_type').in('yard_id', yardIds).not('cassava_type', 'is', null).order('survey_date', { ascending: false }).limit(2000)).catch(() => []);
  const out = new Map<string, FactoryPrice>();
  yardIds.forEach((id) => { const g = groupFactoryPrices(rows.filter((r) => r.yard_id === id)); if (g[0]) out.set(id, g[0]); });
  return out;
}
// ราคาเฉลี่ยที่เราซื้อจริง (บาท/กก.) เดือนล่าสุดที่มีใบชั่ง — ใช้เทียบกับโรงงานคู่แข่ง
export async function getOurAvgPrice(): Promise<{ rai: number | null; lan: number | null; label: string }> {
  const now = new Date();
  for (let back = 0; back < 3; back++) {
    const d = new Date(now.getFullYear(), now.getMonth() - back, 1);
    const rows = await getCassavaBreakdown(d.getFullYear(), d.getMonth() + 1).catch(() => []);
    const avg = (k: string) => { const r = rows.filter((x) => x.kind === k); const t = r.reduce((a, x) => a + Number(x.tons || 0), 0); const amt = r.reduce((a, x) => a + Number(x.amount || 0), 0); return t > 0 && amt > 0 ? amt / (t * 1000) : null; };
    const rai = avg('มันไร่'), lan = avg('มันลาน');
    if (rai != null || lan != null) return { rai, lan, label: d.toLocaleDateString('th-TH', { month: 'short', year: '2-digit' }) };
  }
  return { rai: null, lan: null, label: '' };
}

// ธงเตือน
export async function setYardAlert(yardId: string, flag: boolean, reason: string): Promise<void> {
  const { error } = await supabase.from('yards').update({
    alert_flag: flag, alert_reason: flag ? (reason || null) : null,
    alert_date: flag ? new Date().toISOString().slice(0, 10) : null, alert_by: flag ? await whoami() : null,
  }).eq('yard_id', yardId);
  if (error) throw new Error(error.message);
}

export type AlertSuggestion = { yard_id: string; yard_name: string | null; reason: string; daysSince: number; lastTons: number };
// Part B: ลาน "ในเครือ" ที่สงสัยขายที่อื่น = เคยส่ง แต่เงียบ >90 วัน
export async function computePartBAlerts(): Promise<AlertSuggestion[]> {
  // แหล่งข้อมูล: D365 (sys022_prd) ผ่าน RPC get_yard_delivery_stats — ไม่อ่าน weight_slips (Excel ค้าง) แล้ว
  const [yards, stats] = await Promise.all([
    q<{ yard_id: string; yard_name: string | null; network_type: string | null; alert_flag: boolean | null }[]>(
      supabase.from('yards').select('yard_id,yard_name,network_type,alert_flag')
    ),
    q<{ yard_id: string; last_date: string | null; tons: number | null }[]>(supabase.rpc('get_yard_delivery_stats')),
  ]);
  const stat = new Map(stats.map((s) => [s.yard_id, s]));
  const now = Date.now();
  const out: AlertSuggestion[] = [];
  yards.forEach((y) => {
    if (y.network_type !== 'ในเครือ' || y.alert_flag) return;
    const a = stat.get(y.yard_id);
    if (!a || !a.last_date) return;
    const tons = Number(a.tons) || 0;
    const days = Math.round((now - new Date(a.last_date).getTime()) / 86400000);
    if (days > 90) out.push({ yard_id: y.yard_id, yard_name: y.yard_name, reason: `ในเครือ เงียบ ${days} วัน (เคยส่ง ${Math.round(tons)} ตัน)`, daysSince: days, lastTons: tons });
  });
  return out.sort((x, y) => y.daysSince - x.daysSince);
}

export type PartDAlert = AlertSuggestion & { rivalName: string | null; rivalPrice: number | null; rivalDistanceKm: number | null };
// Part D: Part B (ในเครือเงียบ) + เช็คว่ามีคู่แข่งใกล้ (นอกเครือ) จ่ายเท่าหรือมากกว่าราคาลานนั้นมั้ย → ระบุเหตุผลแรงขึ้น
export async function computePartDAlerts(nearKm = 30): Promise<PartDAlert[]> {
  const [partB, yards] = await Promise.all([computePartBAlerts(), getYardsFull()]);
  const byId = new Map(yards.map((y) => [y.yard_id, y]));
  return partB.map((a) => {
    const y = byId.get(a.yard_id);
    let rivalName: string | null = null, rivalPrice: number | null = null, rivalDistanceKm: number | null = null;
    if (y?.latitude != null && y?.longitude != null) {
      let best: { name: string | null; price: number | null; d: number } | null = null;
      for (const r of yards) {
        if (r.yard_id === y.yard_id || r.network_type === 'ในเครือ') continue;
        if (r.buy_price_default == null || r.latitude == null || r.longitude == null) continue;
        if (y.buy_price_default != null && r.buy_price_default < y.buy_price_default) continue; // ต้องจ่ายเท่าหรือมากกว่าลานเรา
        const d = haversineKm([y.latitude, y.longitude], [r.latitude, r.longitude]);
        if (d > nearKm) continue;
        if (!best || d < best.d) best = { name: r.yard_name, price: r.buy_price_default, d };
      }
      if (best) { rivalName = best.name; rivalPrice = best.price; rivalDistanceKm = Math.round(best.d * 10) / 10; }
    }
    const reason = rivalName
      ? `${a.reason} · คู่แข่งใกล้ "${rivalName}" จ่าย ฿${rivalPrice}/กก. ห่าง ${rivalDistanceKm} กม.`
      : a.reason;
    return { ...a, reason, rivalName, rivalPrice, rivalDistanceKm };
  });
}

// ================= ป้ายบนแผนที่ (นาฬิกา/เดือนนี้/ปีนี้) — คุณตั้มอนุมัติ 20 พ.ย. 2569 =================
// แปลง: "ครั้งล่าสุด" มาจาก getPlotLastMovement (แก้แปลง/รอบปลูก/กิจกรรม) · นับเดือน/ปี = กิจกรรม + ใบชั่งที่จับคู่แปลงได้
export type BadgeCounts = { month: number; year: number };
export async function getPlotBadgeCounts(): Promise<Map<string, BadgeCounts>> {
  const now = new Date();
  const y0 = `${now.getFullYear()}-01-01`;
  const m0 = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
  const today = now.toISOString().slice(0, 10);
  const [acts, slips] = await Promise.all([
    q<{ plot_id: string | null; activity_date: string | null }[]>(
      supabase.from('activities').select('plot_id,activity_date').not('plot_id', 'is', null).gte('activity_date', y0).limit(20000)
    ).catch(() => []),
    q<{ plot_id: string | null; slip_date: string | null }[]>(
      supabase.from('weight_slips').select('plot_id,slip_date').not('plot_id', 'is', null).gte('slip_date', y0).limit(20000)
    ).catch(() => []),
  ]);
  const out = new Map<string, BadgeCounts>();
  const add = (pid: string | null, d: string | null) => {
    if (!pid || !d) return;
    const day = d.slice(0, 10);
    if (day < y0 || day > today) return;
    const c = out.get(pid) ?? { month: 0, year: 0 };
    c.year += 1;
    if (day >= m0) c.month += 1;
    out.set(pid, c);
  };
  acts.forEach((a) => add(a.plot_id, a.activity_date));
  slips.forEach((s) => add(s.plot_id, s.slip_date));
  return out;
}

// ลาน: ใบชั่งจริงจาก D365 (sys022) ที่จับคู่ชื่อผู้ขาย → ลานได้ (ข้อมูลถึงเมื่อวาน)
// get_yard_badge_stats (มี เดือนนี้/ปีนี้) ถ้ายังไม่ได้สร้างในฐาน → ใช้ get_yard_delivery_stats (มีแค่ ล่าสุด + ตันรวม)
export type YardBadgeStat = { last_date: string | null; tons: number | null; slips: number | null; month: number | null; year: number | null };
export async function getYardBadgeStats(): Promise<Map<string, YardBadgeStat>> {
  const full = await supabase.rpc('get_yard_badge_stats');
  if (!full.error && Array.isArray(full.data)) {
    return new Map((full.data as (YardBadgeStat & { yard_id: string })[]).map((r) => [r.yard_id, r]));
  }
  const rows = await q<{ yard_id: string; last_date: string | null; tons: number | null; slips: number | null }[]>(supabase.rpc('get_yard_delivery_stats')).catch(() => []);
  return new Map(rows.map((r) => [r.yard_id, { ...r, month: null, year: null }]));
}

// ---- ติดตามลาน (คุณตั้ม 14 ธ.ค. 69) · RPC get_lan_yard_series อ่านจาก lan_slip_daily (สรุปรายวัน ไม่สแกนใบชั่งดิบ) ----
// yard_id = ผูกหมุดลานแล้ว · lan_name = ชื่อลานในใบชั่งที่ยังไม่มีหมุด (ไม่มีชื่อบุคคล)
export type LanSeriesRow = {
  period: string; yard_id: string | null; yard_name: string | null; network_type: string | null;
  province: string | null; amphoe: string | null; lan_name: string | null; plant: string;
  tons: number; slips: number; active_days: number; amount_thb: number | null; starch_pct: number | null;
};
export async function getLanYardSeries(from: string, to: string, grain: 'day' | 'week' | 'month', plant?: string | null): Promise<LanSeriesRow[]> {
  const rows = await allRows<LanSeriesRow>(
    () => supabase.rpc('get_lan_yard_series', { p_from: from, p_to: to, p_grain: grain, p_plant: plant ?? null }),
    ['period', 'plant', 'yard_id', 'lan_name'],
  );
  return rows.map((r) => ({ ...r, tons: Number(r.tons) || 0, slips: Number(r.slips) || 0, active_days: Number(r.active_days) || 0, amount_thb: r.amount_thb == null ? null : Number(r.amount_thb), starch_pct: r.starch_pct == null ? null : Number(r.starch_pct) }));
}

// ที่มาหัวมัน: เทียบทุกปี แยกมันไร่/มันลาน (16 ธ.ค. 69) · m = 0 คือทั้งปี
export type YearCompareRow = { y: number; m: number; kind: string; tons: number; slips: number; sellers: number };
export async function getCassavaYearCompare(plant: string): Promise<YearCompareRow[]> {
  const rows = await q<YearCompareRow[]>(supabase.rpc('get_cassava_year_compare', { p_plant: plant || null }));
  return rows.map((r) => ({ y: Number(r.y), m: Number(r.m), kind: r.kind, tons: Number(r.tons) || 0, slips: Number(r.slips) || 0, sellers: Number(r.sellers) || 0 }));
}
export type KindSellerRow = { seller_name: string; tons_by_year: Record<string, number>; tons: number; slips: number; first_date: string; last_date: string; plants: string };
export async function getCassavaKindSellers(kind: string, plant: string): Promise<KindSellerRow[]> {
  type Raw = { n: string; y: Record<string, number>; t: number; s: number; f: string; d: string; p: string };
  const rows = await q<Raw[]>(supabase.rpc('get_cassava_kind_sellers', { p_kind: kind, p_plant: plant || null }));
  return (rows || []).map((r) => {
    const by: Record<string, number> = {};
    for (const [k, v] of Object.entries(r.y || {})) by[k] = Number(v) || 0;
    return { seller_name: r.n, tons_by_year: by, tons: Number(r.t) || 0, slips: Number(r.s) || 0, first_date: r.f, last_date: r.d, plants: r.p || '' };
  });
}
