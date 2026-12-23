// ตัวแปลง Cloudflare Pages Functions → handler แบบ Vercel (req, res) · สร้างโดย HUB-ตั้ม 16 พ.ย. 69 (gen_adapter.py)
import h_attachments from '../../api/attachments.js';
import h_check_access from '../../api/check-access.js';
import h_enroll_photo from '../../api/enroll-photo.js';
import h_enroll_status from '../../api/enroll-status.js';
import h_enroll_submit from '../../api/enroll-submit.js';
import h_enroll_view from '../../api/enroll-view.js';
import h_gistda_cassava from '../../api/gistda-cassava.js';
import h_integration_test from '../../api/integration-test.js';
import h_sso_exchange from '../../api/sso-exchange.js';
const ROUTES = { 'attachments': h_attachments, 'check-access': h_check_access, 'enroll-photo': h_enroll_photo, 'enroll-status': h_enroll_status, 'enroll-submit': h_enroll_submit, 'enroll-view': h_enroll_view, 'gistda-cassava': h_gistda_cassava, 'integration-test': h_integration_test, 'sso-exchange': h_sso_exchange };
const ALIASES = {};
export async function onRequest(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  let path = ALIASES[url.pathname] || url.pathname.replace(/^\/api\//, '').replace(/\/$/, '');
  const h = ROUTES[path];
  if (!h) return new Response('Not found', { status: 404 });
  for (const k of Object.keys(env)) if (typeof env[k] === 'string') process.env[k] = env[k];
  // อ่านเป็น bytes ก่อน — ไฟล์แนบ (application/octet-stream) ต้องได้ Buffer ไม่ใช่ข้อความ ไม่งั้นไฟล์เสีย/handler ล่ม (SYS-011 20 พ.ย. 69)
  const raw = ['GET', 'HEAD'].includes(request.method) ? new Uint8Array(0) : new Uint8Array(await request.arrayBuffer());
  const text = new TextDecoder().decode(raw);
  const ct = request.headers.get('content-type') || '';
  let body = text;
  if (ct.includes('application/json')) { try { body = text ? JSON.parse(text) : {}; } catch (e) { body = text; } }
  else if (ct.includes('application/x-www-form-urlencoded')) body = Object.fromEntries(new URLSearchParams(text));
  else if (raw.length && !ct.startsWith('text/')) body = Buffer.from(raw);
  const headers = {}; request.headers.forEach((v, k) => { headers[k] = v; });
  const query = {}; url.searchParams.forEach((v, k) => { query[k] = v; });
  const req = { method: request.method, url: url.pathname + url.search, headers, body, query, rawBody: text };
  const out = new Headers(); let status = 200; let payload = null; let done; const fin = new Promise(r => done = r);
  const res = {
    statusCode: 200,
    setHeader(k, v) { if (Array.isArray(v)) { out.delete(k); v.forEach(x => out.append(k, String(x))); } else out.set(k, String(v)); return res; },
    getHeader(k) { return out.get(k); },
    status(c) { status = c; res.statusCode = c; return res; },
    writeHead(c, h) { status = c; if (h) for (const k in h) res.setHeader(k, h[k]); return res; },
    json(o) { if (!out.has('content-type')) out.set('content-type', 'application/json; charset=utf-8'); payload = JSON.stringify(o); done(); return res; },
    send(b) { if (b !== null && typeof b === 'object' && !(b instanceof Uint8Array) && !(b instanceof ArrayBuffer)) return res.json(b); payload = b; done(); return res; },
    end(b) { if (b != null) payload = b; done(); return res; },
    redirect(a, b) { const [c, l] = typeof a === 'number' ? [a, b] : [307, a]; status = c; out.set('location', l); done(); return res; },
  };
  try {
    const r = h(req, res);
    await Promise.race([Promise.resolve(r).then(() => fin), fin]);
  } catch (e) {
    console.error('handler error', path, e && e.message);
    return new Response(JSON.stringify({ error: 'server' }), { status: 500, headers: { 'content-type': 'application/json' } });
  }
  if (res.statusCode !== 200 && status === 200) status = res.statusCode;
  return new Response(request.method === 'HEAD' ? null : payload, { status, headers: out });
}
