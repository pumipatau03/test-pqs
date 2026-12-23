import { useState } from 'react';
import { saveCycleYield, type Cycle } from '@/lib/queries';
import { ModalHeader } from '@/lib/ui';

export default function CycleYieldForm({ cycle, onClose, onSaved }: { cycle: Cycle; onClose: () => void; onSaved: () => void }) {
  const [tons, setTons] = useState(cycle.harvest_tons != null ? String(cycle.harvest_tons) : '');
  const [rai, setRai] = useState(cycle.harvest_area_rai != null ? String(cycle.harvest_area_rai) : '');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const yieldVal = Number(rai) > 0 ? Number(tons) / Number(rai) : 0;
  const inp = 'w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm outline-none focus:border-emerald-500';

  async function save() {
    setBusy(true); setErr('');
    try {
      await saveCycleYield(cycle.cycle_id, Number(tons) || 0, Number(rai) || 0);
      onSaved(); onClose();
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); setBusy(false); }
  }

  return (
    <div className="fixed inset-0 z-[1400] grid place-items-center bg-black/40 p-4">
      <div className="w-full max-w-xs rounded-2xl bg-white p-5" onClick={(e) => e.stopPropagation()}>
        <ModalHeader title={'บันทึกผลผลิต'} onClose={onClose} className="text-emerald-700" gap="mb-1" />
        <p className="mb-3 text-xs text-neutral-400">{cycle.plant_type ?? cycle.cycle_id} · เริ่ม {cycle.start_date ?? '-'}</p>
        <div className="space-y-3 text-sm">
          <label className="block"><span className="text-neutral-500">น้ำหนัก (ตัน)</span>
            <input type="number" value={tons} onChange={(e) => setTons(e.target.value)} className={inp} /></label>
          <label className="block"><span className="text-neutral-500">พื้นที่เก็บ (ไร่)</span>
            <input type="number" value={rai} onChange={(e) => setRai(e.target.value)} className={inp} /></label>
          <div className="rounded-lg bg-emerald-50 px-3 py-2 text-emerald-700">
            ผลผลิต: <b>{yieldVal ? yieldVal.toFixed(2) : '—'}</b> ตัน/ไร่
          </div>
          {err && <p className="text-red-600">{err}</p>}
        </div>
        <div className="mt-4 flex gap-2">
          <button onClick={onClose} className="flex-1 rounded-lg border py-2 text-sm">ยกเลิก</button>
          <button onClick={save} disabled={busy} className="flex-1 rounded-lg bg-emerald-600 py-2 text-sm font-medium text-white disabled:opacity-60">
            {busy ? '…' : 'บันทึก'}
          </button>
        </div>
      </div>
    </div>
  );
}
