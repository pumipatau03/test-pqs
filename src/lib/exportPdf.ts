// export ข้อมูลจริงที่กรอง/ค้นหาอยู่ในหน้านั้น → ไฟล์ PDF (ฝั่ง client ทั้งหมด ไม่ผ่าน server)
// โหลด jsPDF + ฟอนต์ไทย (Sarabun) แบบ dynamic import กันไม่ให้ main bundle บวม (ฟอนต์ base64 ~240KB)
export async function exportPdf(filename: string, title: string, rows: Record<string, unknown>[]) {
  const [{ jsPDF }, { autoTable }, { SARABUN_REGULAR_BASE64 }, { SARABUN_BOLD_BASE64 }] = await Promise.all([
    import('jspdf'),
    import('jspdf-autotable'),
    import('@/assets/fonts/sarabunRegular'),
    import('@/assets/fonts/sarabunBold'),
  ]);

  const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });
  doc.addFileToVFS('Sarabun-Regular.ttf', SARABUN_REGULAR_BASE64);
  doc.addFont('Sarabun-Regular.ttf', 'Sarabun', 'normal');
  doc.addFileToVFS('Sarabun-Bold.ttf', SARABUN_BOLD_BASE64);
  doc.addFont('Sarabun-Bold.ttf', 'Sarabun', 'bold');
  doc.setFont('Sarabun', 'normal');

  doc.setFontSize(14);
  doc.text(title, 30, 28);
  doc.setFontSize(9);
  doc.setTextColor(120);
  doc.text(`ออกรายงานเมื่อ ${new Date().toLocaleString('th-TH')} · ${rows.length.toLocaleString()} รายการ`, 30, 42);

  const head = rows.length > 0 ? [Object.keys(rows[0])] : [[]];
  const body = rows.map((r) => Object.values(r).map((v) => (v == null || v === '' ? '-' : String(v))));

  autoTable(doc, {
    head,
    body,
    startY: 54,
    margin: { left: 30, right: 30 },
    styles: { font: 'Sarabun', fontSize: 8, cellPadding: 4 },
    headStyles: { font: 'Sarabun', fontStyle: 'bold', fillColor: [5, 150, 105], textColor: 255 },
    alternateRowStyles: { fillColor: [246, 247, 246] },
  });

  doc.save(filename);
}
