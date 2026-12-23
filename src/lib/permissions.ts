import { useEffect, useState } from 'react';
import { useAuth } from './auth';
import { getMyRole } from './queries';
import { ACADEMIC_ROLE } from './supabase';

// หน้าที่เป็นข้อมูลลาน / มันลาน / ใบชั่ง — role Academic เข้าไม่ได้ (ซ่อนเมนู + กั้นเส้นทาง · DB ส่งค่าว่างอยู่แล้ว)
export const YARD_PATHS = ['/yards', '/price-compare', '/cassava-weighing', '/cassava-origin', '/factory-compare', '/rankings', '/slips', '/lan-tracking', '/lan-screening', '/yard-forecast'];

// cache role ระดับ module — หน้าเดียวมีหลาย component ใช้ usePermissions พร้อมกัน (MapPage 5 ตัว)
// เดิมยิง getMyRole ทุก mount = request ซ้ำ 3-5 ครั้ง/หน้า · แชร์ promise เดียว + TTL 60 วิ
// role เปลี่ยนกลางคัน (admin แก้) เห็นช้าสุด 60 วิ — เท่า cache หน้ารวมเดิม ยอมรับได้
let _roleCache: { uid: string; at: number; p: Promise<string | null> } | null = null;
const ROLE_TTL = 60000;
function getRoleCached(uid: string): Promise<string | null> {
  if (_roleCache && _roleCache.uid === uid && Date.now() - _roleCache.at < ROLE_TTL) return _roleCache.p;
  const p = getMyRole().catch(() => {
    // อย่า cache ความล้มเหลว — ลบทิ้งให้รอบหน้าลองใหม่
    if (_roleCache?.p === p) _roleCache = null;
    return null;
  });
  _roleCache = { uid, at: Date.now(), p };
  return p;
}
export function clearRoleCache() { _roleCache = null; }

// ตรงกับ RLS ฝั่ง DB: Power Admin/Agri/Sourcing แก้ไข-เพิ่มได้ทุกตารางปฏิบัติการ
// ลบได้แค่ Power Admin, ตั้งค่าระบบ (Settings) เห็นแค่ Power Admin
export function usePermissions() {
  const { session } = useAuth();
  const [role, setRole] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  // ผูกกับ uid ไม่ใช่ก้อน session — token ต่ออายุ/สลับแท็บกลับมาได้ session ก้อนใหม่
  // ถ้าผูกกับ session จะ loading=true ชั่วคราว → หน้าที่รอสิทธิ์ (ลาน) ถอดเนื้อหาทิ้ง ฟอร์มที่กรอกค้างหาย
  const uid = session?.user?.id;
  useEffect(() => {
    if (!uid) {
      _roleCache = null;
      setRole(null);
      setLoading(false);
      return;
    }
    let on = true;
    setLoading(true);
    getRoleCached(uid)
      .then((r) => on && setRole(r))
      .finally(() => on && setLoading(false));
    return () => { on = false; };
  }, [uid]);

  const isPowerAdmin = role === 'Power Admin';
  const canWrite = () => role === 'Power Admin' || role === 'Agri' || role === 'Sourcing';
  const canDelete = isPowerAdmin;
  // Audit (SC): อ่านอย่างเดียว + ข้อมูลส่วนบุคคลเบลอ (เบลอที่ DB) + ไม่เห็นข้อมูลลาน + เปิด KPI ไม่ได้
  // Academic (อาจารย์/นักวิจัยภายนอก · คุณตั้ม 14 ธ.ค. 69): ทุกข้อจำกัดของ Audit (SC) + ไม่มีข้อมูลลาน/มันลาน/ใบชั่งเลย
  const isAcademic = role === ACADEMIC_ROLE;
  const isAuditSC = role === 'Audit (SC)' || isAcademic;
  const noYardData = isAcademic;

  return { role, isPowerAdmin, canWrite, canDelete, isAuditSC, isAcademic, noYardData, loading };
}
