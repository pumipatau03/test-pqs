import { useState } from 'react';
import {
  CheckCircle2,
  Clock,
  XCircle,
  ShieldCheck,
  Sprout,
  ShoppingBag,
  ClipboardCheck,
  Send,
  LogOut,
  Check,
  UserCheck,
  Building2,
} from 'lucide-react';
import { APP_ROLES, requestRole, registerKpiViewer, getMyProfile, type MyProfile } from '@/lib/queries';
import { signOut } from '@/lib/auth';
import Logo from './Logo';
import AuthShell from './AuthShell';

const ROLE_INFO: Record<
  string,
  { label: string; desc: string; badge: string; icon: typeof ShieldCheck; colorClass: string; badgeClass: string }
> = {
  'Power Admin': {
    label: 'Power Admin',
    desc: 'ผู้ดูแลระบบ — จัดการข้อมูล สิทธิ์ และตั้งค่าระบบทั้งหมด',
    badge: 'สิทธิ์เต็มระบบ',
    icon: ShieldCheck,
    colorClass: 'text-purple-700 bg-purple-100/90',
    badgeClass: 'bg-purple-100 text-purple-800 border-purple-200',
  },
  Agri: {
    label: 'Agri (ทีมเกษตร)',
    desc: 'จัดการข้อมูลเกษตรกร แปลงปลูก และบันทึกกิจกรรม',
    badge: 'แปลง & เกษตรกร',
    icon: Sprout,
    colorClass: 'text-emerald-700 bg-emerald-100/90',
    badgeClass: 'bg-emerald-100 text-emerald-800 border-emerald-200',
  },
  Sourcing: {
    label: 'Sourcing (ทีมจัดซื้อ)',
    desc: 'จัดการลานรับซื้อ ข้อมูลใบชั่ง และวิเคราะห์ราคา',
    badge: 'ลาน & ราคา',
    icon: ShoppingBag,
    colorClass: 'text-amber-700 bg-amber-100/90',
    badgeClass: 'bg-amber-100 text-amber-800 border-amber-200',
  },
  Audit: {
    label: 'Audit (ฝ่ายตรวจสอบ)',
    desc: 'สิทธิ์เข้าดูข้อมูลอย่างเดียว (Read-only access)',
    badge: 'อ่านอย่างเดียว',
    icon: ClipboardCheck,
    colorClass: 'text-blue-700 bg-blue-100/90',
    badgeClass: 'bg-blue-100 text-blue-800 border-blue-200',
  },
};

export default function PendingGate({ profile, onDone }: { profile: MyProfile; onDone: () => void }) {
  const [role, setRole] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  async function submit() {
    if (!role) {
      setErr('กรุณาเลือกสิทธิ์การใช้งานที่ต้องการขอ');
      return;
    }
    if (role === 'Power Admin') { setErr('สมัครสิทธิ์นี้เองไม่ได้ — ต้องให้แอดมินกำหนด'); return; }
    setBusy(true);
    setErr('');
    try {
      await requestRole(role);
      // ยืนยันว่าคำขอถูกบันทึกจริงก่อนบอกว่าสำเร็จ
      // เดิม request_role อัปเดต 0 แถว (คนใหม่ยังไม่มีโปรไฟล์ เพราะ ensureProfile โดน RLS 403)
      // แล้วคืน void เงียบๆ → client คิดว่าสำเร็จ → onDone() → refetch ได้ null
      // → PendingGate re-render ด้วย hasRequested=false แต่ busy ยัง true = ปุ่มค้างตลอดกาล
      const saved = await getMyProfile();
      if (!saved?.requested_role) {
        throw new Error('ส่งคำขอไม่สำเร็จ — ระบบยังไม่ได้บันทึกคำขอของคุณ กรุณาลองใหม่ หรือแจ้งผู้ดูแลระบบ');
      }
      registerKpiViewer().catch(() => {}); // สมัคร KPI viewer อัตโนมัติ · best-effort ไม่บล็อก
      onDone();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      // ต้องอยู่ใน finally เสมอ — เดิมอยู่แค่ใน catch ทางที่ "ไม่ throw แต่ไม่สำเร็จ" จึงค้าง
      setBusy(false);
    }
  }

  const rejected = profile.status === 'rejected';
  const hasRequested = !!profile.requested_role;

  return (
    <AuthShell maxW="max-w-4xl">
      <div className="pt-1">
        {/* Header Header */}
        <div className="flex flex-col sm:flex-row items-center justify-between gap-4 pb-5 mb-6 border-b border-slate-200/80">
          <div className="flex items-center gap-3 text-center sm:text-left">
            <div className="anim-logo grid h-14 w-14 shrink-0 place-items-center rounded-2xl bg-white p-2 shadow-md border border-slate-100">
              <Logo size={42} />
            </div>
            <div>
              <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[11px] font-bold">
                <Building2 size={13} />
                <span>PQS ENTERPRISE PORTAL</span>
              </div>
              <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 tracking-tight">
                เลือกบทบาทสิทธิ์การใช้งานระบบ
              </h1>
            </div>
          </div>

          <button
            onClick={() => signOut()}
            className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-600 hover:text-red-600 transition-colors bg-white/80 hover:bg-white px-3.5 py-2 rounded-xl border border-slate-200 shadow-sm"
          >
            <LogOut size={14} />
            <span>ออกจากระบบ</span>
          </button>
        </div>

        {rejected ? (
          <div className="text-center py-8">
            <div className="mx-auto mb-4 grid h-16 w-16 place-items-center rounded-2xl bg-red-100 text-red-600 shadow-sm border border-red-200">
              <XCircle size={36} />
            </div>
            <h2 className="text-2xl font-extrabold text-slate-900">คำขอสิทธิ์เข้าใช้งานถูกปฏิเสธ</h2>
            <p className="mt-2 text-sm text-slate-600 max-w-md mx-auto leading-relaxed">
              คำขอเข้าใช้งานของคุณถูกปฏิเสธโดยผู้ดูแลระบบองค์กร กรุณาติดต่อทีมซัพพอร์ตหรือแผนก IT เพื่อขอสิทธิ์ใช้งานอีกครั้ง
            </p>
          </div>
        ) : hasRequested ? (
          <div className="rounded-3xl border border-emerald-200 bg-white p-6 sm:p-8 text-center shadow-lg max-w-lg mx-auto my-2">
            <div className="mx-auto mb-4 grid h-16 w-16 place-items-center rounded-2xl bg-gradient-to-br from-emerald-50 to-teal-100 text-emerald-600 shadow-sm border border-emerald-200">
              <CheckCircle2 size={38} />
            </div>
            <h2 className="text-2xl font-extrabold text-slate-900">บันทึกคำขอสิทธิ์เรียบร้อยแล้ว</h2>
            <p className="mt-1 text-xs text-slate-500 font-medium">
              ระบบส่งข้อมูลคำขอของคุณไปยังผู้ดูแลระบบเรียบร้อยแล้ว
            </p>

            <div className="my-5 inline-flex items-center gap-2 rounded-2xl bg-emerald-50 border border-emerald-200 px-5 py-2.5 text-sm font-extrabold text-emerald-950 shadow-xs">
              <UserCheck size={18} className="text-emerald-600" />
              <span>บทบาทสิทธิ์ที่ขอ: {profile.requested_role}</span>
            </div>

            {/* Status Timeline Widget */}
            <div className="mt-4 pt-4 border-t border-slate-100 grid grid-cols-3 gap-2 text-center text-[11px] font-semibold text-slate-500">
              <div className="flex flex-col items-center gap-1">
                <span className="h-6 w-6 rounded-full bg-emerald-600 text-white grid place-items-center text-xs font-bold">1</span>
                <span className="text-emerald-900">ยื่นคำขอ</span>
              </div>
              <div className="flex flex-col items-center gap-1">
                <span className="h-6 w-6 rounded-full bg-amber-500 text-white grid place-items-center text-xs font-bold animate-pulse">2</span>
                <span className="text-amber-800">รออนุมัติ</span>
              </div>
              <div className="flex flex-col items-center gap-1 opacity-40">
                <span className="h-6 w-6 rounded-full bg-slate-200 text-slate-600 grid place-items-center text-xs font-bold">3</span>
                <span>เริ่มใช้งาน</span>
              </div>
            </div>

            <p className="mt-5 flex items-center justify-center gap-2 text-xs font-semibold text-emerald-700">
              <Clock size={16} className="animate-spin text-emerald-600" />
              <span>เมื่อได้รับการอนุมัติ ท่านสามารถเข้าใช้งานระบบได้ทันที</span>
            </p>
          </div>
        ) : (
          <>
            <p className="mb-5 text-sm text-slate-600 font-medium">
              กรุณาเลือกประเภทบทบาทสิทธิ์การใช้งานที่ตรงกับความรับผิดชอบของคุณ ระบบจะส่งคำขอไปยัง Admin เพื่อพิจารณาอนุมัติ:
            </p>

            {/* 2-Column Responsive Role Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 mb-6">
              {APP_ROLES.filter((r) => r !== 'Power Admin' && r !== 'Audit (SC)' && r !== 'Academic').map((r) => {
                const info = ROLE_INFO[r] || {
                  label: r,
                  desc: 'สิทธิ์ใช้งานระบบ',
                  badge: 'สิทธิ์ใช้งาน',
                  icon: ShieldCheck,
                  colorClass: 'text-slate-600 bg-slate-100',
                  badgeClass: 'bg-slate-100 text-slate-700 border-slate-200',
                };
                const IconComponent = info.icon;
                const isSelected = role === r;

                return (
                  <button
                    key={r}
                    type="button"
                    onClick={() => {
                      setRole(r);
                      setErr('');
                    }}
                    className={`group relative flex items-start gap-4 rounded-2xl border p-4 text-left transition-all duration-200 ${
                      isSelected
                        ? 'border-emerald-600 bg-emerald-50/80 shadow-md ring-2 ring-emerald-500/25 scale-[1.01]'
                        : 'border-slate-200/90 bg-white/90 hover:border-slate-300 hover:bg-white hover:shadow-sm'
                    }`}
                  >
                    {/* Role Icon Container */}
                    <div
                      className={`grid h-11 w-11 shrink-0 place-items-center rounded-xl transition-all shadow-sm ${
                        isSelected ? 'bg-emerald-600 text-white shadow-emerald-200' : info.colorClass
                      }`}
                    >
                      <IconComponent size={22} />
                    </div>

                    {/* Content */}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`font-extrabold text-sm ${isSelected ? 'text-emerald-950' : 'text-slate-900'}`}
                        >
                          {info.label}
                        </span>
                        <span
                          className={`inline-block rounded-md border px-2 py-0.5 text-[10px] font-bold ${info.badgeClass}`}
                        >
                          {info.badge}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-slate-500 leading-relaxed">{info.desc}</p>
                    </div>

                    {/* Check Indicator */}
                    <div className="pt-0.5">
                      <div
                        className={`grid h-5 w-5 place-items-center rounded-full border transition-all ${
                          isSelected
                            ? 'border-emerald-600 bg-emerald-600 text-white'
                            : 'border-slate-300 bg-white group-hover:border-slate-400'
                        }`}
                      >
                        {isSelected && <Check size={12} strokeWidth={3} />}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>

            {err && (
              <div className="mb-5 rounded-xl bg-red-50 p-3.5 text-center border border-red-200">
                <p className="text-xs font-bold text-red-600">{err}</p>
              </div>
            )}

            {/* Submit Button */}
            <div className="flex justify-end">
              <button
                onClick={submit}
                disabled={busy}
                className="btn-glow group relative inline-flex items-center justify-center gap-2.5 rounded-xl bg-gradient-to-r from-emerald-600 via-teal-600 to-emerald-700 py-3.5 px-8 font-bold text-white shadow-lg transition-all duration-200 hover:from-emerald-500 hover:to-teal-500 hover:shadow-xl active:scale-[0.99] disabled:opacity-60 text-sm"
              >
                {busy ? (
                  <span>กำลังส่งคำขอ…</span>
                ) : (
                  <>
                    <span>ยืนยันและส่งคำขอใช้งาน</span>
                    <Send size={16} className="transition-transform group-hover:translate-x-1" />
                  </>
                )}
              </button>
            </div>
          </>
        )}
      </div>
    </AuthShell>
  );
}


