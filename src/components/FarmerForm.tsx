import { useState } from 'react';
import { updateFarmer, type Farmer } from '@/lib/queries';
import LocationSelect from './LocationSelect';
import { ModalHeader } from '@/lib/ui';

const F = ({ label, value, onChange, required = false, type = 'text' }: { label: string; value: string; onChange: (v: string) => void; required?: boolean; type?: string }) => (
  <label className="block">
    <span className="text-sm text-neutral-500">{label}{required && <span className="text-red-500"> *</span>}</span>
    <input type={type} value={value} onChange={(e) => onChange(e.target.value)}
      className="mt-1 w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm outline-none focus:border-emerald-500" />
  </label>
);

const Section = ({ label }: { label: string }) => (
  <div className="pt-1 text-xs font-semibold text-neutral-400">{label}</div>
);

export default function FarmerForm({ farmer, onClose, onSaved }: { farmer: Farmer; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState({
    full_name: farmer.full_name ?? '', nickname: farmer.nickname ?? '',
    phone: farmer.phone ?? '', phone2: farmer.phone2 ?? '',
    id_card: farmer.id_card ?? '', birth_date: farmer.birth_date ?? '', gender: farmer.gender ?? '',
    farmer_type: farmer.farmer_type ?? '', email: farmer.email ?? '', line_id: farmer.line_id ?? '',
    subdistrict: farmer.subdistrict ?? '', district: farmer.district ?? '', province: farmer.province ?? '',
    address_full: farmer.address_full ?? '', address_note: farmer.address_note ?? '',
    bank: farmer.bank ?? '', bank_account: farmer.bank_account ?? '',
  });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const set = (k: keyof typeof f) => (v: string) => setF({ ...f, [k]: v });

  async function save() {
    if (!f.full_name.trim()) { setErr('กรอกชื่อ'); return; }
    setBusy(true); setErr('');
    try {
      await updateFarmer(farmer.farmer_id, f);
      onSaved(); onClose();
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); setBusy(false); }
  }

  return (
    <div className="fixed inset-0 z-[1400] grid place-items-center bg-black/40 p-4">
      <div className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-2xl bg-white p-5" onClick={(e) => e.stopPropagation()}>
        <ModalHeader title={'แก้ไขเกษตรกร'} onClose={onClose} className="text-neutral-900" gap="mb-3" />
        <div className="space-y-3">
          <F label="ชื่อ-นามสกุล" required value={f.full_name} onChange={set('full_name')} />
          <div className="grid grid-cols-2 gap-3">
            <F label="เล่นชื่อ" value={f.nickname} onChange={set('nickname')} />
            <F label="ประเภท" value={f.farmer_type} onChange={set('farmer_type')} />
          </div>

          <Section label="ติดต่อ" />
          <div className="grid grid-cols-2 gap-3">
            <F label="เบอร์หลัก" value={f.phone} onChange={set('phone')} />
            <F label="เบอร์สำรอง" value={f.phone2} onChange={set('phone2')} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <F label="อีเมล" value={f.email} onChange={set('email')} />
            <F label="LINE ID" value={f.line_id} onChange={set('line_id')} />
          </div>

          <Section label="ข้อมูลส่วนตัว" />
          <F label="เลขบัตรประชาชน" value={f.id_card} onChange={set('id_card')} />
          <div className="grid grid-cols-2 gap-3">
            <F label="วันเกิด" type="date" value={f.birth_date} onChange={set('birth_date')} />
            <label className="block">
              <span className="text-sm text-neutral-500">เพศ</span>
              <select value={f.gender} onChange={(e) => set('gender')(e.target.value)}
                className="mt-1 w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm outline-none focus:border-emerald-500">
                <option value="">— ไม่ระบุ —</option>
                <option value="ชาย">ชาย</option>
                <option value="หญิง">หญิง</option>
                <option value="อื่นๆ">อื่นๆ</option>
              </select>
            </label>
          </div>

          <Section label="ที่อยู่" />
          <LocationSelect
            province={f.province}
            district={f.district}
            subdistrict={f.subdistrict}
            onChange={(patch) => setF({ ...f, ...patch })}
          />
          <F label="ที่อยู่เต็ม" value={f.address_full} onChange={set('address_full')} />
          <F label="หมายเหตุที่อยู่" value={f.address_note} onChange={set('address_note')} />

          <Section label="บัญชีธนาคาร" />
          <div className="grid grid-cols-2 gap-3">
            <F label="ธนาคาร" value={f.bank} onChange={set('bank')} />
            <F label="เลขบัญชี" value={f.bank_account} onChange={set('bank_account')} />
          </div>

          {err && <p className="text-sm text-red-600">{err}</p>}
        </div>
        <div className="mt-4 flex gap-2">
          <button onClick={onClose} className="flex-1 rounded-lg border py-2 text-sm">ยกเลิก</button>
          <button onClick={save} disabled={busy} className="flex-1 rounded-lg bg-emerald-600 py-2 text-sm font-medium text-white disabled:opacity-60">
            {busy ? 'บันทึก…' : 'บันทึก'}
          </button>
        </div>
      </div>
    </div>
  );
}
