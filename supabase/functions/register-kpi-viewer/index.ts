// สมัคร KPI Dashboard เป็น role VIEWER อัตโนมัติหลังผู้ใช้เลือก role ใน PQS (ไม่รอ admin KPI)
// เรียกจาก client: supabase.functions.invoke('register-kpi-viewer')
// secret ยิง webhook อยู่ใน env ฝั่ง server เท่านั้น (KPI_WEBHOOK_SECRET) — ห้ามอยู่ใน client bundle
// ใช้ email/ชื่อ ของผู้เรียกเอง (จาก JWT) ไม่เชื่อค่าจาก body → กันปลอมสมัครแทนคนอื่น
import { createClient } from 'jsr:@supabase/supabase-js@2';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
}

const KPI_ENDPOINT = 'https://dashboard.pqstarch.com/api/register-viewer';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });

  try {
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) return json({ error: 'unauthorized' }, 401);

    const url = Deno.env.get('SUPABASE_URL')!;
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY')!;
    const secret = Deno.env.get('KPI_WEBHOOK_SECRET');
    if (!secret) return json({ error: 'server misconfig: no KPI_WEBHOOK_SECRET' }, 500);

    // ระบุตัวผู้เรียกจาก JWT จริง (ไม่รับ email จาก body → กันสมัครแทนคนอื่น)
    const caller = createClient(url, anonKey, { global: { headers: { Authorization: authHeader } } });
    const { data: userData, error: uErr } = await caller.auth.getUser();
    if (uErr || !userData.user) return json({ error: 'unauthorized' }, 401);
    const email = userData.user.email;
    if (!email) return json({ error: 'no email on account' }, 400);
    const display_name =
      (userData.user.user_metadata?.full_name as string | undefined) ??
      (userData.user.user_metadata?.name as string | undefined) ??
      email;

    // ยิง webhook KPI ด้วย secret ฝั่ง server
    const resp = await fetch(KPI_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Webhook-Secret': secret },
      body: JSON.stringify({ email, display_name }),
    });
    const text = await resp.text();
    if (!resp.ok) return json({ error: `KPI webhook ${resp.status}`, detail: text }, 502);
    return json({ ok: true });
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : String(e) }, 500);
  }
});
