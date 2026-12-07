/**
 * Tests du service /api/payments/requests (v96) : validation, anti-doublon,
 * authentification administrateur, changement de statut.
 */
process.env.SUPABASE_URL = 'https://fake.supabase.co';
process.env.SUPABASE_SECRET_KEY = 'sb_secret_test';
process.env.MSP_ADMIN_SESSION_SECRET = 'z'.repeat(48);

const store = [];
let idSeq = 0;

global.fetch = async (url, init = {}) => {
  const u = new URL(url);
  const method = init.method || 'GET';
  if (u.pathname.endsWith('/msp_payment_requests')) {
    if (method === 'POST') {
      const row = {
        id: `00000000-0000-4000-8000-${String(++idSeq).padStart(12, '0')}`,
        ...JSON.parse(init.body),
        created_at: new Date().toISOString(),
      };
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
    const contentId = u.searchParams.get('content_id');
    const rows = contentId
      ? store.filter((r) => r.content_id === contentId.slice(3) && r.status === 'en_attente')
      : store;
    return new Response(JSON.stringify(rows), { status: 200 });
  }
  return new Response('{}', { status: 200 });
};

const { default: handler } = await import('../api/payments/requests.js');
const { createHmac } = await import('node:crypto');

function sessionCookie() {
  const payload = Buffer.from(JSON.stringify({ sub: 'owner', iat: Math.floor(Date.now() / 1000), exp: Math.floor(Date.now() / 1000) + 3600 })).toString('base64url');
  const signature = createHmac('sha256', process.env.MSP_ADMIN_SESSION_SECRET).update(payload).digest('base64url');
  return `msp_admin_owner_session=${payload}.${signature}`;
}

function mkReq(method, body, headers = {}) {
  return {
    method,
    headers: { origin: 'https://exemple.vercel.app', host: 'exemple.vercel.app', 'x-forwarded-for': '1.2.3.4', ...headers },
    body,
  };
}

function mkRes() {
  return {
    statusCode: 0, headers: {}, body: '',
    setHeader(k, v) { this.headers[k] = v; },
    end(v) { this.body = v; },
  };
}

async function call(req) {
  const res = mkRes();
  await handler(req, res);
  return { status: res.statusCode, body: JSON.parse(res.body || '{}') };
}

let failures = 0;
function check(label, ok, detail = '') {
  if (!ok) failures += 1;
  console.log(`${ok ? '✅' : '❌'} ${label}${detail ? ' — ' + detail : ''}`);
}

const payload = {
  contentId: 'bulletin:6e-a:eleve-12:trim1',
  kind: 'bulletin',
  title: 'Bulletin 6e A — 1er trimestre',
  price: '15',
  deviceId: 'MSP-ABCDE-12345',
  userName: 'M. AGOSSOU',
};

let r = await call(mkReq('POST', payload));
check('dépôt public accepté', r.status === 201 && r.body.request?.status === 'en_attente');

r = await call(mkReq('POST', payload));
check('doublon rafraîchi, une seule ligne', r.status === 200 && store.length === 1);

r = await call(mkReq('POST', { ...payload, deviceId: 'nimportequoi' }));
check('appareil invalide refusé', r.status === 400 && r.body.error === 'DEVICE_INVALID');

r = await call(mkReq('POST', { ...payload, kind: 'pirate' }));
check('type inconnu refusé', r.status === 400 && r.body.error === 'KIND_INVALID');

r = await call(mkReq('POST', payload, { origin: 'https://pirate.example' }));
check('origine étrangère refusée', r.status === 403 && r.body.error === 'ORIGIN_NOT_ALLOWED');

r = await call(mkReq('GET'));
check('lecture sans session refusée', r.status === 401 && r.body.error === 'ADMIN_AUTH_REQUIRED');

r = await call(mkReq('GET', undefined, { cookie: sessionCookie() }));
check('lecture avec session', r.status === 200 && r.body.requests?.length === 1 && r.body.pending === 1);

const id = r.body.requests[0].id;
r = await call(mkReq('PATCH', { id, status: 'traite' }, { cookie: sessionCookie() }));
check('statut mis à jour', r.status === 200 && store[0].status === 'traite');

r = await call(mkReq('GET', undefined, { cookie: sessionCookie() }));
check('plus aucune demande en attente', r.body.pending === 0);

const badCookie = 'msp_admin_owner_session=abc.def';
r = await call(mkReq('GET', undefined, { cookie: badCookie }));
check('faux cookie refusé', r.status === 401);

console.log(failures === 0 ? '\nTous les tests passent.' : `\n${failures} test(s) en échec.`);
process.exit(failures ? 1 : 0);
