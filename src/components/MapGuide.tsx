// คู่มือ "วิธีอ่านแผนที่" ในแอป — เนื้อหาตามคู่มือของ HUB-ตั้ม (SYS-011_คู่มือสีและป้ายบนแผนที่_20พย69.html)
// คุณตั้มสั่ง 20 พ.ย. 2569: สีในคู่มือต้องมาจากค่าที่แอปใช้จริง (แก้สีที่หน้าตั้งค่า → คู่มือเปลี่ยนตาม)
// ออกแบบใหม่ 21 พ.ย. 2569 (คุณเบนส์): แบ่งเป็นแท็บ (คอม = ซ้าย · มือถือ = บน) · เนื้อหาเป็นช่องเรียงกัน ไม่ต้องเลื่อนยาว
import { useState } from 'react';
import { X, Clock, Star, Warehouse, Factory, BookOpen, Palette, Tags, Minus, Trophy, Lightbulb, type LucideIcon } from 'lucide-react';
import { STATUS_COLORS, PLANT_COLORS, MAP_COLORS, NETWORK_TYPES, networkColor, YARD_TIER_CLASS } from '@/lib/colors';
import { STALE_DAYS } from '@/lib/queries';
import { LATE_DAYS, PLOT_BADGE_MIN_ZOOM, YARD_BADGE_MIN_ZOOM } from './MapBadges';
import { GISTDA_MIN_ZOOM } from './GistdaLayer';

const STATUS_MEANING: Record<string, string> = {
  'ว่าง': 'ยังไม่ได้ปลูก / พร้อมปลูก',
  'ที่อยู่อาศัย': 'บ้าน ไม่ใช่พื้นที่ปลูก',
  'บ่อน้ำ': 'แหล่งน้ำ',
  'ขายแล้ว': 'ขายที่แล้ว ไม่ใช่ของรายนี้',
  'โอน/มรดก': 'เปลี่ยนเจ้าของ',
};
const NETWORK_MEANING: Record<string, string> = {
  'ในเครือ': 'ลานที่ส่งมันให้ PQS',
  'นอกเครือ': 'ลานที่ไม่ได้ส่งให้เรา',
  'โรงงานคู่แข่ง': 'โรงงานแป้งมันของคู่แข่ง',
  'ไม่ทราบสถานะ': 'ยังไม่ได้ระบุ ควรเข้าไปกรอก',
};

function Sw({ c, dashed }: { c: string; dashed?: boolean }) {
  return <span className="inline-block h-4 w-6 shrink-0 rounded" style={{ background: dashed ? `${c}1f` : c, border: dashed ? `2px dashed ${c}` : '1px solid rgba(0,0,0,.12)' }} />;
}
function Pin({ c, flagged, factory }: { c: string; flagged?: boolean; factory?: boolean }) {
  return (
    <span className="inline-grid h-7 w-7 shrink-0 place-items-center rounded-full border-2 border-white text-white shadow" style={{ background: c, outline: flagged ? '1.5px dashed #b91c1c' : undefined, outlineOffset: flagged ? 2 : undefined }}>
      {factory ? <Factory size={14} /> : <Warehouse size={14} />}
    </span>
  );
}
function Chip({ kind, n }: { kind: 'clock' | 'late' | 'month' | 'year'; n: number | string }) {
  const bg = { clock: '#1f2937', late: '#dc2626', month: '#2563eb', year: '#d97706' }[kind];
  return (
    <span className="inline-flex h-[22px] shrink-0 items-center gap-1 whitespace-nowrap rounded-full pl-1.5 pr-2 text-xs font-bold tabular-nums text-white" style={{ background: bg }}>
      {kind === 'clock' || kind === 'late' ? <Clock size={13} strokeWidth={2.6} /> : kind === 'month' ? <span className="h-2.5 w-2.5 rounded-full bg-white" /> : <Star size={13} fill="currentColor" />}
      {n}
    </span>
  );
}

// ช่องเดียว: สัญลักษณ์ + ชื่อ + คำอธิบายสั้น
function Item({ icon, name, desc, wide }: { icon: React.ReactNode; name?: string; desc?: React.ReactNode; wide?: boolean }) {
  return (
    <div className={`flex items-center gap-2.5 rounded-xl border border-neutral-200 bg-white px-3 py-2 ${wide ? 'sm:col-span-full' : ''}`}>
      <div className="flex shrink-0 items-center gap-1">{icon}</div>
      <div className="min-w-0 text-sm leading-snug">
        {name && <div className="font-medium text-neutral-900">{name}</div>}
        {desc && <div className="text-xs text-neutral-500">{desc}</div>}
      </div>
    </div>
  );
}
function Group({ title, children, note }: { title: string; children: React.ReactNode; note?: string }) {
  return (
    <section className="mb-4 last:mb-0">
      <h3 className="mb-2 text-xs font-medium text-neutral-500">{title}</h3>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">{children}</div>
      {note && <p className="mt-2 text-xs leading-relaxed text-neutral-500">{note}</p>}
    </section>
  );
}

type TabKey = 'plot' | 'yard' | 'badge' | 'line' | 'tier' | 'example';
const TABS: { key: TabKey; label: string; Icon: LucideIcon }[] = [
  { key: 'plot', label: 'สีแปลง', Icon: Palette },
  { key: 'yard', label: 'หมุดลาน', Icon: Warehouse },
  { key: 'badge', label: 'ป้าย', Icon: Tags },
  { key: 'line', label: 'เส้นอื่นๆ', Icon: Minus },
  { key: 'tier', label: 'เกรดลาน', Icon: Trophy },
  { key: 'example', label: 'ตัวอย่าง', Icon: Lightbulb },
];

export default function MapGuide({ onClose }: { onClose: () => void }) {
  const [tab, setTab] = useState<TabKey>('plot');
  const statuses = Object.entries(STATUS_COLORS).filter(([k]) => k !== 'ปลูก');
  const plants = Object.entries(PLANT_COLORS);
  const nets = NETWORK_TYPES.length ? NETWORK_TYPES : ['ในเครือ', 'นอกเครือ', 'ไม่ทราบสถานะ'];
  const cassava = PLANT_COLORS['มันสำปะหลัง'] ?? '#db6600';

  return (
    <div className="absolute inset-0 z-[1300] flex items-end justify-center bg-black/30 sm:items-center sm:p-4" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="flex h-[88vh] w-full flex-col overflow-hidden rounded-t-2xl bg-white shadow-xl sm:h-[min(620px,90vh)] sm:max-w-3xl sm:rounded-2xl">
        {/* หัว */}
        <div className="flex items-center gap-2 border-b border-neutral-200 px-4 py-3">
          <BookOpen size={20} className="shrink-0 text-emerald-700" />
          <div className="min-w-0 flex-1">
            <h2 className="text-base font-bold leading-tight sm:text-lg">วิธีอ่านแผนที่</h2>
            <p className="hidden text-xs text-neutral-500 sm:block">สีในหน้านี้คือสีที่ระบบใช้อยู่ตอนนี้ · แก้สีที่หน้าตั้งค่าแล้วคู่มือเปลี่ยนตาม</p>
          </div>
          <button onClick={onClose} aria-label="ปิดคู่มือ" className="grid h-9 w-9 shrink-0 place-items-center rounded-lg text-neutral-500 hover:bg-neutral-100"><X size={18} /></button>
        </div>

        <div className="flex min-h-0 flex-1 flex-col sm:flex-row">
          {/* แท็บ: มือถือ = แถวบนเลื่อนซ้ายขวา · คอม = คอลัมน์ซ้าย */}
          <nav className="flex shrink-0 gap-1 overflow-x-auto border-b border-neutral-200 px-2 py-2 sm:w-40 sm:flex-col sm:overflow-visible sm:border-b-0 sm:border-r sm:px-2 sm:py-3">
            {TABS.map((t) => (
              <button key={t.key} onClick={() => setTab(t.key)}
                className={`inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-lg px-3 py-2 text-sm ${tab === t.key ? 'bg-emerald-50 font-medium text-emerald-800' : 'text-neutral-600 hover:bg-neutral-50'}`}>
                <t.Icon size={16} className="shrink-0" /> {t.label}
              </button>
            ))}
          </nav>

          <div className="min-h-0 flex-1 overflow-y-auto bg-neutral-50 p-3 pb-[max(1rem,env(safe-area-inset-bottom))] sm:p-4">
            {tab === 'plot' && (
              <>
                <Group title='สถานะแปลง (ถ้าสถานะ "ปลูก" สีแปลงจะเป็นสีพืชแทน)'>
                  {statuses.map(([k, c]) => <Item key={k} icon={<Sw c={c} />} name={k} desc={STATUS_MEANING[k]} />)}
                </Group>
                <Group title="สีพืช (ตั้งได้ที่หน้าตั้งค่า → ตัวเลือก & สี)">
                  {plants.map(([k, c]) => <Item key={k} icon={<Sw c={c} />} name={k} />)}
                </Group>
              </>
            )}

            {tab === 'yard' && (
              <Group title='สีหมุดบอก "ประเภทเครือ" · วงรัศมีเป็นสีเดียวกับหมุด · แก้สีได้ที่หน้าตั้งค่า → ตัวเลือก & สี'>
                {nets.map((k) => <Item key={k} icon={<Pin c={networkColor(k)} factory={k === 'โรงงานคู่แข่ง'} />} name={k} desc={NETWORK_MEANING[k]} />)}
                <Item icon={<span className="inline-grid h-7 w-7 shrink-0 place-items-center rounded-full border-2 border-white text-white shadow" style={{ background: MAP_COLORS.branch_pin ?? '#7c3aed' }}><Factory size={14} /></span>} name="สาขาโรงงานเรา" desc="โรงงาน PQS (เปิดที่ชั้นแผนที่ → สาขาโรงงาน)" />
                <Item icon={<Pin c={networkColor('ในเครือ')} flagged />} name="ติดธงเตือน" desc={`ในเครือที่เคยส่ง แต่เงียบเกิน ${LATE_DAYS} วัน`} />
                <Item icon={<span className="inline-block h-7 w-7 rounded-full" style={{ background: `${networkColor('ในเครือ')}22`, border: `1px dashed ${networkColor('ในเครือ')}` }} />} name="วงรัศมีรับซื้อ" desc='เปิดได้ที่ชั้นแผนที่ → "รัศมีรับซื้อ"' />
              </Group>
            )}

            {tab === 'badge' && (
              <Group title="ป้ายเล็กบนแผนที่ (ไม่เปลี่ยนสีแปลง/หมุด)"
                note={`เลือกป้ายได้ที่ชั้นแผนที่: ลาน (ค่าเริ่มต้น) / ลาน+แปลง / ปิด · ป้ายลานอยู่ข้างหมุด (ซูมระดับ ${YARD_BADGE_MIN_ZOOM}+) · ป้ายแปลงอยู่กลางแปลง (ระดับ ${PLOT_BADGE_MIN_ZOOM}+) และขึ้นเฉพาะแปลงที่เงียบเกิน ${LATE_DAYS} วัน · ป้ายที่ทับกันจะซ่อนไว้ ซูมเข้าแล้วโผล่ · ชี้หรือแตะที่ลาน/แปลงเพื่อดูการ์ดรายละเอียด · ข้อมูลลานมาจากใบชั่งจริง (D365)`}>
                <Item icon={<Chip kind="clock" n={45} />} name="นาฬิกา" desc="ลานส่งให้เราครั้งล่าสุด 45 วันก่อน" />
                <Item icon={<Chip kind="late" n={310} />} name={`นาฬิกาแดง`} desc={`เงียบเกิน ${LATE_DAYS} วัน ต้องโทรตาม / ลงพื้นที่`} />
                <Item icon={<Chip kind="late" n="3 ปี" />} name="เกิน 1 ปี" desc="ย่อเป็นปี" />
                <Item icon={<Chip kind="month" n={6} />} name="วงกลม" desc="จำนวนครั้งเดือนนี้" />
                <Item icon={<Chip kind="year" n={48} />} name="ดาว" desc="จำนวนครั้งปีนี้ (ตั้งแต่ 1 ม.ค.)" />
                <Item icon={<span className="text-xs text-neutral-400">ไม่มี</span>} name="ไม่มีป้าย / ไม่มีเลข" desc="ยังไม่มีข้อมูล หรือเป็น 0" />
              </Group>
            )}

            {tab === 'line' && (
              <Group title="เส้นและเครื่องหมายอื่น">
                <Item icon={<span className="inline-block h-4 w-6 rounded" style={{ border: `2.5px dashed ${MAP_COLORS.master_outline}` }} />} name="ขอบประสีน้ำเงิน" desc="แปลงหลักที่มีแปลงรองข้างใน" />
                <Item icon={<Sw c={cassava} dashed />} name="ขอบประสีพืช + ถมจาง" desc={`แปลงที่ไม่ได้อัปเดตเกิน ${STALE_DAYS} วัน`} />
                <Item icon={<span className="inline-block h-4 w-6 rounded border border-neutral-300 bg-white" />} name="พื้นที่สีขาว (GISTDA)" desc={`พื้นที่ปลูกมันจากดาวเทียม · ซูมระดับ ${GISTDA_MIN_ZOOM}+`} />
              </Group>
            )}

            {tab === 'tier' && (
              <Group title="เกรดลาน (หน้าลานรับซื้อ → จัดระดับลาน)"
                note="คะแนนเต็ม 100: ปริมาณ 30 · ส่งต่อเนื่อง 20 · % แป้ง 20 · เป็นเครือข่าย 15 · เติบโต 10 · ระยะทาง 5 · ลานนอกเครือได้ไม่เกิน 84 · ไม่ส่งเกิน 180 วัน ได้ไม่เกิน 39">
                {[['S', 'ดีที่สุด'], ['A', 'ดี'], ['B', 'ปานกลาง'], ['C', 'ต่ำ'], ['D', 'ต่ำมาก / แทบไม่ส่ง']].map(([t, d]) => (
                  <Item key={t} icon={<span className={`grid h-7 w-7 place-items-center rounded-lg text-sm font-bold text-white ${YARD_TIER_CLASS[t]}`}>{t}</span>} name={`เกรด ${t}`} desc={d} />
                ))}
              </Group>
            )}

            {tab === 'example' && (
              <div className="space-y-2">
                {[
                  { icon: <Sw c={cassava} />, text: 'แปลงสีส้มไม่มีป้าย = แปลงปลูกมัน มีคนบันทึกงานภายใน 90 วัน · ปกติ' },
                  { icon: <><Sw c={STATUS_COLORS['ว่าง'] ?? '#95a5a6'} dashed /><Chip kind="late" n={121} /></>, text: 'แปลงว่างขอบประ + นาฬิกาแดง 121 = ไม่มีใครอัปเดต 121 วัน · ควรลงไปดูว่าปลูกหรือยัง' },
                  { icon: <><Pin c={networkColor('ในเครือ')} flagged /><Chip kind="late" n={310} /></>, text: 'ลานในเครือติดธง + นาฬิกาแดง 310 ไม่มีดาว = เงียบ 310 วัน ปีนี้ยังไม่ส่งเลย · ต้องโทรตาม' },
                  { icon: <><Pin c={networkColor('ในเครือ')} /><Chip kind="clock" n={3} /><Chip kind="month" n={6} /><Chip kind="year" n={48} /></>, text: 'ลานในเครือ ส่งล่าสุด 3 วันก่อน เดือนนี้ 6 ครั้ง ปีนี้ 48 ครั้ง · ลานหลัก' },
                  { icon: <Pin c={networkColor('นอกเครือ')} />, text: 'หมุดแดง = ลานนอกเครือ · ดูราคาเทียบได้ที่หน้าเทียบราคา' },
                ].map((r, i) => (
                  <div key={i} className="flex flex-col gap-2 rounded-xl border border-neutral-200 bg-white p-3 sm:flex-row sm:items-center">
                    <div className="flex shrink-0 flex-wrap items-center gap-1 sm:w-48">{r.icon}</div>
                    <div className="text-sm text-neutral-700">{r.text}</div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
