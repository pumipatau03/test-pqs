import { useMemo, useState } from 'react';
import { Satellite, ChevronDown, ChevronRight, ClipboardCheck } from 'lucide-react';
import { useAsync } from '@/lib/useAsync';
import {
  getS2Obs, getS2Verdict, getFieldChecks, addFieldCheck, isRandom, thumbUrl, thDate,
  CLEAR, GREEN, BARE, VERDICT, STATE, SEEN, type FieldSeen, type S2Obs,
} from '@/lib/s2';

// กราฟความเขียว + ภาพดาวเทียม Sentinel-2 ของแปลงนี้ (คุณตั้ม 11 ธ.ค. 69)
// ค่ามาจากงานบน Server ทุกวัน · กดจุดบนกราฟเพื่อดูภาพวันนั้น · บันทึกผลลงตรวจแปลงได้ (ใช้วัดความแม่น)

type Cyc = { plant_type: string | null; start_date: string | null; harvest_date: string | null };

export function bboxOf(geojson: unknown): [number, number, number, number] | null {
  const xs: number[] = [], ys: number[] = [];
  const walk = (c: unknown) => {
    if (Array.isArray(c) && typeof c[0] === 'number' && typeof c[1] === 'number') { xs.push(c[0]); ys.push(c[1]); return; }
    if (Array.isArray(c)) c.forEach(walk);
  };
  const g = geojson as { type?: string; geometry?: { coordinates?: unknown }; coordinates?: unknown; features?: { geometry?: { coordinates?: unknown } }[] } | null;
  if (!g) return null;
  if (g.features) g.features.forEach((f) => walk(f.geometry?.coordinates));
  else walk(g.geometry?.coordinates ?? g.coordinates);
  if (!xs.length) return null;
  const pad = 0.0015;
  return [Math.min(...xs) - pad, Math.min(...ys) - pad, Math.max(...xs) + pad, Math.max(...ys) + pad];
}

// วงขอบนอกของแปลง [lng,lat][] ทุกวง (Polygon / MultiPolygon / Feature / FeatureCollection)
function ringsOf(geojson: unknown): [number, number][][] {
  const out: [number, number][][] = [];
  const geom = (g: { type?: string; coordinates?: unknown } | undefined) => {
    if (!g?.coordinates) return;
    if (g.type === 'Polygon') out.push((g.coordinates as [number, number][][])[0]);
    else if (g.type === 'MultiPolygon') (g.coordinates as [number, number][][][]).forEach((p) => out.push(p[0]));
  };
  const g = geojson as { type?: string; geometry?: { type?: string; coordinates?: unknown }; coordinates?: unknown; features?: { geometry?: { type?: string; coordinates?: unknown } }[] } | null;
  if (!g) return out;
  if (g.features) g.features.forEach((f) => geom(f.geometry));
  else geom(g.geometry ?? (g as { type?: string; coordinates?: unknown }));
  return out;
}

const W = 520, H = 150, PL = 30, PR = 8, PT = 8, PB = 20;

function Chart({ obs, cycles, sel, onSel }: { obs: S2Obs[]; cycles: Cyc[]; sel: string | null; onSel: (d: string) => void }) {
  const clear = obs.filter((o) => o.ndvi != null && o.cloud_frac < CLEAR);
  if (!clear.length) return <div className="py-2 text-xs text-neutral-500">ยังไม่มีภาพที่เมฆน้อยพอ</div>;
  const t = (d: string) => new Date(`${d}T00:00:00`).getTime();
  const t0 = t(obs[0].obs_date), t1 = Math.max(t(obs[obs.length - 1].obs_date), t0 + 86400000);
  const x = (d: string) => PL + ((t(d) - t0) / (t1 - t0)) * (W - PL - PR);
  const y = (v: number) => PT + (1 - Math.max(-0.1, Math.min(1, v)) / 1) * (H - PT - PB);
  const path = clear.map((o, i) => `${i ? 'L' : 'M'}${x(o.obs_date).toFixed(1)},${y(o.ndvi!).toFixed(1)}`).join('');
  const years = [...new Set(obs.map((o) => o.obs_date.slice(0, 4)))];
  const inRange = (d: string | null) => d && t(d) >= t0 && t(d) <= t1;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label="กราฟความเขียวของแปลงจากดาวเทียม">
      <rect x={PL} y={y(1)} width={W - PL - PR} height={y(GREEN) - y(1)} fill="#16a34a" opacity={0.06} />
      <rect x={PL} y={y(BARE)} width={W - PL - PR} height={y(-0.1) - y(BARE)} fill="#a16207" opacity={0.07} />
      {[0, 0.25, 0.5, 0.75].map((v) => (
        <g key={v}>
          <line x1={PL} x2={W - PR} y1={y(v)} y2={y(v)} stroke="#e5e5e5" strokeWidth={0.5} />
          <text x={PL - 4} y={y(v) + 3} fontSize={9} textAnchor="end" fill="#a3a3a3">{v.toFixed(2)}</text>
        </g>
      ))}
      {years.map((yr) => inRange(`${yr}-01-01`) && (
        <text key={yr} x={x(`${yr}-01-01`) + 2} y={H - 6} fontSize={9} fill="#a3a3a3">{Number(yr) + 543}</text>
      ))}
      {cycles.map((c, i) => (
        <g key={i}>
          {inRange(c.start_date) && <><line x1={x(c.start_date!)} x2={x(c.start_date!)} y1={PT} y2={H - PB} stroke="#2563eb" strokeDasharray="3 2" strokeWidth={1} />
            <text x={x(c.start_date!) + 2} y={PT + 8} fontSize={9} fill="#2563eb">ปลูก</text></>}
          {inRange(c.harvest_date) && <><line x1={x(c.harvest_date!)} x2={x(c.harvest_date!)} y1={PT} y2={H - PB} stroke="#c2410c" strokeDasharray="3 2" strokeWidth={1} />
            <text x={x(c.harvest_date!) + 2} y={PT + 8} fontSize={9} fill="#c2410c">กำหนดเก็บ</text></>}
        </g>
      ))}
      <path d={path} fill="none" stroke="#16a34a" strokeWidth={1.5} />
      {clear.map((o) => (
        <circle key={o.obs_date} cx={x(o.obs_date)} cy={y(o.ndvi!)} r={o.obs_date === sel ? 4.5 : 2.5}
          fill={o.obs_date === sel ? '#0f172a' : '#16a34a'} className="cursor-pointer" onClick={() => onSel(o.obs_date)}>
          <title>{thDate(o.obs_date)} · ความเขียว {o.ndvi!.toFixed(2)}</title>
        </circle>
      ))}
    </svg>
  );
}

function CheckForm({ plotId, onSaved, verdict }: { plotId: string; onSaved: () => void; verdict: Awaited<ReturnType<typeof getS2Verdict>> }) {
  const [seen, setSeen] = useState<FieldSeen | ''>('');
  const [note, setNote] = useState('');
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  return (
    <div className="space-y-1.5 rounded-lg border border-neutral-200 p-2 text-xs">
      <div className="font-medium">บันทึกผลลงตรวจแปลง</div>
      <div className="flex flex-wrap gap-1">
        {(Object.keys(SEEN) as FieldSeen[]).map((k) => (
          <button key={k} type="button" onClick={() => setSeen(k)}
            className={`rounded-full border px-2 py-0.5 ${seen === k ? 'border-emerald-600 bg-emerald-600 text-white' : 'border-neutral-200 hover:bg-neutral-50'}`}>{SEEN[k]}</button>
        ))}
      </div>
      <div className="flex gap-1">
        <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="rounded border border-neutral-200 px-1.5 py-0.5" />
        <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="หมายเหตุ (ถ้ามี)" className="min-w-0 flex-1 rounded border border-neutral-200 px-1.5 py-0.5" />
        <button type="button" disabled={!seen || busy}
          onClick={async () => {
            setBusy(true); setErr('');
            try { await addFieldCheck(verdict, plotId, seen as FieldSeen, note, isRandom(plotId) ? 'random' : 'list', date); setSeen(''); setNote(''); onSaved(); }
            catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
            setBusy(false);
          }}
          className="rounded bg-emerald-600 px-2 py-0.5 text-white disabled:opacity-40">บันทึก</button>
      </div>
      {err && <div className="text-red-600">{err}</div>}
    </div>
  );
}

export function S2Timeline({ plotId, geojson, cycles }: { plotId: string; geojson: unknown; cycles: Cyc[] }) {
  const [reload, setReload] = useState(0);
  const { data, loading, error } = useAsync(async () => ({
    obs: await getS2Obs(plotId), v: await getS2Verdict(plotId), checks: await getFieldChecks(plotId),
  }), [plotId, reload]);
  const bbox = useMemo(() => bboxOf(geojson), [geojson]);
  const [sel, setSel] = useState<string | null>(null);
  const [loadedSrc, setLoadedSrc] = useState('');
  if (loading && !data) return <div className="py-2 text-xs text-neutral-400">กำลังโหลดข้อมูลดาวเทียม…</div>;
  if (error) return <div className="py-2 text-xs text-red-600">โหลดไม่สำเร็จ: {error}</div>;
  if (!data?.obs.length) return <div className="py-2 text-xs text-neutral-500">ยังไม่มีข้อมูลดาวเทียมของแปลงนี้ · ระบบดึงภาพใหม่ทุกวันอัตโนมัติ</div>;
  const { obs, v, checks } = data;
  const cas = cycles.filter((c) => (c.plant_type ?? '').includes('มัน'));
  const clear = obs.filter((o) => o.ndvi != null && o.cloud_frac < CLEAR);
  const cur = sel ? obs.find((o) => o.obs_date === sel) : clear[clear.length - 1];
  return (
    <div className="space-y-2 pt-1 text-xs">
      {v && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className={`rounded-full border px-2 py-0.5 font-medium ${VERDICT[v.verdict].chip}`}>{VERDICT[v.verdict].label}</span>
          <span className="text-neutral-600">{v.reason}</span>
        </div>
      )}
      {v?.sat_state && v.last_obs_date && (
        <div className="text-neutral-500">ภาพล่าสุด {thDate(v.last_obs_date)}: {STATE[v.sat_state]} (ความเขียว {Number(v.last_ndvi).toFixed(2)})</div>
      )}
      <Chart obs={obs} cycles={cas} sel={cur?.obs_date ?? null} onSel={setSel} />
      {cur && bbox && (
        <figure className="space-y-1">
          <div className="relative aspect-square w-full max-w-[320px]">
            {loadedSrc !== thumbUrl(cur.item_id, bbox) && (
              <div className="absolute inset-0 flex items-center justify-center rounded-lg bg-neutral-100 text-neutral-400">กำลังโหลดภาพ (ราว 10 วินาที)…</div>
            )}
            <img src={thumbUrl(cur.item_id, bbox)} alt={`ภาพดาวเทียมแปลงนี้ วันที่ ${thDate(cur.obs_date)}`} loading="lazy"
              onLoad={(e) => setLoadedSrc(e.currentTarget.src)}
              className="h-full w-full rounded-lg border border-neutral-200 bg-neutral-100 object-fill" />
            <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="pointer-events-none absolute inset-0 h-full w-full">
              {ringsOf(geojson).map((r, i) => (
                <polygon key={i} fill="none" stroke="#facc15" strokeWidth={0.8} vectorEffect="non-scaling-stroke"
                  points={r.map(([x, y]) => `${((x - bbox[0]) / (bbox[2] - bbox[0])) * 100},${((bbox[3] - y) / (bbox[3] - bbox[1])) * 100}`).join(' ')} />
              ))}
            </svg>
          </div>
          <figcaption className="text-neutral-500">ภาพสีจริง {thDate(cur.obs_date)} · ความเขียว {cur.ndvi?.toFixed(2) ?? '-'} · กดจุดบนกราฟเพื่อเปลี่ยนวัน</figcaption>
        </figure>
      )}
      <p className="text-[11px] leading-snug text-neutral-400">
        ความเขียว (NDVI) จากดาวเทียม Sentinel-2 ความละเอียด 10 ม. ทุก ~5 วัน · ใช้เฉพาะวันที่เมฆบังแปลงไม่ถึง 5% ({clear.length} จาก {obs.length} วัน) ·
        แถบเขียว = มันโตเต็มที่ ({GREEN.toFixed(2)} ขึ้นไป) · แถบน้ำตาล = ดินเปล่า/ขุดแล้ว ({BARE.toFixed(2)} ลงไป)
      </p>
      <CheckForm plotId={plotId} verdict={v} onSaved={() => setReload((r) => r + 1)} />
      {checks.length > 0 && (
        <div className="space-y-0.5">
          <div className="flex items-center gap-1 font-medium text-neutral-600"><ClipboardCheck size={13} /> ผลลงตรวจที่บันทึกแล้ว</div>
          {checks.map((c) => (
            <div key={c.check_id} className="text-neutral-600">{thDate(c.check_date)} · {SEEN[c.seen]}{c.note ? ` · ${c.note}` : ''} <span className="text-neutral-400">({c.created_by})</span></div>
          ))}
        </div>
      )}
    </div>
  );
}

export default function S2PlotPanel({ plotId, geojson, cycles }: { plotId: string; geojson: unknown; cycles: Cyc[] }) {
  const [open, setOpen] = useState(false);
  if (!bboxOf(geojson)) return null;
  return (
    <div>
      <button type="button" onClick={() => setOpen((o) => !o)} className="flex w-full items-center gap-1.5 text-left font-semibold text-emerald-700">
        <Satellite size={15} /> ความเขียวจากดาวเทียม Sentinel-2
        <span className="ml-auto text-neutral-400">{open ? <ChevronDown size={16} /> : <ChevronRight size={16} />}</span>
      </button>
      {open && <S2Timeline plotId={plotId} geojson={geojson} cycles={cycles} />}
    </div>
  );
}
