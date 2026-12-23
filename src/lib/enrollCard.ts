// รูป/PDF ใบสมัคร "มันดีไม่มีด่าง" สำหรับส่งให้เกษตรกร (LINE ฯลฯ) — สร้างในเครื่องทั้งหมด ไม่ผ่าน server
// ชาวบ้านดูรูปง่ายกว่าไฟล์ → รูป PNG เป็นหลัก · PDF = รูปเดียวกันวางบน A4 (หน้าตาตรงกันเป๊ะ ไม่ต้องจัดฟอนต์ใน PDF)
// มี QR ลิงก์ /enroll/v/<view_token> สแกนดูใบสมัครออนไลน์ได้ (สถานะ/ผลประเมินล่าสุด)
// ปิดบังเลขบัตร/เบอร์โทรบางส่วน + ไม่ใส่บ้านเลขที่ เท่ากับหน้า /api/enroll-view — รูปถูกส่งต่อได้
import QRCode from 'qrcode';
import { PLANS, PROGRAM_TITLE, FORM_TITLE, PARTNERS, PROGRAM_NOTE, type Enrollment } from './enroll';

export type EnrollCard = {
  enroll_id: string; created_at: string; status: string; source: string;
  helper_name: string | null; helper_org: string | null;
  full_name: string; id_card_masked: string; age: number | null; phone_masked: string;
  addr_moo: string | null; addr_subdistrict: string | null; addr_district: string | null;
  applicant_type: string | null; volunteer_moo: string | null; volunteer_subdistrict: string | null;
  plot_moo: string | null; plot_subdistrict: string | null; plot_district: string | null; plot_area_rai: number | null;
  plot_lat: number | null; plot_lng: number | null;
  farmer_registered: boolean | null; plot_readiness: string | null; irrigation: string | null; water_sources: string[] | null;
  plan_type: number | null; request_rai: number | null;
  certify: boolean; consent_project: boolean; consent_media: boolean;
  eval_plan_type: number | null; eval_rai: number | null; eval_stems: number | null; eval_fail_reason: string | null;
  view_token: string;
};

export const maskId = (s: string | null | undefined) => (/^\d{13}$/.test(s || '') ? `x-xxxx-xxxxx-${s!.slice(10, 12)}-${s![12]}` : '');
export const maskPhone = (s: string | null | undefined) => (s && s.length >= 9 ? `${s.slice(0, 2)}x-xxx-${s.slice(-4)}` : '');

// แถวเต็มในแอป (เจ้าหน้าที่) → ข้อมูลบนรูป (ปิดบังแบบเดียวกับฝั่ง server)
export function cardFromRow(r: Enrollment): EnrollCard {
  const { id_card, phone, ...rest } = r;
  return { ...rest, id_card_masked: maskId(id_card), phone_masked: maskPhone(phone) };
}

export const enrollViewUrl = (token: string) => `${window.location.origin}/enroll/v/${token}`;

export async function getEnrollCard(token: string): Promise<EnrollCard> {
  const res = await fetch(`/api/enroll-view?t=${encodeURIComponent(token)}`);
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((j as { error?: string }).error || `ระบบตอบ ${res.status}`);
  return j as EnrollCard;
}

// ---------- วาดรูป ----------
const W = 1080, PAD = 56, FONT = 'CardSarabun';
const C = { ink: '#171717', sub: '#525252', mute: '#8a8a8a', line: '#e5e5e5', green: '#047857', greenBg: '#ecfdf5', red: '#b91c1c' };

let fontsReady: Promise<void> | null = null;
function loadFonts(): Promise<void> {
  fontsReady ??= (async () => {
    const [{ SARABUN_REGULAR_BASE64 }, { SARABUN_BOLD_BASE64 }] = await Promise.all([
      import('@/assets/fonts/sarabunRegular'), import('@/assets/fonts/sarabunBold'),
    ]);
    const faces = [
      new FontFace(FONT, `url(data:font/ttf;base64,${SARABUN_REGULAR_BASE64})`, { weight: '400' }),
      new FontFace(FONT, `url(data:font/ttf;base64,${SARABUN_BOLD_BASE64})`, { weight: '700' }),
    ];
    await Promise.all(faces.map(async (f) => { await f.load(); document.fonts.add(f); }));
  })();
  return fontsReady;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((ok, bad) => { const i = new Image(); i.onload = () => ok(i); i.onerror = bad; i.src = src; });
}

// ตัดบรรทัดภาษาไทย: แยกคำด้วย Intl.Segmenter (ไทยไม่มีเว้นวรรคระหว่างคำ) · ไม่มีก็ตัดทีละตัวอักษร
function wrap(ctx: CanvasRenderingContext2D, text: string, maxW: number): string[] {
  const Seg = (Intl as unknown as { Segmenter?: new (l: string, o: object) => { segment: (s: string) => Iterable<{ segment: string }> } }).Segmenter;
  const parts = Seg ? [...new Seg('th', { granularity: 'word' }).segment(text)].map((s) => s.segment) : [...text];
  const out: string[] = [];
  let cur = '';
  for (const p of parts) {
    // ")" "," "." ฯลฯ ห้ามขึ้นต้นบรรทัดใหม่ — ติดท้ายบรรทัดเดิมแม้ล้นนิดหน่อย
    if (ctx.measureText(cur + p).width <= maxW || !cur || /^[)\]}.,:;!?ๆฯ]+$/.test(p.trim())) { cur += p; continue; }
    out.push(cur.trimEnd()); cur = p.trimStart();
  }
  if (cur) out.push(cur);
  return out;
}

const fmtDate = (s: string) => new Date(s).toLocaleString('th-TH', { dateStyle: 'medium', timeStyle: 'short' });
const yes = (b: boolean | null | undefined) => (b ? '☑' : '☐');

export async function renderEnrollCard(c: EnrollCard, url: string): Promise<HTMLCanvasElement> {
  await loadFonts();
  const [doae, logo, qr] = await Promise.all([
    loadImage('/logo-doae.png').catch(() => null),
    loadImage('/icon-192.png').catch(() => null),
    QRCode.toDataURL(url, { width: 520, margin: 1 }).then(loadImage),
  ]);

  const cv = document.createElement('canvas');
  cv.width = W; cv.height = 3200; // วาดยาวไว้ก่อน แล้วค่อยตัดตามความสูงจริง
  const ctx = cv.getContext('2d')!;
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, cv.height);
  ctx.textBaseline = 'top';
  const font = (px: number, bold = false) => { ctx.font = `${bold ? 700 : 400} ${px}px ${FONT}`; };
  let y = PAD;

  // หัว: โลโก้ กรมส่งเสริมการเกษตร (DOAE) + PQS กลางหน้า แล้วชื่อแบบฟอร์ม/โครงการ/ความร่วมมือ — แบบเดียวกับฟอร์มกระดาษ
  const LH = 92;
  const dw = doae ? Math.round(doae.width * LH / doae.height) : 0;
  const lw = dw + (doae && logo ? 20 : 0) + (logo ? LH : 0);
  let lx = (W - lw) / 2;
  if (doae) { ctx.drawImage(doae, lx, y, dw, LH); lx += dw + 20; }
  if (logo) ctx.drawImage(logo, lx, y, LH, LH);
  y += LH + 18;
  ctx.textAlign = 'center';
  ctx.fillStyle = C.ink; font(30, true);
  for (const l of wrap(ctx, FORM_TITLE, W - PAD * 2)) { ctx.fillText(l, W / 2, y); y += 40; }
  ctx.fillStyle = C.green; font(34, true); ctx.fillText(PROGRAM_TITLE, W / 2, y); y += 46;
  ctx.fillStyle = C.sub; font(20);
  for (const l of wrap(ctx, `(${PARTNERS})`, W - PAD * 2)) { ctx.fillText(l, W / 2, y); y += 28; }
  ctx.textAlign = 'left';
  y += 12;
  ctx.fillStyle = C.ink; ctx.fillRect(PAD, y, W - PAD * 2, 3); y += 22;

  // แถบเลขที่ใบสมัคร + สถานะ
  ctx.fillStyle = C.greenBg; ctx.beginPath(); ctx.roundRect(PAD, y, W - PAD * 2, 104, 16); ctx.fill();
  ctx.fillStyle = C.sub; font(20); ctx.fillText('เลขที่ใบสมัคร', PAD + 24, y + 14);
  ctx.fillStyle = C.green; font(44, true); ctx.fillText(c.enroll_id, PAD + 24, y + 40);
  ctx.textAlign = 'right';
  ctx.fillStyle = C.sub; font(20); ctx.fillText(`ส่งเมื่อ ${fmtDate(c.created_at)}`, W - PAD - 24, y + 18);
  ctx.fillStyle = c.status === 'ไม่ผ่าน' || c.status === 'ยกเลิก' ? C.red : C.green; font(30, true);
  ctx.fillText(`สถานะ: ${c.status}`, W - PAD - 24, y + 52);
  ctx.textAlign = 'left';
  y += 124;

  const KW = 250; // ความกว้างป้ายด้านซ้าย
  const head = (t: string) => { y += 6; ctx.fillStyle = C.green; font(26, true); ctx.fillText(t, PAD, y); y += 40; };
  const row = (k: string, v: string) => {
    ctx.fillStyle = C.mute; font(22); ctx.fillText(k, PAD + 8, y + 2);
    ctx.fillStyle = C.ink; font(24);
    const lines = wrap(ctx, v || '-', W - PAD * 2 - KW - 8);
    lines.forEach((l, i) => ctx.fillText(l, PAD + KW, y + i * 34));
    y += Math.max(1, lines.length) * 34 + 6;
  };
  const rule = () => { ctx.fillStyle = C.line; ctx.fillRect(PAD, y + 4, W - PAD * 2, 2); y += 18; };
  const loc = (moo: string | null, s: string | null, d: string | null) =>
    `${moo ? `หมู่ ${moo} ` : ''}ต.${s || '-'} อ.${d || '-'} จ.มุกดาหาร`;

  head('1. ข้อมูลเกษตรกร');
  row('ชื่อ-นามสกุล', c.full_name);
  row('เลขบัตรประชาชน', c.id_card_masked);
  row('อายุ / โทรศัพท์', `${c.age ?? '-'} ปี · ${c.phone_masked || '-'}`);
  row('ที่อยู่', loc(c.addr_moo, c.addr_subdistrict, c.addr_district));
  row('สถานะผู้สมัคร', `${c.applicant_type ?? '-'}${c.applicant_type === 'อกม.' && (c.volunteer_moo || c.volunteer_subdistrict) ? ` (หมู่ ${c.volunteer_moo || '-'} ต.${c.volunteer_subdistrict || '-'})` : ''}`);
  rule();
  head('2. ข้อมูลแปลงปลูก');
  row('ที่ตั้งแปลง', loc(c.plot_moo, c.plot_subdistrict, c.plot_district));
  row('พื้นที่ปลูก', `${c.plot_area_rai ?? '-'} ไร่`);
  row('พิกัด (GPS)', c.plot_lat != null && c.plot_lng != null ? `X ${Number(c.plot_lng).toFixed(6)}  Y ${Number(c.plot_lat).toFixed(6)}` : '-');
  rule();
  head('3. ความพร้อมแปลงและการบริหารจัดการ');
  row('ทะเบียนเกษตรกร', c.farmer_registered ? 'ขึ้นทะเบียนเกษตรกรผู้ปลูกมันสำปะหลังแล้ว' : 'ยังไม่ได้ขึ้นทะเบียน');
  row('ความพร้อมแปลง', c.plot_readiness ?? '-');
  row('แหล่งน้ำ', [c.irrigation, ...(c.water_sources ?? [])].filter(Boolean).join(', ') || '-');
  rule();
  head('4. ประเภทและเงื่อนไขโครงการ');
  const plan = PLANS.find((p) => p.type === c.plan_type);
  row('ประเภท', plan ? `${plan.label} · ขอรับ ${c.request_rai ?? '-'} ไร่` : '-');
  if (plan) row('เงื่อนไข', plan.cond);
  rule();
  head('5. การยืนยันและความยินยอม');
  row('ยืนยันตัวตน', 'ถ่ายรูปบัตรประชาชน (ฝังลายน้ำ) แทนการลงลายมือชื่อ');
  row('ความยินยอม', `${yes(c.certify)} รับรองข้อมูล   ${yes(c.consent_project)} ใช้ข้อมูลเพื่อโครงการ   ${yes(c.consent_media)} ใช้ในสื่อ`);
  row('ผู้กรอก', c.helper_name ? `${c.source} · ${c.helper_name}${c.helper_org ? ` (${c.helper_org})` : ''}` : c.source);
  if (c.status === 'ผ่าน' || c.status === 'ไม่ผ่าน') {
    rule();
    head('6. ผลการประเมิน');
    const ep = PLANS.find((p) => p.type === c.eval_plan_type);
    row('ผล', c.status === 'ผ่าน'
      ? `ผ่าน${ep ? ` · แบบที่ ${ep.type}` : ''}${c.eval_rai != null ? ` · ${c.eval_rai} ไร่` : ''}${c.eval_stems != null ? ` · ต้นพันธุ์ ${Number(c.eval_stems).toLocaleString()} ลำ` : ''}`
      : `ไม่ผ่าน${c.eval_fail_reason ? ` (${c.eval_fail_reason})` : ''}`);
  }

  // QR + หมายเหตุ
  y += 18;
  const qs = 230;
  ctx.fillStyle = '#fafafa'; ctx.beginPath(); ctx.roundRect(PAD, y, W - PAD * 2, qs + 40, 16); ctx.fill();
  ctx.drawImage(qr, W - PAD - qs - 20, y + 20, qs, qs);
  let qy = y + 28;
  const qw = W - PAD * 2 - qs - 64;
  ctx.fillStyle = C.ink; font(28, true); ctx.fillText('สแกนเพื่อดูใบสมัครนี้ออนไลน์', PAD + 24, qy); qy += 44;
  ctx.fillStyle = C.sub; font(20);
  for (const l of wrap(ctx, 'ดูสถานะและผลการประเมินล่าสุดได้ตลอด · เลขบัตรและเบอร์โทรถูกปิดบังบางส่วนเพื่อความปลอดภัยของข้อมูล', qw)) { ctx.fillText(l, PAD + 24, qy); qy += 30; }
  ctx.fillStyle = C.mute; font(17);
  for (const l of wrap(ctx, url, qw)) { ctx.fillText(l, PAD + 24, qy); qy += 24; }
  y += qs + 40 + 22;

  ctx.fillStyle = C.mute; font(18);
  for (const l of wrap(ctx, `หมายเหตุ: ${PROGRAM_NOTE}`, W - PAD * 2)) { ctx.fillText(l, PAD, y); y += 26; }
  y += 6;
  font(16); ctx.fillText(`ออกจากระบบ PQS Farmer Info · ${fmtDate(new Date().toISOString())}`, PAD, y); y += 24;

  // ตัดตามความสูงจริง
  const out = document.createElement('canvas');
  out.width = W; out.height = y + PAD;
  const o = out.getContext('2d')!;
  o.fillStyle = '#fff'; o.fillRect(0, 0, W, out.height);
  o.drawImage(cv, 0, 0);
  return out;
}

export const cardPng = (cv: HTMLCanvasElement) =>
  new Promise<Blob>((ok, bad) => cv.toBlob((b) => (b ? ok(b) : bad(new Error('สร้างรูปไม่สำเร็จ'))), 'image/png'));

export async function cardPdf(cv: HTMLCanvasElement): Promise<Blob> {
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const pw = 210, ph = 297, m = 8;
  const ratio = cv.height / cv.width;
  let w = pw - m * 2, h = w * ratio;
  if (h > ph - m * 2) { h = ph - m * 2; w = h / ratio; }
  doc.addImage(cv.toDataURL('image/jpeg', 0.92), 'JPEG', (pw - w) / 2, m, w, h);
  return doc.output('blob');
}

// มือถือ: เปิดหน้าแชร์ของเครื่อง (LINE/Messenger/บันทึกรูป) · ทำไม่ได้ (เช่นคอมพิวเตอร์) = ดาวน์โหลดไฟล์แทน
export async function shareOrDownload(blob: Blob, filename: string, title: string): Promise<'shared' | 'downloaded' | 'cancelled'> {
  const file = new File([blob], filename, { type: blob.type });
  const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
  if (nav.share && nav.canShare?.({ files: [file] })) {
    try { await nav.share({ files: [file], title }); return 'shared'; }
    catch (e) { if ((e as DOMException)?.name === 'AbortError') return 'cancelled'; }
  }
  downloadBlob(blob, filename);
  return 'downloaded';
}

export function downloadBlob(blob: Blob, filename: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
