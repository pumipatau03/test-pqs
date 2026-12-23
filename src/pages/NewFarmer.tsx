import { useState, type FormEvent } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { ChevronLeft } from 'lucide-react';
import { createFarmer } from '@/lib/queries';
import { usePermissions } from '@/lib/permissions';
import LocationSelect from '@/components/LocationSelect';

function Field({ name, label, required = false, placeholder = '', type = 'text' }: {
  name: string; label: string; required?: boolean; placeholder?: string; type?: string;
}) {
  return (
    <label className="block">
      <span className="text-sm font-medium text-neutral-600">
        {label}
        {required && <span className="text-red-500"> *</span>}
      </span>
      <input
        name={name}
        type={type}
        required={required}
        placeholder={placeholder}
        className="mt-1 w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm outline-none focus:border-emerald-500"
      />
    </label>
  );
}

function Section({ label }: { label: string }) {
  return <div className="pt-1 text-xs font-semibold text-neutral-400">{label}</div>;
}

export default function NewFarmer() {
  const nav = useNavigate();
  const { canWrite, loading } = usePermissions();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [loc, setLoc] = useState({ province: '', district: '', subdistrict: '' });

  if (loading) return <main className="p-6 text-neutral-400">กำลังโหลด…</main>;
  if (!canWrite()) return <Navigate to="/farmers" replace />;

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setErr('');
    const fd = new FormData(e.currentTarget);
    const input = Object.fromEntries([...fd.entries()].map(([k, v]) => [k, String(v)]));
    Object.assign(input, loc);
    try {
      await createFarmer(input);
      nav('/farmers');
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : String(e2));
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto max-w-lg p-6">
      <Link to="/farmers" className="inline-flex items-center gap-1 text-sm text-emerald-700 hover:underline"><ChevronLeft size={15} /> รายชื่อเกษตรกร</Link>
      <h1 className="mb-4 mt-3 text-2xl font-bold">เพิ่มเกษตรกร</h1>

      <form onSubmit={onSubmit} className="space-y-4 rounded-2xl border border-neutral-200 bg-white p-6">
        <Field name="full_name" label="ชื่อ-นามสกุล" required placeholder="นาย…" />
        <div className="grid grid-cols-2 gap-4">
          <Field name="nickname" label="เล่นชื่อ" />
          <Field name="farmer_type" label="ประเภท" placeholder="เช่น เกษตรกรขนาดใหญ่" />
        </div>

        <Section label="ติดต่อ" />
        <div className="grid grid-cols-2 gap-4">
          <Field name="phone" label="เบอร์หลัก (10 หลัก)" placeholder="08x-xxx-xxxx" />
          <Field name="phone2" label="เบอร์สำรอง" placeholder="08x-xxx-xxxx" />
        </div>
        <div className="grid grid-cols-2 gap-4">
          <Field name="email" label="อีเมล" />
          <Field name="line_id" label="LINE ID" />
        </div>

        <Section label="ข้อมูลส่วนตัว" />
        <Field name="id_card" label="เลขบัตรประชาชน" />
        <div className="grid grid-cols-2 gap-4">
          <Field name="birth_date" label="วันเกิด" type="date" />
          <label className="block">
            <span className="text-sm font-medium text-neutral-600">เพศ</span>
            <select name="gender" defaultValue="" className="mt-1 w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm outline-none focus:border-emerald-500">
              <option value="">— ไม่ระบุ —</option>
              <option value="ชาย">ชาย</option>
              <option value="หญิง">หญิง</option>
              <option value="อื่นๆ">อื่นๆ</option>
            </select>
          </label>
        </div>

        <Section label="ที่อยู่" />
        <LocationSelect
          province={loc.province}
          district={loc.district}
          subdistrict={loc.subdistrict}
          onChange={(patch) => setLoc({ ...loc, ...patch })}
          className="grid grid-cols-1 gap-4 sm:grid-cols-3"
        />
        <Field name="address_full" label="ที่อยู่เต็ม" />
        <Field name="address_note" label="หมายเหตุที่อยู่" />

        <Section label="บัญชีธนาคาร" />
        <div className="grid grid-cols-2 gap-4">
          <Field name="bank" label="ธนาคาร" />
          <Field name="bank_account" label="เลขบัญชี" />
        </div>

        {err && <p className="text-sm text-red-600">{err}</p>}
        <button
          type="submit"
          disabled={busy}
          className="w-full rounded-lg bg-emerald-600 py-2.5 font-medium text-white hover:bg-emerald-700 disabled:opacity-60"
        >
          {busy ? 'กำลังบันทึก…' : 'บันทึก'}
        </button>
      </form>
    </main>
  );
}
