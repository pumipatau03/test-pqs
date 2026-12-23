import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { CalendarRange, ListChecks, Search, Sprout, Warehouse } from 'lucide-react';
import { useAsync } from '@/lib/useAsync';
import { getCassavaKindSellers, getCassavaYearCompare, getLanYardSeries, type KindSellerRow, type YearCompareRow } from '@/lib/queries';

// หน้าที่มาหัวมัน · ส่วนเทียบทุกปี (คุณตั้ม 16 ธ.ค. 69)
// "มันไร่" = เกษตรกรส่งตรงเข้าโรงงาน · "มันลาน" = ผ่านลานรวบรวม (แยกจากประเภทสินค้าในใบชั่ง)
// ส่วนนี้ไม่ขึ้นกับตัวกรองปี/เดือน — แสดงทุกปีที่มีข้อมูล (ตั้งแต่ 2566/2023)

const MONTHS = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
const YEAR_COLORS = ['#a3a3a3', '#0284c7', '#d97706', '#059669', '#7c3aed', '#db2777'];
const NOW = new Date();
const CUR_Y = NOW.getFullYear();
// เทียบช่วงเดียวกัน ใช้เฉพาะเดือนที่จบแล้ว (เดือนนี้ยังไม่ครบ) · ม.ค. ใช้ ม.ค. ไปก่อน
const CUR_M = Math.max(1, NOW.getMonth());
const fmtT = (t: number) => Math.round(t).toLocaleString();
const yc = (years: number[], y: number) => YEAR_COLORS[Math.max(0, years.indexOf(y)) % YEAR_COLORS.length];
const be = (y: number) => y + 543;
const KIND_LABEL: Record<string, string> = { 'มันลาน': 'มันลาน', 'มันไร่': 'มันไร่' };

function Chg({ a, b }: { a: number; b: number }) {
  if (!(b > 0)) return <span className="text-neutral-300">—</span>;
  const p = ((a - b) / b) * 100;
  const cls = p > 3 ? 'text-emerald-700' : p < -3 ? 'text-red-600' : 'text-neutral-500';
  return <span className={`tabular-nums ${cls}`}>{p > 0 ? '+' : ''}{p.toFixed(0)}%</span>;
}

function YearLegend({ years }: { years: number[] }) {
  return (
    <div className="flex flex-wrap gap-3 text-xs">
      {years.map((y) => (
        <span key={y} className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm" style={{ background: yc(years, y) }} /> ปี {y} ({be(y)}){y === CUR_Y ? ' ถึงปัจจุบัน' : ''}
        </span>
      ))}
    </div>
  );
}

// ---------- 1) เทียบทุกปี: ตาราง + กราฟรายเดือนแยกสีตามปี ----------
export function YearCompare({ plant, kind }: { plant: string; kind: string }) {
  const { data, loading, error } = useAsync(() => getCassavaYearCompare(plant), [plant]);
  const rows = useMemo(() => (data ?? []).filter((r) => r.y >= 2023), [data]);
  const years = useMemo(() => [...new Set(rows.map((r) => r.y))].sort((a, b) => a - b), [rows]);
  const kinds = kind ? [kind] : ['มันลาน', 'มันไร่'];

  const year = (k: string | null, y: number, f: keyof YearCompareRow) =>
    rows.filter((r) => r.m === 0 && r.y === y && (k == null ? kinds.includes(r.kind) : r.kind === k)).reduce((s, r) => s + (r[f] as number), 0);
  const month = (y: number, m: number) =>
    rows.filter((r) => r.m === m && r.y === y && kinds.includes(r.kind)).reduce((s, r) => s + r.tons, 0);
  // ช่วงเดียวกัน: ม.ค. ถึงเดือนปัจจุบัน (ปีนี้ยังไม่จบ)
  const ytd = (k: string | null, y: number) =>
    rows.filter((r) => r.m >= 1 && r.m <= CUR_M && r.y === y && (k == null ? kinds.includes(r.kind) : r.kind === k)).reduce((s, r) => s + r.tons, 0);

  const maxM = Math.max(1, ...years.flatMap((y) => MONTHS.map((_, i) => month(y, i + 1))));
  const lines = useMemo(() => {
    const out: string[] = [];
    for (const k of kinds) {
      const ys = years.filter((y) => y < CUR_Y);
      for (let i = 1; i < ys.length; i++) {
        const a = year(k, ys[i], 'tons'), b = year(k, ys[i - 1], 'tons');
        if (b > 0) out.push(`${k} ปี ${ys[i]} ${a >= b ? 'เพิ่ม' : 'ลด'} ${Math.abs(((a - b) / b) * 100).toFixed(0)}% จากปี ${ys[i - 1]} (${fmtT(b)} → ${fmtT(a)} ตัน)`);
      }
      if (years.includes(CUR_Y) && years.includes(CUR_Y - 1)) {
        const a = ytd(k, CUR_Y), b = ytd(k, CUR_Y - 1);
        if (b > 0) out.push(`${k} ปีนี้ (ม.ค.–${MONTHS[CUR_M - 1]}) ${a >= b ? 'มากกว่า' : 'น้อยกว่า'}ช่วงเดียวกันปีก่อน ${Math.abs(((a - b) / b) * 100).toFixed(0)}% (${fmtT(b)} → ${fmtT(a)} ตัน)`);
      }
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, kind]);

  return (
    <section className="mb-4 rounded-2xl border border-neutral-200 bg-white p-4 shadow-sm">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 font-extrabold text-neutral-900"><CalendarRange size={18} className="text-emerald-600" /> เทียบทุกปีที่มีข้อมูล{kind ? ` — ${kind}` : ' — มันลาน และ มันไร่'}</h2>
        <YearLegend years={years} />
      </div>
      {error && <div className="mb-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">โหลดไม่สำเร็จ: {error}</div>}
      {loading ? <div className="p-6 text-center text-sm text-neutral-400">กำลังโหลด…</div> : (
        <>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] text-sm">
              <thead className="bg-neutral-50 text-xs text-neutral-600">
                <tr>
                  <th className="px-2 py-2 text-left font-bold">ประเภท</th>
                  {years.map((y) => (
                    <th key={y} className="px-2 py-2 text-right font-bold">
                      <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-sm" style={{ background: yc(years, y) }} />{y}{y === CUR_Y ? '*' : ''}</span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {[...kinds, ...(kinds.length > 1 ? [null] : [])].map((k) => (
                  <tr key={k ?? 'all'} className={`border-t border-neutral-100 ${k == null ? 'bg-neutral-50 font-bold' : ''}`}>
                    <td className="px-2 py-2 font-semibold text-neutral-800">
                      {k == null ? 'รวม' : KIND_LABEL[k]}
                      <div className="text-[11px] font-normal text-neutral-400">ตัน · เทียบปีก่อน · ผู้ส่ง</div>
                    </td>
                    {years.map((y, i) => (
                      <td key={y} className="px-2 py-2 text-right align-top">
                        <div className="font-bold tabular-nums text-neutral-900">{fmtT(year(k, y, 'tons'))}</div>
                        <div className="text-xs">{i > 0 ? (y === CUR_Y ? <span title="เทียบช่วงเดียวกันปีก่อน"><Chg a={ytd(k, y)} b={ytd(k, years[i - 1])} /> <span className="text-neutral-400">ช่วงเดียวกัน</span></span> : <Chg a={year(k, y, 'tons')} b={year(k, years[i - 1], 'tons')} />) : <span className="text-neutral-300">—</span>}</div>
                        {k != null && <div className="text-[11px] text-neutral-500 tabular-nums">{year(k, y, 'sellers').toLocaleString()} ราย</div>}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-1 text-[11px] text-neutral-500">* ปี {CUR_Y} ยังไม่จบปี — เปอร์เซ็นต์ของปีนี้เทียบช่วงเดียวกัน (ม.ค.–{MONTHS[CUR_M - 1]}) ของปีก่อน · ผู้ส่งนับรายไม่ซ้ำในปี</p>

          <div className="mt-4">
            <div className="mb-1 text-sm font-bold text-neutral-800">ตันรายเดือน แต่ละปี{kind ? ` (${kind})` : ' (มันลาน + มันไร่)'}</div>
            <div className="overflow-x-auto">
              <div className="flex min-w-[640px] items-end gap-2 border-b border-neutral-200 pb-1" style={{ height: 200 }}>
                {MONTHS.map((mn, i) => (
                  <div key={mn} className="flex h-full flex-1 items-end justify-center gap-[2px]">
                    {years.map((y) => {
                      const v = month(y, i + 1);
                      return <div key={y} title={`${mn} ${y}: ${fmtT(v)} ตัน`} className="w-full max-w-[14px] rounded-t-sm" style={{ height: `${(v / maxM) * 100}%`, minHeight: v > 0 ? 2 : 0, background: yc(years, y) }} />;
                    })}
                  </div>
                ))}
              </div>
              <div className="flex min-w-[640px] gap-2 pt-1 text-center text-[11px] text-neutral-500">
                {MONTHS.map((mn) => <div key={mn} className="flex-1">{mn}</div>)}
              </div>
            </div>
          </div>

          {lines.length > 0 && (
            <div className="mt-3 rounded-xl bg-emerald-50 px-3 py-2 text-xs text-emerald-900">
              <div className="mb-1 font-bold">แนวโน้มแต่ละปี</div>
              <ul className="list-disc space-y-0.5 pl-4">{lines.map((l) => <li key={l}>{l}</li>)}</ul>
            </div>
          )}
        </>
      )}
    </section>
  );
}

// ---------- 2) มันไร่: ใครส่งบ้าง ----------
type FarmFilter = 'all' | 'cur' | 'new' | 'gone';
export function FarmSellers({ plant }: { plant: string }) {
  const { data, loading, error } = useAsync(() => getCassavaKindSellers('มันไร่', plant), [plant]);
  const rows = data ?? [];
  const years = useMemo(() => [...new Set(rows.flatMap((r) => Object.keys(r.tons_by_year).map(Number)))].sort((a, b) => a - b), [rows]);
  const lastY = years[years.length - 1] ?? CUR_Y;
  const firstY = (r: KindSellerRow) => Math.min(...Object.keys(r.tons_by_year).map(Number));
  const has = (r: KindSellerRow, y: number) => (r.tons_by_year[String(y)] ?? 0) > 0;
  const [text, setText] = useState('');
  const [f, setF] = useState<FarmFilter>('all');
  const [limit, setLimit] = useState(50);

  const stats = useMemo(() => years.map((y) => {
    const inY = rows.filter((r) => has(r, y));
    const tons = inY.reduce((s, r) => s + (r.tons_by_year[String(y)] ?? 0), 0);
    const top = [...inY].sort((a, b) => (b.tons_by_year[String(y)] ?? 0) - (a.tons_by_year[String(y)] ?? 0)).slice(0, 20)
      .reduce((s, r) => s + (r.tons_by_year[String(y)] ?? 0), 0);
    return {
      y, sellers: inY.length, tons,
      fresh: inY.filter((r) => firstY(r) === y).length,
      kept: inY.filter((r) => has(r, y - 1)).length,
      gone: rows.filter((r) => has(r, y - 1) && !has(r, y)).length,
      small: inY.filter((r) => (r.tons_by_year[String(y)] ?? 0) < 10).length,
      top20: tons > 0 ? (top / tons) * 100 : 0,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [rows, years]);

  const list = useMemo(() => {
    const t = text.trim().toLowerCase();
    return rows.filter((r) => {
      if (t && !r.seller_name.toLowerCase().includes(t)) return false;
      if (f === 'cur') return has(r, lastY);
      if (f === 'new') return firstY(r) === lastY;
      if (f === 'gone') return has(r, lastY - 1) && !has(r, lastY);
      return true;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, text, f, lastY]);

  const status = (r: KindSellerRow) =>
    firstY(r) === lastY ? { t: 'รายใหม่ปีนี้', c: 'bg-sky-50 text-sky-700' }
      : has(r, lastY) ? { t: 'ยังส่งอยู่', c: 'bg-emerald-50 text-emerald-700' }
        : has(r, lastY - 1) ? { t: 'หยุดส่งปีนี้', c: 'bg-red-50 text-red-700' }
          : { t: `ส่งล่าสุดปี ${Math.max(...Object.keys(r.tons_by_year).map(Number))}`, c: 'bg-neutral-100 text-neutral-600' };

  const FILTERS: { v: FarmFilter; label: string }[] = [
    { v: 'all', label: `ทั้งหมด ${rows.length.toLocaleString()}` },
    { v: 'cur', label: `ส่งปี ${lastY}` },
    { v: 'new', label: `รายใหม่ปี ${lastY}` },
    { v: 'gone', label: `หยุดส่งปี ${lastY}` },
  ];

  return (
    <section className="mb-4 rounded-2xl border border-neutral-200 bg-white p-4 shadow-sm">
      <h2 className="mb-1 flex items-center gap-2 font-extrabold text-neutral-900"><Sprout size={18} className="text-amber-600" /> มันไร่ — เกษตรกรที่ส่งตรงเข้าโรงงาน มีใครบ้าง</h2>
      <p className="mb-3 text-xs text-neutral-500">จากชื่อผู้ขายในใบชั่งประเภท “มันไร่” ทุกปีที่มีข้อมูล · ยังไม่มีพื้นที่ (ใบชั่งไม่มีที่อยู่) — ถ้าจับคู่กับทะเบียนเกษตรกรได้จะรู้พื้นที่เพิ่ม</p>
      {error && <div className="mb-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">โหลดไม่สำเร็จ: {error}</div>}
      {loading ? <div className="p-6 text-center text-sm text-neutral-400">กำลังโหลดรายชื่อ…</div> : (
        <>
          <div className="mb-3 overflow-x-auto">
            <table className="w-full min-w-[560px] text-sm">
              <thead className="bg-neutral-50 text-xs text-neutral-600">
                <tr>
                  <th className="px-2 py-2 text-left font-bold">ปี</th>
                  <th className="px-2 py-2 text-right font-bold">ผู้ส่ง (ราย)</th>
                  <th className="px-2 py-2 text-right font-bold">รายใหม่</th>
                  <th className="px-2 py-2 text-right font-bold">ส่งต่อจากปีก่อน</th>
                  <th className="px-2 py-2 text-right font-bold">หยุดส่ง</th>
                  <th className="px-2 py-2 text-right font-bold">ส่งไม่ถึง 10 ตัน</th>
                  <th className="px-2 py-2 text-right font-bold">20 รายแรกมีสัดส่วน</th>
                  <th className="px-2 py-2 text-right font-bold">ตันรวม</th>
                </tr>
              </thead>
              <tbody>
                {stats.map((s, i) => (
                  <tr key={s.y} className="border-t border-neutral-100">
                    <td className="px-2 py-1.5 font-semibold"><span className="mr-1.5 inline-block h-2 w-2 rounded-sm" style={{ background: yc(years, s.y) }} />{s.y}{s.y === CUR_Y ? '*' : ''}</td>
                    <td className="px-2 py-1.5 text-right font-bold tabular-nums">{s.sellers.toLocaleString()}</td>
                    <td className="px-2 py-1.5 text-right tabular-nums text-sky-700">{i > 0 ? s.fresh.toLocaleString() : '—'}</td>
                    <td className="px-2 py-1.5 text-right tabular-nums">{i > 0 ? s.kept.toLocaleString() : '—'}</td>
                    <td className="px-2 py-1.5 text-right tabular-nums text-red-600">{i > 0 ? s.gone.toLocaleString() : '—'}</td>
                    <td className="px-2 py-1.5 text-right tabular-nums">{s.small.toLocaleString()}</td>
                    <td className="px-2 py-1.5 text-right tabular-nums">{s.top20.toFixed(0)}%</td>
                    <td className="px-2 py-1.5 text-right tabular-nums">{fmtT(s.tons)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="mt-1 text-[11px] text-neutral-500">ปีแรก ({years[0]}) เป็นปีเริ่มเก็บข้อมูล จึงไม่นับรายใหม่/หยุดส่ง · * ปี {CUR_Y} ยังไม่จบปี</p>
          </div>

          <div className="mb-2 flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-1.5 rounded-lg border border-neutral-300 px-2 py-1">
              <Search size={14} className="text-neutral-400" />
              <input value={text} onChange={(e) => { setText(e.target.value); setLimit(50); }} placeholder="ค้นชื่อผู้ส่ง" className="w-48 text-sm outline-none" />
            </label>
            {FILTERS.map((x) => (
              <button key={x.v} type="button" onClick={() => { setF(x.v); setLimit(50); }}
                className={`rounded-full border px-3 py-1 text-xs font-semibold ${f === x.v ? 'border-amber-500 bg-amber-50 text-amber-800' : 'border-neutral-200 text-neutral-600 hover:bg-neutral-50'}`}>{x.label}</button>
            ))}
            <span className="text-xs text-neutral-500">พบ {list.length.toLocaleString()} ราย</span>
          </div>
          <div className="max-h-[560px] overflow-auto">
            <table className="w-full min-w-[760px] text-sm">
              <thead className="sticky top-0 z-10 bg-neutral-50 text-xs text-neutral-600">
                <tr>
                  <th className="px-2 py-2 text-right font-bold">#</th>
                  <th className="px-2 py-2 text-left font-bold">ผู้ส่ง</th>
                  {years.map((y) => <th key={y} className="px-2 py-2 text-right font-bold">{y}</th>)}
                  <th className="px-2 py-2 text-right font-bold">ใบชั่ง</th>
                  <th className="px-2 py-2 text-left font-bold">ส่งครั้งแรก–ล่าสุด</th>
                  <th className="px-2 py-2 text-left font-bold">โรงงาน</th>
                  <th className="px-2 py-2 text-left font-bold">สถานะ</th>
                </tr>
              </thead>
              <tbody>
                {list.slice(0, limit).map((r, i) => {
                  const st = status(r);
                  return (
                    <tr key={r.seller_name} className="border-t border-neutral-100">
                      <td className="px-2 py-1.5 text-right text-xs text-neutral-400">{i + 1}</td>
                      <td className="px-2 py-1.5 font-medium text-neutral-900">{r.seller_name}</td>
                      {years.map((y) => {
                        const v = r.tons_by_year[String(y)] ?? 0;
                        return <td key={y} className={`px-2 py-1.5 text-right tabular-nums ${v > 0 ? 'text-neutral-900' : 'text-neutral-300'}`}>{v > 0 ? (v < 10 ? v.toFixed(1) : fmtT(v)) : '—'}</td>;
                      })}
                      <td className="px-2 py-1.5 text-right tabular-nums text-neutral-600">{r.slips.toLocaleString()}</td>
                      <td className="whitespace-nowrap px-2 py-1.5 text-xs text-neutral-500">{r.first_date} – {r.last_date}</td>
                      <td className="px-2 py-1.5 text-xs text-neutral-600">{r.plants}</td>
                      <td className="px-2 py-1.5"><span className={`rounded-md px-1.5 py-0.5 text-[11px] font-bold ${st.c}`}>{st.t}</span></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {list.length > limit && (
            <button type="button" onClick={() => setLimit((x) => x + 200)} className="mt-2 text-sm font-bold text-amber-700 hover:underline">แสดงเพิ่มอีก 200 ราย (เหลือ {(list.length - limit).toLocaleString()})</button>
          )}
        </>
      )}
    </section>
  );
}

// ---------- 3) มันลาน: แต่ละลานส่งเท่าไร เทียบทุกปี (แทนหน้า "ติดตามลาน" เดิม) ----------
type LanAgg = { key: string; name: string; area: string; network: string | null; pinned: boolean; byYear: Record<number, number>; ytd: Record<number, number>; months: Record<string, number>; last: string };
type LanFilter = 'all' | 'down' | 'stop' | 'up';
export function LanYears({ plant }: { plant: string }) {
  const to = `${CUR_Y}-12-31`;
  const { data, loading, error } = useAsync(() => getLanYardSeries('2023-01-01', to, 'month', plant || null), [plant]);
  const [text, setText] = useState('');
  const [f, setF] = useState<LanFilter>('all');
  const [limit, setLimit] = useState(50);

  const { lans, years } = useMemo(() => {
    const m = new Map<string, LanAgg>();
    for (const r of data ?? []) {
      const key = r.yard_id ?? `lan:${r.lan_name ?? '?'}`;
      let a = m.get(key);
      if (!a) {
        a = { key, name: r.yard_name ?? r.lan_name ?? '(ไม่มีชื่อ)', area: [r.amphoe, r.province].filter(Boolean).join(' · ') || 'ยังไม่ปักหมุด', network: r.network_type, pinned: !!r.yard_id, byYear: {}, ytd: {}, months: {}, last: '' };
        m.set(key, a);
      }
      const y = Number(r.period.slice(0, 4)), mo = Number(r.period.slice(5, 7));
      a.byYear[y] = (a.byYear[y] ?? 0) + r.tons;
      if (mo <= CUR_M) a.ytd[y] = (a.ytd[y] ?? 0) + r.tons;
      const pk = r.period.slice(0, 7);
      a.months[pk] = (a.months[pk] ?? 0) + r.tons;
      if (r.tons > 0 && pk > a.last) a.last = pk;
    }
    const ys = [...new Set((data ?? []).map((r) => Number(r.period.slice(0, 4))))].sort((a, b) => a - b);
    return { lans: [...m.values()].sort((a, b) => (b.byYear[CUR_Y] ?? 0) - (a.byYear[CUR_Y] ?? 0) || (b.byYear[CUR_Y - 1] ?? 0) - (a.byYear[CUR_Y - 1] ?? 0)), years: ys };
  }, [data]);

  const chg = (a: LanAgg) => {
    const b = a.ytd[CUR_Y - 1] ?? 0, c = a.ytd[CUR_Y] ?? 0;
    return b > 0 ? ((c - b) / b) * 100 : null;
  };
  const count = (fn: (a: LanAgg) => boolean) => lans.filter(fn).length;
  const isStop = (a: LanAgg) => (a.byYear[CUR_Y - 1] ?? 0) > 0 && !(a.byYear[CUR_Y] ?? 0);
  const isDown = (a: LanAgg) => { const p = chg(a); return p != null && p < -20 && !isStop(a); };
  const isUp = (a: LanAgg) => { const p = chg(a); return (p != null && p > 20) || (!(a.ytd[CUR_Y - 1] ?? 0) && (a.byYear[CUR_Y] ?? 0) > 0); };

  const list = useMemo(() => {
    const t = text.trim().toLowerCase();
    return lans.filter((a) => {
      if (t && !`${a.name} ${a.area}`.toLowerCase().includes(t)) return false;
      if (f === 'down') return isDown(a);
      if (f === 'stop') return isStop(a);
      if (f === 'up') return isUp(a);
      return true;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lans, text, f]);

  const allMonths = years.flatMap((y) => MONTHS.map((_, i) => `${y}-${String(i + 1).padStart(2, '0')}`)).filter((k) => k <= `${CUR_Y}-${String(CUR_M).padStart(2, '0')}`);
  const FILTERS: { v: LanFilter; label: string }[] = [
    { v: 'all', label: `ทั้งหมด ${lans.length.toLocaleString()} ลาน` },
    { v: 'down', label: `ลดลงเกิน 20% (${count(isDown)})` },
    { v: 'stop', label: `ปีก่อนส่ง ปีนี้ยังไม่ส่ง (${count(isStop)})` },
    { v: 'up', label: `เพิ่มขึ้น/ลานใหม่ (${count(isUp)})` },
  ];

  return (
    <section className="mt-4 rounded-2xl border border-neutral-200 bg-white p-4 shadow-sm">
      <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 font-extrabold text-neutral-900"><Warehouse size={18} className="text-emerald-600" /> รายลาน — แต่ละลานส่งมันกี่ตัน เทียบทุกปี</h2>
        <Link to="/lan-screening" className="inline-flex items-center gap-1 rounded-lg border border-emerald-600 px-2.5 py-1 text-xs font-bold text-emerald-700 hover:bg-emerald-50"><ListChecks size={14} /> คัดกรองลาน</Link>
      </div>
      <p className="mb-3 text-xs text-neutral-500">แต่ละช่องคือตันที่ลานนั้นส่งในปีนั้น · “เทียบปีก่อน” = ม.ค.–{MONTHS[CUR_M - 1]} ปีนี้ เทียบช่วงเดียวกันปีก่อน · แถบเล็กคือรายเดือนต่อเนื่องทุกปี สีตามปี</p>
      {error && <div className="mb-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">โหลดไม่สำเร็จ: {error}</div>}
      {loading ? <div className="p-6 text-center text-sm text-neutral-400">กำลังโหลดรายลาน…</div> : (
        <>
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-1.5 rounded-lg border border-neutral-300 px-2 py-1">
              <Search size={14} className="text-neutral-400" />
              <input value={text} onChange={(e) => { setText(e.target.value); setLimit(50); }} placeholder="ค้นชื่อลาน/อำเภอ" className="w-48 text-sm outline-none" />
            </label>
            {FILTERS.map((x) => (
              <button key={x.v} type="button" onClick={() => { setF(x.v); setLimit(50); }}
                className={`rounded-full border px-3 py-1 text-xs font-semibold ${f === x.v ? 'border-emerald-500 bg-emerald-50 text-emerald-800' : 'border-neutral-200 text-neutral-600 hover:bg-neutral-50'}`}>{x.label}</button>
            ))}
            <YearLegend years={years} />
          </div>
          <div className="max-h-[640px] overflow-auto">
            <table className="w-full min-w-[900px] text-sm">
              <thead className="sticky top-0 z-10 bg-neutral-50 text-xs text-neutral-600">
                <tr>
                  <th className="px-2 py-2 text-left font-bold">ลาน</th>
                  {years.map((y) => <th key={y} className="px-2 py-2 text-right font-bold">{y}{y === CUR_Y ? '*' : ''}</th>)}
                  <th className="px-2 py-2 text-right font-bold">เทียบปีก่อน</th>
                  <th className="px-2 py-2 text-left font-bold">ส่งล่าสุด</th>
                  <th className="px-2 py-2 text-left font-bold">รายเดือนทุกปี</th>
                </tr>
              </thead>
              <tbody>
                {list.slice(0, limit).map((a) => {
                  const p = chg(a);
                  const mx = Math.max(1, ...allMonths.map((k) => a.months[k] ?? 0));
                  return (
                    <tr key={a.key} className="border-t border-neutral-100">
                      <td className="px-2 py-1.5">
                        <div className="font-medium text-neutral-900">{a.name}</div>
                        <div className="text-[11px] text-neutral-500">{a.area}{a.network ? ` · ${a.network}` : ''}</div>
                      </td>
                      {years.map((y) => {
                        const v = a.byYear[y] ?? 0;
                        return <td key={y} className={`px-2 py-1.5 text-right tabular-nums ${v > 0 ? 'text-neutral-900' : 'text-neutral-300'}`}>{v > 0 ? fmtT(v) : '—'}</td>;
                      })}
                      <td className="px-2 py-1.5 text-right text-xs">
                        {isStop(a) ? <span className="font-bold text-red-600">ยังไม่ส่ง</span> : p == null ? ((a.byYear[CUR_Y] ?? 0) > 0 ? <span className="font-bold text-sky-700">ลานใหม่</span> : <span className="text-neutral-300">—</span>) : <Chg a={a.ytd[CUR_Y] ?? 0} b={a.ytd[CUR_Y - 1] ?? 0} />}
                      </td>
                      <td className="whitespace-nowrap px-2 py-1.5 text-xs text-neutral-500">{a.last ? `${MONTHS[Number(a.last.slice(5, 7)) - 1]} ${a.last.slice(0, 4)}` : '—'}</td>
                      <td className="px-2 py-1.5">
                        <svg width={allMonths.length * 3} height={22} className="block" aria-hidden>
                          {allMonths.map((k, i) => {
                            const v = a.months[k] ?? 0;
                            const h = v > 0 ? Math.max(2, (v / mx) * 22) : 1;
                            return <rect key={k} x={i * 3} y={22 - h} width={2} height={h} fill={v > 0 ? yc(years, Number(k.slice(0, 4))) : '#e5e5e5'} />;
                          })}
                        </svg>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {list.length > limit && (
            <button type="button" onClick={() => setLimit((x) => x + 200)} className="mt-2 text-sm font-bold text-emerald-700 hover:underline">แสดงเพิ่มอีก 200 ลาน (เหลือ {(list.length - limit).toLocaleString()})</button>
          )}
        </>
      )}
    </section>
  );
}
