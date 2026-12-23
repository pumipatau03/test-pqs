import type { ReactNode } from 'react';
import { Inbox } from 'lucide-react';

// แถบ skeleton โหลด
export function Skeleton({ rows = 5, className = '' }: { rows?: number; className?: string }) {
  return (
    <div className={`space-y-2 ${className}`}>
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="h-12 animate-pulse rounded-xl bg-neutral-100" />
      ))}
    </div>
  );
}

// สถานะว่าง
export function EmptyState({ title = 'ไม่มีข้อมูล', desc, icon, action }: { title?: string; desc?: string; icon?: ReactNode; action?: ReactNode }) {
  return (
    <div className="rounded-2xl border border-dashed border-neutral-300 bg-white p-10 text-center">
      <div className="mx-auto mb-2 w-fit text-neutral-300">{icon ?? <Inbox size={40} />}</div>
      <div className="font-medium text-neutral-600">{title}</div>
      {desc && <div className="mt-1 text-sm text-neutral-400">{desc}</div>}
      {action && <div className="mt-3">{action}</div>}
    </div>
  );
}
