process.env.SUPABASE_URL = 'https://fake.supabase.co';
process.env.SUPABASE_SECRET_KEY = 'sb_secret_test';
process.env.MSP_ADMIN_SESSION_SECRET = 'x'.repeat(40);
process.env.MSP_ADMIN_PASSWORD = 'motdepasse-test-2026-v95';

const store = [];
let idSeq = 0;
global.fetch = async (url, init = {}) => {
  const u = new URL(url);
  const method = init.method || 'GET';
  if (u.pathname.endsWith('/msp_payment_requests')) {
    if (method === 'POST') {
      const row = { id: `00000000-0000-4000-8000-${String(++idSeq).padStart(12, '0')}`, ...JSON.parse(init.body), created_at: new Date().toISOString() };
      store.unshift(row);
      return new Response(JSON.stringify([row]), { status: 201 });
    }
    if (method === 'PATCH') {
      const id = u.searchParams.get('id').slice(3);
      const row = store.find((r) => r.id === id);
      if (!row) return new Response('[]', { status: 200 });
      Object.assign(row, JSON.parse(init.body));
      return new Response(JSON.stringify([row]), { status: 200 });
    }
    // GET
    const contentId = u.searchParams.get('content_id');
    let rows = store;
    if (contentId) rows = rows.filter((r) => r.content_id === contentId.slice(3) && r.status === 'en_attente');
    return new Response(JSON.stringify(rows), { status: 200 });
  }
  return new Response('{}', { status: 200 });
};

const { handlePaymentRequests } = await import('../server/paymentRequests.js');

function mkReq(method, body, headers = {}) {
  const req = { method, headers: { origin: 'https://exemple.vercel.app', host: 'exemple.vercel.app', 'x-forwarded-for': '1.2.3.4', ...headers }, body };
  return req;
}
function mkRes() {
  const res = { statusCode: 0, headers: {}, body: '', setHeader(k, v) { this.headers[k] = v; }, end(v) { this.body = v; } };
  return res;
}
async function call(req) { const res = mkRes(); await handlePaymentRequests(req, res); return { status: res.statusCode, body: JSON.parse(res.body || '{}') }; }

// 1. Dépôt public
let r = await call(mkReq('POST', { contentId: 'bulletin-6e-a', kind: 'bulletin', title: 'Bulletin 6e A — 1er trimestre', price: '15', deviceId: 'MSP-ABCDE-12345', userName: 'M. AGOSSOU' }));
console.log('POST dépôt :', r.status, r.body.request?.title, r.body.request?.status);

// 2. Doublon -> même ligne
r = await call(mkReq('POST', { contentId: 'bulletin-6e-a', kind: 'bulletin', title: 'Bulletin 6e A — 1er trimestre', price: '15', deviceId: 'MSP-ABCDE-12345' }));
console.log('POST doublon :', r.status, 'lignes =', store.length);

// 3. Appareil invalide
r = await call(mkReq('POST', { contentId: 'x', kind: 'bulletin', title: 'x', price: '15', deviceId: 'nimportequoi' }));
console.log('POST invalide :', r.status, r.body.error);

// 4. GET sans session admin
r = await call(mkReq('GET', undefined));
console.log('GET sans session :', r.status, r.body.error);

// 5. GET avec session admin (cookie signé par le module)
process.env.MSP_ADMIN_SESSION_SECRET = 'y'.repeat(40);
const { handleAdminSession } = await import('../server/licenseManagement.js');
const loginReq = mkReq('POST', { password: 'motdepasse-test-2026-v95' });
const loginRes = mkRes();
await handleAdminSession(loginReq, loginRes);
const setCookie = loginRes.headers['Set-Cookie'];
console.log("login admin :", loginRes.statusCode, Boolean(setCookie), loginRes.body);
const cookie = String(setCookie).split(';')[0];

r = await call(mkReq('GET', undefined, { cookie }));
console.log('GET admin :', r.status, 'demandes =', r.body.requests?.length, 'en attente =', r.body.pending);

const id = r.body.requests[0].id;
r = await call(mkReq('PATCH', { id, status: 'traite' }, { cookie }));
console.log('PATCH traite :', r.status, r.body.request?.status);

r = await call(mkReq('GET', undefined, { cookie }));
console.log('après traitement, en attente =', r.body.pending);
