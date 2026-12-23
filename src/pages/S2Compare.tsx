import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Satellite, Map as MapIcon, Shuffle, Target, Info } from 'lucide-react';
import { useAsync } from '@/lib/useAsync';
import { getPlotsTable, getPlots, getCycleSpans, type CycleSpan } from '@/lib/queries';
import SatPlotMap from '@/components/SatPlotMap';
import { S2Timeline } from '@/components/S2PlotPanel';
import { getAllVerdicts, getFieldChecks, agrees, markRandom, wilson, thDate, VERDICT, STATE, SEEN, type S2Verdict } from '@/lib/s2';

// หน้า "ดาวเทียม Sentinel-2" (คุณตั้ม 11 ธ.ค. 69)
// 1) สรุปแปลงที่ภาพดาวเทียมไม่ตรงกับรอบปลูกที่บันทึก → ให้ทีมลงตรวจ
// 2) วัดความแม่น: เทียบสิ่งที่ดาวเทียมบอกกับผลลงตรวจจริง (sys011.s2_field_check)
//    แปลงจากรายการไม่ตรง = ตรวจหาปัญหา (ลำเอียงไปทางที่ผิด) · แปลงสุ่ม = ใช้วัดความแม่นทั้งระบบ

type V = S2Verdict['verdict'];
const ORDER: V[] = ['miss', 'partial', 'match', 'skip'];
const pct = (a: number, n: number) => (n ? `${Math.round((a / n) * 100)}%` : '-');

function Accuracy({ checks }: { checks: Awaited<ReturnType<typeof getFieldChecks>> }) {
  // ใช้ผลตรวจล่าสุดของแต่ละแปลง
  const latest = new Map<string, (typeof checks)[number]>();
  for (const c of checks) if (!latest.has(c.plot_id)) latest.set(c.plot_id, c);
  const rows = [...latest.values()];
  const part = (pick: 'random' | 'list') => {
    const r = rows.filter((c) => c.picked_by === pick).map(agrees).filter((x): x is boolean => x !== null);
    const ok = r.filter(Boolean).length;
    return { ok, n: r.length, ci: wilson(ok, r.length) };
  };
  const rnd = part('random'), lst = part('list');
  const missConfirmed = rows.filter((c) => c.picked_by === 'list' && c.sat_verdict === 'miss');
  const missTrue = missConfirmed.filter((c) => agrees(c) === true).length;
  const Ci = ({ ci }: { ci: [number, number] | null }) => ci ? <span className="text-neutral-400"> (ช่วงที่เป็นไปได้ {Math.round(ci[0] * 100)}–{Math.round(ci[1] * 100)}%)</span> : null;
  return (
    <div className="rounded-xl border border-neutral-200 bg-white p-4 text-sm">
      <div className="mb-2 flex items-center gap-1.5 font-semibold text-emerald-700"><Target size={16} /> ความแม่นจากการลงตรวจจริง</div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <div className="text-2xl font-bold">{pct(rnd.ok, rnd.n)}</div>
          <div className="text-neutral-600">ตรงกับที่เห็นจริง จากแปลงสุ่มตรวจ {rnd.n} แปลง<Ci ci={rnd.ci} /></div>
          <div className="mt-1 text-xs text-neutral-400">ตัวเลขนี้คือความแม่นของทั้งระบบ · ควรสุ่มตรวจอย่างน้อย 30 แปลงจึงเริ่มเชื่อได้</div>
        </div>
        <div>
          <div className="text-2xl font-bold">{missConfirmed.length ? pct(missTrue, missConfirmed.length) : '-'}</div>
          <div className="text-neutral-600">แปลงที่ดาวเทียมว่า "ไม่ตรง" แล้วลงไปเจอจริง ({missTrue}/{missConfirmed.length})</div>
          <div className="mt-1 text-xs text-neutral-400">บอกว่ารายการลงตรวจคุ้มเวลาแค่ไหน · ตรวจจากรายการทั้งหมด {lst.n} แปลง ตรง {pct(lst.ok, lst.n)}</div>
        </div>
      </div>
    </div>
  );
}

export default function S2Compare() {
  const { data, loading, error } = useAsync(async () => {
    const [v, plots, checks, geo, cycles] = await Promise.all([getAllVerdicts(), getPlotsTable(), getFieldChecks(), getPlots(), getCycleSpans()]);
    const cyc = new Map<string, CycleSpan[]>();
    for (const c of cycles) { const a = cyc.get(c.plot_id) ?? []; a.push(c); cyc.set(c.plot_id, a); }
    return { v, plots: new Map(plots.map((p) => [p.plot_id, p])), checks, geo: new Map(geo.map((p) => [p.plot_id, p.geojson])), cyc };
  }, []);
  const [prov, setProv] = useState('');
  const [show, setShow] = useState<V>('miss');
  const [sample, setSample] = useState<string[]>([]);
  const [sel, setSel] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const [mapAll, setMapAll] = useState(true); // คุณตั้ม 12 ธ.ค. 69: แผนที่ต้องเห็นแปลงที่เราวาดไว้ทุกแปลง
  const pick = (id: string | null) => { setSel(id); setTick((t) => t + 1); };
  useEffect(() => { setSel(null); setTick((t) => t + 1); }, [prov, show, mapAll, data]);
  // แผนที่: แปลงกลุ่มที่เลือก (หรือทุกกลุ่ม) ลงสีตามผล
  // ติ๊ก "ทุกแปลง" (ค่าเริ่มต้น) = แปลงที่วาดไว้ทั้งหมด รวมแปลงที่ดาวเทียมยังไม่มีผล (สีเทาเข้ม) · กดแปลงไหนก็ดูไทม์ไลน์ได้
  const mapPlots = useMemo(() => {
    if (!data) return [];
    const vBy = new Map(data.v.map((r) => [r.plot_id, r]));
    return [...data.geo.entries()]
      .filter(([id, g]) => g && (!prov || data.plots.get(id)?.province === prov) && (mapAll || vBy.get(id)?.verdict === show))
      .map(([id, g]) => {
        const p = data.plots.get(id); const v = vBy.get(id);
        return { id, geojson: g, color: v ? VERDICT[v.verdict].color : '#475569', tip: `${p?.plot_name ?? id} · ${v ? VERDICT[v.verdict].label : 'ยังไม่มีผลดาวเทียม'}` };
      });
  }, [data, prov, show, mapAll]);

  const rows = useMemo(() => (data?.v ?? []).filter((r) => !prov || data?.plots.get(r.plot_id)?.province === prov), [data, prov]);
  const provinces = useMemo(() => [...new Set([...(data?.plots.values() ?? [])].map((p) => p.province).filter(Boolean) as string[])].sort(), [data]);
  const checked = useMemo(() => new Set((data?.checks ?? []).map((c) => c.plot_id)), [data]);

  if (loading) return <div className="p-6 text-sm text-neutral-500">กำลังโหลด…</div>;
  if (error) return <div className="p-6 text-sm text-red-600">โหลดไม่สำเร็จ: {error}</div>;
  if (!data) return null;
  const count = (v: V) => rows.filter((r) => r.verdict === v).length;
  const list = rows.filter((r) => r.verdict === show).sort((a, b) => (data.plots.get(b.plot_id)?.area_rai ?? 0) - (data.plots.get(a.plot_id)?.area_rai ?? 0));
  const last = data.v.reduce((m, r) => (r.last_obs_date && r.last_obs_date > m ? r.last_obs_date : m), '');

  const drawSample = () => {
    // สุ่ม 10 แปลงจากแปลงที่ตัดสินได้ (ไม่ใช่ "ตรวจไม่ได้") และยังไม่เคยตรวจ · ใช้วัดความแม่นแบบไม่ลำเอียง
    const pool = rows.filter((r) => r.verdict !== 'skip' && !checked.has(r.plot_id)).map((r) => r.plot_id);
    for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
    const s = pool.slice(0, 10);
    setSample(s);
    markRandom(s);
  };

  const Row = ({ r, random }: { r: S2Verdict; random?: boolean }) => {
    const p = data.plots.get(r.plot_id);
    return (
      <tr onClick={() => { pick(r.plot_id); window.scrollTo({ top: 0, behavior: 'smooth' }); }} className={`cursor-pointer border-t border-neutral-100 align-top hover:bg-emerald-50/40 ${sel === r.plot_id ? 'bg-emerald-50' : ''}`}>
        <td className="py-1.5 pr-2">
          <div className="font-medium">{p?.plot_name ?? r.plot_id}</div>
          <div className="text-xs text-neutral-500">{p?.farmer_name ?? '-'} · {(Number(p?.area_rai) || 0).toFixed(1)} ไร่</div>
        </td>
        <td className="py-1.5 pr-2 text-xs text-neutral-600">{[p?.subdistrict, p?.district, p?.province].filter(Boolean).join(' ')}</td>
        <td className="py-1.5 pr-2 text-xs">
          {random && <span className={`mr-1 rounded-full border px-1.5 ${VERDICT[r.verdict].chip}`}>{VERDICT[r.verdict].label}</span>}
          {r.reason}
        </td>
        <td className="py-1.5 pr-2 text-xs text-neutral-600">{r.sat_state && r.last_obs_date ? `${STATE[r.sat_state]} (${thDate(r.last_obs_date)})` : '-'}</td>
        <td className="py-1.5 text-xs">
          {checked.has(r.plot_id)
            ? <span className="text-emerald-700">ตรวจแล้ว: {SEEN[data.checks.find((c) => c.plot_id === r.plot_id)!.seen]}</span>
            : <Link onClick={(e) => e.stopPropagation()} to={`/map?q=${encodeURIComponent(p?.plot_name || r.plot_id)}`} className="inline-flex items-center gap-1 text-emerald-700 hover:underline"><MapIcon size={13} /> เปิดแปลง</Link>}
        </td>
      </tr>
    );
  };

  return (
    <div className="space-y-4 p-4 md:p-6">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="flex items-center gap-2 text-xl font-bold"><Satellite size={22} className="text-emerald-600" /> เทียบแปลงกับดาวเทียม Sentinel-2</h1>
        <select value={prov} onChange={(e) => setProv(e.target.value)} className="ml-auto rounded-lg border border-neutral-200 px-2 py-1 text-sm">
          <option value="">ทุกจังหวัด</option>
          {provinces.map((p) => <option key={p}>{p}</option>)}
        </select>
      </div>
      <p className="flex gap-1.5 text-xs leading-relaxed text-neutral-500">
        <Info size={14} className="mt-0.5 shrink-0" />
        ระบบดูความเขียวของทุกแปลงจากภาพดาวเทียมทุก ~5 วัน แล้วเทียบกับวันปลูกและกำหนดเก็บเกี่ยวที่บันทึก: ช่วงปลูกควรเห็นดินเปล่า หลังปลูก 3 เดือนควรเขียวเต็มที่ และหลังขุดควรกลับเป็นดินเปล่า ·
        ภาพล่าสุด {last ? thDate(last) : '-'} · แปลงเล็กกว่า 1.5 ไร่ตรวจไม่ได้ · ใช้ชี้เป้าลงตรวจ ไม่ใช่ตัดสินแทนคน
      </p>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {ORDER.map((v) => (
          <button key={v} type="button" onClick={() => setShow(v)}
            className={`rounded-xl border p-3 text-left ${show === v ? 'ring-2 ring-emerald-500' : ''} ${VERDICT[v].chip}`}>
            <div className="text-2xl font-bold">{count(v)}</div>
            <div className="text-sm">{VERDICT[v].label}</div>
          </button>
        ))}
      </div>

      <SatPlotMap plots={mapPlots} sel={sel} onSel={pick} tick={tick}
        panelTitle={sel && (() => { const p = data.plots.get(sel); const v = data.v.find((x) => x.plot_id === sel); return (
          <>
            <div className="font-bold text-neutral-900">{p?.plot_name ?? sel}</div>
            <div className="text-xs text-neutral-500">{[p?.farmer_name, p?.subdistrict && `ต.${p.subdistrict}`, p?.district && `อ.${p.district}`, `${(Number(p?.area_rai) || 0).toFixed(1)} ไร่`].filter(Boolean).join(' · ')}</div>
            {v && <div className="mt-1 text-xs"><span className={`mr-1 rounded-full border px-1.5 ${VERDICT[v.verdict].chip}`}>{VERDICT[v.verdict].label}</span>{v.reason}</div>}
          </>); })()}
        panel={sel && (
          <div className="space-y-1">
            <div className="text-xs font-semibold text-emerald-700">ไทม์ไลน์ความเขียวของแปลงนี้ · กดจุดบนกราฟเพื่อดูภาพวันนั้น</div>
            <S2Timeline key={sel} plotId={sel} geojson={data.geo.get(sel)} cycles={data.cyc.get(sel) ?? []} />
          </div>
        )}
        legend={<>
          {ORDER.map((v) => <span key={v} className="inline-flex items-center gap-1"><span className="h-0.5 w-3" style={{ background: VERDICT[v].color }} />{VERDICT[v].label}</span>)}
          <label className="ml-auto inline-flex cursor-pointer items-center gap-1"><input type="checkbox" checked={mapAll} onChange={(e) => setMapAll(e.target.checked)} /> แสดงแปลงที่วาดไว้ทุกแปลง (ไม่ติ๊ก = เฉพาะกลุ่ม "{VERDICT[show].label}")</label>
          <span className="inline-flex items-center gap-1"><span className="h-0.5 w-3" style={{ background: '#475569' }} />ยังไม่มีผลดาวเทียม</span>
          <span>· {mapPlots.length.toLocaleString()} แปลง · กดแปลงเพื่อดูไทม์ไลน์</span>
        </>} />

      <Accuracy checks={data.checks} />

      <div className="rounded-xl border border-neutral-200 bg-white p-4">
        <div className="mb-2 flex flex-wrap items-center gap-2">
          <div className="font-semibold">สุ่มแปลงไปตรวจ (วัดความแม่น)</div>
          <button type="button" onClick={drawSample} className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1 text-sm text-white"><Shuffle size={14} /> สุ่ม 10 แปลง</button>
          <span className="text-xs text-neutral-500">เปิดแปลง แล้วกด "บันทึกผลลงตรวจแปลง" ในส่วนดาวเทียมของแปลงนั้น · แปลงที่สุ่มจะถูกนับเป็นแปลงสุ่มเมื่อเปิดจากลิงก์นี้</span>
        </div>
        {sample.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full text-sm"><tbody>
              {sample.map((id) => { const r = data.v.find((x) => x.plot_id === id)!; return <Row key={id} r={r} random />; })}
            </tbody></table>
          </div>
        )}
      </div>

      <div className="rounded-xl border border-neutral-200 bg-white p-4">
        <div className="mb-2 font-semibold">แปลง{VERDICT[show].label} ({list.length})</div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="text-left text-xs text-neutral-500">
              <th className="pb-1 pr-2 font-medium">แปลง</th><th className="pb-1 pr-2 font-medium">พื้นที่</th>
              <th className="pb-1 pr-2 font-medium">เหตุผล</th><th className="pb-1 pr-2 font-medium">ภาพล่าสุด</th><th className="pb-1 font-medium" />
            </tr></thead>
            <tbody>{list.map((r) => <Row key={r.plot_id} r={r} />)}</tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
