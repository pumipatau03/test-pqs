import { useEffect, useMemo, useState } from 'react';
import { GeoJSON } from 'react-leaflet';
import { Satellite, Search, Info, CalendarRange } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAsync } from '@/lib/useAsync';
import { getPlots, getFarmers, getBranches, getCycleSpans, isCycleClosed, type Plot, type CycleSpan } from '@/lib/queries';
import { haversineKm, labelPoint, parseRing } from '@/lib/geo';
import GistdaProvinceTable from '@/components/GistdaProvinceTable';
import SatPlotMap from '@/components/SatPlotMap';
import { GistdaTimeline } from '@/components/GistdaPlotTimeline';
import { GISTDA_STEP, cassavaInPlotPrepared, prepareFeatures, tilesOf, toMultiPoly, type CassavaOverlap } from '@/lib/gistdaOverlap';

// หน้า "GISTDA" (คุณตั้ม 8 ธ.ค. 69) — ซ้อนแปลงที่เราวาดกับพื้นที่มันจากดาวเทียม GISTDA
// เพื่อตรวจว่าแปลงที่วาด/สถานะที่บันทึก ตรงกับที่ดาวเทียมเห็นหรือไม่
// ข้อมูล GISTDA = สำเนาที่เราเก็บทุกรอบ (sys011.gistda_cassava_tile) ไม่เรียก GISTDA สด
// GISTDA เห็นเฉพาะมันที่ยังยืนต้นในรอบนั้น (40 ม.) → แปลงที่เก็บเกี่ยวแล้ว/เพิ่งปลูก อาจไม่เห็น · ใช้ประกอบการตรวจ ไม่ใช่ตัดสิน

// ปรับ 9 ธ.ค. 69 (คุณตั้ม): เทียบ "ณ วันที่ของภาพดาวเทียม" ด้วยวันปลูก/วันเก็บเกี่ยวจากรอบปลูกของเรา
// ไม่ใช่สถานะปัจจุบัน → แปลงที่เก็บเกี่ยวไปแล้ว (เลยกำหนดเก็บเกี่ยว) ไม่นับว่าไม่ตรง
// GISTDA (มันสำปะหลัง 40 ม.) ไม่มีอายุมันให้ และขอข้อมูลย้อนหลังไม่ได้ → เทียบได้เฉพาะรอบที่ระบบเราเก็บไว้ (ทุก 2 สัปดาห์ ตั้งแต่ 30 พ.ย. 69)
type Verdict = 'match' | 'partial' | 'miss' | 'extra' | 'skip';
const V: Record<Verdict, { label: string; hint: string; color: string; chip: string }> = {
  match: { label: 'ตรงกัน', hint: 'เรากับดาวเทียมเห็นเหมือนกัน (มีมัน หรือ ไม่มีมัน)', color: '#16a34a', chip: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  partial: { label: 'ตรงบางส่วน', hint: 'เราว่ามีมัน · ดาวเทียมเห็นมัน 10–50% ของแปลง', color: '#ca8a04', chip: 'bg-amber-50 text-amber-700 border-amber-200' },
  miss: { label: 'ไม่ตรง: ดาวเทียมไม่เห็นมัน', hint: 'เราว่ามีมันอายุ 3 เดือนขึ้นไป · ดาวเทียมเห็นไม่ถึง 10%', color: '#dc2626', chip: 'bg-red-50 text-red-700 border-red-200' },
  extra: { label: 'ไม่ตรง: ดาวเทียมเห็นมัน', hint: 'เราว่าไม่มีมัน (ไม่ได้ปลูก / เลยกำหนดเก็บเกี่ยว) · ดาวเทียมเห็นมัน 30% ขึ้นไป', color: '#7c3aed', chip: 'bg-violet-50 text-violet-700 border-violet-200' },
  skip: { label: 'ตรวจไม่ได้', hint: 'มันยังเล็ก (ต่ำกว่า 3 เดือน) · แปลงเล็กกว่า 2 ไร่ · หรือไม่มีภาพตรงนั้น', color: '#a3a3a3', chip: 'bg-neutral-50 text-neutral-500 border-neutral-200' },
};
const ORDER: Verdict[] = ['miss', 'extra', 'partial', 'match', 'skip'];

const DAY = 86400000;
const MIN_MONTHS = 3; // มันอายุน้อยกว่านี้ ดาวเทียม 40 ม. ยังแยกไม่ออก
const MIN_RAI = 2; // แปลงเล็กกว่านี้ จุดภาพ 40 ม. (~1 ไร่) หยาบเกินไป
type Ours = { kind: 'growing' | 'young' | 'harvested' | 'none'; text: string; sub: string; months: number | null };
const monthsBetween = (a: string, b: string) => (new Date(`${b}T00:00:00`).getTime() - new Date(`${a}T00:00:00`).getTime()) / DAY / 30.44;
// สิ่งที่ "เรา" บันทึกไว้ ณ วันที่ของภาพ (round) จากรอบปลูกมันของแปลงนั้น
function oursAt(p: Plot, cycles: CycleSpan[], date: string): Ours {
  const cas = cycles.filter((c) => (c.plant_type ?? '').includes('มัน') && c.start_date && c.start_date <= date)
    .sort((a, b) => String(b.start_date).localeCompare(String(a.start_date)));
  const cur = cas[0];
  if (cur) {
    const ended = cur.harvest_date && cur.harvest_date < date;
    const rec = cur.created_date ? `บันทึก ${thDate(cur.created_date.slice(0, 10))}` : '';
    if (!ended) {
      const m = monthsBetween(String(cur.start_date), date);
      return { kind: m < MIN_MONTHS ? 'young' : 'growing', text: `ปลูกมัน ${thDate(String(cur.start_date))} · อายุ ${m.toFixed(1)} เดือน`,
        sub: [cur.harvest_date ? `กำหนดเก็บ ${thDate(cur.harvest_date)}` : '', rec].filter(Boolean).join(' · '), months: m };
    }
    return { kind: 'harvested', text: `${isCycleClosed(cur) ? 'เก็บเกี่ยวแล้ว' : 'เลยกำหนดเก็บเกี่ยว'} ${thDate(String(cur.harvest_date))}`,
      sub: [`ปลูก ${thDate(String(cur.start_date))}`, rec].filter(Boolean).join(' · '), months: null };
  }
  // ไม่มีรอบปลูกมันก่อนวันภาพ — ใช้สถานะแปลง (พืชอื่น / ว่าง)
  const other = p.plot_status === 'ปลูก' && !(p.plant_type ?? '').includes('มัน') ? `ปลูก${p.plant_type ?? 'พืชอื่น'}` : 'ไม่ได้ปลูกมัน';
  return { kind: 'none', text: other, sub: '', months: null };
}
function verdictOf(o: Ours, ov: CassavaOverlap | null, hasTile: boolean, rai: number): { v: Verdict; why: string } {
  if (!hasTile || !ov) return { v: 'skip', why: 'ไม่มีภาพดาวเทียมตรงนี้' };
  if (rai < MIN_RAI) return { v: 'skip', why: `แปลงเล็ก ${rai.toFixed(1)} ไร่` };
  if (o.kind === 'young') return { v: 'skip', why: 'มันยังเล็ก ดาวเทียมยังไม่เห็น' };
  if (o.kind === 'growing') return ov.pct >= 50 ? { v: 'match', why: 'มีมันทั้งคู่' } : ov.pct >= 10 ? { v: 'partial', why: '' } : { v: 'miss', why: '' };
  return ov.pct >= 30 ? { v: 'extra', why: o.kind === 'harvested' ? 'อาจยังไม่ได้เก็บ หรือปลูกรอบใหม่แล้ว' : '' } : { v: 'match', why: 'ไม่มีมันทั้งคู่' };
}
const thDate = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: '2-digit' });

type TileRow = { tx: number; ty: number; fc: { features?: { geometry?: GeoJSON.Geometry; properties?: { rai?: number } }[] } };

async function loadRound(date: string, keys: string[]): Promise<TileRow[]> {
  const out: TileRow[] = [];
  for (let i = 0; i < keys.length; i += 40) {
    const or = keys.slice(i, i + 40).map((k) => { const [x, y] = k.split(','); return `and(tx.eq.${x},ty.eq.${y})`; }).join(',');
    const { data, error } = await supabase.from('gistda_cassava_tile').select('tx, ty, fc').eq('data_date', date).or(or);
    if (error) throw new Error(error.message);
    out.push(...((data ?? []) as TileRow[]));
  }
  return out;
}

export default function GistdaCompare() {
  const base = useAsync(async () => {
    const [plots, farmers, branches, cycles, rounds] = await Promise.all([
      getPlots(), getFarmers().catch(() => []), getBranches().catch(() => []), getCycleSpans(),
      supabase.from('gistda_round').select('data_date, fetched_at').order('data_date', { ascending: false }).then((r) => { if (r.error) throw new Error(r.error.message); return r.data ?? []; }),
    ]);
    return { plots, farmers, branches, cycles, rounds: rounds as { data_date: string; fetched_at: string }[] };
  }, []);
  const [round, setRound] = useState<string>('');
  const date = round || base.data?.rounds[0]?.data_date || '';

  // ช่องที่ทับแปลงของเรา
  const tileKeys = useMemo(() => {
    const s = new Set<string>();
    for (const p of base.data?.plots ?? []) { const mp = toMultiPoly(p.geojson); if (mp) for (const t of tilesOf(mp)) s.add(`${t.tx},${t.ty}`); }
    return [...s];
  }, [base.data]);
  const tiles = useAsync(async () => (date && tileKeys.length ? loadRound(date, tileKeys) : []), [date, tileKeys.length]);

  // คำนวณรายแปลง
  const rows = useMemo(() => {
    if (!base.data || !tiles.data) return [];
    const byTile = new Map<string, TileRow>();
    for (const t of tiles.data) byTile.set(`${t.tx},${t.ty}`, t);
    const prepCache = new Map<string, ReturnType<typeof prepareFeatures>>();
    const farmerName = new Map(base.data.farmers.map((f) => [f.farmer_id, f.full_name ?? f.nickname ?? '']));
    const branches = base.data.branches.filter((b) => b.latitude != null && b.longitude != null);
    const cyc = new Map<string, CycleSpan[]>();
    for (const c of base.data.cycles) { const a = cyc.get(c.plot_id) ?? []; a.push(c); cyc.set(c.plot_id, a); }
    return base.data.plots.flatMap((p) => {
      const mp = toMultiPoly(p.geojson);
      if (!mp) return [];
      const keys = tilesOf(mp).map((t) => `${t.tx},${t.ty}`);
      const hasTile = keys.every((k) => byTile.has(k));
      const ck = keys.join('|');
      let prep = prepCache.get(ck);
      if (!prep) { prep = prepareFeatures(keys.flatMap((k) => byTile.get(k)?.fc.features ?? [])); prepCache.set(ck, prep); }
      const ov = hasTile ? cassavaInPlotPrepared(p.geojson, prep) : null;
      const c = labelPoint(parseRing(p.geojson));
      let branch = '';
      if (c && branches.length) {
        let bd = Infinity;
        for (const b of branches) { const d = haversineKm(c, [Number(b.latitude), Number(b.longitude)]); if (d < bd) { bd = d; branch = b.branch_name ?? ''; } }
      }
      const ours = oursAt(p, cyc.get(p.plot_id) ?? [], date);
      const rai = ov ? ov.plotRai : Number(p.area_rai) || 0;
      const vd = verdictOf(ours, ov, hasTile, rai);
      return [{ p, ov, ours, rai, verdict: vd.v, why: vd.why, farmer: (p.farmer_id && farmerName.get(p.farmer_id)) || '', branch, center: c }];
    });
  }, [base.data, tiles.data, date]);

  const [branchF, setBranchF] = useState('');
  const [distF, setDistF] = useState('');
  const [verdF, setVerdF] = useState<Verdict | ''>('');
  const [qText, setQText] = useState('');
  const [sel, setSel] = useState<string | null>(null);
  const [tick, setTick] = useState(0);

  const scoped = rows.filter((r) => (!branchF || r.branch === branchF) && (!distF || r.p.district === distF));
  const counts = ORDER.reduce((m, v) => ({ ...m, [v]: scoped.filter((r) => r.verdict === v).length }), {} as Record<Verdict, number>);
  const shown = scoped
    .filter((r) => (!verdF || r.verdict === verdF) && (!qText || `${r.p.plot_name ?? ''} ${r.p.plot_id} ${r.farmer} ${r.p.subdistrict ?? ''}`.toLowerCase().includes(qText.toLowerCase())))
    .sort((a, b) => ORDER.indexOf(a.verdict) - ORDER.indexOf(b.verdict) || (a.ov?.pct ?? 0) - (b.ov?.pct ?? 0));
  const branchesList = [...new Set(rows.map((r) => r.branch).filter(Boolean))].sort();
  const districts = [...new Set(rows.filter((r) => !branchF || r.branch === branchF).map((r) => r.p.district).filter(Boolean) as string[])].sort();

  // แผนที่: แปลงที่ผ่านตัวกรอง + มันของ GISTDA ในช่องเดียวกัน
  // ระหว่างโหลดภาพดาวเทียม (ยังไม่มีผลเทียบ) ให้เห็นแปลงที่เราวาดไว้ทุกแปลงก่อน เป็นสีเทาเข้ม (คุณตั้ม 12 ธ.ค. 69)
  const mapPlots = useMemo(() => (rows.length ? shown.map((r) => ({
    id: r.p.plot_id, geojson: r.p.geojson, color: V[r.verdict].color,
    tip: `${r.p.plot_name ?? r.p.plot_id} · ${V[r.verdict].label}${r.ov ? ` · GISTDA ${r.ov.pct.toFixed(0)}%` : ''}`,
  })) : (base.data?.plots ?? []).filter((p) => p.geojson).map((p) => ({
    id: p.plot_id, geojson: p.geojson, color: '#475569', tip: `${p.plot_name ?? p.plot_id} · กำลังโหลดผลดาวเทียม`,
  }))), [rows.length, shown, base.data]);
  const gistdaFC = useMemo(() => ({
    type: 'FeatureCollection' as const,
    features: (tiles.data ?? []).flatMap((t) => (t.fc.features ?? []).filter((f) => f.geometry).map((f) => ({ type: 'Feature' as const, properties: { rai: f.properties?.rai ?? 0 }, geometry: f.geometry as GeoJSON.Geometry }))),
  }), [tiles.data]);
  // ตัวกรองเปลี่ยน → ซูมพอดีกลุ่ม (เปลี่ยนรอบไม่ปิดแปลงที่เลือก เพื่อไล่ดูไทม์ไลน์ได้)
  useEffect(() => { setSel(null); setTick((t) => t + 1); }, [branchF, distF, verdF]);
  // โหลดรอบเสร็จ (ครั้งแรก/เปลี่ยนรอบ) → ซูมพอดีกลุ่ม ถ้ายังไม่ได้เลือกแปลง
  useEffect(() => { if (!sel) setTick((t) => t + 1); }, [tiles.data]); // eslint-disable-line react-hooks/exhaustive-deps
  const pick = (id: string | null) => { setSel(id); setTick((t) => t + 1); };
  const selRow = sel ? rows.find((r) => r.p.plot_id === sel) : undefined;

  if (base.loading) return <div className="p-6 text-neutral-400">กำลังโหลด…</div>;
  if (base.error) return <div className="p-6 text-red-600">โหลดไม่สำเร็จ: {base.error}</div>;
  const rounds = base.data?.rounds ?? [];
  const roundsAsc = [...rounds].reverse();

  return (
    <div className="space-y-4 p-4 md:p-6">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="flex items-center gap-2 text-xl font-bold text-neutral-800"><Satellite size={22} className="text-emerald-600" /> GISTDA เทียบแปลงที่วาด</h1>
      </div>

      {!rounds.length ? (
        <div className="rounded-2xl border border-neutral-200 bg-white p-6 text-neutral-500">ยังไม่มีข้อมูล GISTDA ที่เก็บไว้ · ระบบจะเก็บอัตโนมัติเมื่อ GISTDA อัปเดต</div>
      ) : (
        <>
          <div className="flex items-start gap-2 rounded-xl border border-sky-100 bg-sky-50/60 px-3 py-2 text-xs leading-relaxed text-sky-800">
            <Info size={15} className="mt-0.5 shrink-0" />
            <span>
              เทียบ <b>ณ วันที่ของภาพดาวเทียม ({thDate(date)})</b> กับสิ่งที่เราบันทึกในรอบปลูก ณ วันนั้น (วันปลูก · กำหนดเก็บเกี่ยว) ไม่ใช่สถานะวันนี้ ·
              แปลงที่เลยกำหนดเก็บเกี่ยวแล้ว ดาวเทียมไม่เห็นมัน = ตรงกัน ·
              มันอายุต่ำกว่า {MIN_MONTHS} เดือน หรือแปลงเล็กกว่า {MIN_RAI} ไร่ ดาวเทียม (40 ม.) ยังแยกไม่ออก จึงตรวจไม่ได้ ·
              GISTDA ไม่ให้อายุมันและไม่ให้ดูย้อนหลัง ระบบเราเก็บภาพไว้เองทุก 2 สัปดาห์ (เริ่ม 30 พ.ย. 69) กดเลือกรอบได้ที่แถบไทม์ไลน์ ·
              สีส้มบนแผนที่ = มันที่ดาวเทียมเห็น · เส้นสี = แปลงของเรา · กดแปลงบนแผนที่เพื่อดูไทม์ไลน์ของแปลงนั้น
            </span>
          </div>

          {/* ไทม์ไลน์รอบดาวเทียม */}
          <div className="rounded-2xl border border-neutral-200 bg-white p-3 shadow-sm">
            <div className="mb-2 flex items-center gap-2 text-xs font-semibold text-neutral-600"><CalendarRange size={15} className="text-emerald-600" /> ไทม์ไลน์รอบภาพดาวเทียม · กดเพื่อเปลี่ยนรอบบนแผนที่</div>
            <div className="flex gap-1.5 overflow-x-auto pb-1">
              {roundsAsc.map((r, i) => (
                <button key={r.data_date} type="button" onClick={() => setRound(r.data_date)}
                  className={`shrink-0 rounded-lg border px-3 py-1.5 text-xs font-medium ${date === r.data_date ? 'border-emerald-600 bg-emerald-600 text-white' : 'border-neutral-200 text-neutral-600 hover:border-emerald-300'}`}>
                  {thDate(r.data_date)}{i === roundsAsc.length - 1 ? ' (ล่าสุด)' : ''}
                </button>
              ))}
            </div>
          </div>

          {/* สรุป (แปลงของเรา) */}
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
            {ORDER.map((v) => (
              <button key={v} onClick={() => setVerdF(verdF === v ? '' : v)} title={V[v].hint}
                className={`rounded-xl border bg-white p-3 text-left shadow-sm transition ${verdF === v ? 'ring-2 ring-emerald-500' : 'hover:border-neutral-300'}`}>
                <div className="flex items-center gap-1.5 text-xs text-neutral-500"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: V[v].color }} />{V[v].label}</div>
                <div className="mt-1 text-2xl font-bold text-neutral-800">{(counts[v] ?? 0).toLocaleString()}</div>
                <div className="text-[11px] leading-tight text-neutral-400">{V[v].hint}</div>
              </button>
            ))}
          </div>

          <div className="flex flex-wrap gap-2 text-sm">
            <select value={branchF} onChange={(e) => { setBranchF(e.target.value); setDistF(''); }} className="rounded-lg border border-neutral-300 bg-white px-2 py-1.5">
              <option value="">ทุกโรงงาน (ใกล้สุด)</option>
              {branchesList.map((b) => <option key={b} value={b}>{b}</option>)}
            </select>
            <select value={distF} onChange={(e) => setDistF(e.target.value)} className="rounded-lg border border-neutral-300 bg-white px-2 py-1.5">
              <option value="">ทุกอำเภอ</option>
              {districts.map((d) => <option key={d} value={d}>อ.{d}</option>)}
            </select>
            <label className="flex min-w-[10rem] flex-1 items-center gap-1 rounded-lg border border-neutral-300 bg-white px-2">
              <Search size={14} className="text-neutral-400" />
              <input value={qText} onChange={(e) => setQText(e.target.value)} placeholder="ค้นแปลง / เกษตรกร / ตำบล" className="w-full py-1.5 outline-none" />
            </label>
            <span className="self-center text-xs text-neutral-500">{tiles.loading ? 'กำลังคำนวณจากข้อมูลดาวเทียม…' : `${shown.length.toLocaleString()} แปลง`}</span>
          </div>
          {tiles.error && <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-600">โหลดข้อมูล GISTDA ไม่สำเร็จ: {tiles.error}</div>}

          {/* แผนที่เต็มกว้าง */}
          <SatPlotMap plots={mapPlots} sel={sel} onSel={pick} tick={tick}
            overlay={<GeoJSON key={`g|${date}|${gistdaFC.features.length}`} data={gistdaFC as GeoJSON.FeatureCollection} interactive={false}
              style={{ color: '#f97316', weight: 1, fillColor: '#fb923c', fillOpacity: 0.45 }} />}
            panelTitle={selRow && (
              <>
                <div className="font-bold text-neutral-900">{selRow.p.plot_name ?? selRow.p.plot_id}</div>
                <div className="text-xs text-neutral-500">{[selRow.farmer, selRow.p.subdistrict && `ต.${selRow.p.subdistrict}`, selRow.p.district && `อ.${selRow.p.district}`].filter(Boolean).join(' · ')}</div>
                <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs">
                  <span className={`rounded-md border px-1.5 py-0.5 ${V[selRow.verdict].chip}`}>{V[selRow.verdict].label}</span>
                  <span className="text-neutral-600">รอบ {thDate(date)}{selRow.ov ? ` · GISTDA เห็นมัน ${selRow.ov.pct.toFixed(0)}%` : ''}</span>
                </div>
                <div className="mt-1 text-xs text-neutral-600">เราบันทึก: {selRow.ours.text}</div>
              </>
            )}
            panel={selRow && (
              <div className="space-y-1">
                <div className="text-xs font-semibold text-emerald-700">ไทม์ไลน์มันจาก GISTDA ของแปลงนี้ · กดรอบเพื่อดูบนแผนที่</div>
                <GistdaTimeline geojson={selRow.p.geojson} current={date} onPick={setRound} />
              </div>
            )}
            legend={<>
              <span className="inline-flex items-center gap-1"><span className="h-2.5 w-3 rounded-sm bg-orange-400/70" />มันจาก GISTDA</span>
              {ORDER.map((v) => <span key={v} className="inline-flex items-center gap-1"><span className="h-0.5 w-3" style={{ background: V[v].color }} />{V[v].label}</span>)}
              <span>· ช่องข้อมูล {GISTDA_STEP}° ≈ 4 กม.</span>
            </>} />

          {/* รายการ */}
          {!tiles.loading && !tiles.error && (
            <section className="rounded-2xl border border-neutral-200 bg-white p-3 shadow-sm">
              <div className="mb-1 text-xs text-neutral-500">{shown.length.toLocaleString()} แปลง · เรียงจากไม่ตรงมากสุด · กดเพื่อดูบนแผนที่และไทม์ไลน์</div>
              <div className="max-h-[55vh] overflow-auto">
                <table className="w-full text-sm">
                  <thead className="sticky top-0 bg-white text-xs text-neutral-500">
                    <tr className="border-b">
                      <th className="py-1.5 pr-2 text-left font-medium">แปลง</th>
                      <th className="px-2 py-1.5 text-left font-medium">เราบันทึก ณ วันภาพ</th>
                      <th className="px-2 py-1.5 text-right font-medium">GISTDA เห็นมัน</th>
                      <th className="py-1.5 pl-2 text-left font-medium">ผล</th>
                    </tr>
                  </thead>
                  <tbody>
                    {shown.map((r) => (
                      <tr key={r.p.plot_id} onClick={() => { pick(r.p.plot_id); window.scrollTo({ top: 0, behavior: 'smooth' }); }}
                        className={`cursor-pointer border-b border-neutral-50 align-top hover:bg-emerald-50/40 ${sel === r.p.plot_id ? 'bg-emerald-50' : ''}`}>
                        <td className="py-1.5 pr-2">
                          <div className="font-medium text-neutral-800">{r.p.plot_name ?? r.p.plot_id}</div>
                          <div className="text-[11px] text-neutral-400">{[r.farmer, r.p.subdistrict && `ต.${r.p.subdistrict}`, r.p.district && `อ.${r.p.district}`].filter(Boolean).join(' · ')}</div>
                        </td>
                        <td className="px-2 py-1.5 text-xs text-neutral-700">{r.ours.text}<div className="text-[11px] text-neutral-400">{[r.ours.sub, `${r.rai.toFixed(1)} ไร่`].filter(Boolean).join(' · ')}</div></td>
                        <td className="px-2 py-1.5 text-right">
                          {r.ov ? (<><b>{r.ov.pct.toFixed(0)}%</b><div className="text-[11px] text-neutral-400">{r.ov.cassavaRai.toFixed(1)} ไร่</div></>) : <span className="text-neutral-300">—</span>}
                        </td>
                        <td className="py-1.5 pl-2"><span className={`inline-block rounded-md border px-1.5 py-0.5 text-[11px] ${V[r.verdict].chip}`}>{V[r.verdict].label}</span>{r.why && <div className="mt-0.5 text-[11px] text-neutral-400">{r.why}</div>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          <GistdaProvinceTable date={date} />
        </>
      )}
    </div>
  );
}
