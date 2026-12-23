import { toast, confirmDialog } from "@/lib/ui";
import { useState } from 'react';
import { NavLink } from 'react-router-dom';
import {
  Home, Map as MapIcon, Users, Truck, FileText, BarChart3, Sprout, Clock,
  LogOut, RotateCw, Trash2, Clipboard, Settings, ChevronUp, Scale, Factory, Trophy,
  ChevronsLeft, ChevronsRight, ClipboardList, MapPinned, Satellite, CalendarRange,
} from 'lucide-react';
import Logo from './Logo';
import { signOut, useAuth } from '@/lib/auth';
import { usePermissions, YARD_PATHS } from '@/lib/permissions';

const NAV = [
  { to: '/', label: 'หน้ารวม', icon: Home, end: true },
  { to: '/map', label: 'แผนที่', icon: MapIcon },
  { to: '/farmers', label: 'เกษตรกร', icon: Users },
  { to: '/enrollments', label: 'สมัครโครงการ', icon: ClipboardList },
  { to: '/yards', label: 'ลานรับซื้อ', icon: Truck },
  { to: '/price-compare', label: 'เทียบราคา', icon: Scale },
  { to: '/cassava-weighing', label: 'ใบชั่งซื้อ', icon: FileText },
  { to: '/cassava-origin', label: 'ที่มาหัวมัน', icon: MapPinned },
  { to: '/gistda', label: 'GISTDA ดาวเทียม', icon: Satellite }, // เทียบแปลงที่วาดกับดาวเทียม (คุณตั้ม 8 ธ.ค. 69)
  { to: '/sentinel', label: 'ดาวเทียม Sentinel-2', icon: Satellite }, // แปลงไม่ตรงกับภาพ + ความแม่นจากการลงตรวจ (คุณตั้ม 11 ธ.ค. 69)
  { to: '/cassava-timeline', label: 'ไทม์ไลน์พื้นที่มัน', icon: CalendarRange },
  // /slips (import Excel) เลิกใช้ — sys022 แทนแล้ว · route ยังอยู่เผื่อดูข้อมูลเก่า
  { to: '/factory-compare', label: 'เทียบโรงงาน', icon: Factory },
  { to: '/rankings', label: 'จัดอันดับ', icon: Trophy },
  { to: '/yard-forecast', label: 'คาดการณ์มันรายลาน', icon: CalendarRange }, // คุณตั้ม 16 ธ.ค. 69 · แผนที่กลาง กรองแล้วกราฟ/อันดับเปลี่ยนตาม
  { to: '/analysis', label: 'วิเคราะห์ผลผลิต', icon: BarChart3 },
  { to: '/activities', label: 'กิจกรรม', icon: Sprout },
  { to: '/timeline', label: 'Timeline', icon: Clock },
];

// จำสถานะพับ/กางไว้ข้ามการรีเฟรช (เฉพาะเดสก์ท็อป · มือถือใช้ drawer แยก)
const COLLAPSE_KEY = 'pqs.sidebar.collapsed';
function readCollapsed(): boolean {
  try { return localStorage.getItem(COLLAPSE_KEY) === '1'; } catch { return false; }
}

function ProfileMenu({ collapsed }: { collapsed: boolean }) {
  const { session } = useAuth();
  const [open, setOpen] = useState(false);
  const email = session?.user.email ?? 'ผู้ใช้';
  const meta = (session?.user.user_metadata ?? {}) as Record<string, unknown>;
  const name = (meta.full_name as string) || (meta.name as string) || email.split('@')[0] || 'PQS';
  // ใช้ cache ร่วมกับ usePermissions (module-level) — เดิมยิง getMyRole เองซ้ำอีก 1 request/โหลด
  const { role: dbRole } = usePermissions();
  const role = dbRole || (meta.role as string) || 'ผู้ใช้';

  function refresh() { window.location.reload(); }
  async function clearCache() {
    if (!(await confirmDialog('ล้าง cache แล้วโหลดใหม่? (ไม่ออกจากระบบ)'))) return;
    try {
      sessionStorage.clear();
      if ('caches' in window) { const ks = await caches.keys(); await Promise.all(ks.map((k) => caches.delete(k))); }
    } finally { window.location.reload(); }
  }
  async function copyToken() {
    const t = session?.access_token;
    if (!t) { toast('ไม่มี token', 'error'); return; }
    try { await navigator.clipboard.writeText(t); toast('คัดลอก token แล้ว', 'success'); }
    catch { toast('คัดลอกไม่สำเร็จ', 'error'); }
  }

  const initial = name.slice(0, 1).toUpperCase();

  return (
    <div className="relative border-t border-neutral-100 p-2">
      {open && (
        <div className={`absolute bottom-2 z-50 overflow-hidden rounded-2xl border border-neutral-200 bg-white/95 backdrop-blur-md shadow-2xl transition-all duration-200 ${collapsed ? 'left-full ml-2 w-64' : 'bottom-full left-2 right-2 mb-2'}`}>
          {/* Header */}
          <div className="border-b border-neutral-100 bg-gradient-to-br from-neutral-50 to-white p-3.5">
            <div className="flex items-center gap-2.5 mb-2">
              <div className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-emerald-600 to-emerald-800 text-white font-extrabold text-sm shadow-sm">
                {initial}
              </div>
              <div className="min-w-0 flex-1">
                <div className="font-bold text-neutral-900 truncate text-sm">{name}</div>
                <div className="truncate text-xs text-neutral-500">{email}</div>
              </div>
            </div>
            <div className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 text-xs font-extrabold text-emerald-800">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
              <span>{role}</span>
            </div>
          </div>

          {/* Action List */}
          <div className="p-1.5 space-y-0.5 text-xs">
            <button
              onClick={refresh}
              className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-neutral-700 font-medium hover:bg-neutral-100 transition-colors"
            >
              <RotateCw size={15} className="text-neutral-500" />
              <span>รีเฟรชข้อมูล</span>
            </button>

            <button
              onClick={clearCache}
              className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-amber-700 font-medium hover:bg-amber-50 transition-colors"
            >
              <Trash2 size={15} className="text-amber-600" />
              <span>ล้าง Cache</span>
            </button>

            <button
              onClick={copyToken}
              className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-sky-700 font-medium hover:bg-sky-50 transition-colors"
            >
              <Clipboard size={15} className="text-sky-600" />
              <span>คัดลอก Token</span>
            </button>
          </div>

          {/* Sign out */}
          <div className="border-t border-neutral-100 p-1.5 bg-neutral-50/50">
            <button
              onClick={() => signOut()}
              className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-bold text-rose-600 hover:bg-rose-50 transition-colors"
            >
              <LogOut size={15} />
              <span>ออกจากระบบ</span>
            </button>
          </div>
        </div>
      )}

      {/* Trigger Button */}
      <button
        onClick={() => setOpen((o) => !o)}
        title={collapsed ? `${name} · ${role}` : undefined}
        className={`flex w-full items-center gap-2.5 rounded-xl p-2 transition-all hover:bg-neutral-100/80 active:scale-[0.99] ${collapsed ? 'justify-center' : ''}`}
      >
        <div className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-emerald-600 to-emerald-800 text-white font-extrabold text-sm shadow-sm">
          {initial}
        </div>
        {!collapsed && (
          <>
            <div className="min-w-0 flex-1 text-left leading-tight">
              <div className="truncate text-sm font-bold text-neutral-900">{name}</div>
              <div className="truncate text-[11px] text-emerald-700 font-semibold">{role}</div>
            </div>
            <ChevronUp size={16} className={`shrink-0 text-neutral-400 transition-transform duration-200 ${open ? '' : 'rotate-180'}`} />
          </>
        )}
      </button>
    </div>
  );
}

export default function Sidebar({ onNav, collapsible = false }: { onNav?: () => void; collapsible?: boolean }) {
  const { isPowerAdmin, isAuditSC, noYardData } = usePermissions();
  // Audit (SC) ไม่เห็นใบสมัครโครงการ (มีเลขบัตร/รูปบัตร · RLS ปิดที่ DB อยู่แล้ว) → ซ่อนเมนู
  // Academic: ไม่เห็นเมนูลาน/ใบชั่งทั้งหมด (คุณตั้ม 14 ธ.ค. 69)
  const nav = NAV.filter((n) => !(isAuditSC && n.to === '/enrollments') && !(noYardData && YARD_PATHS.includes(n.to)));
  // พับได้เฉพาะ sidebar เดสก์ท็อป (collapsible) · drawer มือถือส่ง onNav มาแทน ไม่พับ
  const [collapsed, setCollapsed] = useState(() => (collapsible ? readCollapsed() : false));
  function toggle() {
    setCollapsed((c) => {
      const next = !c;
      try { localStorage.setItem(COLLAPSE_KEY, next ? '1' : '0'); } catch { /* โหมดไม่ให้เขียน storage */ }
      return next;
    });
  }

  const navLinkClass = (isActive: boolean) =>
    `flex items-center rounded-lg text-sm font-medium transition ${collapsed ? 'justify-center px-2 py-2.5' : 'gap-3 px-3 py-2'} ${
      isActive ? 'bg-emerald-600 text-white' : 'text-neutral-600 hover:bg-neutral-100'
    }`;

  return (
    <aside className={`relative flex h-full flex-col border-r border-neutral-200 bg-white transition-[width] duration-200 ${collapsed ? 'w-16' : 'w-56'}`}>
      {/* ปุ่มพับ/กาง — ลอยที่ขอบขวา เหมือน Smart Factory */}
      {collapsible && (
        <button
          onClick={toggle}
          title={collapsed ? 'ขยายเมนู' : 'ย่อเมนู'}
          aria-label={collapsed ? 'ขยายเมนู' : 'ย่อเมนู'}
          className="absolute -right-3 top-6 z-10 grid h-6 w-6 place-items-center rounded-full border border-neutral-200 bg-white text-neutral-500 shadow-sm transition hover:bg-neutral-50 hover:text-emerald-600"
        >
          {collapsed ? <ChevronsRight size={14} /> : <ChevronsLeft size={14} />}
        </button>
      )}

      <button
        type="button"
        onClick={collapsible ? toggle : undefined}
        title={collapsible ? (collapsed ? 'ขยายเมนู' : 'ย่อเมนู') : undefined}
        className={`flex w-full items-center border-b border-neutral-100 p-4 text-left ${collapsed ? 'justify-center' : 'gap-2'} ${collapsible ? 'cursor-pointer transition hover:bg-neutral-50' : 'cursor-default'}`}
      >
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-white">
          <Logo size={30} />
        </span>
        {!collapsed && (
          <div className="leading-tight">
            <div className="text-sm font-bold">PQS FARMER INFO</div>
            <div className="text-[10px] text-neutral-400">ระบบเก็บข้อมูลเกษตรกร</div>
            <div className="mt-0.5 text-[10px] text-neutral-400" title={`commit ${__APP_COMMIT__}`}>
              <span className="font-medium text-emerald-700">{__APP_VERSION__}</span> · อัปเดต {BUILT_TH}
            </div>
          </div>
        )}
      </button>

      <nav className="flex-1 space-y-0.5 overflow-y-auto p-2">
        {nav.map((n) => (
          <NavLink
            key={n.to}
            to={n.to}
            end={n.end}
            onClick={onNav}
            title={collapsed ? n.label : undefined}
            className={({ isActive }) => navLinkClass(isActive)}
          >
            <n.icon size={18} className="shrink-0" />
            {!collapsed && n.label}
          </NavLink>
        ))}
      </nav>

      {isPowerAdmin && (
        <div className="p-2 pt-0">
          <NavLink
            to="/settings"
            onClick={onNav}
            title={collapsed ? 'ตั้งค่า' : undefined}
            className={({ isActive }) => navLinkClass(isActive)}
          >
            <Settings size={18} className="shrink-0" /> {!collapsed && 'ตั้งค่า'}
          </NavLink>
        </div>
      )}

      <ProfileMenu collapsed={collapsed} />
    </aside>
  );
}

// วันเวลาที่ build ขึ้นระบบ แสดงแบบไทย เช่น 12 ธ.ค. 69 14:05
const BUILT_TH = (() => {
  const d = new Date(__APP_BUILT__);
  if (isNaN(d.getTime())) return '-';
  return d.toLocaleString('th-TH', { day: 'numeric', month: 'short', year: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Bangkok' });
})();
