import { useState } from 'react';
import { CheckCircle2, Clock } from 'lucide-react';
import Logo from '@/components/Logo';
import EnrollFormView from '@/components/enroll/EnrollFormView';
import { EnrollShareByToken } from '@/components/enroll/EnrollShare';
import { useAsync } from '@/lib/useAsync';
import { getEnrollStatus, PROGRAM_TITLE, FORM_TITLE, PARTNERS } from '@/lib/enroll';

// หน้าใบสมัครสาธารณะ (/enroll) — เกษตรกรเปิดจากลิงก์/QR ได้เลย ไม่ต้องล็อกอิน
export default function EnrollPublic() {
  const status = useAsync(getEnrollStatus, []);
  const [doneId, setDoneId] = useState('');
  const [doneToken, setDoneToken] = useState<string | null>(null);
  const [round, setRound] = useState(0);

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

      <main className="mx-auto max-w-2xl px-4 py-4 pb-16">
        <p className="mb-4 text-center text-xs italic text-neutral-500">({PARTNERS})</p>

        {status.loading && <div className="py-20 text-center text-neutral-400">กำลังโหลด…</div>}

        {status.error && (
          <div className="rounded-2xl border border-red-200 bg-white p-6 text-center">
            <p className="font-semibold text-red-700">เชื่อมต่อระบบไม่สำเร็จ</p>
            <p className="mt-1 text-sm text-neutral-500">กรุณาตรวจสอบอินเทอร์เน็ต แล้วลองเปิดใหม่อีกครั้ง</p>
          </div>
        )}

        {status.data && !status.data.open && (
          <div className="rounded-2xl border border-amber-200 bg-white p-6 text-center">
            <Clock className="mx-auto mb-2 text-amber-500" size={36} />
            <p className="text-lg font-bold text-neutral-900">ยังไม่เปิดรับสมัคร</p>
            <p className="mt-1 text-sm text-neutral-500">{status.data.reason}</p>
          </div>
        )}

        {status.data?.open && doneId && (
          <div className="rounded-2xl border border-emerald-200 bg-white p-6 text-center shadow-sm">
            <CheckCircle2 className="mx-auto mb-2 text-emerald-600" size={44} />
            <p className="text-lg font-bold text-neutral-900">ส่งใบสมัครเรียบร้อยแล้ว</p>
            <p className="mt-3 text-sm text-neutral-500">เลขที่ใบสมัคร</p>
            <p className="text-3xl font-extrabold tracking-wider text-emerald-700">{doneId}</p>
            <p className="mt-3 text-sm text-neutral-600">เจ้าหน้าที่จะติดต่อกลับเพื่อนัดประเมินแปลง · กด "แชร์รูป" ส่งใบสมัครให้เกษตรกรเก็บไว้ (สแกน QR บนรูปดูสถานะได้)</p>
            {doneToken && <div className="mt-4 text-left"><EnrollShareByToken token={doneToken} /></div>}
            <button onClick={() => { setDoneId(''); setDoneToken(null); setRound((r) => r + 1); window.scrollTo({ top: 0 }); }}
              className="mt-5 rounded-xl border border-neutral-300 px-5 py-2.5 text-sm font-medium text-neutral-700 hover:bg-neutral-50">
              สมัครให้เกษตรกรคนอื่น
            </button>
          </div>
        )}

        {status.data?.open && !doneId && (
          <EnrollFormView key={round} mode="public" locations={status.data.locations} onDone={(id, t) => { setDoneId(id); setDoneToken(t); window.scrollTo({ top: 0 }); }} />
        )}
      </main>
    </div>
  );
}
