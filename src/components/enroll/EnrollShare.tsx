import { useEffect, useRef, useState } from 'react';
import { Share2, FileText, Download, Link2 } from 'lucide-react';
import { toast } from '@/lib/ui';
import { useAsync } from '@/lib/useAsync';
import { renderEnrollCard, cardPng, cardPdf, shareOrDownload, downloadBlob, enrollViewUrl, getEnrollCard, type EnrollCard } from '@/lib/enrollCard';

// รูปใบสมัคร (มี QR) + ปุ่มแชร์รูป/PDF ส่งให้เกษตรกร — ใช้ทั้งหน้าส่งเสร็จ, หน้าสแกน QR และรายละเอียดใบสมัครในแอป
export default function EnrollShare({ card, compact }: { card: EnrollCard; compact?: boolean }) {
  const url = enrollViewUrl(card.view_token);
  const cvRef = useRef<HTMLCanvasElement | null>(null);
  const [preview, setPreview] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState<'' | 'png' | 'pdf'>('');

  useEffect(() => {
    let on = true;
    let objUrl = '';
    renderEnrollCard(card, url)
      .then(async (cv) => {
        if (!on) return;
        cvRef.current = cv;
        objUrl = URL.createObjectURL(await cardPng(cv));
        if (on) setPreview(objUrl);
      })
      .catch((e) => on && setErr(e instanceof Error ? e.message : 'สร้างรูปไม่สำเร็จ'));
    return () => { on = false; if (objUrl) URL.revokeObjectURL(objUrl); };
  }, [card, url]);

  const name = `ใบสมัคร-${card.enroll_id}`;
  async function share(kind: 'png' | 'pdf', download = false) {
    const cv = cvRef.current;
    if (!cv) return;
    setBusy(kind);
    try {
      const blob = kind === 'png' ? await cardPng(cv) : await cardPdf(cv);
      const file = `${name}.${kind}`;
      if (download) { downloadBlob(blob, file); return; }
      const r = await shareOrDownload(blob, file, `ใบสมัคร ${card.enroll_id} · ${card.full_name}`);
      if (r === 'downloaded') toast('เครื่องนี้แชร์ไฟล์ตรงไม่ได้ — ดาวน์โหลดไฟล์ให้แล้ว ส่งต่อทาง LINE ได้เลย', 'info');
    } catch (e) {
      toast(e instanceof Error ? e.message : 'แชร์ไม่สำเร็จ', 'error');
    } finally { setBusy(''); }
  }
  async function copyLink() {
    try { await navigator.clipboard.writeText(url); toast('คัดลอกลิงก์แล้ว', 'success'); }
    catch { toast('คัดลอกไม่สำเร็จ', 'error'); }
  }

  const btn = 'inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl py-2.5 text-sm font-bold disabled:opacity-50';
  return (
    <div className="space-y-2.5">
      <div className="flex gap-2">
        <button type="button" onClick={() => share('png')} disabled={!preview || !!busy} className={`${btn} bg-emerald-600 text-white hover:bg-emerald-500`}>
          <Share2 size={16} /> {busy === 'png' ? 'กำลังเตรียม…' : 'แชร์รูป'}
        </button>
        <button type="button" onClick={() => share('pdf')} disabled={!preview || !!busy} className={`${btn} border border-emerald-600 bg-white text-emerald-700 hover:bg-emerald-50`}>
          <FileText size={16} /> {busy === 'pdf' ? 'กำลังเตรียม…' : 'แชร์ PDF'}
        </button>
      </div>
      <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-xs">
        <button type="button" onClick={() => share('png', true)} disabled={!preview} className="inline-flex items-center gap-1 text-neutral-600 hover:underline disabled:opacity-50"><Download size={12} /> บันทึกรูป</button>
        <button type="button" onClick={() => share('pdf', true)} disabled={!preview} className="inline-flex items-center gap-1 text-neutral-600 hover:underline disabled:opacity-50"><Download size={12} /> บันทึก PDF</button>
        <button type="button" onClick={copyLink} className="inline-flex items-center gap-1 text-neutral-600 hover:underline"><Link2 size={12} /> คัดลอกลิงก์</button>
      </div>
      {err && <p className="text-center text-sm text-red-600">{err}</p>}
      {!preview && !err && <div className="grid h-64 place-items-center rounded-xl border border-dashed border-neutral-300 text-sm text-neutral-400">กำลังสร้างรูปใบสมัคร…</div>}
      {preview && (
        <img src={preview} alt={`ใบสมัคร ${card.enroll_id}`}
          className={`mx-auto w-full rounded-xl border border-neutral-200 shadow-sm ${compact ? 'max-w-sm' : 'max-w-xl'}`} />
      )}
    </div>
  );
}

// หลังส่งใบสมัครเสร็จ: มีแค่ view_token → โหลดข้อมูลแบบปิดบังจาก server แล้วแสดงรูป/ปุ่มแชร์
export function EnrollShareByToken({ token, compact }: { token: string; compact?: boolean }) {
  const { data, error } = useAsync(() => getEnrollCard(token), [token]);
  if (error) return <p className="text-center text-sm text-red-600">{error}</p>;
  if (!data) return <div className="grid h-40 place-items-center text-sm text-neutral-400">กำลังเตรียมรูปใบสมัคร…</div>;
  return <EnrollShare card={data} compact={compact} />;
}
