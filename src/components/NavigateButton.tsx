import { useEffect, useRef, useState } from 'react';
import { Navigation, Copy } from 'lucide-react';
import { toast } from '@/lib/ui';

// ปุ่ม "นำทาง" ใช้ได้ทุกหน้าจอ (มือถือ · iPad · คอม) กดแล้วเลือกแอปนำทาง (คุณตั้ม 8 ธ.ค. 69)
// Google Maps / Apple Maps / Waze นำทางจากตำแหน่งปัจจุบันของเครื่องไปที่พิกัด · คัดลอกพิกัดไว้วางในแอปอื่น
export default function NavigateButton({ lat, lng, size = 'sm', className = '' }: {
  lat: number | null | undefined; lng: number | null | undefined; size?: 'sm' | 'lg'; className?: string;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, [open]);

  const la = Number(lat); const ln = Number(lng);
  if (lat == null || lng == null || !Number.isFinite(la) || !Number.isFinite(ln) || (la === 0 && ln === 0)) return null;
  const at = `${la.toFixed(6)},${ln.toFixed(6)}`;
  const apps = [
    { label: 'Google Maps', href: `https://www.google.com/maps/dir/?api=1&destination=${at}&travelmode=driving` },
    { label: 'Apple Maps', href: `https://maps.apple.com/?daddr=${at}&dirflg=d` },
    { label: 'Waze', href: `https://waze.com/ul?ll=${at}&navigate=yes` },
  ];
  const copy = async () => {
    try { await navigator.clipboard.writeText(at); toast(`คัดลอกพิกัดแล้ว ${at}`); }
    catch { toast(`พิกัด ${at}`); }
    setOpen(false);
  };

  const btn = size === 'lg'
    ? 'inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-neutral-300 py-3 text-sm font-medium text-neutral-700'
    : 'inline-flex items-center gap-1 rounded-lg border border-emerald-300 px-2 py-1.5 text-xs font-medium text-emerald-700 hover:bg-emerald-50';
  return (
    <div ref={ref} className={`relative ${className}`}>
      <button type="button" onClick={(e) => { e.stopPropagation(); setOpen((o) => !o); }} className={btn} aria-haspopup="menu" aria-expanded={open}>
        <Navigation size={size === 'lg' ? 16 : 13} /> นำทาง
      </button>
      {open && (
        <div role="menu" className={`absolute z-[1600] w-48 overflow-hidden rounded-xl border border-neutral-200 bg-white text-sm shadow-xl ${size === 'lg' ? 'bottom-full right-0 mb-2' : 'right-0 top-full mt-1'}`}>
          {apps.map((a) => (
            <a key={a.label} role="menuitem" href={a.href} target="_blank" rel="noopener noreferrer" onClick={() => setOpen(false)}
              className="flex items-center gap-2 px-3 py-2.5 text-neutral-800 hover:bg-emerald-50">
              <Navigation size={14} className="text-emerald-600" /> {a.label}
            </a>
          ))}
          <button type="button" role="menuitem" onClick={copy} className="flex w-full items-center gap-2 border-t border-neutral-100 px-3 py-2.5 text-left text-neutral-700 hover:bg-neutral-50">
            <Copy size={14} /> คัดลอกพิกัด
          </button>
        </div>
      )}
    </div>
  );
}
