# PQS PRD — Web (SYS-011) · เอกสารส่งต่อโปรเจก

ระบบสำรวจ + เก็บข้อมูลเกษตรกร/แปลง/ลานรับซื้อมันสำปะหลัง (พร้อมข่าวกรองราคาคู่แข่ง + วิเคราะห์ผลผลิตจากระบบชั่งจริง sys022)
เว็บ rebuild จากระบบเดิม (Google Apps Script) → **Vite + React + Supabase**

> **สถานะ:** ผ่าน Full Audit + แก้ Critical/High/Medium แล้ว · Production Readiness ~8.5 · ก่อน go-live ต้อง QA test ทุก role runtime + backup/monitoring

---

## 🔑 SQL ที่ต้องรันครบ (Supabase → SQL Editor) — เช็คลิสต์
รันตามลำดับ · ทั้งหมดรัน `if not exists` ซ้ำได้ไม่พัง:
1. `users.sql` — ตารางผู้ใช้ + 4 role + trigger (⚠️ **ลบ trigger `handle_new_user` + row `last_login is null`** ถ้าผู้ใช้ระบบอื่นโผล่)
2. `config_master.sql` — config PK (Master_Config)
3. `yard_price_survey.sql` · `cassava_seller_map.sql` · `cassava_yard_map.sql`
4. **RPC ปรับปรุง** — `get_cassava_weighing` (เพดาน 200k), `get_cassava_weighing_for_farmer` (map-aware), `get_cassava_lan_slips` (lan aggregate)
5. **RLS per-role** (Critical) — helper `is_active_user/can_write/can_delete` + policy ทุกตาราง (อ่าน=approved · เขียน=Power Admin/Agri/Sourcing · ลบ=Power Admin)
6. **Index FK** — 18 index (plots/cycles/activities/weight_slips/... FK + slip_date)
7. `auto_flag_stale_yards` + `norm_name` + pg_cron (ธงเตือนอัตโนมัติ) — ดูหัวข้อ 5.4
8. **สิทธิ์ DB (บังคับ)** — RLS 4 policy/ตาราง ห่อ `(select f())` + `revoke execute ... from public, anon` — ดูหัวข้อ 5.4

> ⚠️ ข้อ 8 คือสิ่งที่ปิดช่องโหว่ **anon dump ข้อมูลทั้งระบบ** ถ้า restore DB ใหม่หรือ clone project ต้องรันซ้ำเสมอ

> SQL เต็มอยู่ในประวัติแชต · ควรรวมไว้ไฟล์ `db/migrations/` แยก

---

## 1. Stack

| ส่วน | เทคโนโลยี |
|---|---|
| Frontend | Vite + React 19 + TypeScript |
| CSS | Tailwind v4 (`@tailwindcss/vite`) |
| Routing | react-router-dom |
| Backend / DB | Supabase (Postgres) — schema `sys011` (เขียนได้) + `sys022_prd` (ชั่งจริง · อ่านผ่าน RPC เท่านั้น), project ref `fpzsvsjunjgtwfpwcbwx` (PQS_DataBase_Singapore · ย้ายจาก `sptvnjtumgyipuvwikhw`) |
| Auth | Supabase Auth (Google + Microsoft/azure) |
| แผนที่ | leaflet + react-leaflet · ไทล์ Google (ดาวเทียม/ถนน) |
| polygon ops | `polygon-clipping` (แบ่งแปลง/ตัด/หด/ทับ) |
| Excel | `xlsx` (SheetJS) — นำเข้าใบชั่ง + export รายงาน |
| PDF | jsPDF + font Sarabun ไทย (`assets/fonts/`) — export รายงาน |
| Geocode | OpenStreetMap Nominatim (พิกัด → ตำบล/อำเภอ/จังหวัด) |
| สิทธิ์ | `usePermissions` (UI) + RLS/RPC (DB) — 4 role |
| Icon | lucide-react (ไม่ใช้ emoji) |

**ที่ตั้งโปรเจก:** `~/Desktop/เกษตร ใหม่/pqs-web`

---

## 2. ตั้งค่าเริ่มต้น (Setup)

### 2.1 env
ไฟล์ `.env`:
```
VITE_SUPABASE_URL=https://fpzsvsjunjgtwfpwcbwx.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=<publishable key>
```

### 2.2 รัน
```bash
npm install
npm run dev      # dev server
npm run build    # ตรวจ type + build
```

### 2.3 SQL ที่ต้องรันใน Supabase (SQL Editor) — ครั้งเดียว
ระบบส่วนล่างนี้โค้ดพร้อมแล้ว แต่ **ต้องรัน SQL ให้ตารางเกิดก่อน**:

**(A) ผู้ใช้ + สิทธิ์ (ตาราง `users`)** — ดูไฟล์ `users.sql` หรือ block ในหัวข้อ 5
**(B) Master_Config (PK ตาราง `config`)** — ให้ Settings แก้สี/ตัวเลือกได้
**(C) ราคาสำรวจ (ตาราง `yard_price_survey`)** — ประวัติราคา + กราฟเทรนด์

> **Exposed schemas:** Supabase → Settings → API → เพิ่ม `sys011` (ถ้ายังไม่มี)
> **Microsoft login:** Supabase → Auth → Providers → Azure → เปิด + ใส่ Client ID/Secret

---

## 3. ✅ ที่ทำเสร็จแล้ว

### แผนที่ / แปลง
- วาด/แก้/ลบแปลง · แก้ขอบเขต (+ บันทึกประวัติ old/new geojson)
- **แปลงหลัก/รอง** — วาดแปลงรอง, **แยกแปลง** (วาดต่อเนื่อง), promote รอง→หลัก
- **แบ่งแปลงอัจฉริยะ** (polygon-clipping): clip เข้าแปลงหลัก · snap มุม · auto-close (แตะจุดแรก) · ลากแก้มุด · แสดง %เหลือ
- **logic ทับ:** ทับรองปกติ → รองเดิมหด · ทับรอง "ขาย/โอน" (protected) → แปลงใหม่หดเอง · แปลงหลักซ้อนกันไม่ได้ (บล็อก)
- **เจ้าของสืบทอด:** แปลงรอง = เจ้าของเดียวกับหลักเสมอ · โอน/ขาย = ล็อก (แก้ได้แค่สถานะ · กลับ "ปลูก" = ปลดล็อก เจ้าของคืนหลัก)
- รหัสแปลงรองอิงหลัก (`P-001-01`)
- ที่ตั้ง auto จากพิกัด (reverse geocode) · ปีขึ้นทะเบียน default ปีปัจจุบัน
- toggle ดาวเทียม/ถนน · fullscreen · legend สี · layer ลาน/สาขา · คลิกขวา "วาดตรงนี้" · ซูมตำแหน่งผู้ใช้ · ปุ่มซิงค์สีพืช
- แผง PlotPanel: info เต็ม · วิเคราะห์พื้นที่ (แบ่งรอง/ปลูก/เสีย/แยกพืช) · รอบปลูก+ผลผลิต (แก้/ลบ) · กิจกรรม (แก้/ลบ) · ประวัติ · **ผลผลิตรายปี (ตัน + ตัน/ไร่)** · เปลี่ยนพืช · ขาย/โอน

### เกษตรกร
- CRUD · ค้นหา · sidebar เลือกเกษตรกร (ซูมไปแปลง) · **ขายไปลานไหน** + **ผลผลิตรายปี**

### ลานรับซื้อ
- CRUD + ลบ (เคลียร์ yard_id ในใบชั่ง) · เลือกเดือน · จัดอันดับลาน (tier score)
- **นำเข้าใบชั่ง (Excel)** · **นำเข้า KML** (ลาน+พิกัด)
- **จับคู่อัตโนมัติ:** ลาน/เกษตรกร (จากชื่อ) · แปลง (เกษตรกรแปลงเดียว auto, หลายแปลงเลือกเอง)
- **ธงเตือน (Part B):** ในเครือเงียบ >90 วัน → ปักธง (ทีละ/ทั้งหมด) · badge เตือน
- **ธงอัตโนมัติที่ DB:** RPC `auto_flag_stale_yards(p_days)` + **pg_cron รายวัน** (`0 19 * * *` = ตี 2 ไทย) — ปักเอง/**ปลดเอง**เมื่อลานกลับมาส่ง · แยกธงระบบ (`alert_by='auto'`) ออกจากธงที่คนปัก (ระบบไม่แตะ)
- **YardDetail:** ใบชั่งของลาน (รายเดือน) · ราคาสำรวจ (+กราฟเทรนด์) · timeline เปิด/ปิด · เป้าหมายปี · ส่งของรายเที่ยว
- **ข้อมูลสำรวจคู่แข่ง:** ราคารับซื้อ · กำลังซื้อ/วัน (กรอกที่แท็บ "ราคาสำรวจ" เท่านั้น) · ระยะบริษัท (คิดเองจากสาขาใกล้สุด)

### เทียบราคา (ข่าวกรองคู่แข่ง)
- หน้า `/price-compare`: ราคาเฉลี่ยเรา (ในเครือ) vs ทุกลาน · ไฮไลต์คู่แข่งจ่ายสูง+ใกล้ = เสี่ยงดึงเกษตรกร

### ระบบ / Master_Config
- **สี** (สถานะ/พืช/แผนที่) แก้ได้ · **ตัวเลือก** (สถานะ/พืช/กิจกรรม/เครือข่าย) เพิ่ม/ลบ/เปลี่ยนชื่อ
- **สาขา (branches)** CRUD · **พื้นที่ (locations)** เพิ่ม/ดู · **LocationSelect** dropdown จังหวัด/อำเภอ/ตำบล
- **ผู้ใช้/สิทธิ์:** 4 role (Power Admin/Agri/Sourcing/Audit) · login เลือก role เอง → รอ admin อนุมัติ/ปฏิเสธ/ลบ
- โปรไฟล์ใน sidebar (role จริง · รีเฟรช · ล้าง cache · คัดลอก token · ออกจากระบบ)

### สิทธิ์ (บังคับจริง) — `usePermissions`
- `canWrite()` = Power Admin / Agri / Sourcing (แก้/เพิ่มได้) · `canDelete` = **Power Admin เท่านั้น** · `isPowerAdmin` ล็อกเมนูตั้งค่า · **Audit = อ่านอย่างเดียว**
- คุม 2 ชั้น: UI ซ่อนปุ่ม + DB (RLS + RPC เช็ค `sys011.users`)

### Export รายงาน
- **Excel** (`exportExcel`) · **PDF** (`exportPdf` + font Sarabun ไทย)

### ใบชั่งจริง (สะพาน sys022_prd — 3 โรงงาน MUK/SKN/KAL)
- หน้า `/cassava-weighing` — อ่านใบชั่งจริงผ่าน **RPC** (`get_cassava_weighing / _summary / _monthly / _for_farmer`) · เช็คสิทธิ์ที่ sys011.users · **ไม่แตะ sys022 ตรงๆ**
- **จับคู่ fuzzy** seller_name (sys022) ↔ farmers (sys011): exact + score · ตัด "(ล.xxx)" ชื่อเล่นลานท้ายชื่อ · **preview อ่านอย่างเดียว (ยังไม่เขียนผลกลับ)**

### UI/UX
- **login + หน้าเลือกสิทธิ์:** พื้นหลัง mun.png เคลื่อน (Ken Burns) + blob แสงลอย + การ์ดกระจกโปร่ง + ปุ่ม glow + ปุ่ม Google/Microsoft มีไอคอน (สีตามโลโก้)
- **toast + confirm modal** (แทน alert/confirm ทั้งหมด) — สไตล์เว็บ
- โลโก้ PQS (SVG) ใช้ทุกหน้า · responsive · sidebar nav
- **modal รายละเอียด:** ActivityDetailModal · HistoryDetailModal · FarmerPlotsModal (คลิกดูเต็มจากตาราง/ไทม์ไลน์) · **PlotReplay** เล่นซ้ำการวาดขอบแปลง
- ซ่อน **Power Admin จากหน้าสมัคร** (กันสมัครมั่ว) — admin กำหนดเองตอนอนุมัติ
- ประวัติส่งของ: **กรองปี** (default ปีล่าสุด) + เทียบผลผลิตรายเดือนกับเดือนก่อน
- หน้าจับคู่ใบชั่งเกษตรกร: ค้นหา + แบ่งหน้า 30/หน้า

### เชื่อม PQS Portal (SSO) — `api/` (Vercel serverless)
- **`sso-exchange.js`** — รับ signed token จาก Portal (`payloadB64.sigB64`, HMAC-SHA256 กับ `FARMER_SSO_SECRET`) → verify → `generateLink(magiclink)`+`verifyOtp` → redirect กลับ `APP_URL` พร้อม session ใน URL fragment · login handoff ไม่ต้อง login ซ้ำ
- **`check-access.js`** — Portal ถาม server-to-server ก่อนโชว์ tile "Farmer Info" ว่า email มีสิทธิ์ไหม · ตอบ `{hasAccess}` เท่านั้น (ไม่ leak role) · เกณฑ์เดียวกับ gate เว็บ (`status='approved'` + `active`) · secret เทียบแบบ timing-safe

### KPI Dashboard (auto-provision)
- หลังผู้ใช้เลือก role → **สมัครเป็น VIEWER อัตโนมัติ** (ไม่รอ admin KPI) ผ่าน Edge Function `register-kpi-viewer` (webhook secret ฝั่ง server เท่านั้น · ใช้ email/ชื่อจาก JWT ไม่เชื่อ body)
- **KPI deep-link:** เปิดแท็บใหม่ (ไม่ฝัง iframe — Google auth ใน iframe = 403)

### Edge Functions (supabase/functions)
- **`delete-auth-user`** — ลบบัญชี Supabase Auth จริง (ไม่ใช่แค่ profile) · ต้อง service role · เช็คสิทธิ์ Power Admin ฝั่ง server ก่อนลบ → **ปลด P3 เดิม**
- **`register-kpi-viewer`** — ดูหัวข้อ KPI ด้านบน

### Performance / SEO (ผ่าน Lighthouse)
- **RPC-first + fallback client:** `get_cassava_rankings` (นับที่ DB จาก matview) · `get_farmer_cassava` (ประวัติเกษตรกร) — fallback เป็น client เดิมถ้า RPC/matview ไม่มี
- cache ใบชั่ง cassava 10 นาที · match panel lazy · fetch ขนาน · ตัดเรียกซ้ำ
- SEO/Best-Practices: meta description, `lang=th`, og tags, security headers, robots.txt, aria-label
- ⚠️ เคยลอง warm cache ตอน login → LCP regression 3.9s บนแผนที่ → **ถอดออกแล้ว**

### แผนที่ (เพิ่ม)
- วาด **วงรัศมีรับซื้อ** ของลาน (`radius_km` จริงจาก DB) · คลิกลานบนแผนที่เปิด modal · ปักธงผ่าน modal
- **toggle วงรัศมี 3 สถานะ** (default **ปิด**): ปิด / เฉพาะที่ชี้ (hover หมุด → วงโผล่อันเดียว) / ทั้งหมด
  > 40+ ลาน × รัศมี 10 กม. ทับกันจนอ่านไม่ออก · hover เพิ่ม/ถอด layer ผ่าน Leaflet event ตรงๆ ไม่ผ่าน React state (ไม่ re-render ทุกครั้งเมาส์ขยับ)
- **หมุดเป็นไอคอน:** ลาน = `warehouse` ในวงกลมสีตามเครือ · สาขา = `factory` วงกลมม่วง (เดิมเป็นป้ายข้อความ "สาขา" บังแผนที่)
  > Leaflet `divIcon` รับแค่ HTML → ต้อง copy path ของ lucide มาเขียน inline SVG ใช้ component ไม่ได้

---

## 4. ❌ ยังไม่ได้ทำ (Roadmap)

✅ **เสร็จแล้ว (เคยเป็น P1):** บังคับสิทธิ์ตาม role (`usePermissions`) · export Excel/PDF
✅ **เสร็จแล้ว (เคยเป็น P3):** ลบบัญชี auth จริง → Edge Function `delete-auth-user` (service role + เช็ค Power Admin ฝั่ง server)

| ลำดับ | งาน | หมายเหตุ |
|---|---|---|
| P1 | **เก็บผลจับคู่ cassava_weighing** | หน้า `/cassava-weighing` จับคู่ได้แต่ยัง**ไม่มีตารางเก็บ mapping** ฝั่ง sys011 → ต้องสร้างตาราง + เขียนผลกลับ ถึงใช้ต่อยอดได้ |
| P2 | **filter จังหวัด/ปี รวม** (global) | กรองทั้งระบบ |
| P2 | **ฟอร์มเกษตรกรเต็ม** | column มีแต่ไม่มี UI: id_card, birth_date, gender, line_id, ที่อยู่เต็ม, bank/bank_account |
| P2 | **cycles: plan_*/sold_to_*** | แผนดูแล (ปุ๋ย/วัชพืช/ยา) + ขายผลผลิตไปลาน/สาขาไหน |
| P2 | **ธงเตือนผูกราคาคู่แข่ง (เฟส D)** | ในเครือเงียบ + คู่แข่งใกล้จ่ายสูง → เตือนแรงพิเศษ |
| P3 | **offline / PWA** | สำรวจในไร่ไม่มีเน็ต (geocode + โหลดต้องเน็ต) |

---

## 5. Schema (ตารางใน sys011)

**ตารางหลัก (มีข้อมูลแล้ว):** `farmers, plots, cycles, activities, plot_history, weight_slips, yards, yard_deliveries, yard_targets, yard_history, branches, locations, config`

**ตารางที่เพิ่มใหม่ (ต้องรัน SQL):** `users`, `yard_price_survey`

**RPC สะพาน sys022 (ต้องมีใน sys011 · SECURITY DEFINER · เช็คสิทธิ์จาก users):**
`get_cassava_weighing`, `get_cassava_weighing_summary`, `get_cassava_weighing_monthly`, `get_cassava_weighing_for_farmer`, `get_farmer_cassava` (ประวัติเกษตรกร นับที่ DB), `get_cassava_lan_slips` (aggregate รายลาน), `get_cassava_rankings` (จาก **matview** — จัดอันดับ)
> ถ้า RPC เหล่านี้ไม่มี → หน้า `/cassava-weighing` จะ error · โค้ด client มี **fallback** สำหรับ `get_farmer_cassava`/`get_cassava_rankings` (ถ้า RPC/matview ไม่มี ยังทำงานได้ช้าลง) · เก็บ SQL ต้นฉบับของ RPC ไว้ต่างหาก (ผูกกับ `sys022_prd.cassava_weighing`)

**RPC/function ฝั่ง sys011 (ไม่เกี่ยว sys022):**
`auto_flag_stale_yards(p_days int)` → `(flagged, unflagged)` ปัก/ปลดธงลานในเครือที่เงียบเกิน p_days วัน (SECURITY DEFINER · ตั้ง pg_cron `pqs-auto-flag-yards` เรียกรายวัน) · `norm_name(text)` normalize ชื่อลาน/คน ให้ตรงกับ `normName()` ฝั่ง client (ตัดคำนำหน้า/`ล.`/`ลาน`/ช่องว่าง)
> `autoFlagStaleYards()` เป็น **RPC-first** — ถ้ายังไม่รัน SQL สร้าง function จะ fallback คิดฝั่ง client (ยิง `setYardAlert` ทีละลาน ช้ากว่า)

**Edge Functions (supabase/functions · Deno):** `delete-auth-user`, `register-kpi-viewer` — ต้อง deploy + ตั้ง env (`KPI_WEBHOOK_SECRET`, service role)
**API serverless (api/ · Vercel):** `sso-exchange.js`, `check-access.js` — ต้องตั้ง env `FARMER_SSO_SECRET`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_ANON_KEY`, `APP_URL`

### 5.1 users + role (รันใน SQL Editor)
```sql
create table if not exists sys011.users (
  id uuid primary key, email text, full_name text, avatar_url text, provider text,
  requested_role text,
  role text check (role in ('Power Admin','Agri','Sourcing','Audit')),
  status text default 'pending' check (status in ('pending','approved','rejected')),
  active boolean default true, last_login timestamptz,
  created_date timestamptz default now(), modified_date timestamptz
);
create index if not exists users_email_idx on sys011.users (lower(email));

create or replace function sys011.is_power_admin() returns boolean
  language sql security definer stable as $$
  select exists (select 1 from sys011.users where id=auth.uid() and role='Power Admin' and status='approved' and active); $$;
create or replace function sys011.no_power_admin() returns boolean
  language sql security definer stable as $$
  select not exists (select 1 from sys011.users where role='Power Admin' and status='approved' and active); $$;

create or replace function sys011.handle_new_user() returns trigger language plpgsql security definer as $$
begin
  insert into sys011.users (id, email, full_name, avatar_url, provider)
  values (new.id, new.email,
    coalesce(new.raw_user_meta_data->>'full_name', new.raw_user_meta_data->>'name'),
    new.raw_user_meta_data->>'avatar_url',
    coalesce(new.raw_app_meta_data->>'provider','unknown'))
  on conflict (id) do nothing; return new; end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function sys011.handle_new_user();

create or replace function sys011.request_role(p_role text) returns void language plpgsql security definer as $$
begin update sys011.users set requested_role=p_role, status='pending', modified_date=now() where id=auth.uid(); end $$;
grant execute on function sys011.request_role(text) to authenticated;

alter table sys011.users enable row level security;
grant all on sys011.users to authenticated;
drop policy if exists u_select on sys011.users;
create policy u_select on sys011.users for select to authenticated using (true);
drop policy if exists u_insert on sys011.users;
create policy u_insert on sys011.users for insert to authenticated with check (id = auth.uid());
drop policy if exists u_update on sys011.users;
create policy u_update on sys011.users for all to authenticated
  using (sys011.is_power_admin() or sys011.no_power_admin())
  with check (sys011.is_power_admin() or sys011.no_power_admin());

-- ตั้ง admin คนแรก (หลัง login รอบแรก · แก้อีเมล):
-- update sys011.users set role='Power Admin', status='approved', active=true
-- where lower(email)=lower('pqs.team.erp03@gmail.com');
```

### 5.2 config PK (Master_Config)
```sql
create table if not exists sys011.config (
  config_type text, config_key text, display_text text,
  color_code text, sort_order int, active boolean default true,
  primary key (config_type, config_key)
);
do $$ begin
  if not exists (select 1 from pg_constraint where conrelid='sys011.config'::regclass and contype='p')
  then alter table sys011.config add primary key (config_type, config_key); end if;
exception when others then null; end $$;
alter table sys011.config enable row level security;
grant all on sys011.config to authenticated;
drop policy if exists auth_all on sys011.config;
create policy auth_all on sys011.config for all to authenticated using (true) with check (true);
```

### 5.3 yard_price_survey
```sql
create table if not exists sys011.yard_price_survey (
  survey_id text primary key,
  yard_id text references sys011.yards(yard_id) on delete cascade,
  survey_date date, price_per_kg numeric, starch_pct numeric,
  capacity_ton_day numeric, surveyed_by text, source text, notes text,
  created_date timestamptz default now()
);
alter table sys011.yard_price_survey enable row level security;
grant all on sys011.yard_price_survey to authenticated;
drop policy if exists auth_all on sys011.yard_price_survey;
create policy auth_all on sys011.yard_price_survey for all to authenticated using (true) with check (true);
```

### 5.4 ธงเตือนอัตโนมัติ (auto_flag_stale_yards + pg_cron)
```sql
-- normalize ชื่อ ให้ตรงกับ normName() ฝั่ง client (ตัดคำนำหน้า/ล./ลาน/ช่องว่าง)
create or replace function sys011.norm_name(n text) returns text
language sql immutable as $$
  select lower(regexp_replace(
    regexp_replace(
      regexp_replace(
        regexp_replace(trim(coalesce(n,'')),
          '^(นางสาว|นาย|นาง|น\.?\s*ส\.?|นส\.?|เด็กชาย|เด็กหญิง|ด\.?\s*ช\.?|ด\.?\s*ญ\.?)\s*',''),
      '^ล\s*\.\s*',''),
    '^ลาน\s*',''),
  '\s+','','g'));
$$;

-- ปัก/ปลดธง: ลานในเครือที่เคยส่ง แล้วเงียบเกิน p_days วัน
create or replace function sys011.auto_flag_stale_yards(p_days int default 90)
returns table(flagged int, unflagged int)
language plpgsql security definer as $$
declare v_flag int := 0; v_unflag int := 0;
begin
  create temp table _stat on commit drop as
  select y.yard_id, max(w.slip_date) as last_slip, sum(w.net_kg)/1000.0 as tons
  from sys011.yards y
  join sys011.weight_slips w
    on w.yard_id = y.yard_id
    or (w.yard_id is null
        and sys011.norm_name(w.yard_name_match) = sys011.norm_name(y.yard_name))
  where y.network_type = 'ในเครือ' and w.slip_date is not null
  group by y.yard_id;

  update sys011.yards y set
    alert_flag = true,
    alert_reason = format('ในเครือ เงียบ %s วัน (เคยส่ง %s ตัน)',
                          current_date - s.last_slip, round(s.tons)),
    alert_date = current_date, alert_by = 'auto'
  from _stat s
  where s.yard_id = y.yard_id
    and (current_date - s.last_slip) > p_days
    and coalesce(y.alert_flag,false) = false;
  get diagnostics v_flag = row_count;

  -- ปลดเฉพาะธงที่ระบบปัก ไม่ยุ่งธงที่คนปักเอง
  update sys011.yards y set
    alert_flag = false, alert_reason = null, alert_date = null, alert_by = null
  from _stat s
  where s.yard_id = y.yard_id
    and (current_date - s.last_slip) <= p_days
    and y.alert_flag and y.alert_by = 'auto';
  get diagnostics v_unflag = row_count;

  return query select v_flag, v_unflag;
end $$;

grant execute on function sys011.norm_name(text) to authenticated;
grant execute on function sys011.auto_flag_stale_yards(int) to authenticated;

-- รันเองทุกคืน ตี 2 ไทย (pg_cron = UTC)
select cron.schedule('pqs-auto-flag-yards', '0 19 * * *',
  $$select sys011.auto_flag_stale_yards(90);$$);
```
> ชนเวลากับ job `refresh_mv_cassava_norm` (`0 19 * * *`) เหมือนกัน — งานเบาทั้งคู่ · อยากให้ matview เสร็จก่อนค่อยปักธง เลื่อนเป็น `5 19 * * *`

---

### 5.5 สิทธิ์ฝั่ง DB (RLS + GRANT) — โครงที่ถูกต้อง

**RLS: ทุกตารางใน sys011 มี 4 policy เท่านั้น** (ยกเว้น `users` ที่มีชุดของตัวเอง)
```sql
create policy sel on sys011.<table> for select to authenticated
  using ((select sys011.is_active_user()));
create policy ins on sys011.<table> for insert to authenticated
  with check ((select sys011.can_write()));
create policy upd on sys011.<table> for update to authenticated
  using ((select sys011.can_write())) with check ((select sys011.can_write()));
create policy del on sys011.<table> for delete to authenticated
  using ((select sys011.can_delete()));
```
> **ต้องห่อ `(select f())` เสมอ** — ไม่ห่อ = planner เรียก function **ต่อแถว**
> วัดจริง `weight_slips` 4,882 แถว: ไม่ห่อ 251 ms · ห่อแล้ว 3.1 ms (**82 เท่า**)
> และ **ห้ามมี policy `sel_all using(true)`** — เคยมี ทำให้ user ที่ยังไม่อนุมัติอ่านได้ทุกตาราง

**GRANT: ตัด PUBLIC ทิ้ง ไม่ใช่แค่ anon**
```sql
revoke execute on all functions in schema sys011 from public, anon;
grant  execute on all functions in schema sys011 to authenticated;
revoke all on sys011.mv_cassava_norm from anon, authenticated;   -- matview ไม่มี RLS
revoke execute on function sys011._cassava_src() from authenticated;
```
> Postgres ให้ EXECUTE กับ **PUBLIC** เป็น default (เห็นเป็น `=X/postgres` ใน `proacl`)
> `anon` เป็นสมาชิก PUBLIC → **revoke จาก anon อย่างเดียวไม่มีผล**
> เช็คได้ด้วย: `select proname, proacl::text from pg_proc ... where nspname='sys011';`

**ตรวจสิทธิ์ซ้ำได้ทุกเมื่อ** (จำลอง JWT โดยไม่ต้อง login จริง)
```sql
begin;
select set_config('request.jwt.claims',
  json_build_object('sub',(select id from sys011.users where role='Audit' limit 1)::text,
                    'role','authenticated')::text, true);
set local role authenticated;
select sys011.my_role(), sys011.can_write(), sys011.can_delete();
rollback;
```

---

## 6. โครงไฟล์ (src)

```
lib/
  supabase.ts      client (schema sys011)
  auth.tsx         AuthProvider, signInGoogle/Microsoft
  queries.ts       ★ query ทั้งหมด (แปลง/เกษตรกร/ลาน/ใบชั่ง/config/users/ผลผลิต + RPC sys022)
  permissions.ts   usePermissions (canWrite/canDelete/isPowerAdmin)
  colors.ts        สี + option arrays + applyConfig (Master_Config runtime)
  geo.ts           polygon: parseRing, snap, clip, subtract, overlap
  geocode.ts       reverse geocode (Nominatim)
  importSlips.ts / importKml.ts   นำเข้าใบชั่ง Excel / ลาน KML
  exportExcel.ts / exportPdf.ts   export รายงาน (PDF ใช้ font Sarabun)
  ui.tsx           toast + confirmDialog (modal)
  activityTemplates.ts · useAsync.ts
assets/fonts/      sarabunRegular/Bold (embed ใน PDF)
pages/
  Dashboard, Farmers, FarmerDetail, NewFarmer, MapPage, Yards, Slips(deprecated),
  Analysis, Activities, Timeline, Table, PriceCompare, CassavaWeighing, Settings, Login,
  FactoryCompare, Rankings, NotFound        ← ใหม่
components/
  Sidebar, TopStrip, Logo, AuthShell, PendingGate, Pagination, LocationSelect,
  PlotsMap, PlotPanel, PlotReplay, FarmerSidebar, FarmerForm, FarmerDeliveryHistory, FarmerPlotsModal,
  CycleForm, CycleYieldForm, ActivityForm, ActivityDetailModal, HistoryDetailModal, PlantChangeForm, TransferForm,
  YardForm, YardDetail, YardTiers, MiniMapPicker,
  ImportSlips, ImportKml, MatchPlots, MatchFuzzy, MatchCassava, MatchCassavaYard,
  ErrorBoundary, States(Skeleton/EmptyState)
App.tsx            router + Protected (gate: login → อนุมัติ → app) + ErrorBoundary + toast/confirm host

api/               ← Vercel serverless (SSO กับ PQS Portal)
  sso-exchange.js  รับ signed token → magiclink session → redirect กลับพร้อม session
  check-access.js  Portal ถาม server-to-server ว่า email มีสิทธิ์ไหม → {hasAccess}
supabase/functions/  ← Edge Functions (Deno)
  delete-auth-user       ลบบัญชี auth จริง (service role + เช็ค Power Admin)
  register-kpi-viewer    auto-provision KPI VIEWER หลังเลือก role
```

## 6.1 หน้าวิเคราะห์ (ข้อมูลจริง sys022 · ตรวจย้อนได้)
- **/price-compare** เทียบราคาคู่แข่ง (yards.buy_price_default/distance/network + yard_price_survey)
- **/factory-compare** เทียบ 3 โรงงาน (RPC `get_cassava_weighing_summary/_monthly`)
- **/rankings** จัดอันดับ เกษตรกร/ลาน/จังหวัด/ต่อไร่ (cassava_weighing + seller_map/yard_map + plots.area_rai)

---

## 7. Gotchas (จุดที่ต้องระวัง)

- **net_kg** ในใบชั่ง = generated column (gross − tare − deduct) · **ห้าม import คอลัมน์นี้** (แก้ปัญหา 78,089 ตันหายถาวร)
- RLS policy **ห้ามใส่ subquery ที่ query ตารางตัวเอง** → recursion (500) · ใช้ SECURITY DEFINER function แทน (เช่น `is_power_admin`, `no_power_admin`)
- Tailwind arbitrary: `calc(100vh-56px)` ผิด → ใช้ flex layout แทน
- Master_Config: component อ่าน option/สี **ตอน render** (ไม่ใช่ import) → เปลี่ยนตาม config ได้ · `applyConfig` โหลดตอน boot
- reverse geocode ระดับตำบล OSM ไม่เป๊ะ → ผู้ใช้แก้ได้
- mun.png ~2.6MB (พื้นหลัง login) — ถ้าโหลดช้าให้ย่อ
- แปลงรอง protected (ขาย/โอน) = ล็อก · แก้ได้แค่สถานะ
- **sys022_prd = ระบบชั่งจริง แยกต่างหาก · ห้ามเขียน** — เข้าถึงผ่าน RPC (SECURITY DEFINER) ใน sys011 เท่านั้น (`get_cassava_weighing*`) · เช็คสิทธิ์ที่ sys011.users · RPC เหล่านี้ต้องมีจริงใน DB ไม่งั้นหน้า /cassava-weighing พัง
- สิทธิ์ต้องคุม **2 ชั้น** เสมอ: UI (`usePermissions` ซ่อนปุ่ม) + DB (RLS) — อย่าพึ่ง UI อย่างเดียว
- export PDF ภาษาไทยต้อง embed font Sarabun (jsPDF ไม่มี glyph ไทย default)
- **RPC `get_cassava_weighing` cap ~1000 แถว/ครั้ง** (order desc + limit) → ดึงทั้งปีทีเดียว = เดือนเก่าหาย · ต้องดึง**รายเดือน** หรือใช้ RPC aggregate (`get_cassava_lan_slips`, `_summary`, `_monthly`)
- **RPC cap ยังกระทบ** `getCassavaWeighing({limit:200000})` (ชุดเต็ม preview/ranking) — ถ้าข้อมูล > 200k ต้องแก้ RPC เพดาน หรือทำ aggregate RPC เพิ่ม
- `getMyRole/getUsers` filter `last_login not null` → กัน user จากระบบอื่นที่แชร์ Auth เดียวกัน · **ต้องลบ trigger `handle_new_user`** (ไม่งั้นทุกคนที่สมัคร Auth project นี้โผล่)
- **soft-delete** เกษตรกร/แปลง (is_active=false) ไม่ hard-delete → กัน orphan · query ต้อง filter is_active
- **`slip_no` มี unique index แล้ว** (`weight_slips_slip_no_uniq`) — dedup ตอน import พึ่ง client อย่างเดียวไม่ได้ · `importSlips` ไล่อ่าน `slip_no` ทีละหน้าด้วย `.range()` จนครบ + `upsert onConflict:'slip_no' ignoreDuplicates` ให้ DB ตัดสินซ้ำ · **ห้ามกลับไปใช้ `select('slip_no')` ลอยๆ ไม่มี range**
- **ออกรหัส (F-/P-/C-/A-) ใช้ `order desc + limit 1`** ห้ามดึงคอลัมน์รหัสทั้งตารางมาหา max ฝั่ง JS — ถ้า API คืนแถวไม่ครบ max จะผิดแล้วออกรหัสซ้ำของเดิม · ยังมีโอกาสชนถ้ากดพร้อมกัน 2 แท็บ (ทางแก้จริงคือย้ายไป sequence/trigger ที่ DB)
- **Leaflet ยัด string ลง `innerHTML`** — `bindPopup/bindTooltip/divIcon` ต้อง `esc()` ค่าที่มาจากผู้ใช้เสมอ ([PlotsMap.tsx](src/components/PlotsMap.tsx) มี helper `esc` ให้แล้ว) · ทางเข้าที่แย่สุดคือชื่อจากไฟล์ **KML ที่ import เข้ามา** ไม่ใช่แค่คนในระบบพิมพ์
- **วาดแปลงรอง: สร้างแปลงใหม่ก่อน แล้วค่อยหดแปลงพี่น้อง** — ห้ามสลับ ถ้าหดก่อนแล้ว `createPlot` ล้ม พื้นที่เกษตรกรหายเงียบๆ (กู้ได้จาก `plot_history` แต่ไม่มี UI) · `catch` ต้อง `setReloadKey` ให้แผนที่ตรงกับ DB
- **SECURITY DEFINER ต้อง `set search_path = ''`** — `can_write/can_delete/is_active_user/my_role` ตรึงแล้ว ถ้าเพิ่มฟังก์ชันใหม่ต้องตรึงด้วย ไม่งั้นโดน search_path hijack
- **⚠️ ยังยืนยันไม่ได้:** PostgREST cap แถวจริงเป็นเท่าไร (`authenticator` ไม่ได้ตั้ง `pgrst.db_max_rows` · ทดสอบตรงไม่ได้เพราะ anon โดน RLS ทุกตาราง) · โค้ดที่แก้ไปทั้งหมดทำให้ **ไม่ต้องพึ่งคำตอบข้อนี้** แล้ว (unique index + paging + order/limit)
- **RPC ที่เป็น SECURITY DEFINER = ข้าม RLS → ต้องเช็คสิทธิ์ในตัว function เอง** (`sys011.my_role() is not null` สำหรับอ่าน · `can_write()` สำหรับเขียน) · เคยหลุด 4 ตัว (`get_cassava_rankings`, `get_farmer_cassava`, `_cassava_src`, `auto_flag_stale_yards`) → **anon ที่ใช้แค่ publishable key จาก bundle สาธารณะ ดึงชื่อเกษตรกรจริง + ยอดตัน + dump matview 162,007 แถวได้** · ทดสอบซ้ำได้ด้วย `curl` + apikey โดยไม่ต้อง login
- **`plan_cache_mode = force_custom_plan`** จำเป็นกับ function ที่เอา parameter ไป gate index/filter — generic plan fold ค่า parameter ไม่ได้เลยเลือกแผนแย่ · วัดจริง `get_cassava_rankings(2026)` 547 ms → 76 ms · `get_cassava_lan_monthly(2026)` 710 ms → 42 ms (body เดียวกันใส่ค่าคงที่ = 43 ms)
- **`where extract(year from col) = X` ทำให้ index ตาย** — ต้องเขียนเป็นช่วงวันที่ `col >= make_date(y,1,1) and col < make_date(y+1,1,1)` · วัดจริง 9,664 ms → 462 ms
- **`my_role()` ห้ามอยู่ใน `WHERE` ของ SQL function** — planner inline แล้วเรียกต่อแถว (~20k ครั้ง/query) · ใช้ plpgsql เช็คครั้งเดียวก่อน `return query` แทน · 1,095 ms → 62 ms
- **`auto_flag_stale_yards` มี guard แยก 2 ทาง** — เรียกผ่าน PostgREST (`current_user in ('anon','authenticated')`) ต้องมี `can_write()` · เรียกจาก pg_cron (รันเป็น `postgres`) ผ่านได้ · **ห้ามใช้ `can_write()` เดี่ยวๆ เป็น guard** ไม่งั้น cron รายคืนพัง (auth.uid() เป็น null)
- **Vercel มี 2 บัญชี / Supabase มี 2 project** — `pqs-ten.vercel.app` อยู่คนละบัญชีกับ `pqsteamerp02-stack` · DB ที่ใช้จริงคือ **Singapore `fpzsvsjunjgtwfpwcbwx`** ส่วน Mumbai `sptvnjtumgyipuvwikhw` เป็นซากเก่า · **เช็คชื่อ project มุมซ้ายบนก่อนกด Run ทุกครั้ง** เคยรัน SQL ลงตัวเก่าแล้วนึกว่าสำเร็จ
- **`nn('')` เคยคืน `0` ไม่ใช่ `null`** (`Number('')===0` และ `0>=0` ผ่านเงื่อน) → ช่องที่ **ไม่ได้กรอก** ถูกเซฟเป็น 0 · ทำให้ `/price-compare` เห็นลานราคา ฿0 ปลอมทั้งกระดาน ค่าเฉลี่ยในเครือถูกถ่วงต่ำ `danger` ติดธงมั่ว · แก้แล้ว (`'' / null → null`) แต่ **ข้อมูลเก่าที่เป็น 0 ต้องล้างด้วย SQL แยก** (`nullif(col,0)`) โค้ดไม่ล้างย้อนหลังให้
- **ราคา/กำลังซื้อของลาน เขียนจาก `yard_price_survey` ทางเดียว** — `addPriceSurvey` sync `buy_price_default`+`capacity_ton_day` กลับเข้า `yards` เอง · **ห้ามใส่ 2 ช่องนี้กลับเข้า `YardInput`/`yardRow`** ไม่งั้นแก้ลาน 1 ครั้งทับราคาที่สำรวจไว้หาย (ยังไม่มีประวัติให้กู้)
- **`distance_km` คิดเองจากสาขาใกล้สุด** (haversine ใน `YardForm`) ทุกครั้งที่พิกัดเปลี่ยน · พิมพ์ทับได้แล้วหยุด auto · **ไม่มีพิกัดสาขา → ปล่อยว่าง ห้าม fallback เป็น 0** (ระยะ 0 = ลานอยู่ที่บริษัท = `/price-compare` จัดเป็นคู่แข่งอันตรายสุดทุกลาน) · `branches` **ไม่มีคอลัมน์ province** — จับสาขาด้วยระยะจริงเท่านั้น
- **ธง auto เทียบกับ `current_date`** — ถ้าใบชั่งชุดล่าสุดเก่ากว่า 90 วัน ลานในเครือ **ทุกลาน** จะติดธงพร้อมกัน (สัญญาณคือ "ข้อมูลเก่า" ไม่ใช่ "ลานเงียบ") · import ใบชั่งให้ทันแล้วรัน `select sys011.auto_flag_stale_yards(90);` ธงที่ไม่จริงจะหลุดเอง
- **ลานชื่อซ้ำได้ = กิจการเดียวหลายจุดรับซื้อ** (เจ้าของ+เบอร์เดียวกัน เช่น `ล.ทรัพย์สกุล` 4 จุด · `ดงหลวง ควอลิตี้ สตาร์ช` 9 จุด) — **ไม่ใช่ข้อมูลซ้ำ ห้ามยุบ** · แต่ระบบยังไม่มี `company_id` → `/price-compare` นับเป็นคู่แข่งหลายราย · `/rankings` ยอดกระจาย · `autoMatchSlips` จับชื่อแล้วเลือกไม่ถูก
- **จับคู่ใบชั่งยังไม่ได้ทำ** — `weight_slips.yard_id` ว่างทั้ง 4,882 ใบ (แต่ `yard_name_match` มี ~3,253 ใบ → Part B ยังทำงานผ่านชื่อได้)
- **SSO/KPI secret ต้องอยู่ฝั่ง server เท่านั้น** (`FARMER_SSO_SECRET`, `KPI_WEBHOOK_SECRET`, service role key) — ห้ามหลุดเข้า client bundle (`VITE_*`) · edge/api อ่านจาก JWT ผู้เรียกเอง ไม่เชื่อค่าใน body → กันปลอมแทนคนอื่น
- **KPI embed ห้ามใช้ iframe** — Google auth ใน iframe = 403 · ต้องเปิดแท็บใหม่
- **get_cassava_rankings ผูก matview** — ถ้าไม่มี matview RPC จะ timeout → client มี fallback แต่ช้า · ต้อง refresh matview เป็นรอบ
- warm cache ตอน login เคยทำ **LCP regression 3.9s** บนแผนที่ → อย่าเอากลับมาโดยไม่วัด Lighthouse ก่อน

### ⚠️ ย้าย Supabase project (เช่น clone ไป region ใหม่) — สิ่งที่ pg_dump/clone **ไม่ยกมา** ต้องทำเอง
บทเรียนจากย้าย Mumbai(`sptvnjtumgyipuvwikhw`) → Singapore(`fpzsvsjunjgtwfpwcbwx`):
1. **key เก่าติด bundle** — Vite อ่าน `.env` ใน repo ตอน build · ถ้า repo commit key เก่าไว้ = bundle prod ได้ key เก่าทับ Vercel dashboard env → **401 ทุก request** · แก้: commit `.env` ค่าใหม่ + redeploy
2. **role `authenticator` override `pgrst.db_schemas`** ชนะ dashboard "Exposed schemas" → เปิด schema ใน dashboard ไม่พอ · แก้: `alter role authenticator set pgrst.db_schemas = '...,sys011,...'; notify pgrst,'reload schema';`
3. **EXECUTE grant หาย** — function ทั้ง schema เรียกไม่ได้ (42501 permission denied) แม้ login · แก้: `grant usage on schema sys011 to authenticated,anon; grant execute on all functions in schema sys011 to authenticated;`
4. **matview ว่าง** — clone ยก definition ไม่ยก data · แก้: `refresh materialized view sys011.mv_cassava_norm;` + ตั้ง pg_cron ใหม่ (cron.job ไม่ยกมา · ⚠️ pg_cron ใช้ **UTC** — ตี 2 ไทย = `0 19 * * *`)
5. **auth.users uuid ไม่ตรง** — `sys011.users.id` อ้าง auth.uid() · clone เก็บ uuid เก่า · คน login โปรเจกใหม่ได้ uuid ใหม่ → โปรไฟล์ไม่แมตช์ = pending + แถวซ้ำ · แก้: remap ตาม email `update sys011.users u set id=a.id from auth.users a where lower(u.email)=lower(a.email) and u.id<>a.id;` (ทำหลังแต่ละคน login) + ลบแถว clone เก่า
6. **OAuth callback** — project ใหม่ = callback ใหม่ `https://<ref>.supabase.co/auth/v1/callback` ต้องเพิ่มใน Google/Azure OAuth client (client ที่ Supabase ใช้จริง · ระวังอยู่คนละ Google project/บัญชี) · redirect_uri_mismatch = ยังไม่เพิ่ม
7. **Edge Functions + secrets** — deploy ใหม่ (`supabase functions deploy`) + ตั้ง `KPI_WEBHOOK_SECRET` · SUPABASE_URL/ANON/SERVICE Supabase ใส่ auto
8. **Vercel env** — VITE_* (build-time · ต้อง redeploy) + api/ SSO secrets

---

## 7.1 ✅ ผลตรวจสิทธิ์ (ทดสอบจริงด้วยการจำลอง JWT · 2026-08-21)

| บทบาท | อ่าน | เพิ่ม/แก้ | ลบ | ผลทดสอบ |
|---|:-:|:-:|:-:|---|
| Power Admin (6 คน) | ✓ | ✓ | ✓ | ตามเจตนา |
| Sourcing (3 คน) | ✓ | ✓ **update 1 แถว** | ✗ **delete 0 แถว** | ตามเจตนา |
| Audit (1 คน) | ✓ | ✗ **update 0 แถว** | ✗ | `can_write=false, can_delete=false` |
| pending / ยังไม่อนุมัติ | ✗ **ทุกตาราง 0 แถว** | ✗ | ✗ | แต่ยัง `insert` โปรไฟล์ตัวเอง + `request_role()` ได้ = สมัครใหม่ไม่พัง |
| anon (publishable key) | ✗ | ✗ | ✗ | ทุก RPC ตอบ `42501 permission denied` |

**Flow สมัครใหม่ทดสอบครบวงจรแล้ว:** login → `insert users` (ensureProfile) → อ่านโปรไฟล์ตัวเอง → `request_role('Sourcing')` → `requested_role=Sourcing, status=pending` ✓

---

## 8. Flow สำคัญ

**Loop สำรวจ → ผลผลิตจริง:**
```
วาดแปลง → เปิดรอบปลูก → import ใบชั่ง Excel
→ จับคู่ ลาน/เกษตรกร → จับคู่แปลง
→ ผลผลิตจริง (ตัน/ไร่ ต่อปี ต่อแปลง/เกษตรกร)
```

**Login ครั้งแรก:**
```
Google/Microsoft → เลือก role → รอ admin อนุมัติ (บล็อก)
→ admin (Settings → ผู้ใช้) อนุมัติ → เข้าได้
```

---

_อัปเดตล่าสุด: 2026-08-21 (รอบ 3) · readiness audit: unique `slip_no` + import paging/upsert · ออกรหัสด้วย order/limit · escape XSS ในแผนที่ · สลับลำดับสร้าง/หดแปลงรอง · ตรึง search_path แกน RLS · guard กันแอดมินล็อกตัวเอง · Login error handling_
_ก่อนหน้า: 2026-08-21 (รอบ 2) · **ปิดช่องโหว่ anon 4 จุด** (matview + 3 RPC ไม่เช็คสิทธิ์ + PUBLIC grant) · RLS รวมเหลือ 4 policy/ตาราง ห่อ `(select f())` · perf: sargable date range + plpgsql role check + force_custom_plan · Login แสดง error เมื่อ OAuth ล้ม_
_ก่อนหน้า: 2026-08-21 · แก้ `nn('')` คืน null (ราคา ฿0 ปลอม) · ราคา/กำลังซื้อเขียนจาก survey ทางเดียว · `distance_km` auto จากสาขาใกล้สุด · แผนที่ toggle วงรัศมี + หมุดเป็นไอคอน · ธงเตือน auto ที่ DB (`auto_flag_stale_yards` + pg_cron)_
_ก่อนหน้า: 2026-08-20 · ย้าย DB → PQS_DataBase_Singapore (`fpzsvsjunjgtwfpwcbwx`) · perf หน้ารวม (RPC get_global_stats + cache) · SSO Portal + KPI auto-provision + Edge Functions + modal รายละเอียด · schema `sys011` (+ `sys022_prd` bridge)_
