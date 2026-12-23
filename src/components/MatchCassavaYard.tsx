import { useMemo, useState } from 'react';
import { X, Truck, Check, Link2Off } from 'lucide-react';
import { useAsync } from '@/lib/useAsync';
import { toast, backdropClick } from '@/lib/ui';
import {
  getCassavaWeighingYardMatchPreview, getYardsFull,
  saveCassavaYardMap, deleteCassavaYardMap, type CassavaYardCandidate,
} from '@/lib/queries';

const KIND_BADGE: Record<string, string> = {
  saved: 'bg-emerald-100 text-emerald-700', exact: 'bg-sky-100 text-sky-700',
  fuzzy: 'bg-amber-100 text-amber-700', none: 'bg-neutral-100 text-neutral-500',
};
const KIND_LABEL: Record<string, string> = { saved: 'ยืนยันแล้ว', exact: 'ชื่อตรง', fuzzy: 'ใกล้เคียง', none: 'ไม่พบลาน' };

export default function MatchCassavaYard({ onClose, onChanged }: { onClose: () => void; onChanged: () => void }) {
  const [reload, setReload] = useState(0);
  const [busy, setBusy] = useState('');
  const [tab, setTab] = useState<'todo' | 'saved'>('todo');
  const { data, loading, error } = useAsync(getCassavaWeighingYardMatchPreview, [reload]);
  const yardsState = useAsync(getYardsFull, []);
  const yards = yardsState.data ?? [];

  const rows = data ?? [];
  const todo = useMemo(() => rows.filter((r) => r.matchKind !== 'saved'), [rows]);
  const saved = useMemo(() => rows.filter((r) => r.matchKind === 'saved'), [rows]);
  const list = tab === 'todo' ? todo : saved;

  async function confirm(c: CassavaYardCandidate, yardId: string, kind: string, score: number) {
    if (!yardId) return;
    setBusy(c.sellerName);
    try {
      await saveCassavaYardMap(c.sellerName, yardId, kind, score);
      toast(`ผูกลาน "${c.lanName}" แล้ว (${c.slipCount} ใบ · ${Math.round(c.tons)} ตัน)`, 'success');
      setReload((x) => x + 1); onChanged();
    } catch (e) { toast(e instanceof Error ? e.message : String(e), 'error'); }
    finally { setBusy(''); }
  }
  async function unlink(c: CassavaYardCandidate) {
    setBusy(c.sellerName);
    try { await deleteCassavaYardMap(c.sellerName); toast('ปลดจับคู่แล้ว', 'info'); setReload((x) => x + 1); onChanged(); }
    catch (e) { toast(e instanceof Error ? e.message : String(e), 'error'); }
    finally { setBusy(''); }
  }

  return (
    <div className="fixed inset-0 z-[1400] grid place-items-center bg-black/40 p-4" onClick={backdropClick(onClose)}>
      <div className="flex max-h-[90vh] w-full max-w-3xl flex-col rounded-2xl bg-white" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-2 border-b border-neutral-100 p-4">
          <Truck size={18} className="text-red-600" />
          <h2 className="text-lg font-bold">จับคู่ใบชั่งจริง (ลาน) → ทะเบียนลาน</h2>
          <button onClick={onClose} className="ml-auto text-neutral-400 hover:text-neutral-700"><X size={18} /></button>
        </div>

        <div className="flex gap-1 border-b border-neutral-100 px-3 pt-2">
          <button onClick={() => setTab('todo')} className={`rounded-t-lg px-3 py-1.5 text-sm ${tab === 'todo' ? 'bg-neutral-100 font-medium' : 'text-neutral-500'}`}>รอจับคู่ ({todo.length})</button>
          <button onClick={() => setTab('saved')} className={`rounded-t-lg px-3 py-1.5 text-sm ${tab === 'saved' ? 'bg-neutral-100 font-medium' : 'text-neutral-500'}`}>จับคู่แล้ว ({saved.length})</button>
        </div>

        <div className="flex-1 overflow-y-auto p-4">
          {loading && <div className="text-neutral-400">กำลังโหลด + จับคู่…</div>}
          {error && <div className="text-red-600">{error}</div>}
          {!loading && list.length === 0 && <div className="py-8 text-center text-sm text-neutral-400">— ไม่มีรายการ —</div>}
          <div className="space-y-1.5">
            {list.map((c) => (
              <div key={c.sellerName} className="flex flex-wrap items-center gap-2 rounded-lg border border-neutral-100 px-3 py-2 text-sm">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span className="truncate font-medium">ล.{c.lanName}</span>
                    <span className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] ${KIND_BADGE[c.matchKind]}`}>{KIND_LABEL[c.matchKind]}{c.matchKind === 'fuzzy' ? ` ${Math.round(c.score * 100)}%` : ''}</span>
                  </div>
                  <div className="truncate text-xs text-neutral-400">เจ้าของ: {c.ownerName} · {c.slipCount.toLocaleString()} ใบ · {Math.round(c.tons).toLocaleString()} ตัน{c.plants.length ? ` · ${c.plants.join('/')}` : ''}</div>
                </div>

                {tab === 'saved' ? (
                  <>
                    <span className="shrink-0 text-xs text-emerald-700">→ {c.candidateYardName}</span>
                    <button onClick={() => unlink(c)} disabled={busy === c.sellerName} className="shrink-0 rounded-lg border border-red-200 px-2 py-1 text-xs text-red-600"><Link2Off size={12} className="inline" /> ปลด</button>
                  </>
                ) : c.matchKind === 'none' ? (
                  <select disabled={busy === c.sellerName} defaultValue="" onChange={(e) => e.target.value && confirm(c, e.target.value, 'manual', 1)}
                    className="shrink-0 rounded-lg border border-neutral-300 px-2 py-1 text-xs">
                    <option value="">เลือกลาน…</option>
                    {yards.map((y) => <option key={y.yard_id} value={y.yard_id}>{y.yard_name ?? y.yard_id}</option>)}
                  </select>
                ) : (
                  <>
                    <span className="shrink-0 text-xs text-neutral-600">→ {c.candidateYardName}</span>
                    <button onClick={() => confirm(c, c.candidateYardId!, c.matchKind, c.score)} disabled={busy === c.sellerName} className="shrink-0 rounded-lg bg-emerald-600 px-3 py-1 text-xs font-medium text-white disabled:opacity-50"><Check size={12} className="inline" /> ยืนยัน</button>
                  </>
                )}
              </div>
            ))}
          </div>
        </div>
        <div className="border-t border-neutral-100 p-3 text-xs text-neutral-400">
          จับจากผู้ขายที่มี "(ล.ชื่อลาน)" → เก็บใน sys011.cassava_yard_map · ต้องรัน SQL สร้างตารางก่อน
        </div>
      </div>
    </div>
  );
}
