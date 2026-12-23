import { useEffect, useState } from 'react';
import { CheckCircle2, AlertCircle, Info, X } from 'lucide-react';

// ---------- Toast (แทน alert แจ้งผล) ----------
type ToastType = 'success' | 'error' | 'info';
type Toast = { id: number; msg: string; type: ToastType };
let toastId = 0;
const toastSubs = new Set<(t: Toast[]) => void>();
let toasts: Toast[] = [];
function emit() { toastSubs.forEach((f) => f([...toasts])); }
export function toast(msg: string, type: ToastType = 'info') {
  const id = ++toastId;
  toasts = [...toasts, { id, msg, type }];
  emit();
  setTimeout(() => { toasts = toasts.filter((t) => t.id !== id); emit(); }, 3500);
}

const TOAST_STYLE: Record<ToastType, { bg: string; Icon: typeof Info }> = {
  success: { bg: 'bg-emerald-600', Icon: CheckCircle2 },
  error: { bg: 'bg-red-600', Icon: AlertCircle },
  info: { bg: 'bg-neutral-800', Icon: Info },
};

export function ToastHost() {
  const [list, setList] = useState<Toast[]>([]);
  useEffect(() => { toastSubs.add(setList); return () => { toastSubs.delete(setList); }; }, []);
  return (
    <div className="pointer-events-none fixed bottom-4 right-4 z-[2000] flex flex-col gap-2">
      {list.map((t) => {
        const s = TOAST_STYLE[t.type];
        return (
          <div key={t.id} className={`pointer-events-auto flex max-w-sm items-start gap-2 rounded-xl ${s.bg} px-4 py-3 text-sm text-white shadow-lg`}>
            <s.Icon size={18} className="mt-0.5 shrink-0" />
            <span className="flex-1">{t.msg}</span>
            <button onClick={() => { toasts = toasts.filter((x) => x.id !== t.id); emit(); }} className="shrink-0 opacity-70 hover:opacity-100"><X size={15} /></button>
          </div>
        );
      })}
    </div>
  );
}

// ---------- ปิด popup เมื่อคลิกพื้นหลัง ----------
// เดิมใช้ onClick ที่พื้นหลังตรง ๆ — เบราว์เซอร์นับ "คลิก" ที่พื้นหลังแม้กดเริ่มในกล่อง แล้วปล่อยนอกกล่อง
// (ลากแผนที่/ลากเลือกข้อความแล้วปล่อยเลยขอบ) → popup ปิดเอง ข้อมูลที่กรอกหาย (ผู้ใช้ร้องเรียน 24 ต.ค. 2569 หน้าเพิ่มลาน)
// ตอนนี้ปิดเฉพาะเมื่อ "กด" และ "ปล่อย" อยู่บนพื้นหลังทั้งคู่ · ฟอร์มกรอกข้อมูลไม่ปิดจากพื้นหลังเลย (ปิดด้วยปุ่มยกเลิก/บันทึก)
let lastPointerDown: EventTarget | null = null;
if (typeof document !== 'undefined') {
  document.addEventListener('pointerdown', (e) => { lastPointerDown = e.target; }, true);
}
export function backdropClick(onClose: () => void) {
  return (e: React.MouseEvent<HTMLElement>) => {
    if (e.target === e.currentTarget && lastPointerDown === e.currentTarget) onClose();
  };
}

// ---------- หัว popup ฟอร์ม: ชื่อ + ปุ่ม X ปิด (ติดด้านบนตอนเลื่อน) ----------
// ฟอร์มยาวต้องเลื่อนลงไปถึงปุ่มยกเลิก — ผู้ใช้ขอปุ่ม X มุมขวาบน (24 ต.ค. 2569)
// ใช้ในกล่องที่มี p-5: -mx-5/-mt-5 ดึงแถบให้ชิดขอบกล่อง · sticky -top-5 = ติดขอบบนพอดีเมื่อกล่องเลื่อน
export function ModalHeader({ title, onClose, className = 'text-neutral-900', gap = 'mb-3' }: {
  title: React.ReactNode; onClose: () => void; className?: string; gap?: string;
}) {
  return (
    <div className={`sticky -top-5 z-10 -mx-5 -mt-5 ${gap} flex items-start justify-between gap-2 rounded-t-2xl bg-white px-5 pb-2 pt-5`}>
      <h2 className={`text-lg font-bold ${className}`}>{title}</h2>
      <button type="button" onClick={onClose} aria-label="ปิด" title="ปิด"
        className="-mr-1 shrink-0 rounded-lg p-1 text-neutral-500 hover:bg-neutral-100 hover:text-neutral-800">
        <X size={20} />
      </button>
    </div>
  );
}

// ---------- Confirm (แทน window.confirm) ----------
type ConfirmOpts = { message: string; title?: string; confirmText?: string; danger?: boolean };
let confirmState: (ConfirmOpts & { resolve: (v: boolean) => void }) | null = null;
const confirmSubs = new Set<(s: typeof confirmState) => void>();
function emitConfirm() { confirmSubs.forEach((f) => f(confirmState)); }
export function confirmDialog(message: string, opts: Omit<ConfirmOpts, 'message'> = {}): Promise<boolean> {
  return new Promise((resolve) => { confirmState = { message, ...opts, resolve }; emitConfirm(); });
}

export function ConfirmHost() {
  const [s, setS] = useState<typeof confirmState>(null);
  useEffect(() => { confirmSubs.add(setS); return () => { confirmSubs.delete(setS); }; }, []);
  if (!s) return null;
  const close = (v: boolean) => { s.resolve(v); confirmState = null; emitConfirm(); };
  return (
    <div className="fixed inset-0 z-[2100] grid place-items-center bg-black/40 p-4" onClick={backdropClick(() => close(false))}>
      <div className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-xl" onClick={(e) => e.stopPropagation()}>
        {s.title && <h2 className="mb-1 text-lg font-bold">{s.title}</h2>}
        <p className="text-sm text-neutral-700">{s.message}</p>
        <div className="mt-4 flex gap-2">
          <button onClick={() => close(false)} className="flex-1 rounded-lg border py-2 text-sm">ยกเลิก</button>
          <button onClick={() => close(true)} className={`flex-1 rounded-lg py-2 text-sm font-medium text-white ${s.danger ? 'bg-red-600' : 'bg-emerald-600'}`}>
            {s.confirmText ?? 'ยืนยัน'}
          </button>
        </div>
      </div>
    </div>
  );
}
