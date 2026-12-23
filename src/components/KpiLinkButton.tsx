import { useCallback, useEffect, useState } from 'react';
import { BarChart3, Lock, X, Check, Clock, Send, RotateCw } from 'lucide-react';
import { toast, confirmDialog, backdropClick } from '@/lib/ui';
import { useAuth } from '@/lib/auth';
import {
  getKpiAccessStatus, requestKpiAccess, cancelKpiAccess, kpiViewUrl, isOpenRequest,
  KPI_STATUS_LABEL, KPI_STATUS_STYLE, type KpiAccessStatus,
} from '@/lib/kpiAccess';

// ปุ่ม "ดูรายละเอียดใน KPI" — มีสิทธิ์ KPI แล้ว = เปิดหน้านั้นใน KPI Dashboard (แท็บใหม่)
// ยังไม่มีสิทธิ์ = เปิดหน้าต่างขอสิทธิ์ (อนุมัติ 2 ขั้น: หัวหน้าฝั่งลาน → Admin KPI) + ติดตามสถานะ
// Audit (SC) = ปุ่มล็อก (KPI แสดงข้อมูลผู้ขายเต็ม)
// โหลดสถานะไว้ก่อนกด: ต้องตัดสินใจเปิดแท็บได้ทันทีตอนคลิก ไม่งั้นเบราว์เซอร์บล็อกป๊อปอัป
export default function KpiLinkButton({ view, label = 'ดูรายละเอียดใน KPI' }: { view: string; label?: string }) {
  const [open, setOpen] = useState(false);
  // เก็บสถานะเดิมไว้ระหว่างรีเฟรช (หน้าต่างขอสิทธิ์ไม่ปิดเองตอนกด "รีเฟรชสถานะ")
  const [st, setSt] = useState<KpiAccessStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const load = useCallback(() => {
    setLoading(true);
    getKpiAccessStatus().then(setSt).catch(() => setSt(null)).finally(() => setLoading(false));
  }, []);
  useEffect(() => { load(); }, [load]);

  if (st?.blocked) {
    return (
      <span title="บัญชีนี้เปิด KPI ไม่ได้ (ข้อมูลส่วนบุคคล)" className="inline-flex items-center gap-1.5 rounded-lg border border-neutral-200 bg-neutral-50 px-3 py-1.5 text-sm text-neutral-400">
        <Lock size={14} /> {label}
      </span>
    );
  }

  const pending = isOpenRequest(st?.request);
  function click() {
    if (!st) return;
    if (st.has_access) window.open(kpiViewUrl(view), '_blank', 'noopener');
    else setOpen(true);
  }

  return (
    <>
      <button onClick={click} disabled={!st}
        className="inline-flex items-center gap-1.5 rounded-lg border border-sky-300 bg-white px-3 py-1.5 text-sm font-semibold text-sky-800 hover:bg-sky-50 disabled:opacity-50">
        {st && !st.has_access ? (pending ? <Clock size={14} /> : <Lock size={14} />) : <BarChart3 size={14} />}
        {label}
        {st && !st.has_access && <span className="text-xs font-normal text-neutral-500">· {pending ? 'รออนุมัติ' : 'ขอสิทธิ์'}</span>}
      </button>
      {open && st && <KpiAccessModal st={st} refreshing={loading} view={view} onClose={() => setOpen(false)} onChanged={load} />}
    </>
  );
}

const fmt = (s: string | null) => (s ? new Date(s).toLocaleString('th-TH', { dateStyle: 'medium', timeStyle: 'short' }) : '');

function KpiAccessModal({ st, refreshing, view, onClose, onChanged }: { st: KpiAccessStatus; refreshing: boolean; view: string; onClose: () => void; onChanged: () => void }) {
  const { session } = useAuth();
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const req = st.request;
  const pending = isOpenRequest(req);
  // ขั้นที่ผ่านแล้ว: 0 = ยังไม่ส่ง · 1 = ส่งแล้ว · 2 = หัวหน้าผ่าน · 3 = Admin KPI ผ่าน
  const done = !req || !pending ? (st.has_access ? 3 : 0) : req.status === 'pending_lead' ? 1 : 2;
  const steps = ['ส่งคำขอ', 'หัวหน้าฝั่งลาน (Power Admin farmerinfo)', 'Admin KPI', 'ได้สิทธิ์ดู KPI'];

  async function submit() {
    if (reason.trim().length < 5) { toast('กรุณาระบุเหตุผลที่ต้องการดู KPI', 'error'); return; }
    setBusy(true);
    try {
      await requestKpiAccess(reason.trim(), view);
      toast('ส่งคำขอแล้ว — รอหัวหน้าฝั่งลานอนุมัติ (ขั้น 1/2)', 'success');
      onChanged();
      onClose();
    } catch (e) {
      toast(e instanceof Error ? e.message : 'ส่งคำขอไม่สำเร็จ', 'error');
    } finally { setBusy(false); }
  }
  async function cancel() {
    if (!(await confirmDialog('ยกเลิกคำขอสิทธิ์ KPI นี้?', { danger: true, confirmText: 'ยกเลิกคำขอ' }))) return;
    setBusy(true);
    try { await cancelKpiAccess(); toast('ยกเลิกคำขอแล้ว', 'success'); onChanged(); onClose(); }
    catch (e) { toast(e instanceof Error ? e.message : 'ยกเลิกไม่สำเร็จ', 'error'); }
    finally { setBusy(false); }
  }

  return (
    <div className="fixed inset-0 z-[1500] flex items-start justify-center overflow-y-auto bg-black/40 p-3 sm:p-6" onClick={backdropClick(onClose)}>
      <div className="w-full max-w-md rounded-2xl bg-neutral-50 shadow-xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between rounded-t-2xl border-b border-neutral-200 bg-white px-4 py-3">
          <h2 className="font-bold text-neutral-900">ขอสิทธิ์ดู KPI Dashboard</h2>
          <button onClick={onClose} className="rounded-lg p-1 text-neutral-500 hover:bg-neutral-100"><X size={18} /></button>
        </div>
        <div className="space-y-4 p-4 text-sm">
          <p className="text-neutral-600">
            บัญชีนี้ยังไม่มีสิทธิ์ดูหน้านี้ใน KPI Dashboard
            {st.kpi_role === 'EXTERNAL_VIEWER' && ' (ตอนนี้เปิดได้เฉพาะข้อมูลผู้ขายรายคนจากหน้าเกษตรกร)'}
            {' '}— ส่งคำขอได้ อนุมัติ 2 ขั้นตามลำดับ
          </p>

          <ol className="space-y-1.5 rounded-xl border border-neutral-200 bg-white p-3">
            {steps.map((s, i) => {
              const ok = i < done || (i === 0 && done > 0);
              const now = pending && i === done;
              return (
                <li key={s} className={`flex items-center gap-2 ${ok ? 'text-emerald-700' : now ? 'font-semibold text-sky-800' : 'text-neutral-400'}`}>
                  <span className={`grid h-5 w-5 shrink-0 place-items-center rounded-full text-[11px] font-bold ${ok ? 'bg-emerald-600 text-white' : now ? 'bg-sky-600 text-white' : 'bg-neutral-200 text-neutral-500'}`}>
                    {ok ? <Check size={12} /> : i + 1}
                  </span>
                  {s}{now && <span className="text-xs font-normal">· กำลังรอ</span>}
                </li>
              );
            })}
          </ol>

          {req && (
            <div className="rounded-xl border border-neutral-200 bg-white p-3">
              <div className="mb-1 flex items-center gap-2">
                <span className="text-xs text-neutral-500">คำขอล่าสุด · {fmt(req.created_at)}</span>
                <span className={`ml-auto rounded-md px-2 py-0.5 text-xs font-semibold ${KPI_STATUS_STYLE[req.status]}`}>{KPI_STATUS_LABEL[req.status]}</span>
              </div>
              <div className="text-neutral-700">เหตุผล: {req.reason}</div>
              {req.lead_at && <div className="mt-1 text-xs text-neutral-500">ขั้น 1 · {req.lead_by} · {fmt(req.lead_at)}{req.lead_note ? ` — ${req.lead_note}` : ''}</div>}
              {req.kpi_at && <div className="mt-0.5 text-xs text-neutral-500">ขั้น 2 · {req.kpi_by} · {fmt(req.kpi_at)}{req.kpi_note ? ` — ${req.kpi_note}` : ''}</div>}
            </div>
          )}

          {st.has_access ? (
            <a href={kpiViewUrl(view)} target="_blank" rel="noopener" onClick={onClose}
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-emerald-600 py-2.5 font-bold text-white hover:bg-emerald-500">
              <BarChart3 size={14} /> ได้สิทธิ์แล้ว — เปิด KPI
            </a>
          ) : pending ? (
            <div className="flex gap-2">
              <button onClick={onChanged} disabled={busy || refreshing} className="inline-flex flex-1 items-center justify-center gap-1 rounded-xl border border-neutral-300 bg-white py-2 hover:bg-neutral-50"><RotateCw size={14} className={refreshing ? 'animate-spin' : ''} /> รีเฟรชสถานะ</button>
              <button onClick={cancel} disabled={busy} className="flex-1 rounded-xl border border-red-200 bg-white py-2 text-red-600 hover:bg-red-50 disabled:opacity-50">ยกเลิกคำขอ</button>
            </div>
          ) : (
            <div className="space-y-2">
              <label className="block text-xs text-neutral-500">เหตุผลที่ต้องการดู KPI (หัวหน้าและ Admin KPI จะเห็น)</label>
              <textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={3} maxLength={500}
                placeholder="เช่น ใช้เทียบยอดรับซื้อรายโรงงานประกอบการวางแผนลงพื้นที่"
                className="w-full rounded-lg border border-neutral-300 px-2.5 py-1.5 outline-none focus:border-sky-500" />
              <button onClick={submit} disabled={busy} className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-sky-700 py-2.5 font-bold text-white hover:bg-sky-600 disabled:opacity-50">
                <Send size={14} /> {busy ? 'กำลังส่ง…' : 'ส่งคำขอสิทธิ์'}
              </button>
            </div>
          )}

          <p className="text-xs text-neutral-400">
            อนุมัติครบแล้วจะได้สิทธิ์ "ดูอย่างเดียว" (VIEWER) · เข้า KPI ด้วยบัญชีเดียวกับที่ใช้ที่นี่{session?.user.email ? ` (${session.user.email})` : ''}
          </p>
        </div>
      </div>
    </div>
  );
}
