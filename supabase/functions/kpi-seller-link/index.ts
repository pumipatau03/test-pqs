// สร้างลิงก์เปิดหน้า "ข้อมูลผู้ขายรายนี้" ใน KPI Dashboard จากฝั่งลาน
// เรียกจาก client: supabase.functions.invoke('kpi-seller-link', { body: { seller_name } })
// คืน { redirectUrl } แล้วให้ฝั่ง client พาไป (window.location.href = redirectUrl)
//
// คนกดไม่ต้องล็อกอิน KPI ซ้ำ — ฝั่ง KPI จะ mint session ให้เองจากลิงก์นี้
// และ session นั้นถูกจำกัดด้วย RLS ให้เห็นเฉพาะผู้ขายรายที่เซ็นมาในลายเซ็นเท่านั้น
//
// ตัวตนคนเรียกมาจาก JWT จริงเสมอ ไม่รับ email จาก body (กันสร้างลิงก์ในนามคนอื่น)
// ส่วน seller_name รับจาก body ได้ เพราะมันคือ "สิ่งที่เขากำลังเปิดดูอยู่" —
// ระบบลานไม่มีตารางผูกผู้ใช้กับลาน/ผู้ขาย และผู้ใช้ทั้งหมดเป็นพนักงานภายใน
// (Power Admin / Sourcing / Audit) ที่ต้องดูผู้ขายหลายรายอยู่แล้ว
// ขอบเขตจึงคุมที่ "ทีละหนึ่งราย ต่อหนึ่งครั้งที่กด" ซึ่งแคบกว่าการให้ role viewer
// ที่เห็นข้อมูลทั้งระบบ
//
// role "Audit (SC)" (ผู้ตรวจสอบแบบจำกัด PDPA) ห้ามเปิด KPI — KPI โชว์ชื่อ/ข้อมูลผู้ขายเต็ม
// ไม่ได้ผ่านการเบลอของระบบนี้ · หน้าเว็บซ่อนปุ่มไว้แล้ว แต่ต้องกันที่ server ด้วย
//
// ต้องตั้ง secret: KPI_SELLER_LINK_SECRET (ต้องตรงกับ SELLER_LINK_SECRET ฝั่ง kpi-web)
import { createClient } from 'jsr:@supabase/supabase-js@2';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
}

const KPI_ENDPOINT = 'https://dashboard.pqstarch.com/api/seller-sso';
const TOKEN_TTL_SECONDS = 300;
const RESTRICTED_ROLES = new Set(['Audit (SC)']);

function b64url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function sign(payloadB64: string, secret: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(payloadB64));
  return b64url(new Uint8Array(sig));
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });

  try {
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) return json({ error: 'unauthorized' }, 401);

    const url = Deno.env.get('SUPABASE_URL')!;
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY')!;
    const secret = Deno.env.get('KPI_SELLER_LINK_SECRET');
    if (!secret) return json({ error: 'server misconfig: no KPI_SELLER_LINK_SECRET' }, 500);

    const body = await req.json().catch(() => ({}));
    const sellerName = typeof body?.seller_name === 'string' ? body.seller_name.trim() : '';
    if (!sellerName) return json({ error: 'seller_name is required' }, 400);

    // ตัวตนจาก JWT ของคนเรียกเอง
    const caller = createClient(url, anonKey, { global: { headers: { Authorization: authHeader } } });
    const { data: userData, error: uErr } = await caller.auth.getUser();
    if (uErr || !userData.user?.email) return json({ error: 'unauthorized' }, 401);
    const email = userData.user.email;

    // ต้องเป็นผู้ใช้ที่ระบบลานอนุมัติแล้วเท่านั้น — ล็อกอิน Google ผ่านไม่พอ
    const { data: me, error: mErr } = await caller
      .schema('sys011')
      .from('users')
      .select('email, full_name, status, active, role')
      .eq('email', email)
      .maybeSingle();
    if (mErr) return json({ error: 'could not verify account' }, 500);
    if (!me || me.active !== true || String(me.status || '').toLowerCase() !== 'approved') {
      return json({ error: 'ไม่มีสิทธิ์เปิดข้อมูลผู้ขาย' }, 403);
    }
    if (RESTRICTED_ROLES.has(String(me.role || ''))) {
      return json({ error: 'คุณไม่มีสิทธิ์เข้าถึงข้อมูล' }, 403);
    }

    const now = Math.floor(Date.now() / 1000);
    const payload = { email, seller: sellerName, name: me.full_name ?? null, iat: now, exp: now + TOKEN_TTL_SECONDS };
    const payloadB64 = b64url(new TextEncoder().encode(JSON.stringify(payload)));
    const token = `${payloadB64}.${await sign(payloadB64, secret)}`;

    return json({ redirectUrl: `${KPI_ENDPOINT}?token=${encodeURIComponent(token)}` });
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : String(e) }, 500);
  }
});
