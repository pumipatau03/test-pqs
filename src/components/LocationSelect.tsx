import { useMemo } from 'react';
import { useAsync } from '@/lib/useAsync';
import { getLocations, getUsedProvinces } from '@/lib/queries';

const inp = 'rounded-lg border border-neutral-300 px-2 py-2 text-sm outline-none focus:border-emerald-500';

// จังหวัด/อำเภอ/ตำบล แบบ dropdown ผูกตาราง sys011.locations จริง (77 จังหวัดทั่วประเทศ) —
// จังหวัดที่มีข้อมูลเกษตรกร/แปลง/ลานอยู่แล้วเรียงขึ้นก่อน ไม่ตัดจังหวัดอื่นทิ้ง (กันเผื่อขยายพื้นที่ทีหลัง)
export default function LocationSelect({
  province, district, subdistrict, onChange, showSubdistrict = true, disabled = false, className = 'grid grid-cols-3 gap-2',
}: {
  province: string;
  district: string;
  subdistrict?: string;
  onChange: (patch: { province?: string; district?: string; subdistrict?: string }) => void;
  showSubdistrict?: boolean;
  disabled?: boolean;
  className?: string;
}) {
  const { data: locations } = useAsync(getLocations, []);
  const { data: used } = useAsync(getUsedProvinces, []);

  const provinces = useMemo(() => {
    const all = new Set<string>();
    (locations ?? []).forEach((l) => { if (l.province) all.add(l.province); });
    const usedSet = new Set(used ?? []);
    const top = [...usedSet].filter((p) => all.has(p)).sort();
    const rest = [...all].filter((p) => !usedSet.has(p)).sort();
    return { top, rest };
  }, [locations, used]);

  const districts = useMemo(() => {
    const set = new Set<string>();
    (locations ?? []).forEach((l) => { if (l.province === province && l.district) set.add(l.district); });
    return [...set].sort();
  }, [locations, province]);

  const subdistricts = useMemo(() => {
    const set = new Set<string>();
    (locations ?? []).forEach((l) => { if (l.province === province && l.district === district && l.subdistrict) set.add(l.subdistrict); });
    return [...set].sort();
  }, [locations, province, district]);

  // ค่าที่ auto-fill (จาก reverseGeocode) อาจไม่ตรง option เป๊ะ → ใส่เป็น option เพิ่ม จะได้แสดง ไม่หาย (แก้เองได้)
  const withValue = (opts: string[], v?: string) => (v && !opts.includes(v) ? [v, ...opts] : opts);
  const districtOpts = withValue(districts, district);
  const subOpts = withValue(subdistricts, subdistrict);
  // จังหวัดก็ต้องทำเหมือนกัน — เดิมทำแค่ อำเภอ/ตำบล พอ reverseGeocode คืนจังหวัดที่ไม่มีใน
  // ตัวเลือก (เช่น นครราชสีมา) <select> จะหา option ไม่เจอ แล้วตกไปโชว์ "— จังหวัด —"
  // ทั้งที่ค่าถูกเซ็ตไว้แล้ว → ดูเหมือน auto ไม่ทำงานเฉพาะช่องจังหวัด
  const provinceExtra = province && !provinces.top.includes(province) && !provinces.rest.includes(province) ? province : '';

  const lbl = 'mb-0.5 block text-xs text-neutral-500';
  return (
    <div className={className}>
      <div>
        <label className={lbl}>จังหวัด</label>
        <select
          value={province}
          disabled={disabled}
          onChange={(e) => onChange({ province: e.target.value, district: '', subdistrict: '' })}
          className={`${inp} w-full disabled:bg-neutral-100 disabled:text-neutral-400`}
        >
          <option value="">— จังหวัด —</option>
          {provinceExtra && <option value={provinceExtra}>{provinceExtra}</option>}
          {provinces.top.length > 0 && (
            <optgroup label="ใช้อยู่แล้ว">
              {provinces.top.map((p) => <option key={p} value={p}>{p}</option>)}
            </optgroup>
          )}
          <optgroup label="จังหวัดอื่น">
            {provinces.rest.map((p) => <option key={p} value={p}>{p}</option>)}
          </optgroup>
        </select>
      </div>

      <div>
        <label className={lbl}>อำเภอ</label>
        <select
          value={district}
          onChange={(e) => onChange({ district: e.target.value, subdistrict: '' })}
          disabled={disabled || !province}
          className={`${inp} w-full disabled:bg-neutral-100 disabled:text-neutral-400`}
        >
          <option value="">— อำเภอ —</option>
          {districtOpts.map((d) => <option key={d} value={d}>{d}</option>)}
        </select>
      </div>

      {showSubdistrict && (
        <div>
          <label className={lbl}>ตำบล</label>
          <select
            value={subdistrict ?? ''}
            onChange={(e) => onChange({ subdistrict: e.target.value })}
            disabled={disabled || !district}
            className={`${inp} w-full disabled:bg-neutral-100 disabled:text-neutral-400`}
          >
            <option value="">— ตำบล —</option>
            {subOpts.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </div>
      )}
    </div>
  );
}
