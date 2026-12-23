import { toast } from "@/lib/ui";
import { useState } from 'react';
import { X, Link2, CheckCircle2 } from 'lucide-react';
import { useAsync } from '@/lib/useAsync';
import { autoMatchSlipPlots, getUnmatchedPlotSlips, assignSlipPlot } from '@/lib/queries';
import { backdropClick } from '@/lib/ui';

export default function MatchPlots({ onClose, onChanged }: { onClose: () => void; onChanged: () => void }) {
  const [reload, setReload] = useState(0);
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState('');
  const { data, loading, error } = useAsync(getUnmatchedPlotSlips, [reload]);

  async function runAuto() {
    setBusy('auto'); setMsg('');
    try {
      const r = await autoMatchSlipPlots();
      setMsg(`ผูกแปลงอัตโนมัติ ${r.matched} ใบ · กำกวม(หลายแปลง) ${r.ambiguous} · เกษตรกรไม่มีแปลง ${r.noPlot}`);
      setReload((x) => x + 1); onChanged();
    } catch (e) { setMsg(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(''); }
  }
  async function assign(slipId: string, plotId: string, plotName: string) {
    if (!plotId) return;
    setBusy(slipId);
    try { await assignSlipPlot(slipId, plotId, plotName); setReload((x) => x + 1); onChanged(); }
    catch (e) { toast(e instanceof Error ? e.message : String(e), 'error'); }
    finally { setBusy(''); }
  }

  const slips = data?.slips ?? [];
  const pbf = data?.plotsByFarmer ?? {};

  return (
    <div className="fixed inset-0 z-[1400] grid place-items-center bg-black/40 p-4" onClick={backdropClick(onClose)}>
      <div className="flex max-h-[90vh] w-full max-w-2xl flex-col rounded-2xl bg-white" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-2 border-b border-neutral-100 p-4">
          <h2 className="text-lg font-bold">จับคู่ใบชั่ง → แปลง</h2>
          <button onClick={onClose} className="ml-auto text-neutral-400 hover:text-neutral-700"><X size={18} /></button>
        </div>

        <div className="border-b border-neutral-100 p-3">
          <button onClick={runAuto} disabled={busy === 'auto'} className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-3 py-1.5 text-sm font-medium text-white disabled:opacity-50">
            <Link2 size={15} /> {busy === 'auto' ? 'จับคู่…' : 'จับคู่อัตโนมัติ (เกษตรกรแปลงเดียว)'}
          </button>
          {msg && <div className="mt-2 rounded-lg bg-neutral-50 px-2 py-1 text-xs text-neutral-600">{msg}</div>}
          <p className="mt-1 text-xs text-neutral-400">อัตโนมัติผูกให้เฉพาะเกษตรกรที่มีแปลงเดียว · ที่มีหลายแปลง เลือกเองด้านล่าง</p>
        </div>

        <div className="flex-1 overflow-y-auto p-4">
          {loading && <div className="text-neutral-400">กำลังโหลด…</div>}
          {error && <div className="text-red-600">{error}</div>}
          {!loading && slips.length === 0 && (
            <div className="py-8 text-center text-sm text-neutral-400"><CheckCircle2 size={40} className="mx-auto mb-2 text-emerald-500" />ไม่มีใบชั่งค้างจับคู่แปลง</div>
          )}
          {!loading && slips.length > 0 && (
            <>
              <div className="mb-2 text-sm text-neutral-500">ค้างจับคู่แปลง {slips.length.toLocaleString()} ใบ (มีเกษตรกรแล้ว)</div>
              <div className="space-y-1.5">
                {slips.map((s) => {
                  const plots = s.farmer_id ? (pbf[s.farmer_id] ?? []) : [];
                  return (
                    <div key={s.slip_id} className="flex items-center gap-2 rounded-lg border border-neutral-100 px-3 py-1.5 text-sm">
                      <div className="min-w-0 flex-1">
                        <div className="truncate font-medium">{s.farmer_name}</div>
                        <div className="text-xs text-neutral-400">{s.slip_date ?? '-'} · #{s.slip_no ?? '-'} · {(Number(s.net_kg) || 0).toLocaleString()} กก.</div>
                      </div>
                      {plots.length === 0 ? (
                        <span className="shrink-0 text-xs text-amber-600">ไม่มีแปลง</span>
                      ) : (
                        <select disabled={busy === s.slip_id} defaultValue="" onChange={(e) => { const p = plots.find((x) => x.plot_id === e.target.value); if (p) assign(s.slip_id, p.plot_id, p.name); }}
                          className="shrink-0 rounded-lg border border-neutral-300 px-2 py-1 text-xs">
                          <option value="">เลือกแปลง ({plots.length})</option>
                          {plots.map((p) => <option key={p.plot_id} value={p.plot_id}>{p.name}</option>)}
                        </select>
                      )}
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
