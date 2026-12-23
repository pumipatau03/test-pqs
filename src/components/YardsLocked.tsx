import { useMemo } from 'react';
import { Lock, Truck } from 'lucide-react';
import { useAsync } from '@/lib/useAsync';
import { getYardsFull } from '@/lib/queries';

// หน้าที่ role "Audit (SC)" เห็นแทนหน้าลาน/เทียบราคา — รู้ว่ามีลานอยู่ แต่ไม่เห็นข้อมูล
// ข้อมูลมาจาก view yards_sc ที่ DB ตัดชื่อ/เจ้าของ/เบอร์/พิกัด/ราคาทิ้งแล้ว (เหลือแค่ จังหวัด/เครือข่าย/สถานะ)
export default function YardsLocked({ title }: { title: string }) {
  const { data, loading } = useAsync(getYardsFull, []);

  const s = useMemo(() => {
    const rows = data ?? [];
    const byProv = new Map<string, number>();
    let network = 0;
    let active = 0;
    rows.forEach((y) => {
      if (y.network_type === 'ในเครือ') network += 1;
      if (y.active !== false) active += 1;
      const p = y.province || 'ไม่ระบุจังหวัด';
      byProv.set(p, (byProv.get(p) ?? 0) + 1);
    });
    return { total: rows.length, network, outside: rows.length - network, active, byProv: [...byProv.entries()].sort((a, b) => b[1] - a[1]) };
  }, [data]);

  return (
    <main className="mx-auto max-w-3xl px-4 py-6">
      <h1 className="mb-4 text-2xl font-extrabold text-neutral-900">{title}</h1>
      <div className="rounded-2xl border border-amber-200 bg-amber-50 p-5">
        <div className="flex items-start gap-3">
          <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-amber-100 text-amber-700">
            <Lock size={20} />
          </div>
          <div>
            <div className="font-bold text-amber-900">คุณไม่มีสิทธิ์เข้าถึงข้อมูลลานรับซื้อ</div>
            <p className="mt-1 text-sm text-amber-800">
              สิทธิ์ของคุณเห็นได้เฉพาะจำนวนลานในระบบ — ไม่สามารถดูชื่อ เจ้าของ ที่ตั้ง ราคา หรือใบชั่งของลานได้
            </p>
          </div>
        </div>
      </div>

      <div className="mt-4 rounded-2xl border border-neutral-200 bg-white p-5 shadow-sm">
        {loading ? (
          <div className="text-sm text-neutral-400">กำลังโหลด…</div>
        ) : (
          <>
            <div className="flex items-center gap-3">
              <Truck size={22} className="text-neutral-400" />
              <div className="text-3xl font-extrabold text-neutral-900">{s.total}</div>
              <div className="text-sm text-neutral-500">ลานในระบบ · ใช้งานอยู่ {s.active}</div>
            </div>
            <div className="mt-3 flex flex-wrap gap-2 text-xs font-semibold">
              <span className="rounded-lg bg-emerald-50 px-2.5 py-1 text-emerald-800">ในเครือ {s.network}</span>
              <span className="rounded-lg bg-neutral-100 px-2.5 py-1 text-neutral-700">นอกเครือ {s.outside}</span>
            </div>
            {s.byProv.length > 0 && (
              <div className="mt-4 border-t border-neutral-100 pt-3">
                <div className="mb-2 text-xs font-bold text-neutral-500">แยกตามจังหวัด</div>
                <div className="grid grid-cols-2 gap-1.5 text-sm sm:grid-cols-3">
                  {s.byProv.map(([p, n]) => (
                    <div key={p} className="flex justify-between rounded-lg bg-neutral-50 px-2.5 py-1.5">
                      <span className="text-neutral-700">{p}</span>
                      <b className="text-neutral-900">{n}</b>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </main>
  );
}
