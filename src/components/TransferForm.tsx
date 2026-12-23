import { useState } from 'react';
import { transferPlot } from '@/lib/queries';
import { ModalHeader } from '@/lib/ui';

export default function TransferForm({
  plotId,
  farmerId,
  oldStatus,
  onClose,
  onSaved,
}: {
  plotId: string;
  farmerId: string | null;
  oldStatus: string | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [f, setF] = useState({
    newStatus: 'ขายแล้ว',
    name: '',
    phone: '',
    date: new Date().toISOString().slice(0, 10),
    price: '',
    notes: '',
  });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const inp = 'w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm outline-none focus:border-red-400';
  const isSale = f.newStatus === 'ขายแล้ว';

  async function save() {
    if (!f.name.trim()) {
      setErr(`กรอกชื่อผู้${isSale ? 'ซื้อ' : 'รับมรดก'}`);
      return;
    }
    setBusy(true);
    setErr('');
    try {
      await transferPlot(plotId, farmerId, { ...f, oldStatus });
      onSaved();
      onClose();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-[1400] grid place-items-center bg-black/40 p-4">
      <div className="w-full max-w-sm rounded-2xl bg-white p-5" onClick={(e) => e.stopPropagation()}>
        <ModalHeader title={'ขาย / โอน-มรดก'} onClose={onClose} className="text-red-600" gap="mb-3" />
        <div className="space-y-3 text-sm">
          <select value={f.newStatus} onChange={(e) => setF({ ...f, newStatus: e.target.value })} className={inp}>
            <option value="ขายแล้ว">ขายแล้ว</option>
            <option value="โอน/มรดก">โอน/มรดก</option>
          </select>
          <label className="block">
            <span className="text-neutral-500">ชื่อผู้{isSale ? 'ซื้อ' : 'รับมรดก'} *</span>
            <input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} className={inp} />
          </label>
          <div className="grid grid-cols-2 gap-2">
            <label className="block">
              <span className="text-neutral-500">เบอร์ (10 หลัก)</span>
              <input value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value.replace(/\D/g, '').slice(0, 10) })} className={inp} />
            </label>
            <label className="block">
              <span className="text-neutral-500">วันที่</span>
              <input type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} className={inp} />
            </label>
          </div>
          {isSale && (
            <label className="block">
              <span className="text-neutral-500">ราคาขาย (บาท)</span>
              <input type="number" min={0} value={f.price} onChange={(e) => setF({ ...f, price: e.target.value })} className={inp} placeholder="เช่น 500000" />
            </label>
          )}
          <label className="block">
            <span className="text-neutral-500">หมายเหตุ</span>
            <input value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} className={inp} />
          </label>
          {err && <p className="text-red-600">{err}</p>}
        </div>
        <div className="mt-4 flex gap-2">
          <button onClick={onClose} className="flex-1 rounded-lg border py-2 text-sm">ยกเลิก</button>
          <button onClick={save} disabled={busy} className="flex-1 rounded-lg bg-red-600 py-2 text-sm font-medium text-white disabled:opacity-60">
            {busy ? '…' : 'บันทึก'}
          </button>
        </div>
      </div>
    </div>
  );
}
