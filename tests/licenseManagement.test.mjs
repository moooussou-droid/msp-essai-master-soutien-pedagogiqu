import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, randomBytes, sign } from 'node:crypto';
import {
  handleAdminConfigStatus,
  handleAdminLegacyLicenses,
  handleAdminLicenses,
  handleAdminSession,
  handlePublicLegacyLicenseVerify,
  handlePublicLicenseVerify,
  __licenseManagementTestHelpers,
} from '../server/licenseManagement.js';

const licenseTestHelpers = __licenseManagementTestHelpers();
const { privateKey, publicKey } = generateKeyPairSync('ed25519', {
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  publicKeyEncoding: { type: 'spki', format: 'der' },
});
const configuredEnvironment = {
  MSP_ADMIN_PASSWORD: 'T3st-Long-Admin-Password-2026!',
  MSP_ADMIN_SESSION_SECRET: randomBytes(48).toString('base64url'),
  MSP_LICENSE_PRIVATE_KEY: privateKey,
  MSP_LICENSE_PUBLIC_KEY: publicKey.toString('base64'),
  MSP_LEGACY_LICENSE_PEPPER: 'test-only-legacy-license-pepper-32-bytes',
  MSP_LEGACY_LICENSE_IMPORT_ENABLED: 'true',
  SUPABASE_URL: 'https://supabase.example.test',
  SUPABASE_SECRET_KEY: 'sb_secret_test_only_not_a_real_key',
  NODE_ENV: 'test',
};
const originalEnvironment = new Map(Object.keys(configuredEnvironment).map((key) => [key, process.env[key]]));
Object.assign(process.env, configuredEnvironment);

function request(method, body, { cookie = '', origin = 'https://msp.example.test', ip = '198.51.100.10' } = {}) {
  return {
    method,
    body,
    headers: {
      origin,
      host: 'msp.example.test',
      cookie,
      'x-forwarded-for': ip,
    },
  };
}

function response() {
  const headers = {};
  return {
    statusCode: 0,
    headers,
    body: null,
    text: '',
    setHeader(name, value) { headers[name] = value; },
    end(value = '') {
      this.text = String(value);
      try { this.body = JSON.parse(this.text); } catch { this.body = null; }
    },
  };
}

async function login(ip = '198.51.100.10') {
  const res = response();
  await handleAdminSession(request('POST', { password: configuredEnvironment.MSP_ADMIN_PASSWORD }, { ip }), res);
  assert.equal(res.statusCode, 200);
  return { cookie: res.headers['Set-Cookie'].split(';')[0], res };
}

test('la session principale est serveur, HttpOnly, SameSite=Strict et vérifiable après rechargement', async () => {
  const { cookie, res } = await login();
  assert.match(res.headers['Set-Cookie'], /HttpOnly/);
  assert.match(res.headers['Set-Cookie'], /SameSite=Strict/);
  assert.match(res.headers['Set-Cookie'], /Path=\/api\/admin/);
  assert.deepEqual(res.body, { authenticated: true, role: 'principal' });
  assert.equal(JSON.stringify(res.body).includes(configuredEnvironment.MSP_ADMIN_PASSWORD), false);

  const status = response();
  await handleAdminSession(request('GET', undefined, { cookie }), status);
  assert.deepEqual(status.body, { authenticated: true, role: 'principal' });

  const parts = cookie.split('=');
  const tampered = response();
  await handleAdminSession(request('GET', undefined, { cookie: `${parts[0]}=forged` }), tampered);
  assert.deepEqual(tampered.body, { authenticated: false, role: null });

  const logout = response();
  await handleAdminSession(request('DELETE', undefined, { cookie }), logout);
  assert.equal(logout.statusCode, 200);
  assert.match(logout.headers['Set-Cookie'], /Max-Age=0/);
});

test('le diagnostic de configuration est protégé et ne renvoie que des états sans valeurs', async () => {
  const { cookie } = await login('198.51.100.39');
  const unauthenticated = response();
  await handleAdminConfigStatus(request('POST', {}, { ip: '198.51.100.40' }), unauthenticated);
  assert.equal(unauthenticated.statusCode, 401);

  const crossOrigin = response();
  await handleAdminConfigStatus(request('POST', {}, { cookie, origin: 'https://evil.example' }), crossOrigin);
  assert.equal(crossOrigin.statusCode, 403);

  const temporaryValues = {
    MSP_AI_SESSION_SECRET: 'diagnostic-ai-session-secret-32-bytes-minimum',
    OPENAI_API_KEY: 'diagnostic-provider-secret-do-not-return',
    OPENAI_MODEL: 'diagnostic-private-model-name',
  };
  const watched = [...new Set([...Object.keys(temporaryValues), 'SUPABASE_SERVICE_ROLE_KEY'])];
  const previous = new Map(watched.map((key) => [key, process.env[key]]));
  Object.assign(process.env, temporaryValues);
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  try {
    const clientPublicKey = publicKey.toString('base64');
    const result = response();
    await handleAdminConfigStatus(request('POST', {
      clientLicensePublicKey: clientPublicKey,
      clientLegacyImportEnabled: true,
    }, { cookie }), result);

    assert.equal(result.statusCode, 200);
    assert.equal(result.headers['Cache-Control'], 'no-store, max-age=0');
    assert.deepEqual(Object.keys(result.body), ['groups']);
    const items = result.body.groups.flatMap((group) => group.items);
    const byKey = new Map(items.map((item) => [item.key, item]));
    const status = (key) => byKey.get(key)?.status;
    assert.equal(status('MSP_ADMIN_PASSWORD'), 'configured');
    assert.equal(status('MSP_LICENSE_PRIVATE_KEY'), 'configured');
    assert.equal(status('MSP_LICENSE_PUBLIC_KEY'), 'configured');
    assert.equal(status('VITE_MSP_LICENSE_PUBLIC_KEY'), 'configured');
    assert.equal(status('MSP1_SIGNATURE_READY'), 'configured');
    assert.equal(status('MSP_AI_SESSION_SECRET'), 'configured');
    assert.equal(status('SUPABASE_CONNECTION'), 'configured');
    assert.equal(status('provider:openai'), 'configured');
    assert.equal(status('LEGACY_LICENSE_IMPORT_GUARD'), 'enabled');

    const expectedConfigKeys = [
      'SUPABASE_URL', 'SUPABASE_SECRET_KEY', 'SUPABASE_SERVICE_ROLE_KEY',
      'MSP_ADMIN_PASSWORD', 'MSP_ADMIN_SESSION_SECRET', 'MSP_LICENSE_PRIVATE_KEY',
      'MSP_LICENSE_PUBLIC_KEY', 'VITE_MSP_LICENSE_PUBLIC_KEY', 'MSP_LEGACY_LICENSE_PEPPER',
      'MSP_LEGACY_LICENSE_IMPORT_ENABLED', 'VITE_ENABLE_LEGACY_LICENSE_IMPORT',
      'MSP_AI_SESSION_SECRET', 'MSP_AI_PER_MINUTE_LIMIT', 'MSP_AI_GLOBAL_DAILY_LIMIT',
      'MSP_AI_MAX_OUTPUT_TOKENS', 'MSP_AI_ALLOWED_ORIGINS', 'OPENAI_API_KEY', 'OPENAI_MODEL',
      'OPENAI_MODELS', 'ANTHROPIC_API_KEY', 'ANTHROPIC_MODEL', 'ANTHROPIC_MODELS',
      'PERPLEXITY_API_KEY', 'PERPLEXITY_MODEL', 'PERPLEXITY_MODELS', 'GEMINI_API_KEY',
      'GEMINI_MODEL', 'GEMINI_MODELS', 'DEEPSEEK_API_KEY', 'DEEPSEEK_MODEL', 'DEEPSEEK_MODELS',
      'AZURE_OPENAI_ENDPOINT', 'AZURE_OPENAI_API_KEY', 'AZURE_OPENAI_DEPLOYMENT',
      'AZURE_OPENAI_DEPLOYMENTS', 'AZURE_OPENAI_API_VERSION', 'ONNXRUNTIME_NODE_INSTALL',
    ];
    for (const key of expectedConfigKeys) assert.equal(byKey.has(key), true, `diagnostic missing ${key}`);
    for (const item of items) {
      assert.ok(Object.keys(item).every((key) => ['key', 'label', 'status', 'note'].includes(key)));
      assert.ok(['configured', 'missing', 'invalid', 'mismatch', 'incomplete', 'optional', 'enabled', 'disabled', 'default'].includes(item.status));
    }

    const serialized = JSON.stringify(result.body);
    for (const privateValue of [
      configuredEnvironment.MSP_ADMIN_PASSWORD,
      configuredEnvironment.MSP_ADMIN_SESSION_SECRET,
      configuredEnvironment.SUPABASE_SECRET_KEY,
      configuredEnvironment.MSP_LICENSE_PRIVATE_KEY,
      configuredEnvironment.MSP_LEGACY_LICENSE_PEPPER,
      temporaryValues.MSP_AI_SESSION_SECRET,
      temporaryValues.OPENAI_API_KEY,
      temporaryValues.OPENAI_MODEL,
      clientPublicKey,
      configuredEnvironment.SUPABASE_URL,
    ]) assert.equal(serialized.includes(privateValue), false, `response leaked ${privateValue}`);
  } finally {
    for (const [key, value] of previous) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

test('connexion inter-origine refusée et tentatives de mot de passe limitées par fenêtre', async () => {
  const crossOrigin = response();
  await handleAdminSession(request('POST', { password: configuredEnvironment.MSP_ADMIN_PASSWORD }, { origin: 'https://evil.example', ip: '198.51.100.31' }), crossOrigin);
  assert.equal(crossOrigin.statusCode, 403);

  const ip = '198.51.100.32';
  for (let attempt = 0; attempt < 8; attempt++) {
    const res = response();
    await handleAdminSession(request('POST', { password: 'mauvais-mot-de-passe' }, { ip }), res);
    assert.equal(res.statusCode, 401);
  }
  const limited = response();
  await handleAdminSession(request('POST', { password: 'mauvais-mot-de-passe' }, { ip }), limited);
  assert.equal(limited.statusCode, 429);
});

test('émission et liste des licences nécessitent le cookie principal; émission persistée et signée Ed25519', async () => {
  const unauthenticated = response();
  await handleAdminLicenses(request('POST', { name: 'Élodie ADJOVI', plan: 'ecole-primaire', count: 1 }), unauthenticated);
  assert.equal(unauthenticated.statusCode, 401);

  const { cookie } = await login('198.51.100.44');
  const calls = [];
  const previousFetch = globalThis.fetch;
  let generated;
  globalThis.fetch = async (url, init = {}) => {
    calls.push({ url: String(url), init });
    if (init.method === 'POST') {
      generated = JSON.parse(init.body);
      return new Response('', { status: 201 });
    }
    if (!init.method || init.method === 'GET') {
      return new Response(JSON.stringify(generated.map((item) => ({ ...item, status: 'active' }))), { status: 200 });
    }
    return new Response('[]', { status: 200 });
  };
  try {
    const created = response();
    await handleAdminLicenses(request('POST', { name: 'Élodie ADJOVI', plan: 'ecole-primaire', count: 2 }, { cookie }), created);
    assert.equal(created.statusCode, 201);
    assert.equal(created.body.licenses.length, 2);
    assert.equal(generated.length, 2);
    assert.equal(calls[0].init.headers.apikey, configuredEnvironment.SUPABASE_SECRET_KEY);
    assert.equal(calls[0].init.headers.Authorization, undefined, 'clé sb_secret_ sans Bearer inutile');
    for (const license of created.body.licenses) {
      const decoded = licenseTestHelpers.decodeLicenseToken(license.code);
      assert.equal(license.code.startsWith('MSP1.'), true);
      assert.equal(decoded?.payload.n, 'elodie adjovi');
      assert.equal(decoded?.payload.p, 'ecole-primaire');
      assert.equal(license.status, 'active');
    }

    const listed = response();
    await handleAdminLicenses(request('GET', undefined, { cookie }), listed);
    assert.equal(listed.statusCode, 200);
    assert.equal(listed.body.licenses.length, 2);
    assert.equal(listed.body.licenses[0].legacy, false);
  } finally {
    globalThis.fetch = previousFetch;
  }
});

test('vérification publique ne révèle que le statut et ne consulte pas Supabase pour un jeton invalide', async () => {
  const now = Math.floor(Date.now() / 1000);
  const payload = {
    v: 1, n: 'elodie adjovi', p: 'complet', i: now,
    e: now + 365 * 24 * 60 * 60, j: randomBytes(16).toString('base64url'),
  };
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const unsigned = `MSP1.${encoded}`;
  const code = `${unsigned}.${sign(null, Buffer.from(unsigned), privateKey).toString('base64url')}`;
  const previousFetch = globalThis.fetch;
  let calls = 0;
  let registeredStatus = 'active';
  globalThis.fetch = async (url) => {
    calls++;
    assert.match(String(url), /\/rest\/v1\/licenses\?/);
    return new Response(JSON.stringify([{ code, status: registeredStatus }]), { status: 200 });
  };
  try {
    const invalid = response();
    await handlePublicLicenseVerify(request('POST', { code: 'MSP1.invalid' }), invalid);
    assert.equal(invalid.statusCode, 200);
    assert.deepEqual(invalid.body, { status: 'not_found' });
    assert.equal(calls, 0);

    const active = response();
    await handlePublicLicenseVerify(request('POST', { code }), active);
    assert.deepEqual(active.body, { status: 'active' });
    assert.equal(Object.hasOwn(active.body, 'name'), false);

    registeredStatus = 'revoked';
    const revoked = response();
    await handlePublicLicenseVerify(request('POST', { code }), revoked);
    assert.deepEqual(revoked.body, { status: 'revoked' });
    assert.equal(calls, 2);
  } finally {
    globalThis.fetch = previousFetch;
  }
});

test('un ancien code à six chiffres est validé en ligne par nom/formule/échéance sans clé MSP1', async () => {
  const code = '123456';
  const expectedHash = licenseTestHelpers.hashLegacyLicenseCode(code);
  const previousFetch = globalThis.fetch;
  const previousPrivateKey = process.env.MSP_LICENSE_PRIVATE_KEY;
  const previousPublicKey = process.env.MSP_LICENSE_PUBLIC_KEY;
  delete process.env.MSP_LICENSE_PRIVATE_KEY;
  delete process.env.MSP_LICENSE_PUBLIC_KEY;
  let calls = 0;
  globalThis.fetch = async (url) => {
    calls++;
    const parsed = new URL(String(url));
    assert.match(parsed.pathname, /\/rest\/v1\/legacy_licenses$/);
    assert.equal(parsed.searchParams.get('code_hash'), `eq.${expectedHash}`);
    assert.equal(parsed.searchParams.has('code'), false, 'le code brut ne doit pas apparaître dans la requête SQL');
    assert.equal(parsed.searchParams.get('select'), 'name,plan,status,expires_at');
    return new Response(JSON.stringify([{
      name: 'Élodie Adjovi', plan: 'pro', status: 'active',
      expires_at: new Date(Date.now() + 30 * 86400000).toISOString(),
    }]), { status: 200 });
  };
  try {
    const active = response();
    await handlePublicLegacyLicenseVerify(request('POST', { code: '123 456', name: '  ELODIE   Adjovi ' }, { ip: '198.51.100.70' }), active);
    assert.equal(active.statusCode, 200);
    assert.equal(active.body.status, 'active');
    assert.equal(active.body.plan, 'pro');
    assert.equal(typeof active.body.expiresAt, 'number');
    assert.equal(Object.hasOwn(active.body, 'name'), false);

    const wrongName = response();
    await handlePublicLegacyLicenseVerify(request('POST', { code, name: 'Autre personne' }, { ip: '198.51.100.71' }), wrongName);
    assert.deepEqual(wrongName.body, { status: 'not_found' });
    assert.equal(calls, 2);
  } finally {
    globalThis.fetch = previousFetch;
    if (previousPrivateKey === undefined) delete process.env.MSP_LICENSE_PRIVATE_KEY;
    else process.env.MSP_LICENSE_PRIVATE_KEY = previousPrivateKey;
    if (previousPublicKey === undefined) delete process.env.MSP_LICENSE_PUBLIC_KEY;
    else process.env.MSP_LICENSE_PUBLIC_KEY = previousPublicKey;
  }
});

test('l’importation distante reste interdite par le serveur tant que son drapeau explicite est false', async () => {
  const { cookie } = await login('198.51.100.74');
  const previousFlag = process.env.MSP_LEGACY_LICENSE_IMPORT_ENABLED;
  const previousFetch = globalThis.fetch;
  let calls = 0;
  process.env.MSP_LEGACY_LICENSE_IMPORT_ENABLED = 'false';
  globalThis.fetch = async () => { calls++; throw new Error('Supabase must not be called'); };
  try {
    const disabled = response();
    await handleAdminLegacyLicenses(request('POST', {
      licenses: [{ code: '654321', name: 'Élodie Adjovi', plan: 'complet', expiresAt: Date.now() + 86400000 }],
    }, { cookie }), disabled);
    assert.equal(disabled.statusCode, 403);
    assert.equal(disabled.body.error, 'LEGACY_LICENSE_IMPORT_DISABLED');
    assert.equal(calls, 0);
  } finally {
    if (previousFlag === undefined) delete process.env.MSP_LEGACY_LICENSE_IMPORT_ENABLED;
    else process.env.MSP_LEGACY_LICENSE_IMPORT_ENABLED = previousFlag;
    globalThis.fetch = previousFetch;
  }
});

test('importation admin et révocation legacy utilisent des empreintes, exigent la session et restent idempotentes', async () => {
  const { cookie } = await login('198.51.100.72');
  const code = '654321';
  const expectedHash = licenseTestHelpers.hashLegacyLicenseCode(code);
  const expiresAt = Date.now() + 60 * 86400000;
  const calls = [];
  let existingRows = [];
  const previousFetch = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    calls.push({ url: String(url), init });
    if (!init.method || init.method === 'GET') return new Response(JSON.stringify(existingRows), { status: 200 });
    if (init.method === 'POST') {
      const rows = JSON.parse(init.body);
      assert.equal(rows.length, 1);
      assert.equal(rows[0].code_hash, expectedHash);
      assert.equal(rows[0].name, 'Élodie Adjovi');
      assert.equal(rows[0].plan, 'ecole-primaire');
      assert.equal(rows[0].status, 'active');
      assert.equal(Object.hasOwn(rows[0], 'code'), false);
      assert.deepEqual(Object.keys(rows[0]).sort(), ['code_hash', 'expires_at', 'name', 'plan', 'status']);
      existingRows = rows;
      return new Response('', { status: 201 });
    }
    if (init.method === 'PATCH') {
      return new Response(JSON.stringify([{ code_hash: expectedHash, status: 'revoked' }]), { status: 200 });
    }
    throw new Error(`unexpected method ${init.method}`);
  };
  try {
    const unauthenticated = response();
    await handleAdminLegacyLicenses(request('POST', { licenses: [] }), unauthenticated);
    assert.equal(unauthenticated.statusCode, 401);
    assert.equal(calls.length, 0);

    const imported = response();
    await handleAdminLegacyLicenses(request('POST', {
      licenses: [{ code, name: 'Élodie Adjovi', plan: 'ecole-primaire', expiresAt, status: 'active' }],
    }, { cookie }), imported);
    assert.equal(imported.statusCode, 201);
    assert.deepEqual(imported.body, { accepted: 1 });
    assert.match(calls[0].url, /legacy_licenses\?select=code_hash/);
    const lookupUrl = new URL(calls[0].url);
    assert.equal(lookupUrl.searchParams.get('code_hash'), `in.(${expectedHash})`);
    assert.equal(lookupUrl.searchParams.has('code'), false);
    assert.match(calls[1].url, /legacy_licenses\?on_conflict=code_hash/);
    assert.match(calls[1].init.headers.Prefer, /ignore-duplicates/);

    const importedAgain = response();
    await handleAdminLegacyLicenses(request('POST', {
      licenses: [{ code, name: 'Élodie Adjovi', plan: 'ecole-primaire', expiresAt, status: 'active' }],
    }, { cookie }), importedAgain);
    assert.equal(importedAgain.statusCode, 201);
    assert.deepEqual(importedAgain.body, { accepted: 1 });
    assert.equal(calls.length, 3, 'un import identique ne réécrit pas l’entrée déjà présente');

    const revoked = response();
    await handleAdminLicenses(request('PATCH', { code, status: 'revoked' }, { cookie }), revoked);
    assert.equal(revoked.statusCode, 200);
    assert.deepEqual(revoked.body, { updated: true, status: 'revoked' });
    assert.match(calls[3].url, /legacy_licenses\?code_hash=eq\./);
    assert.equal(new URL(calls[3].url).searchParams.get('code_hash'), `eq.${expectedHash}`);
  } finally {
    globalThis.fetch = previousFetch;
  }
});

test('la vérification publique des anciens codes limite les essais invalides par adresse', async () => {
  const previousFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => {
    calls++;
    return new Response('[]', { status: 200 });
  };
  try {
    const ip = '198.51.100.73';
    for (let attempt = 0; attempt < 8; attempt++) {
      const denied = response();
      await handlePublicLegacyLicenseVerify(request('POST', { code: '999999', name: 'Test User' }, { ip }), denied);
      assert.deepEqual(denied.body, { status: 'not_found' });
    }
    const limited = response();
    await handlePublicLegacyLicenseVerify(request('POST', { code: '999999', name: 'Test User' }, { ip }), limited);
    assert.equal(limited.statusCode, 429);
    assert.equal(calls, 8);
  } finally {
    globalThis.fetch = previousFetch;
  }
});

test.after(() => {
  for (const [key, previous] of originalEnvironment) {
    if (previous === undefined) delete process.env[key];
    else process.env[key] = previous;
  }
});
