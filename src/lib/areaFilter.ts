// ตัวกรองรวม จังหวัด/อำเภอ/ตำบล บนแถบค้นหา (?gp= &gd= &gs=) — ใช้ร่วมกันทุกหน้า (คุณเบนส์ขอ 18 พ.ย. 2569)
// ข้อมูลจริงสะกดไม่ตรงกัน เช่น "อำเภอเมืองมุกดาหาร" / "เมืองมุกดาหาร" · "ตำบลคำป่าหลาย" / "คำป่าหลาย" / มีช่องว่างท้าย
// → ตัดคำนำหน้า + ช่องว่างก่อนเทียบ ให้รวมเป็นตัวเลือกเดียว (ไม่แก้ข้อมูลในฐาน)

export type AreaRow = { province?: string | null; district?: string | null; subdistrict?: string | null };

export function normDistrict(v: string | null | undefined): string {
  return (v ?? '').trim().replace(/^(อำเภอ|อ\.)\s*/, '').trim();
}

export function normSubdistrict(v: string | null | undefined): string {
  return (v ?? '').trim().replace(/^(ตำบล|ต\.)\s*/, '').trim();
}

export function normProvince(v: string | null | undefined): string {
  return (v ?? '').trim().replace(/^(จังหวัด|จ\.)\s*/, '').trim();
}

/** ผ่านตัวกรองไหม — ค่าว่าง = ไม่กรองระดับนั้น */
export function matchArea(row: AreaRow, gp: string, gd: string, gs: string): boolean {
  if (gp && normProvince(row.province) !== gp) return false;
  if (gd && normDistrict(row.district) !== gd) return false;
  if (gs && normSubdistrict(row.subdistrict) !== gs) return false;
  return true;
}
