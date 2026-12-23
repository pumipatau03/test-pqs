// export ข้อมูลจริงที่กรอง/ค้นหาอยู่ในหน้านั้น → ไฟล์ Excel (ฝั่ง client ทั้งหมด ไม่ผ่าน server)
// โหลด xlsx แบบ dynamic import (เหมือน exportPdf) — ตัด ~141KB gzip ออกจาก chunk ของหน้า Yards/Farmers/Slips
export async function exportExcel(filename: string, sheetName: string, rows: Record<string, unknown>[]) {
  const XLSX = await import('xlsx');
  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, sheetName);
  XLSX.writeFile(wb, filename);
}

// หลายชีตในไฟล์เดียว (เช่น ใบชั่ง + รายการรหัสผู้ขาย→เกษตรกร + คำอธิบาย)
export async function exportExcelSheets(filename: string, sheets: { name: string; rows: Record<string, unknown>[] }[]) {
  const XLSX = await import('xlsx');
  const wb = XLSX.utils.book_new();
  for (const sh of sheets) XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(sh.rows), sh.name.slice(0, 31));
  XLSX.writeFile(wb, filename);
}
