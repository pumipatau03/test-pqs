import { useEffect, useState, lazy, Suspense, type ReactNode } from 'react';
import { Routes, Route, Navigate, Outlet } from 'react-router-dom';
import { useAuth, signOut } from './lib/auth';
import { getConfigColors, ensureProfile, getMyProfile, clearGlobalCache, clearCassavaCache, type MyProfile } from './lib/queries';
import { setPiiMasked, isPiiMasked, isPiiMaskedRole } from './lib/supabase';
import { applyConfigColors } from './lib/colors';
import PendingGate from './components/PendingGate';
import { clearRoleCache, usePermissions } from './lib/permissions';
import ErrorBoundary from './components/ErrorBoundary';
import { ToastHost, ConfirmHost } from './lib/ui';
import Sidebar from './components/Sidebar';
import TopStrip from './components/TopStrip';
import IntegrationExpiryBanner from './components/IntegrationExpiryBanner';
import KpiRequestBanner from './components/KpiRequestBanner';
import Login from './pages/Login';
// lazy: แยก bundle ต่อหน้า → โหลดเฉพาะหน้าที่เปิด (เริ่มเร็วขึ้น)
const Dashboard = lazy(() => import('./pages/Dashboard'));
const Farmers = lazy(() => import('./pages/Farmers'));
const FarmerDetail = lazy(() => import('./pages/FarmerDetail'));
const NewFarmer = lazy(() => import('./pages/NewFarmer'));
const MapPage = lazy(() => import('./pages/MapPage'));
const Yards = lazy(() => import('./pages/Yards'));
const Analysis = lazy(() => import('./pages/Analysis'));
const Activities = lazy(() => import('./pages/Activities'));
const Timeline = lazy(() => import('./pages/Timeline'));
const PlotHistory = lazy(() => import('./pages/PlotHistory'));
const Slips = lazy(() => import('./pages/Slips'));
const CassavaWeighing = lazy(() => import('./pages/CassavaWeighing'));
const CassavaOrigin = lazy(() => import('./pages/CassavaOrigin'));
const GistdaCompare = lazy(() => import('./pages/GistdaCompare'));
const S2Compare = lazy(() => import('./pages/S2Compare'));
const CassavaTimeline = lazy(() => import('./pages/CassavaTimeline'));
const Settings = lazy(() => import('./pages/Settings'));
const PriceCompare = lazy(() => import('./pages/PriceCompare'));
const NotFound = lazy(() => import('./pages/NotFound'));
const FactoryCompare = lazy(() => import('./pages/FactoryCompare'));
const Rankings = lazy(() => import('./pages/Rankings'));
const YardForecast = lazy(() => import('./pages/YardForecast'));
const LanScreening = lazy(() => import('./pages/LanScreening'));
const Enrollments = lazy(() => import('./pages/Enrollments'));
// ใบสมัครโครงการ "มันดีไม่มีด่าง" — หน้าสาธารณะ ไม่ต้องล็อกอิน (อยู่นอก Protected)
const EnrollPublic = lazy(() => import('./pages/EnrollPublic'));
const EnrollView = lazy(() => import('./pages/EnrollView'));

// หน้าลาน / มันลาน / ใบชั่ง: role Academic พิมพ์ URL เข้าเองก็ไม่ได้ → กลับหน้ารวม (คุณตั้ม 14 ธ.ค. 69)
// ข้อมูลถูกตัดที่ DB อยู่แล้ว ตรงนี้กันแค่ไม่ให้เห็นหน้าว่าง
function NoYard({ children }: { children: ReactNode }) {
  const { noYardData, loading } = usePermissions();
  if (loading) return <div className="grid h-64 place-items-center text-neutral-400">กำลังโหลด…</div>;
  if (noYardData) return <Navigate to="/" replace />;
  return <>{children}</>;
}

function Protected() {
  const { session, loading } = useAuth();
  const [open, setOpen] = useState(false);
  const [cfgReady, setCfgReady] = useState(false);
  const [profile, setProfile] = useState<MyProfile | null | undefined>(undefined); // undefined=โหลด
  const [profileErr, setProfileErr] = useState(''); // อ่านโปรไฟล์ไม่สำเร็จ (คนละเรื่องกับ "ยังไม่มีโปรไฟล์")
  const [pv, setPv] = useState(0); // refetch profile
  const retryProfile = () => { setProfileErr(''); setProfile(undefined); setPv((x) => x + 1); };
  // โหลดโปรไฟล์ + สี ก่อนแสดงแอป
  // ผูกกับ uid ไม่ใช่ก้อน session — token ต่ออายุ/สลับแท็บกลับมา ไม่ต้องโหลดโปรไฟล์ใหม่
  const uid = session?.user?.id;
  useEffect(() => {
    if (!uid) return;
    // ขอโปรไฟล์ทันที ไม่รอ ensureProfile (upsert) — คนที่มีโปรไฟล์แล้ว (ทุกคนยกเว้น login ครั้งแรกสุด)
    // ประหยัด round-trip เรียงแถว 2 รอบก่อนเห็นหน้าแรก · login ครั้งแรก profile ว่าง → รอ upsert แล้วขอใหม่
    (async () => {
      // ต้องแยก "ยังไม่มีโปรไฟล์" (คนใหม่ → PendingGate) ออกจาก "อ่านโปรไฟล์ไม่สำเร็จ" (เน็ต/DB พัง)
      // เดิม .catch(() => null) ทำให้เน็ตสะดุดครั้งเดียว = คนที่อนุมัติแล้วถูกโยนไปหน้าเลือกสิทธิ์
      // พอเขากดเลือก request_role จะรีเซ็ต status กลับเป็น pending = ล็อกตัวเองออกจากระบบ
      setProfileErr('');
      const ep = ensureProfile();
      let p: MyProfile | null = null;
      let readErr: unknown = null;
      try { p = await getMyProfile(); } catch (e) { readErr = e; }
      if (!p) {
        // login ครั้งแรก (ยังไม่มีแถว) หรืออ่านพลาด → รอ ensureProfile สร้างแถวแล้วลองใหม่
        try { await ep; } catch (e) { readErr = readErr ?? e; }
        try { p = await getMyProfile(); if (p) readErr = null; } catch (e) { readErr = e; }
      } else {
        ep.catch(() => {}); // มีโปรไฟล์อยู่แล้ว — ensureProfile แค่อัปเดต last_login ล้มก็ไม่เป็นไร
      }
      if (!p && readErr) setProfileErr(readErr instanceof Error ? readErr.message : String(readErr));
      // ต้องตั้งก่อน setProfile — พอ render หน้าแอป หน้าแรกจะยิง query ทันที
      // ล้าง cache ระดับ module ด้วย กันข้อมูลไม่เบลอของบัญชีก่อนหน้าค้าง (สลับบัญชีในแท็บเดิม)
      const masked = isPiiMaskedRole(p?.role);
      if (masked !== isPiiMasked()) { clearGlobalCache(); clearCassavaCache(); }
      setPiiMasked(masked);
      setProfile(p);
    })();
    getConfigColors().then((rows) => applyConfigColors(rows)).catch(() => {}).finally(() => setCfgReady(true));
    // (ถอด warm cache ออก — มันยิง 48 RPC ตอนโหลด แย่งเน็ตกับหน้าปัจจุบัน → LCP ช้า 3.9s บนแผนที่)
  }, [uid, pv]);
  if (loading)
    return <div className="grid h-screen place-items-center text-neutral-400">กำลังโหลด…</div>;
  if (!session) return <Navigate to="/login" replace />;
  if (!cfgReady || profile === undefined) return <div className="grid h-screen place-items-center text-neutral-400">กำลังโหลด…</div>;
  // อ่านโปรไฟล์ไม่สำเร็จ → หน้าลองใหม่ · ห้ามตกไป PendingGate ไม่งั้นคนที่อนุมัติแล้วจะโดนลดสิทธิ์ตัวเอง
  if (!profile && profileErr) {
    return (
      <div className="grid h-screen place-items-center p-6">
        <div className="w-full max-w-md rounded-2xl border border-red-200 bg-white p-6 text-center shadow-lg">
          <h2 className="text-lg font-extrabold text-slate-900">โหลดข้อมูลผู้ใช้ไม่สำเร็จ</h2>
          <p className="mt-2 break-words text-xs text-slate-500">{profileErr}</p>
          <p className="mt-3 text-xs text-slate-600">อาจเป็นปัญหาการเชื่อมต่อชั่วคราว กรุณาลองใหม่อีกครั้ง</p>
          <div className="mt-5 flex justify-center gap-2">
            <button onClick={retryProfile} className="rounded-xl bg-emerald-600 px-5 py-2 text-sm font-bold text-white hover:bg-emerald-500">ลองใหม่</button>
            <button onClick={() => signOut()} className="rounded-xl border border-slate-200 px-5 py-2 text-sm font-bold text-slate-600 hover:bg-slate-50">ออกจากระบบ</button>
          </div>
        </div>
      </div>
    );
  }
  // ยังไม่อนุมัติ → หน้าเลือก role / รออนุมัติ
  if (!profile || profile.status !== 'approved' || profile.active === false) {
    return <PendingGate profile={profile ?? { role: null, status: 'pending', requested_role: null, active: true }} onDone={() => { clearRoleCache(); setPv((x) => x + 1); }} />;
  }
  return (
    <div className="flex h-screen">
      {/* desktop sidebar */}
      <div className="hidden md:block">
        <Sidebar collapsible />
      </div>
      {/* mobile drawer */}
      {open && (
        <div className="fixed inset-0 z-[1300] md:hidden">
          <div className="absolute inset-0 bg-black/40" onClick={() => setOpen(false)} />
          <div className="absolute left-0 top-0 h-full">
            <Sidebar onNav={() => setOpen(false)} />
          </div>
        </div>
      )}
      <div className="flex min-w-0 flex-1 flex-col">
        <IntegrationExpiryBanner />
        <KpiRequestBanner />
        <TopStrip onMenu={() => setOpen(true)} />
        <div className="min-h-0 flex-1 overflow-auto">
          <ErrorBoundary>
            <Suspense fallback={<div className="grid h-full place-items-center text-neutral-400">กำลังโหลด…</div>}>
              <Outlet />
            </Suspense>
          </ErrorBoundary>
        </div>
      </div>
    </div>
  );
}

export default function App() {
  return (
    <>
      <ToastHost />
      <ConfirmHost />
      <Routes>
      <Route path="/login" element={<Login />} />
      <Route path="/enroll" element={<Suspense fallback={<div className="grid h-screen place-items-center text-neutral-400">กำลังโหลด…</div>}><EnrollPublic /></Suspense>} />
      <Route path="/enroll/v/:token" element={<Suspense fallback={<div className="grid h-screen place-items-center text-neutral-400">กำลังโหลด…</div>}><EnrollView /></Suspense>} />
      <Route element={<Protected />}>
        <Route path="/" element={<Dashboard />} />
        <Route path="/map" element={<MapPage />} />
        <Route path="/farmers" element={<Farmers />} />
        <Route path="/farmers/new" element={<NewFarmer />} />
        <Route path="/farmers/:id" element={<FarmerDetail />} />
        <Route path="/yards" element={<NoYard><Yards /></NoYard>} />
        <Route path="/analysis" element={<Analysis />} />
        <Route path="/activities" element={<Activities />} />
        <Route path="/timeline" element={<Timeline />} />
        <Route path="/plots/:id/history" element={<PlotHistory />} />
        <Route path="/slips" element={<NoYard><Slips /></NoYard>} />
        <Route path="/cassava-weighing" element={<NoYard><CassavaWeighing /></NoYard>} />
        <Route path="/cassava-origin" element={<NoYard><CassavaOrigin /></NoYard>} />
        <Route path="/gistda" element={<GistdaCompare />} />
            <Route path="/sentinel" element={<S2Compare />} />
        <Route path="/cassava-timeline" element={<CassavaTimeline />} />
        <Route path="/price-compare" element={<NoYard><PriceCompare /></NoYard>} />
        <Route path="/factory-compare" element={<NoYard><FactoryCompare /></NoYard>} />
        <Route path="/rankings" element={<NoYard><Rankings /></NoYard>} />
        <Route path="/lan-tracking" element={<Navigate to="/cassava-origin?k=%E0%B8%A1%E0%B8%B1%E0%B8%99%E0%B8%A5%E0%B8%B2%E0%B8%99" replace />} /> {/* รวมเข้าหน้าที่มาหัวมันแล้ว (16 ธ.ค. 69) */}
        <Route path="/yard-forecast" element={<NoYard><YardForecast /></NoYard>} />
        <Route path="/lan-screening" element={<NoYard><LanScreening /></NoYard>} />
        <Route path="/enrollments" element={<Enrollments />} />
        <Route path="/settings" element={<Settings />} />
        <Route path="*" element={<NotFound />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
    </>
  );
}
