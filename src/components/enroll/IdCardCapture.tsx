import { useRef, useState } from 'react';
import { Camera, ImagePlus, RotateCcw, Check } from 'lucide-react';

// ถ่าย/เลือกรูปบัตรประชาชน → ย่อ → ฝังลายน้ำ (วัตถุประสงค์ + วันที่) ลงในรูป → ให้ดูตัวอย่าง → กดใช้รูปนี้
// ฝังที่เครื่องผู้สมัครก่อนส่ง: ไฟล์ที่ไปถึงระบบ/SharePoint มีลายน้ำแล้วเสมอ ไม่มีต้นฉบับเปล่าหลุดไปเก็บ
const MAX_SIDE = 1600;
const FONT = 'Sarabun, "Noto Sans Thai", Tahoma, sans-serif';

function loadImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('เปิดรูปไม่สำเร็จ')); };
    img.src = url;
  });
}

function drawWatermark(ctx: CanvasRenderingContext2D, w: number, h: number, lines: [string, string]) {
  const fs = Math.max(18, Math.round(Math.min(w, h) / 15));
  ctx.save();
  ctx.font = `700 ${fs}px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(220, 38, 38, 0.40)';
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
  ctx.lineWidth = Math.max(1, fs / 14);
  ctx.translate(w / 2, h / 2);
  ctx.rotate(-Math.PI / 7);
  const diag = Math.hypot(w, h);
  const stepY = fs * 2.4;
  for (let y = -diag / 2, i = 0; y < diag / 2; y += stepY, i++) {
    const t = lines[i % 2];
    const tw = ctx.measureText(t).width + fs * 2;
    for (let x = -diag / 2 + (i % 2 ? tw / 2 : 0); x < diag / 2 + tw; x += tw) {
      ctx.strokeText(t, x, y);
      ctx.fillText(t, x, y);
    }
  }
  ctx.restore();
  // แถบล่างทึบ — อ่านชัดแม้ลายน้ำเฉียงจางในบางมุม
  const bh = Math.round(fs * 1.5);
  ctx.fillStyle = 'rgba(0, 0, 0, 0.6)';
  ctx.fillRect(0, h - bh, w, bh);
  ctx.font = `600 ${Math.round(fs * 0.55)}px ${FONT}`;
  ctx.fillStyle = '#fff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(`${lines[0]} · ${lines[1]}`, w / 2, h - bh / 2, w - 24);
}

async function watermarkedJpeg(file: File, lines: [string, string]): Promise<string> {
  if (document.fonts?.ready) await document.fonts.ready;
  const img = await loadImage(file);
  const scale = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.round(img.naturalWidth * scale), h = Math.round(img.naturalHeight * scale);
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('เครื่องนี้ไม่รองรับการประมวลผลรูป');
  ctx.drawImage(img, 0, 0, w, h);
  drawWatermark(ctx, w, h, lines);
  // server รับไม่เกิน 3MB — ลดคุณภาพลงถ้าใหญ่เกิน
  for (const q of [0.85, 0.75, 0.65, 0.55]) {
    const url = canvas.toDataURL('image/jpeg', q);
    if (url.length * 0.75 < 2.5 * 1024 * 1024) return url;
  }
  throw new Error('รูปใหญ่เกินไป กรุณาถ่ายใหม่');
}

export default function IdCardCapture({ lines, value, onChange }: {
  lines: [string, string];
  value: string | null;                 // dataURL ที่ยืนยันแล้ว
  onChange: (dataUrl: string | null) => void;
}) {
  const camRef = useRef<HTMLInputElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  async function onFile(f: File | undefined) {
    if (!f) return;
    setErr(''); setBusy(true);
    try { setPreview(await watermarkedJpeg(f, lines)); }
    catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); if (camRef.current) camRef.current.value = ''; if (fileRef.current) fileRef.current.value = ''; }
  }

  const shown = preview ?? value;
  return (
    <div className="space-y-2">
      <input ref={camRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => onFile(e.target.files?.[0])} />
      <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={(e) => onFile(e.target.files?.[0])} />

      {shown ? (
        <div className="overflow-hidden rounded-xl border border-neutral-200 bg-neutral-50">
          <img src={shown} alt="รูปบัตรประชาชน (มีลายน้ำ)" className="mx-auto max-h-80 w-auto" />
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-neutral-200 bg-white px-3 py-2">
            <span className={`text-xs ${value && !preview ? 'font-semibold text-emerald-700' : 'text-amber-700'}`}>
              {value && !preview ? <span className="inline-flex items-center gap-1"><Check size={14} /> ใช้รูปนี้แล้ว</span> : 'ตรวจดูว่าเห็นบัตรชัดทั้งใบ แล้วกด "ใช้รูปนี้"'}
            </span>
            <div className="flex gap-2">
              <button type="button" onClick={() => { setPreview(null); onChange(null); camRef.current?.click(); }}
                className="inline-flex items-center gap-1 rounded-lg border border-neutral-300 px-3 py-1.5 text-xs font-medium text-neutral-700 hover:bg-neutral-50">
                <RotateCcw size={13} /> ถ่ายใหม่
              </button>
              {preview && (
                <button type="button" onClick={() => { onChange(preview); setPreview(null); }}
                  className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-500">
                  <Check size={13} /> ใช้รูปนี้
                </button>
              )}
            </div>
          </div>
        </div>
      ) : (
        <div className="rounded-xl border-2 border-dashed border-neutral-300 p-4 text-center">
          <p className="mb-3 text-xs text-neutral-500">วางบัตรบนพื้นเรียบ ถ่ายให้เห็นทั้งใบ ตัวหนังสือชัด ไม่สะท้อนแสง<br />ระบบจะใส่ลายน้ำ "ใช้สมัครโครงการเท่านั้น" ลงบนรูปให้อัตโนมัติ</p>
          <div className="flex flex-wrap justify-center gap-2">
            <button type="button" disabled={busy} onClick={() => camRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-bold text-white hover:bg-emerald-500 disabled:opacity-50">
              <Camera size={16} /> {busy ? 'กำลังประมวลผล…' : 'ถ่ายรูปบัตรประชาชน'}
            </button>
            <button type="button" disabled={busy} onClick={() => fileRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-neutral-300 px-4 py-2.5 text-sm font-medium text-neutral-700 hover:bg-neutral-50 disabled:opacity-50">
              <ImagePlus size={16} /> เลือกจากรูปในเครื่อง
            </button>
          </div>
        </div>
      )}
      {err && <p className="text-xs text-red-600">{err}</p>}
    </div>
  );
}
