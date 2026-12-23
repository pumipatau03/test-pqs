import { useRef, useState } from 'react';
import { Paperclip, Camera, FileText, FileImage, FileSpreadsheet, File as FileIcon, Trash2, ExternalLink, Loader2, CheckCircle2, XCircle } from 'lucide-react';
import { toast, confirmDialog } from '@/lib/ui';
import { useAsync } from '@/lib/useAsync';
import { usePermissions } from '@/lib/permissions';
import {
  listAttachments, uploadAttachment, attachmentUrl, deleteAttachment, fmtBytes,
  MAX_FILES, ACCEPT, type EntityType, type Attachment,
} from '@/lib/attachments';

// ไฟล์แนบของรายการ (เกษตรกร / ลาน / แปลง / กิจกรรม) — เลือกหลายไฟล์ทีเดียว / ถ่ายรูปจากมือถือ · สูงสุด 10 ไฟล์
// ไฟล์เก็บ SharePoint กลาง (PQS Apps › SYS011 › Attachments › <ประเภท> › <รหัส>) · Audit (SC) ไม่เห็น
type Queued = { key: string; name: string; state: 'wait' | 'up' | 'ok' | 'err'; error?: string };

function iconFor(a: Pick<Attachment, 'content_type' | 'file_name'>) {
  const t = a.content_type ?? '';
  const ext = a.file_name.split('.').pop()?.toLowerCase() ?? '';
  if (t.startsWith('image/') || ['heic', 'heif'].includes(ext)) return FileImage;
  if (['xls', 'xlsx', 'csv'].includes(ext)) return FileSpreadsheet;
  if (['pdf', 'doc', 'docx', 'txt', 'ppt', 'pptx'].includes(ext)) return FileText;
  return FileIcon;
}

export default function AttachmentsPanel({ entityType, entityId, title = 'ไฟล์แนบ', onChanged }: {
  entityType: EntityType; entityId: string; title?: string; onChanged?: (count: number) => void;
}) {
  const { canWrite, isAuditSC, loading: permLoading } = usePermissions();
  const [rv, setRv] = useState(0);
  const { data, loading, error } = useAsync(() => (isAuditSC ? Promise.resolve([]) : listAttachments(entityType, entityId)), [entityType, entityId, rv, isAuditSC]);
  const [queue, setQueue] = useState<Queued[]>([]);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const camRef = useRef<HTMLInputElement>(null);

  if (permLoading) return null;
  if (isAuditSC) return null; // ไฟล์อาจมีข้อมูลส่วนบุคคล (RLS + API ปิดที่ server อยู่แล้ว)

  const files = data ?? [];
  const remaining = MAX_FILES - files.length;
  const editable = canWrite();

  async function addFiles(list: FileList | null) {
    if (!list?.length) return;
    let picked = Array.from(list);
    if (picked.length > remaining) {
      toast(`แนบได้อีก ${remaining} ไฟล์ (สูงสุด ${MAX_FILES} ไฟล์ต่อรายการ) — ข้าม ${picked.length - remaining} ไฟล์`, 'error');
      picked = picked.slice(0, Math.max(0, remaining));
    }
    if (!picked.length) return;
    const items: Queued[] = picked.map((f, i) => ({ key: `${Date.now()}-${i}`, name: f.name, state: 'wait' }));
    setQueue(items);
    setBusy(true);
    let ok = 0;
    for (let i = 0; i < picked.length; i++) {
      setQueue((q) => q.map((x) => (x.key === items[i].key ? { ...x, state: 'up' } : x)));
      try {
        await uploadAttachment(entityType, entityId, picked[i]);
        ok++;
        setQueue((q) => q.map((x) => (x.key === items[i].key ? { ...x, state: 'ok' } : x)));
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        setQueue((q) => q.map((x) => (x.key === items[i].key ? { ...x, state: 'err', error: msg } : x)));
      }
    }
    setBusy(false);
    setRv((x) => x + 1);
    if (ok) { toast(`แนบไฟล์แล้ว ${ok} ไฟล์`, 'success'); onChanged?.(files.length + ok); }
    if (fileRef.current) fileRef.current.value = '';
    if (camRef.current) camRef.current.value = '';
    // เก็บรายการที่ผิดพลาดไว้ให้เห็น · ที่สำเร็จหายไปเพราะขึ้นในรายการแล้ว
    setQueue((q) => q.filter((x) => x.state === 'err'));
  }

  async function open(a: Attachment) {
    const w = window.open('', '_blank'); // เปิดแท็บก่อน กัน popup blocker
    try {
      const url = await attachmentUrl(a.attachment_id);
      if (w) w.location.href = url; else window.location.href = url;
    } catch (e) { w?.close(); toast(e instanceof Error ? e.message : String(e), 'error'); }
  }

  async function remove(a: Attachment) {
    if (!(await confirmDialog(`ลบไฟล์ "${a.file_name}"?`, { danger: true, confirmText: 'ลบ' }))) return;
    try { await deleteAttachment(a.attachment_id); setRv((x) => x + 1); onChanged?.(files.length - 1); }
    catch (e) { toast(e instanceof Error ? e.message : String(e), 'error'); }
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-1.5 text-sm font-bold text-neutral-800">
          <Paperclip size={15} className="text-emerald-600" /> {title}
          <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${remaining <= 0 ? 'bg-red-100 text-red-700' : 'bg-neutral-100 text-neutral-500'}`}>{files.length}/{MAX_FILES}</span>
        </h3>
        {editable && (
          <div className="flex gap-1.5">
            <input ref={fileRef} type="file" multiple accept={ACCEPT} className="hidden" onChange={(e) => addFiles(e.target.files)} />
            <input ref={camRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => addFiles(e.target.files)} />
            <button type="button" disabled={busy || remaining <= 0} onClick={() => camRef.current?.click()}
              className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1.5 text-xs font-bold text-white hover:bg-emerald-500 disabled:opacity-40">
              <Camera size={14} /> ถ่ายรูป
            </button>
            <button type="button" disabled={busy || remaining <= 0} onClick={() => fileRef.current?.click()}
              className="inline-flex items-center gap-1 rounded-lg border border-neutral-300 px-2.5 py-1.5 text-xs font-medium text-neutral-700 hover:bg-neutral-50 disabled:opacity-40">
              <Paperclip size={13} /> เพิ่มไฟล์
            </button>
          </div>
        )}
      </div>

      {queue.length > 0 && (
        <ul className="space-y-1 rounded-lg bg-neutral-50 p-2 text-xs">
          {queue.map((q) => (
            <li key={q.key} className="flex items-center gap-1.5">
              {q.state === 'up' || q.state === 'wait' ? <Loader2 size={13} className={`text-neutral-400 ${q.state === 'up' ? 'animate-spin' : ''}`} />
                : q.state === 'ok' ? <CheckCircle2 size={13} className="text-emerald-600" /> : <XCircle size={13} className="text-red-600" />}
              <span className="truncate">{q.name}</span>
              {q.error && <span className="text-red-600">— {q.error}</span>}
            </li>
          ))}
        </ul>
      )}

      {loading && <p className="text-xs text-neutral-400">กำลังโหลด…</p>}
      {error && <p className="text-xs text-red-600">{error}</p>}
      {!loading && files.length === 0 && queue.length === 0 && (
        <div className="rounded-lg border border-dashed border-neutral-300 p-3 text-center text-xs text-neutral-400">
          ยังไม่มีไฟล์แนบ{editable ? ` · กด "เพิ่มไฟล์" เลือกได้หลายไฟล์ หรือ "ถ่ายรูป" (สูงสุด ${MAX_FILES} ไฟล์ · รูปย่อขนาดให้อัตโนมัติ · PDF/เอกสารไม่เกิน 4MB)` : ''}
        </div>
      )}
      {files.length > 0 && (
        <ul className="divide-y divide-neutral-100 rounded-lg border border-neutral-200 bg-white">
          {files.map((a) => {
            const Icon = iconFor(a);
            return (
              <li key={a.attachment_id} className="flex items-center gap-2 px-3 py-2 text-sm">
                <Icon size={16} className="shrink-0 text-neutral-500" />
                <button type="button" onClick={() => open(a)} className="min-w-0 flex-1 truncate text-left font-medium text-neutral-800 hover:text-emerald-700 hover:underline" title="เปิดไฟล์">
                  {a.file_name}
                </button>
                <span className="hidden shrink-0 text-[11px] text-neutral-400 sm:inline">
                  {fmtBytes(a.size_bytes)} · {new Date(a.uploaded_at).toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: '2-digit' })}{a.uploaded_by ? ` · ${a.uploaded_by.split('@')[0]}` : ''}
                </span>
                <button type="button" onClick={() => open(a)} className="shrink-0 rounded p-1 text-neutral-400 hover:text-emerald-700" title="เปิด"><ExternalLink size={14} /></button>
                {editable && <button type="button" onClick={() => remove(a)} className="shrink-0 rounded p-1 text-neutral-400 hover:text-red-600" title="ลบ"><Trash2 size={14} /></button>}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
