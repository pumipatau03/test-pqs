import { useMemo, useState } from 'react';
import { X, Wand2, Check, Link2Off } from 'lucide-react';
import { useAsync } from '@/lib/useAsync';
import { toast, backdropClick } from '@/lib/ui';
import {
  getCassavaWeighingMatchPreview, getFarmers,
  saveCassavaSellerMap, saveCassavaSellerMapBulk, deleteCassavaSellerMap, type CassavaMatchCandidate,
} from '@/lib/queries';

const KIND_BADGE: Record<string, string> = {
  saved: 'bg-emerald-100 text-emerald-700',
  exact: 'bg-sky-100 text-sky-700',
  fuzzy: 'bg-amber-100 text-amber-700',
  none: 'bg-neutral-100 text-neutral-500',
};
const KIND_LABEL: Record<string, string> = { saved: 'ยืนยันแล้ว', exact: 'ชื่อตรง', fuzzy: 'ใกล้เคียง', none: 'ไม่พบ' };

export default function MatchCassava({ onClose, onChanged }: { onClose: () => void; onChanged: () => void }) {
  const [reload, setReload] = useState(0);
  const [busy, setBusy] = useState('');
  const [tab, setTab] = useState<'todo' | 'saved'>('todo');
  const { data, loading, error } = useAsync(getCassavaWeighingMatchPreview, [reload]);
  const farmersState = useAsync(getFarmers, []);
  const farmers = farmersState.data ?? [];

  const rows = data ?? [];
  // เรียง: ชื่อตรง → ใกล้เคียง(score สูงก่อน) → ไม่พบ · ให้แถวที่ยืนยันได้อยู่บนสุด
  const todo = useMemo(() => {
    const rank = (k: string) => (k === 'exact' ? 0 : k === 'fuzzy' ? 1 : 2);
    return rows.filter((r) => r.matchKind !== 'saved').sort((a, b) => {
      const d = rank(a.matchKind) - rank(b.matchKind);
      if (d) return d;
      if (a.matchKind === 'fuzzy' && b.matchKind === 'fuzzy') return b.score - a.score;
      return b.tons - a.tons;
    });
  }, [rows]);
  const saved = useMemo(() => rows.filter((r) => r.matchKind === 'saved'), [rows]);
  const exactTodo = useMemo(() => todo.filter((r) => r.matchKind === 'exact' && r.candidateFarmerId), [todo]);
  const list = tab === 'todo' ? todo : saved;

  // แบ่งหน้า + ค้นหา — เดิม render ทั้ง 3400+ แถว × <select> เกษตรกร 174 คน = DOM แสนโหนด ค้าง
  const PER = 30;
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    return s ? list.filter((c) => c.sellerName.toLowerCase().includes(s)) : list;
  }, [list, q]);
  const totalPages = Math.max(1, Math.ceil(filtered.length / PER));
  const pageSafe = Math.min(page, totalPages);
  const pageRows = filtered.slice((pageSafe - 1) * PER, pageSafe * PER);

  async function confirmAllExact() {
    if (exactTodo.length === 0) return;
    setBusy('__bulk__');
    try {
      const n = await saveCassavaSellerMapBulk(exactTodo.map((c) => ({ sellerName: c.sellerName, farmerId: c.candidateFarmerId!, matchKind: 'exact', score: 1 })));
      toast(`ยืนยันชื่อตรง ${n} รายการแล้ว`, 'success');
      setReload((x) => x + 1); onChanged();
    } catch (e) { toast(e instanceof Error ? e.message : String(e), 'error'); }
    finally { setBusy(''); }
  }

  async function confirm(c: CassavaMatchCandidate, farmerId: string, kind: string, score: number) {
    if (!farmerId) return;
    setBusy(c.sellerName);
    try {
      await saveCassavaSellerMap(c.sellerName, farmerId, kind, score);
      toast(`ผูก "${c.sellerName}" แล้ว (${c.slipCount} ใบ · ${Math.round(c.tons)} ตัน)`, 'success');
      setReload((x) => x + 1); onChanged();
    } catch (e) { toast(e instanceof Error ? e.message : String(e), 'error'); }
    finally { setBusy(''); }
  }
  async function unlink(c: CassavaMatchCandidate) {
    setBusy(c.sellerName);
    try { await deleteCassavaSellerMap(c.sellerName); toast('ปลดจับคู่แล้ว', 'info'); setReload((x) => x + 1); onChanged(); }
    catch (e) { toast(e instanceof Error ? e.message : String(e), 'error'); }
    finally { setBusy(''); }
  }

  return (
    <div className="fixed inset-0 z-[1400] grid place-items-center bg-black/40 p-4" onClick={backdropClick(onClose)}>
      <div className="flex max-h-[90vh] w-full max-w-3xl flex-col rounded-2xl bg-white" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-2 border-b border-neutral-100 p-4">
          <Wand2 size={18} className="text-purple-600" />
          <h2 className="text-lg font-bold">จับคู่ใบชั่งจริง → เกษตรกร</h2>
          <button onClick={onClose} className="ml-auto text-neutral-400 hover:text-neutral-700"><X size={18} /></button>
        </div>

        <div className="flex gap-1 border-b border-neutral-100 px-3 pt-2">
          <button onClick={() => { setTab('todo'); setPage(1); }} className={`rounded-t-lg px-3 py-1.5 text-sm ${tab === 'todo' ? 'bg-neutral-100 font-medium' : 'text-neutral-500'}`}>รอจับคู่ ({todo.length})</button>
          <button onClick={() => { setTab('saved'); setPage(1); }} className={`rounded-t-lg px-3 py-1.5 text-sm ${tab === 'saved' ? 'bg-neutral-100 font-medium' : 'text-neutral-500'}`}>จับคู่แล้ว ({saved.length})</button>
          {tab === 'todo' && exactTodo.length > 0 && (
            <button onClick={confirmAllExact} disabled={busy === '__bulk__'} className="ml-auto mb-1 self-center rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-medium text-white disabled:opacity-50">
              <Check size={12} className="inline" /> ยืนยันชื่อตรงทั้งหมด ({exactTodo.length})
            </button>
          )}
        </div>

        {!loading && list.length > 0 && (
          <div className="border-b border-neutral-100 px-4 py-2">
            <input value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} placeholder="ค้นหาชื่อผู้ขาย…"
              className="w-full rounded-lg border border-neutral-300 px-3 py-1.5 text-sm outline-none focus:border-purple-400" />
          </div>
        )}
        <div className="flex-1 overflow-y-auto p-4">
          {loading && <div className="text-neutral-400">กำลังโหลด + จับคู่…</div>}
          {error && <div className="text-red-600">{error}</div>}
          {!loading && filtered.length === 0 && <div className="py-8 text-center text-sm text-neutral-400">— ไม่มีรายการ —</div>}
          <div className="space-y-1.5">
            {pageRows.map((c) => (
              <div key={c.sellerName} className="flex flex-wrap items-center gap-2 rounded-lg border border-neutral-100 px-3 py-2 text-sm">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span className="truncate font-medium">{c.sellerName}</span>
                    <span className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] ${KIND_BADGE[c.matchKind]}`}>{KIND_LABEL[c.matchKind]}{c.matchKind === 'fuzzy' ? ` ${Math.round(c.score * 100)}%` : ''}</span>
                  </div>
                  <div className="text-xs text-neutral-400">{c.slipCount.toLocaleString()} ใบ · {Math.round(c.tons).toLocaleString()} ตัน{c.plants.length ? ` · ${c.plants.join('/')}` : ''}</div>
                </div>

                {tab === 'saved' ? (
                  <>
                    <span className="shrink-0 text-xs text-emerald-700">→ {c.candidateFarmerName}</span>
                    <button onClick={() => unlink(c)} disabled={busy === c.sellerName} className="shrink-0 rounded-lg border border-red-200 px-2 py-1 text-xs text-red-600"><Link2Off size={12} className="inline" /> ปลด</button>
                  </>
                ) : c.matchKind === 'none' ? (
                  <select disabled={busy === c.sellerName} defaultValue="" onChange={(e) => e.target.value && confirm(c, e.target.value, 'manual', 1)}
                    className="shrink-0 rounded-lg border border-neutral-300 px-2 py-1 text-xs">
                    <option value="">เลือกเกษตรกร…</option>
                    {farmers.map((f) => <option key={f.farmer_id} value={f.farmer_id}>{f.full_name ?? f.farmer_id}</option>)}
                  </select>
                ) : (
                  <>
                    <span className="shrink-0 text-xs text-neutral-600">→ {c.candidateFarmerName}</span>
                    <button onClick={() => confirm(c, c.candidateFarmerId!, c.matchKind, c.score)} disabled={busy === c.sellerName} className="shrink-0 rounded-lg bg-emerald-600 px-3 py-1 text-xs font-medium text-white disabled:opacity-50"><Check size={12} className="inline" /> ยืนยัน</button>
                  </>
                )}
              </div>
            ))}
          </div>
          {!loading && totalPages > 1 && (
            <div className="mt-3 flex items-center justify-center gap-2 text-sm">
              <button onClick={() => setPage((p) => Math.max(1, p - 1))} disabled={pageSafe <= 1} className="rounded-lg border px-2 py-1 text-xs disabled:opacity-40">ก่อนหน้า</button>
              <span className="text-xs text-neutral-500">หน้า {pageSafe}/{totalPages} · {filtered.length.toLocaleString()} รายการ</span>
              <button onClick={() => setPage((p) => Math.min(totalPages, p + 1))} disabled={pageSafe >= totalPages} className="rounded-lg border px-2 py-1 text-xs disabled:opacity-40">ถัดไป</button>
            </div>
          )}
        </div>
        <div className="border-t border-neutral-100 p-3 text-xs text-neutral-400">
          จับคู่ = เก็บใน sys011.cassava_seller_map (ไม่แตะ sys022) · ค้นหา/แบ่งหน้า 30 ต่อหน้า
        </div>
      </div>
    </div>
  );
}
