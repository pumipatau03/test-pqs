// ลบบัญชี Supabase Auth จริง (ไม่ใช่แค่ลบ profile ใน sys011.users) — ต้อง service role key เท่านั้นถึงทำได้
// เรียกจาก client ผ่าน supabase.functions.invoke('delete-auth-user', { body: { userId } })
// เช็คสิทธิ์ผู้เรียกจริงฝั่ง server (ไม่เชื่อ client ว่าเป็น Power Admin) ก่อนลบทุกครั้ง
import { createClient } from 'jsr:@supabase/supabase-js@2';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });

  try {
    const { userId } = await req.json();
    if (!userId || typeof userId !== 'string') return json({ error: 'missing userId' }, 400);

    const authHeader = req.headers.get('Authorization');
    if (!authHeader) return json({ error: 'unauthorized' }, 401);

    const url = Deno.env.get('SUPABASE_URL')!;
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY')!;
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

    // client ผูก JWT ผู้เรียก → เช็คสิทธิ์จริงผ่าน DB function เดียวกับที่ RLS ใช้ (ไม่ใช่เช็คจาก client เอง)
    const callerClient = createClient(url, anonKey, {
      db: { schema: 'sys011' },
      global: { headers: { Authorization: authHeader } },
    });
    const { data: isAdmin, error: rpcErr } = await callerClient.rpc('is_power_admin');
    if (rpcErr) return json({ error: rpcErr.message }, 500);
    if (!isAdmin) return json({ error: 'forbidden — Power Admin only' }, 403);

    // client สิทธิ์ admin จริง (service role) → ลบบัญชี auth จริง + ลบ profile
    const adminClient = createClient(url, serviceKey);
    const { error: delAuthErr } = await adminClient.auth.admin.deleteUser(userId);
    // แถวเก่า/โคลน: profile มี id ที่ไม่มีบัญชี auth (user_not_found / 404) → ไม่ใช่ error จริง
    // ลบ profile ต่อได้เลย · error อื่นค่อยหยุด
    if (delAuthErr) {
      const status = (delAuthErr as { status?: number }).status;
      const notFound = status === 404 || /not.?found/i.test(delAuthErr.message);
      if (!notFound) return json({ error: delAuthErr.message }, 500);
    }

    const { error: delProfileErr } = await adminClient.schema('sys011').from('users').delete().eq('id', userId);
    if (delProfileErr) return json({ error: delProfileErr.message }, 500);

    return json({ ok: true });
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : String(e) }, 500);
  }
});
