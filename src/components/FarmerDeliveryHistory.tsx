import { useState } from 'react';
import { X, TrendingUp, TrendingDown, Minus, Database, AlertTriangle, BarChart3, Lock } from 'lucide-react';
import { useAsync } from '@/lib/useAsync';
import { Skeleton } from '@/components/States';
import { toast, backdropClick } from '@/lib/ui';
import { getFarmerYards, getCassavaWeighingByFarmer, getKpiSellerLink, type CassavaWeighingRow } from '@/lib/queries';
import { usePermissions } from '@/lib/permissions';

function MonthDelta({ curr, prev }: { curr: number; prev: number | null }) {
  if (prev == null || prev === 0) return <Minus size={12} className="text-neutral-300" />;
  const pct = ((curr - prev) / prev) * 100;
  if (Math.abs(pct) < 0.5) return <Minus size={12} className="text-neutral-300" />;
  const up = pct > 0;
  const Icon = up ? TrendingUp : TrendingDown;
  return (
    <span className={`inline-flex items-center gap-0.5 ${up ? 'text-emerald-600' : 'text-red-500'}`}>
      <Icon size={12} />
      {Math.abs(pct).toFixed(0)}%
    </span>
  );
}

const DAY = 86400000;
// normalize ทะเบียนรถ: ตัดช่องว่าง/ขีด แล้ว upper → "กข 1234" = "กข1234" = "กข-1234"
const normPlate = (p: string | null | undefined) => String(p ?? '').replace(/[\s\-.]/g, '').toUpperCase();

// KPI ทั้งหมดคำนวณจาก dataset เดียวกับตาราง (data.cassava) → เลข KPI = เลขในตารางเสมอ
// null = ไม่มี field รองรับใน sys022 (แสดง "ไม่มีข้อมูล" ไม่ใช่ 0)
function computeKpi(rows: CassavaWeighingRow[]) {
  const times = rows.map((r) => new Date(String(r.weigh_date ?? '')).getTime()).filter((t) => Number.isFinite(t)).sort((a, b) => a - b);
  const spanDays = times.length >= 2 ? Math.floor((times[times.length - 1] - times[0]) / DAY) + 1 : times.length === 1 ? 1 : 0;

  const netKg = rows.reduce((s, r) => s + (Number(r.net_weight_kg) || 0), 0);
  const bahtRows = rows.filter((r) => r.total_amount_thb != null);
  const baht = bahtRows.reduce((s, r) => s + (Number(r.total_amount_thb) || 0), 0);
  const avgPrice = netKg > 0 && bahtRows.length > 0 ? baht / rows.filter((r) => r.total_amount_thb != null).reduce((s, r) => s + (Number(r.net_weight_kg) || 0), 0) : null;

  const plates = new Set(rows.map((r) => normPlate(r.license_plate)).filter(Boolean));
  const starchRows = rows.filter((r) => r.starch_pct_avg != null && Number(r.starch_pct_avg) > 0);
  const starchAvg = starchRows.length > 0 ? starchRows.reduce((s, r) => s + Number(r.starch_pct_avg), 0) / starchRows.length : null;

  // ระยะห่างเฉลี่ยระหว่างการส่ง (วันติดกัน, ใบวันเดียวกัน = 0)
  let intervalAvg: number | null = null;
  if (times.length >= 2) {
    let sum = 0;
    for (let i = 1; i < times.length; i++) sum += (times[i] - times[i - 1]) / DAY;
    intervalAvg = sum / (times.length - 1);
  }

  return {
    slips: rows.length, spanDays,
    tons: netKg / 1000, baht, million: baht / 1e6, hasBaht: bahtRows.length > 0,
    avgPrice, plates: plates.size, hasPlate: plates.size > 0,
    starchAvg, starchCount: starchRows.length,
    intervalAvg,
  };
}

function Kpi({ label, value, sub, muted }: { label: string; value: string; sub?: string; muted?: boolean }) {
  return (
    <div className="rounded-lg border border-neutral-100 bg-white p-2">
      <div className="text-[10px] text-neutral-400">{label}</div>
      <div className={`text-sm font-bold ${muted ? 'text-neutral-300' : 'text-neutral-800'}`}>{value}</div>
      {sub && <div className="text-[10px] text-neutral-400">{sub}</div>}
    </div>
  );
}

// ประวัติการส่งของของเกษตรกร (จากใบชั่งที่ยืนยันจับคู่ farmer_id แล้วเท่านั้น) — เปิดจาก PlotPanel
export default function FarmerDeliveryHistory({ farmerId, farmerName, onClose }: { farmerId: string; farmerName: string; onClose: () => void }) {
  // Academic (คุณตั้ม 14 ธ.ค. 69): เห็นยอดส่งมันไร่ของเกษตรกรได้ แต่เบลอชื่อ/ทะเบียนเหมือน Audit (SC) · ไม่มีข้อมูลลาน
  const { isAuditSC, noYardData } = usePermissions();
  const { data, loading, error } = useAsync(
    async () => {
      // ดึง cassava ครั้งเดียว + yards ขนาน (เดิมเรียก 3 รอบ serial: yields 2 ตัวก็เรียก cassava ซ้ำอีก)
      const [yards, cassava] = await Promise.all([noYardData ? Promise.resolve([]) : getFarmerYards(farmerId), getCassavaWeighingByFarmer(farmerId)]);
      const yMap = new Map<string, { tons: number; slips: number }>();
      const mMap = new Map<string, { tons: number; slips: number }>();
      cassava.forEach((r) => {
        const d = String(r.weigh_date ?? '');
        const y = d.slice(0, 4), m = d.slice(0, 7);
        const t = (Number(r.net_weight_kg) || 0) / 1000;
        if (/^\d{4}$/.test(y)) { const o = yMap.get(y) ?? { tons: 0, slips: 0 }; o.tons += t; o.slips++; yMap.set(y, o); }
        if (/^\d{4}-\d{2}$/.test(m)) { const o = mMap.get(m) ?? { tons: 0, slips: 0 }; o.tons += t; o.slips++; mMap.set(m, o); }
      });
      const years = [...yMap.entries()].map(([year, v]) => ({ year, ...v })).sort((a, b) => (a.year < b.year ? 1 : -1));
      const months = [...mMap.entries()].map(([month, v]) => ({ month, ...v })).sort((a, b) => (a.month < b.month ? 1 : -1));
      return { yards, years, months, cassava };
    },
    [farmerId, noYardData]
  );
  // ตัวกรองปี — '' = ยังไม่เลือก → default ปีล่าสุด(ปัจจุบัน) · 'all' = ทุกปี (เลือกจากแถวท้ายรายปี)
  const [year, setYear] = useState<string>('');
  const yearOptions = data ? [...new Set(data.cassava.map((r) => String(r.weigh_date ?? '').slice(0, 4)).filter((y) => /^\d{4}$/.test(y)))].sort((a, b) => (a < b ? 1 : -1)) : [];
  const curYear = year === '' ? (yearOptions[0] ?? 'all') : year;
  const inYear = (d: string | null | undefined) => curYear === 'all' || String(d ?? '').slice(0, 4) === curYear;

  // ทุก KPI + รายเดือน + สรุป คำนวณจากชุดที่กรองปีเดียวกัน (KPI สัมพันธ์ filter)
  const fCassava = data ? data.cassava.filter((r) => inYear(r.weigh_date)) : [];
  const fMonths = data ? data.months.filter((m) => inYear(m.month + '-01')) : [];
  const cassavaByPlant = [...fCassava.reduce((m, r) => {
    const k = r.plant ?? '-';
    const o = m.get(k) ?? { plant: k, slips: 0, tons: 0 };
    o.slips++; o.tons += (Number(r.net_weight_kg) || 0) / 1000;
    m.set(k, o);
    return m;
  }, new Map<string, { plant: string; slips: number; tons: number }>()).values()];
  const cassavaTons = cassavaByPlant.reduce((s, p) => s + p.tons, 0);
  const kpi = fCassava.length > 0 ? computeKpi(fCassava) : null;
  const NO = 'ไม่มีข้อมูล';

  // seller_name ที่พบบ่อยสุดในใบชั่งที่จับคู่ (ทุกปี) → ใช้ยิงเข้า KPI Dashboard (match เป๊ะกว่าชื่อ farmer)
  const topSeller = (() => {
    if (!data || data.cassava.length === 0) return '';
    const c = new Map<string, number>();
    data.cassava.forEach((r) => { const s = (r.seller_name ?? '').trim(); if (s) c.set(s, (c.get(s) ?? 0) + 1); });
    return [...c.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? farmerName;
  })();

  // ต้องขอลิงก์ก่อนเปิด เปิดตรงๆ ด้วย <a href> ไม่ได้: บัญชี KPI ของคนใน PQS เป็น
  // EXTERNAL_VIEWER ซึ่งไม่มีสิทธิ์เห็นผู้ขายรายไหนเลยจนกว่าจะได้รับสิทธิ์รายครั้ง
  // ถ้าเปิดไปเฉยๆ ทุกตัวเลขจะขึ้น 0 (อาการเดิมก่อนแก้)
  const [openingKpi, setOpeningKpi] = useState(false);
  // Audit (SC): KPI โชว์ข้อมูลผู้ขายเต็มโดยไม่ผ่านการเบลอ → ไม่ให้เปิด (edge function ปฏิเสธ 403 ด้วย)
  async function openKpi() {
    if (isAuditSC) { toast('คุณไม่มีสิทธิ์เข้าถึงข้อมูล', 'error'); return; }
    if (openingKpi) return;
    setOpeningKpi(true);
    try {
      // เปิดแท็บไว้ก่อนแล้วค่อยเปลี่ยน url — ถ้ารอ await เสร็จค่อย window.open
      // Safari จะมองว่าไม่ได้มาจากการคลิกแล้วบล็อกป๊อปอัปทิ้ง
      // ห้ามใส่ 'noopener' ตรงนี้: ใส่แล้วเบราว์เซอร์คืน null เราจะไม่เหลือ handle
      // ไว้เปลี่ยน url ตัดสาย opener เองทีหลังแทน
      const tab = window.open('', '_blank');
      if (tab) tab.opener = null;
      try {
        const url = await getKpiSellerLink(topSeller);
        if (tab) tab.location.href = url;
        else window.location.href = url;
      } catch (e) {
        tab?.close();
        throw e;
      }
    } catch (e) {
      toast(e instanceof Error ? e.message : 'เปิด KPI ไม่สำเร็จ', 'error');
    } finally {
      setOpeningKpi(false);
    }
  }

  return (
    <div className="fixed inset-0 z-[1500] grid place-items-center bg-black/40 p-4" onClick={backdropClick(onClose)}>
      <div className="max-h-[85vh] w-full max-w-sm overflow-y-auto rounded-2xl bg-white p-5" onClick={(e) => e.stopPropagation()}>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-lg font-bold text-amber-700">ประวัติการส่งของ · {farmerName}</h2>
          <button onClick={onClose} className="text-neutral-400 hover:text-neutral-700"><X size={18} /></button>
        </div>

        {loading && (
          <div className="space-y-3">
            <div className="grid grid-cols-3 gap-1.5">{Array.from({ length: 6 }).map((_, i) => <div key={i} className="h-12 rounded-lg bg-neutral-100 animate-pulse" />)}</div>
            <Skeleton rows={4} />
          </div>
        )}

        {error && (
          <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
            <AlertTriangle size={16} className="mt-0.5 shrink-0" />
            <div>ไม่สามารถโหลดข้อมูลได้<div className="text-xs text-red-500">{error}</div></div>
          </div>
        )}

        {data && !error && (
          <div className="space-y-4 text-sm">
            {/* ===== Summary KPI (คำนวณจาก sys022 ที่ยืนยันจับคู่แล้ว · ตามปีที่กรอง) ===== */}
            {kpi && (
              <div className="grid grid-cols-3 gap-1.5">
                <Kpi label="ใบทั้งหมด" value={kpi.slips.toLocaleString()} sub={kpi.spanDays > 0 ? `ใน ${kpi.spanDays.toLocaleString()} วัน` : undefined} />
                <Kpi label="น้ำหนักรวม" value={`${kpi.tons.toLocaleString(undefined, { maximumFractionDigits: 1 })} ต.`} />
                <Kpi label="ราคาเฉลี่ย" value={kpi.avgPrice != null ? `${kpi.avgPrice.toFixed(2)} บ./กก.` : NO} muted={kpi.avgPrice == null} />
                <Kpi label="ทะเบียนรถ" value={kpi.hasPlate ? `${kpi.plates} คัน` : NO} sub={kpi.hasPlate ? 'ไม่ซ้ำ' : undefined} muted={!kpi.hasPlate} />
                <Kpi label="%แป้งเฉลี่ย" value={kpi.starchAvg != null ? `${kpi.starchAvg.toFixed(2)}%` : NO} sub={kpi.starchAvg != null ? `${kpi.starchCount} ใบมีข้อมูล` : undefined} muted={kpi.starchAvg == null} />
                <Kpi label="ระยะห่างส่ง" value={kpi.intervalAvg != null ? `${kpi.intervalAvg.toFixed(1)} วัน` : NO} sub={kpi.intervalAvg != null ? 'เฉลี่ย/ครั้ง' : undefined} muted={kpi.intervalAvg == null} />
              </div>
            )}

            <div>
              <div className="mb-1 font-semibold text-neutral-700">ผลผลิตรายปี</div>
              {data.years.length === 0 ? (
                <div className="text-xs text-neutral-400">ยังไม่มีใบชั่งที่จับคู่กับเกษตรกรนี้</div>
              ) : (
                <>
                  {data.years.map((y) => {
                    const sel = curYear === String(y.year);
                    return (
                      <button key={y.year} onClick={() => setYear(String(y.year))} className={`flex w-full items-center justify-between rounded px-1 py-0.5 text-xs ${sel ? 'bg-neutral-100 font-semibold' : 'hover:bg-neutral-50'}`}>
                        <span className="text-neutral-500">{y.year}</span>
                        <span>{y.tons.toFixed(1)} ตัน · {y.slips} ใบ</span>
                      </button>
                    );
                  })}
                  {/* แถวรวมทุกปี (ท้ายสุด) */}
                  <button onClick={() => setYear('all')} className={`mt-0.5 flex w-full items-center justify-between rounded border-t border-neutral-100 px-1 pt-1 text-xs ${curYear === 'all' ? 'bg-neutral-100 font-semibold' : 'hover:bg-neutral-50'}`}>
                    <span className="text-neutral-600">ทุกปี</span>
                    <span>{data.years.reduce((s, y) => s + y.tons, 0).toFixed(1)} ตัน · {data.years.reduce((s, y) => s + y.slips, 0)} ใบ</span>
                  </button>
                </>
              )}
            </div>
            <div>
              <div className="mb-1 font-semibold text-neutral-700">ผลผลิตรายเดือน{curYear !== 'all' ? ` · ${curYear}` : ''} (เทียบเดือนก่อนหน้าที่มีข้อมูล)</div>
              {fMonths.length === 0 ? (
                <div className="text-xs text-neutral-400">ไม่มีข้อมูลในปีที่เลือก</div>
              ) : (
                <div className="max-h-48 space-y-0.5 overflow-y-auto pr-1">
                  {fMonths.map((mth, i) => (
                    <div key={mth.month} className="flex items-center justify-between py-0.5 text-xs">
                      <span className="text-neutral-500">{mth.month}</span>
                      <span className="flex items-center gap-2">
                        <span>{mth.tons.toFixed(1)} ตัน · {mth.slips} ใบ</span>
                        <MonthDelta curr={mth.tons} prev={fMonths[i + 1]?.tons ?? null} />
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
            <div className="rounded-lg border border-sky-200 bg-sky-50/60 p-2">
              <div className="mb-1 flex items-center gap-1.5 font-semibold text-sky-800">
                <Database size={13} />
                <span className="min-w-0 flex-1">ใบชั่งรวมทุกหน่วยงาน · เฉพาะรายการที่จับคู่ข้อมูลสำเร็จ</span>
                {data.cassava.length > 0 && (
                  <button type="button" onClick={openKpi} disabled={openingKpi} className="shrink-0 rounded-lg bg-sky-600 px-2 py-1 text-[11px] font-medium text-white hover:bg-sky-700 disabled:opacity-60">
                    {isAuditSC ? <Lock size={11} className="inline" /> : <BarChart3 size={11} className="inline" />} {openingKpi ? 'กำลังเปิด…' : 'รายละเอียด KPI'}
                  </button>
                )}
              </div>
              {data.cassava.length === 0 ? (
                <div className="text-xs text-sky-700/70">ยังไม่ได้ยืนยันจับคู่ผู้ขายกับเกษตรกรคนนี้ — ไปยืนยันที่หน้า “ใบชั่งซื้อ → จับคู่เกษตรกร”</div>
              ) : (
                <>
                  <div className="mb-1 text-xs font-bold text-sky-900">{cassavaTons.toFixed(1)} ตัน · {fCassava.length} ใบ{curYear !== 'all' ? ` · ${curYear}` : ' รวม'}</div>
                  {cassavaByPlant.map((p) => (
                    <div key={p.plant} className="flex items-center justify-between py-0.5 text-xs text-sky-800">
                      <span>{p.plant}</span>
                      <span>{p.tons.toFixed(1)} ตัน · {p.slips} ใบ</span>
                    </div>
                  ))}
                </>
              )}
            </div>
            {!noYardData && <div>
              <div className="mb-1 font-semibold text-neutral-700">ขายไปลานไหนบ้าง</div>
              {data.yards.length === 0 ? (
                <div className="text-xs text-neutral-400">ยังไม่มีข้อมูล</div>
              ) : (
                data.yards.map((y) => (
                  <div key={y.key} className="flex items-center justify-between border-t border-neutral-100 py-1 text-xs">
                    <span className="min-w-0 flex-1 truncate">{y.name}</span>
                    <span className="shrink-0 text-neutral-500">{y.tons.toFixed(1)} ตัน · {y.slips} ใบ · {y.last || '-'}</span>
                  </div>
                ))
              )}
            </div>}
          </div>
        )}
      </div>
    </div>
  );
}
