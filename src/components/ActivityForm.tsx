import { confirmDialog, toast, ModalHeader } from "@/lib/ui";
import { useState } from 'react';
import { createActivity, updateActivity, deleteActivity, type Cycle, type ActivityRow } from '@/lib/queries';
import { ACT_DETAIL_TEMPLATES, detailPairs } from '@/lib/activityTemplates';
import { ACTIVITY_TYPES } from '@/lib/colors';
import { usePermissions } from '@/lib/permissions';
import AttachmentsPanel from '@/components/AttachmentsPanel';
import PendingFiles from '@/components/PendingFiles';
import { uploadAttachment } from '@/lib/attachments';

export default function ActivityForm({
  plotId,
  cycles,
  activity,
  onClose,
  onSaved,
}: {
  plotId: string;
  cycles: Cycle[];
  activity?: ActivityRow | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { canDelete, isPowerAdmin } = usePermissions();
  const editing = !!activity;
  // แก้ไขกิจกรรมหลังบันทึกแล้ว = เฉพาะ Power Admin, Agri/Sourcing ดูได้อย่างเดียว
  const readOnly = editing && !isPowerAdmin;
  const [type, setType] = useState(activity?.activity_type ?? '');
  const [b, setB] = useState({
    activity_date: activity?.activity_date ?? new Date().toISOString().slice(0, 10),
    worker: activity?.worker ?? '',
    cost: activity?.cost != null ? String(activity.cost) : '',
    amount: activity?.amount != null ? String(activity.amount) : '',
    unit: activity?.unit ?? '',
    notes: activity?.notes ?? '',
    cycle_id: activity?.cycle_id ?? cycles.find((c) => c.status === 'Active')?.cycle_id ?? '',
  });
  const [details, setDetails] = useState<Record<string, string>>(
    activity?.details && typeof activity.details === 'object' ? (activity.details as Record<string, string>) : {}
  );
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [pending, setPending] = useState<File[]>([]);
  const [shrinking, setShrinking] = useState(false);
  const [progress, setProgress] = useState('');
  const tpl = ACT_DETAIL_TEMPLATES[type] ?? [];

  async function save() {
    if (!type) {
      setErr('เลือกประเภทกิจกรรม');
      return;
    }
    setBusy(true);
    setErr('');
    try {
      if (editing) {
        await updateActivity(activity!.activity_id, {
          cycle_id: b.cycle_id || null, activity_type: type, activity_date: b.activity_date,
          amount: b.amount, unit: b.unit, cost: b.cost, worker: b.worker, notes: b.notes, details,
        });
      } else {
        const id = await createActivity({
          plot_id: plotId, cycle_id: b.cycle_id || null, activity_type: type, activity_date: b.activity_date,
          amount: b.amount, unit: b.unit, cost: b.cost, worker: b.worker, notes: b.notes, details,
        });
        // กิจกรรมบันทึกแล้ว · ไฟล์ไหนอัปไม่ผ่านไม่ย้อนกิจกรรม — แจ้งให้แนบเพิ่มในรายละเอียดกิจกรรม
        let failed = 0;
        for (let i = 0; i < pending.length; i++) {
          setProgress(`กำลังอัปโหลดไฟล์ ${i + 1}/${pending.length}…`);
          try { await uploadAttachment('activity', id, pending[i]); } catch { failed++; }
        }
        if (failed) toast(`บันทึกกิจกรรม ${id} แล้ว แต่แนบไฟล์ไม่สำเร็จ ${failed} ไฟล์ — เปิดรายละเอียดกิจกรรมเพื่อแนบเพิ่ม`, 'error');
        else if (pending.length) toast(`บันทึกกิจกรรม ${id} พร้อมไฟล์แนบ ${pending.length} ไฟล์แล้ว`, 'success');
      }
      onSaved();
      onClose();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
      setBusy(false);
      setProgress('');
    }
  }

  async function remove() {
    if (!(await confirmDialog('ลบกิจกรรมนี้?', { danger: true, confirmText: 'ลบ' }))) return;
    setBusy(true);
    setErr('');
    try {
      await deleteActivity(activity!.activity_id);
      onSaved();
      onClose();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  }

  const inp = 'w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm outline-none focus:border-cyan-500';

  return (
    <div className="fixed inset-0 z-[1400] grid place-items-center bg-black/40 p-4">
      <div className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-2xl bg-white p-5" onClick={(e) => e.stopPropagation()}>
        <ModalHeader title={readOnly ? 'รายละเอียดกิจกรรม' : editing ? 'แก้ไขกิจกรรม' : 'บันทึกกิจกรรม'} onClose={onClose} className="text-cyan-700" gap="mb-3" />

        {readOnly ? (
          <div className="space-y-2 text-sm">
            <div className="flex justify-between"><span className="text-neutral-500">ประเภท</span><b>{activity!.activity_type ?? '-'}</b></div>
            <div className="flex justify-between"><span className="text-neutral-500">วันที่</span><span>{activity!.activity_date ?? '-'}</span></div>
            {activity!.worker && <div className="flex justify-between"><span className="text-neutral-500">ผู้ทำ</span><span>{activity!.worker}</span></div>}
            {activity!.cost != null && <div className="flex justify-between"><span className="text-neutral-500">ราคา</span><span>฿{activity!.cost}</span></div>}
            {activity!.amount != null && <div className="flex justify-between"><span className="text-neutral-500">จำนวน</span><span>{activity!.amount} {activity!.unit ?? ''}</span></div>}
            {detailPairs(activity!.details).length > 0 && (
              <div className="rounded-lg bg-cyan-50/60 p-2">
                {detailPairs(activity!.details).map((p) => (
                  <div key={p.label} className="flex justify-between text-cyan-800"><span>{p.label}</span><b>{p.val}</b></div>
                ))}
              </div>
            )}
            {activity!.notes && <div><span className="text-neutral-500">หมายเหตุ</span><div className="mt-0.5">{activity!.notes}</div></div>}
            <p className="pt-1 text-xs text-neutral-400">แก้ไข/ลบได้เฉพาะ Power Admin</p>
            <div className="border-t border-neutral-100 pt-2"><AttachmentsPanel entityType="activity" entityId={activity!.activity_id} /></div>
          </div>
        ) : (
        <div className="space-y-3 text-sm">
          <label className="block">
            <span className="text-neutral-500">ประเภทกิจกรรม *</span>
            <select
              value={type}
              onChange={(e) => {
                setType(e.target.value);
                setDetails({});
              }}
              className={inp}
            >
              <option value="">— เลือก —</option>
              {ACTIVITY_TYPES.map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
          </label>

          {/* field เฉพาะชนิด */}
          {tpl.length > 0 && (
            <div className="grid grid-cols-2 gap-2 rounded-lg bg-cyan-50/60 p-2">
              {tpl.map((f) => (
                <label key={f.k} className="block">
                  <span className="text-xs text-neutral-500">
                    {f.l}
                    {f.u ? ` (${f.u})` : ''}
                  </span>
                  {f.t === 'select' ? (
                    <select
                      value={details[f.k] ?? ''}
                      onChange={(e) => setDetails({ ...details, [f.k]: e.target.value })}
                      className={inp}
                    >
                      <option value="">—</option>
                      {f.o!.map((o) => (
                        <option key={o}>{o}</option>
                      ))}
                    </select>
                  ) : (
                    <input
                      type={f.t === 'number' ? 'number' : 'text'}
                      value={details[f.k] ?? ''}
                      onChange={(e) => setDetails({ ...details, [f.k]: e.target.value })}
                      className={inp}
                    />
                  )}
                </label>
              ))}
            </div>
          )}

          <div className="grid grid-cols-2 gap-2">
            <label className="block">
              <span className="text-neutral-500">วันที่</span>
              <input type="date" value={b.activity_date} onChange={(e) => setB({ ...b, activity_date: e.target.value })} className={inp} />
            </label>
            <label className="block">
              <span className="text-neutral-500">ผู้ทำ</span>
              <input value={b.worker} onChange={(e) => setB({ ...b, worker: e.target.value })} className={inp} />
            </label>
          </div>
          {cycles.length > 0 && (
            <label className="block">
              <span className="text-neutral-500">รอบปลูก</span>
              <select value={b.cycle_id} onChange={(e) => setB({ ...b, cycle_id: e.target.value })} className={inp}>
                <option value="">— ไม่ผูก —</option>
                {cycles.map((c) => (
                  <option key={c.cycle_id} value={c.cycle_id}>
                    {c.plant_type ?? c.cycle_id} · {c.start_date ?? ''}
                  </option>
                ))}
              </select>
            </label>
          )}
          <div className={`grid gap-2 ${tpl.length === 0 ? 'grid-cols-3' : 'grid-cols-1'}`}>
            {/* จำนวน/หน่วย: เฉพาะกิจกรรมที่ไม่มี field เฉพาะของตัวเอง (กันกรอกซ้ำความหมายกับ field ด้านบน) */}
            {tpl.length === 0 && (
              <>
                <label className="block">
                  <span className="text-neutral-500">จำนวน</span>
                  <input type="number" value={b.amount} onChange={(e) => setB({ ...b, amount: e.target.value })} className={inp} />
                </label>
                <label className="block">
                  <span className="text-neutral-500">หน่วย</span>
                  <input value={b.unit} onChange={(e) => setB({ ...b, unit: e.target.value })} className={inp} />
                </label>
              </>
            )}
            <label className="block">
              <span className="text-neutral-500">฿</span>
              <input type="number" value={b.cost} onChange={(e) => setB({ ...b, cost: e.target.value })} className={inp} />
            </label>
          </div>
          <label className="block">
            <span className="text-neutral-500">หมายเหตุ</span>
            <input value={b.notes} onChange={(e) => setB({ ...b, notes: e.target.value })} className={inp} />
          </label>
          {editing
            ? <AttachmentsPanel entityType="activity" entityId={activity!.activity_id} />
            : <PendingFiles files={pending} onChange={setPending} disabled={busy} noun="กิจกรรม" hint="รูปถ่ายงาน/ใบเสร็จ/เอกสาร" onBusyChange={setShrinking} />}
          {progress && <p className="text-xs text-cyan-700">{progress}</p>}
          {err && <p className="text-red-600">{err}</p>}
        </div>
        )}
        <div className="mt-4 flex gap-2">
          {editing && canDelete && <button onClick={remove} disabled={busy} className="rounded-lg border border-red-200 px-3 py-2 text-sm text-red-600 disabled:opacity-60">ลบ</button>}
          <button onClick={onClose} className="flex-1 rounded-lg border py-2 text-sm">{readOnly ? 'ปิด' : 'ยกเลิก'}</button>
          {!readOnly && (
            <button onClick={save} disabled={busy || shrinking} className="flex-1 rounded-lg bg-cyan-600 py-2 text-sm font-medium text-white disabled:opacity-60">
              {busy ? 'บันทึก…' : 'บันทึก'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
