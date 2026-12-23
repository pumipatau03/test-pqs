import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { Menu, Search, User, Map, Truck, FileText } from 'lucide-react';
import { useAsync } from '@/lib/useAsync';
import { getFarmers, getYardsFull, getPlotsTable, getSlips, getCycleSpans, cycleBEYears } from '@/lib/queries';
import { normProvince, normDistrict, normSubdistrict, type AreaRow } from '@/lib/areaFilter';

// หน้าไหนค้นหาอะไรได้ — ไม่มีใน list = ไม่มีอะไรให้ค้นหาที่หน้านั้น (ซ่อนช่อง)
const SEARCH_CONFIG: Record<string, string> = {
  '/map': 'ค้นหาเกษตรกร / แปลง / ลาน…',
  '/farmers': 'ค้นหาชื่อเกษตรกร / เบอร์ / รหัส…',
  '/yards': 'ค้นหาชื่อลาน / เจ้าของลาน…',
  '/slips': 'ค้นหาผู้ขาย / ทะเบียนรถ…',
};
// หน้าที่มี live-suggestion dropdown (พิมพ์แล้วเห็นรายการใกล้เคียงทันที ไม่ต้องกด Enter)
const SUGGEST_FARMERS = new Set(['/map', '/farmers']);
const SUGGEST_YARDS = new Set(['/map', '/yards']);
const SUGGEST_PLOTS = new Set(['/map']);
const SUGGEST_SLIPS = new Set(['/slips']);

type Suggestion = { key: string; title: string; subtitle: string; term: string; icon: typeof User };

export default function TopStrip({ onMenu }: { onMenu: () => void }) {
  const nav = useNavigate();
  const { pathname } = useLocation();
  const [sp] = useSearchParams();
  const [q, setQ] = useState(sp.get('q') ?? '');
  const [open, setOpen] = useState(false);
  const placeholder = SEARCH_CONFIG[pathname];

  const needFarmers = !!placeholder && SUGGEST_FARMERS.has(pathname);
  const needYards = !!placeholder && SUGGEST_YARDS.has(pathname);
  const needPlots = !!placeholder && SUGGEST_PLOTS.has(pathname);
  const needSlips = !!placeholder && SUGGEST_SLIPS.has(pathname);
  const farmersState = useAsync(() => (needFarmers ? getFarmers() : Promise.resolve([])), [needFarmers]);
  const yardsState = useAsync(() => (needYards ? getYardsFull() : Promise.resolve([])), [needYards]);
  const plotsState = useAsync(() => (needPlots ? getPlotsTable() : Promise.resolve([])), [needPlots]);
  const slipsState = useAsync(() => (needSlips ? getSlips() : Promise.resolve([])), [needSlips]);
  const spansState = useAsync(() => (needPlots ? getCycleSpans() : Promise.resolve([])), [needPlots]);

  // เปลี่ยนหน้า → เอาค่า q ของหน้านั้นมาโชว์ (ไม่ค้างจากหน้าก่อน)
  useEffect(() => {
    setQ(sp.get('q') ?? '');
    setOpen(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname]);

  const suggestions = useMemo<Suggestion[]>(() => {
    const s = q.trim().toLowerCase();
    if (!s) return [];
    const out: Suggestion[] = [];
    if (needFarmers) {
      (farmersState.data ?? [])
        .filter((f) => (f.full_name ?? '').toLowerCase().includes(s) || (f.phone ?? '').includes(s) || f.farmer_id.toLowerCase().includes(s))
        .slice(0, pathname === '/map' ? 4 : 8)
        .forEach((f) => out.push({
          key: `f-${f.farmer_id}`, title: f.full_name ?? f.farmer_id,
          subtitle: [f.phone, f.province].filter(Boolean).join(' · ') || f.farmer_id,
          term: f.full_name ?? f.farmer_id, icon: User,
        }));
    }
    if (needPlots) {
      (plotsState.data ?? [])
        .filter((p) => (p.plot_name ?? '').toLowerCase().includes(s) || p.plot_id.toLowerCase().includes(s) || (p.farmer_name ?? '').toLowerCase().includes(s))
        .slice(0, pathname === '/map' ? 4 : 8)
        .forEach((p) => out.push({
          key: `p-${p.plot_id}`, title: p.plot_name ?? p.plot_id,
          subtitle: [p.farmer_name, `${(Number(p.area_rai) || 0).toFixed(1)} ไร่`].filter(Boolean).join(' · '),
          term: p.plot_id, icon: Map, // ส่ง plot_id (ไม่ซ้ำ) กันชื่อแปลงซ้ำแล้วบินผิดแปลง
        }));
    }
    if (needYards) {
      (yardsState.data ?? [])
        .filter((y) => (y.yard_name ?? '').toLowerCase().includes(s) || (y.owner_name ?? '').toLowerCase().includes(s))
        .slice(0, pathname === '/map' ? 4 : 8)
        .forEach((y) => out.push({
          key: `y-${y.yard_id}`, title: y.yard_name ?? y.yard_id,
          subtitle: [y.district, y.province].filter(Boolean).join(' · ') || y.yard_id,
          term: y.yard_name ?? y.yard_id, icon: Truck,
        }));
    }
    if (needSlips) {
      const seen = new Set<string>();
      (slipsState.data ?? []).forEach((sl) => {
        const seller = (sl.seller_name ?? '').trim();
        const plate = (sl.vehicle_plate ?? '').trim();
        if (!seller && !plate) return;
        const key = seller || plate;
        if (seen.has(key)) return;
        if (!seller.toLowerCase().includes(s) && !plate.toLowerCase().includes(s)) return;
        seen.add(key);
        out.push({
          key: `sl-${sl.slip_id}`, title: seller || '(ไม่ระบุผู้ขาย)',
          subtitle: [plate, sl.slip_date].filter(Boolean).join(' · ') || '-',
          term: seller || plate, icon: FileText,
        });
      });
    }
    return out.slice(0, needSlips && !needFarmers && !needPlots && !needYards ? 8 : out.length);
  }, [q, needFarmers, needPlots, needYards, needSlips, farmersState.data, plotsState.data, yardsState.data, slipsState.data, pathname]);

  function submit(term: string) {
    const params = new URLSearchParams(sp);
    if (term.trim()) params.set('q', term.trim()); else params.delete('q');
    nav(`${pathname}?${params.toString()}`, { replace: true });
    setOpen(false);
  }

  function search(e: FormEvent) {
    e.preventDefault();
    submit(q);
  }

  // ตัวกรองรวม จังหวัด/อำเภอ/ตำบล/ปี — เก็บใน URL (?gp=จังหวัด&gd=อำเภอ&gs=ตำบล&gy=ปีปลูก พ.ศ.) ใช้ข้อมูลที่โหลดมาแล้วจริง ไม่ fetch เพิ่ม
  // อำเภอ/ตำบล: รายการมาจากข้อมูลจริงของเกษตรกร/แปลง/ลาน · ไล่ตามจังหวัด → อำเภอ ที่เลือกไว้ (คุณเบนส์ขอ 18 พ.ย. 2569)
  const gp = sp.get('gp') ?? '';
  const gd = sp.get('gd') ?? '';
  const gs = sp.get('gs') ?? '';
  const gy = sp.get('gy') ?? '';
  // ชื่อตัดคำนำหน้า (อำเภอ/ตำบล) แล้ว — สะกดต่างกันในฐานรวมเป็นตัวเลือกเดียว (ดู lib/areaFilter)
  const areas = useMemo(() => {
    const out: { p: string; d: string; s: string }[] = [];
    const add = (r: AreaRow) => out.push({ p: normProvince(r.province), d: normDistrict(r.district), s: normSubdistrict(r.subdistrict) });
    (farmersState.data ?? []).forEach(add);
    (plotsState.data ?? []).forEach(add);
    (yardsState.data ?? []).forEach(add);
    return out;
  }, [farmersState.data, plotsState.data, yardsState.data]);
  const sortTh = (set: Set<string>) => [...set].sort((a, b) => a.localeCompare(b, 'th'));
  const provinces = useMemo(() => {
    const set = new Set<string>();
    areas.forEach((a) => a.p && set.add(a.p));
    return sortTh(set);
  }, [areas]);
  const districts = useMemo(() => {
    const set = new Set<string>();
    areas.forEach((a) => a.d && (!gp || a.p === gp) && set.add(a.d));
    return sortTh(set);
  }, [areas, gp]);
  const subdistricts = useMemo(() => {
    const set = new Set<string>();
    areas.forEach((a) => a.s && (!gp || a.p === gp) && (!gd || a.d === gd) && set.add(a.s));
    return sortTh(set);
  }, [areas, gp, gd]);
  const years = useMemo(() => {
    const set = new Set<string>();
    // ปีที่มีรอบปลูก + ปีปัจจุบัน
    (spansState.data ?? []).forEach((c) => cycleBEYears(c).forEach((y) => set.add(String(y))));
    set.add(String(new Date().getFullYear() + 543));
    return [...set].sort((a, b) => b.localeCompare(a));
  }, [spansState.data]);
  function setFilterParam(key: 'gp' | 'gd' | 'gs' | 'gy', value: string) {
    const params = new URLSearchParams(sp);
    if (value) params.set(key, value); else params.delete(key);
    // เปลี่ยนระดับบน → ล้างระดับล่าง (อำเภอเดิมอาจไม่อยู่ในจังหวัดใหม่)
    if (key === 'gp') { params.delete('gd'); params.delete('gs'); }
    if (key === 'gd') params.delete('gs');
    nav(`${pathname}?${params.toString()}`, { replace: true });
  }

  return (
    <header className="relative flex h-14 shrink-0 items-center gap-3 border-b border-neutral-200 bg-white px-4">
      <button onClick={onMenu} aria-label="เปิดเมนู" className="grid h-9 w-9 place-items-center rounded-lg text-neutral-600 hover:bg-neutral-100 md:hidden">
        <Menu size={20} />
      </button>

      {placeholder && (
        <div className="relative flex-1 md:max-w-md">
          <form onSubmit={search}>
            <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400" />
            <input
              value={q}
              onChange={(e) => { setQ(e.target.value); setOpen(true); }}
              onFocus={() => setOpen(true)}
              onBlur={() => setTimeout(() => setOpen(false), 150)}
              placeholder={placeholder}
              className="w-full rounded-full border border-neutral-200 py-1.5 pl-9 pr-4 text-sm outline-none focus:border-emerald-500"
            />
          </form>
          {open && suggestions.length > 0 && (
            <div className="absolute left-0 right-0 top-full z-[2000] mt-1 max-h-80 overflow-y-auto rounded-xl border border-neutral-200 bg-white py-1 shadow-lg">
              {suggestions.map((s) => (
                <button
                  key={s.key}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => submit(s.term)}
                  className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-emerald-50"
                >
                  <s.icon size={15} className="shrink-0 text-neutral-400" />
                  <span className="min-w-0 flex-1">
                    <div className="truncate font-medium">{s.title}</div>
                    <div className="truncate text-xs text-neutral-400">{s.subtitle}</div>
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {placeholder && provinces.length > 0 && (
        <select
          value={gp}
          aria-label="กรองจังหวัด"
          onChange={(e) => setFilterParam('gp', e.target.value)}
          className="hidden shrink-0 rounded-full border border-neutral-200 py-1.5 pl-3 pr-7 text-sm text-neutral-600 outline-none focus:border-emerald-500 sm:block"
        >
          <option value="">ทุกจังหวัด</option>
          {provinces.map((p) => <option key={p} value={p}>{p}</option>)}
        </select>
      )}
      {placeholder && districts.length > 0 && (
        <select
          value={gd}
          aria-label="กรองอำเภอ"
          onChange={(e) => setFilterParam('gd', e.target.value)}
          className="hidden max-w-[11rem] shrink-0 rounded-full border border-neutral-200 py-1.5 pl-3 pr-7 text-sm text-neutral-600 outline-none focus:border-emerald-500 sm:block"
        >
          <option value="">ทุกอำเภอ</option>
          {districts.map((d) => <option key={d} value={d}>{d}</option>)}
        </select>
      )}
      {placeholder && subdistricts.length > 0 && (
        <select
          value={gs}
          aria-label="กรองตำบล"
          onChange={(e) => setFilterParam('gs', e.target.value)}
          className="hidden max-w-[11rem] shrink-0 rounded-full border border-neutral-200 py-1.5 pl-3 pr-7 text-sm text-neutral-600 outline-none focus:border-emerald-500 sm:block"
        >
          <option value="">ทุกตำบล</option>
          {subdistricts.map((s) => <option key={s} value={s}>{s}</option>)}
        </select>
      )}
      {placeholder && needPlots && years.length > 0 && (
        <select
          value={gy}
          aria-label="กรองปีปลูก"
          onChange={(e) => setFilterParam('gy', e.target.value)}
          className="hidden shrink-0 rounded-full border border-neutral-200 py-1.5 pl-3 pr-7 text-sm text-neutral-600 outline-none focus:border-emerald-500 sm:block"
        >
          <option value="">ทุกปี</option>
          {years.map((y) => <option key={y} value={y}>ปี {y}</option>)}
        </select>
      )}
    </header>
  );
}
