import { useState } from 'react';
import { CheckCircle2 } from 'lucide-react';
import { parseKml, importKmlYards, type KmlPin } from '@/lib/importKml';
import { NETWORK_TYPES } from '@/lib/colors';
import { ModalHeader } from '@/lib/ui';

export default function ImportKml({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const [pins, setPins] = useState<KmlPin[] | null>(null);
  const [fileName, setFileName] = useState('');
  const [network, setNetwork] = useState('นอกเครือ');
  const [busy, setBusy] = useState(false);
  const [prog, setProg] = useState(0);
  const [err, setErr] = useState('');
  const [result, setResult] = useState<{ inserted: number; skipped: number } | null>(null);

  async function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setFileName(file.name);
    setErr(''); setResult(null); setPins(null);
    try {
      setPins(parseKml(await file.text()));
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : String(e2));
    }
  }

  async function run() {
    if (!pins) return;
    setBusy(true); setErr(''); setProg(0);
    try {
      const r = await importKmlYards(pins, network, (d, t) => setProg(Math.round((d / t) * 100)));
      setResult(r);
      onDone();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-[1400] grid place-items-center bg-black/40 p-4">
      <div className="w-full max-w-md rounded-2xl bg-white p-5" onClick={(e) => e.stopPropagation()}>
        <ModalHeader title={'นำเข้าลานจาก KML'} onClose={onClose} className="text-red-700" gap="mb-3" />
        {!result ? (
          <>
            <input type="file" accept=".kml,.xml" onChange={onFile} className="w-full text-sm" />
            {pins && (
              <div className="mt-3 space-y-2 rounded-lg bg-neutral-50 p-3 text-sm">
                <div>ไฟล์: <b>{fileName}</b></div>
                <div>พบหมุด <b>{pins.length.toLocaleString()}</b> จุด</div>
                <label className="block">
                  <span className="text-neutral-500">ประเภทเครือข่าย (ทุกลานที่นำเข้า)</span>
                  <select value={network} onChange={(e) => setNetwork(e.target.value)} className="mt-1 w-full rounded-lg border border-neutral-300 px-2 py-1.5">
                    {NETWORK_TYPES.map((n) => <option key={n}>{n}</option>)}
                  </select>
                </label>
                <div className="text-xs text-neutral-400">ชื่อลานซ้ำจะถูกข้าม</div>
              </div>
            )}
            {busy && (
              <div className="mt-3">
                <div className="h-2 overflow-hidden rounded bg-neutral-100"><div className="h-full bg-red-500" style={{ width: `${prog}%` }} /></div>
                <div className="mt-1 text-center text-xs text-neutral-500">{prog}%</div>
              </div>
            )}
            {err && <p className="mt-2 text-sm text-red-600">{err}</p>}
            <div className="mt-4 flex gap-2">
              <button onClick={onClose} className="flex-1 rounded-lg border py-2 text-sm">ยกเลิก</button>
              <button onClick={run} disabled={!pins || busy} className="flex-1 rounded-lg bg-red-600 py-2 text-sm font-medium text-white disabled:opacity-50">
                {busy ? 'นำเข้า…' : 'นำเข้า'}
              </button>
            </div>
          </>
        ) : (
          <div className="text-center">
            <CheckCircle2 size={44} className="mx-auto text-red-600" />
            <div className="mt-2 text-sm">เพิ่มลานใหม่ <b className="text-red-700">{result.inserted.toLocaleString()}</b> · ข้ามซ้ำ {result.skipped.toLocaleString()}</div>
            <button onClick={onClose} className="mt-4 w-full rounded-lg bg-red-600 py-2 text-sm font-medium text-white">เสร็จ</button>
          </div>
        )}
      </div>
    </div>
  );
}
