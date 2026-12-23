// ป้ายบนแผนที่ (คุณตั้มอนุมัติ 20 พ.ย. 2569 · แบบตาม artifact HmAzu84NTDTLkdW8q7sNR7)
//   นาฬิกา + เลข = กี่วันนับจากครั้งล่าสุด (พื้นเข้ม · เกิน 90 วัน = พื้นแดง)
//   วงกลม + เลข (น้ำเงิน) = จำนวนครั้งเดือนนี้ · ดาว + เลข (ส้มทอง) = จำนวนครั้งปีนี้ (ตั้งแต่ 1 ม.ค.)
//   ไม่มีข้อมูลเลย = ไม่มีป้าย · ไม่เปลี่ยนสีแปลง/สีหมุดลาน · แคปซูลเล็กติดมุมบนขวาของแปลง / ข้างหมุดลาน
//   ซูมออกไกล = ซ่อนเอง · ชี้ = ข้อความเต็ม (title) · แตะป้าย = เปิดแปลง/ลานเหมือนแตะตัวมันเอง
import { useEffect, useState } from 'react';
import L from 'leaflet';
import { useMap, useMapEvents } from 'react-leaflet';

export const PLOT_BADGE_MIN_ZOOM = 14;
export const YARD_BADGE_MIN_ZOOM = 11;
export const LATE_DAYS = 90;

export type PlotBadgeInfo = { last: string | null; month: number; year: number; tip: string; card?: string };
export type YardBadgeInfo = { last: string | null; month: number | null; year: number | null; tip: string; card?: string };


const CLOCK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>';
const DOT = '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="7" fill="currentColor"/></svg>';
const STAR = '<svg viewBox="0 0 24 24"><path fill="currentColor" d="M12 2.5l2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.4l-5.9 3.1 1.2-6.5L2.5 9.4l6.6-.9z"/></svg>';

function ensureStyle() {
  if (typeof document === 'undefined' || document.getElementById('map-badge-css')) return;
  const st = document.createElement('style');
  st.id = 'map-badge-css';
  st.textContent =
    '.mb-wrap{position:absolute;display:flex;flex-direction:column;gap:2px;pointer-events:auto;cursor:pointer;font:700 11px/1 system-ui,"Sarabun",sans-serif}' +
    '.mb-row{display:flex;gap:2px}' +
    '.mb{display:inline-flex;align-items:center;gap:2px;height:18px;padding:0 6px 0 3px;border-radius:999px;color:#fff;white-space:nowrap;font-variant-numeric:tabular-nums;box-shadow:0 1px 2px rgba(0,0,0,.35)}' +
    '.mb svg{width:12px;height:12px}' +
    '.mb-clock{background:#1f2937}.mb-late{background:#dc2626}.mb-month{background:#2563eb}.mb-year{background:#d97706}' +
    // กล่องรายละเอียดตอนชี้ (แทน tooltip ข้อความยาวบรรทัดเดียว · คุณเบนส์ขอ 21 พ.ย. 2569)
    '.leaflet-tooltip.mb-tip{padding:0;border:0;border-radius:12px;background:transparent;box-shadow:none}' +
    '.leaflet-tooltip.mb-tip::before{display:none}' +
    '.mbc{width:240px;background:#fff;border:1px solid #e5e5e5;border-radius:12px;box-shadow:0 8px 24px rgba(0,0,0,.18);overflow:hidden;font:13px/1.45 system-ui,"Sarabun",sans-serif;color:#171717;white-space:normal}' +
    '.mbc-h{padding:9px 12px 8px;border-bottom:1px solid #f0f0f0}' +
    '.mbc-t{font-weight:700;font-size:14px;line-height:1.3}' +
    '.mbc-s{display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin-top:4px;font-size:11.5px;color:#737373}' +
    '.mbc-chip{display:inline-flex;align-items:center;gap:4px;border-radius:999px;padding:1px 8px 1px 6px;font-weight:600;font-size:11px}' +
    '.mbc-dot{width:8px;height:8px;border-radius:50%}' +
    '.mbc-g{display:grid;grid-template-columns:1fr 1fr 1fr;border-bottom:1px solid #f0f0f0}' +
    '.mbc-g>div{padding:7px 4px;text-align:center}.mbc-g>div+div{border-left:1px solid #f0f0f0}' +
    '.mbc-n{font-weight:700;font-size:15px;font-variant-numeric:tabular-nums}.mbc-l{font-size:10.5px;color:#737373}' +
    '.mbc-r{display:flex;justify-content:space-between;gap:8px;padding:5px 12px;font-size:12px}.mbc-r b{font-variant-numeric:tabular-nums}' +
    '.mbc-w{display:flex;gap:5px;margin:6px 10px 0;padding:5px 8px;border-radius:8px;background:#fef2f2;color:#b91c1c;font-size:11.5px;font-weight:600}' +
    '.mbc-f{padding:6px 12px 8px;font-size:11px;color:#a3a3a3}' +
    // การ์ดแบบใหม่ (UI2)
    '.nc{width:250px;background:#fff;border:1px solid #e5e5e5;border-radius:14px;box-shadow:0 8px 24px rgba(0,0,0,.16);overflow:hidden;font:13px/1.45 system-ui,"Sarabun",sans-serif;color:#171717;white-space:normal}' +
    '.nc-h{padding:12px 14px 10px}.nc-t{display:flex;align-items:center;gap:7px;font-size:16px;font-weight:700;line-height:1.3}' +
    '.nc-dot{width:10px;height:10px;border-radius:50%;flex-shrink:0;box-shadow:0 0 0 2px #fff,0 0 0 3px rgba(0,0,0,.08)}.nc-name{min-width:0}' +
    '.nc-flag{margin-left:auto;color:#b91c1c;display:flex}.nc-m{margin-top:2px;font-size:12px;color:#737373}' +
    '.nc-s{margin:0 12px;padding:10px 12px;border-radius:10px;display:flex;align-items:center;gap:10px}' +
    '.nc-b{font-size:17px;font-weight:700;line-height:1.2}.nc-sm2{font-size:11.5px;margin-top:1px}' +
    '.nc-k{display:flex;gap:6px;padding:10px 12px 12px}.nc-k>div{flex:1;background:#f5f5f5;border-radius:8px;padding:6px 4px;text-align:center}' +
    '.nc-kv{font-size:15px;font-weight:700;font-variant-numeric:tabular-nums}.nc-kv.nc-sm{font-size:12.5px;line-height:1.55}.nc-kl{font-size:11px;color:#737373}';
  document.head.appendChild(st);
}

// ---- กล่องรายละเอียดตอนชี้ (ใช้ทั้งหมุดลาน ป้าย และแปลง) ----
export const mbEsc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const thDay = (iso: string | null) => {
  if (!iso) return '';
  const d = new Date(iso.length <= 10 ? iso + 'T00:00:00+07:00' : iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: '2-digit' });
};
export function hoverCard(o: {
  title: string; chip?: { text: string; color: string }; sub?: string;
  lastLabel: string; last: string | null; month: number | null; year: number | null;
  rows?: [string, string][]; warn?: string; foot?: string;
}): string {
  ensureStyle();
  const d = daysAgo(o.last);
  const late = d !== null && d > LATE_DAYS;
  const ago = d === null ? '–' : d === 0 ? 'วันนี้' : d >= 365 ? `${Math.floor(d / 365)} ปี` : `${d.toLocaleString()} วัน`;
  const num = (n: number | null) => (n === null ? '–' : n.toLocaleString());
  return `<div class="mbc">` +
    `<div class="mbc-h"><div class="mbc-t">${mbEsc(o.title)}</div><div class="mbc-s">` +
    (o.chip ? `<span class="mbc-chip" style="background:${o.chip.color}1a;color:${o.chip.color}"><span class="mbc-dot" style="background:${o.chip.color}"></span>${mbEsc(o.chip.text)}</span>` : '') +
    (o.sub ? `<span>${mbEsc(o.sub)}</span>` : '') + `</div></div>` +
    (o.warn ? `<div class="mbc-w"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink:0;margin-top:1px"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4"/><path d="M12 17h.01"/></svg><span>${mbEsc(o.warn)}</span></div>` : '') +
    `<div class="mbc-g">` +
    `<div><div class="mbc-n" style="color:${late ? '#dc2626' : '#171717'}">${ago}</div><div class="mbc-l">${mbEsc(o.lastLabel)}${o.last ? `<br>${thDay(o.last)}` : ''}</div></div>` +
    `<div><div class="mbc-n" style="color:#2563eb">${num(o.month)}</div><div class="mbc-l">ครั้ง<br>เดือนนี้</div></div>` +
    `<div><div class="mbc-n" style="color:#d97706">${num(o.year)}</div><div class="mbc-l">ครั้ง<br>ปีนี้</div></div>` +
    `</div>` +
    (o.rows ?? []).map(([k, v]) => `<div class="mbc-r"><span style="color:#737373">${mbEsc(k)}</span><b>${mbEsc(v)}</b></div>`).join('') +
    `<div class="mbc-f">${mbEsc(o.foot ?? 'แตะเพื่อดูข้อมูลเต็ม')}</div></div>`;
}
// ---- หน้าตาแผนที่แบบใหม่ (การ์ดใหม่ + แถบเครื่องมือคอมแบบไอคอน) เปิดให้ทุกคนแล้ว (คุณเบนส์ 21 พ.ย. 2569) ----
// ?ui=classic = กลับแบบเดิมเฉพาะเครื่องนั้น · ?ui=new = ใช้แบบใหม่
export const UI2 = (() => {
  try {
    const u = new URLSearchParams(window.location.search).get('ui');
    if (u === 'classic') localStorage.setItem('sys011.ui2', 'classic');
    if (u === 'new') localStorage.removeItem('sys011.ui2');
    return localStorage.getItem('sys011.ui2') !== 'classic';
  } catch { return true; }
})();

export type CardData = {
  kind: 'yard' | 'plot'; title: string; color: string; typeText: string;
  place?: string; area?: number | null; owner?: string | null; tambon?: string | null; amphoe?: string | null;
  last: string | null; month: number | null; year: number | null; tons?: number | null; flagged?: boolean;
};
const IC = {
  ok: '<path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><path d="m9 11 3 3L22 4"/>',
  alert: '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4"/><path d="M12 17h.01"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  none: '<circle cx="12" cy="12" r="9"/><path d="M8 12h8"/>',
  flag: '<path d="M4 22V4a1 1 0 0 1 .4-.8A6 6 0 0 1 8 2c3 0 5 2 7.33 2q2 0 3.67-.67V14a1 1 0 0 1-.4.8A6 6 0 0 1 15 16c-3 0-5-2-7.33-2q-2 0-3.67.67"/>',
};
const svg = (d: string, size: number) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink:0">${d}</svg>`;
const agoText = (d: number) => (d === 0 ? 'วันนี้' : d >= 365 ? `${Math.floor(d / 365)} ปี` : `${d.toLocaleString()} วัน`);
// การ์ดแบบใหม่: ชื่อ + จุดสี · กล่องสถานะใหญ่ 1 กล่อง (คำนวณสดทุกครั้ง) · 3 ช่อง เดือนนี้/ปีนี้/ตันรวม(หรือที่ตั้ง)
export function newCard(o: CardData): string {
  ensureStyle();
  const d = daysAgo(o.last);
  const yard = o.kind === 'yard';
  let tone: 'ok' | 'late' | 'stale' | 'none';
  let big: string, small: string;
  if (d === null) { tone = 'none'; big = yard ? 'ยังไม่มีข้อมูลการส่ง' : 'ยังไม่มีบันทึก'; small = yard ? 'ยังไม่พบใบชั่งที่จับคู่กับลานนี้' : 'ยังไม่มีใครบันทึกงานแปลงนี้'; }
  else if (yard && d > LATE_DAYS) { tone = 'late'; big = `เงียบ ${agoText(d)}`; small = `ส่งครั้งสุดท้าย ${thDay(o.last)} · ควรโทรตาม`; }
  else if (!yard && d > 60) { tone = 'stale'; big = `ไม่ได้อัปเดต ${agoText(d)}`; small = `บันทึกล่าสุด ${thDay(o.last)} · ควรลงพื้นที่`; }
  else { tone = 'ok'; big = d === 0 ? (yard ? 'ส่งวันนี้' : 'บันทึกวันนี้') : `${yard ? 'ส่ง' : 'บันทึก'}เมื่อ ${agoText(d)}ก่อน`; small = thDay(o.last); }
  const T = { ok: ['#ecfdf5', '#047857', IC.ok], late: ['#fef2f2', '#b91c1c', IC.alert], stale: ['#fffbeb', '#b45309', IC.clock], none: ['#f5f5f5', '#737373', IC.none] }[tone];
  const kv = (v: number | null, color: string) => (v ? `<div class="nc-kv" style="color:${color}">${v.toLocaleString()}</div>` : '<div class="nc-kv" style="color:#a3a3a3">–</div>');
  const meta = yard
    ? [o.typeText, o.place].filter(Boolean).join(' · ')
    : [o.typeText, o.area != null ? `${Number(o.area).toFixed(1)} ไร่` : '', o.owner || 'ไม่ทราบเจ้าของ'].filter(Boolean).join(' · ');
  const third = yard
    ? `<div>${o.tons != null ? `<div class="nc-kv">${Math.round(Number(o.tons)).toLocaleString()}</div>` : '<div class="nc-kv" style="color:#a3a3a3">–</div>'}<div class="nc-kl">ตันรวม</div></div>`
    : `<div><div class="nc-kv nc-sm">${mbEsc(o.tambon ? `ต.${o.tambon}` : '–')}</div><div class="nc-kl">${mbEsc(o.amphoe ? `อ.${o.amphoe}` : 'ที่ตั้ง')}</div></div>`;
  return `<div class="nc">` +
    `<div class="nc-h"><div class="nc-t"><span class="nc-dot" style="background:${o.color}"></span><span class="nc-name">${mbEsc(o.title)}</span>` +
    (o.flagged ? `<span class="nc-flag" title="ลานติดธงเตือน">${svg(IC.flag, 15)}</span>` : '') + `</div>` +
    (meta ? `<div class="nc-m">${mbEsc(meta)}</div>` : '') + `</div>` +
    `<div class="nc-s" style="background:${T[0]};color:${T[1]}">${svg(T[2], 22)}<div><div class="nc-b">${mbEsc(big)}</div>${small ? `<div class="nc-sm2">${mbEsc(small)}</div>` : ''}</div></div>` +
    `<div class="nc-k"><div>${kv(o.month, '#2563eb')}<div class="nc-kl">${yard ? '' : 'งาน'}เดือนนี้</div></div><div>${kv(o.year, '#d97706')}<div class="nc-kl">${yard ? '' : 'งาน'}ปีนี้</div></div>${third}</div>` +
    `</div>`;
}

// การ์ดโรงงานคู่แข่ง: ไม่มีสถิติส่งมัน (เราไม่ได้ซื้อ) · แสดงราคามันไร่/มันลาน + เทียบราคาเฉลี่ยที่เราซื้อ
export function factoryCard(o: { title: string; color: string; place?: string; rai: number | null; lan: number | null; starch: number | null; date: string | null; ourRai: number | null; ourLan: number | null; ourLabel: string }): string {
  ensureStyle();
  const f2 = (n: number | null) => (n == null ? '–' : Number(n).toFixed(2));
  let band = '';
  const diffs: [string, number][] = [];
  if (o.rai != null && o.ourRai != null) diffs.push(['มันไร่', o.rai - o.ourRai]);
  if (o.lan != null && o.ourLan != null) diffs.push(['มันลาน', o.lan - o.ourLan]);
  if (diffs.length) {
    const [k, dv] = diffs.reduce((a, b) => (Math.abs(b[1]) > Math.abs(a[1]) ? b : a));
    const hi = dv > 0.005, lo = dv < -0.005;
    band = `<div class="nc-s" style="background:${hi ? '#fef2f2' : lo ? '#ecfdf5' : '#f5f5f5'};color:${hi ? '#991b1b' : lo ? '#047857' : '#525252'};padding:8px 10px">` +
      `<div class="nc-sm2" style="font-size:12px">${hi ? `${k}จ่ายสูงกว่าเรา <b>${dv.toFixed(2)}</b> บาท/กก.` : lo ? `${k}จ่ายต่ำกว่าเรา <b>${Math.abs(dv).toFixed(2)}</b> บาท/กก.` : `${k}จ่ายเท่ากับเรา`}${o.ourLabel ? ` (เทียบเฉลี่ยเรา ${mbEsc(o.ourLabel)})` : ''}</div></div>`;
  } else if (o.rai == null && o.lan == null) {
    band = `<div class="nc-s" style="background:#f5f5f5;color:#737373;padding:8px 10px"><div class="nc-sm2" style="font-size:12px">ยังไม่มีราคา · กดเพื่อบันทึกราคารับซื้อ</div></div>`;
  }
  return `<div class="nc">` +
    `<div class="nc-h"><div class="nc-t"><span class="nc-dot" style="background:${o.color};border-radius:3px"></span><span class="nc-name">${mbEsc(o.title)}</span></div>` +
    `<div class="nc-m">${mbEsc(['โรงงานคู่แข่ง', o.place].filter(Boolean).join(' · '))}</div></div>` + band +
    (o.rai != null || o.lan != null
      ? `<div class="nc-k"><div><div class="nc-kv">${f2(o.rai)}</div><div class="nc-kl">มันไร่ บ./กก.</div></div><div><div class="nc-kv">${f2(o.lan)}</div><div class="nc-kl">มันลาน บ./กก.</div></div></div>` +
        `<div class="nc-m" style="padding:0 14px 10px">${o.starch != null ? `ที่ ${o.starch}% แป้ง · ` : ''}อัปเดต ${o.date ? thDay(o.date) : '-'}${daysAgo(o.date) != null ? ` (${daysAgo(o.date)} วันก่อน)` : ''}</div>`
      : '<div style="height:10px"></div>') +
    `</div>`;
}

// จอสัมผัส (มือถือ/แท็บเล็ต): ไม่ใช้กล่องตอนชี้ — แตะแล้วเปิดการ์ดสรุปจากล่างแทน
export const HOVER_TIPS = typeof window !== 'undefined' && !(window.matchMedia?.('(hover: none)').matches);
export const TIP_OPTS: L.TooltipOptions = { className: 'mb-tip', direction: 'top', offset: [0, -14], opacity: 1 };

export function daysAgo(iso: string | null): number | null {
  if (!iso) return null;
  const t = new Date(iso.length <= 10 ? iso + 'T00:00:00+07:00' : iso).getTime();
  if (Number.isNaN(t)) return null;
  return Math.max(0, Math.floor((Date.now() - t) / 86400000));
}

// ย่อจำนวนวัน: เกิน 365 วัน → "N ปี" (ป้ายสั้นลง · คุณเบนส์เลือก 20 พ.ย. 2569)
export function fmtDays(d: number): string {
  return d >= 365 ? `${Math.floor(d / 365)} ปี` : d.toLocaleString();
}
const chipW = (txt: string) => 24 + txt.length * 7; // ประมาณความกว้างแคปซูล (px) ไว้กันป้ายทับกัน
const clockChip = (d: number) => {
  const t = fmtDays(d);
  return { html: `<span class="mb ${d > LATE_DAYS ? 'mb-late' : 'mb-clock'}">${CLOCK}${t}</span>`, w: chipW(t) };
};

type Cand = { at: L.LatLng; html: string; rect: [number, number, number, number]; prio: number; card?: string; onClick?: () => void };

// กล่องรายละเอียดตอนชี้ ห้ามหลุดนอกกรอบแผนที่ (คุณเบนส์แจ้ง 23 พ.ย. 2569: ชี้ลานริมขอบแล้วการ์ดไปโผล่นอกแผนที่)
// เลื่อนการ์ดเข้ามาในกรอบด้วย CSS translate (ไม่ชนกับ transform ที่ Leaflet ใช้วางตำแหน่ง) · ชิดขอบบน = ย้ายไปไว้ใต้หมุดแทน
export function TooltipClamp() {
  const map = useMap();
  useEffect(() => {
    const open = new Set<L.Tooltip>();
    const clamp = (t: L.Tooltip) => {
      const el = t.getElement();
      if (!el || !el.classList.contains('mb-tip')) return;
      el.style.translate = '';
      const r = el.getBoundingClientRect();
      const c = map.getContainer().getBoundingClientRect();
      const pad = 8;
      let dx = 0, dy = 0;
      if (r.left < c.left + pad) dx = c.left + pad - r.left;
      else if (r.right > c.right - pad) dx = c.right - pad - r.right;
      if (r.top < c.top + pad) dy = r.height + 36; // ล้นขอบบน → ไปอยู่ใต้หมุด
      else if (r.bottom > c.bottom - pad) dy = c.bottom - pad - r.bottom;
      if (dy > 0 && r.bottom + dy > c.bottom - pad) dy = c.top + pad - r.top; // ใต้หมุดก็ไม่พอ → ชิดขอบบนพอดี
      if (dx || dy) el.style.translate = `${Math.round(dx)}px ${Math.round(dy)}px`;
    };
    const onOpen = (e: L.TooltipEvent) => { open.add(e.tooltip); clamp(e.tooltip); setTimeout(() => clamp(e.tooltip), 0); };
    const onClose = (e: L.TooltipEvent) => open.delete(e.tooltip);
    const onMove = () => open.forEach(clamp); // การ์ดแปลงเลื่อนตามเมาส์ (sticky)
    map.on('tooltipopen', onOpen);
    map.on('tooltipclose', onClose);
    map.on('mousemove', onMove);
    return () => { map.off('tooltipopen', onOpen); map.off('tooltipclose', onClose); map.off('mousemove', onMove); };
  }, [map]);
  return null;
}

export default function MapBadges({
  plots, plotInfo, yards, yardInfo, showPlots = true, showYards = true, onPlotClick, onYardClick,
}: {
  plots: { plot_id: string; center: L.LatLng | null }[];
  plotInfo: Map<string, PlotBadgeInfo>;
  yards: { yard_id: string; latitude: number | null; longitude: number | null }[];
  yardInfo: Map<string, YardBadgeInfo>;
  showPlots?: boolean;
  showYards?: boolean;
  onPlotClick?: (id: string) => void;
  onYardClick?: (id: string) => void;
}) {
  const map = useMap();
  const [tick, setTick] = useState(0);
  useMapEvents({ moveend: () => setTick((t) => t + 1), zoomend: () => setTick((t) => t + 1) });
  ensureStyle();

  useEffect(() => {
    if (!map.getPane('badges')) {
      const pane = map.createPane('badges');
      pane.style.zIndex = '640'; // เหนือหมุดลาน (markerPane 600) ใต้ popup
    }
    const group = L.layerGroup().addTo(map);
    const z = map.getZoom();
    const view = map.getBounds().pad(0.1);
    const cands: Cand[] = [];

    // แปลง: ขึ้นป้ายเฉพาะแปลงที่ไม่ได้อัปเดตเกิน 90 วัน (นาฬิกาแดงตัวเดียว) · รายละเอียดอื่นดูได้ตอนชี้/แตะแปลง
    if (showPlots && z >= PLOT_BADGE_MIN_ZOOM) {
      plots.forEach((p) => {
        const info = plotInfo.get(p.plot_id);
        if (!info || !p.center || !view.contains(p.center)) return;
        const d = daysAgo(info.last);
        if (d === null || d <= LATE_DAYS) return;
        const c = clockChip(d);
        // วางกลางแปลงตัวเอง (จุดศูนย์ถ่วงที่อยู่ในแปลง)
        const at = p.center;
        const pt = map.latLngToContainerPoint(at);
        cands.push({
          at, prio: 2_000_000 + d,
          html: `<div class="mb-wrap" style="left:0;top:0;transform:translate(-50%,-50%)"><div class="mb-row">${c.html}</div></div>`,
          rect: [pt.x - c.w / 2, pt.y - 9, pt.x + c.w / 2, pt.y + 9], card: info.card,
          onClick: onPlotClick ? () => onPlotClick(p.plot_id) : undefined,
        });
      });
    }
    // ลาน: นาฬิกา (แดงเมื่อเกิน 90 วัน) · วงกลม = เดือนนี้ · ดาว = ปีนี้ — เลข 0 ไม่แสดง
    if (showYards && z >= YARD_BADGE_MIN_ZOOM) {
      yards.forEach((y) => {
        const la = Number(y.latitude), ln = Number(y.longitude);
        if (!la || !ln || !view.contains([la, ln])) return;
        const info = yardInfo.get(y.yard_id);
        if (!info) return;
        const d = daysAgo(info.last);
        const m = info.month ?? 0, yr = info.year ?? 0;
        if (d === null && !m && !yr) return;
        const top = d === null ? null : clockChip(d);
        let restHtml = '', restW = 0;
        if (m > 0) { const t = m.toLocaleString(); restHtml += `<span class="mb mb-month">${DOT}${t}</span>`; restW += chipW(t) + 2; }
        if (yr > 0) { const t = yr.toLocaleString(); restHtml += `<span class="mb mb-year">${STAR}${t}</span>`; restW += chipW(t) + 2; }
        const rows = (top ? 1 : 0) + (restHtml ? 1 : 0);
        const at = L.latLng(la, ln);
        const pt = map.latLngToContainerPoint(at);
        const late = d !== null && d > LATE_DAYS;
        cands.push({
          at, prio: (late ? 3_000_000 : 1_000_000) + (late ? d! : yr),
          html: `<div class="mb-wrap" style="left:14px;top:-22px">${top ? `<div class="mb-row">${top.html}</div>` : ''}${restHtml ? `<div class="mb-row">${restHtml}</div>` : ''}</div>`,
          rect: [pt.x + 14, pt.y - 22, pt.x + 14 + Math.max(top?.w ?? 0, restW), pt.y - 22 + rows * 20], card: info.card,
          onClick: onYardClick ? () => onYardClick(y.yard_id) : undefined,
        });
      });
    }

    // กันป้ายทับกัน: วางตามลำดับสำคัญ (ลานเงียบนาน → แปลงเงียบนาน → ลานปกติ) ชนกับที่วางแล้ว = ข้าม (ซูมเข้าแล้วจะโผล่)
    cands.sort((a, b) => b.prio - a.prio);
    const placed: [number, number, number, number][] = [];
    const hit = (r: [number, number, number, number]) => placed.some((q) => r[0] < q[2] + 2 && r[2] + 2 > q[0] && r[1] < q[3] + 2 && r[3] + 2 > q[1]);
    cands.forEach((c) => {
      if (hit(c.rect)) return;
      placed.push(c.rect);
      const mk = L.marker(c.at, { pane: 'badges', icon: L.divIcon({ className: '', iconSize: [0, 0], iconAnchor: [0, 0], html: c.html }), keyboard: false, interactive: !!c.onClick || !!c.card });
      if (c.onClick) mk.on('click', c.onClick);
      if (c.card && HOVER_TIPS) mk.bindTooltip(c.card, TIP_OPTS);
      mk.addTo(group);
    });
    return () => { map.removeLayer(group); };
  }, [map, plots, plotInfo, yards, yardInfo, showPlots, showYards, onPlotClick, onYardClick, tick]);

  return null;
}
