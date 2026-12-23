import { useParams } from 'react-router-dom';
import Logo from '@/components/Logo';
import EnrollShare from '@/components/enroll/EnrollShare';
import { useAsync } from '@/lib/useAsync';
import { getEnrollCard } from '@/lib/enrollCard';
import { PROGRAM_TITLE, FORM_TITLE } from '@/lib/enroll';

// หน้าเปิดจาก QR บนรูป/PDF ใบสมัคร (/enroll/v/:token) — ไม่ต้องล็อกอิน · ข้อมูลปิดบังบางส่วนจาก /api/enroll-view
export default function EnrollView() {
  const { token = '' } = useParams();
  const { data, error, loading } = useAsync(() => getEnrollCard(token), [token]);

  return (
    <div className="min-h-screen bg-neutral-50">
      <header className="border-b border-neutral-200 bg-white">
        {/* โลโก้ กรมส่งเสริมการเกษตร + PQS แบบหัวฟอร์มกระดาษ · มือถือ: โลโก้อยู่บน ชื่ออยู่ล่าง (กันชื่อโดนบีบ) */}
        <div className="mx-auto flex max-w-2xl flex-col items-center gap-2 px-4 py-3 text-center sm:flex-row sm:gap-3 sm:text-left">
          <div className="flex shrink-0 items-center gap-2">
            <img src="/logo-doae.png" alt="กรมส่งเสริมการเกษตร" className="h-8 w-auto sm:h-9" />
            <Logo size={36} />
          </div>
          <div className="min-w-0">
            <h1 className="text-base font-extrabold leading-tight text-neutral-900 sm:text-lg">{PROGRAM_TITLE}</h1>
            <p className="text-xs text-neutral-500">{FORM_TITLE}</p>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-2xl px-3 py-4 pb-16">
        {loading && <div className="py-20 text-center text-neutral-400">กำลังโหลด…</div>}
        {error && (
          <div className="rounded-2xl border border-red-200 bg-white p-6 text-center">
            <p className="font-semibold text-red-700">{error}</p>
            <p className="mt-1 text-sm text-neutral-500">ตรวจสอบว่าสแกน QR จากใบสมัครที่ถูกต้อง หรือสอบถามเจ้าหน้าที่ส่งเสริม</p>
          </div>
        )}
        {data && (
          <>
            <div className="mb-3 rounded-xl border border-neutral-200 bg-white p-3 text-center">
              <div className="text-xs text-neutral-500">ใบสมัคร {data.enroll_id} · {data.full_name}</div>
              <div className={`text-lg font-bold ${data.status === 'ไม่ผ่าน' || data.status === 'ยกเลิก' ? 'text-red-700' : 'text-emerald-700'}`}>สถานะ: {data.status}</div>
            </div>
            <EnrollShare card={data} />
          </>
        )}
      </main>
    </div>
  );
}
