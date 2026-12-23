import { useState } from 'react';
import { Satellite, ChevronDown, ChevronRight, TrendingUp, TrendingDown, Minus } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAsync } from '@/lib/useAsync';
import { cassavaInPlot, tilesOf, toMultiPoly, type CassavaOverlap } from '@/lib/gistdaOverlap';

// ไทม์ไลน์ "พื้นที่มันจากดาวเทียม GISTDA" ของแปลงนี้ — คุณตั้ม 8 ธ.ค. 69
// ข้อมูลดิบเก็บทุกรอบ (~2 สัปดาห์) โดย Edge Function sys011-gistda-snapshot → ซ้อนกับแปลงที่หน้าเว็บ
// โหลดเมื่อกดเปิดเท่านั้น (ข้อมูลช่องละ ~17 KB ต่อรอบ)

type Row = { date: string; ov: CassavaOverlap | null };
type TileRow = { data_date: string; tx: number; ty: number; fc: { features?: { geometry?: unknown }[] } };

const fmt = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: '2-digit' });

async function loadTimeline(geojson: unknown): Promise<{ rows: Row[]; rounds: number }> {
  const mp = toMultiPoly(geojson);
  if (!mp) return { rows: [], rounds: 0 };
  const tiles = tilesOf(mp);
  const { data: rounds, error: rErr } = await supabase.from('gistda_round').select('data_date').order('data_date', { ascending: false }).limit(60);
  if (rErr) throw new Error(rErr.message);
  if (!rounds?.length) return { rows: [], rounds: 0 };
  const txs = [...new Set(tiles.map((t) => t.tx))];
  const tys = [...new Set(tiles.map((t) => t.ty))];
  const want = new Set(tiles.map((t) => `${t.tx},${t.ty}`));
  const { data, error } = await supabase.from('gistda_cassava_tile').select('data_date, tx, ty, fc')
    .in('tx', txs).in('ty', tys).gte('data_date', rounds[rounds.length - 1].data_date);
  if (error) throw new Error(error.message);
  const byDate = new Map<string, { geometry?: unknown }[]>();
  const haveTile = new Map<string, number>();
  for (const t of (data ?? []) as TileRow[]) {
    if (!want.has(`${t.tx},${t.ty}`)) continue;
    const list = byDate.get(t.data_date) ?? [];
    list.push(...(t.fc?.features ?? []));
    byDate.set(t.data_date, list);
    haveTile.set(t.data_date, (haveTile.get(t.data_date) ?? 0) + 1);
  }
  const rows: Row[] = rounds.map((r) => ({
    date: r.data_date as string,
    // รอบที่ยังไม่ได้เก็บช่องของแปลงนี้ (เช่น แปลงวาดใหม่หลังรอบนั้น) → ไม่มีข้อมูล
    ov: haveTile.get(r.data_date as string) ? cassavaInPlot(geojson, byDate.get(r.data_date as string) ?? []) : null,
  }));
  return { rows, rounds: rounds.length };
}

function Delta({ curr, prev }: { curr: number; prev: number | undefined }) {
  if (prev == null) return null;
  const d = curr - prev;
  if (Math.abs(d) < 0.05) return <Minus size={12} className="text-neutral-300" />;
  const Icon = d > 0 ? TrendingUp : TrendingDown;
  return <span className={`inline-flex items-center gap-0.5 ${d > 0 ? 'text-emerald-600' : 'text-amber-600'}`}><Icon size={12} />{Math.abs(d).toFixed(1)}</span>;
}

export function GistdaTimeline({ geojson, current, onPick }: { geojson: unknown; current?: string; onPick?: (date: string) => void }) {
  const { data, loading, error } = useAsync(() => loadTimeline(geojson), [JSON.stringify(geojson)]);
  if (loading) return <div className="py-2 text-xs text-neutral-400">กำลังคำนวณจากข้อมูลดาวเทียม…</div>;
  if (error) return <div className="py-2 text-xs text-red-600">โหลดไม่สำเร็จ: {error}</div>;
  if (!data?.rounds) return <div className="py-2 text-xs text-neutral-500">ยังไม่มีข้อมูลที่เก็บไว้ · ระบบจะเก็บอัตโนมัติเมื่อ GISTDA อัปเดต</div>;
  const rows = data.rows;
  return (
    <div className="space-y-1 pt-1">
      {rows.map((r, i) => {
        const prev = rows.slice(i + 1).find((x) => x.ov)?.ov?.cassavaRai;
        return (
          <div key={r.date} onClick={onPick ? () => onPick(r.date) : undefined} title={onPick ? 'กดเพื่อดูรอบนี้บนแผนที่' : undefined}
            className={`rounded-lg border px-3 py-1.5 text-xs ${current === r.date ? 'border-emerald-400 bg-emerald-50' : 'border-neutral-100'} ${onPick ? 'cursor-pointer hover:border-emerald-300' : ''}`}>
            <div className="flex items-center gap-2">
              <span className="w-20 shrink-0 font-medium text-neutral-700">{fmt(r.date)}</span>
              {r.ov ? (
                <>
                  <span className="flex-1">มัน <b>{r.ov.cassavaRai.toFixed(1)}</b> / {r.ov.plotRai.toFixed(1)} ไร่</span>
                  <Delta curr={r.ov.cassavaRai} prev={prev} />
                  <span className="w-11 text-right font-semibold text-emerald-700">{r.ov.pct.toFixed(0)}%</span>
                </>
              ) : <span className="flex-1 text-neutral-400">ไม่มีข้อมูลรอบนี้</span>}
            </div>
            {r.ov && (
              <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-neutral-100">
                <div className="h-full rounded-full bg-emerald-500" style={{ width: `${Math.min(100, r.ov.pct)}%` }} />
              </div>
            )}
          </div>
        );
      })}
      <p className="text-[11px] leading-snug text-neutral-400">
        พื้นที่ที่ดาวเทียม GISTDA (ความละเอียด 40 ม.) จัดเป็นมันสำปะหลังในขอบเขตแปลงนี้ · ใช้ดูแนวโน้ม ไม่ใช้ตัดสินแปลง (บางแปลงที่ปลูกมันจริง GISTDA ยังไม่จัดเป็นมัน)
        {data.rounds === 1 && ' · ตอนนี้มี 1 รอบ ระบบจะเก็บรอบใหม่อัตโนมัติทุกครั้งที่ GISTDA อัปเดต (ประมาณทุก 2 สัปดาห์)'}
      </p>
    </div>
  );
}

export default function GistdaPlotTimeline({ geojson }: { geojson: unknown }) {
  const [open, setOpen] = useState(false);
  if (!toMultiPoly(geojson)) return null;
  return (
    <div>
      <button type="button" onClick={() => setOpen((o) => !o)} className="flex w-full items-center gap-1.5 text-left font-semibold text-emerald-700">
        <Satellite size={15} /> พื้นที่มันจากดาวเทียม GISTDA
        <span className="ml-auto text-neutral-400">{open ? <ChevronDown size={16} /> : <ChevronRight size={16} />}</span>
      </button>
      {open && <GistdaTimeline geojson={geojson} />}
    </div>
  );
}
