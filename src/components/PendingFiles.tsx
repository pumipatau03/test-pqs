import { useEffect, useMemo, useRef, useState } from 'react';
import { Paperclip, Camera, X, Loader2 } from 'lucide-react';
import { toast } from '@/lib/ui';
import { compressImage, fmtBytes, MAX_FILES, MAX_BYTES, ACCEPT } from '@/lib/attachments';

// รายการใหม่ (กิจกรรม/ลาน) ยังไม่มีรหัส → เลือกไฟล์พักไว้ในฟอร์มก่อน แล้วฟอร์มอัปโหลดต่อหลังบันทึกได้รหัสแล้ว
// ย่อรูปทันทีที่เลือก (ไม่ต้องรอตอนกดบันทึก) → เห็นขนาดจริงที่จะส่ง · ปุ่ม "ถ่ายรูป" เด่นสุด ใช้ถี่ตอนลงพื้นที่
export default function PendingFiles({ files, onChange, disabled, noun, hint, onBusyChange }: {
  files: File[]; onChange: (f: File[]) => void; disabled?: boolean; noun: string; hint: string;
  onBusyChange?: (busy: boolean) => void; // ระหว่างย่อรูป ฟอร์มต้องปิดปุ่มบันทึก ไม่งั้นรูปที่ย่อไม่เสร็จหลุด
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const camRef = useRef<HTMLInputElement>(null);
  const [shrinking, setShrinking] = useState(0);
  const [saved, setSaved] = useState(0); // ไบต์ที่ประหยัดได้จากการย่อ (แสดงให้เห็นว่าย่อแล้ว)
  useEffect(() => { onBusyChange?.(shrinking > 0); }, [shrinking, onBusyChange]);

  async function add(list: FileList | null) {
    const picked = [...(list ?? [])];
    if (fileRef.current) fileRef.current.value = '';
    if (camRef.current) camRef.current.value = '';
    const room = MAX_FILES - files.length;
    if (picked.length > room) toast(`แนบได้สูงสุด ${MAX_FILES} ไฟล์ต่อ${noun} — ข้าม ${picked.length - room} ไฟล์`, 'error');
    const take = picked.slice(0, Math.max(0, room));
    if (!take.length) return;
    setShrinking((n) => n + take.length);
    const out: File[] = [];
    let skipped = 0, before = 0, after = 0;
    for (const f of take) {
      const c = await compressImage(f);
      setShrinking((n) => n - 1);
      if (c.size > MAX_BYTES) { skipped++; continue; } // PDF/Office ย่อไม่ได้ → เกิน 4MB กันไว้ตั้งแต่ตอนเลือก
      before += f.size; after += c.size;
      out.push(c);
    }
    if (skipped) toast(`ข้าม ${skipped} ไฟล์ที่ใหญ่เกิน 4MB (ย่อได้เฉพาะรูป)`, 'error');
    setSaved((s) => s + (before - after));
    onChange([...files, ...out]);
  }

  // รูปตัวอย่าง (object URL) — คืนหน่วยความจำเมื่อรายการเปลี่ยน
  const thumbs = useMemo(() => files.map((f) => (f.type.startsWith('image/') ? URL.createObjectURL(f) : '')), [files]);
  useEffect(() => () => thumbs.forEach((u) => u && URL.revokeObjectURL(u)), [thumbs]);

  const full = files.length >= MAX_FILES;
  const btn = 'inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium disabled:opacity-50';
  return (
    <div className="rounded-lg border border-neutral-200 p-2">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-neutral-500">ไฟล์แนบ</span>
        <span className="rounded-full bg-neutral-100 px-2 py-0.5 text-[11px] font-semibold text-neutral-500">{files.length}/{MAX_FILES}</span>
        <div className="ml-auto flex gap-1.5">
          <button type="button" className={`${btn} bg-emerald-600 text-white hover:bg-emerald-500`} disabled={disabled || full} onClick={() => camRef.current?.click()}><Camera size={14} /> ถ่ายรูป</button>
          <button type="button" className={`${btn} border border-neutral-300 text-neutral-700 hover:bg-neutral-50`} disabled={disabled || full} onClick={() => fileRef.current?.click()}><Paperclip size={13} /> เลือกไฟล์</button>
        </div>
        <input ref={fileRef} type="file" multiple accept={ACCEPT} className="hidden" onChange={(e) => add(e.target.files)} />
        <input ref={camRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => add(e.target.files)} />
      </div>

      {files.length > 0 && (
        <div className="mt-2 grid grid-cols-4 gap-1.5 sm:grid-cols-5">
          {files.map((f, i) => (
            <div key={`${f.name}-${i}`} className="relative overflow-hidden rounded-md border border-neutral-200 bg-neutral-50">
              {thumbs[i]
                ? <img src={thumbs[i]} alt={f.name} className="aspect-square w-full object-cover" />
                : <div className="grid aspect-square place-items-center p-1 text-center text-[10px] leading-tight text-neutral-500 break-all">{f.name}</div>}
              <span className="absolute bottom-0 left-0 right-0 bg-black/45 px-1 text-[10px] text-white">{fmtBytes(f.size)}</span>
              {!disabled && (
                <button type="button" onClick={() => onChange(files.filter((_, j) => j !== i))} aria-label="เอาออก"
                  className="absolute right-0.5 top-0.5 rounded-full bg-white/90 p-0.5 text-neutral-600 hover:text-red-600"><X size={12} /></button>
              )}
            </div>
          ))}
        </div>
      )}

      <p className="mt-1.5 text-xs text-neutral-400">
        {shrinking > 0
          ? <span className="inline-flex items-center gap-1 text-emerald-700"><Loader2 size={12} className="animate-spin" /> กำลังย่อรูป {shrinking} ไฟล์…</span>
          : files.length > 0
            ? <>อัปโหลดตอนกดบันทึก{saved > 0 ? ` · ย่อรูปแล้ว ประหยัด ${fmtBytes(saved)}` : ''}</>
            : <>{hint} — ถ่าย/เลือกได้หลายไฟล์ (สูงสุด {MAX_FILES}) · รูปย่อขนาดให้อัตโนมัติ</>}
      </p>
    </div>
  );
}
