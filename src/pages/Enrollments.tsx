import { useEffect, useMemo, useState, type ReactNode } from 'react';
import QRCode from 'qrcode';
import { ClipboardList, QrCode, UserPlus, X, IdCard, Copy, Download, ExternalLink, Search, Share2 } from 'lucide-react';
import { toast, backdropClick } from '@/lib/ui';
import { useAuth } from '@/lib/auth';
import { usePermissions } from '@/lib/permissions';
import { useAsync } from '@/lib/useAsync';
import { Skeleton, EmptyState } from '@/components/States';
import EnrollFormView from '@/components/enroll/EnrollFormView';
import AttachmentsPanel from '@/components/AttachmentsPanel';
import EnrollShare, { EnrollShareByToken } from '@/components/enroll/EnrollShare';
import { cardFromRow } from '@/lib/enrollCard';
import {
  listEnrollments, evaluateEnrollment, getEnrollPhotoUrl, getEnrollStatus, publicEnrollUrl,
  ENROLL_STATUSES, PLANS, PROGRAM_TITLE, type Enrollment, type Evaluation,
} from '@/lib/enroll';

const STATUS_STYLE: Record<string, string> = {
  'รอประเมิน': 'bg-amber-100 text-amber-800',
  'ผ่าน': 'bg-emerald-100 text-emerald-800',
  'ไม่ผ่าน': 'bg-red-100 text-red-700',
  'ยกเลิก': 'bg-neutral-200 text-neutral-600',
};
const inp = 'w-full rounded-lg border border-neutral-300 px-2.5 py-1.5 text-sm outline-none focus:border-emerald-500 disabled:bg-neutral-100';
const lbl = 'mb-0.5 block text-xs text-neutral-500';
const fmtDate = (s: string | null) => (s ? new Date(s).toLocaleString('th-TH', { dateStyle: 'medium', timeStyle: 'short' }) : '-');

function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  return (
    <div className="fixed inset-0 z-[1500] flex items-start justify-center overflow-y-auto bg-black/40 p-3 sm:p-6" onClick={backdropClick(onClose)}>
      <div className={`w-full ${wide ? 'max-w-3xl' : 'max-w-md'} rounded-2xl bg-neutral-50 shadow-xl`} onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between rounded-t-2xl border-b border-neutral-200 bg-white px-4 py-3">
          <h2 className="font-bold text-neutral-900">{title}</h2>
          <button onClick={onClose} className="rounded-lg p-1 text-neutral-500 hover:bg-neutral-100"><X size={18} /></button>
        </div>
        <div className="p-4">{children}</div>
      </div>
    </div>
  );
}

function QrModal({ onClose }: { onClose: () => void }) {
  const url = publicEnrollUrl();
  const [img, setImg] = useState('');
  useEffect(() => { QRCode.toDataURL(url, { width: 360, margin: 2 }).then(setImg).catch(() => setImg('')); }, [url]);
  async function copy() {
    try { await navigator.clipboard.writeText(url); toast('คัดลอกลิงก์แล้ว', 'success'); } catch { toast('คัดลอกไม่สำเร็จ', 'error'); }
  }
  return (
    <Modal title="ลิงก์ / QR สำหรับเกษตรกรสมัครเอง" onClose={onClose}>
      <div className="space-y-3 text-center">
        {img ? <img src={img} alt="QR ใบสมัคร" className="mx-auto h-64 w-64 rounded-xl border border-neutral-200 bg-white" /> : <div className="h-64" />}
        <p className="break-all rounded-lg bg-white px-3 py-2 text-sm font-medium text-neutral-800">{url}</p>
        <p className="text-xs text-neutral-500">เกษตรกรสแกนหรือเปิดลิงก์ได้เลย ไม่ต้องล็อกอิน</p>
        <div className="flex gap-2">
          <button onClick={copy} className="inline-flex flex-1 items-center justify-center gap-1 rounded-xl border border-neutral-300 bg-white py-2 text-sm hover:bg-neutral-50"><Copy size={14} /> คัดลอกลิงก์</button>
          {img && <a href={img} download="QR-สมัครโครงการมันดีไม่มีด่าง.png" className="inline-flex flex-1 items-center justify-center gap-1 rounded-xl bg-emerald-600 py-2 text-sm font-bold text-white hover:bg-emerald-500"><Download size={14} /> ดาวน์โหลด QR</a>}
        </div>
      </div>
    </Modal>
  );
}

function StaffFormModal({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const { session } = useAuth();
  const status = useAsync(getEnrollStatus, []);
  const [doneId, setDoneId] = useState('');
  const [doneToken, setDoneToken] = useState<string | null>(null);
  return (
    <Modal title="กรอกใบสมัครแทนเกษตรกร" onClose={onClose} wide>
      {status.loading && <div className="py-10 text-center text-neutral-400">กำลังโหลด…</div>}
      {status.error && <p className="text-sm text-red-600">{status.error}</p>}
      {status.data && !status.data.open && <p className="rounded-xl bg-amber-50 p-4 text-sm text-amber-800">ยังรับใบสมัครไม่ได้: {status.data.reason}</p>}
      {status.data?.open && doneId && (
        <div className="space-y-3 py-6 text-center">
          <p className="text-lg font-bold text-emerald-700">บันทึกแล้ว · {doneId}</p>
          {doneToken && <div className="text-left"><EnrollShareByToken token={doneToken} compact /></div>}
          <button onClick={() => { onSaved(); onClose(); }} className="rounded-xl bg-emerald-600 px-5 py-2 text-sm font-bold text-white">ปิด</button>
        </div>
      )}
      {status.data?.open && !doneId && (
        <EnrollFormView mode="staff" locations={status.data.locations} accessToken={session?.access_token} onDone={(id, t) => { setDoneId(id); setDoneToken(t); }} onCancel={onClose} />
      )}
    </Modal>
  );
}

const evalFrom = (r: Enrollment): Evaluation => ({
  status: r.status,
  eval_plan_type: String(r.eval_plan_type ?? r.plan_type ?? ''),
  eval_rai: String(r.eval_rai ?? r.request_rai ?? ''),
  eval_stems: r.eval_stems != null ? String(r.eval_stems) : '',
  eval_fail_reason: r.eval_fail_reason ?? '',
  eval_volunteer_name: r.eval_volunteer_name ?? '', eval_volunteer_date: r.eval_volunteer_date ?? '',
  eval_pqs_name: r.eval_pqs_name ?? '', eval_pqs_date: r.eval_pqs_date ?? '',
  eval_agri_name: r.eval_agri_name ?? '', eval_agri_date: r.eval_agri_date ?? '',
  shirt_given: r.shirt_given, shirt_code: r.shirt_code ?? '',
});

// รูป/PDF ใบสมัคร (มี QR) ส่งให้เกษตรกร — สร้างรูปเมื่อกดเปิดเท่านั้น (วาด canvas + โหลดฟอนต์ไทย)
function ShareSection({ row }: { row: Enrollment }) {
  const [open, setOpen] = useState(false);
  const card = useMemo(() => cardFromRow(row), [row]);
  return (
    <section className="rounded-xl border border-neutral-200 bg-white p-3">
      <button type="button" onClick={() => setOpen((o) => !o)} className="flex w-full items-center gap-2 text-left text-sm font-bold">
        <Share2 size={14} className="text-emerald-600" /> รูป / PDF ใบสมัคร ส่งให้เกษตรกร (มี QR สแกนดูสถานะ)
        <span className="ml-auto text-xs font-normal text-emerald-700">{open ? 'ซ่อน' : 'เปิด'}</span>
      </button>
      {open && <div className="mt-2"><EnrollShare card={card} compact /></div>}
    </section>
  );
}

function DetailModal({ row, canWrite, onClose, onSaved }: { row: Enrollment; canWrite: boolean; onClose: () => void; onSaved: () => void }) {
  const [ev, setEv] = useState<Evaluation>(() => evalFrom(row));
  const [busy, setBusy] = useState(false);
  const [photoBusy, setPhotoBusy] = useState(false);
  const set = (p: Partial<Evaluation>) => setEv((x) => ({ ...x, ...p }));
  const plan = PLANS.find((p) => p.type === row.plan_type);

  async function openPhoto() {
    // เปิดแท็บก่อน (กัน popup blocker) แล้วค่อยใส่ลิงก์ชั่วคราวจาก SharePoint
    const w = window.open('', '_blank');
    setPhotoBusy(true);
    try {
      const url = await getEnrollPhotoUrl(row.enroll_id);
      if (w) w.location.href = url; else window.location.href = url;
    } catch (e) {
      w?.close();
      toast(e instanceof Error ? e.message : String(e), 'error');
    } finally { setPhotoBusy(false); }
  }
  async function save() {
    setBusy(true);
    try { await evaluateEnrollment(row.enroll_id, ev); toast('บันทึกผลประเมินแล้ว', 'success'); onSaved(); onClose(); }
    catch (e) { toast(e instanceof Error ? e.message : String(e), 'error'); }
    finally { setBusy(false); }
  }

  const line = (k: string, v: ReactNode) => (
    <div className="flex gap-3 border-b border-neutral-100 py-1.5 text-sm last:border-0"><span className="w-32 shrink-0 text-neutral-500">{k}</span><span className="text-neutral-900">{v || '-'}</span></div>
  );
  const gmap = (la: number | null, ln: number | null) => (la != null && ln != null
    ? <a className="inline-flex items-center gap-1 text-emerald-700 hover:underline" href={`https://www.google.com/maps?q=${la},${ln}`} target="_blank" rel="noreferrer">{Number(la).toFixed(6)}, {Number(ln).toFixed(6)} <ExternalLink size={12} /></a>
    : '-');

  return (
    <Modal title={`ใบสมัคร ${row.enroll_id}`} onClose={onClose} wide>
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-2 text-xs text-neutral-500">
          <span className={`rounded-full px-2 py-0.5 font-semibold ${STATUS_STYLE[row.status] ?? ''}`}>{row.status}</span>
          <span>{row.source}{row.staff_email ? ` (${row.staff_email})` : ''}{row.helper_name ? ` · ${row.helper_name} (${row.helper_org ?? '-'}) โทร ${row.helper_phone ?? '-'}${row.helper_attest ? ' · ยืนยันอ่านความยินยอมให้เกษตรกรแล้ว' : ''}` : ''}</span>
          <span>· ส่งเมื่อ {fmtDate(row.created_at)}</span>
        </div>
        <section className="rounded-xl border border-neutral-200 bg-white p-3">
          <h3 className="mb-1 text-sm font-bold">1–2 ข้อมูลเกษตรกรและแปลง</h3>
          {line('ชื่อ-นามสกุล', row.full_name)}
          {line('เลขบัตรประชาชน', row.id_card)}
          {line('อายุ / โทร', `${row.age ?? '-'} ปี · ${row.phone}`)}
          {line('ที่อยู่', `${row.addr_house_no ? 'บ้านเลขที่ ' + row.addr_house_no + ' ' : ''}${row.addr_moo ? 'หมู่ ' + row.addr_moo + ' ' : ''}ต.${row.addr_subdistrict ?? '-'} อ.${row.addr_district ?? '-'} จ.${row.addr_province}`)}
          {row.home_lat != null && line('หมุดบ้าน', gmap(row.home_lat, row.home_lng))}
          {line('สถานะผู้สมัคร', row.applicant_type + (row.applicant_type === 'อกม.' ? ` (หมู่ ${row.volunteer_moo || '-'} ต.${row.volunteer_subdistrict || '-'})` : ''))}
          {line('ที่ตั้งแปลง', `${row.plot_moo ? 'หมู่ ' + row.plot_moo + ' ' : ''}ต.${row.plot_subdistrict ?? '-'} อ.${row.plot_district ?? '-'} · ${row.plot_area_rai} ไร่`)}
          {line('พิกัดแปลง', gmap(row.plot_lat, row.plot_lng))}
        </section>
        <section className="rounded-xl border border-neutral-200 bg-white p-3">
          <h3 className="mb-1 text-sm font-bold">3–5 ความพร้อม / โครงการ / ยินยอม</h3>
          {line('ทะเบียนเกษตรกร', row.farmer_registered ? 'ขึ้นทะเบียนแล้ว' : 'ยังไม่ได้ขึ้นทะเบียน')}
          {line('ความพร้อมแปลง', row.plot_readiness)}
          {line('แหล่งน้ำ', [row.irrigation, ...(row.water_sources ?? [])].filter(Boolean).join(', '))}
          {line('ขอรับ', plan ? `${plan.label} · ${row.request_rai} ไร่` : '')}
          {line('ใช้ในสื่อ', row.consent_media ? 'ยินยอม' : 'ไม่ยินยอม (ห้ามใช้ชื่อ/ภาพในสื่อ)')}
          {line('รูปบัตร', row.id_photo_item_id
            ? <button onClick={openPhoto} disabled={photoBusy} className="inline-flex items-center gap-1 font-medium text-emerald-700 hover:underline disabled:opacity-50"><IdCard size={14} /> {photoBusy ? 'กำลังเปิด…' : 'ดูรูปบัตรประชาชน'}</button>
            : 'ไม่มี')}
        </section>

        <section className="rounded-xl border border-emerald-200 bg-white p-3">
          <h3 className="mb-2 text-sm font-bold">6. ผลการประเมิน (คณะผู้ตรวจ){!canWrite && <span className="ml-2 font-normal text-neutral-400">· ดูอย่างเดียว</span>}</h3>
          <fieldset disabled={!canWrite || busy} className="space-y-2">
            <div className="flex flex-wrap gap-2">
              {ENROLL_STATUSES.map((s) => (
                <button key={s} type="button" onClick={() => set({ status: s })}
                  className={`rounded-lg border px-3 py-1.5 text-sm ${ev.status === s ? 'border-emerald-500 bg-emerald-50 font-semibold text-emerald-800' : 'border-neutral-300 bg-white text-neutral-700'}`}>{s}</button>
              ))}
            </div>
            {ev.status === 'ผ่าน' && (
              <div className="grid grid-cols-3 gap-2">
                <div><label className={lbl}>แบบที่</label>
                  <select className={inp} value={ev.eval_plan_type} onChange={(e) => set({ eval_plan_type: e.target.value })}>
                    <option value="">—</option>{PLANS.map((p) => <option key={p.type} value={p.type}>{p.type}</option>)}
                  </select></div>
                <div><label className={lbl}>จำนวน (ไร่)</label><input className={inp} inputMode="decimal" value={ev.eval_rai} onChange={(e) => set({ eval_rai: e.target.value })} /></div>
                <div><label className={lbl}>ต้นพันธุ์ (ลำ)</label><input className={inp} inputMode="numeric" value={ev.eval_stems} onChange={(e) => set({ eval_stems: e.target.value.replace(/\D/g, '') })} /></div>
              </div>
            )}
            {ev.status === 'ไม่ผ่าน' && (
              <div><label className={lbl}>เหตุผล</label><input className={inp} value={ev.eval_fail_reason} onChange={(e) => set({ eval_fail_reason: e.target.value })} /></div>
            )}
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              {([['eval_volunteer', 'อกม. / ผู้กำกับดูแล'], ['eval_pqs', 'เจ้าหน้าที่ส่งเสริม PQS'], ['eval_agri', 'เกษตรตำบล / เกษตรอำเภอ']] as const).map(([k, t]) => (
                <div key={k} className="rounded-lg bg-neutral-50 p-2">
                  <label className={lbl}>{t}</label>
                  <input className={inp} placeholder="ชื่อผู้ตรวจ" value={ev[`${k}_name`]} onChange={(e) => set({ [`${k}_name`]: e.target.value } as Partial<Evaluation>)} />
                  <input type="date" className={`${inp} mt-1`} value={ev[`${k}_date`]} onChange={(e) => set({ [`${k}_date`]: e.target.value } as Partial<Evaluation>)} />
                </div>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-3 rounded-lg bg-neutral-50 p-2">
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="accent-emerald-600" checked={ev.shirt_given} onChange={(e) => set({ shirt_given: e.target.checked })} /> มอบเสื้อสัญลักษณ์ PQS × อกม. แล้ว</label>
              <input className={`${inp} max-w-[12rem]`} placeholder="เลขรหัสเสื้อ/สัญลักษณ์" value={ev.shirt_code} onChange={(e) => set({ shirt_code: e.target.value })} />
            </div>
            {canWrite && (
              <button type="button" onClick={save} className="w-full rounded-xl bg-emerald-600 py-2.5 text-sm font-bold text-white hover:bg-emerald-500 disabled:opacity-50">
                {busy ? 'กำลังบันทึก…' : 'บันทึกผลประเมิน'}
              </button>
            )}
          </fieldset>
          {/* รูปมอบเสื้อ / หลักฐานการประเมินอื่นๆ — อยู่นอก fieldset: แนบได้ทันทีไม่ต้องกดบันทึกผลประเมิน */}
          <div className="mt-2 rounded-lg border border-neutral-200 p-2">
            <AttachmentsPanel entityType="enrollment" entityId={row.enroll_id} title="รูป/หลักฐาน (มอบเสื้อ · ประเมินแปลง ฯลฯ)" />
          </div>
          {row.evaluated_at && <p className="mt-2 text-xs text-neutral-400">บันทึกล่าสุด {fmtDate(row.evaluated_at)} โดย {row.evaluated_by || '-'}</p>}
        </section>

        <ShareSection row={row} />
      </div>
    </Modal>
  );
}

// Audit (SC): ใบสมัครมีเลขบัตร/รูปบัตร → ไม่ให้เห็น (RLS + API ปิดที่ server อยู่แล้ว · ตรงนี้แค่บอกผู้ใช้)
export default function Enrollments() {
  const { isAuditSC, loading } = usePermissions();
  if (loading) return null;
  if (isAuditSC) {
    return <div className="mx-auto max-w-md p-6"><EmptyState title="คุณไม่มีสิทธิ์เข้าถึงข้อมูลใบสมัคร" desc="ใบสมัครมีข้อมูลส่วนบุคคล (เลขบัตร/รูปบัตรประชาชน)" /></div>;
  }
  return <EnrollmentsInner />;
}

function EnrollmentsInner() {
  const { canWrite } = usePermissions();
  const [rv, setRv] = useState(0);
  const { data, loading, error } = useAsync(listEnrollments, [rv]);
  const [tab, setTab] = useState<string>('ทั้งหมด');
  const [q, setQ] = useState('');
  const [sel, setSel] = useState<Enrollment | null>(null);
  const [showQr, setShowQr] = useState(false);
  const [showForm, setShowForm] = useState(false);

  const counts = useMemo(() => {
    const c: Record<string, number> = { 'ทั้งหมด': data?.length ?? 0 };
    (data ?? []).forEach((r) => { c[r.status] = (c[r.status] ?? 0) + 1; });
    return c;
  }, [data]);
  const rows = useMemo(() => {
    const s = q.trim().toLowerCase();
    return (data ?? []).filter((r) => (tab === 'ทั้งหมด' || r.status === tab)
      && (!s || [r.enroll_id, r.full_name, r.id_card, r.phone, r.plot_subdistrict, r.plot_district].some((v) => String(v ?? '').toLowerCase().includes(s))));
  }, [data, tab, q]);

  return (
    <div className="mx-auto max-w-[1600px] space-y-4 p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-extrabold text-neutral-900"><ClipboardList className="text-emerald-600" /> สมัครโครงการ</h1>
          <p className="text-sm text-neutral-500">{PROGRAM_TITLE}</p>
        </div>
        <div className="flex gap-2">
          <button onClick={() => setShowQr(true)} className="inline-flex items-center gap-1.5 rounded-xl border border-neutral-300 bg-white px-3 py-2 text-sm font-medium hover:bg-neutral-50"><QrCode size={16} /> ลิงก์/QR ให้เกษตรกร</button>
          {canWrite() && <button onClick={() => setShowForm(true)} className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-2 text-sm font-bold text-white hover:bg-emerald-500"><UserPlus size={16} /> กรอกแทนเกษตรกร</button>}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {['ทั้งหมด', ...ENROLL_STATUSES].map((s) => (
          <button key={s} onClick={() => setTab(s)}
            className={`rounded-full px-3 py-1 text-sm ${tab === s ? 'bg-emerald-600 font-semibold text-white' : 'bg-white text-neutral-600 ring-1 ring-neutral-200 hover:bg-neutral-50'}`}>
            {s} <span className="opacity-70">{counts[s] ?? 0}</span>
          </button>
        ))}
        <div className="relative ml-auto w-full sm:w-64">
          <Search size={15} className="absolute left-2.5 top-2.5 text-neutral-400" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="ค้นหา ชื่อ / เลขบัตร / เบอร์ / รหัส" className="w-full rounded-xl border border-neutral-300 py-2 pl-8 pr-3 text-sm outline-none focus:border-emerald-500" />
        </div>
      </div>

      {loading && <Skeleton rows={6} />}
      {error && <p className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      {!loading && !error && rows.length === 0 && <EmptyState title="ยังไม่มีใบสมัคร" desc="แจกลิงก์/QR ให้เกษตรกร หรือกด กรอกแทนเกษตรกร" />}
      {!loading && rows.length > 0 && (
        <div className="overflow-x-auto rounded-2xl border border-neutral-200 bg-white">
          <table className="w-full text-sm">
            <thead className="bg-neutral-50 text-left text-xs text-neutral-500">
              <tr>
                <th className="px-3 py-2">รหัส</th><th className="px-3 py-2">วันที่ส่ง</th><th className="px-3 py-2">ชื่อ-นามสกุล</th>
                <th className="px-3 py-2">โทร</th><th className="px-3 py-2">ที่ตั้งแปลง</th><th className="px-3 py-2 text-right">ขอรับ</th>
                <th className="px-3 py-2">ช่องทาง</th><th className="px-3 py-2">สถานะ</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.enroll_id} onClick={() => setSel(r)} className="cursor-pointer border-t border-neutral-100 hover:bg-emerald-50/40">
                  <td className="px-3 py-2 font-mono text-xs">{r.enroll_id}</td>
                  <td className="whitespace-nowrap px-3 py-2 text-xs text-neutral-500">{fmtDate(r.created_at)}</td>
                  <td className="px-3 py-2 font-medium">{r.full_name}</td>
                  <td className="px-3 py-2">{r.phone}</td>
                  <td className="px-3 py-2 text-xs">ต.{r.plot_subdistrict} อ.{r.plot_district}</td>
                  <td className="whitespace-nowrap px-3 py-2 text-right">แบบ {r.plan_type} · {r.request_rai} ไร่</td>
                  <td className="px-3 py-2 text-xs text-neutral-500">{r.source}</td>
                  <td className="px-3 py-2"><span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${STATUS_STYLE[r.status] ?? ''}`}>{r.status}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {sel && <DetailModal row={sel} canWrite={canWrite()} onClose={() => setSel(null)} onSaved={() => setRv((x) => x + 1)} />}
      {showQr && <QrModal onClose={() => setShowQr(false)} />}
      {showForm && <StaffFormModal onClose={() => setShowForm(false)} onSaved={() => setRv((x) => x + 1)} />}
    </div>
  );
}
