// ภาพรวมพื้นที่ปลูกมันรายจังหวัด (GISTDA) เทียบจำนวนลานของเรา/นอกเครือ/คู่แข่ง — คุณตั้ม 9 ธ.ค. 2569
// "จะได้รู้ว่าคู่แข่งมีโอกาสได้มันจากไหน" · อ่านจาก sys011.gistda_province_round (สำเนาในฐานเรา)
// ไร่ = ผลรวมไร่ของรูปมันในทุกช่อง 4 กม. ที่แตะจังหวัด (ช่องคร่อมเขตนับทั้งสองจังหวัด) → ใช้ดูขนาดและแนวโน้ม ไม่ใช่ตัวเลขทางการ
import { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowDownRight, ArrowUpRight, Minus } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAsync } from '@/lib/useAsync';
import { getYards } from '@/lib/queries';
import { normProvince } from '@/lib/areaFilter';
import { usePermissions } from '@/lib/permissions';

type Row = { data_date: string; province: string; tiles_total: number; tiles_done: number; polygons: number; rai: number };
const thDate = (d: string) => new Date(d).toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: '2-digit' });

export default function GistdaProvinceTable({ date }: { date: string }) {
  const nav = useNavigate();
  const { noYardData } = usePermissions(); // Academic (14 ธ.ค. 69): ไม่มีคอลัมน์ลาน/โรงงานคู่แข่ง
  // จำนวนลานกดได้ (คุณตั้ม 12 ธ.ค. 69) → หน้าลานรับซื้อ กรองจังหวัดนั้น (?gp= ตัวกรองรวมเดิม) · ไร่มันไม่มีหน้ารายละเอียดรายจังหวัด → ตัวเลขธรรมดา
  const yardNum = (province: string, n: number) => n ? (
    <button type="button" title="กดดูรายละเอียด" onClick={() => nav(`/yards?${new URLSearchParams({ gp: normProvince(province) })}`)}
      className="hover:underline decoration-dotted underline-offset-2">{n}</button>
  ) : '–';
  const st = useAsync(async () => {
    const [rows, yards, areas] = await Promise.all([
      supabase.from('gistda_province_round').select('data_date, province, tiles_total, tiles_done, polygons, rai').order('data_date').then((r) => { if (r.error) throw new Error(r.error.message); return (r.data ?? []) as Row[]; }),
      (noYardData ? Promise.resolve([]) : getYards()).catch(() => []),
      supabase.from('gistda_area').select('province, tiles').eq('enabled', true).then((r) => (r.data ?? []) as { province: string; tiles: number }[]),
    ]);
    return { rows, yards, areas };
  }, [noYardData]);

  const table = useMemo(() => {
    if (!st.data) return [];
    const byProv = new Map<string, Row[]>();
    for (const a of st.data.areas) byProv.set(a.province, []);
    for (const r of st.data.rows) { const a = byProv.get(r.province) ?? []; a.push(r); byProv.set(r.province, a); }
    const yardCount = (prov: string, pred: (t: string) => boolean) => st.data!.yards.filter((y) => y.province === prov && pred(y.network_type ?? '')).length;
    return [...byProv.entries()].map(([province, hist]) => {
      const i = hist.findIndex((h) => h.data_date === date);
      const cur = i >= 0 ? hist[i] : null;
      const prev = i > 0 ? hist[i - 1] : null;
      return {
        province, cur, prev, hist: hist.slice(0, i + 1).slice(-8),
        ours: yardCount(province, (t) => t === 'ในเครือ'),
        outside: yardCount(province, (t) => t === 'นอกเครือ'),
        rival: yardCount(province, (t) => t === 'โรงงานคู่แข่ง'),
      };
    }).sort((a, b) => Number(b.cur?.rai ?? 0) - Number(a.cur?.rai ?? 0));
  }, [st.data, date]);

  if (st.loading) return null;
  if (st.error) return <div className="rounded-xl border border-red-100 bg-red-50 p-3 text-xs text-red-700">โหลดภาพรวมรายจังหวัดไม่สำเร็จ: {st.error}</div>;
  if (!table.length) return null;
  const total = table.reduce((s, r) => s + Number(r.cur?.rai ?? 0), 0);
  const partial = table.some((r) => !r.cur || r.cur.tiles_done < r.cur.tiles_total * 0.99); // ขาด 1–2 ช่องที่ GISTDA ตอบผิด ไม่นับว่าค้าง

  return (
    <section className="rounded-2xl border border-neutral-200 bg-white p-3 shadow-sm">
      <div className="mb-2 flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h2 className="text-sm font-semibold text-neutral-800">พื้นที่ปลูกมันรายจังหวัด (GISTDA) · รอบ {thDate(date)}</h2>
        <span className="text-xs text-neutral-500">รวม ≈ {Math.round(total).toLocaleString()} ไร่</span>
        {partial && <span className="text-xs text-amber-700">บางจังหวัดยังเก็บไม่ครบ (ระบบเก็บต่อเองทุกคืน)</span>}
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[640px] text-sm">
          <thead>
            <tr className="border-b text-left text-xs text-neutral-500">
              <th className="py-1.5 pr-2 font-medium">จังหวัด</th>
              <th className="px-2 text-right font-medium">ไร่มัน</th>
              <th className="px-2 text-right font-medium">เทียบรอบก่อน</th>
              <th className="px-2 font-medium">แนวโน้ม</th>
              {!noYardData && <>
              <th className="px-2 text-right font-medium" title="network_type = ในเครือ">ลานในเครือ</th>
              <th className="px-2 text-right font-medium" title="network_type = นอกเครือ">ลานนอกเครือ</th>
              <th className="px-2 text-right font-medium" title="network_type = โรงงานคู่แข่ง">โรงงานคู่แข่ง</th>
              </>}
              <th className="pl-2 text-right font-medium">เก็บแล้ว</th>
            </tr>
          </thead>
          <tbody>
            {table.map((r) => {
              const rai = Number(r.cur?.rai ?? 0);
              const d = r.cur && r.prev ? rai - Number(r.prev.rai) : null;
              const pct = d != null && Number(r.prev!.rai) > 0 ? (d / Number(r.prev!.rai)) * 100 : null;
              const max = Math.max(1, ...r.hist.map((h) => Number(h.rai)));
              return (
                <tr key={r.province} className="border-b border-neutral-100 last:border-0">
                  <td className="py-1.5 pr-2 font-medium text-neutral-800">{r.province}</td>
                  <td className="px-2 text-right tabular-nums">{r.cur ? Math.round(rai).toLocaleString() : '–'}</td>
                  <td className="px-2 text-right text-xs tabular-nums">
                    {d == null ? <span className="text-neutral-300">–</span> : (
                      <span className={`inline-flex items-center gap-0.5 ${d > 0 ? 'text-emerald-700' : d < 0 ? 'text-red-600' : 'text-neutral-500'}`}>
                        {d > 0 ? <ArrowUpRight size={12} /> : d < 0 ? <ArrowDownRight size={12} /> : <Minus size={12} />}
                        {Math.round(Math.abs(d)).toLocaleString()}{pct != null && ` (${pct > 0 ? '+' : ''}${pct.toFixed(0)}%)`}
                      </span>
                    )}
                  </td>
                  <td className="px-2">
                    <div className="flex h-5 items-end gap-0.5" title={r.hist.map((h) => `${thDate(h.data_date)} ${Math.round(Number(h.rai)).toLocaleString()} ไร่`).join('\n')}>
                      {r.hist.map((h) => <span key={h.data_date} className="w-2 rounded-sm bg-orange-400/80" style={{ height: `${Math.max(8, (Number(h.rai) / max) * 100)}%` }} />)}
                    </div>
                  </td>
                  {!noYardData && <>
                  <td className="px-2 text-right tabular-nums text-emerald-700">{yardNum(r.province, r.ours)}</td>
                  <td className="px-2 text-right tabular-nums text-amber-700">{yardNum(r.province, r.outside)}</td>
                  <td className="px-2 text-right tabular-nums text-red-600">{yardNum(r.province, r.rival)}</td>
                  </>}
                  <td className="pl-2 text-right text-xs tabular-nums text-neutral-500">{r.cur ? `${Math.round((r.cur.tiles_done / Math.max(1, r.cur.tiles_total)) * 100)}%` : '0%'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-[11px] leading-relaxed text-neutral-400">
        ไร่มัน = พื้นที่ที่ดาวเทียม GISTDA (40 ม.) จัดเป็นมันสำปะหลังในช่อง ~4 กม. ที่แตะเขตจังหวัด (ช่องคร่อมเขตนับทั้งสองจังหวัด) ใช้ดูขนาดและแนวโน้ม ไม่ใช่ตัวเลขทางการ ·
        {!noYardData && 'จำนวนลานนับจากข้อมูลลานในระบบตามจังหวัดที่บันทึก · '}เส้นขอบจังหวัด: geoBoundaries (OpenStreetMap)
      </p>
    </section>
  );
}
