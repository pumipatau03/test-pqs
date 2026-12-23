import { useEffect, useRef, useState } from 'react';
import { Navigate } from 'react-router-dom';
import { Moon, ShieldCheck, Sun } from 'lucide-react';
import { signInGoogle, signInMicrosoft, useAuth } from '@/lib/auth';
import { hasEnv } from '@/lib/supabase';
import { toast } from '@/lib/ui';
import brandFullLogoUrl from '@/assets/pqs-logo-full.webp';

// หน้าล็อกอินแบบเดียวกับ SYS-006 และ KPI Dashboard (SYS-022) — ผู้ใช้สั่ง 29 ต.ค. 2569
// ซ้าย = รูปงานเกษตร/ลานมันสลับทุก 5 วินาที · ขวา = โลโก้ + หัวข้อฟอนต์ Saira + คำทักทาย/นาฬิกา
// + ปุ่ม Microsoft / Google (ใช้ signIn* เดิมใน lib/auth ที่บังคับเลือกบัญชีทุกครั้ง)
// สไตล์อยู่ท้าย src/index.css (คลาส login-*) · รูปอยู่ใน public/login

// รูปงานเกษตร/ลานมันของ Farmer Info (ผู้ใช้ให้มา 29 ต.ค. 2569 — แทนชุดรูปโรงงานของ SYS-006/KPI)
// pos = จุดโฟกัสตอนครอปตามจอ (ฝั่งซ้ายแคบกว่ารูป จึงต้องเลือกตรงกลางของสิ่งที่อยากให้เห็น)
// alt = คำอธิบายบนจุดเลือกรูป (ไม่มีป้ายชื่อโรงงานบนรูปแล้ว)
const LOGIN_SLIDES = [
  { src: '/login/farmers-harvest.webp', pos: '50% 45%', alt: 'เกษตรกรกับหัวมันที่เก็บเกี่ยว' },
  { src: '/login/cassava-roots.webp', pos: '55% 55%', alt: 'หัวมันสำปะหลัง' },
  { src: '/login/farmers-tractor.webp', pos: '50% 55%', alt: 'ทีมงานกับรถขุดมัน' },
  { src: '/login/cassava-field.webp', pos: '50% 50%', alt: 'แปลงมันสำปะหลัง' },
  { src: '/login/cassava-trucks.webp', pos: '45% 60%', alt: 'รถขนหัวมันเข้าลาน' },
];
const SLIDE_MS = 5000;

// สลับรูปเฉพาะเมื่อรูปถัดไปโหลดเสร็จ (เน็ตช้า/รูปหาย = ไม่ขึ้นจอมืด) · รูปที่โหลดไม่ได้ข้ามไป · ลดการเคลื่อนไหว = รูปแรกนิ่ง
function LoginSlides() {
  const n = LOGIN_SLIDES.length;
  const [cur, setCur] = useState(0);
  const [ready, setReady] = useState<boolean[]>(() => LOGIN_SLIDES.map((_, k) => k === 0));
  const failed = useRef(new Set<number>());
  const nextOf = (from: number) => {
    for (let s = 1; s <= n; s++) { const k = (from + s) % n; if (!failed.current.has(k)) return k; }
    return from;
  };
  const markReady = (k: number) => setReady(r => { const c = r.slice(); c[k] = true; return c; });
  useEffect(() => {
    const k = nextOf(cur);
    if (ready[k] || failed.current.has(k)) return;
    const img = new Image();
    img.onload = () => markReady(k);
    img.onerror = () => { failed.current.add(k); };
    img.src = LOGIN_SLIDES[k].src;
    return () => { img.onload = null; img.onerror = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cur, ready]);
  useEffect(() => {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    const t = setInterval(() => setCur(c => { const k = nextOf(c); return ready[k] ? k : c; }), SLIDE_MS);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, cur]);
  const goTo = (k: number) => {
    if (k === cur || failed.current.has(k)) return;
    if (ready[k]) { setCur(k); return; }
    const img = new Image();
    img.onload = () => { markReady(k); setCur(k); };
    img.onerror = () => { failed.current.add(k); };
    img.src = LOGIN_SLIDES[k].src;
  };
  return (
    <>
      {LOGIN_SLIDES.map((x, k) => (
        <div key={x.src} aria-hidden="true" className={`login-slide${k === cur ? ' on' : ''}`}
          style={ready[k] || k === cur ? { backgroundImage: `url('${x.src}')`, backgroundPosition: x.pos } : undefined} />
      ))}
      <div className="login-dots" role="tablist" aria-label="เลือกรูปพื้นหลัง">
        {LOGIN_SLIDES.map((x, k) => (
          <button key={x.src} type="button" role="tab" aria-selected={k === cur} aria-label={`รูปที่ ${k + 1} · ${x.alt}`}
            className={k === cur ? 'on' : ''} onClick={() => goTo(k)} />
        ))}
      </div>
    </>
  );
}

export default function Login() {
  const { session, loading } = useAuth();
  // เดิม onClick={() => signInGoogle()} ไม่ await ไม่ catch → OAuth ล้ม (เน็ตหลุด/provider ผิด) = กดแล้วเงียบ
  const [busy, setBusy] = useState<'' | 'google' | 'microsoft'>('');
  async function login(which: 'google' | 'microsoft', fn: () => Promise<{ error: unknown }>) {
    setBusy(which);
    try {
      const { error } = await fn();
      // สำเร็จ = เบราว์เซอร์ redirect ไป provider (ไม่กลับมาที่นี่) · ถ้ามี error = เริ่ม OAuth ไม่ได้
      if (error) { toast(error instanceof Error ? error.message : 'เข้าสู่ระบบไม่สำเร็จ ลองใหม่อีกครั้ง', 'error'); setBusy(''); }
    } catch (e) {
      toast(e instanceof Error ? e.message : 'เชื่อมต่อไม่ได้ ตรวจสอบอินเทอร์เน็ต', 'error'); setBusy('');
    }
  }

  // นาฬิกาเดินทุกวินาที · คำทักทายเปลี่ยนเองเมื่อข้ามช่วงเวลา
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(id);
  }, []);

  if (loading) return null;
  if (session) return <Navigate to="/" replace />;

  const h = now.getHours();
  const greet = {
    text: h < 5 ? 'สวัสดีตอนดึก' : h < 12 ? 'สวัสดีตอนเช้า' : h < 17 ? 'สวัสดีตอนบ่าย' : 'สวัสดีตอนเย็น',
    night: h < 5 || h >= 18,
    time: `${String(h).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}:${String(now.getSeconds()).padStart(2, '0')} น.`,
  };

  return (
    <main className="login-wrap">
      <div className="login-side">
        <LoginSlides />
      </div>
      <div className="login-form">
        <div className="login-card">
          <img className="login-logo" src={brandFullLogoUrl} alt="Premier Quality Starch Group" width={240} height={105} />
          <div className="login-title">Farmer Info</div>
          <div className="login-greet">
            <span className="login-greet-in">
              {greet.night ? <Moon size={13} aria-hidden="true" /> : <Sun size={13} aria-hidden="true" />}
              {greet.text}
              <span className="login-clock">{greet.time}</span>
            </span>
          </div>

          {!hasEnv ? (
            <p className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs font-semibold text-red-600">ยังไม่ได้ตั้งค่า Supabase ในไฟล์ .env</p>
          ) : (
            <>
              <button type="button" className="login-btn ms" onClick={() => login('microsoft', signInMicrosoft)} disabled={!!busy}>
                <svg width="20" height="20" viewBox="0 0 21 21" aria-hidden="true">
                  <rect x="1" y="1" width="9" height="9" fill="#f25022" /><rect x="11" y="1" width="9" height="9" fill="#7fba00" />
                  <rect x="1" y="11" width="9" height="9" fill="#00a4ef" /><rect x="11" y="11" width="9" height="9" fill="#ffb900" />
                </svg>
                {busy === 'microsoft' ? 'กำลังเชื่อมต่อ…' : 'เข้าสู่ระบบด้วย Microsoft'}
              </button>
              <button type="button" className="login-btn google" onClick={() => login('google', signInGoogle)} disabled={!!busy}>
                <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 01-2.2 3.32v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.1z" fill="#4285F4" />
                  <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853" />
                  <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18A11.02 11.02 0 001 12c0 1.78.43 3.46 1.18 4.93l3.66-2.84z" fill="#FBBC05" />
                  <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335" />
                </svg>
                {busy === 'google' ? 'กำลังเชื่อมต่อ…' : 'เข้าสู่ระบบด้วย Google'}
              </button>
              <p className="login-hint">ใช้บัญชี Microsoft หรือ Google ขององค์กร</p>
            </>
          )}
        </div>
        <div className="login-foot">
          <span className="inline-flex items-center gap-1"><ShieldCheck size={12} aria-hidden="true" />
            ระบบภายในของกลุ่ม PQS · การเข้าใช้งานถูกบันทึก</span>
          <div className="login-credit">© {new Date().getFullYear()} Premier Quality Starch · Developed by Digital Organization Development Department</div>
        </div>
      </div>
    </main>
  );
}
