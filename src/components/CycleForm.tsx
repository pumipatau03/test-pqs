import { confirmDialog, ModalHeader } from "@/lib/ui";
import { useState } from 'react';
import { createCycle, updateCycle, deleteCycle, getYardsFull, getBranchesFull, type Cycle } from '@/lib/queries';
import { PLANT_COLORS } from '@/lib/colors';
import { usePermissions } from '@/lib/permissions';
import { useAsync } from '@/lib/useAsync';


export default function CycleForm({
  plotId,
  cycle,
  onClose,
  onSaved,
}: {
  plotId: string;
  cycle?: Cycle | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { canDelete } = usePermissions();
  const { data: yards } = useAsync(getYardsFull, []);
  const { data: branches } = useAsync(getBranchesFull, []);
  const PLANTS = Object.keys(PLANT_COLORS);
  const editing = !!cycle;
  const [f, setF] = useState({
    plant_type: cycle?.plant_type ?? 'มันสำปะหลัง',
    start_date: cycle?.start_date ?? new Date().toISOString().slice(0, 10),
    harvest_date: cycle?.harvest_date ?? '',
    status: cycle?.status ?? 'Active',
    plan_fertilizer: cycle?.plan_fertilizer != null ? String(cycle.plan_fertilizer) : '',
    plan_weed: cycle?.plan_weed != null ? String(cycle.plan_weed) : '',
    plan_pest: cycle?.plan_pest != null ? String(cycle.plan_pest) : '',
    sold_to_yard_id: cycle?.sold_to_yard_id ?? '',
    sold_to_branch_id: cycle?.sold_to_branch_id ?? '',
    sold_channel: cycle?.sold_channel ?? '',
  });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const inp = 'w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm outline-none focus:border-emerald-500';

  async function save() {
    setBusy(true);
    setErr('');
    try {
      if (editing) await updateCycle(cycle!.cycle_id, plotId, f);
      else await createCycle(plotId, f);
      onSaved();
      onClose();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  }

  async function remove() {
    if (!(await confirmDialog('ลบรอบปลูกนี้?', { danger: true, confirmText: 'ลบ' }))) return;
    setBusy(true);
    setErr('');
    try {
      await deleteCycle(cycle!.cycle_id, plotId);
      onSaved();
      onClose();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-[1400] grid place-items-center bg-black/40 p-4">
      <div className="max-h-[90vh] w-full max-w-sm overflow-y-auto rounded-2xl bg-white p-5" onClick={(e) => e.stopPropagation()}>
        <ModalHeader title={editing ? 'แก้ไขรอบปลูก' : 'เปิดรอบปลูกใหม่'} onClose={onClose} className="text-emerald-700" gap="mb-3" />
        <div className="space-y-3 text-sm">
          <label className="block">
            <span className="text-neutral-500">พืช</span>
            <select value={f.plant_type} onChange={(e) => setF({ ...f, plant_type: e.target.value })} className={inp}>
              {PLANTS.map((p) => (
                <option key={p}>{p}</option>
              ))}
            </select>
          </label>
          <div className="grid grid-cols-2 gap-2">
            <label className="block">
              <span className="text-neutral-500">วันเริ่ม</span>
              <input type="date" value={f.start_date} onChange={(e) => setF({ ...f, start_date: e.target.value })} className={inp} />
            </label>
            <label className="block">
              <span className="text-neutral-500">คาดเก็บ</span>
              <input type="date" value={f.harvest_date} onChange={(e) => setF({ ...f, harvest_date: e.target.value })} className={inp} />
            </label>
          </div>
          {editing && (
            <label className="block">
              <span className="text-neutral-500">สถานะ</span>
              <select value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })} className={inp}>
                <option value="Active">กำลังปลูก</option>
                <option value="Harvested">เก็บเกี่ยวแล้ว</option>
              </select>
            </label>
          )}
          <div>
            <div className="mb-1 text-neutral-500">แผนดูแล (จำนวนครั้งตลอดรอบ)</div>
            <div className="grid grid-cols-3 gap-2">
              <label className="block">
                <span className="text-xs text-neutral-400">ใส่ปุ๋ย</span>
                <input type="number" min={0} value={f.plan_fertilizer} onChange={(e) => setF({ ...f, plan_fertilizer: e.target.value })} className={inp} placeholder="ครั้ง" />
              </label>
              <label className="block">
                <span className="text-xs text-neutral-400">กำจัดวัชพืช</span>
                <input type="number" min={0} value={f.plan_weed} onChange={(e) => setF({ ...f, plan_weed: e.target.value })} className={inp} placeholder="ครั้ง" />
              </label>
              <label className="block">
                <span className="text-xs text-neutral-400">พ่นยา</span>
                <input type="number" min={0} value={f.plan_pest} onChange={(e) => setF({ ...f, plan_pest: e.target.value })} className={inp} placeholder="ครั้ง" />
              </label>
            </div>
          </div>
          <div>
            <div className="mb-1 text-neutral-500">ขายผลผลิต (กรอกตอนเก็บเกี่ยวได้)</div>
            <div className="grid grid-cols-2 gap-2">
              <label className="block">
                <span className="text-xs text-neutral-400">ลาน</span>
                <select value={f.sold_to_yard_id} onChange={(e) => setF({ ...f, sold_to_yard_id: e.target.value })} className={inp}>
                  <option value="">— ไม่ระบุ —</option>
                  {(yards ?? []).map((y) => <option key={y.yard_id} value={y.yard_id}>{y.yard_name ?? y.yard_id}</option>)}
                </select>
              </label>
              <label className="block">
                <span className="text-xs text-neutral-400">สาขา</span>
                <select value={f.sold_to_branch_id} onChange={(e) => setF({ ...f, sold_to_branch_id: e.target.value })} className={inp}>
                  <option value="">— ไม่ระบุ —</option>
                  {(branches ?? []).map((b) => <option key={b.branch_id} value={b.branch_id}>{b.branch_name ?? b.branch_id}</option>)}
                </select>
              </label>
            </div>
            <label className="mt-2 block">
              <span className="text-xs text-neutral-400">ช่องทางขาย</span>
              <input value={f.sold_channel} onChange={(e) => setF({ ...f, sold_channel: e.target.value })} className={inp} placeholder="เช่น ขายตรง, ผ่านนายหน้า" />
            </label>
          </div>
          {err && <p className="text-red-600">{err}</p>}
        </div>
        <div className="mt-4 flex gap-2">
          {editing && canDelete && <button onClick={remove} disabled={busy} className="rounded-lg border border-red-200 px-3 py-2 text-sm text-red-600 disabled:opacity-60">ลบ</button>}
          <button onClick={onClose} className="flex-1 rounded-lg border py-2 text-sm">ยกเลิก</button>
          <button onClick={save} disabled={busy} className="flex-1 rounded-lg bg-emerald-600 py-2 text-sm font-medium text-white disabled:opacity-60">
            {busy ? 'บันทึก…' : 'บันทึก'}
          </button>
        </div>
      </div>
    </div>
  );
}
