import { useMemo, useState } from 'react';
import { Trophy, BarChart3, Filter } from 'lucide-react';
import { useAsync } from '@/lib/useAsync';
import { getCyclePractice, type PracticeRow } from '@/lib/queries';

type VarDef = { id: string; label: string; kind: 'cat' | 'num'; get: (r: PracticeRow) => string | number | null };
const VARS: VarDef[] = [
  { id: 'variety', label: 'พันธุ์มันสำปะหลัง', kind: 'cat', get: (r) => r.variety },
  { id: 'row_gap', label: 'ระยะห่างร่อง (ซม.)', kind: 'num', get: (r) => (r.row_gap_cm != null ? Number(r.row_gap_cm) : null) },
  { id: 'age', label: 'อายุเก็บเกี่ยว (เดือน)', kind: 'num', get: (r) => r.age_months },
  { id: 'fert', label: 'จำนวนครั้งใส่ปุ๋ย', kind: 'num', get: (r) => r.fert_count },
  { id: 'spray', label: 'จำนวนครั้งพ่นยา', kind: 'num', get: (r) => r.spray_count },
];
const fmt = (n: number) => (Math.round(n * 10) / 10).toString();

export default function Analysis() {
  const { data, error, loading } = useAsync(getCyclePractice);
  const [varId, setVarId] = useState(VARS[0].id);
  const vd = VARS.find((v) => v.id === varId)!;
  const rows = data ?? [];

  const { groups, total, n, maxAvg } = useMemo(() => {
    const pts: { y: number; v: string | number }[] = [];
    let tot = 0;
    let cnt = 0;
    rows.forEach((r) => {
      const y = Number(r.yield_ton_per_rai) || 0;
      if (y > 0) {
        tot += y;
        cnt += 1;
      }
      const v = vd.get(r);
      if (y > 0 && v !== null && v !== undefined && v !== '') pts.push({ y, v });
    });
    const g = new Map<string, number[]>();
    const push = (k: string, y: number) => g.set(k, [...(g.get(k) ?? []), y]);
    if (vd.kind === 'num') {
      const nums = pts.map((p) => Number(p.v)).filter((x) => !isNaN(x));
      const uniq = [...new Set(nums)].sort((a, b) => a - b);
      const bucket = uniq.length > 6;
      const min = uniq[0] ?? 0;
      const step = bucket ? ((uniq[uniq.length - 1] ?? 0) - min) / 5 || 1 : 0;
      pts.forEach((p) => {
        const x = Number(p.v);
        const i = Math.min(4, Math.floor((x - min) / step));
        push(bucket ? `${fmt(min + i * step)}–${fmt(min + (i + 1) * step)}` : fmt(x), p.y);
      });
    } else {
      pts.forEach((p) => push(String(p.v), p.y));
    }
    const out = [...g.entries()]
      .map(([k, arr]) => ({ k, n: arr.length, avg: arr.reduce((s, x) => s + x, 0) / arr.length }))
      .sort((a, b) => b.avg - a.avg);
    return { groups: out, total: tot, n: cnt, maxAvg: Math.max(...out.map((r) => r.avg), 1) };
  }, [rows, vd]);

  return (
    <main className="mx-auto max-w-[1600px] px-4 sm:px-6 pt-1.5 sm:pt-2 pb-6">
      {/* Header Bar */}
      <div className="mb-3 border-b border-neutral-200 pb-2.5">
        <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold mb-1">
          <BarChart3 size={13} className="text-emerald-600" />
          <span>Yield Intelligence & Practice Analytics</span>
        </div>
        <h1 className="text-2xl sm:text-3xl font-extrabold text-neutral-900 tracking-tight">
          วิเคราะห์ผลผลิต
        </h1>
        <p className="text-xs text-neutral-500 mt-1">
          เปรียบเทียบผลผลิตเฉลี่ย (ตัน/ไร่) แยกตามปัจจัยและวิธีการปฏิบัติงานทางการเกษตร
        </p>
      </div>

      {loading && (
        <div className="py-12 text-center text-neutral-400">
          <p className="text-sm font-medium">กำลังโหลดข้อมูลวิเคราะห์ผลผลิต…</p>
        </div>
      )}

      {error && (
        <div className="rounded-2xl border border-red-200 bg-red-50 p-4 text-sm font-semibold text-red-700">
          {error}
        </div>
      )}

      {data && (
        <>
          {/* Controls & Summary Toolbar */}
          <div className="mb-6 rounded-2xl border border-neutral-200 bg-white p-4 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <Filter size={16} className="text-emerald-600 shrink-0" />
              <label className="text-xs font-bold text-neutral-700">ปัจจัยที่เปรียบเทียบ:</label>
              <select
                value={varId}
                onChange={(e) => setVarId(e.target.value)}
                className="rounded-xl border border-neutral-200 bg-neutral-50 px-3 py-1.5 text-xs font-bold text-neutral-800 outline-none focus:ring-2 focus:ring-emerald-500 focus:bg-white shadow-sm transition-all"
              >
                {VARS.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="inline-flex items-center gap-2 rounded-xl bg-emerald-50 border border-emerald-200/80 px-3.5 py-1.5 text-xs font-bold text-emerald-800">
              <span>{n} รอบเก็บเกี่ยว</span>
              <span className="text-emerald-300">•</span>
              <span>เฉลี่ยรวม {n ? fmt(total / n) : 0} ตัน/ไร่</span>
            </div>
          </div>

          {groups.length === 0 ? (
            <div className="rounded-2xl border border-amber-200 bg-amber-50/80 p-6 text-center text-xs font-semibold text-amber-900 shadow-sm">
              ยังไม่มีข้อมูลเพียงพอสำหรับ “{vd.label}” — ต้องการข้อมูลผลผลิต (ตัน/ไร่)
              ร่วมกับรายละเอียดกิจกรรมของรอบเดียวกัน
            </div>
          ) : (
            <div className="overflow-x-auto rounded-2xl border border-neutral-200 bg-white shadow-sm">
              <table className="w-full min-w-[480px] text-xs">
                <thead className="bg-neutral-50 text-left border-b border-neutral-200">
                  <tr>
                    <th className="px-4 py-3 font-bold text-neutral-700">{vd.label}</th>
                    <th className="px-4 py-3 text-center font-bold text-neutral-700">จำนวนรอบ</th>
                    <th className="px-4 py-3 font-bold text-neutral-700">ผลผลิตเฉลี่ย (ตัน/ไร่)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-100">
                  {groups.map((r, i) => (
                    <tr key={r.k} className="hover:bg-neutral-50/80 transition-colors">
                      <td className="px-4 py-3 font-bold text-neutral-900">
                        {i === 0 && <Trophy size={14} className="mr-1.5 inline text-amber-500" />}
                        {r.k}
                      </td>
                      <td className="px-4 py-3 text-center font-medium text-neutral-500">{r.n}</td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-3">
                          <div className="h-3.5 flex-1 overflow-hidden rounded-lg bg-neutral-100">
                            <div
                              className="h-full rounded-lg transition-all"
                              style={{
                                width: `${(r.avg / maxAvg) * 100}%`,
                                background:
                                  i === 0
                                    ? 'linear-gradient(90deg, #10b981 0%, #059669 100%)'
                                    : 'linear-gradient(90deg, #6366f1 0%, #4f46e5 100%)',
                              }}
                            />
                          </div>
                          <b className="w-14 text-right font-extrabold text-neutral-900 text-sm">
                            {fmt(r.avg)}
                          </b>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </main>
  );
}

