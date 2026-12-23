import { Link } from 'react-router-dom';
import { X, Clock, MapPin, User, ArrowRight, FileText, Map as MapIcon, ArrowLeftRight } from 'lucide-react';
import { STATUS_COLORS } from '@/lib/colors';
import type { HistoryRow } from '@/lib/queries';
import { backdropClick } from '@/lib/ui';

export type TimelineItem = HistoryRow & { plot_name: string; farmer_name: string };

// ใช้ร่วมกับหน้า Timeline: วันที่แบบไทย · สีตัวหนังสือที่อ่านออกบนพื้นสีสถานะ
export function thDate(v: string | null): string {
  if (!v) return '';
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? v : d.toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: '2-digit' });
}
// สีพื้นอ่อน → ตัวหนังสือเข้ม (เดิมตัวขาวบนสีอ่อน มองไม่เห็นชื่อสถานะ)
export function textOn(hex: string): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return '#fff';
  const n = parseInt(m[1], 16);
  const lum = (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
  return lum > 0.6 ? '#262626' : '#fff';
}


// รายละเอียดการเปลี่ยนแปลงแบบเต็ม (modal) — ทุก field จาก plot_history (getTimeline join แล้ว)
export default function HistoryDetailModal({ h, onClose }: { h: TimelineItem; onClose: () => void }) {
  const Row = ({ label, children }: { label: string; children: React.ReactNode }) => (
    <div className="flex items-start gap-2 py-1.5 text-sm">
      <span className="w-24 shrink-0 text-neutral-500">{label}</span>
      <span className="min-w-0 flex-1 font-medium text-neutral-800">{children}</span>
    </div>
  );
  const Pill = ({ v, color }: { v: string; color: string }) => (
    <span className="rounded px-1.5 py-0.5 text-[11px] font-bold" style={{ backgroundColor: color, color: textOn(color) }}>{v}</span>
  );

  return (
    <div className="fixed inset-0 z-[1400] grid place-items-center bg-black/40 p-4" onClick={backdropClick(onClose)}>
      <div className="flex max-h-[85vh] w-full max-w-md flex-col rounded-2xl bg-white" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-2 border-b border-neutral-100 p-4">
          <ArrowLeftRight size={18} className="text-emerald-600" />
          <h2 className="text-lg font-bold">{h.change_type || 'บันทึกการเปลี่ยนแปลง'}</h2>
          <button onClick={onClose} className="ml-auto text-neutral-400 hover:text-neutral-700"><X size={18} /></button>
        </div>

        <div className="flex-1 divide-y divide-neutral-100 overflow-y-auto p-4">
          <div>
            <Row label="วันที่"><span className="inline-flex items-center gap-1"><Clock size={13} className="text-neutral-400" />{thDate(h.change_date) || '-'}</span></Row>
            <Row label="แปลง"><span className="inline-flex items-center gap-1"><MapPin size={13} className="text-emerald-600" />{h.plot_name}{h.plot_id && h.plot_name !== h.plot_id ? <span className="text-xs text-neutral-400"> ({h.plot_id})</span> : null}</span></Row>
            <Row label="เกษตรกร"><span className="inline-flex items-center gap-1"><User size={13} className="text-neutral-400" />{h.farmer_name || '-'}</span></Row>
          </div>

          {((h.old_status && h.new_status && h.old_status !== h.new_status) ||
            (h.old_plant_type && h.new_plant_type && h.old_plant_type !== h.new_plant_type) ||
            h.transfer_to_name) && (
            <div className="space-y-1.5 pt-2">
              {h.old_status && h.new_status && h.old_status !== h.new_status && (
                <Row label="สถานะ">
                  <span className="inline-flex items-center gap-1.5">
                    <Pill v={h.old_status} color={STATUS_COLORS[h.old_status] ?? '#64748b'} />
                    <ArrowRight size={12} className="text-neutral-400" />
                    <Pill v={h.new_status} color={STATUS_COLORS[h.new_status] ?? '#10b981'} />
                  </span>
                </Row>
              )}
              {h.old_plant_type && h.new_plant_type && h.old_plant_type !== h.new_plant_type && (
                <Row label="พืช">
                  <span className="inline-flex items-center gap-1.5 text-neutral-800">
                    {h.old_plant_type} <ArrowRight size={12} className="text-neutral-400" /> {h.new_plant_type}
                  </span>
                </Row>
              )}
              {h.transfer_to_name && <Row label="โอนให้">{h.transfer_to_name}</Row>}
            </div>
          )}

          {h.description && (
            <div className="flex items-start gap-1.5 pt-2 text-sm text-neutral-600">
              <FileText size={14} className="mt-0.5 shrink-0 text-neutral-400" />
              <span>{h.description}</span>
            </div>
          )}
        </div>

        {h.plot_id && (
          <div className="border-t border-neutral-100 p-3">
            <Link to={`/map?q=${encodeURIComponent(h.plot_name || h.plot_id)}`} className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white">
              <MapIcon size={13} /> ดูแปลงบนแผนที่
            </Link>
          </div>
        )}
      </div>
    </div>
  );
}
