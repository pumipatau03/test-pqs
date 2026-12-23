import { useState } from 'react';
import { Check, X, ExternalLink } from 'lucide-react';
import { toast } from '@/lib/ui';
import { useAsync } from '@/lib/useAsync';
import { useAuth } from '@/lib/auth';
import { Skeleton } from '@/components/States';
import {
  getKpiLeadRequests, decideKpiLead, kpiViewUrl, KPI_STATUS_LABEL, KPI_STATUS_STYLE, type KpiLeadRequest,
} from '@/lib/kpiAccess';

// ตั้งค่า › คำขอสิทธิ์ KPI (Power Admin) — ขั้น 1 ของการขอสิทธิ์ดู KPI Dashboard
// อนุมัติแล้วคำขอไปรอ Admin KPI (ขั้น 2) ที่ KPI › จัดการผู้ใช้งาน · ปฏิเสธต้องใส่เหตุผล · อนุมัติของตัวเองไม่ได้
const fmt = (s: string | null) => (s ? new Date(s).toLocaleString('th-TH', { dateStyle: 'medium', timeStyle: 'short' }) : '');

function PendingRow({ r, mine, onDone }: { r: KpiLeadRequest; mine: boolean; onDone: () => void }) {
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  async function decide(approve: boolean) {
    if (!approve && !note.trim()) { toast('กรุณาระบุเหตุผลที่ไม่อนุมัติ', 'error'); return; }
    setBusy(true);
    try {
      await decideKpiLead(r.request_id, approve, note.trim());
      toast(approve ? 'อนุมัติแล้ว — ส่งต่อให้ Admin KPI (ขั้น 2)' : 'ไม่อนุมัติคำขอแล้ว', 'success');
      onDone();
    } catch (e) {
      toast(e instanceof Error ? e.message : 'บันทึกไม่สำเร็จ', 'error');
      setBusy(false);
    }
  }
  return (
    <div className="rounded-xl border border-amber-200 bg-white p-3 text-sm">
      <div className="flex flex-wrap items-baseline gap-x-2">
        <span className="font-bold text-neutral-900">{r.full_name || r.email}</span>
        <span className="text-xs text-neutral-500">{r.email}{r.source_role ? ` · ${r.source_role}` : ''}</span>
        <span className="ml-auto text-xs text-neutral-400">{fmt(r.created_at)}</span>
      </div>
      <div className="mt-1 text-neutral-700">เหตุผล: {r.reason}</div>
      {mine ? (
        <div className="mt-2 text-xs text-amber-700">คำขอของคุณเอง — ให้ Power Admin คนอื่นอนุมัติ</div>
      ) : (
        <div className="mt-2 flex flex-wrap gap-2">
          <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} placeholder="หมายเหตุ (ต้องใส่ถ้าไม่อนุมัติ)"
            className="min-w-[12rem] flex-1 rounded-lg border border-neutral-300 px-2.5 py-1.5 text-sm outline-none focus:border-emerald-500" />
          <button onClick={() => decide(true)} disabled={busy} className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 font-bold text-white hover:bg-emerald-500 disabled:opacity-50"><Check size={14} /> อนุมัติ</button>
          <button onClick={() => decide(false)} disabled={busy} className="inline-flex items-center gap-1 rounded-lg border border-red-200 px-3 py-1.5 text-red-600 hover:bg-red-50 disabled:opacity-50"><X size={14} /> ไม่อนุมัติ</button>
        </div>
      )}
    </div>
  );
}

export default function KpiAccessRequests() {
  const { session } = useAuth();
  const me = (session?.user.email ?? '').toLowerCase();
  const [reload, setReload] = useState(0);
  const { data, loading, error } = useAsync(() => getKpiLeadRequests(), [reload]);
  const rows = data ?? [];
  const pending = rows.filter((r) => r.status === 'pending_lead');
  const history = rows.filter((r) => r.status !== 'pending_lead');

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-sky-200 bg-sky-50 p-3 text-sm text-sky-900">
        ผู้ใช้กด "ดูรายละเอียดใน KPI" แล้วยังไม่มีสิทธิ์ จะส่งคำขอมาที่นี่ก่อน (<b>ขั้น 1</b> — หัวหน้าฝั่งลาน)
        → อนุมัติแล้วไปรอ <b>Admin KPI</b> (ขั้น 2) ที่{' '}
        <a href={kpiViewUrl('admin_users')} target="_blank" rel="noopener" className="inline-flex items-center gap-0.5 font-semibold underline">KPI › จัดการผู้ใช้งาน <ExternalLink size={12} /></a>
        {' '}→ ได้สิทธิ์ดูอย่างเดียว (VIEWER)
      </div>

      {loading && <Skeleton rows={3} />}
      {error && <div className="text-sm text-red-600">{error}</div>}

      {!loading && !error && (
        <>
          <div>
            <h3 className="mb-2 font-bold">รออนุมัติขั้น 1 ({pending.length})</h3>
            {pending.length === 0
              ? <div className="rounded-xl border border-dashed border-neutral-300 p-4 text-center text-sm text-neutral-400">ไม่มีคำขอรออนุมัติ</div>
              : <div className="space-y-2">{pending.map((r) => <PendingRow key={r.request_id} r={r} mine={r.email === me} onDone={() => setReload((x) => x + 1)} />)}</div>}
          </div>

          {history.length > 0 && (
            <div>
              <h3 className="mb-2 font-bold">ประวัติ 90 วัน</h3>
              <div className="overflow-x-auto rounded-xl border border-neutral-200 bg-white">
                <table className="w-full min-w-[640px] text-sm">
                  <thead className="bg-neutral-50 text-left text-xs text-neutral-500">
                    <tr><th className="px-3 py-2 font-medium">ผู้ขอ</th><th className="px-3 py-2 font-medium">ส่งเมื่อ</th><th className="px-3 py-2 font-medium">สถานะ</th><th className="px-3 py-2 font-medium">ขั้น 1</th><th className="px-3 py-2 font-medium">ขั้น 2</th></tr>
                  </thead>
                  <tbody>
                    {history.map((r) => (
                      <tr key={r.request_id} className="border-t border-neutral-100 align-top">
                        <td className="px-3 py-2"><div className="font-medium">{r.full_name || r.email}</div><div className="text-xs text-neutral-400">{r.email}</div></td>
                        <td className="px-3 py-2 text-xs text-neutral-500">{fmt(r.created_at)}</td>
                        <td className="px-3 py-2"><span className={`rounded-md px-2 py-0.5 text-xs font-semibold ${KPI_STATUS_STYLE[r.status]}`}>{KPI_STATUS_LABEL[r.status]}</span></td>
                        <td className="px-3 py-2 text-xs text-neutral-500">{r.lead_by ? <>{r.lead_by}<br />{fmt(r.lead_at)}{r.lead_note ? ` — ${r.lead_note}` : ''}</> : '-'}</td>
                        <td className="px-3 py-2 text-xs text-neutral-500">{r.kpi_by ? <>{r.kpi_by}<br />{fmt(r.kpi_at)}{r.kpi_note ? ` — ${r.kpi_note}` : ''}</> : '-'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
