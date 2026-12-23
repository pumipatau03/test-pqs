// ไฟล์แนบงานสำรวจ (เกษตรกร / ลาน / แปลง / กิจกรรม / ใบสมัคร) — สูงสุด 10 ไฟล์ต่อรายการ · เก็บ SharePoint กลาง (ผ่าน /api/attachments)
import { supabase } from './supabase';

export type EntityType = 'farmer' | 'yard' | 'plot' | 'activity' | 'enrollment';
export const MAX_FILES = 10;
export const MAX_BYTES = 4 * 1024 * 1024;
export const ACCEPT = 'image/*,.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv,.heic,.heif';

export type Attachment = {
  attachment_id: string; file_name: string; content_type: string | null; size_bytes: number | null;
  uploaded_by: string | null; uploaded_at: string;
};

async function token(): Promise<string> {
  const { data } = await supabase.auth.getSession();
  const t = data.session?.access_token;
  if (!t) throw new Error('ต้องเข้าสู่ระบบก่อน');
  return t;
}

export async function listAttachments(type: EntityType, id: string): Promise<Attachment[]> {
  const { data, error } = await supabase.from('attachments')
    .select('attachment_id,file_name,content_type,size_bytes,uploaded_by,uploaded_at')
    .eq('entity_type', type).eq('entity_id', id).is('deleted_at', null)
    .order('uploaded_at', { ascending: true });
  if (error) throw new Error(error.message);
  return (data ?? []) as Attachment[];
}

// ย่อรูปก่อนส่งทุกครั้ง (ประหยัดเน็ตตอนลงพื้นที่ + พื้นที่ SharePoint): JPEG ด้านยาวสุด 1600px คุณภาพ 0.72
// ยังเกิน 800KB → ย่อซ้ำ 1280px คุณภาพ 0.6 · รูปถ่ายมือถือ 3–5MB เหลือราว 250–500KB
// รูปที่เล็กพออยู่แล้ว (JPEG ≤1600px และ ≤400KB) ส่งตามเดิม · HEIC ที่เบราว์เซอร์อ่านไม่ได้ / PDF / Office ส่งตามเดิม
const SMALL_ENOUGH = 400 * 1024;
const TARGET = 800 * 1024;
export async function compressImage(file: File): Promise<File> {
  if (!/^image\/(jpeg|png|webp|heic|heif)$/.test(file.type)) return file;
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((ok, bad) => { const i = new Image(); i.onload = () => ok(i); i.onerror = bad; i.src = url; });
    const long = Math.max(img.naturalWidth, img.naturalHeight);
    if (file.type === 'image/jpeg' && long <= 1600 && file.size <= SMALL_ENOUGH) return file;
    const encode = async (maxSide: number, q: number) => {
      const scale = Math.min(1, maxSide / long);
      const c = document.createElement('canvas');
      c.width = Math.round(img.naturalWidth * scale); c.height = Math.round(img.naturalHeight * scale);
      const ctx = c.getContext('2d')!;
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height); // PNG โปร่งใส → พื้นขาว (JPEG ไม่มีโปร่งใส)
      ctx.drawImage(img, 0, 0, c.width, c.height);
      return new Promise<Blob | null>((ok) => c.toBlob(ok, 'image/jpeg', q));
    };
    let blob = await encode(1600, 0.72);
    if (blob && blob.size > TARGET) blob = await encode(1280, 0.6);
    if (!blob || blob.size >= file.size) return file;
    return new File([blob], file.name.replace(/\.(png|webp|jpe?g|heic|heif)$/i, '') + '.jpg', { type: 'image/jpeg', lastModified: file.lastModified });
  } catch { return file; } finally { URL.revokeObjectURL(url); }
}

export async function uploadAttachment(type: EntityType, id: string, file: File): Promise<Attachment> {
  const f = await compressImage(file);
  if (f.size > MAX_BYTES) throw new Error('ไฟล์ใหญ่เกิน 4MB');
  const qs = new URLSearchParams({ entity_type: type, entity_id: id, name: f.name });
  const res = await fetch(`/api/attachments?${qs}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${await token()}`, 'Content-Type': 'application/octet-stream', 'X-Content-Type': f.type || 'application/octet-stream' },
    body: f,
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((j as { error?: string }).error || `อัปโหลดไม่สำเร็จ (${res.status})`);
  return j as Attachment;
}

export async function attachmentUrl(attachmentId: string): Promise<string> {
  const res = await fetch(`/api/attachments?id=${encodeURIComponent(attachmentId)}`, { headers: { Authorization: `Bearer ${await token()}` } });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((j as { error?: string }).error || `เปิดไฟล์ไม่สำเร็จ (${res.status})`);
  return (j as { url: string }).url;
}

export async function deleteAttachment(attachmentId: string): Promise<void> {
  const { error } = await supabase.rpc('delete_attachment', { p_id: attachmentId });
  if (error) throw new Error(error.message);
}

export function fmtBytes(n: number | null): string {
  if (!n) return '-';
  return n < 1024 * 1024 ? `${Math.round(n / 1024)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`;
}
