import { Fragment, useMemo, useState } from 'react';
import {
  TrendingUp, TrendingDown, Minus, BarChart3, Search, FileText, Scale, Banknote, Tag, Truck, FlaskConical,
  Scissors, Users, CalendarClock, Target, AlertTriangle,
} from 'lucide-react';
import type { YardSlip, YardTarget } from '@/lib/queries';
import { getKpiSellerLink } from '@/lib/queries';
import { toast } from '@/lib/ui';

// แท็บใบชั่งของลานแบบละเอียด (คุณเบนส์ 25 พ.ย. 2569: ให้ละเอียดแบบหน้า KPI)
// ทุกตัวเลขคำนวณจากชุดใบชั่งเดียวกันที่กรองตามปี → ตัวเลขทุกแท็บย่อยตรงกันเสมอ

type Sub = 'overview' | 'month' | 'year' | 'plant' | 'type' | 'quality' | 'seller' | 'truck' | 'list';
const DAY = 86400000;
const num = (v: unknown) => Number(v) || 0;
const normPlate = (p: string | null | undefined) => String(p ?? '').replace(/[\s\-.]/g, '').toUpperCase();
const fmtT = (t: number) => t.toLocaleString(undefined, { maximumFractionDigits: t < 100 ? 1 : 0 });
const fmtB = (b: number) => Math.round(b).toLocaleString();
const thDay = (s: string | null) => (s ? new Date(s).toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: '2-digit' }) : '-');

type Agg = { key: string; n: number; tons: number; baht: number; kgPriced: number; starchSum: number; starchN: number; last: string; first: string; plates: Set<string> };
function aggregate(rows: YardSlip[], keyOf: (r: YardSlip) => string): Agg[] {
  const m = new Map<string, Agg>();
  for (const r of rows) {
    const k = keyOf(r);
    const o = m.get(k) ?? { key: k, n: 0, tons: 0, baht: 0, kgPriced: 0, starchSum: 0, starchN: 0, last: '', first: '9999', plates: new Set<string>() };
    o.n++; o.tons += num(r.net_kg) / 1000;
    if (r.amount != null) { o.baht += num(r.amount); o.kgPriced += num(r.net_kg); }
    if (r.starch_pct != null && num(r.starch_pct) > 0) { o.starchSum += num(r.starch_pct); o.starchN++; }
    const d = r.slip_date ?? '';
    if (d > o.last) o.last = d;
    if (d && d < o.first) o.first = d;
    const p = normPlate(r.vehicle_plate); if (p) o.plates.add(p);
    m.set(k, o);
  }
  return [...m.values()];
}
const avgPrice = (a: { baht: number; kgPriced: number }) => (a.kgPriced > 0 ? a.baht / a.kgPriced : null);
const avgStarch = (a: { starchSum: number; starchN: number }) => (a.starchN > 0 ? a.starchSum / a.starchN : null);

function Delta({ curr, prev }: { curr: number; prev: number | null | undefined }) {
  if (prev == null || prev === 0) return <Minus size={12} className="text-neutral-300" />;
  const pct = ((curr - prev) / prev) * 100;
  if (Math.abs(pct) < 0.5) return <Minus size={12} className="text-neutral-300" />;
  const up = pct > 0; const Icon = up ? TrendingUp : TrendingDown;
  return <span className={`inline-flex items-center gap-0.5 text-xs ${up ? 'text-emerald-600' : 'text-red-500'}`}><Icon size={12} />{Math.abs(pct).toFixed(0)}%</span>;
}

function Card({ icon: Icon, color, label, value, unit, sub }: { icon: typeof Scale; color: string; label: string; value: string; unit?: string; sub?: string }) {
  return (
    <div className="rounded-xl border border-neutral-200 p-3">
      <div className="flex items-center gap-1.5 text-xs font-medium text-neutral-600"><Icon size={14} style={{ color }} /> {label}</div>
      <div className="mt-1.5 rounded-lg bg-neutral-50 px-2.5 py-1.5">
        <span className="text-xl font-bold tabular-nums" style={{ color }}>{value}</span>
        {unit && <span className="ml-1 text-xs text-neutral-500">{unit}</span>}
        {sub && <div className="text-[11px] text-neutral-400">{sub}</div>}
      </div>
    </div>
  );
}

function Bar({ v, max, color = '#34d399' }: { v: number; max: number; color?: string }) {
  return <div className="h-2.5 flex-1 overflow-hidden rounded bg-neutral-100"><div className="h-full rounded" style={{ width: `${max > 0 ? (v / max) * 100 : 0}%`, backgroundColor: color }} /></div>;
}

// ตารางสรุปกลุ่ม (โรงงาน/ประเภท/ผู้ขาย/รถ) — แถวเดียวกันทุกแท็บ อ่านง่าย
function GroupTable({ rows, label, extra, color, onRow }: { rows: Agg[]; label: string; extra?: (a: Agg) => React.ReactNode; color?: string; onRow?: (a: Agg) => void }) {
  const max = Math.max(1, ...rows.map((r) => r.tons));
  const total = rows.reduce((s, r) => s + r.tons, 0);
  return (
    <div className="overflow-x-auto rounded-xl border border-neutral-200">
      <table className="w-full min-w-[560px] text-sm">
        <thead className="bg-neutral-50 text-left text-xs text-neutral-500">
          <tr><th className="px-3 py-2 font-medium">{label}</th><th className="px-3 py-2 font-medium">สัดส่วน</th><th className="px-3 py-2 text-right font-medium">ตัน</th><th className="px-3 py-2 text-right font-medium">ใบ</th><th className="px-3 py-2 text-right font-medium">บ./กก.</th><th className="px-3 py-2 text-right font-medium">%แป้ง</th><th className="px-3 py-2 text-right font-medium">ล่าสุด</th>{extra && <th />}</tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const p = avgPrice(r), s = avgStarch(r);
            return (
              <tr key={r.key} onClick={onRow ? () => onRow(r) : undefined} className={`border-t border-neutral-100 ${onRow ? 'cursor-pointer hover:bg-emerald-50/50' : ''}`}>
                <td className="max-w-[220px] truncate px-3 py-1.5 font-medium" title={onRow ? `${r.key} · กดเพื่อดูใบชั่ง` : r.key}>{r.key}</td>
                <td className="w-32 px-3 py-1.5"><div className="flex items-center gap-1.5"><Bar v={r.tons} max={max} color={color} /><span className="w-9 text-right text-[11px] text-neutral-400">{total > 0 ? ((r.tons / total) * 100).toFixed(0) : 0}%</span></div></td>
                <td className="px-3 py-1.5 text-right font-semibold tabular-nums">{fmtT(r.tons)}</td>
                <td className="px-3 py-1.5 text-right tabular-nums text-neutral-500">{r.n.toLocaleString()}</td>
                <td className="px-3 py-1.5 text-right tabular-nums">{p != null ? p.toFixed(2) : '-'}</td>
                <td className="px-3 py-1.5 text-right tabular-nums text-neutral-500">{s != null ? s.toFixed(2) : '-'}</td>
                <td className="whitespace-nowrap px-3 py-1.5 text-right text-xs text-neutral-500">{thDay(r.last)}</td>
                {extra && <td className="px-2 py-1.5 text-right" onClick={(e) => e.stopPropagation()}>{extra(r)}</td>}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export default function YardSlipsPanel({ slips, targets, canKpi }: { slips: YardSlip[]; targets: YardTarget[]; canKpi: boolean }) {
  const years = useMemo(() => [...new Set(slips.map((r) => String(r.slip_date ?? '').slice(0, 4)).filter((y) => /^\d{4}$/.test(y)))].sort((a, b) => (a < b ? 1 : -1)), [slips]);
  const [yearSel, setYearSel] = useState('');
  const year = yearSel === '' ? (years[0] ?? 'all') : yearSel;
  const [sub, setSub] = useState<Sub>('overview');
  const [qText, setQText] = useState('');
  const [show, setShow] = useState(100);
  const [opening, setOpening] = useState('');
  // กดแถวในแท็บย่อย → ไปแท็บใบชั่งที่กรองเฉพาะกลุ่มนั้น · กดใบชั่ง → ดูรายละเอียดเต็ม (คุณตั้ม 12 ธ.ค. 69)
  const [drill, setDrill] = useState<{ label: string; fn: (r: YardSlip) => boolean } | null>(null);
  const [slipSel, setSlipSel] = useState<YardSlip | null>(null);
  const goList = (label: string, fn: (r: YardSlip) => boolean) => { setDrill({ label, fn }); setQText(''); setShow(100); setSub('list'); };

  const rows = useMemo(() => (year === 'all' ? slips : slips.filter((r) => String(r.slip_date ?? '').startsWith(year))), [slips, year]);

  const k = useMemo(() => {
    const all = aggregate(rows, () => 'all')[0];
    const dates = [...new Set(rows.map((r) => r.slip_date).filter(Boolean) as string[])].sort();
    const t = dates.map((d) => new Date(d).getTime());
    const span = t.length ? Math.floor((t[t.length - 1] - t[0]) / DAY) + 1 : 0;
    const interval = t.length >= 2 ? (t[t.length - 1] - t[0]) / DAY / (t.length - 1) : null;
    const prodKg = rows.reduce((s, r) => s + num(r.product_kg), 0);
    const dedKg = rows.reduce((s, r) => s + num(r.deduct_kg) + num(r.soil_kg), 0);
    const sellers = new Set(rows.map((r) => r.seller_name).filter(Boolean)).size;
    return { all, dates, span, interval, prodKg, dedKg, sellers };
  }, [rows]);

  const byMonth = useMemo(() => aggregate(rows, (r) => String(r.slip_date ?? '').slice(0, 7)).filter((a) => /^\d{4}-\d{2}$/.test(a.key)).sort((a, b) => (a.key < b.key ? 1 : -1)), [rows]);
  const byYear = useMemo(() => aggregate(slips, (r) => String(r.slip_date ?? '').slice(0, 4)).filter((a) => /^\d{4}$/.test(a.key)).sort((a, b) => (a.key < b.key ? 1 : -1)), [slips]);
  const byPlant = useMemo(() => aggregate(rows, (r) => r.plant || '-').sort((a, b) => b.tons - a.tons), [rows]);
  const byType = useMemo(() => aggregate(rows, (r) => r.product_type || 'ไม่ระบุ').sort((a, b) => b.tons - a.tons), [rows]);
  const bySeller = useMemo(() => aggregate(rows, (r) => r.seller_name || '-').sort((a, b) => b.tons - a.tons), [rows]);
  const byTruck = useMemo(() => aggregate(rows, (r) => normPlate(r.vehicle_plate) || 'ไม่ระบุ').sort((a, b) => b.n - a.n), [rows]);
  const lastAll = slips[0]?.slip_date ?? '';

  // เป้าหมายปี: ปีในตารางอาจเก็บเป็น ค.ศ. หรือ พ.ศ.
  const targetOf = (y: string) => targets.find((t) => String(t.year).trim() === y || String(t.year).trim() === String(Number(y) + 543))?.target_tons ?? null;
  const tgt = year !== 'all' ? targetOf(year) : null;

  // คุณภาพ: ช่วง %แป้ง
  const BINS: [string, number, number, string][] = [['ต่ำกว่า 20', 0, 20, '#ef4444'], ['20–22', 20, 22, '#f97316'], ['22–24', 22, 24, '#f59e0b'], ['24–26', 24, 26, '#a3e635'], ['26–28', 26, 28, '#34d399'], ['28 ขึ้นไป', 28, 999, '#059669']];
  const quality = BINS.map(([label, lo, hi, color]) => {
    const r = rows.filter((x) => x.starch_pct != null && num(x.starch_pct) > 0 && num(x.starch_pct) >= lo && num(x.starch_pct) < hi);
    return { label, color, n: r.length, tons: r.reduce((s, x) => s + num(x.net_kg), 0) / 1000 };
  });
  const starchVals = rows.map((r) => num(r.starch_pct)).filter((v) => v > 0);

  async function openKpi(seller: string) {
    if (opening) return;
    setOpening(seller);
    const tab = window.open('', '_blank');
    if (tab) tab.opener = null;
    try {
      const url = await getKpiSellerLink(seller);
      if (tab) tab.location.href = url; else window.location.href = url;
    } catch (e) {
      tab?.close();
      toast(e instanceof Error ? e.message : 'เปิด KPI ไม่สำเร็จ', 'error');
    } finally { setOpening(''); }
  }
  const kpiBtn = (a: Agg) => canKpi && a.key !== '-' ? (
    <button onClick={() => openKpi(a.key)} disabled={!!opening} title="เปิด KPI Dashboard ของผู้ขายรายนี้"
      className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg bg-sky-600 px-2 py-1 text-[11px] font-medium text-white hover:bg-sky-700 disabled:opacity-60">
      <BarChart3 size={11} /> {opening === a.key ? 'กำลังเปิด…' : 'KPI'}
    </button>
  ) : null;

  if (slips.length === 0) return <div className="text-sm text-neutral-400">ยังไม่มีใบชั่งจาก D365 ของลานนี้ — ตั้งชื่อลานให้ตรงกับ "(ล.xxx)" ในชื่อผู้ขายของ D365 หรือจับคู่ลานในหน้าจับคู่</div>;

  const SUBS: [Sub, string][] = [
    ['overview', 'ภาพรวม'], ['month', 'รายเดือน'], ['year', 'รายปี'], ['plant', 'ตามโรงงาน'], ['type', 'ประเภท'],
    ['quality', 'คุณภาพ (%แป้ง)'], ['seller', `ผู้ขาย (${bySeller.length})`], ['truck', `รถ (${byTruck.length})`], ['list', `ใบชั่ง (${rows.length})`],
  ];
  const ql = qText.trim().toLowerCase();
  const base = drill ? rows.filter(drill.fn) : rows;
  const listRows = ql ? base.filter((r) => [r.slip_id, r.seller_name, r.vehicle_plate, r.plant, r.product_type].some((v) => String(v ?? '').toLowerCase().includes(ql))) : base;
  const p = avgPrice(k.all ?? { baht: 0, kgPriced: 0 });
  const s = avgStarch(k.all ?? { starchSum: 0, starchN: 0 });

  return (
    <div className="space-y-3">
      {/* ตัวกรองปี */}
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-xs text-neutral-500">ปี</span>
        {years.map((y) => (
          <button key={y} onClick={() => setYearSel(y)} className={`rounded-full px-3 py-1 text-xs font-medium ${year === y ? 'bg-emerald-600 text-white' : 'bg-neutral-100 text-neutral-600 hover:bg-neutral-200'}`}>{Number(y) + 543}</button>
        ))}
        <button onClick={() => setYearSel('all')} className={`rounded-full px-3 py-1 text-xs font-medium ${year === 'all' ? 'bg-emerald-600 text-white' : 'bg-neutral-100 text-neutral-600 hover:bg-neutral-200'}`}>ทุกปี</button>
      </div>

      {/* แท็บย่อย */}
      <div className="flex gap-1.5 overflow-x-auto pb-1">
        {SUBS.map(([key, label]) => (
          <button key={key} onClick={() => { setSub(key); setDrill(null); }} className={`shrink-0 rounded-lg px-3 py-1.5 text-xs font-medium ${sub === key ? 'bg-sky-800 text-white' : 'bg-neutral-50 text-neutral-600 hover:bg-neutral-100'}`}>{label}</button>
        ))}
      </div>

      {rows.length === 0 && <div className="text-sm text-neutral-400">ไม่มีใบชั่งในปีที่เลือก</div>}

      {rows.length > 0 && sub === 'overview' && k.all && (
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            <Card icon={FileText} color="#1e3a8a" label="ใบทั้งหมด" value={k.all.n.toLocaleString()} unit={`ใน ${k.span.toLocaleString()} วัน`} />
            <Card icon={Scale} color="#16a34a" label="น้ำหนักสุทธิรวม" value={fmtT(k.all.tons)} unit="ตัน" />
            <Card icon={Banknote} color="#ca8a04" label="มูลค่ารวม" value={fmtB(k.all.baht)} unit="บาท" sub={`${(k.all.baht / 1e6).toFixed(2)} ล้านบาท`} />
            <Card icon={Tag} color="#dc2626" label="ราคาเฉลี่ย" value={p != null ? p.toFixed(2) : '-'} unit="บาท/กก." />
            <Card icon={Truck} color="#0891b2" label="ทะเบียนรถ" value={String(k.all.plates.size)} unit="คัน (ไม่ซ้ำ)" />
            <Card icon={FlaskConical} color="#7c3aed" label="%แป้งเฉลี่ย" value={s != null ? s.toFixed(2) : '-'} unit="%" sub={`${k.all.starchN.toLocaleString()} ใบมีข้อมูล`} />
            <Card icon={Scissors} color="#b45309" label="น้ำหนักที่หัก" value={fmtT(k.dedKg / 1000)} unit="ตัน" sub={k.prodKg > 0 ? `${((k.dedKg / k.prodKg) * 100).toFixed(2)}% ของน้ำหนักสินค้า` : undefined} />
            <Card icon={Users} color="#4f46e5" label="ผู้ขาย" value={String(k.sellers)} unit="ราย" />
            <Card icon={CalendarClock} color="#1e3a8a" label="ส่งห่างเฉลี่ย" value={k.interval != null ? k.interval.toFixed(1) : '-'} unit="วัน ต่อครั้ง" sub={`${k.dates.length} วันที่มีส่ง`} />
          </div>
          {tgt != null && tgt > 0 && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-3">
              <div className="mb-1 flex items-center gap-1.5 text-sm font-semibold text-emerald-800"><Target size={14} /> เป้าหมายปี {Number(year) + 543}: {fmtT(tgt)} ตัน</div>
              <div className="flex items-center gap-2"><Bar v={Math.min(k.all.tons, tgt)} max={tgt} color="#059669" /><span className="text-sm font-bold text-emerald-700">{((k.all.tons / tgt) * 100).toFixed(0)}%</span></div>
            </div>
          )}
          <div className="grid gap-x-6 gap-y-1 rounded-xl border border-neutral-200 p-3 text-sm sm:grid-cols-2">
            <div className="flex justify-between"><span className="text-neutral-500">ส่งครั้งแรก (ช่วงที่เลือก)</span><b>{thDay(k.all.first)}</b></div>
            <div className="flex justify-between"><span className="text-neutral-500">ส่งล่าสุด</span><b>{thDay(k.all.last)}</b></div>
            <div className="flex justify-between gap-2"><span className="text-neutral-500">โรงงาน</span><b className="text-right">{byPlant.map((a) => `${a.key} ${fmtT(a.tons)} ต.`).join(' · ')}</b></div>
            <div className="flex justify-between gap-2"><span className="text-neutral-500">ประเภท</span><b className="text-right">{byType.map((a) => `${a.key} ${fmtT(a.tons)} ต.`).join(' · ')}</b></div>
          </div>
          {lastAll && Date.now() - new Date(lastAll).getTime() > 60 * DAY && (
            <div className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800"><AlertTriangle size={14} /> ลานนี้ไม่ได้ส่งมา {Math.floor((Date.now() - new Date(lastAll).getTime()) / DAY)} วันแล้ว (ล่าสุด {thDay(lastAll)})</div>
          )}
        </div>
      )}

      {rows.length > 0 && sub === 'month' && (
        <div className="overflow-x-auto rounded-xl border border-neutral-200">
          <table className="w-full min-w-[560px] text-sm">
            <thead className="bg-neutral-50 text-left text-xs text-neutral-500"><tr><th className="px-3 py-2 font-medium">เดือน</th><th className="px-3 py-2 font-medium">ตัน</th><th className="px-3 py-2 text-right font-medium">เทียบเดือนก่อน</th><th className="px-3 py-2 text-right font-medium">ใบ</th><th className="px-3 py-2 text-right font-medium">บ./กก.</th><th className="px-3 py-2 text-right font-medium">%แป้ง</th></tr></thead>
            <tbody>
              {(() => { const max = Math.max(1, ...byMonth.map((m) => m.tons)); return byMonth.map((m, i) => {
                const pr = avgPrice(m), st = avgStarch(m);
                return (
                  <tr key={m.key} onClick={() => goList(`เดือน ${new Date(m.key + '-01').toLocaleDateString('th-TH', { month: 'short', year: '2-digit' })}`, (r) => String(r.slip_date ?? '').startsWith(m.key))} title="กดเพื่อดูใบชั่งของเดือนนี้" className="cursor-pointer border-t border-neutral-100 hover:bg-emerald-50/50">
                    <td className="whitespace-nowrap px-3 py-1.5 text-neutral-600">{new Date(m.key + '-01').toLocaleDateString('th-TH', { month: 'short', year: '2-digit' })}</td>
                    <td className="w-52 px-3 py-1.5"><div className="flex items-center gap-2"><Bar v={m.tons} max={max} /><span className="w-12 text-right font-semibold tabular-nums">{fmtT(m.tons)}</span></div></td>
                    <td className="px-3 py-1.5 text-right"><Delta curr={m.tons} prev={byMonth[i + 1]?.tons} /></td>
                    <td className="px-3 py-1.5 text-right tabular-nums text-neutral-500">{m.n}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums">{pr != null ? pr.toFixed(2) : '-'}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums text-neutral-500">{st != null ? st.toFixed(2) : '-'}</td>
                  </tr>
                );
              }); })()}
            </tbody>
          </table>
        </div>
      )}

      {sub === 'year' && (
        <div className="overflow-x-auto rounded-xl border border-neutral-200">
          <table className="w-full min-w-[620px] text-sm">
            <thead className="bg-neutral-50 text-left text-xs text-neutral-500"><tr><th className="px-3 py-2 font-medium">ปี</th><th className="px-3 py-2 text-right font-medium">ตัน</th><th className="px-3 py-2 text-right font-medium">เทียบปีก่อน</th><th className="px-3 py-2 text-right font-medium">ใบ</th><th className="px-3 py-2 text-right font-medium">มูลค่า (บาท)</th><th className="px-3 py-2 text-right font-medium">บ./กก.</th><th className="px-3 py-2 text-right font-medium">%แป้ง</th><th className="px-3 py-2 text-right font-medium">ได้ตามเป้า</th></tr></thead>
            <tbody>
              {byYear.map((y, i) => {
                const t = targetOf(y.key), pr = avgPrice(y), st = avgStarch(y);
                return (
                  <tr key={y.key} onClick={() => { setYearSel(y.key); setSub('overview'); }} className={`cursor-pointer border-t border-neutral-100 hover:bg-neutral-50 ${year === y.key ? 'bg-emerald-50/60' : ''}`}>
                    <td className="px-3 py-1.5 font-medium">{Number(y.key) + 543}</td>
                    <td className="px-3 py-1.5 text-right font-semibold tabular-nums">{fmtT(y.tons)}</td>
                    <td className="px-3 py-1.5 text-right"><Delta curr={y.tons} prev={byYear[i + 1]?.tons} /></td>
                    <td className="px-3 py-1.5 text-right tabular-nums text-neutral-500">{y.n.toLocaleString()}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums">{fmtB(y.baht)}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums">{pr != null ? pr.toFixed(2) : '-'}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums text-neutral-500">{st != null ? st.toFixed(2) : '-'}</td>
                    <td className="px-3 py-1.5 text-right text-xs">{t ? <span className={y.tons >= t ? 'font-semibold text-emerald-700' : 'text-amber-700'}>{((y.tons / t) * 100).toFixed(0)}% ของ {fmtT(t)}</span> : <span className="text-neutral-300">ไม่ได้ตั้ง</span>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <div className="border-t border-neutral-100 px-3 py-1.5 text-[11px] text-neutral-400">แสดงทุกปีเสมอ · กดแถวเพื่อดูภาพรวมของปีนั้น · ตั้งเป้าได้ที่แท็บเป้าหมาย</div>
        </div>
      )}

      {rows.length > 0 && sub === 'plant' && <GroupTable rows={byPlant} label="โรงงาน" color="#0ea5e9" onRow={(a) => goList(`โรงงาน ${a.key}`, (r) => (r.plant || '-') === a.key)} />}
      {rows.length > 0 && sub === 'type' && <GroupTable rows={byType} label="ประเภท" color="#f59e0b" onRow={(a) => goList(`ประเภท ${a.key}`, (r) => (r.product_type || 'ไม่ระบุ') === a.key)} />}

      {rows.length > 0 && sub === 'quality' && (
        <div className="space-y-3">
          <div className="grid grid-cols-3 gap-2">
            <Card icon={FlaskConical} color="#7c3aed" label="เฉลี่ย" value={s != null ? s.toFixed(2) : '-'} unit="%" />
            <Card icon={TrendingDown} color="#ef4444" label="ต่ำสุด" value={starchVals.length ? Math.min(...starchVals).toFixed(2) : '-'} unit="%" />
            <Card icon={TrendingUp} color="#059669" label="สูงสุด" value={starchVals.length ? Math.max(...starchVals).toFixed(2) : '-'} unit="%" />
          </div>
          <div className="rounded-xl border border-neutral-200 p-3">
            <div className="mb-2 text-sm font-semibold">จำนวนใบตามช่วง %แป้ง</div>
            {(() => { const max = Math.max(1, ...quality.map((q) => q.n)); return quality.map((q, qi) => (
              <div key={q.label} onClick={() => { const [, lo, hi] = BINS[qi]; goList(`%แป้ง ${q.label}`, (r) => r.starch_pct != null && num(r.starch_pct) > 0 && num(r.starch_pct) >= lo && num(r.starch_pct) < hi); }}
                title="กดเพื่อดูใบชั่งในช่วงนี้" className="flex cursor-pointer items-center gap-2 rounded py-1 text-sm hover:bg-emerald-50/50">
                <span className="w-20 shrink-0 text-neutral-600">{q.label}</span>
                <Bar v={q.n} max={max} color={q.color} />
                <span className="w-14 shrink-0 text-right font-semibold tabular-nums">{q.n} ใบ</span>
                <span className="w-16 shrink-0 text-right text-xs text-neutral-400">{fmtT(q.tons)} ต.</span>
              </div>
            )); })()}
            {starchVals.length < rows.length && <div className="mt-1 text-[11px] text-neutral-400">{rows.length - starchVals.length} ใบไม่มีค่า %แป้ง</div>}
          </div>
        </div>
      )}

      {rows.length > 0 && sub === 'seller' && (
        <div className="space-y-1.5">
          <GroupTable rows={bySeller} label="ผู้ขาย" color="#6366f1" extra={kpiBtn} onRow={(a) => goList(`ผู้ขาย ${a.key}`, (r) => (r.seller_name || '-') === a.key)} />
          <div className="text-[11px] text-neutral-400">ปุ่ม KPI เปิดหน้าข้อมูลผู้ขายรายนั้นใน KPI Dashboard</div>
        </div>
      )}
      {rows.length > 0 && sub === 'truck' && <GroupTable rows={byTruck} label="ทะเบียนรถ" color="#0891b2" onRow={(a) => goList(`รถ ${a.key}`, (r) => (normPlate(r.vehicle_plate) || 'ไม่ระบุ') === a.key)} />}

      {rows.length > 0 && sub === 'list' && (
        <div className="space-y-2">
          {drill && (
            <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs text-emerald-800">
              <span>เฉพาะ <b>{drill.label}</b> · {base.length.toLocaleString()} ใบ · {fmtT(base.reduce((a, r) => a + num(r.net_kg), 0) / 1000)} ตัน</span>
              <button onClick={() => setDrill(null)} className="ml-auto rounded-md border border-emerald-300 bg-white px-2 py-0.5 font-medium hover:bg-emerald-100">ดูทั้งหมด</button>
            </div>
          )}
          <label className="flex items-center gap-2 rounded-lg border border-neutral-300 px-3 py-1.5">
            <Search size={14} className="text-neutral-400" />
            <input value={qText} onChange={(e) => { setQText(e.target.value); setShow(100); }} placeholder="ค้นหาเลขใบชั่ง ผู้ขาย ทะเบียนรถ" className="w-full bg-transparent text-sm outline-none" />
          </label>
          <div className="overflow-x-auto rounded-xl border border-neutral-200">
            <table className="w-full min-w-[760px] text-sm">
              <thead className="bg-neutral-50 text-left text-xs text-neutral-500"><tr><th className="px-3 py-2 font-medium">วันที่</th><th className="px-3 py-2 font-medium">ผู้ขาย</th><th className="px-3 py-2 font-medium">ทะเบียน</th><th className="px-3 py-2 font-medium">โรงงาน · ประเภท</th><th className="px-3 py-2 text-right font-medium">สุทธิ กก.</th><th className="px-3 py-2 text-right font-medium">หัก กก.</th><th className="px-3 py-2 text-right font-medium">%แป้ง</th><th className="px-3 py-2 text-right font-medium">บ./กก.</th><th className="px-3 py-2 text-right font-medium">บาท</th></tr></thead>
              <tbody>
                {listRows.slice(0, show).map((r) => (
                  <tr key={r.slip_id} onClick={() => setSlipSel(r)} className="cursor-pointer border-t border-neutral-100 hover:bg-emerald-50/50" title={`${r.slip_id} · กดเพื่อดูรายละเอียด`}>
                    <td className="whitespace-nowrap px-3 py-1.5">{thDay(r.slip_date)}</td>
                    <td className="max-w-[200px] truncate px-3 py-1.5">{r.seller_name ?? '-'}</td>
                    <td className="whitespace-nowrap px-3 py-1.5 text-neutral-600">{r.vehicle_plate ?? '-'}</td>
                    <td className="whitespace-nowrap px-3 py-1.5 text-xs text-neutral-500">{[r.plant, r.product_type].filter(Boolean).join(' · ') || '-'}</td>
                    <td className="px-3 py-1.5 text-right font-medium tabular-nums">{num(r.net_kg).toLocaleString()}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums text-neutral-500">{(num(r.deduct_kg) + num(r.soil_kg)).toLocaleString()}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums text-neutral-500">{r.starch_pct ?? '-'}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums">{r.price_per_kg != null ? num(r.price_per_kg).toFixed(2) : '-'}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums">{r.amount != null ? fmtB(num(r.amount)) : '-'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex items-center justify-between text-xs text-neutral-500">
            <span>แสดง {Math.min(show, listRows.length).toLocaleString()} จาก {listRows.length.toLocaleString()} ใบ</span>
            {show < listRows.length && <button onClick={() => setShow((n) => n + 200)} className="rounded-lg border px-3 py-1 hover:bg-neutral-50">แสดงเพิ่ม</button>}
          </div>
        </div>
      )}
      {slipSel && <SlipModal s={slipSel} onClose={() => setSlipSel(null)} />}
    </div>
  );
}

function SlipModal({ s, onClose }: { s: YardSlip; onClose: () => void }) {
  const kg = (v: number | null) => (v == null ? '-' : `${num(v).toLocaleString()} กก.`);
  const tm = (v: string | null) => (v ? new Date(v).toLocaleString('th-TH', { day: 'numeric', month: 'short', year: '2-digit', hour: '2-digit', minute: '2-digit' }) : '-');
  const rowsA: [string, string][] = [
    ['เลขใบชั่ง', s.slip_id], ['วันที่', thDay(s.slip_date)], ['โรงงาน', s.plant ?? '-'], ['ผู้ขาย', s.seller_name ?? '-'],
    ['ทะเบียนรถ', s.vehicle_plate ?? '-'], ['ประเภท', s.product_type ?? '-'], ['สินค้า', [s.product_code, s.product_name].filter(Boolean).join(' · ') || '-'],
    ['เวลาเข้า', tm(s.time_in)], ['เวลาออก', tm(s.time_out)],
  ];
  const deduct = num(s.deduct_kg) + num(s.soil_kg);
  const w: [string, string, string?][] = [
    ['น้ำหนักรถเข้า', kg(s.gross_kg)], ['น้ำหนักรถออก', kg(s.tare_kg)], ['น้ำหนักสินค้า', kg(s.product_kg)],
    ['หักสิ่งเจือปน', kg(s.deduct_kg), 'text-amber-700'], ['หักดิน', kg(s.soil_kg), 'text-amber-700'], ['น้ำหนักสุทธิ', kg(s.net_kg), 'font-bold text-emerald-700'],
  ];
  return (
    <div className="fixed inset-0 z-[1100] flex items-center justify-center bg-black/40 p-3" onClick={onClose}>
      <div className="max-h-[90vh] w-full max-w-lg overflow-auto rounded-2xl bg-white p-4 shadow-xl" onClick={(e) => e.stopPropagation()}>
        <div className="mb-3 flex items-start gap-2">
          <div className="min-w-0 flex-1">
            <div className="text-xs text-neutral-500">ใบชั่ง</div>
            <div className="truncate text-lg font-extrabold text-neutral-900">{s.slip_id}</div>
          </div>
          <button onClick={onClose} aria-label="ปิด" className="rounded-lg px-2 py-1 text-neutral-500 hover:bg-neutral-100">ปิด</button>
        </div>
        <div className="grid grid-cols-[7rem_1fr] gap-x-3 gap-y-1 text-sm">
          {rowsA.map(([l, v]) => <Fragment key={l}><span className="text-neutral-500">{l}</span><span className="break-words font-medium text-neutral-900">{v}</span></Fragment>)}
        </div>
        <div className="mt-3 rounded-xl border border-neutral-200 p-3">
          <div className="mb-1.5 flex items-center gap-1.5 text-sm font-semibold"><Scale size={14} className="text-emerald-600" /> น้ำหนัก</div>
          <div className="grid grid-cols-[1fr_auto] gap-y-1 text-sm">
            {w.map(([l, v, c]) => <Fragment key={l}><span className="text-neutral-500">{l}</span><span className={`text-right tabular-nums ${c ?? ''}`}>{v}</span></Fragment>)}
          </div>
          {num(s.product_kg) > 0 && deduct > 0 && <div className="mt-1 text-[11px] text-neutral-400">หักรวม {deduct.toLocaleString()} กก. ({((deduct / num(s.product_kg)) * 100).toFixed(1)}% ของน้ำหนักสินค้า)</div>}
        </div>
        <div className="mt-3 grid grid-cols-3 gap-2">
          <div className="rounded-xl border border-neutral-200 p-2"><div className="text-[11px] text-neutral-500">%แป้ง</div><div className="text-lg font-bold">{s.starch_pct ?? '-'}</div></div>
          <div className="rounded-xl border border-neutral-200 p-2"><div className="text-[11px] text-neutral-500">บาท/กก.</div><div className="text-lg font-bold">{s.price_per_kg != null ? num(s.price_per_kg).toFixed(2) : '-'}</div></div>
          <div className="rounded-xl border border-neutral-200 p-2"><div className="text-[11px] text-neutral-500">มูลค่า (บาท)</div><div className="text-lg font-bold">{s.amount != null ? fmtB(num(s.amount)) : '-'}</div></div>
        </div>
      </div>
    </div>
  );
}
