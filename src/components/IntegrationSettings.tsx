import { useState, type ReactNode } from 'react';
import { KeyRound, PlugZap, Save, ExternalLink, ShieldCheck, CalendarClock, BookOpen, FolderTree, CircleCheck, CircleX, TriangleAlert } from 'lucide-react';
import { toast } from '@/lib/ui';
import { useAsync } from '@/lib/useAsync';
import {
  getIntegrationSettings, saveIntegrationSettings, setIntegrationSecret, testIntegration, daysLeft,
  getIntegrationTargets, saveIntegrationTarget,
  EXPIRY_WARN_DAYS, EXPIRY_DANGER_DAYS, type IntegrationSettings as Row, type IntegrationTarget,
} from '@/lib/integrations';

// การเชื่อมต่อ SharePoint ใช้ร่วมหลายแอป:
//   การเชื่อมต่อกลาง (Tenant / Client ID / รหัสลับ / ไซต์) ชุดเดียว → ที่วางไฟล์ของแต่ละแอป (ไลบรารี + โฟลเดอร์ราก)
const inp = 'w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm outline-none focus:border-emerald-500 font-mono';
const lbl = 'mb-1 block text-xs font-medium text-neutral-600';
const ENTRA_APPS = 'https://entra.microsoft.com/#view/Microsoft_AAD_RegisteredApps/ApplicationsListBlade';
const GRAPH_EXPLORER = 'https://developer.microsoft.com/en-us/graph/graph-explorer';
const SITE_URL = 'https://pqstarch.sharepoint.com/sites/PQSApps';
const GRAPH_SITE_ID = 'pqstarch.sharepoint.com,2b998c5a-c898-4743-84c0-a86ceed75793,d407f90a-f46a-4127-a1e0-1e28f1e797b9';
const secretLabel = () => `PQS-Apps-${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, '0')}`;

function Badge({ days }: { days: number | null }) {
  if (days == null) return <span className="rounded-full bg-neutral-100 px-2 py-0.5 text-xs text-neutral-500">ยังไม่ได้ตั้ง</span>;
  if (days < 0) return <span className="rounded-full bg-red-600 px-2 py-0.5 text-xs font-bold text-white">หมดอายุแล้ว {-days} วัน</span>;
  if (days <= EXPIRY_DANGER_DAYS) return <span className="rounded-full bg-red-100 px-2 py-0.5 text-xs font-bold text-red-700">เหลือ {days} วัน</span>;
  if (days <= EXPIRY_WARN_DAYS) return <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-bold text-amber-800">เหลือ {days} วัน</span>;
  return <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-bold text-emerald-800">เหลือ {days} วัน</span>;
}

function Step({ n, children }: { n: number; children: ReactNode }) {
  return (
    <li className="flex gap-2.5">
      <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-emerald-600 text-[11px] font-bold text-white">{n}</span>
      <div className="min-w-0 text-sm text-neutral-700">{children}</div>
    </li>
  );
}
const A = ({ href, children }: { href: string; children: ReactNode }) => (
  <a href={href} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 break-all font-medium text-emerald-700 hover:underline">{children} <ExternalLink size={12} /></a>
);
const Code = ({ children }: { children: ReactNode }) => (
  <code className="block overflow-x-auto whitespace-pre-wrap break-all rounded-lg bg-neutral-900 px-3 py-2 text-[12px] text-emerald-200">{children}</code>
);

// ---------- ที่วางไฟล์ของแต่ละแอป ----------
function TargetRow({ t, onSaved }: { t: IntegrationTarget; onSaved: () => void }) {
  const [f, setF] = useState({ library: t.library, root_folder: t.root_folder, used_for: t.used_for ?? '' });
  const [busy, setBusy] = useState(false);
  const dirty = f.library !== t.library || f.root_folder !== t.root_folder || f.used_for !== (t.used_for ?? '');
  async function save() {
    setBusy(true);
    try { await saveIntegrationTarget(t.app_code, f); toast(`บันทึกที่วางไฟล์ของ ${t.app_name} แล้ว`, 'success'); onSaved(); }
    catch (e) { toast(e instanceof Error ? e.message : String(e), 'error'); }
    finally { setBusy(false); }
  }
  const root = f.root_folder.split('/').filter(Boolean).join(' › ');
  return (
    <div className="rounded-xl border border-neutral-200 p-3">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <span className="font-semibold text-neutral-900">{t.app_name}</span>
        <code className="rounded bg-neutral-100 px-1.5 text-[11px] text-neutral-500">{t.app_code}</code>
        {t.reads_central
          ? <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-bold text-emerald-800">อ่านค่าจากหน้านี้ — ต่ออายุที่นี่ที่เดียว</span>
          : <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-800">ยังอ่านค่าของตัวเอง — ต่ออายุแล้วต้องอัปเดตที่แอปนั้นด้วย</span>}
      </div>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_1fr_2fr]">
        <div><label className={lbl}>ไลบรารี</label><input className={inp} value={f.library} onChange={(e) => setF({ ...f, library: e.target.value })} /></div>
        <div><label className={lbl}>โฟลเดอร์ราก</label><input className={inp} value={f.root_folder} onChange={(e) => setF({ ...f, root_folder: e.target.value })} /></div>
        <div><label className={lbl}>ใช้เก็บอะไร</label><input className={`${inp} font-sans`} value={f.used_for} onChange={(e) => setF({ ...f, used_for: e.target.value })} /></div>
      </div>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs text-neutral-500">ไฟล์จะอยู่ที่: <b>PQS Apps › {f.library}{root ? ` › ${root}` : ''} › …โฟลเดอร์ย่อยตามงานของแอป</b></span>
        {dirty && <button onClick={save} disabled={busy} className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white disabled:opacity-50"><Save size={13} /> {busy ? 'กำลังบันทึก…' : 'บันทึก'}</button>}
      </div>
    </div>
  );
}

function TargetsSection() {
  const [rv, setRv] = useState(0);
  const { data, loading, error } = useAsync(getIntegrationTargets, [rv]);
  return (
    <section className="rounded-2xl border border-neutral-200 bg-white p-4">
      <h3 className="mb-1 flex items-center gap-2 font-bold text-neutral-900"><FolderTree size={18} className="text-emerald-600" /> ที่วางไฟล์ของแต่ละแอป</h3>
      <p className="mb-3 text-xs text-neutral-500">ทุกแอปใช้การเชื่อมต่อกลางชุดเดียวกัน แต่วางไฟล์แยกไลบรารีตามแอป แล้วแตกโฟลเดอร์ย่อยตามงานของแอปนั้น · แอปใหม่: สร้างไลบรารีในไซต์ <A href={SITE_URL}>PQS Apps</A> แล้วเพิ่มแถวในตารางนี้ (ไม่ต้องสร้างแอป Entra/รหัสลับใหม่)</p>
      {loading && <p className="text-sm text-neutral-400">กำลังโหลด…</p>}
      {error && <p className="text-sm text-red-600">{error}</p>}
      <div className="space-y-2">{(data ?? []).map((t) => <TargetRow key={`${t.app_code}-${rv}`} t={t} onSaved={() => setRv((x) => x + 1)} />)}</div>
    </section>
  );
}

// ---------- การเชื่อมต่อกลาง ----------
function SharePointCard({ row, onSaved }: { row: Row; onSaved: () => void }) {
  const [f, setF] = useState({ tenant_id: row.tenant_id ?? '', client_id: row.client_id ?? '', site: row.site ?? '', notes: row.notes ?? '' });
  const [secret, setSecret] = useState('');
  const [expires, setExpires] = useState('');
  const [busy, setBusy] = useState('');
  const [test, setTest] = useState<{ ok: boolean; message: string } | null>(null);
  const days = daysLeft(row.secret_expires_on);
  const set = (p: Partial<typeof f>) => setF((x) => ({ ...x, ...p }));

  async function saveFields() {
    setBusy('fields');
    // library/folder_path ของตารางกลางเลิกใช้แล้ว (ย้ายไป "ที่วางไฟล์ของแต่ละแอป") — ส่งค่าเดิมกลับไป
    try { await saveIntegrationSettings(row.provider, { ...f, library: row.library, folder_path: row.folder_path }); toast('บันทึกการเชื่อมต่อกลางแล้ว', 'success'); onSaved(); }
    catch (e) { toast(e instanceof Error ? e.message : String(e), 'error'); }
    finally { setBusy(''); }
  }
  async function saveSecret() {
    if (!secret.trim() || !expires) { toast('ใส่รหัสลับ (Value) และวันหมดอายุให้ครบ', 'error'); return; }
    // พลาดบ่อย: คัดลอกช่อง Secret ID (GUID) มาแทน Value (ยาว ~40 ตัว มี ~)
    if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(secret.trim())) {
      toast('ค่านี้คือ "Secret ID" ไม่ใช่รหัสลับ — ให้คัดลอกช่อง "Value" (ยาว ~40 ตัว มีเครื่องหมาย ~)', 'error');
      return;
    }
    setBusy('secret');
    try {
      await setIntegrationSecret(row.provider, secret.trim(), expires);
      setSecret(''); setExpires('');
      toast('บันทึกรหัสลับแล้ว (เข้ารหัสเก็บ · ดูย้อนหลังไม่ได้)', 'success');
      onSaved();
    } catch (e) { toast(e instanceof Error ? e.message : String(e), 'error'); }
    finally { setBusy(''); }
  }
  async function runTest() {
    setBusy('test'); setTest(null);
    try { setTest(await testIntegration()); }
    catch (e) { setTest({ ok: false, message: e instanceof Error ? e.message : String(e) }); }
    finally { setBusy(''); }
  }

  const clientIdForCmd = f.client_id || '<Client ID>';
  return (
    <div className="space-y-4">
      <section className="rounded-2xl border border-neutral-200 bg-white p-4">
        <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
          <h3 className="flex items-center gap-2 font-bold text-neutral-900"><PlugZap size={18} className="text-emerald-600" /> การเชื่อมต่อกลาง SharePoint — ไซต์ PQS Apps</h3>
          <A href={SITE_URL}>เปิดไซต์</A>
        </div>
        <p className="mb-3 text-xs text-neutral-500">ใช้ร่วมทุกแอปที่เก็บไฟล์ใน SharePoint · แอป Entra: PQS-SharePoint-Files (Graph Application: Sites.Selected · write เฉพาะไซต์นี้)</p>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div><label className={lbl}>Tenant ID</label><input className={inp} value={f.tenant_id} onChange={(e) => set({ tenant_id: e.target.value })} /></div>
          <div><label className={lbl}>Client ID (Application ID ของแอป PQS-SharePoint-Files)</label><input className={inp} placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx" value={f.client_id} onChange={(e) => set({ client_id: e.target.value })} /></div>
          <div className="sm:col-span-2"><label className={lbl}>ไซต์ (รูปแบบ Graph)</label><input className={inp} value={f.site} onChange={(e) => set({ site: e.target.value })} /></div>
          <div className="sm:col-span-2"><label className={lbl}>หมายเหตุ</label><input className={`${inp} font-sans`} value={f.notes} onChange={(e) => set({ notes: e.target.value })} /></div>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button onClick={saveFields} disabled={!!busy} className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-sm font-bold text-white hover:bg-emerald-500 disabled:opacity-50"><Save size={15} /> {busy === 'fields' ? 'กำลังบันทึก…' : 'บันทึกค่า'}</button>
          {row.updated_at && <span className="text-xs text-neutral-400">แก้ล่าสุด {new Date(row.updated_at).toLocaleString('th-TH')} {row.updated_by ? `โดย ${row.updated_by}` : ''}</span>}
        </div>
      </section>

      <section className="rounded-2xl border border-neutral-200 bg-white p-4">
        <h3 className="mb-2 flex items-center gap-2 font-bold text-neutral-900"><KeyRound size={18} className="text-emerald-600" /> รหัสลับ (Client secret) — ใช้ร่วมทุกแอป</h3>
        <div className="mb-3 flex flex-wrap items-center gap-2 rounded-xl bg-neutral-50 p-3 text-sm">
          {row.has_secret ? <span className="font-mono text-neutral-700">••••••••{row.secret_hint}</span> : <span className="text-neutral-500">ยังไม่ได้ตั้งรหัสลับ</span>}
          <span className="inline-flex items-center gap-1 text-neutral-600"><CalendarClock size={14} /> หมดอายุ {row.secret_expires_on ? new Date(row.secret_expires_on + 'T00:00:00').toLocaleDateString('th-TH', { dateStyle: 'long' }) : '-'}</span>
          <Badge days={days} />
          {row.secret_updated_at && <span className="text-xs text-neutral-400">ตั้งเมื่อ {new Date(row.secret_updated_at).toLocaleString('th-TH')} {row.secret_updated_by ? `โดย ${row.secret_updated_by}` : ''}</span>}
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-[2fr_1fr]">
          <div>
            <label className={lbl}>{row.has_secret ? 'เปลี่ยนรหัสลับ — วางค่า "Value" ของ secret ใหม่' : 'วางค่า "Value" ของ client secret'}</label>
            <input type="password" autoComplete="new-password" className={inp} value={secret} onChange={(e) => setSecret(e.target.value)} />
          </div>
          <div>
            <label className={lbl}>วันหมดอายุ (ช่อง Expires ใน Entra)</label>
            <input type="date" className={`${inp} font-sans`} value={expires} onChange={(e) => setExpires(e.target.value)} />
          </div>
        </div>
        <p className="mt-2 flex items-center gap-1 text-xs text-neutral-500"><ShieldCheck size={13} className="text-emerald-600" /> เก็บแบบเข้ารหัส (Supabase Vault) · บันทึกแล้วดูย้อนหลังไม่ได้ เห็นแค่ 4 ตัวท้าย · ใช้ได้เฉพาะฝั่งเซิร์ฟเวอร์</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <button onClick={saveSecret} disabled={!!busy} className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-sm font-bold text-white hover:bg-emerald-500 disabled:opacity-50"><KeyRound size={15} /> {busy === 'secret' ? 'กำลังบันทึก…' : 'บันทึกรหัสลับ'}</button>
          <button onClick={runTest} disabled={!!busy} className="inline-flex items-center gap-1.5 rounded-xl border border-neutral-300 px-4 py-2 text-sm font-medium hover:bg-neutral-50 disabled:opacity-50"><PlugZap size={15} /> {busy === 'test' ? 'กำลังทดสอบ…' : 'ทดสอบการเชื่อมต่อ'}</button>
        </div>
        {test && <div className={`mt-3 rounded-xl p-3 text-sm ${test.ok ? 'bg-emerald-50 text-emerald-800' : 'bg-red-50 text-red-700'}`}><span className="inline-flex items-start gap-1.5">{test.ok ? <CircleCheck size={16} className="mt-0.5 shrink-0" /> : <CircleX size={16} className="mt-0.5 shrink-0" />}<span>{test.message}</span></span></div>}
      </section>

      <TargetsSection />

      <section className="rounded-2xl border border-amber-200 bg-amber-50/40 p-4">
        <h3 className="mb-3 flex items-center gap-2 font-bold text-neutral-900"><BookOpen size={18} className="text-amber-600" /> ขั้นตอนต่ออายุรหัสลับ (ทำก่อนหมดอายุ — ระบบเตือนล่วงหน้า {EXPIRY_WARN_DAYS} วัน)</h3>
        <ol className="space-y-2.5">
          <Step n={1}>เปิด <A href={ENTRA_APPS}>Entra → App registrations</A> → แท็บ <b>All applications</b> (แท็บ Owned อาจว่าง) → ค้นหา <code>PQS-SharePoint</code> → กด <b>PQS-SharePoint-Files</b></Step>
          <Step n={2}>เมนู <b>Certificates &amp; secrets</b> → แท็บ <b>Client secrets</b> → <b>+ New client secret</b></Step>
          <Step n={3}>Description: <code>{secretLabel()}</code> (ชื่อกลาง — ใช้ร่วมทุกแอป) · Expires: <b>730 days (24 months)</b> → <b>Add</b></Step>
          <Step n={4}>คัดลอกช่อง <b>Value</b> ทันที — ยาว ~40 ตัว มีเครื่องหมาย <code>~</code> (<TriangleAlert size={13} className="inline -mt-0.5 text-amber-600" /> ไม่ใช่ช่อง Secret ID ที่เป็นรูปแบบ xxxxxxxx-xxxx-… · Value เห็นได้ครั้งเดียว ออกจากหน้าแล้วต้องสร้างใหม่) และจดวันที่ช่อง <b>Expires</b></Step>
          <Step n={5}>กลับมาหน้านี้ → วาง Value + ใส่วันหมดอายุ → <b>บันทึกรหัสลับ</b> → <b>ทดสอบการเชื่อมต่อ</b> ต้องขึ้น <CircleCheck size={13} className="inline -mt-0.5 text-emerald-600" /></Step>
          <Step n={6}>แอปในตาราง "ที่วางไฟล์" ที่ขึ้นสีส้ม (ยังอ่านค่าของตัวเอง) → อัปเดต secret ที่แอปนั้นด้วย</Step>
          <Step n={7}>ทุกแอปใช้ได้แล้ว → กลับไป Entra ลบ secret ตัวเก่า (ตัวที่ Expires เก่ากว่า)</Step>
        </ol>
      </section>

      <details className="rounded-2xl border border-neutral-200 bg-white p-4">
        <summary className="cursor-pointer font-bold text-neutral-900">ตั้งค่าครั้งแรก / สร้างแอปใหม่ (ทำครั้งเดียว)</summary>
        <ol className="mt-3 space-y-2.5">
          <Step n={1}>เปิด <A href={ENTRA_APPS}>Entra → App registrations</A> → <b>New registration</b> → Name <code>PQS-SharePoint-Files</code> · Single tenant → <b>Register</b> → คัดลอก <b>Application (client) ID</b> มาใส่ช่อง Client ID ด้านบน</Step>
          <Step n={2}><b>API permissions</b> → Add a permission → Microsoft Graph → <b>Application permissions</b> → <code>Sites.Selected</code> → Add → <b>Grant admin consent</b></Step>
          <Step n={3}>
            ให้แอปเขียนได้เฉพาะไซต์ PQS Apps: เปิด <A href={GRAPH_EXPLORER}>Graph Explorer</A> → Sign in (บัญชีแอดมิน) → แท็บ Modify permissions → Consent <code>Sites.FullControl.All</code> → ตั้ง <b>POST</b> · v1.0 แล้ววาง
            <div className="mt-1.5 space-y-1.5">
              <Code>{`https://graph.microsoft.com/v1.0/sites/${GRAPH_SITE_ID}/permissions`}</Code>
              <Code>{`{"roles":["write"],"grantedToIdentities":[{"application":{"id":"${clientIdForCmd}","displayName":"PQS-SharePoint-Files"}}]}`}</Code>
            </div>
            → <b>Run query</b> ต้องขึ้น <b>Created - 201</b>
          </Step>
          <Step n={4}>สร้าง client secret ตาม "ขั้นตอนต่ออายุรหัสลับ" ข้อ 2–5</Step>
        </ol>
      </details>
    </div>
  );
}

export default function IntegrationSettings() {
  const [rv, setRv] = useState(0);
  const { data, loading, error } = useAsync(getIntegrationSettings, [rv]);
  if (loading) return <div className="py-10 text-center text-neutral-400">กำลังโหลด…</div>;
  if (error) return <div className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</div>;
  const sp = (data ?? []).find((r) => r.provider === 'sharepoint');
  if (!sp) return <div className="text-sm text-neutral-500">ยังไม่มีการเชื่อมต่อ</div>;
  return <SharePointCard key={rv} row={sp} onSaved={() => setRv((x) => x + 1)} />;
}
