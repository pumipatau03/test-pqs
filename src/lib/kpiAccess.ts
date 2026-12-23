// ขอสิทธิ์ดู KPI Dashboard (SYS-022) จาก farmerinfo — อนุมัติ 2 ขั้นตามลำดับ
//   ขั้น 1: Power Admin ของ farmerinfo (หัวหน้าฝั่งลาน) → หน้า ตั้งค่า › คำขอสิทธิ์ KPI
//   ขั้น 2: ADMIN / POWER_ADMIN ของ KPI                → KPI › จัดการผู้ใช้งาน
// ตารางคำขออยู่ฝั่ง KPI (sys022_prd.kpi_access_requests) · หน้าเว็บนี้แตะผ่าน RPC ใน sys011 ที่ตรวจสิทธิ์เท่านั้น
// Audit (SC) ขอไม่ได้ (KPI แสดงข้อมูลผู้ขายเต็ม ไม่ผ่านการเบลอ PDPA)
import { supabase } from './supabase';

export const KPI_URL = 'https://dashboard.pqstarch.com'; // 23 พ.ย. 69: KPI ย้ายจาก Vercel (ตอบ 402) ไป Cloudflare
// KPI รับ ?view= ตอนเปิดหน้าแรก และพาค่านี้ผ่านการล็อกอิน OAuth ไปด้วย
export const kpiViewUrl = (view: string) => `${KPI_URL}/?view=${encodeURIComponent(view)}`;

export type KpiRequestStatus = 'pending_lead' | 'pending_kpi' | 'approved' | 'rejected' | 'cancelled';
export type KpiRequest = {
  request_id: string; status: KpiRequestStatus; reason: string; created_at: string;
  lead_by: string | null; lead_at: string | null; lead_note: string | null;
  kpi_by: string | null; kpi_at: string | null; kpi_note: string | null; granted_role: string | null;
};
export type KpiAccessStatus = { blocked: boolean; has_access: boolean; kpi_role: string | null; request: KpiRequest | null };
export type KpiLeadRequest = KpiRequest & { email: string; full_name: string | null; source_role: string | null; requested_view: string | null };

export const KPI_STATUS_LABEL: Record<KpiRequestStatus, string> = {
  pending_lead: 'รอหัวหน้าฝั่งลานอนุมัติ (ขั้น 1/2)',
  pending_kpi: 'รอ Admin KPI อนุมัติ (ขั้น 2/2)',
  approved: 'อนุมัติแล้ว',
  rejected: 'ไม่อนุมัติ',
  cancelled: 'ยกเลิกแล้ว',
};
export const KPI_STATUS_STYLE: Record<KpiRequestStatus, string> = {
  pending_lead: 'bg-amber-100 text-amber-800',
  pending_kpi: 'bg-sky-100 text-sky-800',
  approved: 'bg-emerald-100 text-emerald-800',
  rejected: 'bg-red-100 text-red-700',
  cancelled: 'bg-neutral-200 text-neutral-600',
};
export const isOpenRequest = (r: KpiRequest | null | undefined) => !!r && (r.status === 'pending_lead' || r.status === 'pending_kpi');

async function rpc<T>(fn: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw new Error(error.message);
  return data as T;
}

export const getKpiAccessStatus = () => rpc<KpiAccessStatus>('kpi_access_status');
export const requestKpiAccess = (reason: string, view: string) => rpc<string>('kpi_access_request', { p_reason: reason, p_view: view });
export const cancelKpiAccess = () => rpc<void>('kpi_access_cancel');
export const getKpiLeadRequests = async () => (await rpc<KpiLeadRequest[] | null>('kpi_access_requests_lead')) ?? [];
export const getKpiPendingCount = () => rpc<number>('kpi_access_pending_count');
export const decideKpiLead = (id: string, approve: boolean, note: string) =>
  rpc<void>('kpi_access_lead_decide', { p_id: id, p_approve: approve, p_note: note || null });
