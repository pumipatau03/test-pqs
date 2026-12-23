import { confirmDialog } from "@/lib/ui";
import { useState } from 'react';
import { Link, useParams, useNavigate } from 'react-router-dom';
import { ChevronLeft, Pencil, Trash2 } from 'lucide-react';
import { useAsync } from '@/lib/useAsync';
import { getFarmer, getPlotsByFarmer, deleteFarmer, getFarmerYards, getFarmerYieldByYear } from '@/lib/queries';
import { plotColor } from '@/lib/colors';
import FarmerForm from '@/components/FarmerForm';
import AttachmentsPanel from '@/components/AttachmentsPanel';
import { usePermissions } from '@/lib/permissions';

function Row({ k, v }: { k: string; v: string | null | undefined }) {
  return (
    <>
      <dt className="text-neutral-400">{k}</dt>
      <dd className="font-medium">{v || '-'}</dd>
    </>
  );
}

// ตัวเลขกดได้ (คุณตั้ม 12 ธ.ค. 69: ทุกตัวเลขกดดูรายละเอียดได้)
const NUM_BTN = 'text-emerald-700 hover:underline decoration-dotted underline-offset-2';

export default function FarmerDetail() {
  const { id = '' } = useParams();
  const nav = useNavigate();
  // Academic (14 ธ.ค. 69): ไม่มีข้อมูลใบชั่ง → ไม่ดึง/ไม่แสดงลานที่ขาย และผลผลิตรายปีจากใบชั่ง
  const { canWrite, canDelete, noYardData, loading: permLoading } = usePermissions();
  const [reload, setReload] = useState(0);
  const [edit, setEdit] = useState(false);
  const [busy, setBusy] = useState(false);
  const { data, error, loading } = useAsync(
    async () => {
      const [farmer, plots, yards, yieldYears] = await Promise.all([
        getFarmer(id), getPlotsByFarmer(id),
        noYardData ? Promise.resolve([]) : getFarmerYards(id),
        noYardData ? Promise.resolve([]) : getFarmerYieldByYear(id),
      ]);
      return { farmer, plots, yards, yieldYears };
    },
    [id, reload, noYardData, permLoading]
  );

  async function remove() {
    const n = data?.plots.length ?? 0;
    const msg = n > 0
      ? `ลบเกษตรกรคนนี้? · มี ${n} แปลงผูกอยู่ — ระบบซ่อนเกษตรกร (soft-delete) · แปลงยังอยู่ในระบบ`
      : 'ลบเกษตรกรคนนี้? (ซ่อน · กู้คืนได้)';
    if (!(await confirmDialog(msg, { danger: true, confirmText: 'ลบ' }))) return;
    setBusy(true);
    try { await deleteFarmer(id); nav('/farmers'); } catch { setBusy(false); }
  }

  if (loading) return <main className="p-6 text-neutral-400">กำลังโหลด…</main>;
  if (error) return <main className="p-6 text-red-600">{error}</main>;
  if (!data?.farmer) return <main className="p-6 text-neutral-400">ไม่พบเกษตรกร</main>;

  const { farmer, plots, yards, yieldYears } = data;
  const totalRai = plots.reduce((s, p) => s + (Number(p.area_rai) || 0), 0);
  const soldTons = yards.reduce((s, y) => s + y.tons, 0);
  const yieldTotal = yieldYears.reduce((s, y) => s + y.tons, 0); // รวมผลผลิตรายปี (sys022) — ให้ตรงกับแถวด้านล่าง
  const maxYield = Math.max(1, ...yieldYears.map((y) => y.tons));

  return (
    <main className="mx-auto max-w-[1600px] p-6">
      <Link to="/farmers" className="inline-flex items-center gap-1 text-sm text-emerald-700 hover:underline"><ChevronLeft size={15} /> รายชื่อเกษตรกร</Link>

      <div className="mt-3 rounded-2xl border border-neutral-200 bg-white p-6">
        <div className="flex items-start">
          <div>
            <h1 className="text-2xl font-bold">{farmer.full_name ?? farmer.farmer_id}</h1>
            <div className="mt-1 text-sm text-neutral-400">{farmer.farmer_id}</div>
          </div>
          <div className="ml-auto flex gap-2">
            {canWrite() && <button onClick={() => setEdit(true)} className="inline-flex items-center gap-1 rounded-lg border px-3 py-1.5 text-sm"><Pencil size={14} /> แก้ไข</button>}
            {canDelete && <button onClick={remove} disabled={busy} className="inline-flex items-center gap-1 rounded-lg border border-red-200 px-3 py-1.5 text-sm text-red-600 disabled:opacity-50"><Trash2 size={14} /> ลบ</button>}
          </div>
        </div>
        <dl className="mt-4 grid grid-cols-2 gap-x-6 gap-y-2 text-sm">
          <Row k="เบอร์" v={farmer.phone} />
          <Row k="ประเภท" v={farmer.farmer_type} />
          <Row k="เล่นชื่อ" v={farmer.nickname} />
          <Row k="ที่อยู่" v={[farmer.subdistrict, farmer.district, farmer.province].filter(Boolean).join(' · ')} />
        </dl>
      </div>

      {/* ไฟล์แนบของเกษตรกร (รูปสำรวจ/เอกสาร · สูงสุด 10 ไฟล์) */}
      <div className="mt-4 rounded-2xl border border-neutral-200 bg-white p-4">
        <AttachmentsPanel entityType="farmer" entityId={farmer.farmer_id} title="ไฟล์แนบเกษตรกร" />
      </div>

      <div className="mt-6">
        <div className="mb-2 flex items-center justify-between">
          <h2 className="font-bold">แปลง ({plots.length})</h2>
          <span className="text-sm text-neutral-500">รวม {totalRai.toFixed(1)} ไร่</span>
        </div>
        <div className="space-y-2">
          {plots.map((p) => (
            <div key={p.plot_id} className="flex items-center gap-3 rounded-xl border border-neutral-200 bg-white px-4 py-2 text-sm">
              <span className="h-3 w-3 shrink-0 rounded-full" style={{ background: plotColor(p) }} />
              <span className="font-medium">{p.plot_name ?? p.plot_id}</span>
              <span className="text-neutral-400">
                {/* ไร่ → ประวัติแปลง (หน้า /plots/:id/history) */}
                <button type="button" title="กดดูรายละเอียด" onClick={() => nav(`/plots/${encodeURIComponent(p.plot_id)}/history`)} className={NUM_BTN}>
                  {(Number(p.area_rai) || 0).toFixed(1)}
                </button> ไร่ · {p.plot_status ?? 'ว่าง'}
                {p.parent_plot_id ? ' · แปลงรอง' : ''}
              </span>
            </div>
          ))}
          {plots.length === 0 && (
            <div className="rounded-xl border border-dashed border-neutral-300 p-6 text-center text-sm text-neutral-400">ยังไม่มีแปลง</div>
          )}
        </div>
      </div>

      {/* ผลผลิตรายปี (จากใบชั่ง) */}
      {yieldYears.length > 0 && (
        <div className="mt-6">
          <div className="mb-2 flex items-center justify-between">
            <h2 className="font-bold">ผลผลิตรายปี</h2>
            <span className="text-sm text-neutral-500">รวม {Math.round(yieldTotal).toLocaleString()} ตัน</span>
          </div>
          <div className="rounded-xl border border-neutral-200 bg-white p-4">
            {yieldYears.map((y) => (
              <div key={y.year} className="flex items-center gap-3 py-1 text-sm">
                <span className="w-12 shrink-0 text-neutral-500">{y.year}</span>
                <div className="h-4 flex-1 overflow-hidden rounded bg-neutral-100"><div className="h-full rounded bg-amber-400" style={{ width: `${(y.tons / maxYield) * 100}%` }} /></div>
                <span className="w-24 shrink-0 text-right font-medium">{y.tons.toFixed(1)} ตัน</span>
                <span className="w-14 shrink-0 text-right text-xs text-neutral-400">{y.slips} ใบ</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ขายผลผลิตไปลานไหนบ้าง (จากใบชั่ง) */}
      {!noYardData && <div className="mt-6">
        <div className="mb-2 flex items-center justify-between">
          <h2 className="font-bold">ขายผลผลิตไปลาน ({yards.length})</h2>
          {soldTons > 0 && <span className="text-sm text-neutral-500">รวม {Math.round(soldTons).toLocaleString()} ตัน</span>}
        </div>
        {yards.length === 0 ? (
          <div className="rounded-xl border border-dashed border-neutral-300 p-6 text-center text-sm text-neutral-400">
            ยังไม่มีใบชั่งผูกกับเกษตรกรนี้ — ไปหน้าลานกด "จับคู่ใบชั่ง" ก่อน
          </div>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-neutral-200 bg-white">
            <table className="w-full min-w-[420px] text-sm">
              <thead className="bg-neutral-50 text-left text-neutral-500">
                <tr><th className="px-4 py-2 font-medium">ลาน</th><th className="px-4 py-2 text-right font-medium">ตัน</th><th className="px-4 py-2 text-right font-medium">ใบ</th><th className="px-4 py-2 text-right font-medium">ล่าสุด</th></tr>
              </thead>
              <tbody>
                {yards.map((y) => (
                  <tr key={y.key} className="border-t border-neutral-100">
                    <td className="px-4 py-2">{y.name}{y.yardId ? '' : <span className="ml-1 text-xs text-amber-600">(ยังไม่ผูกทะเบียน)</span>}</td>
                    {/* ลานที่ผูกทะเบียนแล้ว → เปิดรายละเอียดลาน (แผนที่ ?yard= เปิด YardDetail ให้) · ยังไม่ผูก = ตัวเลขธรรมดา */}
                    <td className="px-4 py-2 text-right font-medium">
                      {y.yardId ? (
                        <button type="button" title="กดดูรายละเอียด" onClick={() => nav(`/map?yard=${encodeURIComponent(y.yardId!)}`)} className={NUM_BTN}>
                          {Math.round(y.tons).toLocaleString()}
                        </button>
                      ) : Math.round(y.tons).toLocaleString()}
                    </td>
                    <td className="px-4 py-2 text-right text-neutral-500">
                      {y.yardId ? (
                        <button type="button" title="กดดูรายละเอียด" onClick={() => nav(`/map?yard=${encodeURIComponent(y.yardId!)}`)} className={NUM_BTN}>
                          {y.slips.toLocaleString()}
                        </button>
                      ) : y.slips.toLocaleString()}
                    </td>
                    <td className="px-4 py-2 text-right text-neutral-400">{y.last || '-'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>}

      {edit && <FarmerForm farmer={farmer} onClose={() => setEdit(false)} onSaved={() => setReload((r) => r + 1)} />}
    </main>
  );
}
