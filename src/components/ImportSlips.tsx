import { useState } from 'react';
import { CheckCircle2 } from 'lucide-react';
import { parseSlipsFile, importSlips, type SlipRow } from '@/lib/importSlips';
import { ModalHeader } from '@/lib/ui';

export default function ImportSlips({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const [rows, setRows] = useState<SlipRow[] | null>(null);
  const [fileName, setFileName] = useState('');
  const [busy, setBusy] = useState(false);
  const [prog, setProg] = useState(0);
  const [err, setErr] = useState('');
  const [result, setResult] = useState<{ inserted: number; skipped: number } | null>(null);

  async function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setFileName(file.name);
    setErr('');
    setResult(null);
    try {
      setRows(await parseSlipsFile(file));
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : String(e2));
    }
  }

  async function run() {
    if (!rows) return;
    setBusy(true);
    setErr('');
    setProg(0);
    try {
      const r = await importSlips(rows, (d, t) => setProg(Math.round((d / t) * 100)));
      setResult(r);
      onDone();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  const tons = rows ? rows.reduce((s, r) => s + ((Number(r.gross_kg) || 0) - (Number(r.tare_kg) || 0) - (Number(r.deduct_kg) || 0)), 0) / 1000 : 0;

  return (
    <div className="fixed inset-0 z-[1400] grid place-items-center bg-black/40 p-4">
      <div className="w-full max-w-md rounded-2xl bg-white p-5" onClick={(e) => e.stopPropagation()}>
        <ModalHeader title={'นำเข้าใบชั่ง (Excel)'} onClose={onClose} className="text-green-700" gap="mb-3" />

        {!result ? (
          <>
            <input type="file" accept=".xlsx,.xls,.csv" onChange={onFile} className="w-full text-sm" />
            {rows && (
              <div className="mt-3 rounded-lg bg-neutral-50 p-3 text-sm">
                <div>ไฟล์: <b>{fileName}</b></div>
                <div>อ่านได้ <b>{rows.length.toLocaleString()}</b> ใบ · น้ำหนักสุทธิ ~<b>{Math.round(tons).toLocaleString()}</b> ตัน</div>
                <div className="mt-1 text-xs text-neutral-400">เลขใบชั่งซ้ำจะถูกข้ามอัตโนมัติ · net คำนวณเอง</div>
              </div>
            )}
            {busy && (
              <div className="mt-3">
                <div className="h-2 overflow-hidden rounded bg-neutral-100">
                  <div className="h-full bg-green-500" style={{ width: `${prog}%` }} />
                </div>
                <div className="mt-1 text-center text-xs text-neutral-500">{prog}%</div>
              </div>
            )}
            {err && <p className="mt-2 text-sm text-red-600">{err}</p>}
            <div className="mt-4 flex gap-2">
              <button onClick={onClose} className="flex-1 rounded-lg border py-2 text-sm">ยกเลิก</button>
              <button onClick={run} disabled={!rows || busy} className="flex-1 rounded-lg bg-green-600 py-2 text-sm font-medium text-white disabled:opacity-50">
                {busy ? 'นำเข้า…' : 'นำเข้า'}
              </button>
            </div>
          </>
        ) : (
          <div className="text-center">
            <CheckCircle2 size={44} className="mx-auto text-green-600" />
            <div className="mt-2 text-sm">
              นำเข้าใหม่ <b className="text-green-700">{result.inserted.toLocaleString()}</b> ใบ · ข้ามซ้ำ {result.skipped.toLocaleString()} ใบ
            </div>
            <button onClick={onClose} className="mt-4 w-full rounded-lg bg-green-600 py-2 text-sm font-medium text-white">เสร็จ</button>
          </div>
        )}
      </div>
    </div>
  );
}
