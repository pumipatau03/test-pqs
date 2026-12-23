import { useState } from 'react';
import { changePlant } from '@/lib/queries';
import { PLANT_COLORS } from '@/lib/colors';
import { ModalHeader } from '@/lib/ui';

export default function PlantChangeForm({
  plotId,
  farmerId,
  oldPlant,
  onClose,
  onSaved,
}: {
  plotId: string;
  farmerId: string | null;
  oldPlant: string | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const PLANTS = Object.keys(PLANT_COLORS);
  const [plant, setPlant] = useState('');
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  async function save() {
    if (!plant) {
      setErr('เลือกพืชใหม่');
      return;
    }
    setBusy(true);
    setErr('');
    try {
      await changePlant(plotId, farmerId, oldPlant, plant, { date, reason });
      onSaved();
      onClose();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-[1400] grid place-items-center bg-black/40 p-4">
      <div className="w-full max-w-xs rounded-2xl bg-white p-5" onClick={(e) => e.stopPropagation()}>
        <ModalHeader title={'เปลี่ยนพืช'} onClose={onClose} className="text-emerald-700" gap="mb-3" />
        <div className="text-sm text-neutral-500">พืชเดิม: {oldPlant ?? '—'}</div>
        <select value={plant} onChange={(e) => setPlant(e.target.value)} className="mt-2 w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm">
          <option value="">— พืชใหม่ —</option>
          {PLANTS.map((p) => (
            <option key={p}>{p}</option>
          ))}
        </select>
        <label className="mt-2 block text-sm">
          <span className="text-neutral-500">วันที่เปลี่ยน</span>
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="mt-1 w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm" />
        </label>
        <label className="mt-2 block text-sm">
          <span className="text-neutral-500">เหตุผล (ถ้ามี)</span>
          <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="เช่น มันสำปะหลังราคาตก, ดินไม่เหมาะ" className="mt-1 w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm" />
        </label>
        {err && <p className="mt-2 text-sm text-red-600">{err}</p>}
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
