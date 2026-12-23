import { toast } from "@/lib/ui";
import { useState } from 'react';
import { X, Wand2, CheckCircle2, Check } from 'lucide-react';
import { useAsync } from '@/lib/useAsync';
import { getFuzzyMatchCandidates, confirmFuzzyMatch, type FuzzyCandidate } from '@/lib/queries';
import { backdropClick } from '@/lib/ui';

function scoreColor(score: number) {
  if (score >= 0.9) return 'bg-emerald-50 text-emerald-800 border-emerald-200';
  if (score >= 0.8) return 'bg-amber-50 text-amber-800 border-amber-200';
  return 'bg-orange-50 text-orange-800 border-orange-200';
}

export default function MatchFuzzy({ onClose, onChanged }: { onClose: () => void; onChanged: () => void }) {
  const [reload, setReload] = useState(0);
  const [busy, setBusy] = useState('');
  const [dismissed, setDismissed] = useState<Set<string>>(new Set());
  const { data, loading, error } = useAsync(() => getFuzzyMatchCandidates(), [reload]);

  const rowKey = (c: FuzzyCandidate) => `${c.kind}:${c.rawName}`;
  const candidates = (data ?? []).filter((c) => !dismissed.has(rowKey(c)));

  async function confirm(c: FuzzyCandidate) {
    setBusy(rowKey(c));
    try {
      const n = await confirmFuzzyMatch(c.kind, c.rawName, c.candidateId);
      toast(`ผูก "${c.rawName}" → ${c.candidateName} แล้ว ${n} ใบ`, 'success');
      setReload((x) => x + 1);
      onChanged();
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e), 'error');
    } finally {
      setBusy('');
    }
  }

  return (
    <div className="fixed inset-0 z-[1400] grid place-items-center bg-black/40 p-4" onClick={backdropClick(onClose)}>
      <div className="flex max-h-[90vh] w-full max-w-2xl flex-col rounded-2xl bg-white" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-2 border-b border-neutral-100 p-4">
          <Wand2 size={18} className="text-purple-600" />
          <h2 className="text-lg font-bold">จับคู่ชื่อพิมพ์เพี้ยน (Fuzzy)</h2>
          <button onClick={onClose} className="ml-auto text-neutral-400 hover:text-neutral-700"><X size={18} /></button>
        </div>
        <p className="border-b border-neutral-100 bg-neutral-50 px-4 py-2 text-xs text-neutral-500">
          รายการนี้คือชื่อในใบชั่งที่ exact-match ปกติจับคู่ไม่ได้ แต่คล้ายกับชื่อจริงในระบบมาก — ตรวจสอบแล้วค่อยกดยืนยันทีละรายการ ไม่มีการเขียนอัตโนมัติ
        </p>

        <div className="flex-1 overflow-y-auto p-4">
          {loading && <div className="text-neutral-400">กำลังคำนวณความคล้าย…</div>}
          {error && <div className="text-red-600">{error}</div>}
          {!loading && candidates.length === 0 && (
            <div className="py-8 text-center text-sm text-neutral-400">
              <CheckCircle2 size={40} className="mx-auto mb-2 text-emerald-500" />ไม่มีรายการเสนอจับคู่ (พิมพ์เพี้ยน) ตอนนี้
            </div>
          )}
          {!loading && candidates.length > 0 && (
            <div className="space-y-1.5">
              {candidates.map((c) => (
                <div key={rowKey(c)} className="flex items-center gap-2 rounded-lg border border-neutral-100 px-3 py-2 text-sm">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className="rounded-md bg-neutral-100 px-1.5 py-0.5 text-[10px] font-bold text-neutral-500">
                        {c.kind === 'farmer' ? 'เกษตรกร' : 'ลาน'}
                      </span>
                      <span className="truncate font-medium">"{c.rawName}"</span>
                      <span className="shrink-0 text-neutral-300">→</span>
                      <span className="truncate font-bold text-neutral-800">{c.candidateName}</span>
                    </div>
                    <div className="mt-0.5 text-xs text-neutral-400">
                      {c.slipCount.toLocaleString()} ใบ · {(c.totalKg / 1000).toFixed(1)} ตัน
                    </div>
                  </div>
                  <span className={`shrink-0 rounded-md border px-1.5 py-0.5 text-[11px] font-bold ${scoreColor(c.score)}`}>
                    {(c.score * 100).toFixed(0)}%
                  </span>
                  <button
                    onClick={() => setDismissed((d) => new Set(d).add(rowKey(c)))}
                    disabled={busy === rowKey(c)}
                    className="shrink-0 rounded-lg border border-neutral-200 px-2 py-1 text-xs text-neutral-500 hover:bg-neutral-50"
                  >
                    ไม่ใช่
                  </button>
                  <button
                    onClick={() => confirm(c)}
                    disabled={busy === rowKey(c)}
                    className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-purple-600 px-2.5 py-1 text-xs font-bold text-white disabled:opacity-50"
                  >
                    <Check size={13} /> {busy === rowKey(c) ? '…' : 'ยืนยัน'}
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
