# PROJECT HANDOVER

> Last Updated: 2026-08-24
> Project Status: 🟢 Stable — ย้ายบัญชี git + deploy เสร็จ ระบบใช้งานได้ปกติ · งานค้างระดับ High 3 รายการ
> Version: `package.json` = `0.0.0` (ยังไม่เคยตั้งเลขเวอร์ชันจริง)

> **อ่านคู่กับ [HANDOVER.md](HANDOVER.md)** — ไฟล์นั้นคือคู่มือเชิงเทคนิค (schema เต็ม, SQL ที่ต้องรัน, gotcha ทุกข้อ)
> ไฟล์นี้คือ **สถานะโปรเจกต์** สำหรับคนหรือ AI ที่เพิ่งเข้ามารับช่วง

---

# 1. PROJECT OVERVIEW

## Project Name
**PQS Farmer Info (SYS-011)** — `pqs-web`

## Project Purpose
ระบบสำรวจและเก็บข้อมูล **เกษตรกร / แปลงเพาะปลูก / ลานรับซื้อมันสำปะหลัง** ของบริษัท PQS
พร้อมข่าวกรองราคาคู่แข่ง และวิเคราะห์ผลผลิตจริงโดยเชื่อมกับระบบชั่งของโรงงาน (sys022)

เดิมเป็น Google Apps Script (~20,000 บรรทัด) → rebuild เป็นเว็บสแตกใหม่

**ปัญหาที่แก้:** ก่อนหน้านี้ข้อมูลแปลง/เกษตรกรอยู่ในสเปรดชีต วาดขอบเขตแปลงไม่ได้
ไม่รู้ว่าเกษตรกรในเครือขายผลผลิตให้ใคร และไม่รู้ว่าคู่แข่งจ่ายราคาเท่าไร

## Main Users
- **Power Admin** — ผู้ดูแลระบบ (จัดการผู้ใช้ ตั้งค่า ลบข้อมูล)
- **Agri** — ทีมส่งเสริมการเกษตร (วาดแปลง บันทึกรอบปลูก/กิจกรรม)
- **Sourcing** — ทีมจัดหา (ลานรับซื้อ ราคาสำรวจ ใบชั่ง)
- **Audit** — ผู้ตรวจสอบ (อ่านอย่างเดียว)

ปัจจุบันมีผู้ใช้ approved + active **10 คน** (Power Admin 6 · Sourcing 3 · Audit 1)

## Core Features
- [x] แผนที่วาด/แก้/แบ่งแปลง (แปลงหลัก-รอง, snap, clip, ตรวจทับ)
- [x] CRUD เกษตรกร / ลานรับซื้อ / รอบปลูก / กิจกรรม
- [x] นำเข้าใบชั่ง Excel + นำเข้าลานจาก KML
- [x] เชื่อมระบบชั่งจริง sys022 (3 โรงงาน MUK/SKN/KAL) ผ่าน RPC
- [x] เทียบราคาคู่แข่ง / เทียบโรงงาน / จัดอันดับ
- [x] ธงเตือนลานในเครือที่เงียบ (อัตโนมัติรายวันที่ DB)
- [x] สิทธิ์ 4 role คุม 2 ชั้น (UI + RLS)
- [x] Export Excel / PDF (ฟอนต์ไทย)
- [x] SSO จาก PQS Portal + auto-provision KPI Dashboard
- [ ] **เก็บผลจับคู่ใบชั่ง** — UI จับคู่ได้ แต่เขียนผลกลับไม่ครบ (ดูข้อ 4)
- [ ] ฟอร์มเกษตรกรเต็ม (id_card / bank / ที่อยู่เต็ม — คอลัมน์มีแต่ไม่มี UI)
- [ ] `cycles.plan_*` / `sold_to_*` (คอลัมน์ + query มี แต่ไม่มีหน้ากรอก)
- [ ] แนวคิด "กิจการ" (`company_id`) — ลานหลายจุดของเจ้าของเดียวกัน
- [ ] PWA / offline

---

# 2. CURRENT PROJECT STATUS

## Overall Progress

| ส่วน | % | อ้างอิงจาก |
|---|---:|---|
| Frontend | 90% | 17 หน้า / 19 route / 33 component · ไม่มีปุ่มตาย ไม่มี mock data |
| Backend (RPC/Edge/API) | 85% | 11 RPC + 4 Edge Function ACTIVE + 2 Vercel serverless |
| Database | 95% | 18 ตาราง · orphan 0 · FK 21 ตัวมี index ครบ · RLS 4 policy ครบ 17 ตาราง |
| Authentication | 95% | Google/Microsoft OAuth + PendingGate + 4 role คุม 2 ชั้น |
| API / Integration | 85% | SSO + KPI ทำงาน · `kpi-seller-link` ไม่มีซอร์สในรีโป |
| Testing | **0%** | ⚠️ ไม่มีไฟล์เทสต์เลยแม้แต่ไฟล์เดียว ไม่มี script `test` |
| Deployment | 80% | prod ใช้งานจริง แต่กำลังย้าย git repo (ดูข้อ 4) |

## Current Development Stage
🟡 **Feature Development + Hardening** — ระบบใช้งานจริงกับผู้ใช้ในองค์กร 10 คน
ผ่าน performance audit 3 รอบ และ security/readiness audit 3 รอบแล้ว

**เหมาะกับ:** ผู้ใช้ในองค์กรตามที่ใช้อยู่
**ยังไม่เหมาะกับ:** เปิดสมัครเอง / ผู้ใช้นอกองค์กร (ไม่มีเทสต์ ไม่มี monitoring ไม่เคยซ้อม restore)

---

# 3. COMPLETED WORK

### แผนที่ + จัดการแปลง
สถานะ: ✅ Completed

- วาด/แก้/ลบแปลง พร้อมบันทึกประวัติ geojson เดิม-ใหม่
- แปลงหลัก/รอง · แบ่งแปลง · promote รอง→หลัก · snap มุม · auto-close
- logic ทับ: ทับรองปกติ→รองเดิมหด · ทับรองที่ขาย/โอน→แปลงใหม่หดเอง · แปลงหลักซ้อนกันไม่ได้
- toggle วงรัศมี 3 สถานะ (ปิด / เฉพาะที่ชี้ / ทั้งหมด) — default ปิด
- หมุดเป็นไอคอน (ลาน = warehouse · สาขา = factory)
- ตัวกรองจังหวัดกรองทั้งแปลงและหมุดลาน

ไฟล์สำคัญ: `src/pages/MapPage.tsx` · `src/components/PlotsMap.tsx` · `src/components/PlotPanel.tsx` · `src/lib/geo.ts`

### ลานรับซื้อ + ธงเตือน
สถานะ: ✅ Completed

- CRUD ลาน · นำเข้า KML · จัดอันดับลาน (tier score)
- ราคาสำรวจเก็บประวัติ (`yard_price_survey`) แล้ว sync ค่าล่าสุดเข้า `yards`
- ระยะบริษัทคำนวณอัตโนมัติจากสาขาที่ใกล้ที่สุด (haversine)
- ธงเตือนอัตโนมัติที่ DB: `auto_flag_stale_yards(90)` + pg_cron รายวัน — ปักเองและ**ปลดเอง**เมื่อลานกลับมาส่ง

ไฟล์: `src/pages/Yards.tsx` · `src/components/YardForm.tsx` · `src/components/YardDetail.tsx`

### สิทธิ์ 4 role (คุม 2 ชั้น)
สถานะ: ✅ Completed

- UI: `usePermissions` ซ่อนปุ่มตาม role (+ cache ระดับ module TTL 60 วิ)
- DB: RLS 4 policy ต่อตาราง (`sel/ins/upd/del`) ห่อ `(select f())` ครบ **17 ตาราง**
- ทดสอบยืนยันแล้ว: Power Admin `(อ่าน/เขียน/ลบ = true,true,true)` · Audit `(true,false,false)` และ UPDATE ของ Audit ได้ 0 แถวจริง
- guard กัน Power Admin ถอดสิทธิ์/ลบตัวเอง หรือ PA คนสุดท้าย

ไฟล์: `src/lib/permissions.ts` · `src/pages/Settings.tsx`

### Performance (audit 3 รอบ)
สถานะ: ✅ Completed — วัดด้วย `EXPLAIN ANALYZE` กับ session ผู้ใช้จริง

| จุด | ก่อน | หลัง |
|---|---|---|
| กราฟรายเดือนหน้ารวม | 9,664 ms | 462 ms |
| ใบชั่ง 1 เดือน | 3,405 ms | 13 ms |
| RPC เช็ค role ต่อแถว | 1,095 ms | 62 ms |
| RLS อ่าน 4,882 แถว | 251 ms | 3.1 ms |
| จัดอันดับ | 547 ms | 76 ms |
| หน้าลาน | 710 ms | 42 ms |

สาเหตุที่แก้: `extract(year from ...)` ทำให้ index ใช้ไม่ได้ → เปลี่ยนเป็น date range ·
`my_role()` อยู่ใน WHERE ของ SQL function → ย้ายไปเช็คครั้งเดียวใน plpgsql ·
generic plan ของ parameter → `plan_cache_mode = force_custom_plan` ·
RLS เรียก function ต่อแถว → ห่อ `(select f())` ให้เป็น InitPlan

### Security hardening
สถานะ: ✅ Completed — ยืนยันด้วยการยิง REST จริงซ้ำทุกข้อ

ปิดช่องที่ **anon (แค่ publishable key ที่อยู่ใน bundle สาธารณะ)** เข้าถึงได้:
- `mv_cassava_norm` เคย dump ได้ทั้ง 162,007 แถว (ชื่อผู้ขาย/น้ำหนัก/ราคา) → `42501`
- `get_cassava_rankings` เคยคืนชื่อเกษตรกรจริง + ยอดตัน → `[]`
- `get_farmer_cassava` เคยดูประวัติ farmer_id ใดก็ได้ → `[]`
- `_cassava_src` เคยดึงตารางชั่งดิบ → `42501`
- `auto_flag_stale_yards` **เขียน DB ได้** → `42501`
- ต้นตอ: Postgres ให้ `EXECUTE` กับ `PUBLIC` เป็น default (`proacl` = `=X/postgres`) — revoke จาก anon อย่างเดียวไม่พอ

เพิ่มเติม: escape XSS ทุกจุดที่ยัดค่าผู้ใช้เข้า HTML ของ Leaflet · ตรึง `search_path` ของแกน RLS

### ความถูกต้องข้อมูล
สถานะ: ✅ Completed

- `nn('')` เคยคืน `0` แทน `null` → ราคาลาน ฿0 ปลอมทั้งระบบ (แก้โค้ด + ล้างข้อมูลเก่าแล้ว)
- ราคา/กำลังซื้อ เขียนจากแท็บ "ราคาสำรวจ" ทางเดียว (เดิมแก้ฟอร์มลานแล้วทับหาย)
- unique index บน `weight_slips(slip_no)` + import ไล่หน้า `.range()` + `upsert ignoreDuplicates`
- วาดแปลงรอง: สร้างแปลงใหม่ก่อน แล้วค่อยหดแปลงพี่น้อง (เดิมหดก่อน → ถ้าสร้างล้ม พื้นที่หายเงียบ)

---

# 4. CURRENT WORK IN PROGRESS

### ✅ ย้าย Git repo + Deployment ไปบัญชี erp02 — เสร็จแล้ว (2026-08-24)
สถานะ: ✅ Completed

**สาเหตุ:** เข้าบัญชี `pqs.team.erp03@gmail.com` ไม่ได้อีกแล้ว ซึ่งเป็นเจ้าของทั้ง repo เดิม
(`pqsteamerp03-afk/PQS`) และ Vercel project เดิม (`pqs-ten.vercel.app`)

ทำไปแล้ว:
- เขียนประวัติใหม่ครบทุก commit เป็น `pqs-team <pqs.team.erp02@gmail.com>` (เดิมมี 2 identity)
  ตรวจแล้ว tree hash เหมือนเดิมทุก byte · build ผ่าน
- backup เต็มก่อนแก้: `~/Desktop/PQS_BENZ/pqs-web-backup-before-author-rewrite.bundle` (3.7 MB, verify แล้ว)
- push ขึ้น repo ใหม่ **`pqsteamerp02-stack/FARMER`** (private) สำเร็จ
- สร้าง Vercel project **`sys-011_farmer_info`** ใต้ทีม `pqsteamerp02-stack` ผูกกับ repo ใหม่
- ผูกโดเมน **`farmerinfo.vercel.app`**
- ตั้ง env ฝั่ง server 4 ตัว + เพิ่ม Redirect URL ที่ Supabase
- ยืนยันแล้วว่า push → auto-deploy ทำงาน (~20 วินาที) และ login Google ผ่านจริง

จุดที่ต้องระวัง:
- hash ทุก commit เปลี่ยน — เครื่องอื่นที่ clone repo เดิมไว้ **ต้อง clone ใหม่ ห้าม pull**
- ประวัติเดิมยังอยู่ในเครื่องที่ `refs/original/`
- **`pqs-ten.vercel.app` ยังรันอยู่** เป็นเวอร์ชันเก่า แต่แก้ไข/ลบ/deploy ไม่ได้แล้ว (อยู่ในบัญชีที่เสียไป)
- repo เก่า `pqsteamerp03-afk/PQS` ลบไม่ได้ ปล่อยทิ้งไว้

### 🟡 จับคู่ใบชั่งกับลาน/เกษตรกร
สถานะ: 🟡 In Progress

- ใบชั่งใน `sys011.weight_slips` = 4,882 ใบ · จับคู่ `yard_id` แล้ว **64 ใบ** (1.3%)
- UI จับคู่มีครบ (`MatchCassava`, `MatchCassavaYard`, `MatchFuzzy`, `MatchPlots`)
- ตาราง mapping ฝั่ง sys022 (`cassava_seller_map`, `cassava_yard_map`) มีแล้ว

ยังเหลือ:
- [ ] จับคู่ให้ครบ (ธงเตือน/จัดอันดับ/ตันต่อไร่ ยังไม่แม่นจนกว่าจะจับคู่เสร็จ)
- [ ] แก้ปัญหาลานชื่อซ้ำก่อน (ดู Issue #2)

---

# 5. PENDING / TODO

## 🔴 High Priority
- [ ] **ตั้ง `FARMER_SSO_SECRET`** ที่ Vercel `sys-011_farmer_info` + ตั้งค่าเดียวกันที่ Portal (`sys-000_portal_central_auth`) แล้ว redeploy ทั้งคู่ · ค่าเดิมกู้ไม่ได้ (อยู่ในบัญชี erp03) → สร้างใหม่ด้วย `openssl rand -base64 48` · **ตอนนี้ `api/` ตอบ 500 `Server misconfigured`** = SSO จาก Portal ยังไม่ทำงาน (login เองได้ปกติ)
- [ ] **แก้ลิงก์ tile "Farmer Info" ใน PQS Portal** ให้ชี้ `https://farmerinfo.vercel.app` (ตอนนี้ยังชี้ `pqs-ten.vercel.app` ซึ่งเป็นเวอร์ชันเก่าที่แก้ไม่ได้แล้ว)
- [ ] **ตั้งและซ้อม backup/restore** — มีข้อมูลจริง 159,824 ใบชั่ง + 531 แปลง ยังไม่เคยทดสอบกู้คืน
- [ ] **ดึงซอร์ส `kpi-seller-link` + `notify-expiring` มา commit** — deploy อยู่จริง (ACTIVE) แต่ไม่มีซอร์สในรีโป · `kpi-seller-link` เป็นด่านให้สิทธิ์ดูข้อมูลผู้ขาย **ไม่เคยถูกรีวิว**

## 🟡 Medium Priority
- [ ] วางเทสต์ขั้นต่ำ (ตอนนี้ **0 เทสต์**) — เริ่มที่ `src/lib/geo.ts`, dedup ของ `src/lib/importSlips.ts`, 1 happy path ต่อ role
- [ ] `company_id` จัดกลุ่มลานหลายจุดของเจ้าของเดียวกัน (ดู Issue #2)
- [ ] ย้ายการออกรหัส (`F-`/`P-`/`C-`/`A-`) ไป sequence/trigger ที่ DB — ตอนนี้ 2 แท็บกดพร้อมกันยังชนได้
- [ ] เพิ่ม CSP ใน `vercel.json` (มี 5 header แต่ไม่มี CSP)
- [ ] `u_select` policy บน `users` = `using(true)` → ผู้ล็อกอินคนใดก็อ่านอีเมล/role ของทุกคนได้
- [ ] ตั้ง monitoring / error tracking (ยังไม่มีเลย)
- [ ] `register-kpi-viewer` ไม่เช็ค approved → user ที่ยัง pending ก็ได้สิทธิ์ VIEWER ใน KPI

## 🟢 Low Priority
- [ ] ฟอร์มเกษตรกรเต็ม (id_card, birth_date, bank_account)
- [ ] `cycles.plan_*` / `sold_to_*` UI
- [ ] PWA / offline
- [ ] แตก bundle (`index` chunk 157 kB gzip)
- [ ] `xlsx@0.18.5` มี advisory ค้างบน npm — ⚠️ NOT VERIFIED (ยังไม่ได้รัน `npm audit`)

---

# 6. KNOWN ISSUES / BUGS

## Issue #1 — ใบชั่งทดสอบหลุดขึ้นหน้าจริง
Severity: 🟢 Low
อาการ: หน้า "เทียบโรงงาน" เคยมีการ์ดที่ 4 ชื่อ `ALL` (2 ตัน 1 ใบ) และกราฟมีแท่งเดือน ส.ค.
สาเหตุ: แถวทดสอบใน `sys022_prd.cassava_weighing` (`plant='ALL'`, ผู้ขาย "ทด") หลุดมาจากระบบชั่ง
ตำแหน่ง: `sys022_prd.cassava_weighing` id 161321
สถานะ: ⚠️ NOT VERIFIED — ต้นทางลดจาก 162,007 เหลือ 159,825 แถว (อาจถูกลบแล้ว แต่ยังไม่ได้ยืนยันแถวนี้โดยตรง)
วิธีแก้: ทีม sys022 ลบเอง — **ห้ามเขียน schema นั้นจากโปรเจกนี้**

## Issue #2 — ลานชื่อซ้ำ = กิจการเดียวหลายจุด
Severity: 🟡 Medium
อาการ: `ดงหลวง ควอลิตี้ สตาร์ช` 9 จุด · `ล.ทรัพย์สกุล` 4 จุด · อีก 4 ชื่อ ชื่อละ 2-3 จุด (รวม 21 แถว = 6 กิจการ)
สาเหตุ: **ไม่ใช่ข้อมูลซ้ำ** — ยืนยันแล้วว่าเจ้าของ + เบอร์เดียวกัน เป็นจุดรับซื้อคนละที่ของกิจการเดียว
ผลกระทบ: `/price-compare` นับ ดงหลวง เป็น 9 คู่แข่ง · `/rankings` ยอดกระจาย · `autoMatchSlips` จับชื่อแล้วเลือกไม่ถูก
สถานะ: ❌ ยังไม่ได้แก้
วิธีแก้: เพิ่ม `company_id` (seed จาก `owner_name + phone` ได้ 100%) — **ห้ามยุบแถว**
เพิ่มเติม: `Y-009` เจ้าของพิมพ์ตก (`นางหนูกูล คำมุงคุ` ขาด ณ) ทำให้ group by เจ้าของหลุด 1 แถว

## Issue #3 — ธง auto เทียบกับวันปัจจุบัน
Severity: 🟡 Medium
อาการ: ลานในเครือ 21 ลานติดธงพร้อมกัน
สาเหตุ: `auto_flag_stale_yards` เทียบ `current_date` แต่ใบชั่งใน sys011 ชุดล่าสุดจบ 2026-04-17
→ ทุกลานเลย 90 วันหมด สัญญาณคือ "ข้อมูลเก่า" ไม่ใช่ "ลานเงียบจริง"
สถานะ: ⚠️ มี Workaround
วิธีแก้: import ใบชั่งให้ทัน แล้วรัน `select sys011.auto_flag_stale_yards(90);` — ธงที่ไม่จริงจะหลุดเอง

## Issue #4 — ไม่มีเทสต์เลย
Severity: 🟡 Medium
อาการ: `find` หา `*.test.*` / `vitest` / `playwright` = 0 · `package.json` ไม่มี script `test`
ผลกระทบ: ทุกการแก้ขึ้น prod โดยไม่มีตัวจับ regression (วันที่ 2026-08-21 แก้ 9 commit แตะ 8 ไฟล์)
สถานะ: ❌ ยังไม่ได้แก้

## Issue #5 — `.env` ถูก commit เข้า git
Severity: 🟢 Low (โดยเจตนา)
อธิบาย: `.gitignore` ไม่ครอบ `.env` และไฟล์ถูก track จริง
เนื้อในมีแค่ `VITE_SUPABASE_URL` + publishable key ซึ่ง**เป็นค่าสาธารณะโดยออกแบบ** (ฝังใน bundle อยู่แล้ว)
เหตุผล: HANDOVER บันทึกบทเรียนตอนย้าย DB ว่า Vite อ่าน `.env` ในรีโปตอน build → ถ้าไม่ commit จะได้ key ผิด
⚠️ ความเสี่ยง: ถ้าใครเผลอใส่ secret ฝั่ง server ลงไฟล์นี้จะหลุดทันที — มี `.env.example` เตือนไว้แล้ว

## Issue #6 — ยังไม่มีใครรันแอปจริงหลังแก้รอบล่าสุด
Severity: 🟡 Medium
อธิบาย: audit ทั้งหมดเป็น static analysis + query DB จริง **ไม่ได้เปิดเบราว์เซอร์คลิกจริง**
สถานะ: ⚠️ Needs Verification
ควรทดสอบ: popup แผนที่ยังขึ้นชื่อไทยปกติ (เพิ่ง escape) · วาดแปลงรอง · เพิ่มลานแล้วรหัสต่อเลขถูก (เพิ่งเปลี่ยนวิธีออกรหัส)

---

# 7. RECENT CHANGES

## 2026-08-24
### สิ่งที่เปลี่ยน
- **ย้าย git + deployment ออกจากบัญชี erp03 สำเร็จ** — repo `pqsteamerp02-stack/FARMER` ·
  Vercel `sys-011_farmer_info` · โดเมน `farmerinfo.vercel.app`
- login บังคับเลือกบัญชีทุกครั้ง (`prompt=select_account` ทั้ง Google และ Microsoft)
- refresh `mv_cassava_norm` → ตรงกับต้นทาง 159,824 แถว
### เหตุผล
เข้าบัญชี `pqs.team.erp03@gmail.com` ไม่ได้อีกแล้ว ซึ่งเป็นเจ้าของ repo และ Vercel project เดิม
งานที่แก้ไป 2026-08-21 (ปิดช่องโหว่ + แก้บั๊กข้อมูล) จึงขึ้น prod ไม่ได้
### ผลกระทบ
- hash ทุก commit เปลี่ยน — เครื่องอื่นต้อง clone ใหม่
- URL เปลี่ยนเป็น `farmerinfo.vercel.app` → ต้องแก้ลิงก์ฝั่ง Portal
- SSO จาก Portal ยังไม่ทำงานจนกว่าจะตั้ง `FARMER_SSO_SECRET` ใหม่ทั้งสองฝั่ง
### Files Changed
`src/lib/auth.tsx` · `PROJECT_HANDOVER.md` (ประวัติ git เขียนใหม่ทั้งหมด แต่เนื้อไฟล์ไม่เปลี่ยน)

## 2026-08-22
### สิ่งที่เปลี่ยน
- เขียนประวัติ git ใหม่ทั้ง 68 commit → `pqs.team.erp02@gmail.com`
- เปลี่ยน remote ไป `pqsteamerp02-stack/PQS`
### เหตุผล
ย้ายบัญชี git ไปบัญชีใหม่
### ผลกระทบ
hash ทุก commit เปลี่ยน · **ยังไม่ push · Vercel ยังผูก repo เก่า**
### Files Changed
ไม่มีไฟล์เปลี่ยน (tree hash เหมือนเดิมทุก byte)

## 2026-08-21
### สิ่งที่เปลี่ยน
- ปิดช่องโหว่ anon 5 ช่องทาง + escape XSS + ตรึง `search_path` แกน RLS
- unique index `weight_slips(slip_no)` + import paging/upsert
- ออกรหัสใช้ `order desc + limit 1` แทนดึงทั้งตาราง
- สลับลำดับสร้าง/หดแปลงรอง + `setReloadKey` ใน catch
- guard กันแอดมินล็อกตัวเองออก · Login error handling
- perf: sargable date range, plpgsql role check, `force_custom_plan`, RLS `(select f())`
- แผนที่: toggle วงรัศมี, หมุดไอคอน, กรองจังหวัดกับหมุดลาน, ปุ่มดูแผนที่บนการ์ดลาน
- `nn('')` คืน null + ล้างข้อมูล 0 ปลอม · ธงเตือน auto ที่ DB + pg_cron
### Files Changed
`src/lib/queries.ts` · `src/lib/importSlips.ts` · `src/lib/permissions.ts` · `src/components/PlotsMap.tsx` · `src/components/YardForm.tsx` · `src/pages/MapPage.tsx` · `src/pages/Yards.tsx` · `src/pages/Settings.tsx` · `src/pages/Login.tsx` · `src/App.tsx` · `index.html` · `HANDOVER.md` · `.env.example`
+ DB migration 8 ตัว

---

# 8. SYSTEM ARCHITECTURE

## Tech Stack

**Frontend:** Vite + React 19 + TypeScript + Tailwind v4 + react-router-dom
**แผนที่:** leaflet + react-leaflet · ไทล์ Google (ดาวเทียม/ถนน) · `polygon-clipping`
**Export:** `xlsx` (SheetJS) · `jspdf` + `jspdf-autotable` + ฟอนต์ Sarabun
**Icon:** lucide-react (ไม่ใช้ emoji)
**Backend/DB:** Supabase (Postgres) — project `fpzsvsjunjgtwfpwcbwx` (PQS_DataBase_Singapore)
**Auth:** Supabase Auth (Google + Microsoft/azure)
**Deployment:** Vercel — https://farmerinfo.vercel.app (project `sys-011_farmer_info` · ทีม `pqsteamerp02-stack`)
**Repo:** `pqsteamerp02-stack/FARMER` (private · branch `main` = production)
**External:** PQS Portal (SSO) · KPI Dashboard · OpenStreetMap Nominatim (reverse geocode)

## Data Flow

```
ผู้ใช้
  ↓  React component
useAsync (src/lib/useAsync.ts)
  ↓
src/lib/queries.ts   ← ศูนย์กลาง query ทั้งหมด (2,000+ บรรทัด)
  ↓  supabase-js (schema sys011)
PostgREST
  ↓  RLS (4 policy/ตาราง) หรือ RPC (SECURITY DEFINER + role check)
Postgres — sys011 (เขียนได้)
  └─ RPC bridge → sys022_prd.cassava_weighing (อ่านอย่างเดียว ห้ามเขียน)
  ↓
Response → state → UI
```

**Flow SSO จาก Portal:**
```
PQS Portal ── signed token (HMAC-SHA256, TTL 60s) ──> api/sso-exchange.js
  → verify timing-safe → generateLink(magiclink) + verifyOtp
  → redirect กลับ APP_URL พร้อม session ใน URL fragment (#)
```

**Flow ธงเตือนอัตโนมัติ:**
```
pg_cron (0 19 * * * UTC = ตี 2 ไทย)
  → sys011.auto_flag_stale_yards(90)
  → ปักธงลานในเครือที่เงียบ >90 วัน · ปลดธงลานที่กลับมาส่ง (เฉพาะ alert_by='auto')
```

---

# 9. IMPORTANT FILES

| File / Folder | หน้าที่ | ความสำคัญ |
|---|---|---|
| `HANDOVER.md` | คู่มือเทคนิคเต็ม — schema, SQL ที่ต้องรัน, gotcha ทุกข้อ | 🔴 High |
| `src/lib/queries.ts` | ศูนย์กลาง query/RPC ทั้งระบบ (ไฟล์ใหญ่สุด) | 🔴 High |
| `src/App.tsx` | router + `Protected` gate (login → อนุมัติ → app) | 🔴 High |
| `src/lib/permissions.ts` | `usePermissions` + role cache | 🔴 High |
| `src/pages/MapPage.tsx` | หน้าแผนที่ — logic วาด/แบ่ง/ทับแปลง ซับซ้อนสุด | 🔴 High |
| `src/components/PlotsMap.tsx` | ชั้นแผนที่ Leaflet + helper `esc()` กัน XSS | 🔴 High |
| `src/lib/geo.ts` | polygon math (haversine, clip, subtract, snap) | 🟡 Medium |
| `src/lib/importSlips.ts` | นำเข้าใบชั่ง Excel — dedup + upsert | 🟡 Medium |
| `src/lib/colors.ts` | สี + option arrays + `applyConfig` จาก Master_Config | 🟡 Medium |
| `api/sso-exchange.js` | SSO จาก Portal (ถือ service role key) | 🔴 High |
| `api/check-access.js` | Portal ถามสิทธิ์ server-to-server | 🟡 Medium |
| `supabase/functions/delete-auth-user/` | ลบบัญชี auth จริง (เช็ค Power Admin ฝั่ง server) | 🟡 Medium |
| `vercel.json` | rewrite (SPA) + security headers | 🟡 Medium |
| `.env.example` | รายการ env พร้อมคำเตือนว่าตัวไหน server-only | 🟢 Low |

---

# 10. DATABASE INFORMATION

## Database
**Provider:** Supabase (Postgres 17) — region Singapore
**Project ref:** `fpzsvsjunjgtwfpwcbwx` (ชื่อ `PQS_DataBase_Singapore`)
**Schema:** `sys011` (เขียนได้) · `sys022_prd` (ระบบชั่งจริง — **อ่านผ่าน RPC เท่านั้น ห้ามเขียน**)

> ⚠️ มี project เก่า `sptvnjtumgyipuvwikhw` (Mumbai) ยังเปิดอยู่ **ไม่ได้ใช้แล้ว** — ระวังรัน SQL ผิด project

## ปริมาณข้อมูลจริง (2026-08-22)

| ตาราง | แถว |
|---|---:|
| `farmers` | 191 |
| `plots` | 531 |
| `cycles` | 478 |
| `activities` | 4 |
| `yards` | 68 (ปักธง 21) |
| `weight_slips` | 4,882 (จับคู่ yard_id แล้ว 64) |
| `yard_price_survey` | **0** |
| `locations` | 7,498 |
| `users` | 10 approved+active |
| `sys022_prd.cassava_weighing` | 159,825 |
| `mv_cassava_norm` | 162,007 ⚠️ ค้าง |

## Important Tables

### `weight_slips`
หน้าที่: ใบชั่งที่ import จาก Excel (คนละชุดกับ sys022)
คอลัมน์สำคัญ: `slip_id` (PK) · `slip_no` (**unique index**) · `net_kg` · `yard_id` · `farmer_id` · `yard_name_match`
⚠️ **`net_kg` เป็น generated column** (`gross − tare − deduct`) — **ห้าม import คอลัมน์นี้**
(`src/lib/importSlips.ts` ไม่มี `net_kg` ใน HEADER_MAP จึงกันได้โดยโครงสร้าง)

### `plots`
คอลัมน์สำคัญ: `plot_id` (PK) · `parent_plot_id` (แปลงรอง) · `geojson` · `area_rai` · `is_active`
⚠️ soft-delete (`is_active=false`) — query ต้อง filter เอง

### `yards`
คอลัมน์สำคัญ: `buy_price_default` / `capacity_ton_day` — **เขียนจาก `addPriceSurvey` ทางเดียว**
ห้ามใส่กลับเข้า `YardInput`/`yardRow` ไม่งั้นแก้ลาน 1 ครั้งทับราคาที่สำรวจไว้หาย
`distance_km` — คิดอัตโนมัติจากสาขาใกล้สุด · ห้าม fallback เป็น 0

### `users`
คอลัมน์: `id` (= `auth.uid()`) · `role` (4 ค่า) · `status` · `active`
⚠️ **ต้องไม่มี trigger `handle_new_user`** ไม่งั้นผู้ใช้จากระบบอื่นที่แชร์ Auth เดียวกันโผล่มา

## RPC / Stored Functions (20 ฟังก์ชันใน sys011)

RPC ที่ client เรียกจริง 11 ตัว:
`get_global_stats` · `get_cassava_weighing` · `get_cassava_weighing_monthly` · `get_cassava_weighing_summary` ·
`get_cassava_weighing_for_farmer` · `get_cassava_lan_slips` · `get_cassava_lan_monthly` · `get_cassava_rankings` ·
`get_farmer_cassava` · `auto_flag_stale_yards` · `request_role`

### `auto_flag_stale_yards(p_days int)`
หน้าที่: ปัก/ปลดธงลานในเครือที่เงียบเกิน `p_days` วัน
Output: `(flagged int, unflagged int)`
เรียกจาก: `src/lib/queries.ts` (RPC-first + fallback client) และ **pg_cron รายวัน**
⚠️ guard: `current_user in ('anon','authenticated')` ต้องผ่าน `can_write()` · cron รันเป็น `postgres` จึงผ่าน

### Helper (ห้ามลืมตรึง `search_path = ''` เวลาเพิ่มใหม่)
`my_role()` · `is_active_user()` · `can_write()` · `can_delete()` · `is_power_admin()` · `no_power_admin()` ·
`norm_name()` · `pqs_norm_name()` · `_cassava_src()` (service_role เท่านั้น)

## pg_cron
| job | schedule (UTC) | คำสั่ง |
|---|---|---|
| `notify-expiring-daily` | `0 1 * * *` | http_post → `/functions/v1/notify-expiring` |
| `refresh_mv_cassava_norm` | `0 19 * * *` | `refresh materialized view sys011.mv_cassava_norm` |
| `pqs-auto-flag-yards` | `0 19 * * *` | `select sys011.auto_flag_stale_yards(90)` |

⚠️ pg_cron ใช้ **UTC** — ตี 2 ไทย = `0 19 * * *`

---

# 11. API / INTEGRATION

### `api/sso-exchange.js` (Vercel serverless)
หน้าที่: รับ signed token จาก PQS Portal → ออก Supabase session จริง
Endpoint: `GET /api/sso-exchange?token=<payloadB64>.<sigB64>`
Auth: HMAC-SHA256 กับ `FARMER_SSO_SECRET` · ตรวจ timing-safe · TTL cap 65 วิ
สถานะ: 🟢 Working
ตรวจแล้ว: ไม่มี open redirect (`APP_URL` มาจาก env) · session อยู่ใน fragment ไม่ใช่ query
⚠️ ไม่มี replay protection ภายในหน้าต่าง 60 วิ

### `api/check-access.js` (Vercel serverless)
หน้าที่: Portal ถาม server-to-server ว่า email มีสิทธิ์ไหม → ตอบ `{hasAccess}` เท่านั้น
สถานะ: 🟢 Working

### Edge Functions (Supabase · ACTIVE ทั้ง 4 · `verify_jwt=true`)
| ชื่อ | ซอร์สในรีโป | สถานะ |
|---|---|---|
| `delete-auth-user` | ✅ มี | 🟢 Working — เช็ค `is_power_admin()` ฝั่ง server ก่อนลบ |
| `register-kpi-viewer` | ✅ มี | 🟡 ใช้ JWT ระบุตัวผู้เรียก ✓ แต่ไม่เช็ค approved |
| `kpi-seller-link` | ❌ **ไม่มี** | ⚠️ NOT VERIFIED — ให้สิทธิ์ดูข้อมูลผู้ขาย ไม่เคยถูกรีวิว |
| `notify-expiring` | ❌ **ไม่มี** | ⚠️ NOT VERIFIED |

---

# 12. AUTHENTICATION & SECURITY

## Authentication Flow
```
Login (Google / Microsoft OAuth)
  ↓  Supabase Auth
session (onAuthStateChange ใน src/lib/auth.tsx)
  ↓  App.tsx <Protected>
ensureProfile() + getMyProfile()   ← ยิงขนานกัน ไม่รอเรียงแถว
  ↓
status ≠ 'approved' หรือ active=false → <PendingGate/> (เลือก role → รอ admin อนุมัติ)
  ↓
approved → เข้าแอป
```

**Login ครั้งแรก:** เลือก role → auto-provision เป็น VIEWER ใน KPI Dashboard → รอ admin อนุมัติ

## Roles / Permissions

| Role | อ่าน | เขียน | ลบ | ตั้งค่าระบบ |
|---|:-:|:-:|:-:|:-:|
| Power Admin | ✅ | ✅ | ✅ | ✅ |
| Agri | ✅ | ✅ | ❌ | ❌ |
| Sourcing | ✅ | ✅ | ❌ | ❌ |
| Audit | ✅ | ❌ | ❌ | ❌ |
| pending / rejected | ❌ | ❌ | ❌ | ❌ |

บังคับ 2 ชั้นเสมอ: **UI ซ่อนปุ่ม + DB (RLS/RPC)** — อย่าพึ่ง UI อย่างเดียว

## Security Concerns
- [x] ~~anon dump ข้อมูลทั้งระบบผ่าน matview/RPC~~ → ปิดแล้ว ยืนยันด้วยการยิงซ้ำ
- [x] ~~XSS ในชื่อแปลง/ลาน (เข้าทางไฟล์ KML)~~ → escape แล้ว
- [x] ~~`search_path` ของแกน RLS ไม่ตรึง~~ → ตรึงแล้ว
- [x] ~~แอดมินล็อกตัวเองออกได้~~ → มี guard แล้ว
- [ ] 🟡 `users.u_select` = `using(true)` — ผู้ล็อกอินคนใดก็อ่านอีเมล/role ของทุกคน
- [ ] 🟡 ไม่มี CSP ใน `vercel.json`
- [ ] 🟡 `register-kpi-viewer` ไม่เช็ค approved
- [ ] 🟡 ไม่มี log การเข้าถึงข้อมูลส่วนบุคคล (PDPA — ระบบเก็บชื่อ/เบอร์/คอลัมน์เลขบัตร-บัญชี)
- [ ] ⚠️ NOT VERIFIED — repo `pqsteamerp02-stack/PQS` เป็น private หรือไม่

**ยืนยันแล้วว่าปลอดภัย:** ไม่มี service role key / SSO secret / KPI secret ใน bundle prod (grep = 0)

---

# 13. ENVIRONMENT SETUP

## Required Environment Variables

ฝั่ง client (`.env` ในรีโป — เป็นค่าสาธารณะ ฝังใน bundle):
```env
VITE_SUPABASE_URL=
VITE_SUPABASE_PUBLISHABLE_KEY=
```

ฝั่ง server (ตั้งใน **Vercel → Settings → Environment Variables** · ห้ามใส่ในไฟล์ `.env` · ห้าม prefix `VITE_`):
```env
APP_URL=                     # URL เว็บ ใช้ redirect กลับหลัง SSO
FARMER_SSO_SECRET=           # HMAC key แชร์กับ PQS Portal
SUPABASE_URL=
SUPABASE_ANON_KEY=
SUPABASE_SERVICE_ROLE_KEY=   # ข้าม RLS ทั้งหมด อย่าให้หลุด
```

Edge Functions (`supabase secrets set KEY=value`):
```env
KPI_WEBHOOK_SECRET=          # secret ยิง webhook ไป KPI Dashboard
```

> ดูรายละเอียดพร้อมคำอธิบายใน [.env.example](.env.example)

## How To Run
```bash
npm install
npm run dev
```

## Build
```bash
npm run build
```

## Lint
```bash
npm run lint
```

---

# 14. TESTING STATUS

## Tested (ด้วย EXPLAIN ANALYZE / curl / SQL จริง)
- [x] RLS ทุก role — Power Admin `(true,true,true)` · Audit `(true,false,false)` · UPDATE ของ Audit ได้ 0 แถว
- [x] anon เข้าไม่ถึงข้อมูล — matview `42501` · RPC `[]`/`42501` · ตาราง `farmers`/`users` = `[]`
- [x] RPC ทั้งหมดคืนข้อมูลถูกต้องให้ผู้ใช้จริง (rankings 28 · weighing_jan 5,677 · monthly 6 · lan_monthly 436 · farmer_hist 248)
- [x] Data integrity — orphan 0 ทุกความสัมพันธ์ · FK 21 ตัวมี index ครบ · พิกัดอยู่ในไทยหมด
- [x] `npm run build` + `tsc -b` ผ่าน · `oxlint` 0 error
- [x] คอลัมน์/ตาราง/RPC ที่โค้ดเรียก มีจริงใน DB ครบ (missing 0)

## Not Tested
- [ ] **ไม่มี unit test / integration test / e2e เลย (0 ไฟล์)**
- [ ] ไม่เคยเปิดเบราว์เซอร์คลิกใช้จริงหลังแก้รอบ 2026-08-21
- [ ] Lighthouse / Core Web Vitals จริง
- [ ] `npm audit`
- [ ] restore จาก backup

## Failed / Needs Retest
- [ ] flow นำเข้าใบชั่ง — เพิ่งเปลี่ยนเป็น paging + upsert ยังไม่เคยรันจริง
- [ ] การออกรหัส `F-`/`P-`/`C-` — เพิ่งเปลี่ยนวิธี ยังไม่เคยสร้างข้อมูลใหม่ทดสอบ

---

# 15. DEPLOYMENT STATUS

## Development
`npm run dev` (Vite) — 🟢 ใช้งานได้

## Production
**https://farmerinfo.vercel.app** — 🟢 ใช้งานจริง
Vercel project `sys-011_farmer_info` (ทีม `pqsteamerp02-stack`) ผูกกับ `pqsteamerp02-stack/FARMER`
push เข้า `main` → auto-deploy (ยืนยันแล้ว ~20 วินาที)

⚠️ **`pqs-ten.vercel.app` (URL เดิม) ยังรันอยู่** เป็นเวอร์ชันเก่า อยู่ในบัญชี erp03 ที่เข้าไม่ได้แล้ว
→ แก้ไข/deploy/ลบ ไม่ได้ · ต้องเปลี่ยนทุกลิงก์ที่ชี้มาที่นี่ให้เป็น `farmerinfo.vercel.app`

## Deployment Platform
Vercel (auto-deploy จาก branch `main`)
`vercel.json` — SPA rewrite (ยกเว้น `/api/`) + security headers 5 ตัว (nosniff, Referrer-Policy, HSTS, X-Frame-Options, Permissions-Policy)

## Important Notes Before Deploy
- [ ] push repo ใหม่ + ต่อ Vercel เข้ากับ `pqsteamerp02-stack/PQS`
- [ ] ตรวจว่า env ฝั่ง server ครบบน Vercel (`VITE_*` เป็น build-time ต้อง redeploy ถึงมีผล)
- [ ] ถ้าย้าย Supabase project ต้องอ่านหัวข้อ "ย้าย Supabase project" ใน `HANDOVER.md` (มี 8 ข้อที่ clone ไม่ยกมาให้)

---

# 16. HANDOVER INSTRUCTIONS

1. อ่าน `PROJECT_HANDOVER.md` (ไฟล์นี้)
2. อ่าน `HANDOVER.md` — **สำคัญมาก** มี gotcha ที่เคยทำข้อมูลเสียจริง
3. ตรวจ `package.json`
4. ตรวจ Environment Variables (`.env.example`)
5. ตรวจสถานะ Database (ดูตัวเลขในข้อ 10 แล้วเทียบกับของจริง)
6. อ่าน `CURRENT WORK IN PROGRESS` (ข้อ 4)
7. อ่าน `PENDING / TODO` (ข้อ 5)
8. แก้ 🔴 High Priority ก่อน
9. ห้ามแก้โค้ดแบบสุ่มโดยไม่ตรวจสอบผลกระทบ
10. ก่อนแก้ ให้ตรวจ Code และ Data จริงเสมอ

---

# 17. NEXT RECOMMENDED ACTION

## อันดับ 1 — ตั้ง `FARMER_SSO_SECRET` + แก้ลิงก์ Portal
1. `openssl rand -base64 48` → ได้ค่าใหม่
2. ใส่เป็น `FARMER_SSO_SECRET` ที่ Vercel `sys-011_farmer_info` **และ** ที่ Portal ให้ตรงกัน → redeploy ทั้งคู่
3. แก้ tile "Farmer Info" ใน Portal ให้ชี้ `https://farmerinfo.vercel.app`

**เหตุผล:** ตอนนี้ `api/sso-exchange` กับ `api/check-access` ตอบ 500 `Server misconfigured`
คนที่กดจาก Portal ยังถูกพาไปเว็บเก่า (`pqs-ten`) และต้อง login ซ้ำ
ค่าเดิมกู้ไม่ได้เพราะอยู่ใน Vercel ของบัญชี erp03 — แต่เป็น shared secret ขอแค่สองฝั่งตรงกันก็พอ

## อันดับ 2 — ตั้ง + ซ้อม backup/restore
**เหตุผล:** มีข้อมูลจริง 159,824 ใบชั่ง + 531 แปลง + 191 เกษตรกร ยังไม่เคยทดสอบกู้คืนสักครั้ง
และเพิ่งเจอบทเรียนแล้วว่าการเสียบัญชีทำให้เข้าถึงของเดิมไม่ได้จริง

## อันดับ 3 — ดึงซอร์ส `kpi-seller-link` มารีวิว
**เหตุผล:** deploy อยู่จริงและเป็นด่านที่ให้สิทธิ์ดูข้อมูลผู้ขาย แต่ไม่มีซอร์สในรีโป
= มีโค้ดที่ควบคุมการเข้าถึงข้อมูลจริงโดยไม่มีใครเคยอ่าน และแก้ไม่ได้ถ้าพัง

---

# 18. QUICK START FOR NEXT AI / DEVELOPER

1. อ่าน `PROJECT OVERVIEW`
2. ดู `CURRENT PROJECT STATUS`
3. ดู `CURRENT WORK IN PROGRESS` ← **มีงานค้างกลางทาง (ย้าย git)**
4. ดู `KNOWN ISSUES / BUGS`
5. ดู `PENDING / TODO`
6. ตรวจโค้ดจริงก่อนแก้
7. ห้ามสรุปสถานะจากไฟล์นี้เพียงอย่างเดียว
8. หากข้อมูลในไฟล์ไม่ตรงกับโค้ด **ให้ถือว่าโค้ดและ Database จริงเป็น Source of Truth**
9. หลังทำงานเสร็จทุกครั้ง ต้องอัปเดตไฟล์นี้

## กฎเหล็กของโปรเจกนี้ (ห้ามลืม)
- **ห้ามเขียน schema `sys022_prd`** — เป็นระบบชั่งจริง อ่านผ่าน RPC เท่านั้น
- **`net_kg` เป็น generated column** — ห้าม import
- **สิทธิ์ต้องคุม 2 ชั้นเสมอ** — UI + DB
- **RLS policy ห้ามใส่ subquery ที่ query ตารางตัวเอง** → recursion 500 · ใช้ SECURITY DEFINER function
- **SECURITY DEFINER ใหม่ต้องตรึง `set search_path = ''`**
- **Leaflet ยัด string ลง `innerHTML`** — ต้อง `esc()` ค่าจากผู้ใช้เสมอ
- **ราคา/กำลังซื้อของลาน เขียนจาก `yard_price_survey` ทางเดียว**

---

# 19. CHANGELOG

| Date | What Changed | Status |
|---|---|---|
| 2026-08-24 | ย้าย repo → `pqsteamerp02-stack/FARMER` · Vercel `sys-011_farmer_info` · `farmerinfo.vercel.app` | ✅ |
| 2026-08-24 | login บังคับเลือกบัญชี (`prompt=select_account`) | ✅ |
| 2026-08-24 | refresh `mv_cassava_norm` → ตรงกับต้นทาง | ✅ |
| 2026-08-22 | สร้าง `PROJECT_HANDOVER.md` | ✅ |
| 2026-08-22 | เขียนประวัติ git ใหม่ → erp02 | ✅ |
| 2026-08-21 | Security: ปิดช่อง anon 5 ทาง · escape XSS · ตรึง search_path | ✅ |
| 2026-08-21 | Data: unique `slip_no` · import paging/upsert · แก้ลำดับวาดแปลงรอง | ✅ |
| 2026-08-21 | Perf: sargable date · plpgsql role check · force_custom_plan · RLS InitPlan | ✅ |
| 2026-08-21 | UI: toggle รัศมี · หมุดไอคอน · กรองจังหวัดหมุดลาน · ปุ่มดูแผนที่ | ✅ |
| 2026-08-21 | ธงเตือนอัตโนมัติที่ DB + pg_cron | ✅ |
| 2026-08-21 | แก้ `nn('')` คืน null + ล้างราคา ฿0 ปลอม | ✅ |
| 2026-08-20 | ย้าย DB → PQS_DataBase_Singapore | ✅ |
