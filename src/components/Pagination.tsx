import { ChevronLeft, ChevronRight } from 'lucide-react';

export default function Pagination({ page, totalPages, onChange }: { page: number; totalPages: number; onChange: (p: number) => void }) {
  if (totalPages <= 1) return null;
  return (
    <div className="mt-3 flex items-center justify-center gap-2 text-sm">
      <button
        onClick={() => onChange(Math.max(1, page - 1))}
        disabled={page <= 1}
        className="inline-flex items-center gap-1 rounded-lg border px-3 py-1.5 text-neutral-600 disabled:opacity-40"
      >
        <ChevronLeft size={14} /> ก่อนหน้า
      </button>
      <span className="text-neutral-500">หน้า {page}/{totalPages}</span>
      <button
        onClick={() => onChange(Math.min(totalPages, page + 1))}
        disabled={page >= totalPages}
        className="inline-flex items-center gap-1 rounded-lg border px-3 py-1.5 text-neutral-600 disabled:opacity-40"
      >
        ถัดไป <ChevronRight size={14} />
      </button>
    </div>
  );
}
