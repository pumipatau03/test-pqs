import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase } from './supabase';

type AuthCtx = { session: Session | null; loading: boolean };
const Ctx = createContext<AuthCtx>({ session: null, loading: true });

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setLoading(false);
    });
    // สลับแท็บกลับมา supabase ยิง event พร้อม session ก้อนใหม่ (ค่าเดิม) → ทุกหน้าที่ผูกกับ session โหลดใหม่
    // ฟอร์มที่กรอกค้างหาย (ผู้ใช้ร้องเรียน 24 ต.ค. 2569 หน้าเพิ่มลาน) · token/ผู้ใช้เดิม = คงก้อนเดิมไว้
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) =>
      setSession((prev) => (prev && s && prev.access_token === s.access_token && prev.user?.id === s.user?.id ? prev : s)));
    return () => sub.subscription.unsubscribe();
  }, []);

  return <Ctx.Provider value={{ session, loading }}>{children}</Ctx.Provider>;
}

export const useAuth = () => useContext(Ctx);

// prompt=select_account → บังคับให้ขึ้นหน้าเลือกบัญชีทุกครั้ง
// ไม่ใส่ = ถ้าเบราว์เซอร์มี session เดียวและเคยกดอนุญาตแล้ว provider จะข้ามหน้าเลือกให้เลย
// เครื่องที่ใช้หลายบัญชี (บัญชีบริษัท/ส่วนตัว) หรือจะสลับ role ทดสอบ จะเปลี่ยนบัญชีไม่ได้
export function signInGoogle() {
  return supabase.auth.signInWithOAuth({
    provider: 'google',
    options: {
      redirectTo: window.location.origin,
      queryParams: { prompt: 'select_account' },
    },
  });
}
export function signInMicrosoft() {
  return supabase.auth.signInWithOAuth({
    provider: 'azure',
    options: {
      scopes: 'email openid profile',
      redirectTo: window.location.origin,
      queryParams: { prompt: 'select_account' },
    },
  });
}
// 25 พ.ย. 69: ทุกแอปใช้ Supabase โปรเจกต์เดียวกัน signOut() ค่าเริ่มต้น (scope global) เพิกถอนทุก session
// ของบัญชีนี้ → กดออกจากลานแล้ว Portal/KPI/ระบบอื่นหลุดตาม · ออกเฉพาะแท็บ/เครื่องนี้แบบเดียวกับ KPI, SYS-006, Mini KPI
export function signOut() {
  return supabase.auth.signOut({ scope: 'local' });
}
