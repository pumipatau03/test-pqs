import { toast, confirmDialog } from "@/lib/ui";
import { useState } from 'react';
import { X, Pencil, Flag, Plus, Trash2, RefreshCw, AlertTriangle, Factory, MessageSquareWarning } from 'lucide-react';
import { useAsync } from '@/lib/useAsync';
import {
  getYardSlipsDetail, getYardHistory, getYardTargets, getYardDeliveries, getPriceSurveys, getD365SyncStatus,
  addYardHistory, saveYardTarget, addYardDelivery, addPriceSurvey, setYardAlert,
  deleteYardHistory, deleteYardTarget, deleteYardDelivery, deletePriceSurvey, type YardFull, type D365SyncStatus,
} from '@/lib/queries';
import { usePermissions } from '@/lib/permissions';
import { groupFactoryPrices, addFactoryPrice, deleteFactoryPrice, getOurAvgPrice } from '@/lib/queries';
import { listAttachments } from '@/lib/attachments';
import AttachmentsPanel from './AttachmentsPanel';
import YardSlipsPanel from './YardSlipsPanel';
import NavigateButton from './NavigateButton';
import { backdropClick } from '@/lib/ui';

// ปุ่มลบแถว (gate canDelete ในตัว)
function DelBtn({ onDel }: { onDel: () => Promise<void> }) {
  const { canDelete } = usePermissions();
  if (!canDelete) return null;
  return (
    <button
      onClick={async () => { if (await confirmDialog('ลบรายการนี้?', { danger: true, confirmText: 'ลบ' })) { try { await onDel(); } catch (e) { toast(e instanceof Error ? e.message : String(e), 'error'); } } }}
      className="text-neutral-300 hover:text-red-600"
    ><Trash2 size={13} /></button>
  );
}

type Tab = 'slips' | 'price' | 'history' | 'targets' | 'deliveries' | 'files';

export default function YardDetail({ yard, onClose, onEdit, onChanged }: {
  yard: YardFull; onClose: () => void; onEdit: (y: YardFull) => void; onChanged: () => void;
}) {
  const { canWrite, isAuditSC } = usePermissions();
  const canEdit = canWrite();
  // โรงงานคู่แข่ง: ไม่มีใบชั่ง/เป้าหมาย/ส่งของ (เราไม่ได้ซื้อ) · แท็บแรก = ราคารับซื้อ (คุณเบนส์ 23 พ.ย. 2569)
  const isFactory = yard.network_type === 'โรงงานคู่แข่ง';
  const [tab, setTab] = useState<Tab>(isFactory ? 'price' : 'slips');
  const [reload, setReload] = useState(0);
  const [busy, setBusy] = useState(false);
  const [alertOpen, setAlertOpen] = useState(false);
  const [whyOpen, setWhyOpen] = useState(false);
  const [alertReason, setAlertReason] = useState(yard.alert_reason ?? 'สงสัยขายที่อื่น');
  const { data, loading } = useAsync(async () => ({
    slips: isFactory ? [] : await getYardSlipsDetail(yard.yard_id),
    prices: await getPriceSurveys(yard.yard_id),
    history: await getYardHistory(yard.yard_id),
    targets: isFactory ? [] : await getYardTargets(yard.yard_id),
    deliveries: isFactory ? [] : await getYardDeliveries(yard.yard_id),
    sync: isFactory ? null : await getD365SyncStatus().catch(() => null),
    ours: isFactory ? await getOurAvgPrice().catch(() => null) : null,
    files: await listAttachments('yard', yard.yard_id).catch(() => []),
  }), [yard.yard_id, reload]);
  const [fileCount, setFileCount] = useState<number | null>(null);

  const slips = data?.slips ?? [];
  const totalTons = slips.reduce((s, r) => s + (Number(r.net_kg) || 0), 0) / 1000;

  // ไม่มีปุ่มลบลานบนหน้าลานแล้ว (คุณตั้ม 12 ธ.ค. 69): ลานที่เลิกส่งให้ปักธง/บันทึกเหตุผลแทน ประวัติจะได้ไม่หาย

  // ปลดธง = ทำทันที · ปักธง = เปิด modal ใส่เหตุผลก่อน
  async function toggleAlert() {
    if (!yard.alert_flag) { setAlertReason(yard.alert_reason ?? 'สงสัยขายที่อื่น'); setAlertOpen(true); return; }
    setBusy(true);
    try { await setYardAlert(yard.yard_id, false, ''); onChanged(); onClose(); }
    catch (e) { toast(e instanceof Error ? e.message : String(e), 'error'); }
    finally { setBusy(false); }
  }
  async function confirmFlag() {
    setBusy(true);
    try { await setYardAlert(yard.yard_id, true, alertReason.trim()); onChanged(); onClose(); }
    catch (e) { toast(e instanceof Error ? e.message : String(e), 'error'); }
    finally { setBusy(false); setAlertOpen(false); }
  }

  const factoryPrices = isFactory ? groupFactoryPrices(data?.prices ?? []) : [];
  const tabs: [Tab, string, number][] = isFactory ? [
    ['price', 'ราคารับซื้อ', factoryPrices.length],
    ['history', 'ประวัติ', data?.history.length ?? 0],
    ['files', 'ไฟล์แนบ', fileCount ?? data?.files.length ?? 0],
  ] : [
    ['slips', 'ใบชั่ง', slips.length],
    ['price', 'ราคาสำรวจ', data?.prices.length ?? 0],
    ['history', 'ประวัติ', data?.history.length ?? 0],
    ['targets', 'เป้าหมาย', data?.targets.length ?? 0],
    ['deliveries', 'ส่งของ', data?.deliveries.length ?? 0],
    ['files', 'ไฟล์แนบ', fileCount ?? data?.files.length ?? 0],
  ];

  return (
    <div className="fixed inset-0 z-[1400] grid place-items-center bg-black/40 p-4" onClick={backdropClick(onClose)}>
      <div className="flex max-h-[90vh] w-full max-w-4xl flex-col rounded-2xl bg-white" onClick={(e) => e.stopPropagation()}>
        {/* header */}
        <div className="flex items-start gap-2 border-b border-neutral-100 p-4">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              {isFactory && <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-red-600 text-white"><Factory size={15} /></span>}
              <h2 className="truncate text-lg font-bold">{yard.yard_name ?? yard.yard_id}</h2>
              {yard.alert_flag && <span className="inline-flex items-center gap-1 rounded bg-red-100 px-2 py-0.5 text-xs font-medium text-red-700"><Flag size={11} /> เตือน</span>}
            </div>
            <div className="text-sm text-neutral-500">
              {[yard.district, yard.province].filter(Boolean).join(' · ') || '-'}
              {yard.network_type ? ` · ${yard.network_type}` : ''}
              {yard.phone ? ` · ${yard.phone}` : ''}
            </div>
            {!isFactory && <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
              <span>รวมทั้งหมด <b className="text-emerald-700">{Math.round(totalTons).toLocaleString()}</b> ตัน · {slips.length.toLocaleString()} ใบ</span>
              <SyncBadge sync={data?.sync ?? null} lastSlip={slips[0]?.slip_date ?? null} />
            </div>}
            {!isFactory && (yard.buy_price_default != null || yard.capacity_ton_day != null || yard.distance_km != null) && (
              <div className="mt-1 flex flex-wrap gap-1.5 text-xs">
                {yard.buy_price_default != null && <span className="rounded bg-emerald-100 px-2 py-0.5 font-medium text-emerald-700">ราคาสำรวจ ฿{yard.buy_price_default}/กก.</span>}
                {yard.capacity_ton_day != null && <span className="rounded bg-sky-100 px-2 py-0.5 text-sky-700">กำลังซื้อ {yard.capacity_ton_day} ตัน/วัน</span>}
                {yard.distance_km != null && <span className="rounded bg-neutral-100 px-2 py-0.5 text-neutral-600">ระยะ {yard.distance_km} กม.</span>}
              </div>
            )}
            {yard.alert_flag && yard.alert_reason && <div className="mt-1 text-xs text-red-600">ธง: {yard.alert_reason}</div>}
            {!isFactory && !loading && <WhyBadge history={data?.history ?? []} lastSlip={slips[0]?.slip_date ?? null} onOpen={canEdit ? () => setWhyOpen(true) : undefined} />}
          </div>
          <NavigateButton lat={yard.latitude} lng={yard.longitude} />
          {canEdit && !isFactory && <button onClick={() => setWhyOpen(true)} className="rounded-lg border border-amber-300 px-2 py-1.5 text-xs text-amber-700"><MessageSquareWarning size={13} className="inline" /> ทำไมไม่ส่งมัน</button>}
          {canEdit && <button onClick={() => onEdit(yard)} className="rounded-lg border px-2 py-1.5 text-xs"><Pencil size={13} className="inline" /> แก้</button>}
          {canEdit && (
            <button onClick={toggleAlert} disabled={busy} className={`rounded-lg border px-2 py-1.5 text-xs ${yard.alert_flag ? 'border-red-300 text-red-600' : 'text-neutral-600'}`}>
              <Flag size={13} className="inline" /> {yard.alert_flag ? 'ปลดธง' : 'ปักธง'}
            </button>
          )}
          <button onClick={onClose} className="text-neutral-400 hover:text-neutral-700"><X size={18} /></button>
        </div>

        {whyOpen && <WhyForm yardId={yard.yard_id} lastSlip={slips[0]?.slip_date ?? null} onClose={() => setWhyOpen(false)} onSaved={() => { setWhyOpen(false); setReload((r) => r + 1); setTab('history'); }} />}
        {/* tabs */}
        <div className="flex gap-1 border-b border-neutral-100 px-3 pt-2">
          {tabs.map(([k, label, n]) => (
            <button key={k} onClick={() => setTab(k)} className={`rounded-t-lg px-3 py-1.5 text-sm ${tab === k ? 'bg-neutral-100 font-medium' : 'text-neutral-500'}`}>
              {label} ({n})
            </button>
          ))}
        </div>

        <div className="flex-1 overflow-y-auto p-4">
          {loading && <div className="text-neutral-400">กำลังโหลด…</div>}
          {!loading && tab === 'slips' && <YardSlipsPanel slips={slips} targets={data!.targets} canKpi={!isAuditSC} />}
          {!loading && tab === 'price' && isFactory && <FactoryPriceTab yardId={yard.yard_id} rows={factoryPrices} ours={data?.ours ?? null} onSaved={() => { setReload((r) => r + 1); onChanged(); }} />}
          {!loading && tab === 'price' && !isFactory && <PriceTab yardId={yard.yard_id} rows={data!.prices} onSaved={() => { setReload((r) => r + 1); onChanged(); }} />}
          {!loading && tab === 'history' && <HistoryTab yardId={yard.yard_id} rows={data!.history} onSaved={() => { setReload((r) => r + 1); }} />}
          {!loading && tab === 'targets' && <TargetsTab yardId={yard.yard_id} rows={data!.targets} onSaved={() => setReload((r) => r + 1)} />}
          {!loading && tab === 'deliveries' && <DeliveriesTab yardId={yard.yard_id} rows={data!.deliveries} onSaved={() => setReload((r) => r + 1)} />}
          {!loading && tab === 'files' && <AttachmentsPanel entityType="yard" entityId={yard.yard_id} title="ไฟล์แนบลาน" onChanged={setFileCount} />}
        </div>
      </div>

      {/* modal ปักธงเตือน — ใส่เหตุผล */}
      {alertOpen && (
        <div className="fixed inset-0 z-[1500] grid place-items-center bg-black/40 p-4" onClick={backdropClick(() => setAlertOpen(false))}>
          <div className="w-full max-w-sm rounded-2xl bg-white p-4" onClick={(e) => e.stopPropagation()}>
            <div className="mb-2 flex items-center gap-2 font-bold text-red-700"><Flag size={16} /> ปักธงเตือน · {yard.yard_name ?? yard.yard_id}</div>
            <label className="text-xs text-neutral-500">เหตุผล</label>
            <textarea value={alertReason} onChange={(e) => setAlertReason(e.target.value)} rows={3} autoFocus
              className="mt-1 w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm" placeholder="เช่น สงสัยขายที่อื่น / ยอดตก / ราคาผิดปกติ" />
            <div className="mt-3 flex justify-end gap-2">
              <button onClick={() => setAlertOpen(false)} className="rounded-lg border px-3 py-1.5 text-sm text-neutral-600">ยกเลิก</button>
              <button onClick={confirmFlag} disabled={busy || !alertReason.trim()} className="rounded-lg bg-red-600 px-3 py-1.5 text-sm font-medium text-white disabled:opacity-50">ปักธง</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ป้ายสถานะข้อมูลมันลาน (D365) — เวลาดึงสำเร็จล่าสุด + ลานนี้ส่งล่าสุด · ไม่ได้ดึงเกิน 2 ชม. = สีส้มเตือน
function SyncBadge({ sync, lastSlip }: { sync: D365SyncStatus | null; lastSlip: string | null }) {
  if (!sync?.last_sync) return null;
  const t = new Date(sync.last_sync);
  const stale = Date.now() - t.getTime() > 2 * 3600 * 1000;
  const when = t.toLocaleString('th-TH', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  const day = (s: string) => new Date(s).toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: '2-digit' });
  return (
    <span title="ใบชั่งมันลานดึงจาก D365 อัตโนมัติทุก 30 นาที"
      className={`ml-auto inline-flex items-center gap-1 rounded px-2 py-0.5 text-xs ${stale ? 'bg-amber-100 text-amber-700' : 'bg-sky-50 text-sky-700'}`}>
      {stale ? <AlertTriangle size={12} /> : <RefreshCw size={12} />}
      D365 อัปเดต {when}{lastSlip ? ` · ลานนี้ส่งล่าสุด ${day(lastSlip)}` : ''}
    </span>
  );
}

function PriceTab({ yardId, rows, onSaved }: { yardId: string; rows: { survey_id: string; survey_date: string | null; price_per_kg: number | null; starch_pct: number | null; capacity_ton_day: number | null; source: string | null; notes: string | null }[]; onSaved: () => void }) {
  const { canWrite } = usePermissions();
  const canEdit = canWrite();
  const [f, setF] = useState({ survey_date: new Date().toISOString().slice(0, 10), price_per_kg: '', starch_pct: '', capacity_ton_day: '', source: '', notes: '' });
  const [busy, setBusy] = useState(false);
  async function add() {
    if (!f.price_per_kg) { toast('ใส่ราคา', 'error'); return; }
    setBusy(true);
    try { await addPriceSurvey({ yard_id: yardId, ...f }); setF({ survey_date: new Date().toISOString().slice(0, 10), price_per_kg: '', starch_pct: '', capacity_ton_day: '', source: '', notes: '' }); onSaved(); }
    catch (e) { toast(e instanceof Error ? e.message : String(e), 'error'); }
    finally { setBusy(false); }
  }
  // กราฟเทรนด์ (เก่า→ใหม่)
  const chron = [...rows].reverse();
  const prices = chron.map((r) => Number(r.price_per_kg) || 0);
  const min = Math.min(...prices, ...(prices.length ? [] : [0]));
  const max = Math.max(1, ...prices);
  return (
    <div className="space-y-3">
      {canEdit && (
        <div className="rounded-lg border border-neutral-200 p-3">
          <div className="mb-2 text-sm font-semibold">บันทึกราคาสำรวจ</div>
          <div className="grid grid-cols-2 gap-2 text-sm md:grid-cols-3">
            <input type="date" value={f.survey_date} onChange={(e) => setF({ ...f, survey_date: e.target.value })} className="rounded-lg border border-neutral-300 px-2 py-1.5" />
            <input value={f.price_per_kg} onChange={(e) => setF({ ...f, price_per_kg: e.target.value })} placeholder="ราคา บาท/กก." inputMode="decimal" className="rounded-lg border border-neutral-300 px-2 py-1.5" />
            <input value={f.starch_pct} onChange={(e) => setF({ ...f, starch_pct: e.target.value })} placeholder="%แป้ง" inputMode="decimal" className="rounded-lg border border-neutral-300 px-2 py-1.5" />
            <input value={f.capacity_ton_day} onChange={(e) => setF({ ...f, capacity_ton_day: e.target.value })} placeholder="กำลังซื้อ ตัน/วัน" inputMode="decimal" className="rounded-lg border border-neutral-300 px-2 py-1.5" />
            <input value={f.source} onChange={(e) => setF({ ...f, source: e.target.value })} placeholder="แหล่ง (โทร/ไปดู)" className="rounded-lg border border-neutral-300 px-2 py-1.5" />
            <input value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} placeholder="หมายเหตุ" className="rounded-lg border border-neutral-300 px-2 py-1.5" />
          </div>
          <button onClick={add} disabled={busy} className="mt-2 inline-flex items-center gap-1 rounded-lg bg-neutral-800 px-3 py-1.5 text-sm text-white disabled:opacity-50"><Plus size={14} /> บันทึก</button>
          <p className="mt-1 text-xs text-neutral-400">ราคา/กำลังซื้อล่าสุดจะไปอัปเดตหน้าลานให้อัตโนมัติ · ต้องรัน SQL สร้างตาราง yard_price_survey ก่อน</p>
        </div>
      )}
      {chron.length > 1 && (
        <div className="rounded-lg border border-neutral-200 p-3">
          <div className="mb-1 text-sm font-semibold">เทรนด์ราคา (บาท/กก.)</div>
          <div className="flex items-end gap-1" style={{ height: 90 }}>
            {chron.map((r) => {
              const v = Number(r.price_per_kg) || 0;
              const h = max > min ? 15 + ((v - min) / (max - min)) * 65 : 40;
              return <div key={r.survey_id} className="flex-1" title={`${r.survey_date}: ฿${v}`}><div className="rounded-t bg-emerald-400" style={{ height: `${h}px` }} /></div>;
            })}
          </div>
          <div className="mt-1 flex justify-between text-[10px] text-neutral-400"><span>{chron[0].survey_date}</span><span>{chron[chron.length - 1].survey_date}</span></div>
        </div>
      )}
      {rows.length === 0 ? <div className="text-sm text-neutral-400">ยังไม่มีราคาสำรวจ</div> : (
        <div className="overflow-x-auto rounded-lg border border-neutral-200">
          <table className="w-full min-w-[420px] text-sm"><thead className="bg-neutral-50 text-left text-neutral-500"><tr><th className="px-3 py-1.5 font-medium">วันที่</th><th className="px-3 py-1.5 text-right font-medium">฿/กก.</th><th className="px-3 py-1.5 text-right font-medium">%แป้ง</th><th className="px-3 py-1.5 text-right font-medium">ตัน/วัน</th><th className="px-3 py-1.5 font-medium">แหล่ง</th></tr></thead>
            <tbody>{rows.map((r) => (<tr key={r.survey_id} className="border-t border-neutral-100"><td className="px-3 py-1.5">{r.survey_date ?? '-'}</td><td className="px-3 py-1.5 text-right font-medium text-emerald-700">{r.price_per_kg ?? '-'}</td><td className="px-3 py-1.5 text-right text-neutral-500">{r.starch_pct ?? '-'}</td><td className="px-3 py-1.5 text-right text-neutral-500">{r.capacity_ton_day ?? '-'}</td><td className="px-3 py-1.5 text-neutral-500">{r.source ?? '-'}</td><td className="px-2 py-1.5 text-right"><DelBtn onDel={async () => { await deletePriceSurvey(r.survey_id); onSaved(); }} /></td></tr>))}</tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function HistoryTab({ yardId, rows, onSaved }: { yardId: string; rows: { history_id: string; change_date: string | null; change_type: string | null; new_status: string | null; close_reason: string | null; description: string | null }[]; onSaved: () => void }) {
  const { canWrite } = usePermissions();
  const canEdit = canWrite();
  const [f, setF] = useState({ change_type: 'เปิดลาน', new_status: 'เปิด', close_reason: '', description: '' });
  const [busy, setBusy] = useState(false);
  async function add() {
    setBusy(true);
    try { await addYardHistory({ yard_id: yardId, ...f }); setF({ change_type: 'เปิดลาน', new_status: 'เปิด', close_reason: '', description: '' }); onSaved(); }
    catch (e) { toast(e instanceof Error ? e.message : String(e), 'error'); }
    finally { setBusy(false); }
  }
  return (
    <div className="space-y-3">
      {canEdit && (
        <div className="rounded-lg border border-neutral-200 p-3">
          <div className="mb-2 text-sm font-semibold">บันทึกเหตุการณ์</div>
          <div className="grid grid-cols-2 gap-2 text-sm">
            <select value={f.change_type} onChange={(e) => setF({ ...f, change_type: e.target.value })} className="rounded-lg border border-neutral-300 px-2 py-1.5"><option>เปิดลาน</option><option>ปิดลาน</option><option>เปลี่ยนเจ้าของ</option><option>อื่นๆ</option></select>
            <select value={f.new_status} onChange={(e) => setF({ ...f, new_status: e.target.value })} className="rounded-lg border border-neutral-300 px-2 py-1.5"><option>เปิด</option><option>ปิด</option></select>
            <input value={f.close_reason} onChange={(e) => setF({ ...f, close_reason: e.target.value })} placeholder="เหตุผล (ถ้าปิด)" className="rounded-lg border border-neutral-300 px-2 py-1.5" />
            <input value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} placeholder="รายละเอียด" className="rounded-lg border border-neutral-300 px-2 py-1.5" />
          </div>
          <button onClick={add} disabled={busy} className="mt-2 inline-flex items-center gap-1 rounded-lg bg-neutral-800 px-3 py-1.5 text-sm text-white disabled:opacity-50"><Plus size={14} /> เพิ่ม</button>
        </div>
      )}
      {rows.length === 0 ? <div className="text-sm text-neutral-400">ยังไม่มีประวัติ</div> : rows.map((r) => (
        <div key={r.history_id} className="rounded-lg border border-neutral-100 p-2 text-sm">
          <div className="flex items-center gap-2"><b>{r.change_type ?? '-'}</b><span className="text-neutral-400">{r.change_date ?? ''}</span>{r.new_status && <span className="rounded bg-neutral-100 px-1.5 text-xs">{r.new_status}</span>}<span className="ml-auto"><DelBtn onDel={async () => { await deleteYardHistory(r.history_id); onSaved(); }} /></span></div>
          {(r.close_reason || r.description) && <div className="text-xs text-neutral-500">{[r.close_reason, r.description].filter(Boolean).join(' · ')}</div>}
        </div>
      ))}
    </div>
  );
}

function TargetsTab({ yardId, rows, onSaved }: { yardId: string; rows: { target_id: string; year: string; target_tons: number | null; target_amount: number | null; notes: string | null }[]; onSaved: () => void }) {
  const { canWrite } = usePermissions();
  const canEdit = canWrite();
  const [f, setF] = useState({ year: String(new Date().getFullYear()), target_tons: '', target_amount: '', notes: '' });
  const [busy, setBusy] = useState(false);
  async function add() {
    setBusy(true);
    try { await saveYardTarget({ yard_id: yardId, ...f }); setF({ year: String(new Date().getFullYear()), target_tons: '', target_amount: '', notes: '' }); onSaved(); }
    catch (e) { toast(e instanceof Error ? e.message : String(e), 'error'); }
    finally { setBusy(false); }
  }
  return (
    <div className="space-y-3">
      {canEdit && (
        <div className="rounded-lg border border-neutral-200 p-3">
          <div className="mb-2 text-sm font-semibold">ตั้งเป้าหมายปี</div>
          <div className="grid grid-cols-3 gap-2 text-sm">
            <input value={f.year} onChange={(e) => setF({ ...f, year: e.target.value })} placeholder="ปี" className="rounded-lg border border-neutral-300 px-2 py-1.5" />
            <input value={f.target_tons} onChange={(e) => setF({ ...f, target_tons: e.target.value })} placeholder="เป้า (ตัน)" inputMode="decimal" className="rounded-lg border border-neutral-300 px-2 py-1.5" />
            <input value={f.target_amount} onChange={(e) => setF({ ...f, target_amount: e.target.value })} placeholder="เป้า (บาท)" inputMode="decimal" className="rounded-lg border border-neutral-300 px-2 py-1.5" />
          </div>
          <button onClick={add} disabled={busy} className="mt-2 inline-flex items-center gap-1 rounded-lg bg-neutral-800 px-3 py-1.5 text-sm text-white disabled:opacity-50"><Plus size={14} /> บันทึก</button>
        </div>
      )}
      {rows.length === 0 ? <div className="text-sm text-neutral-400">ยังไม่มีเป้าหมาย</div> : (
        <div className="overflow-x-auto rounded-lg border border-neutral-200">
          <table className="w-full text-sm"><thead className="bg-neutral-50 text-left text-neutral-500"><tr><th className="px-3 py-1.5 font-medium">ปี</th><th className="px-3 py-1.5 text-right font-medium">เป้า(ตัน)</th><th className="px-3 py-1.5 text-right font-medium">เป้า(บาท)</th></tr></thead>
            <tbody>{rows.map((r) => (<tr key={r.target_id} className="border-t border-neutral-100"><td className="px-3 py-1.5">{r.year}</td><td className="px-3 py-1.5 text-right">{r.target_tons?.toLocaleString() ?? '-'}</td><td className="px-3 py-1.5 text-right">{r.target_amount?.toLocaleString() ?? '-'}</td><td className="px-2 py-1.5 text-right"><DelBtn onDel={async () => { await deleteYardTarget(r.target_id); onSaved(); }} /></td></tr>))}</tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function DeliveriesTab({ yardId, rows, onSaved }: { yardId: string; rows: { delivery_id: string; delivery_date: string | null; vehicle: string | null; weight_kg: number | null; price_per_kg: number | null; total_amount: number | null }[]; onSaved: () => void }) {
  const { canWrite } = usePermissions();
  const canEdit = canWrite();
  const [f, setF] = useState({ delivery_date: new Date().toISOString().slice(0, 10), vehicle: '', driver: '', weight_kg: '', price_per_kg: '', notes: '' });
  const [busy, setBusy] = useState(false);
  async function add() {
    setBusy(true);
    try { await addYardDelivery({ yard_id: yardId, ...f }); setF({ delivery_date: new Date().toISOString().slice(0, 10), vehicle: '', driver: '', weight_kg: '', price_per_kg: '', notes: '' }); onSaved(); }
    catch (e) { toast(e instanceof Error ? e.message : String(e), 'error'); }
    finally { setBusy(false); }
  }
  const totalKg = rows.reduce((s, r) => s + (Number(r.weight_kg) || 0), 0);
  return (
    <div className="space-y-3">
      {canEdit && (
        <div className="rounded-lg border border-neutral-200 p-3">
          <div className="mb-2 text-sm font-semibold">บันทึกส่งของรายเที่ยว</div>
          <div className="grid grid-cols-2 gap-2 text-sm md:grid-cols-3">
            <input type="date" value={f.delivery_date} onChange={(e) => setF({ ...f, delivery_date: e.target.value })} className="rounded-lg border border-neutral-300 px-2 py-1.5" />
            <input value={f.vehicle} onChange={(e) => setF({ ...f, vehicle: e.target.value })} placeholder="ทะเบียนรถ" className="rounded-lg border border-neutral-300 px-2 py-1.5" />
            <input value={f.driver} onChange={(e) => setF({ ...f, driver: e.target.value })} placeholder="คนขับ" className="rounded-lg border border-neutral-300 px-2 py-1.5" />
            <input value={f.weight_kg} onChange={(e) => setF({ ...f, weight_kg: e.target.value })} placeholder="น้ำหนัก (กก.)" inputMode="decimal" className="rounded-lg border border-neutral-300 px-2 py-1.5" />
            <input value={f.price_per_kg} onChange={(e) => setF({ ...f, price_per_kg: e.target.value })} placeholder="ราคา/กก." inputMode="decimal" className="rounded-lg border border-neutral-300 px-2 py-1.5" />
            <input value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} placeholder="หมายเหตุ" className="rounded-lg border border-neutral-300 px-2 py-1.5" />
          </div>
          <button onClick={add} disabled={busy} className="mt-2 inline-flex items-center gap-1 rounded-lg bg-neutral-800 px-3 py-1.5 text-sm text-white disabled:opacity-50"><Plus size={14} /> เพิ่ม</button>
        </div>
      )}
      {rows.length === 0 ? <div className="text-sm text-neutral-400">ยังไม่มีบันทึกส่งของ</div> : (
        <>
          <div className="text-sm text-neutral-500">รวม {(totalKg / 1000).toFixed(1)} ตัน · {rows.length} เที่ยว</div>
          <div className="overflow-x-auto rounded-lg border border-neutral-200">
            <table className="w-full min-w-[420px] text-sm"><thead className="bg-neutral-50 text-left text-neutral-500"><tr><th className="px-3 py-1.5 font-medium">วันที่</th><th className="px-3 py-1.5 font-medium">รถ</th><th className="px-3 py-1.5 text-right font-medium">กก.</th><th className="px-3 py-1.5 text-right font-medium">บาท</th></tr></thead>
              <tbody>{rows.map((r) => (<tr key={r.delivery_id} className="border-t border-neutral-100"><td className="px-3 py-1.5">{r.delivery_date ?? '-'}</td><td className="px-3 py-1.5">{r.vehicle ?? '-'}</td><td className="px-3 py-1.5 text-right">{(Number(r.weight_kg) || 0).toLocaleString()}</td><td className="px-3 py-1.5 text-right">{r.total_amount?.toLocaleString() ?? '-'}</td><td className="px-2 py-1.5 text-right"><DelBtn onDel={async () => { await deleteYardDelivery(r.delivery_id); onSaved(); }} /></td></tr>))}</tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}


// ---- แท็บราคารับซื้อของโรงงานคู่แข่ง ----
const FROM_OPTS = ['ป้ายหน้าโรงงาน', 'โทรถาม', 'เกษตรกรบอก', 'ลานบอก', 'อื่นๆ'];
function FactoryPriceTab({ yardId, rows, ours, onSaved }: {
  yardId: string;
  rows: ReturnType<typeof groupFactoryPrices>;
  ours: { rai: number | null; lan: number | null; label: string } | null;
  onSaved: () => void;
}) {
  const { canWrite } = usePermissions();
  const canEdit = canWrite();
  const blank = { date: new Date().toISOString().slice(0, 10), rai: '', lan: '', starch: '25', from: FROM_OPTS[0], note: '' };
  const [f, setF] = useState(blank);
  const [busy, setBusy] = useState(false);
  async function add() {
    if (!f.rai && !f.lan) { toast('ใส่ราคามันไร่หรือมันลานอย่างน้อย 1 ช่อง', 'error'); return; }
    setBusy(true);
    try { await addFactoryPrice({ yard_id: yardId, ...f }); setF(blank); onSaved(); toast('บันทึกราคาแล้ว'); }
    catch (e) { toast(e instanceof Error ? e.message : String(e), 'error'); }
    finally { setBusy(false); }
  }
  const latest = rows[0];
  const diff = (a: number | null | undefined, b: number | null | undefined) => (a != null && b != null ? a - b : null);
  const chron = [...rows].reverse();
  const vals = chron.flatMap((r) => [r.rai, r.lan]).filter((v): v is number => v != null);
  const lo = Math.min(...vals, ...(ours?.rai != null ? [ours.rai] : []), ...(ours?.lan != null ? [ours.lan] : []));
  const hi = Math.max(...vals, ...(ours?.rai != null ? [ours.rai] : []), ...(ours?.lan != null ? [ours.lan] : []));
  const W = 560, H = 120, pad = 14;
  const xOf = (i: number) => (chron.length < 2 ? W / 2 : pad + (i / (chron.length - 1)) * (W - pad * 2));
  const yOf = (v: number) => (hi > lo ? H - pad - ((v - lo) / (hi - lo)) * (H - pad * 2) : H / 2);
  const line = (k: 'rai' | 'lan') => chron.map((r, i) => (r[k] != null ? `${xOf(i)},${yOf(r[k]!)}` : null)).filter(Boolean).join(' ');
  const inp = 'w-full rounded-lg border border-neutral-300 px-2 py-1.5 text-sm';
  return (
    <div className="space-y-3">
      {latest && (
        <div className="grid grid-cols-2 gap-2">
          {(['rai', 'lan'] as const).map((k) => {
            const d = diff(latest[k], ours?.[k]);
            return (
              <div key={k} className="rounded-xl border border-neutral-200 p-3">
                <div className="text-xs text-neutral-500">{k === 'rai' ? 'มันไร่' : 'มันลาน'} ล่าสุด</div>
                <div className="text-2xl font-bold tabular-nums">{latest[k] != null ? Number(latest[k]).toFixed(2) : '–'} <span className="text-xs font-normal text-neutral-500">บ./กก.</span></div>
                {d != null && (
                  <div className={`text-xs font-medium ${d > 0.005 ? 'text-red-600' : d < -0.005 ? 'text-emerald-700' : 'text-neutral-500'}`}>
                    {d > 0.005 ? `สูงกว่าเรา ${d.toFixed(2)}` : d < -0.005 ? `ต่ำกว่าเรา ${Math.abs(d).toFixed(2)}` : 'เท่ากับเรา'} · เฉลี่ยเรา {ours?.label} {Number(ours?.[k]).toFixed(2)}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
      {canEdit && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-3">
          <div className="mb-2 inline-flex items-center gap-1 text-sm font-semibold text-emerald-800"><Plus size={15} /> บันทึกราคาใหม่</div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <label className="text-xs text-neutral-500">วันที่<input type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} className={inp} /></label>
            <label className="text-xs text-neutral-500">มันไร่ บ./กก.<input value={f.rai} onChange={(e) => setF({ ...f, rai: e.target.value })} inputMode="decimal" placeholder="2.85" className={inp} /></label>
            <label className="text-xs text-neutral-500">มันลาน บ./กก.<input value={f.lan} onChange={(e) => setF({ ...f, lan: e.target.value })} inputMode="decimal" placeholder="2.60" className={inp} /></label>
            <label className="text-xs text-neutral-500">ที่ % แป้ง<input value={f.starch} onChange={(e) => setF({ ...f, starch: e.target.value })} inputMode="decimal" className={inp} /></label>
            <label className="col-span-2 text-xs text-neutral-500">ได้ข้อมูลจาก
              <select value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} className={inp}>{FROM_OPTS.map((o) => <option key={o}>{o}</option>)}</select>
            </label>
            <label className="col-span-2 text-xs text-neutral-500">หมายเหตุ<input value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} placeholder="เช่น หัก % ดิน 5%" className={inp} /></label>
          </div>
          <div className="mt-2 flex justify-end"><button onClick={add} disabled={busy} className="rounded-lg bg-emerald-600 px-4 py-1.5 text-sm font-medium text-white disabled:opacity-50">{busy ? 'กำลังบันทึก…' : 'บันทึก'}</button></div>
        </div>
      )}
      {chron.length > 1 && (
        <div className="rounded-xl border border-neutral-200 p-3">
          <div className="mb-1 flex flex-wrap items-center gap-3 text-xs text-neutral-500">
            <span className="font-semibold text-neutral-700">ราคาย้อนหลัง</span>
            <span className="inline-flex items-center gap-1"><span className="h-0.5 w-4 bg-red-600" /> มันไร่</span>
            <span className="inline-flex items-center gap-1"><span className="h-0.5 w-4 bg-amber-500" /> มันลาน</span>
            {ours?.rai != null && <span className="inline-flex items-center gap-1"><span className="h-0.5 w-4 border-t-2 border-dashed border-emerald-600" /> เฉลี่ยเรา (มันไร่ {ours.label})</span>}
          </div>
          <svg viewBox={`0 0 ${W} ${H}`} className="h-28 w-full">
            {ours?.rai != null && <line x1={pad} x2={W - pad} y1={yOf(ours.rai)} y2={yOf(ours.rai)} stroke="#059669" strokeDasharray="5 4" strokeWidth="1.5" />}
            <polyline points={line('rai')} fill="none" stroke="#dc2626" strokeWidth="2" />
            <polyline points={line('lan')} fill="none" stroke="#f59e0b" strokeWidth="2" />
          </svg>
          <div className="flex justify-between text-[10px] text-neutral-400"><span>{chron[0].date}</span><span>{chron[chron.length - 1].date}</span></div>
        </div>
      )}
      {rows.length === 0 ? <div className="py-4 text-center text-sm text-neutral-400">ยังไม่มีราคารับซื้อของโรงงานนี้</div> : (
        <div className="overflow-x-auto rounded-xl border border-neutral-200">
          <table className="w-full min-w-[460px] text-sm">
            <thead className="bg-neutral-50 text-left text-xs text-neutral-500"><tr><th className="px-3 py-1.5 font-medium">วันที่</th><th className="px-3 py-1.5 text-right font-medium">มันไร่</th><th className="px-3 py-1.5 text-right font-medium">มันลาน</th><th className="px-3 py-1.5 text-right font-medium">%แป้ง</th><th className="px-3 py-1.5 font-medium">ได้ข้อมูลจาก</th><th /></tr></thead>
            <tbody>{rows.map((r) => (
              <tr key={r.ids.join(',')} className="border-t border-neutral-100">
                <td className="px-3 py-1.5">{r.date || '-'}</td>
                <td className="px-3 py-1.5 text-right font-medium tabular-nums">{r.rai != null ? Number(r.rai).toFixed(2) : '–'}</td>
                <td className="px-3 py-1.5 text-right font-medium tabular-nums">{r.lan != null ? Number(r.lan).toFixed(2) : '–'}</td>
                <td className="px-3 py-1.5 text-right text-neutral-500">{r.starch ?? '-'}</td>
                <td className="px-3 py-1.5 text-neutral-500">{[r.from, r.note].filter(Boolean).join(' · ') || '-'}</td>
                <td className="px-2 py-1.5 text-right">{canEdit && <DelBtn onDel={async () => { await deleteFactoryPrice(r.ids); onSaved(); }} />}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}
    </div>
  );
}

// เหตุผลที่ลานไม่ส่งมันให้เรา (คุณตั้ม 12 ธ.ค. 69) — เก็บในประวัติลาน (yard_history) ประเภท "เหตุผลไม่ส่งมัน" ไม่ต้องเพิ่มตาราง
const WHY_TYPE = 'เหตุผลไม่ส่งมัน';
const WHY_PRESETS = [
  'ขายโรงงานอื่น ราคาดีกว่า', 'ระยะทางไกล ค่าขนส่งสูง', 'หมดฤดู / ไม่มีมันในพื้นที่', 'ไม่พอใจการหัก / วัด %แป้ง',
  'รอคิวนาน', 'เรื่องการจ่ายเงิน / เครดิต', 'ลานปิด / หยุดกิจการ', 'มีปัญหากับเจ้าหน้าที่',
];
const DAYMS = 86400000;

function WhyBadge({ history, lastSlip, onOpen }: { history: { change_type: string | null; change_date: string | null; close_reason: string | null; description: string | null }[]; lastSlip: string | null; onOpen?: () => void }) {
  const last = history.find((h) => h.change_type === WHY_TYPE);
  const idle = lastSlip ? Math.floor((Date.now() - new Date(lastSlip).getTime()) / DAYMS) : null;
  if (!last && (idle == null || idle < 30)) return null;
  return (
    <button type="button" onClick={onOpen} disabled={!onOpen}
      className="mt-1.5 flex w-full items-start gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-left text-xs text-amber-900 enabled:hover:bg-amber-100">
      <MessageSquareWarning size={14} className="mt-0.5 shrink-0" />
      <span>
        {idle != null && idle >= 30 && <b>ไม่ได้ส่งมัน {idle.toLocaleString()} วัน · </b>}
        {last ? <>เหตุผลล่าสุด ({last.change_date ?? '-'}): <b>{last.close_reason ?? '-'}</b>{last.description ? ` · ${last.description}` : ''}</> : 'ยังไม่ได้บันทึกเหตุผล'}
        {onOpen && <span className="ml-1 underline">{last ? 'บันทึกเพิ่ม' : 'บันทึกเหตุผล'}</span>}
      </span>
    </button>
  );
}

function WhyForm({ yardId, lastSlip, onClose, onSaved }: { yardId: string; lastSlip: string | null; onClose: () => void; onSaved: () => void }) {
  const [picked, setPicked] = useState<string[]>([]);
  const [other, setOther] = useState('');
  const [rival, setRival] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const toggle = (r: string) => setPicked((p) => (p.includes(r) ? p.filter((x) => x !== r) : [...p, r]));
  const reasons = [...picked, other.trim()].filter(Boolean);
  async function save() {
    if (!reasons.length) { toast('เลือกหรือพิมพ์เหตุผลอย่างน้อย 1 ข้อ', 'error'); return; }
    setBusy(true);
    try {
      await addYardHistory({ yard_id: yardId, change_type: WHY_TYPE, new_status: '', close_reason: reasons.join(', '),
        description: [rival.trim() && `ส่งให้: ${rival.trim()}`, note.trim()].filter(Boolean).join(' · ') });
      toast('บันทึกเหตุผลแล้ว', 'success'); onSaved();
    } catch (e) { toast(e instanceof Error ? e.message : String(e), 'error'); }
    finally { setBusy(false); }
  }
  return (
    <div className="fixed inset-0 z-[1500] grid place-items-center bg-black/40 p-4" onClick={onClose}>
      <div className="w-full max-w-md rounded-2xl bg-white p-4" onClick={(e) => e.stopPropagation()}>
        <div className="mb-1 flex items-center gap-2"><MessageSquareWarning size={18} className="text-amber-600" /><h3 className="font-bold">ทำไมลานนี้ไม่ส่งมันให้เรา</h3><button onClick={onClose} className="ml-auto text-neutral-400"><X size={18} /></button></div>
        <div className="mb-3 text-xs text-neutral-500">ส่งล่าสุด {lastSlip ?? '-'} · เลือกได้หลายข้อ</div>
        <div className="mb-2 flex flex-wrap gap-1.5">
          {WHY_PRESETS.map((r) => (
            <button key={r} type="button" onClick={() => toggle(r)}
              className={`rounded-full border px-2.5 py-1 text-xs ${picked.includes(r) ? 'border-amber-600 bg-amber-600 text-white' : 'border-neutral-300 text-neutral-700 hover:bg-neutral-50'}`}>{r}</button>
          ))}
        </div>
        <div className="space-y-2 text-sm">
          <input value={other} onChange={(e) => setOther(e.target.value)} placeholder="เหตุผลอื่น (พิมพ์เอง)" className="w-full rounded-lg border border-neutral-300 px-2 py-1.5" />
          <input value={rival} onChange={(e) => setRival(e.target.value)} placeholder="ตอนนี้ส่งให้โรงงานไหน (ถ้ารู้)" className="w-full rounded-lg border border-neutral-300 px-2 py-1.5" />
          <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} placeholder="รายละเอียดเพิ่ม เช่น ราคาที่อื่นให้เท่าไร คุยกับใคร" className="w-full rounded-lg border border-neutral-300 px-2 py-1.5" />
        </div>
        <div className="mt-3 flex justify-end gap-2">
          <button onClick={onClose} className="rounded-lg border px-3 py-1.5 text-sm">ยกเลิก</button>
          <button onClick={save} disabled={busy} className="rounded-lg bg-amber-600 px-3 py-1.5 text-sm font-medium text-white disabled:opacity-50">{busy ? 'กำลังบันทึก…' : 'บันทึก'}</button>
        </div>
        <p className="mt-2 text-[11px] text-neutral-400">บันทึกไว้ในแท็บ "ประวัติ" ของลาน ดูย้อนหลังได้</p>
      </div>
    </div>
  );
}
