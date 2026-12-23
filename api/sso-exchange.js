// SSO exchange — รับ signed token จาก PQS Portal แล้วออก session จริงของ Farmer Info (Supabase)
// Portal redirect มาที่ /api/sso-exchange?token=<payloadB64url>.<sigB64url>
//   payload = base64url(JSON{ email, iat, exp }) · sig = base64url(HMAC-SHA256(payloadB64, FARMER_SSO_SECRET))
// ผ่านตรวจ → generateLink(magiclink) + verifyOtp → redirect กลับ APP_URL พร้อม session ใน URL fragment (#)
// env (server-only): FARMER_SSO_SECRET, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, SUPABASE_ANON_KEY, APP_URL
import { createClient } from '@supabase/supabase-js';
import crypto from 'node:crypto';

const b64url = (s) => Buffer.from(String(s), 'base64url');

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).send('Method not allowed');
  }

  const secret = process.env.FARMER_SSO_SECRET;
  const url = process.env.SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const anonKey = process.env.SUPABASE_ANON_KEY;
  const appUrl = process.env.APP_URL;
  if (!secret || !url || !serviceKey || !anonKey || !appUrl) {
    console.error('sso-exchange: missing required env var');
    return res.status(500).send('Server misconfigured');
  }

  // 1) แยก token
  const token = req.query?.token;
  if (!token || typeof token !== 'string') return res.status(400).send('Missing token');
  const dot = token.indexOf('.');
  if (dot < 1 || dot === token.length - 1) return res.status(400).send('Bad token format');
  const payloadB64 = token.slice(0, dot);
  const providedSig = token.slice(dot + 1);

  // 2) ตรวจ HMAC แบบ timing-safe (ห้าม === กัน timing attack)
  const expected = crypto.createHmac('sha256', secret).update(payloadB64).digest();
  let providedBuf;
  try { providedBuf = b64url(providedSig); } catch { return res.status(401).send('Invalid signature'); }
  if (providedBuf.length !== expected.length || !crypto.timingSafeEqual(providedBuf, expected)) {
    return res.status(401).send('Invalid signature');
  }

  // 3) decode payload + เช็คอายุ
  let payload;
  try { payload = JSON.parse(b64url(payloadB64).toString('utf8')); } catch { return res.status(400).send('Bad payload'); }
  const now = Math.floor(Date.now() / 1000);
  if (!payload || typeof payload.email !== 'string' || typeof payload.exp !== 'number' || typeof payload.iat !== 'number') {
    return res.status(400).send('Bad payload');
  }
  if (now > payload.exp) return res.status(401).send('Token expired');
  if (payload.exp - payload.iat > 65) return res.status(401).send('Token TTL too long'); // portal ตั้ง 60s

  // 4) ออก session จริงของ Farmer Info
  try {
    const admin = createClient(url, serviceKey, { auth: { persistSession: false } });
    const { data: linkData, error: linkErr } = await admin.auth.admin.generateLink({ type: 'magiclink', email: payload.email });
    const hashed = linkData?.properties?.hashed_token;
    if (linkErr || !hashed) { console.error('sso-exchange: generateLink failed', linkErr); return res.status(500).send('Auth failed'); }

    const anon = createClient(url, anonKey, { auth: { persistSession: false } });
    const { data: verifyData, error: verErr } = await anon.auth.verifyOtp({ type: 'magiclink', token_hash: hashed });
    const s = verifyData?.session;
    if (verErr || !s) { console.error('sso-exchange: verifyOtp failed', verErr); return res.status(500).send('Auth failed'); }

    // 5) redirect + session ใน fragment (#) กัน token หลุด server log/referrer
    const frag = new URLSearchParams({
      access_token: s.access_token,
      refresh_token: s.refresh_token,
      expires_in: String(s.expires_in ?? 3600),
      token_type: s.token_type ?? 'bearer',
      type: 'magiclink',
    }).toString();
    res.writeHead(302, { Location: `${appUrl}/#${frag}` });
    return res.end();
  } catch (e) {
    console.error('sso-exchange:', e);
    return res.status(500).send('Auth failed');
  }
}
