import { useMemo, useState, type ReactNode } from 'react';
import { MapPin, ShieldCheck, ChevronLeft, Send } from 'lucide-react';
import PinMap from './PinMap';
import IdCardCapture from './IdCardCapture';
import { reverseGeocode } from '@/lib/geocode';
import {
  APPLICANT_TYPES, READINESS, IRRIGATION, WATER_SOURCES, PLANS, PROGRAM_NOTE,
  CERTIFY_TEXT, CONSENT_PROJECT_TEXT, CONSENT_MEDIA_TEXT, PRIVACY_NOTICE, HELPER_ATTEST_TEXT,
  EMPTY_FORM, thaiIdValid, watermarkLines, submitEnrollment, loadHelper, saveHelper,
  type EnrollForm, type MukLocation,
} from '@/lib/enroll';

// เรียงช่องตามแบบฟอร์มกระดาษ (หมู่ → ตำบล → อำเภอ → จังหวัด) · ช่องสั้นกว้างพอดีค่า ไม่ยืดเต็มแถว
const box = 'rounded-md border border-neutral-300 px-2 py-1.5 text-sm outline-none focus:border-emerald-500 disabled:bg-neutral-100';
const inp = `${box} w-full`;
const lbl = 'mb-0.5 block text-xs font-medium text-neutral-600';

const norm = (s: string) => String(s || '').replace(/^(จังหวัด|อำเภอ|ตำบล)\s*/, '').replace(/\s+/g, '');

function Section({ no, title, children }: { no: number; title: string; children: ReactNode }) {
  return (
    <section className="rounded-xl border border-neutral-200 bg-white p-3 shadow-sm sm:p-4">
      <h2 className="mb-2 flex items-center gap-2 text-sm font-bold text-neutral-900">
        <span className="grid h-5 w-5 place-items-center rounded-full bg-emerald-600 text-[11px] text-white">{no}</span>{title}
      </h2>
      <div className="space-y-2.5">{children}</div>
    </section>
  );
}

// ช่องกรอกพร้อมป้าย · กำหนดความกว้างผ่าน className (เช่น w-16 สำหรับ "หมู่")
function Field({ label, req, className = '', children }: { label: string; req?: boolean; className?: string; children: ReactNode }) {
  return (
    <label className={`block ${className}`}>
      <span className={lbl}>{label}{req && <span className="text-red-500"> *</span>}</span>
      {children}
    </label>
  );
}

// ป้ายด้านซ้าย + ตัวเลือกด้านขวา (มือถือ: ป้ายอยู่บน)
function Row({ label, req, children }: { label: string; req?: boolean; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1 sm:flex-row sm:items-start sm:gap-3">
      <div className="text-xs font-medium text-neutral-600 sm:w-28 sm:shrink-0 sm:pt-1.5">{label}{req && <span className="text-red-500"> *</span>}</div>
      <div className="flex flex-wrap items-center gap-1.5">{children}</div>
    </div>
  );
}

function Choice({ label, checked, onClick, type = 'radio' }: { label: ReactNode; checked: boolean; onClick: () => void; type?: 'radio' | 'checkbox' }) {
  return (
    <button type="button" onClick={onClick} role={type} aria-checked={checked}
      className={`flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-left text-sm transition ${checked ? 'border-emerald-500 bg-emerald-50 font-medium text-emerald-800' : 'border-neutral-300 bg-white text-neutral-700 hover:bg-neutral-50'}`}>
      <span className={`grid h-3.5 w-3.5 shrink-0 place-items-center border ${type === 'radio' ? 'rounded-full' : 'rounded'} ${checked ? 'border-emerald-600 bg-emerald-600' : 'border-neutral-400'}`}>
        {checked && <span className={`bg-white ${type === 'radio' ? 'h-1.5 w-1.5 rounded-full' : 'h-1.5 w-1.5 rounded-sm'}`} />}
      </span>
      {label}
    </button>
  );
}

function Check({ checked, onChange, children, required }: { checked: boolean; onChange: (v: boolean) => void; children: ReactNode; required?: boolean }) {
  return (
    <label className={`flex cursor-pointer items-start gap-2 rounded-lg border p-2.5 text-[13px] leading-relaxed ${checked ? 'border-emerald-400 bg-emerald-50' : 'border-neutral-200 bg-white'}`}>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="mt-0.5 h-4 w-4 shrink-0 accent-emerald-600" />
      <span className="text-neutral-700">{children}{required && <span className="ml-1 text-red-500">*</span>}</span>
    </label>
  );
}

// ตำบล → อำเภอ → จังหวัด ตามลำดับในแบบฟอร์มกระดาษ (จาก /api/enroll-status — คนไม่ล็อกอินก็ใช้ได้)
// เลือกตำบลก่อนได้ (เติมอำเภอให้เอง) หรือเลือกอำเภอก่อนเพื่อกรองรายชื่อตำบล
function SubDistrict({ locations, district, sub, onChange }: {
  locations: MukLocation[]; district: string; sub: string; onChange: (d: string, s: string) => void;
}) {
  const districts = useMemo(() => [...new Set(locations.map((l) => l.d))], [locations]);
  const subs = useMemo(() => locations.filter((l) => !district || l.d === district), [locations, district]);
  return (
    <>
      <Field label="ตำบล" req className="w-40">
        <select className={inp} value={sub ? `${district}|${sub}` : ''}
          onChange={(e) => { const [d = '', s = ''] = e.target.value.split('|'); onChange(d, s); }}>
          <option value="">— ตำบล —</option>
          {subs.map((l) => <option key={`${l.d}|${l.s}`} value={`${l.d}|${l.s}`}>{l.s}{district ? '' : ` (อ.${l.d})`}</option>)}
        </select>
      </Field>
      <Field label="อำเภอ" req className="w-36">
        <select className={inp} value={district}
          onChange={(e) => onChange(e.target.value, locations.some((l) => l.d === e.target.value && l.s === sub) ? sub : '')}>
          <option value="">— อำเภอ —</option>
          {districts.map((d) => <option key={d} value={d}>{d}</option>)}
        </select>
      </Field>
      <Field label="จังหวัด" className="w-24">
        <div className={`${box} bg-neutral-50 text-neutral-500`}>มุกดาหาร</div>
      </Field>
    </>
  );
}

// พิกัด X (ลองจิจูด) / Y (ละติจูด) แบบในกระดาษ — พิมพ์เองได้ (เช่นอ่านจาก GPS) หรือมาจากหมุดบนแผนที่
// remount ทุกครั้งที่พิกัดเปลี่ยน (key) → ช่องแสดงค่าล่าสุดเสมอ ไม่ต้อง sync state เอง
function CoordInputs({ lat, lng, onSet }: { lat: number | null; lng: number | null; onSet: (lat: number, lng: number) => void }) {
  const [x, setX] = useState(lng != null ? lng.toFixed(6) : '');
  const [y, setY] = useState(lat != null ? lat.toFixed(6) : '');
  function commit() {
    const lo = Number(x), la = Number(y);
    if (x && y && Number.isFinite(lo) && Number.isFinite(la) && la >= 5 && la <= 21 && lo >= 97 && lo <= 106) onSet(la, lo);
  }
  return (
    <div className="flex flex-wrap items-end gap-2">
      <Field label="X (ลองจิจูด)" className="w-32"><input className={inp} inputMode="decimal" value={x} onChange={(e) => setX(e.target.value)} onBlur={commit} placeholder="104.7xxxxx" /></Field>
      <Field label="Y (ละติจูด)" className="w-32"><input className={inp} inputMode="decimal" value={y} onChange={(e) => setY(e.target.value)} onBlur={commit} placeholder="16.5xxxxx" /></Field>
    </div>
  );
}

function validateEnroll(f: EnrollForm, photo: string | null, mode: 'public' | 'staff'): string[] {
  const e: string[] = [];
  if (mode === 'public') {
    if (!f.filler) e.push('ผู้กรอกใบสมัคร');
    if (f.filler === 'helper') {
      if (f.helper_name.trim().length < 3) e.push('ชื่อเจ้าหน้าที่ผู้กรอก');
      if (f.helper_org.trim().length < 2) e.push('หน่วยงานของเจ้าหน้าที่');
      if (!/^0\d{8,9}$/.test(f.helper_phone)) e.push('เบอร์โทรเจ้าหน้าที่');
    }
  }
  if (f.full_name.trim().length < 3) e.push('ชื่อ-นามสกุล');
  if (!thaiIdValid(f.id_card)) e.push('เลขบัตรประชาชน 13 หลัก');
  const age = Number(f.age);
  if (f.age && (!Number.isFinite(age) || age < 15 || age > 120)) e.push('อายุ');
  if (!/^0\d{8,9}$/.test(f.phone)) e.push('เบอร์โทรศัพท์');
  if (!f.addr_district || !f.addr_subdistrict) e.push('ที่อยู่ (ตำบล/อำเภอ)');
  if (!f.applicant_type) e.push('สถานะผู้สมัคร');
  if (!f.plot_district || !f.plot_subdistrict) e.push('ที่ตั้งแปลง (ตำบล/อำเภอ)');
  const area = Number(f.plot_area_rai);
  if (!(area > 0)) e.push('พื้นที่ปลูก (ไร่)');
  if (f.plot_lat == null || f.plot_lng == null) e.push('พิกัดแปลง (ปักหมุด/กรอก X Y)');
  if (f.farmer_registered == null) e.push('ทะเบียนเกษตรกร');
  if (!f.plot_readiness) e.push('ความพร้อมแปลงปลูก');
  const plan = PLANS.find((p) => p.type === f.plan_type);
  const rai = Number(f.request_rai);
  if (!plan) e.push('ประเภทโครงการ (แบบที่ 1/2)');
  else if (!(rai > 0) || rai > plan.maxRai) e.push(`จำนวนไร่ที่ขอรับ (ไม่เกิน ${plan.maxRai} ไร่)`);
  if (rai > 0 && area > 0 && rai > area) e.push('จำนวนไร่ที่ขอรับเกินพื้นที่ปลูก');
  if (!photo) e.push('รูปบัตรประชาชน');
  if (!f.certify) e.push('ติ๊กรับรองข้อมูล');
  if (!f.consent_project) e.push('ติ๊กยินยอมให้ใช้ข้อมูลเพื่อโครงการ');
  if (mode === 'public' && f.filler === 'helper' && !f.helper_attest) e.push('ติ๊กยืนยันของเจ้าหน้าที่ผู้กรอกแทน');
  return e;
}

export default function EnrollFormView({ mode, locations, accessToken, onDone, onCancel }: {
  mode: 'public' | 'staff';
  locations: MukLocation[];
  accessToken?: string;
  onDone: (enrollId: string, viewToken: string | null) => void;
  onCancel?: () => void;
}) {
  // เจ้าหน้าที่ภาคสนามเคยกรอกในเครื่องนี้ → เติมชื่อ/หน่วยงาน/เบอร์ให้ (ฟอร์มสาธารณะเท่านั้น)
  const [f, setF] = useState<EnrollForm>(() => (mode === 'public' ? { ...EMPTY_FORM, ...loadHelper() } : EMPTY_FORM));
  const [photo, setPhoto] = useState<string | null>(null);
  const [showHomeMap, setShowHomeMap] = useState(false);
  const [step, setStep] = useState<'form' | 'review'>('form');
  const [errs, setErrs] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [submitErr, setSubmitErr] = useState('');
  const lines = useMemo(() => watermarkLines(), []);
  const set = (patch: Partial<EnrollForm>) => setF((x) => ({ ...x, ...patch }));
  const allSubs = useMemo(() => locations.map((l) => `${l.s} (อ.${l.d})`), [locations]);

  // หมุด/พิกัด → เติมตำบล/อำเภอให้เมื่อช่องยังว่าง (ตรงกับรายชื่อจริงเท่านั้น · แก้เองได้)
  async function fillFromPin(lat: number, lng: number, kind: 'home' | 'plot') {
    try {
      const g = await reverseGeocode(lat, lng);
      const loc = locations.find((l) => norm(l.d) === norm(g.district) && norm(l.s) === norm(g.subdistrict))
        ?? locations.find((l) => norm(l.d) === norm(g.district));
      if (!loc) return;
      const sub = norm(loc.s) === norm(g.subdistrict) ? loc.s : '';
      setF((x) => kind === 'home'
        ? (x.addr_district ? x : { ...x, addr_district: loc.d, addr_subdistrict: sub })
        : (x.plot_district ? x : { ...x, plot_district: loc.d, plot_subdistrict: sub }));
    } catch { /* เติมไม่ได้ก็ให้เลือกเอง */ }
  }
  const setPlotPin = (la: number, ln: number) => { set({ plot_lat: la, plot_lng: ln }); fillFromPin(la, ln, 'plot'); };

  function toReview() {
    const e = validateEnroll(f, photo, mode);
    setErrs(e);
    if (e.length) { window.scrollTo({ top: 0, behavior: 'smooth' }); return; }
    setStep('review');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async function submit() {
    if (!photo) return;
    setBusy(true); setSubmitErr('');
    try {
      const r = await submitEnrollment(f, photo, lines.join(' · '), mode === 'staff' ? accessToken : undefined);
      if (mode === 'public') saveHelper(f);
      onDone(r.enroll_id, r.view_token ?? null);
    } catch (e) {
      setSubmitErr(e instanceof Error ? e.message : String(e));
    } finally { setBusy(false); }
  }

  const plan = PLANS.find((p) => p.type === f.plan_type);

  if (step === 'review') {
    const row = (k: string, v: ReactNode) => (
      <div className="flex gap-3 border-b border-neutral-100 py-1 text-sm last:border-0">
        <span className="w-28 shrink-0 text-neutral-500">{k}</span><span className="text-neutral-900">{v || '-'}</span>
      </div>
    );
    return (
      <div className="space-y-3">
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-2.5 text-sm text-amber-800">ตรวจสอบข้อมูลให้ถูกต้อง แล้วกด "ยืนยันการสมัคร"</div>
        <section className="rounded-xl border border-neutral-200 bg-white p-3 shadow-sm">
          {mode === 'public' && row('ผู้กรอก', f.filler === 'helper' ? `เจ้าหน้าที่กรอกแทน · ${f.helper_name} (${f.helper_org}) · ${f.helper_phone}` : 'เกษตรกรกรอกเอง')}
          {row('ชื่อ-นามสกุล', f.full_name)}
          {row('เลขบัตรประชาชน', f.id_card)}
          {row('อายุ / โทร', `${f.age || '-'} ปี · ${f.phone}`)}
          {row('ที่อยู่', `${f.addr_house_no ? 'บ้านเลขที่ ' + f.addr_house_no + ' ' : ''}${f.addr_moo ? 'หมู่ ' + f.addr_moo + ' ' : ''}ต.${f.addr_subdistrict} อ.${f.addr_district} จ.มุกดาหาร`)}
          {row('สถานะผู้สมัคร', f.applicant_type + (f.applicant_type === 'อกม.' && (f.volunteer_moo || f.volunteer_subdistrict) ? ` (หมู่ ${f.volunteer_moo || '-'} ต.${f.volunteer_subdistrict || '-'})` : ''))}
          {row('ที่ตั้งแปลง', `${f.plot_moo ? 'หมู่ ' + f.plot_moo + ' ' : ''}ต.${f.plot_subdistrict} อ.${f.plot_district} จ.มุกดาหาร · ${f.plot_area_rai} ไร่`)}
          {row('พิกัดแปลง', f.plot_lat != null ? `X ${f.plot_lng!.toFixed(6)} · Y ${f.plot_lat.toFixed(6)}` : '')}
          {row('ทะเบียนเกษตรกร', f.farmer_registered ? 'ขึ้นทะเบียนเกษตรกรผู้ปลูกมันสำปะหลังแล้ว' : 'ยังไม่ได้ขึ้นทะเบียน')}
          {row('ความพร้อมแปลง', f.plot_readiness)}
          {row('แหล่งน้ำ', [f.irrigation, ...f.water_sources].filter(Boolean).join(', '))}
          {row('ประเภทโครงการ', plan ? `${plan.label} · ขอรับ ${f.request_rai} ไร่` : '')}
          {row('ยินยอมใช้ในสื่อ', f.consent_media ? 'ยินยอม' : 'ไม่ยินยอม')}
        </section>
        {photo && <img src={photo} alt="รูปบัตรประชาชน" className="mx-auto max-h-64 rounded-xl border border-neutral-200" />}
        {submitErr && <div className="rounded-xl border border-red-200 bg-red-50 p-2.5 text-sm text-red-700">{submitErr}</div>}
        <div className="flex gap-2">
          <button type="button" disabled={busy} onClick={() => setStep('form')}
            className="inline-flex flex-1 items-center justify-center gap-1 rounded-xl border border-neutral-300 py-2.5 text-sm font-medium text-neutral-700 hover:bg-neutral-50 disabled:opacity-50">
            <ChevronLeft size={16} /> กลับไปแก้ไข
          </button>
          <button type="button" disabled={busy} onClick={submit}
            className="inline-flex flex-[2] items-center justify-center gap-1.5 rounded-xl bg-emerald-600 py-2.5 text-sm font-bold text-white hover:bg-emerald-500 disabled:opacity-50">
            <Send size={16} /> {busy ? 'กำลังส่ง…' : 'ยืนยันการสมัคร'}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {errs.length > 0 && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-2.5 text-sm text-red-700">
          <b>กรุณากรอกให้ครบ:</b> {errs.join(' · ')}
        </div>
      )}

      {mode === 'public' && (
        <section className="rounded-xl border border-neutral-200 bg-white p-3 shadow-sm sm:p-4">
          <Row label="ผู้กรอกใบสมัคร" req>
            <Choice label="เกษตรกรกรอกเอง" checked={f.filler === 'self'} onClick={() => set({ filler: 'self' })} />
            <Choice label="เจ้าหน้าที่กรอกแทนเกษตรกร" checked={f.filler === 'helper'} onClick={() => set({ filler: 'helper' })} />
          </Row>
          {f.filler === 'helper' && (
            <div className="mt-2 space-y-1.5">
              <div className="flex flex-wrap gap-2">
                <Field label="ชื่อ-นามสกุลเจ้าหน้าที่" req className="min-w-[12rem] flex-1"><input className={inp} value={f.helper_name} onChange={(e) => set({ helper_name: e.target.value })} /></Field>
                <Field label="หน่วยงาน/สังกัด" req className="w-48"><input className={inp} value={f.helper_org} onChange={(e) => set({ helper_org: e.target.value })} placeholder="สนง.เกษตรอำเภอ / อกม." /></Field>
                <Field label="เบอร์โทร" req className="w-32"><input className={inp} inputMode="tel" maxLength={10} value={f.helper_phone} onChange={(e) => set({ helper_phone: e.target.value.replace(/\D/g, '').slice(0, 10) })} /></Field>
              </div>
              <p className="text-xs text-neutral-500">ข้อมูลด้านล่างเป็นของ<b>เกษตรกร</b> · ระบบจำชื่อเจ้าหน้าที่ไว้ในเครื่องนี้ ใบถัดไปไม่ต้องพิมพ์ซ้ำ</p>
            </div>
          )}
        </section>
      )}

      <Section no={1} title="ข้อมูลเกษตรกร">
        <div className="flex flex-wrap gap-2">
          <Field label="ชื่อ-นามสกุล" req className="min-w-[12rem] flex-1">
            <input className={inp} value={f.full_name} onChange={(e) => set({ full_name: e.target.value })} autoComplete="name" />
          </Field>
          <Field label="เลขบัตรประชาชน" req className="w-40">
            <input className={inp} inputMode="numeric" maxLength={13} value={f.id_card}
              onChange={(e) => set({ id_card: e.target.value.replace(/\D/g, '').slice(0, 13) })} />
          </Field>
          <Field label="อายุ (ปี)" className="w-16">
            <input className={inp} inputMode="numeric" maxLength={3} value={f.age} onChange={(e) => set({ age: e.target.value.replace(/\D/g, '') })} />
          </Field>
          <Field label="โทรศัพท์" req className="w-32">
            <input className={inp} inputMode="tel" maxLength={10} value={f.phone} onChange={(e) => set({ phone: e.target.value.replace(/\D/g, '').slice(0, 10) })} autoComplete="tel" />
          </Field>
        </div>
        {f.id_card.length === 13 && !thaiIdValid(f.id_card) && <p className="-mt-1 text-xs text-red-600">เลขบัตรไม่ถูกต้อง ตรวจสอบอีกครั้ง</p>}

        <div>
          <p className="mb-1 text-xs font-semibold text-neutral-700">ที่อยู่ตามทะเบียนบ้าน</p>
          <div className="flex flex-wrap gap-2">
            <Field label="บ้านเลขที่" className="w-24"><input className={inp} value={f.addr_house_no} onChange={(e) => set({ addr_house_no: e.target.value })} /></Field>
            <Field label="หมู่" className="w-14"><input className={inp} inputMode="numeric" value={f.addr_moo} onChange={(e) => set({ addr_moo: e.target.value })} /></Field>
            <SubDistrict locations={locations} district={f.addr_district} sub={f.addr_subdistrict} onChange={(d, s) => set({ addr_district: d, addr_subdistrict: s })} />
          </div>
          <button type="button" onClick={() => setShowHomeMap((v) => !v)} className="mt-1.5 inline-flex items-center gap-1 text-xs font-medium text-emerald-700 hover:underline">
            <MapPin size={13} /> {showHomeMap ? 'ซ่อนแผนที่' : 'ไม่ทราบที่อยู่? ปักหมุดบ้านบนแผนที่แทน'}
          </button>
          {showHomeMap && (
            <div className="mt-1.5">
              <PinMap lat={f.home_lat} lng={f.home_lng} height="h-48"
                onPick={(la, ln) => { set({ home_lat: la, home_lng: ln }); fillFromPin(la, ln, 'home'); }} />
            </div>
          )}
        </div>

        <Row label="สถานะผู้สมัคร" req>
          {APPLICANT_TYPES.map((t) => <Choice key={t} label={t} checked={f.applicant_type === t} onClick={() => set({ applicant_type: t })} />)}
        </Row>
        {f.applicant_type === 'อกม.' && (
          <div className="flex flex-wrap gap-2 sm:pl-[7.75rem]">
            <Field label="อกม. หมู่" className="w-16"><input className={inp} inputMode="numeric" value={f.volunteer_moo} onChange={(e) => set({ volunteer_moo: e.target.value })} /></Field>
            <Field label="ตำบล" className="w-52">
              <select className={inp} value={f.volunteer_subdistrict} onChange={(e) => set({ volunteer_subdistrict: e.target.value })}>
                <option value="">— ตำบล —</option>
                {allSubs.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            </Field>
          </div>
        )}
      </Section>

      <Section no={2} title="ข้อมูลแปลงปลูก">
        <div className="flex flex-wrap gap-2">
          <Field label="หมู่" className="w-14"><input className={inp} inputMode="numeric" value={f.plot_moo} onChange={(e) => set({ plot_moo: e.target.value })} /></Field>
          <SubDistrict locations={locations} district={f.plot_district} sub={f.plot_subdistrict} onChange={(d, s) => set({ plot_district: d, plot_subdistrict: s })} />
          <Field label="พื้นที่ปลูก (ไร่)" req className="w-24">
            <input className={inp} inputMode="decimal" value={f.plot_area_rai} onChange={(e) => set({ plot_area_rai: e.target.value.replace(/[^\d.]/g, '') })} />
          </Field>
        </div>
        <div>
          <p className="mb-1 text-xs font-medium text-neutral-600">พิกัดแปลง (GPS) — แตะแผนที่/ลากหมุดที่แปลง หรือกรอก X Y <span className="text-red-500">*</span></p>
          <PinMap lat={f.plot_lat} lng={f.plot_lng} height="h-52" onPick={setPlotPin} />
          <div className="mt-1.5">
            <CoordInputs key={`${f.plot_lat},${f.plot_lng}`} lat={f.plot_lat} lng={f.plot_lng} onSet={setPlotPin} />
          </div>
        </div>
      </Section>

      <Section no={3} title="การประเมินความพร้อมแปลงและการบริหารจัดการ">
        <Row label="ทะเบียนเกษตรกร" req>
          <Choice label="ขึ้นทะเบียนเกษตรกรผู้ปลูกมันสำปะหลัง" checked={f.farmer_registered === true} onClick={() => set({ farmer_registered: true })} />
          <Choice label="ยังไม่ได้ขึ้นทะเบียน" checked={f.farmer_registered === false} onClick={() => set({ farmer_registered: false })} />
        </Row>
        <Row label="ความพร้อมแปลงปลูก" req>
          {READINESS.map((r) => <Choice key={r} label={r} checked={f.plot_readiness === r} onClick={() => set({ plot_readiness: r })} />)}
        </Row>
        <Row label="แหล่งน้ำ">
          {IRRIGATION.map((r) => <Choice key={r} label={r} checked={f.irrigation === r} onClick={() => set({ irrigation: f.irrigation === r ? '' : r })} />)}
          {WATER_SOURCES.map((w) => (
            <Choice key={w} type="checkbox" label={w} checked={f.water_sources.includes(w)}
              onClick={() => set({ water_sources: f.water_sources.includes(w) ? f.water_sources.filter((x) => x !== w) : [...f.water_sources, w] })} />
          ))}
        </Row>
      </Section>

      <Section no={4} title="ประเภทและเงื่อนไขโครงการ">
        <div className="space-y-1.5">
          {PLANS.map((p) => {
            const on = f.plan_type === p.type;
            return (
              <div key={p.type} className={`rounded-lg border px-2.5 py-2 text-sm ${on ? 'border-emerald-500 bg-emerald-50' : 'border-neutral-300 bg-white'}`}>
                <button type="button" onClick={() => set({ plan_type: p.type, request_rai: Number(f.request_rai) > p.maxRai ? '' : f.request_rai })}
                  className="flex w-full items-start gap-2 text-left">
                  <span className={`mt-1 grid h-3.5 w-3.5 shrink-0 place-items-center rounded-full border ${on ? 'border-emerald-600 bg-emerald-600' : 'border-neutral-400'}`}>
                    {on && <span className="h-1.5 w-1.5 rounded-full bg-white" />}
                  </span>
                  <span>
                    <b className="font-semibold text-neutral-900">{p.label}</b> <span className="text-neutral-500">(ไม่เกิน {p.maxRai} ไร่/ราย)</span>
                    <span className="block text-xs text-neutral-600">เงื่อนไข: {p.cond}</span>
                  </span>
                </button>
                {on && (
                  <div className="mt-1.5 flex items-center gap-2 pl-[1.375rem] text-sm">
                    <span className="text-neutral-700">ขอรับจำนวน <span className="text-red-500">*</span></span>
                    <input className={`${box} w-20`} inputMode="decimal" value={f.request_rai} onChange={(e) => set({ request_rai: e.target.value.replace(/[^\d.]/g, '') })} />
                    <span className="text-neutral-700">ไร่</span>
                  </div>
                )}
              </div>
            );
          })}
        </div>
        <p className="rounded-md bg-neutral-50 p-2 text-xs leading-relaxed text-neutral-600">หมายเหตุ: {PROGRAM_NOTE}</p>
      </Section>

      <Section no={5} title="ยืนยันตัวตนและความยินยอม">
        <div>
          <span className={lbl}>รูปบัตรประชาชน (แทนการลงลายมือชื่อ) <span className="text-red-500">*</span></span>
          <IdCardCapture lines={lines} value={photo} onChange={setPhoto} />
        </div>
        <details className="rounded-lg border border-neutral-200 bg-neutral-50 p-2.5 text-xs text-neutral-600" open={mode === 'public'}>
          <summary className="flex cursor-pointer items-center gap-1 font-semibold text-neutral-700"><ShieldCheck size={14} className="text-emerald-600" /> การคุ้มครองข้อมูลส่วนบุคคล (PDPA)</summary>
          <ul className="mt-1.5 list-disc space-y-0.5 pl-5">{PRIVACY_NOTICE.map((t) => <li key={t}>{t}</li>)}</ul>
        </details>
        <Check checked={f.certify} onChange={(v) => set({ certify: v })} required>{CERTIFY_TEXT}</Check>
        <Check checked={f.consent_project} onChange={(v) => set({ consent_project: v })} required>{CONSENT_PROJECT_TEXT}</Check>
        <Check checked={f.consent_media} onChange={(v) => set({ consent_media: v })}>{CONSENT_MEDIA_TEXT}</Check>
        {mode === 'public' && f.filler === 'helper' && (
          <Check checked={f.helper_attest} onChange={(v) => set({ helper_attest: v })} required>{HELPER_ATTEST_TEXT}</Check>
        )}
      </Section>

      <div className="flex gap-2">
        {onCancel && (
          <button type="button" onClick={onCancel} className="flex-1 rounded-xl border border-neutral-300 py-2.5 text-sm font-medium text-neutral-700 hover:bg-neutral-50">ยกเลิก</button>
        )}
        <button type="button" onClick={toReview} className="flex-[2] rounded-xl bg-emerald-600 py-2.5 text-sm font-bold text-white hover:bg-emerald-500">
          ตรวจสอบข้อมูลก่อนส่ง
        </button>
      </div>
    </div>
  );
}
