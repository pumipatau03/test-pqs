// เลือกเจ้าของแปลงตอนบันทึกแปลงใหม่ — ค้นหาชื่อ/เบอร์ได้ และเพิ่มเกษตรกรรายใหม่ได้ทันที
// (เดิมต้องไปเพิ่มเกษตรกรที่หน้าเกษตรกรก่อน แล้วค่อยกลับมาวาดแปลง — คุณเบนส์ขอ 20 พ.ย. 2569)
// ออกแบบให้ใช้บนมือถือ: ช่องกรอก 16px (iPhone ไม่ซูมเอง) · ปุ่มสูงกดง่าย · เบอร์โทรเปิดแป้นตัวเลข
import { useMemo, useState } from 'react';
import { Search, UserPlus, Check, X, User, AlertTriangle } from 'lucide-react';
import { createFarmer } from '@/lib/queries';

export type OwnerOption = { farmer_id: string; full_name: string | null; nickname?: string | null; phone?: string | null; province?: string | null; district?: string | null; subdistrict?: string | null };

const norm = (s: string | null | undefined) => (s ?? '').replace(/^(นาย|นางสาว|นาง|น\.ส\.)\s*/, '').replace(/\s+/g, '').toLowerCase();

export default function OwnerPicker({
  farmers, value, onChange, onCreated, area,
}: {
  farmers: OwnerOption[];
  value: string;
  onChange: (farmerId: string) => void;
  onCreated: (f: OwnerOption) => void;
  area: { province: string; district: string; subdistrict: string };
}) {
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const [adding, setAdding] = useState(false);
  const [nf, setNf] = useState({ full_name: '', nickname: '', phone: '' });
  const [sameArea, setSameArea] = useState(true);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const selected = farmers.find((f) => f.farmer_id === value) ?? null;
  const results = useMemo(() => {
    const s = q.trim().toLowerCase();
    const digits = s.replace(/\D/g, '');
    if (!s) return farmers.slice(0, 8);
    return farmers.filter((f) =>
      (f.full_name ?? '').toLowerCase().includes(s) || (f.nickname ?? '').toLowerCase().includes(s) ||
      f.farmer_id.toLowerCase().includes(s) || (digits.length >= 3 && (f.phone ?? '').includes(digits))
    ).slice(0, 8);
  }, [farmers, q]);

  // ชื่อซ้ำ/คล้าย → เตือนก่อนสร้าง (กันเกษตรกรคนเดียวมี 2 รหัส)
  const dupes = useMemo(() => {
    const n = norm(nf.full_name);
    if (n.length < 3) return [];
    return farmers.filter((f) => { const m = norm(f.full_name); return m && (m === n || m.includes(n) || n.includes(m)); }).slice(0, 3);
  }, [farmers, nf.full_name]);

  function startAdd() {
    setNf({ full_name: /\d{3,}/.test(q) ? '' : q.trim(), nickname: '', phone: /\d{3,}/.test(q) ? q.replace(/\D/g, '') : '' });
    setErr(''); setAdding(true); setOpen(false);
  }

  async function saveNew() {
    if (!nf.full_name.trim()) { setErr('กรอกชื่อ-นามสกุลก่อน'); return; }
    if (nf.phone && nf.phone.replace(/\D/g, '').length < 9) { setErr('เบอร์โทรไม่ครบ (9–10 หลัก)'); return; }
    setBusy(true); setErr('');
    try {
      const input = { full_name: nf.full_name.trim(), nickname: nf.nickname, phone: nf.phone, ...(sameArea ? area : { province: '', district: '', subdistrict: '' }) };
      const id = await createFarmer(input);
      const f: OwnerOption = { farmer_id: id, full_name: input.full_name, nickname: nf.nickname || null, phone: nf.phone.replace(/\D/g, '') || null, ...(sameArea ? area : {}) };
      onCreated(f);
      onChange(id);
      setAdding(false); setQ('');
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally { setBusy(false); }
  }

  const inp = 'w-full rounded-lg border border-neutral-300 px-3 py-2.5 text-base outline-none focus:border-emerald-500 sm:text-sm';
  const areaText = [area.subdistrict && `ต.${area.subdistrict}`, area.district && `อ.${area.district}`, area.province && `จ.${area.province}`].filter(Boolean).join(' ');

  // ---- ฟอร์มเพิ่มเกษตรกรใหม่ ----
  if (adding) {
    return (
      <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-3">
        <div className="mb-2 flex items-center justify-between">
          <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-800"><UserPlus size={16} /> เกษตรกรรายใหม่</span>
          <button type="button" onClick={() => setAdding(false)} aria-label="ยกเลิกเพิ่มเกษตรกร" className="grid h-8 w-8 place-items-center rounded-lg text-neutral-500 hover:bg-white"><X size={16} /></button>
        </div>
        <div className="space-y-2">
          <input value={nf.full_name} onChange={(e) => setNf({ ...nf, full_name: e.target.value })} placeholder="ชื่อ-นามสกุล *" autoFocus className={inp} />
          <div className="grid grid-cols-2 gap-2">
            <input value={nf.nickname} onChange={(e) => setNf({ ...nf, nickname: e.target.value })} placeholder="ชื่อเล่น" className={inp} />
            <input value={nf.phone} onChange={(e) => setNf({ ...nf, phone: e.target.value.replace(/[^\d-]/g, '') })} placeholder="เบอร์โทร" inputMode="tel" maxLength={12} className={inp} />
          </div>
          <label className="flex items-start gap-2 rounded-lg bg-white/70 px-2.5 py-2 text-xs text-neutral-600">
            <input type="checkbox" checked={sameArea} onChange={(e) => setSameArea(e.target.checked)} className="mt-0.5 h-4 w-4" />
            <span>ที่อยู่ใช้ตำบล/อำเภอ/จังหวัดเดียวกับแปลง{areaText ? <> · <b className="text-neutral-800">{areaText}</b></> : ' (ยังไม่มีข้อมูลที่ตั้ง)'}</span>
          </label>
          {dupes.length > 0 && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-2 text-xs text-amber-900">
              <div className="mb-1 inline-flex items-center gap-1 font-semibold"><AlertTriangle size={13} /> มีชื่อคล้ายกันในระบบแล้ว — ใช่คนเดียวกันไหม?</div>
              {dupes.map((f) => (
                <button key={f.farmer_id} type="button" onClick={() => { onChange(f.farmer_id); setAdding(false); }}
                  className="mt-1 flex w-full items-center justify-between rounded-md bg-white px-2 py-1.5 text-left hover:bg-amber-100">
                  <span>{f.full_name} <span className="text-amber-700">{f.farmer_id}{f.district ? ` · อ.${f.district}` : ''}</span></span>
                  <span className="shrink-0 font-medium text-emerald-700">ใช้คนนี้</span>
                </button>
              ))}
            </div>
          )}
          <p className="text-[11px] text-neutral-500">ข้อมูลอื่น (เลขบัตร ที่อยู่เต็ม บัญชีธนาคาร) เติมทีหลังได้ที่หน้าเกษตรกร</p>
          {err && <p className="text-xs text-red-600">{err}</p>}
          <button type="button" onClick={saveNew} disabled={busy}
            className="w-full rounded-lg bg-emerald-600 py-2.5 text-sm font-medium text-white disabled:opacity-60">
            {busy ? 'กำลังเพิ่ม…' : 'เพิ่มและเลือกเป็นเจ้าของแปลง'}
          </button>
        </div>
      </div>
    );
  }

  // ---- เลือกแล้ว ----
  if (selected && !open) {
    return (
      <div className="flex items-center gap-2 rounded-lg border border-emerald-300 bg-emerald-50/60 px-3 py-2">
        <User size={16} className="shrink-0 text-emerald-700" />
        <div className="min-w-0 flex-1">
          <div className="truncate font-medium text-neutral-900">{selected.full_name ?? selected.farmer_id}</div>
          <div className="truncate text-xs text-neutral-500">{selected.farmer_id}{selected.phone ? ` · ${selected.phone}` : ''}{selected.district ? ` · อ.${selected.district}` : ''}</div>
        </div>
        <button type="button" onClick={() => { setOpen(true); setQ(''); }} className="shrink-0 rounded-lg px-2 py-1.5 text-xs font-medium text-emerald-700 hover:bg-white">เปลี่ยน</button>
      </div>
    );
  }

  // ---- ค้นหา ----
  return (
    <div className="space-y-2">
      <div className="relative">
        <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400" />
        <input value={q} onChange={(e) => { setQ(e.target.value); setOpen(true); }} onFocus={() => setOpen(true)}
          placeholder="พิมพ์ชื่อ หรือเบอร์โทร เพื่อค้นหา" className={`${inp} pl-9`} />
      </div>
      {open && (
        <div className="max-h-56 overflow-y-auto rounded-lg border border-neutral-200 bg-white">
          {results.map((f) => (
            <button key={f.farmer_id} type="button" onClick={() => { onChange(f.farmer_id); setOpen(false); }}
              className="flex w-full items-center gap-2 border-b border-neutral-100 px-3 py-2.5 text-left last:border-0 hover:bg-emerald-50">
              <User size={15} className="shrink-0 text-neutral-400" />
              <span className="min-w-0 flex-1">
                <span className="block truncate">{f.full_name ?? f.farmer_id}</span>
                <span className="block truncate text-xs text-neutral-400">{f.farmer_id}{f.phone ? ` · ${f.phone}` : ''}{f.district ? ` · อ.${f.district}` : ''}</span>
              </span>
              {value === f.farmer_id && <Check size={15} className="text-emerald-600" />}
            </button>
          ))}
          {q.trim() && results.length === 0 && <div className="px-3 py-2.5 text-sm text-neutral-400">ไม่พบ "{q.trim()}" ในระบบ</div>}
        </div>
      )}
      <div className="flex gap-2">
        <button type="button" onClick={startAdd}
          className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 py-2.5 text-sm font-medium text-emerald-700">
          <UserPlus size={16} /> {q.trim() && results.length === 0 && !/\d{3,}/.test(q) ? `เพิ่ม "${q.trim()}" เป็นรายใหม่` : 'เพิ่มเกษตรกรใหม่'}
        </button>
        <button type="button" onClick={() => { onChange(''); setOpen(false); setQ(''); }}
          className={`rounded-lg border px-3 py-2.5 text-sm ${value === '' ? 'border-neutral-400 bg-neutral-100 text-neutral-700' : 'border-neutral-200 text-neutral-500'}`}>
          ไม่ทราบเจ้าของ
        </button>
      </div>
    </div>
  );
}
