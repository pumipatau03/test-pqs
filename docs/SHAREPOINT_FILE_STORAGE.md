# คู่มือ: ให้แอปเก็บไฟล์ใน SharePoint กลาง "PQS Apps"

> สำหรับทีมพัฒนา PQS · อัปเดต 8 ต.ค. 2569
> ใช้ได้กับทุกแอปที่ต้องเก็บไฟล์ (ไฟล์แนบ, รูปถ่าย, เอกสารประกอบ) ไม่ต้องสร้างแอป Entra หรือรหัสลับใหม่ต่อแอป

---

## 1. ภาพรวม

```
SharePoint ไซต์ PQS Apps (pqstarch.sharepoint.com/sites/PQSApps)
├─ ไลบรารี SYS006  "SYS-006 ไฟล์แนบขนส่ง"
│   ├─ /PQS-PL/ …            ← PRD
│   └─ /PQS-PL-DEMO/ …       ← DEMO
├─ ไลบรารี SYS011  "SYS-011 ใบสมัครโครงการ"
│   └─ /MandeeMukdahan/MD-0001/MD-0001_idcard.jpg
└─ ไลบรารีของแอปถัดไป …
```

**กติกา: แยกไลบรารีตามแอปก่อน → โฟลเดอร์ราก → แล้วค่อยแตกโฟลเดอร์ย่อยตามงานของแอป** (เช่น ต่อเลขเอกสาร / ต่อใบสมัคร)

| ส่วน | อยู่ที่ไหน | หมายเหตุ |
|---|---|---|
| ไซต์ | https://pqstarch.sharepoint.com/sites/PQSApps | ทีมไซต์แบบส่วนตัว · เจ้าของ: kisdsana_wad@pqstarch.com |
| แอป Entra | `PQS-SharePoint-Files` · Client ID `7bba9ad9-87d6-4994-93c1-6343a4ec5bd0` | Graph **Application** permission `Sites.Selected` + สิทธิ์ **write เฉพาะไซต์ PQS Apps** |
| ค่าการเชื่อมต่อ + รหัสลับ | Supabase `fpzsvsjunjgtwfpwcbwx` → `sys011.integration_settings` + **Supabase Vault** | ตั้ง/ต่ออายุได้ที่หน้าเว็บ (ข้อ 6) · รหัสลับอ่านได้เฉพาะ service role |
| ที่วางไฟล์ของแต่ละแอป | ตาราง `sys011.integration_app_targets` | 1 แถว = 1 แอป/ฟีเจอร์ (ไลบรารี + โฟลเดอร์ราก) |
| หน้าตั้งค่า | https://farmerinfo.vercel.app/settings?tab=integrations (Power Admin) | แก้ค่า · วางรหัสลับ · ทดสอบการเชื่อมต่อ · ดูวันหมดอายุ |

**ข้อดี:** ต่ออายุรหัสลับที่หน้าเดียว → ทุกแอปที่อ่านค่ากลางได้ค่าใหม่ภายใน 1 นาที · ระบบเตือน Power Admin ล่วงหน้า 30 วันก่อนหมดอายุ

ค่าอ้างอิง (ไม่ใช่ความลับ):

| | ค่า |
|---|---|
| Tenant ID | `dcdfb43f-400f-42a0-9889-492bdcbf4c56` |
| Site (รูปแบบ Graph) | `pqstarch.sharepoint.com:/sites/PQSApps` |
| Graph site id | `pqstarch.sharepoint.com,2b998c5a-c898-4743-84c0-a86ceed75793,d407f90a-f46a-4127-a1e0-1e28f1e797b9` |

ตอนนี้มีแถวในตาราง `integration_app_targets`:

| app_code | ไลบรารี | โฟลเดอร์ราก | อ่านค่ากลางแล้ว |
|---|---|---|---|
| `SYS011-ENROLL` | SYS011 | /MandeeMukdahan | ✅ (farmerinfo · รูปบัตรใบสมัคร) |
| `SYS011-ATTACH` | SYS011 | /Attachments | ✅ (farmerinfo · ไฟล์แนบเกษตรกร/ลาน/แปลง/กิจกรรม/ใบสมัคร · ≤ 10 ไฟล์ต่อรายการ) |
| `SYS006-ATTACH` | SYS006 | /PQS-PL | ⏳ โค้ดอยู่ branch `feat/sharepoint-central-config` ของ sys006-web |
| `SYS006-ATTACH-DEMO` | SYS006 | /PQS-PL-DEMO | ⏳ เช่นเดียวกัน |

---

## 2. เพิ่มแอปใหม่ — Checklist

- [ ] **2.1 ขอไลบรารี** ในไซต์ PQS Apps (แจ้งพี่ตั้ม/ผู้ดูแลไซต์ หรือ Site Owner สร้างเอง)
  - ชื่อ URL ใช้รหัสระบบ ภาษาอังกฤษ ไม่มีช่องว่าง เช่น `SYS007`, `SYS024`
  - ชื่อที่แสดงเป็นภาษาไทยได้ เช่น "SYS-007 เอกสารต่ออายุ"
  - เปิด Versioning · ถ้าเก็บข้อมูลส่วนบุคคล (บัตรประชาชน ฯลฯ) ให้ **ตัดสิทธิ์สืบทอด** ให้เห็นเฉพาะทีมที่เกี่ยวข้อง
- [ ] **2.2 เพิ่มแถวในตาราง** `sys011.integration_app_targets` (ข้อ 3)
- [ ] **2.3 เขียนโค้ดฝั่ง server** อ่านค่ากลาง + อัปโหลด (ข้อ 4) — **ห้ามเรียกจาก browser**
- [ ] **2.4 เก็บ `itemId` ของไฟล์ในฐานข้อมูลของแอป** (ไม่ใช่ webUrl) แล้วขอลิงก์ดาวน์โหลดชั่วคราวตอนเปิดดู
- [ ] **2.5 ทดสอบ** อัปโหลด + เปิดไฟล์จริง 1 ไฟล์ (ข้อ 7)
- [ ] **2.6 ตั้ง `reads_central = true`** ให้แถวของแอป (หน้าตั้งค่าจะขึ้นสีเขียว "ต่ออายุที่นี่ที่เดียว")

> ไม่ต้องสร้างแอป Entra ใหม่ · ไม่ต้องสร้างรหัสลับใหม่ · ไม่ต้องตั้ง env SharePoint ในแต่ละแอป

---

## 3. เพิ่มแถวที่วางไฟล์ (SQL — รันโดยผู้ดูแลฐานข้อมูล)

```sql
insert into sys011.integration_app_targets (app_code, app_name, library, root_folder, used_for, reads_central)
values ('SYS007-DOCS', 'SYS-007 DocAlert · เอกสารต่ออายุ', 'SYS007', '/PRD',
        'ไฟล์สแกนเอกสาร · โฟลเดอร์ย่อยต่อเลขเอกสาร', false);
```

- `app_code` ตั้งรูปแบบ `SYSxxx-<ฟีเจอร์>` และเติม `-DEMO` ถ้ามีฝั่ง DEMO แยก (ใช้ไลบรารีเดียวกัน แยกโฟลเดอร์ราก เช่น `/PRD` กับ `/DEMO`)
- แก้ไลบรารี/โฟลเดอร์รากภายหลังได้ที่หน้าตั้งค่า (ส่วน "ที่วางไฟล์ของแต่ละแอป")

---

## 4. โค้ดฝั่ง server (Node / Next.js / Vercel function)

ต้องมี env ของ Supabase ฝั่ง server อยู่แล้ว: `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`

### 4.1 อ่านค่ากลาง (cache 60 วิ)

```ts
import { createClient } from '@supabase/supabase-js'

const APP_CODE = 'SYS007-DOCS' // แถวของแอปใน sys011.integration_app_targets

type SpConfig = { tenantId: string; clientId: string; clientSecret: string; site: string; library: string; rootFolder: string }
let cfgCache: { at: number; cfg: SpConfig | null } | null = null

export async function spConfig(): Promise<SpConfig | null> {
  if (cfgCache && cfgCache.at > Date.now() - 60_000) return cfgCache.cfg
  const admin = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } })
  const { data, error } = await admin.schema('sys011').rpc('get_integration_target_server', { p_app_code: APP_CODE })
  if (error) console.error('sharepoint config', error)
  const r = Array.isArray(data) ? data[0] : null
  const cfg = r?.client_id && r?.client_secret
    ? { tenantId: r.tenant_id, clientId: r.client_id, clientSecret: r.client_secret, site: r.site, library: r.library, rootFolder: r.root_folder || '/' }
    : null
  cfgCache = { at: Date.now(), cfg }
  return cfg // null = ยังไม่ได้ตั้งค่า → แอปควรปิดฟีเจอร์อัปโหลด หรือ fallback ที่เก็บอื่น
}
```

> `get_integration_target_server` เรียกได้ **เฉพาะ service role** (authenticated/anon ถูกปฏิเสธ) — ห้ามเอา service role key ไปไว้ฝั่ง browser

### 4.2 ขอ token + หา drive id ของไลบรารี

```ts
const GRAPH = 'https://graph.microsoft.com/v1.0'
let tokenCache: { key: string; token: string; exp: number } | null = null
let driveCache: { key: string; id: string } | null = null

async function graphToken(c: SpConfig): Promise<string> {
  const key = `${c.clientId}|${c.clientSecret}` // เปลี่ยน secret = ขอใหม่
  if (tokenCache?.key === key && tokenCache.exp > Date.now() + 60_000) return tokenCache.token
  const res = await fetch(`https://login.microsoftonline.com/${c.tenantId}/oauth2/v2.0/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: c.clientId, client_secret: c.clientSecret, scope: 'https://graph.microsoft.com/.default', grant_type: 'client_credentials' }),
  })
  if (!res.ok) throw new Error('Microsoft token failed: ' + res.status) // ดูข้อ 8
  const d = await res.json()
  tokenCache = { key, token: d.access_token, exp: Date.now() + d.expires_in * 1000 }
  return d.access_token
}

async function driveId(c: SpConfig, token: string): Promise<string> {
  const key = `${c.site}|${c.library}`
  if (driveCache?.key === key) return driveCache.id
  const res = await fetch(`${GRAPH}/sites/${c.site}:/drives?$select=id,webUrl`, { headers: { Authorization: `Bearer ${token}` } })
  if (!res.ok) throw new Error(`เปิดไซต์ไม่ได้ (${res.status})`)
  const hit = (await res.json()).value.find((x: any) => decodeURIComponent(x.webUrl).replace(/\/+$/, '').endsWith('/' + c.library))
  if (!hit) throw new Error(`ไม่พบไลบรารี ${c.library}`)
  driveCache = { key, id: hit.id }
  return hit.id
}
```

### 4.3 อัปโหลด (ไฟล์ < 4MB)

```ts
const safe = (s: string) => s.replace(/[<>:"/\\|?*#%\u0000-\u001f]/g, '_').replace(/[.\s]+$/, '').trim() || '_'

export async function uploadFile(subfolder: string, fileName: string, buf: Buffer, contentType: string) {
  const c = await spConfig(); if (!c) throw new Error('SharePoint ยังไม่ได้ตั้งค่า')
  const token = await graphToken(c)
  const drive = await driveId(c, token)
  const parts = [...c.rootFolder.split('/'), ...subfolder.split('/')].filter(Boolean).map(safe)
  const path = '/' + [...parts, safe(fileName)].map(encodeURIComponent).join('/')
  const res = await fetch(`${GRAPH}/drives/${drive}/root:${path}:/content?@microsoft.graph.conflictBehavior=rename`, {
    method: 'PUT', headers: { Authorization: `Bearer ${token}`, 'Content-Type': contentType }, body: new Uint8Array(buf),
  })
  if (!res.ok) throw new Error(`อัปโหลดไม่สำเร็จ (${res.status}): ${(await res.text()).slice(0, 200)}`)
  const d = await res.json()
  return { itemId: d.id as string, name: d.name as string, size: d.size as number } // เก็บ itemId ใน DB ของแอป
}
```

- โฟลเดอร์ย่อยที่ยังไม่มี **Graph สร้างให้อัตโนมัติ** ตอนอัปโหลด
- ไฟล์ ≥ 4MB ใช้ upload session (`createUploadSession` · ส่งเป็นชิ้น ขนาดชิ้นต้องเป็นทวีคูณของ 320 KiB) — ดูตัวอย่างใน sys006-web `lib/sharepoint.ts`
- `conflictBehavior=rename` = ชื่อซ้ำจะได้ชื่อใหม่ ไม่ทับไฟล์เดิม

### 4.4 เปิดดูไฟล์ — ลิงก์ชั่วคราว

```ts
export async function downloadUrl(itemId: string): Promise<string> {
  const c = await spConfig(); if (!c) throw new Error('SharePoint ยังไม่ได้ตั้งค่า')
  const token = await graphToken(c)
  const drive = await driveId(c, token)
  const res = await fetch(`${GRAPH}/drives/${drive}/items/${encodeURIComponent(itemId)}?$select=id,@microsoft.graph.downloadUrl`, { headers: { Authorization: `Bearer ${token}` } })
  if (!res.ok) throw new Error('ไม่พบไฟล์ ' + res.status)
  return (await res.json())['@microsoft.graph.downloadUrl'] // ใช้ได้ ~1 ชม. ไม่ต้องล็อกอิน Microsoft
}
```

- **ตรวจสิทธิ์ผู้ใช้ฝั่ง server ก่อนคืนลิงก์ทุกครั้ง** (เช่น ดู JWT ของ Supabase แล้วเช็ก role ในตาราง users ของแอป)
- ลิงก์นี้ใครได้ไปก็เปิดได้จนหมดอายุ → อย่าเก็บลงฐานข้อมูล/ส่งต่อ ขอใหม่ทุกครั้งที่เปิด

### 4.5 GAS (Google Apps Script)

เก็บ `SUPABASE_URL` + service role key ใน Script Properties (ห้ามใส่ในโค้ด) แล้วเรียก RPC เดียวกัน:

```js
function spConfig_(appCode) {
  var p = PropertiesService.getScriptProperties();
  var res = UrlFetchApp.fetch(p.getProperty('SUPABASE_URL') + '/rest/v1/rpc/get_integration_target_server', {
    method: 'post', contentType: 'application/json', muteHttpExceptions: true,
    headers: { apikey: p.getProperty('SUPABASE_SERVICE_KEY'), Authorization: 'Bearer ' + p.getProperty('SUPABASE_SERVICE_KEY'), 'Content-Profile': 'sys011' },
    payload: JSON.stringify({ p_app_code: appCode })
  });
  var rows = JSON.parse(res.getContentText());
  return rows && rows[0] && rows[0].client_secret ? rows[0] : null;
}
```

จากนั้นขอ token / อัปโหลดด้วย `UrlFetchApp` ตามข้อ 4.2–4.3 (cache token ใน `CacheService` ได้ ~50 นาที)

---

## 5. กฎความปลอดภัย / PDPA

1. **รหัสลับอยู่ที่เดียว** (Vault) — ห้ามใส่ใน repo, frontend, `.env` ที่ commit, แชต หรือภาพหน้าจอ
2. **อัปโหลด/ขอลิงก์ทำฝั่ง server เท่านั้น** · ตรวจสิทธิ์ผู้ใช้ก่อนทุกครั้ง
3. ไฟล์ที่มีข้อมูลส่วนบุคคล:
   - ไลบรารีของแอปนั้น **ตัดสิทธิ์สืบทอด** ให้คนเห็นเท่าที่จำเป็น
   - ห้ามสร้างลิงก์แชร์แบบ "Anyone with the link"
   - ผู้ใช้ role **Audit (SC)** (ผู้ตรวจสอบแบบจำกัด PDPA) **ต้องไม่ได้รับลิงก์ไฟล์ที่มีข้อมูลส่วนบุคคล** — เช็ก `sys011.is_audit_sc()` / role ก่อนคืนลิงก์
4. แอป Entra มีสิทธิ์ **เฉพาะไซต์ PQS Apps** (Sites.Selected) — ถ้าต้องเก็บที่ไซต์อื่น ต้องให้สิทธิ์ไซต์นั้นเพิ่ม (แจ้งผู้ดูแล) ห้ามขอ `Sites.ReadWrite.All`

---

## 6. ต่ออายุรหัสลับ (ทุก ~24 เดือน · ระบบเตือน 30 วันก่อน)

ทำที่ **farmerinfo → ตั้งค่า → การเชื่อมต่อ** (Power Admin) — ในหน้ามีคู่มือ + ลิงก์ครบ สรุป:

1. https://entra.microsoft.com/#view/Microsoft_AAD_RegisteredApps/ApplicationsListBlade → แท็บ **All applications** (แท็บ Owned อาจว่าง) → ค้น `PQS-SharePoint` → **PQS-SharePoint-Files**
2. **Certificates & secrets** → **Client secrets** → **+ New client secret** → Description `PQS-Apps-YYYY-MM` · Expires **730 days** → **Add**
3. คัดลอกช่อง **Value** (ยาว ~40 ตัว มี `~`) — ⚠️ **ไม่ใช่ Secret ID** (รูปแบบ `xxxxxxxx-xxxx-…`) · Value เห็นได้ครั้งเดียว
4. วางในหน้าการเชื่อมต่อ + ใส่วันหมดอายุ → **บันทึกรหัสลับ** → **ทดสอบการเชื่อมต่อ** ต้องขึ้น ✓
5. แอปในตาราง "ที่วางไฟล์" ที่ยังขึ้นสีส้ม (ยังอ่านค่าของตัวเอง) → อัปเดตที่แอปนั้นด้วย
6. ทุกแอปใช้ได้แล้ว → กลับไป Entra **ลบ secret ตัวเก่า**

---

## 7. ทดสอบ

1. หน้าตั้งค่า → **ทดสอบการเชื่อมต่อ** ต้องขึ้น ✓ (ขอ token + เปิดไลบรารีได้)
2. อัปโหลดไฟล์ทดสอบ 1 ไฟล์จากแอป → เปิดไซต์ PQS Apps ดูว่าไฟล์อยู่ใน **ไลบรารี/โฟลเดอร์รากของแอป** ถูกที่
3. เปิดไฟล์ผ่านลิงก์ชั่วคราวจากแอปได้
4. ลบ/ย้ายไฟล์ทดสอบ หรือทำเครื่องหมายในฐานข้อมูลของแอปว่าเป็นข้อมูลทดสอบ

---

## 8. แก้ปัญหา

| อาการ / ข้อความ | สาเหตุ | แก้ |
|---|---|---|
| token ไม่ผ่าน · AADSTS **7000215** "client secret ไม่ถูกต้อง" | วาง **Secret ID** แทน Value / คัดลอกไม่ครบ | สร้าง secret ใหม่ แล้ววาง **Value** |
| AADSTS **7000222** | secret หมดอายุ | ต่ออายุตามข้อ 6 |
| AADSTS **700016** | Client ID ผิด / คนละ tenant | เช็ก Client ID ในหน้าการเชื่อมต่อ |
| Graph **403** ตอนเปิดไซต์/ไลบรารี | ยังไม่ได้ให้สิทธิ์ write ไซต์ (Sites.Selected) | ผู้ดูแลรันคำสั่ง Graph Explorer ในหน้าการเชื่อมต่อ → "ตั้งค่าครั้งแรก" ข้อ 3 |
| "ไม่พบไลบรารี …" | ชื่อ URL ไลบรารีในตารางไม่ตรงกับในไซต์ | เช็กชื่อ URL (ไม่ใช่ชื่อที่แสดง) แล้วแก้ในหน้าตั้งค่า |
| RPC ตอบว่างเปล่า | app_code ไม่มีในตาราง / ยังไม่ได้ตั้งรหัสลับ | เพิ่มแถว (ข้อ 3) / ตั้งรหัสลับ (ข้อ 6) |
| RPC ตอบ permission denied | เรียกด้วย anon/authenticated key | ต้องเรียกด้วย **service role** ฝั่ง server เท่านั้น |

---

## 9. โค้ดตัวอย่างที่ใช้งานจริง

- **farmerinfo** (repo `pqsteamerp02-stack/FARMER`): `server/sharepoint.js` (โมดูลกลาง: อ่านค่ากลางต่อ appCode · token · หา drive · อัปโหลด · ลิงก์ชั่วคราว · ทดสอบ)
  - ไฟล์แนบหลายไฟล์ (≤ 10/รายการ): `api/attachments.js` (อัปโหลดไฟล์ดิบ ≤ 4MB · ตรวจสิทธิ์ · นับเพดาน) + `src/components/AttachmentsPanel.tsx` (เลือกหลายไฟล์/ถ่ายรูป · ย่อรูปก่อนส่ง) + ตาราง `sys011.attachments` (migration `20261008f_attachments.sql`)
  - ใบสมัคร: `server/enroll.js`, `api/enroll-photo.js` (ตรวจสิทธิ์ + Audit (SC) ก่อนคืนลิงก์)
- **SQL ที่ใช้สร้าง**: `supabase/migrations/20261008d_integration_settings.sql`, `20261008e_integration_app_targets.sql` (repo FARMER)
- **sys006-web** (repo `pqsteamerp02-stack/sys006-web`): branch `feat/sharepoint-central-config` → `lib/sharepoint.ts` (อ่านค่ากลางแถว `SYS006-ATTACH` / `SYS006-ATTACH-DEMO` ตาม `DB_SCHEMA`)
