import { Link } from 'react-router-dom';
import { KeyRound } from 'lucide-react';
import { useAsync } from '@/lib/useAsync';
import { usePermissions } from '@/lib/permissions';
import { getIntegrationExpiry, EXPIRY_WARN_DAYS, EXPIRY_DANGER_DAYS } from '@/lib/integrations';

// แถบเตือน Power Admin: รหัสลับการเชื่อมต่อ (SharePoint) ใกล้หมดอายุ ≤ 30 วัน / หมดแล้ว → ลิงก์ไปหน้าต่ออายุ
const NAME: Record<string, string> = { sharepoint: 'SharePoint (ไฟล์ใบสมัคร/ไฟล์แนบ)' };

export default function IntegrationExpiryBanner() {
  const { isPowerAdmin } = usePermissions();
  const { data } = useAsync(() => (isPowerAdmin ? getIntegrationExpiry() : Promise.resolve([])), [isPowerAdmin]);
  const soon = (data ?? []).filter((x) => x.days_left <= EXPIRY_WARN_DAYS);
  if (!isPowerAdmin || soon.length === 0) return null;
  return (
    <div className="space-y-px">
      {soon.map((x) => {
        const expired = x.days_left < 0;
        const danger = expired || x.days_left <= EXPIRY_DANGER_DAYS;
        const when = new Date(x.secret_expires_on + 'T00:00:00').toLocaleDateString('th-TH', { dateStyle: 'medium' });
        return (
          <div key={x.provider} className={`flex flex-wrap items-center justify-center gap-2 px-4 py-1.5 text-center text-xs ${danger ? 'bg-red-600 text-white' : 'bg-amber-100 text-amber-900'}`}>
            <KeyRound size={14} />
            <span>
              รหัสลับการเชื่อมต่อ {NAME[x.provider] ?? x.provider}{' '}
              {expired ? <b>หมดอายุแล้วเมื่อ {when}</b> : <>จะหมดอายุ <b>{when}</b> (อีก {x.days_left} วัน)</>}
            </span>
            <Link to="/settings?tab=integrations" className={`rounded-md px-2 py-0.5 font-bold underline-offset-2 hover:underline ${danger ? 'bg-white/20' : 'bg-white/60'}`}>ต่ออายุ →</Link>
          </div>
        );
      })}
    </div>
  );
}
