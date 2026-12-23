import { useMemo, useState } from 'react';
import { useSearchParams, Link } from 'react-router-dom';
import { ListChecks, MapPinOff, MapPin, Link2Off, Activity } from 'lucide-react';
import { useAsync } from '@/lib/useAsync';
import { getLanYardSeries, getYards, getCassavaYardMap } from '@/lib/queries';
import { Skeleton } from '@/components/States';
import { networkColor } from '@/lib/colors';
import { PLANTS, buildEntities, fmtT, periodList, periodLabel, plantLabel } from '@/lib/lanTracking';

// คัดกรองลานก่อนติดตาม (เฟส 0 · คุณตั้ม 14 ธ.ค. 69): 3 รายการสดจากฐาน แทนไฟล์ CSV
//  ก. หมุดลานที่ไม่พบใบชั่งในปีนี้  ข. ลานที่ส่งของจริงแต่ยังไม่ยืนยันผู้ขาย D365 (ผูกด้วยชื่ออย่างเดียว)  ค. ชื่อลานในใบชั่งที่ยังไม่มีหมุด
const CURRENT_YEAR = new Date().getFullYear();

function Section({ icon, title, desc, count, children }: { icon: React.ReactNode; title: string; desc: string; count: number; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border border-neutral-200 bg-white">
      <header className="flex items-start gap-3 border-b border-neutral-100 px-4 py-3">
        <div className="mt-0.5 text-neutral-500">{icon}</div>
        <div className="min-w-0 flex-1">
          <h2 className="font-bold text-neutral-900">{title} <span className="ml-1 rounded-full bg-neutral-100 px-2 py-0.5 text-xs tabular-nums text-neutral-600">{count}</span></h2>
          <p className="text-xs text-neutral-500">{desc}</p>
        </div>
      </header>
      <div className="max-h-[480px] overflow-auto">{children}</div>
    </section>
  );
}

export default function LanScreening() {
  const [sp, setSp] = useSearchParams();
  const plant = sp.get('plant') ?? 'MUK';
  const year = Number(sp.get('y')) || CURRENT_YEAR;
  const set = (k: string, v: string) => setSp((p) => { const n = new URLSearchParams(p); n.set(k, v); return n; }, { replace: true });
  const [onlyNetwork, setOnlyNetwork] = useState(true);

  const from = `${year}-01-01`, to = `${year}-12-31`;
  const { data, loading, error } = useAsync(
    () => Promise.all([getLanYardSeries(from, to, 'month', null), getYards(), getCassavaYardMap()]),
    [from, to],
  );
  const province = PLANTS.find((p) => p.code === plant)?.province ?? '';
  const periods = useMemo(() => periodList(from, to, 'month'), [from, to]);

  const res = useMemo(() => {
    if (!data) return null;
    const [rows, yards, map] = data;
    const allEnt = buildEntities(rows, periods);
    const tonsByYard = new Map(allEnt.filter((e) => e.yardId).map((e) => [e.yardId!, e]));
    const mapped = new Set(map.filter((r) => r.yard_id).map((r) => r.yard_id!));
    const plantEnt = buildEntities(rows.filter((r) => r.plant === plant), periods);
    // ก. หมุดในจังหวัดของโรงงานนี้ ที่ทั้งปีไม่มีใบชั่งเข้าโรงงานไหนเลย
    const noSlip = yards
      .filter((y) => y.province === province && !tonsByYard.has(y.yard_id))
      .filter((y) => !onlyNetwork || y.network_type === 'ในเครือ')
      .sort((a, b) => a.yard_id.localeCompare(b.yard_id));
    // ข. ส่งเข้าโรงงานนี้จริง แต่ผูกด้วยชื่ออย่างเดียว (ยังไม่มีในแท็บผู้ขายของลาน)
    const noVendor = plantEnt.filter((e) => e.yardId && !mapped.has(e.yardId));
    // ค. ชื่อลานในใบชั่งของโรงงานนี้ที่ยังไม่มีหมุด
    const noPin = plantEnt.filter((e) => !e.yardId);
    const total = plantEnt.reduce((s, e) => s + e.tons, 0);
    const pinned = plantEnt.filter((e) => e.yardId).reduce((s, e) => s + e.tons, 0);
    return { noSlip, noVendor, noPin, total, pinned };
  }, [data, periods, plant, province, onlyNetwork]);

  return (
    <main className="mx-auto max-w-[1600px] px-4 sm:px-6 pt-2 pb-6">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3 border-b border-neutral-200 pb-2.5">
        <div>
          <div className="mb-1 inline-flex items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-800">
            <ListChecks size={13} /> คัดกรองลาน
          </div>
          <h1 className="text-2xl font-extrabold text-neutral-900 sm:text-3xl">คัดกรองข้อมูลลานก่อนติดตาม</h1>
          <p className="mt-1 text-xs text-neutral-500">ชื่อลานในใบชั่งต้องผูกกับหมุดลานให้ครบ ยอดในหน้าติดตามลานถึงจะแม่น · ข้อมูลสดจากระบบ</p>
        </div>
        <Link to={`/lan-tracking?plant=${plant}&y=${year}`} className="inline-flex items-center gap-1.5 rounded-lg border border-neutral-300 bg-white px-3 py-1.5 text-sm font-medium text-neutral-700 hover:bg-neutral-50">
          <Activity size={15} /> ติดตามลาน
        </Link>
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-2">
        {PLANTS.map((p) => (
          <button key={p.code} onClick={() => set('plant', p.code)} className={`rounded-lg px-3 py-1.5 text-sm font-medium ${plant === p.code ? 'bg-neutral-800 text-white' : 'border bg-white text-neutral-600'}`}>{p.label}</button>
        ))}
        <select value={year} onChange={(e) => set('y', e.target.value)} className="rounded-lg border border-neutral-300 px-3 py-1.5 text-sm">
          {[CURRENT_YEAR, CURRENT_YEAR - 1].map((y) => <option key={y} value={y}>ปี {y + 543}</option>)}
        </select>
        {res && (
          <span className="ml-auto text-sm text-neutral-600">
            มันลาน{plantLabel(plant)} {fmtT(res.total)} ตัน · ผูกหมุดได้ <b className="tabular-nums">{res.total ? ((res.pinned / res.total) * 100).toFixed(0) : 0}%</b>
          </span>
        )}
      </div>

      {loading && <Skeleton rows={10} />}
      {error && <div className="text-red-600">{error}</div>}

      {res && (
        <div className="grid gap-4 xl:grid-cols-3">
          <Section icon={<MapPinOff size={18} />} title="ค. ชื่อลานในใบชั่งที่ยังไม่มีหมุด" count={res.noPin.length}
            desc="ทีมลงพื้นที่ปักหมุด เริ่มจากชื่อที่ตันมากสุด แล้วผูกชื่อนี้กับหมุดด้วยปุ่ม 'จับคู่ลาน (ใบชั่งจริง)' ในหน้าลานรับซื้อ">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-neutral-50 text-xs text-neutral-500"><tr><th className="px-3 py-1.5 text-left">ชื่อในใบชั่ง</th><th className="px-3 py-1.5 text-right">ตัน</th><th className="px-3 py-1.5 text-left">ส่งล่าสุด</th></tr></thead>
              <tbody>
                {res.noPin.map((e) => (
                  <tr key={e.key} className="border-t border-neutral-100">
                    <td className="px-3 py-1.5">{e.name}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums">{fmtT(e.tons)}</td>
                    <td className="px-3 py-1.5 text-neutral-500">{e.lastPeriod ? periodLabel(e.lastPeriod, 'month') : '-'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Section>

          <Section icon={<Link2Off size={18} />} title="ข. ส่งของจริง แต่ยังไม่ยืนยันผู้ขาย D365" count={res.noVendor.length}
            desc="ตอนนี้ผูกได้เพราะชื่อตรงกันเท่านั้น · ยืนยันด้วยปุ่ม 'จับคู่ลาน (ใบชั่งจริง)' ในหน้าลานรับซื้อ (ฝ่ายจัดซื้อ/บัญชียืนยันรหัสผู้ขาย)">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-neutral-50 text-xs text-neutral-500"><tr><th className="px-3 py-1.5 text-left">ลาน</th><th className="px-3 py-1.5 text-right">ตัน</th></tr></thead>
              <tbody>
                {res.noVendor.map((e) => (
                  <tr key={e.key} className="border-t border-neutral-100">
                    <td className="px-3 py-1.5">
                      <span className="mr-1.5 inline-block h-2 w-2 rounded-full" style={{ background: networkColor(e.group) }} />
                      {e.name} <span className="text-[11px] text-neutral-400">{e.yardId}</span>
                    </td>
                    <td className="px-3 py-1.5 text-right tabular-nums">{fmtT(e.tons)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Section>

          <Section icon={<MapPin size={18} />} title={`ก. หมุดลานใน${province}ที่ไม่พบใบชั่งปีนี้`} count={res.noSlip.length}
            desc="ชื่อหมุดอาจสะกดต่างจากใบชั่ง → จับคู่ด้วยปุ่ม 'จับคู่ลาน (ใบชั่งจริง)' / แก้ชื่อ · ถ้าปักผิดให้ลบหมุด">
            <label className="flex items-center gap-2 border-b border-neutral-100 px-3 py-1.5 text-xs text-neutral-600">
              <input type="checkbox" checked={onlyNetwork} onChange={(e) => setOnlyNetwork(e.target.checked)} /> เฉพาะลานในเครือ
            </label>
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-neutral-50 text-xs text-neutral-500"><tr><th className="px-3 py-1.5 text-left">หมุด</th><th className="px-3 py-1.5 text-left">อำเภอ</th></tr></thead>
              <tbody>
                {res.noSlip.map((y) => (
                  <tr key={y.yard_id} className="border-t border-neutral-100">
                    <td className="px-3 py-1.5">
                      <span className="mr-1.5 inline-block h-2 w-2 rounded-full" style={{ background: networkColor(y.network_type) }} />
                      {y.yard_name || '-'} <span className="text-[11px] text-neutral-400">{y.yard_id}</span>
                    </td>
                    <td className="px-3 py-1.5 text-neutral-500">{y.district || '-'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Section>
        </div>
      )}
      {res && <p className="mt-3 text-xs text-neutral-500">แก้ข้อมูลได้ที่หน้า <Link to="/yards" className="underline">ลานรับซื้อ</Link> · แก้แล้วรายการจะหายจากหน้านี้เอง (ยอดใบชั่งอัปเดตทุก 10 นาที)</p>}
    </main>
  );
}
