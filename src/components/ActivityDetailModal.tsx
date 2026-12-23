import { Link } from 'react-router-dom';
import { X, Clock, MapPin, User, Banknote, FileText, Tag, Map as MapIcon, Sprout } from 'lucide-react';
import { detailPairs as pairs } from '@/lib/activityTemplates';
import type { ActivityRow } from '@/lib/queries';
import AttachmentsPanel from './AttachmentsPanel';
import { backdropClick } from '@/lib/ui';

export type PlotInfo = { name: string | null; farmer: string | null; loc: string };

// รายละเอียดกิจกรรมแบบเต็ม (modal) — resolve แปลง/เจ้าของ/ที่ตั้ง จาก map ที่หน้า Activities เตรียมไว้
export default function ActivityDetailModal({ act, plot, onClose }: { act: ActivityRow; plot?: PlotInfo; onClose: () => void }) {
  const ps = pairs(act.details);
  const Row = ({ icon, label, children }: { icon: React.ReactNode; label: string; children: React.ReactNode }) => (
    <div className="flex items-start gap-2 py-1.5 text-sm">
      <span className="mt-0.5 shrink-0 text-neutral-400">{icon}</span>
      <span className="w-24 shrink-0 text-neutral-500">{label}</span>
      <span className="min-w-0 flex-1 font-medium text-neutral-800">{children}</span>
    </div>
  );

  return (
    <div className="fixed inset-0 z-[1400] grid place-items-center bg-black/40 p-4" onClick={backdropClick(onClose)}>
      <div className="flex max-h-[85vh] w-full max-w-md flex-col rounded-2xl bg-white" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-2 border-b border-neutral-100 p-4">
          <Sprout size={18} className="text-emerald-600" />
          <h2 className="text-lg font-bold">{act.activity_type || 'กิจกรรม'}</h2>
          <button onClick={onClose} className="ml-auto text-neutral-400 hover:text-neutral-700"><X size={18} /></button>
        </div>

        <div className="flex-1 divide-y divide-neutral-100 overflow-y-auto p-4">
          <div>
            <Row icon={<Clock size={14} />} label="วันที่">{act.activity_date || '-'}</Row>
            <Row icon={<MapPin size={14} />} label="แปลง">
              {plot?.name ? <>{plot.name} <span className="text-xs text-neutral-400">({act.plot_id})</span></> : (act.plot_id || '-')}
            </Row>
            <Row icon={<User size={14} />} label="เจ้าของแปลง">{plot?.farmer || '-'}</Row>
            {plot?.loc && <Row icon={<MapPin size={14} />} label="ที่ตั้ง">{plot.loc}</Row>}
            <Row icon={<User size={14} />} label="ผู้ทำ">{act.worker || '-'}</Row>
            <Row icon={<Banknote size={14} />} label="ค่าใช้จ่าย">{act.cost != null && act.cost > 0 ? `฿${Number(act.cost).toLocaleString()}` : '-'}</Row>
            {act.amount != null && <Row icon={<Tag size={14} />} label="ปริมาณ">{act.amount} {act.unit ?? ''}</Row>}
          </div>

          {ps.length > 0 && (
            <div className="pt-2">
              <div className="mb-1.5 text-xs font-semibold text-neutral-500">รายละเอียด</div>
              <div className="flex flex-wrap gap-1.5">
                {ps.map((p) => (
                  <span key={p.label} className="inline-flex items-center gap-1 rounded-lg border border-neutral-200 bg-neutral-50 px-2.5 py-1 text-xs">
                    <Tag size={11} className="text-neutral-400" />{p.label}: <strong className="text-neutral-900">{p.val}</strong>
                  </span>
                ))}
              </div>
            </div>
          )}

          {act.notes && (
            <div className="flex items-start gap-1.5 pt-2 text-sm text-neutral-600">
              <FileText size={14} className="mt-0.5 shrink-0 text-neutral-400" />
              <span className="italic">{act.notes}</span>
            </div>
          )}

          {act.activity_id && (
            <div className="pt-3">
              <AttachmentsPanel entityType="activity" entityId={act.activity_id} />
            </div>
          )}
        </div>

        {act.plot_id && (
          <div className="border-t border-neutral-100 p-3">
            <Link to={`/map?q=${encodeURIComponent(plot?.name || act.plot_id)}`} className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white">
              <MapIcon size={13} /> ดูแปลงบนแผนที่
            </Link>
          </div>
        )}
      </div>
    </div>
  );
}
