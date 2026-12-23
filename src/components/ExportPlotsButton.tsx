import { useState } from 'react';
import { Download } from 'lucide-react';
import { toast } from '@/lib/ui';
import { supabase } from '@/lib/supabase';
import { exportExcel } from '@/lib/exportExcel';

// Export แปลงทั้งหมด + รอบปลูกล่าสุด (แปลงละ 1 แถว) — RPC sys011.export_plots_latest_cycle
// ใช้ได้ทุก role ที่อนุมัติแล้ว รวม Audit (SC): ไม่มีชื่อ/เบอร์/ที่อยู่บ้าน · แปลงไม่ทราบผู้ถือครอง farmer_code ว่าง
// lat/lon = จุดกลางแปลง · ปี พ.ศ. ที่หลุดในช่องวันที่ถูกแปลงเป็น ค.ศ. ฝั่ง DB แล้ว
type Row = Record<string, string | number | null>;
const COLS = ['plot_code', 'farmer_code', 'owner_known', 'area_rai', 'status', 'crop', 'tambon', 'amphoe', 'province', 'branch',
  'lat', 'lon', 'planting_start_date', 'planting_end_date', 'variety', 'end_is_start_plus_1y'];

async function fetchRows(): Promise<Row[]> {
  const { data, error } = await supabase.rpc('export_plots_latest_cycle');
  if (error) throw new Error(error.message);
  return (data ?? []) as Row[];
}

function toCsv(rows: Row[]): string {
  const cell = (v: unknown) => {
    const s = v == null ? '' : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [COLS.join(','), ...rows.map((r) => COLS.map((c) => cell(r[c])).join(','))].join('\r\n');
}

export default function ExportPlotsButton({ compact, iconOnly }: { compact?: boolean; iconOnly?: boolean }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const stamp = new Date().toISOString().slice(0, 10);

  async function run(kind: 'csv' | 'xlsx') {
    setOpen(false);
    setBusy(true);
    try {
      const rows = await fetchRows();
      if (kind === 'xlsx') {
        await exportExcel(`plots_latest_cycle_${stamp}.xlsx`, 'plots', rows.map((r) => Object.fromEntries(COLS.map((c) => [c, r[c]]))));
      } else {
        // BOM ให้ Excel เปิดภาษาไทยได้ถูก
        const blob = new Blob(['﻿' + toCsv(rows)], { type: 'text/csv;charset=utf-8' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = `plots_latest_cycle_${stamp}.csv`;
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      }
      toast(`Export แปลง ${rows.length.toLocaleString()} แปลงแล้ว`, 'success');
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Export ไม่สำเร็จ', 'error');
    } finally { setBusy(false); }
  }

  return (
    <div className="relative">
      <button onClick={() => setOpen((o) => !o)} disabled={busy} title="Export แปลงทั้งหมด + รอบปลูกล่าสุด"
        className={iconOnly
          ? 'flex h-12 w-12 flex-col items-center justify-center gap-0.5 text-neutral-700 hover:bg-neutral-50 disabled:opacity-50'
          : compact
          ? 'inline-flex items-center gap-1 rounded-lg bg-white px-2 py-1.5 text-xs text-neutral-600 shadow disabled:opacity-50'
          : 'inline-flex items-center justify-center gap-2 rounded-xl border border-sky-300 bg-white px-3.5 py-2 text-xs font-bold text-sky-800 shadow-sm hover:bg-sky-50 disabled:opacity-40'}>
        <Download size={iconOnly ? 18 : compact ? 14 : 15} className={iconOnly ? (busy ? 'animate-pulse' : '') : 'text-sky-600'} />
        {iconOnly ? <span className="text-[9px] font-medium leading-none">ดาวน์โหลด</span> : <span>{busy ? 'กำลัง Export…' : 'Export แปลง'}</span>}
      </button>
      {open && (
        <div className={`absolute z-[1100] w-56 ${iconOnly ? 'right-14 top-0' : 'right-0 mt-1'} overflow-hidden rounded-xl border border-neutral-200 bg-white text-sm shadow-lg`}>
          <button onClick={() => run('csv')} className="block w-full px-3 py-2 text-left hover:bg-neutral-50">CSV <span className="text-xs text-neutral-400">(วิเคราะห์/GIS)</span></button>
          <button onClick={() => run('xlsx')} className="block w-full px-3 py-2 text-left hover:bg-neutral-50">Excel</button>
          <p className="border-t border-neutral-100 px-3 py-1.5 text-[11px] leading-snug text-neutral-400">แปลงละ 1 แถว + รอบปลูกล่าสุด · จุดกลางแปลง · ไม่มีชื่อ/เบอร์</p>
        </div>
      )}
    </div>
  );
}
