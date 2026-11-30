import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { handleSession } from '../server/aiGateway.js';
import { handleOralResourceCloud, ORAL_RESOURCE_CLOUD_LIMITS } from '../server/oralResourceCloud.js';

function responseMock() {
  return {
    statusCode: 0,
    headers: {},
    body: '',
    setHeader(name, value) { this.headers[name] = value; },
    end(value = '') { this.body = String(value); },
    json() { return JSON.parse(this.body); },
  };
}

function saveEnv(names) {
  const before = Object.fromEntries(names.map((name) => [name, process.env[name]]));
  return () => {
    for (const name of names) {
      if (before[name] === undefined) delete process.env[name];
      else process.env[name] = before[name];
    }
  };
}

function request(cookie, body) {
  return { method: 'POST', headers: { origin: 'https://msp.example', host: 'msp.example', cookie }, body };
}

async function openSession(role, access) {
  access.role = role;
  const code = randomBytes(32).toString('base64url');
  access.token_hash = createHash('sha256').update(code).digest('hex');
  const response = responseMock();
  await handleSession({
    method: 'POST',
    headers: { origin: 'https://msp.example', host: 'msp.example' },
    body: { code },
  }, response);
  assert.equal(response.statusCode, 200);
  return response.headers['Set-Cookie'].split(';')[0];
}

function oralResource(overrides = {}) {
  const snapshotId = 'upload_12345678';
  const id = 'oral-poesie-test_1';
  return {
    id,
    snapshotId,
    title: 'Le chant du baobab',
    kind: 'chant',
    level: 'CE1',
    language: 'Français',
    theme: 'Nature',
    duration: '2 min',
    objective: 'Écouter et mémoriser.',
    author: 'Équipe MSP',
    file: {
      path: `${snapshotId}/${id}/resource.mp3`,
      fileName: 'chant.mp3',
      mimeType: 'audio/mpeg',
      size: 42,
    },
    createdAt: Date.now(),
    publishedAt: new Date().toISOString(),
    ...overrides,
  };
}

test('la publication de ressources orales exige une session d’administration', async () => {
  const response = responseMock();
  await handleOralResourceCloud({
    method: 'POST',
    headers: { origin: 'https://msp.example', host: 'msp.example' },
    body: { action: 'sign-upload' },
  }, response);
  assert.equal(response.statusCode, 401);
  assert.equal(response.json().error, 'AI_LOGIN_REQUIRED');
});

test('un membre non administrateur et les requêtes inter-origines ne peuvent pas publier', async () => {
  const envNames = ['SUPABASE_URL', 'SUPABASE_SECRET_KEY', 'SUPABASE_SERVICE_ROLE_KEY', 'MSP_AI_SESSION_SECRET', 'NODE_ENV'];
  const restoreEnv = saveEnv(envNames);
  const originalFetch = globalThis.fetch;
  try {
    process.env.SUPABASE_URL = 'https://supabase.test';
    process.env.SUPABASE_SECRET_KEY = 'sb_secret_test_key';
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    process.env.MSP_AI_SESSION_SECRET = 'oral-resource-session-secret-32-bytes-minimum';
    process.env.NODE_ENV = 'test';
    const access = {
      id: 'oral-access-token-test', token_hash: '', display_name: 'Utilisateur test', role: 'user',
      is_active: true, expires_at: new Date(Date.now() + 86_400_000).toISOString(), daily_limit: 25,
    };
    globalThis.fetch = async (input, init = {}) => {
      const url = String(input);
      if (url.includes('/rest/v1/msp_ai_access_tokens?') && init.method === 'PATCH') return new Response(null, { status: 204 });
      if (url.includes('/rest/v1/msp_ai_access_tokens?')) return Response.json([access]);
      throw new Error(`Unexpected request: ${url}`);
    };
    const cookie = await openSession('user', access);
    const forbidden = responseMock();
    await handleOralResourceCloud(request(cookie, { action: 'delete', id: 'oral-any' }), forbidden);
    assert.equal(forbidden.statusCode, 403);
    assert.equal(forbidden.json().error, 'ORAL_ADMIN_REQUIRED');

    const crossOrigin = responseMock();
    await handleOralResourceCloud({
      method: 'POST', headers: { origin: 'https://evil.example', host: 'msp.example' }, body: { action: 'delete' },
    }, crossOrigin);
    assert.equal(crossOrigin.statusCode, 403);
    assert.equal(crossOrigin.json().error, 'ORIGIN_NOT_ALLOWED');
  } finally {
    globalThis.fetch = originalFetch;
    restoreEnv();
  }
});

test('l’équipe admin peut obtenir un dépôt signé, publier un média et le retirer du catalogue', async () => {
  const envNames = ['SUPABASE_URL', 'SUPABASE_SECRET_KEY', 'SUPABASE_SERVICE_ROLE_KEY', 'MSP_AI_SESSION_SECRET', 'NODE_ENV'];
  const restoreEnv = saveEnv(envNames);
  const originalFetch = globalThis.fetch;
  try {
    process.env.SUPABASE_URL = 'https://supabase.test';
    process.env.SUPABASE_SECRET_KEY = 'sb_secret_test_key';
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    process.env.MSP_AI_SESSION_SECRET = 'oral-resource-session-secret-32-bytes-minimum';
    process.env.NODE_ENV = 'test';

    const access = {
      id: 'oral-team-token-test', token_hash: '', display_name: 'Responsable Ressources', role: 'team',
      is_active: true, expires_at: new Date(Date.now() + 86_400_000).toISOString(), daily_limit: 25,
    };
    const storageCalls = [];
    const tableCalls = [];
    let catalogRow = {
      catalog_id: 'current',
      version: 'initial000',
      manifest: {
        format: 'msp-oral-resources-cloud', schemaVersion: 1,
        publisherId: 'master-soutien-pedagogique', version: 'initial000',
        publishedAt: new Date().toISOString(), resources: [],
      },
    };
    globalThis.fetch = async (input, init = {}) => {
      const url = String(input);
      if (url.includes('/rest/v1/msp_ai_access_tokens?') && init.method === 'PATCH') return new Response(null, { status: 204 });
      if (url.includes('/rest/v1/msp_ai_access_tokens?')) return Response.json([access]);
      if (url.includes('/storage/v1/object/upload/sign/')) {
        storageCalls.push({ url, init });
        return Response.json({ token: 'temporary-oral-upload-token', url: '/object/upload/sign/msp-arts-oraux/file?token=temporary-oral-upload-token' });
      }
      if (url.includes('/storage/v1/object/msp-arts-oraux') && init.method === 'DELETE') {
        storageCalls.push({ url, init });
        return new Response(null, { status: 200 });
      }
      if (url.includes('/rest/v1/msp_oral_resources_catalog?')) {
        tableCalls.push({ url, init });
        if (init.method === 'PATCH') {
          const patch = JSON.parse(init.body);
          catalogRow = { ...catalogRow, ...patch };
          return Response.json([catalogRow]);
        }
        return Response.json(catalogRow ? [catalogRow] : []);
      }
      throw new Error(`Unexpected mocked request: ${url}`);
    };

    const cookie = await openSession('team', access);
    const resource = oralResource();
    const sign = responseMock();
    await handleOralResourceCloud(request(cookie, {
      action: 'sign-upload', snapshotId: resource.snapshotId, resourceId: resource.id,
      fileName: resource.file.fileName, path: resource.file.path, mimeType: resource.file.mimeType, size: resource.file.size,
    }), sign);
    assert.equal(sign.statusCode, 200);
    assert.equal(sign.json().token, 'temporary-oral-upload-token');
    assert.match(sign.json().uploadUrl, /^https:\/\/supabase\.test\/storage\/v1\/object\/upload\/sign\//);
    assert.equal(storageCalls[0].init.headers.apikey, 'sb_secret_test_key');
    assert.equal(storageCalls[0].init.headers.Authorization, undefined, 'clé sb_secret_ opaque envoyée seulement en apikey');

    const publish = responseMock();
    await handleOralResourceCloud(request(cookie, { action: 'publish', resource }), publish);
    assert.equal(publish.statusCode, 200);
    assert.equal(publish.json().published, true);
    assert.equal(catalogRow.catalog_id, 'current');
    assert.equal(catalogRow.manifest.resources.length, 1);
    assert.equal(catalogRow.manifest.resources[0].file.path, resource.file.path);
    assert.equal(tableCalls.at(-1).init.headers.apikey, 'sb_secret_test_key');

    const deleted = responseMock();
    await handleOralResourceCloud(request(cookie, { action: 'delete', id: resource.id }), deleted);
    assert.equal(deleted.statusCode, 200);
    assert.equal(deleted.json().removed, true);
    assert.deepEqual(catalogRow.manifest.resources, []);
    assert.equal(storageCalls.filter((call) => call.init.method === 'DELETE').length, 1);
  } finally {
    globalThis.fetch = originalFetch;
    restoreEnv();
  }
});

test('une publication concurrente est relue puis fusionnée au lieu d’écraser l’autre administrateur', async () => {
  const envNames = ['SUPABASE_URL', 'SUPABASE_SECRET_KEY', 'SUPABASE_SERVICE_ROLE_KEY', 'MSP_AI_SESSION_SECRET', 'NODE_ENV'];
  const restoreEnv = saveEnv(envNames);
  const originalFetch = globalThis.fetch;
  try {
    process.env.SUPABASE_URL = 'https://supabase.test';
    process.env.SUPABASE_SECRET_KEY = 'sb_secret_test_key';
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    process.env.MSP_AI_SESSION_SECRET = 'oral-resource-session-secret-32-bytes-minimum';
    process.env.NODE_ENV = 'test';
    const access = {
      id: 'oral-team-token-concurrency-test', token_hash: '', display_name: 'Responsable Ressources', role: 'team',
      is_active: true, expires_at: new Date(Date.now() + 86_400_000).toISOString(), daily_limit: 25,
    };
    const resourceFromOtherAdmin = oralResource({
      id: 'oral-other-admin', snapshotId: 'upload_competitor_1', title: 'Publication concurrente',
      file: { path: 'upload_competitor_1/oral-other-admin/resource.mp4', fileName: 'video.mp4', mimeType: 'video/mp4', size: 30 },
    });
    let catalogRow = {
      catalog_id: 'current', version: 'initial000',
      manifest: {
        format: 'msp-oral-resources-cloud', schemaVersion: 1, publisherId: 'master-soutien-pedagogique',
        version: 'initial000', publishedAt: new Date().toISOString(), resources: [],
      },
    };
    let compareAndSwapAttempts = 0;
    globalThis.fetch = async (input, init = {}) => {
      const url = String(input);
      if (url.includes('/rest/v1/msp_ai_access_tokens?') && init.method === 'PATCH') return new Response(null, { status: 204 });
      if (url.includes('/rest/v1/msp_ai_access_tokens?')) return Response.json([access]);
      if (url.includes('/rest/v1/msp_oral_resources_catalog?')) {
        if (init.method === 'PATCH') {
          compareAndSwapAttempts++;
          if (url.includes('version=eq.initial000')) {
            catalogRow = {
              catalog_id: 'current', version: 'competitor000',
              manifest: {
                format: 'msp-oral-resources-cloud', schemaVersion: 1, publisherId: 'master-soutien-pedagogique',
                version: 'competitor000', publishedAt: new Date().toISOString(), resources: [resourceFromOtherAdmin],
              },
            };
            return Response.json([]);
          }
          assert.ok(url.includes('version=eq.competitor000'));
          catalogRow = { ...catalogRow, ...JSON.parse(init.body) };
          return Response.json([catalogRow]);
        }
        return Response.json([catalogRow]);
      }
      throw new Error(`Unexpected mocked request: ${url}`);
    };
    const cookie = await openSession('team', access);
    const published = responseMock();
    await handleOralResourceCloud(request(cookie, { action: 'publish', resource: oralResource() }), published);
    assert.equal(published.statusCode, 200);
    assert.equal(compareAndSwapAttempts, 2);
    assert.deepEqual(new Set(catalogRow.manifest.resources.map((item) => item.id)), new Set(['oral-other-admin', 'oral-poesie-test_1']));
  } finally {
    globalThis.fetch = originalFetch;
    restoreEnv();
  }
});

test('le serveur refuse les extensions interdites et les chemins de fichier non conformes', async () => {
  const envNames = ['SUPABASE_URL', 'SUPABASE_SECRET_KEY', 'SUPABASE_SERVICE_ROLE_KEY', 'MSP_AI_SESSION_SECRET', 'NODE_ENV'];
  const restoreEnv = saveEnv(envNames);
  const originalFetch = globalThis.fetch;
  try {
    process.env.SUPABASE_URL = 'https://supabase.test';
    process.env.SUPABASE_SECRET_KEY = 'sb_secret_test_key';
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    process.env.MSP_AI_SESSION_SECRET = 'oral-resource-session-secret-32-bytes-minimum';
    process.env.NODE_ENV = 'test';
    const access = {
      id: 'oral-team-token-invalid-test', token_hash: '', display_name: 'Administrateur', role: 'team',
      is_active: true, expires_at: new Date(Date.now() + 86_400_000).toISOString(), daily_limit: 25,
    };
    globalThis.fetch = async (input, init = {}) => {
      const url = String(input);
      if (url.includes('/rest/v1/msp_ai_access_tokens?') && init.method === 'PATCH') return new Response(null, { status: 204 });
      if (url.includes('/rest/v1/msp_ai_access_tokens?')) return Response.json([access]);
      throw new Error(`Unexpected request: ${url}`);
    };
    const cookie = await openSession('team', access);
    const invalid = responseMock();
    await handleOralResourceCloud(request(cookie, {
      action: 'sign-upload', snapshotId: 'upload_12345678', resourceId: 'oral-unsafe',
      fileName: 'payload.exe', path: 'upload_12345678/oral-unsafe/resource.exe', mimeType: 'application/octet-stream', size: 10,
    }), invalid);
    assert.equal(invalid.statusCode, 400);
    assert.equal(invalid.json().error, 'ORAL_UPLOAD_INVALID');

    const traversal = responseMock();
    await handleOralResourceCloud(request(cookie, {
      action: 'sign-upload', snapshotId: 'upload_12345678', resourceId: 'oral-unsafe',
      fileName: 'payload.mp4', path: 'upload_12345678/oral-unsafe/../resource.mp4', mimeType: 'video/mp4', size: 10,
    }), traversal);
    assert.equal(traversal.statusCode, 400);
  } finally {
    globalThis.fetch = originalFetch;
    restoreEnv();
  }
});

test('le serveur accepte un catalogue oral de 850 MiB et refuse le byte suivant', async () => {
  const envNames = ['SUPABASE_URL', 'SUPABASE_SECRET_KEY', 'SUPABASE_SERVICE_ROLE_KEY', 'MSP_AI_SESSION_SECRET', 'NODE_ENV'];
  const restoreEnv = saveEnv(envNames);
  const originalFetch = globalThis.fetch;
  const limit = 850 * 1024 * 1024;
  try {
    process.env.SUPABASE_URL = 'https://supabase.test';
    process.env.SUPABASE_SECRET_KEY = 'sb_secret_test_key';
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    process.env.MSP_AI_SESSION_SECRET = 'oral-resource-session-secret-32-bytes-minimum';
    process.env.NODE_ENV = 'test';
    assert.equal(ORAL_RESOURCE_CLOUD_LIMITS.totalBytes, limit);

    const makeResource = (index, size) => {
      const id = `oral-limit-${String(index).padStart(2, '0')}`;
      const snapshotId = `upload_limit_${String(index).padStart(2, '0')}`;
      const base = oralResource();
      return {
        ...base,
        id,
        snapshotId,
        file: {
          path: `${snapshotId}/${id}/resource.mp3`,
          fileName: `fichier-${index}.mp3`,
          mimeType: 'audio/mpeg',
          size,
        },
      };
    };
    const sizes = Array.from({ length: 20 }, (_, index) => index < 19 ? 45_000_000 : limit - 19 * 45_000_000 - 1);
    const existing = sizes.map((size, index) => makeResource(index, size));
    const version = 'cataloginit000';
    let catalogRow = {
      catalog_id: 'current',
      version,
      manifest: {
        format: 'msp-oral-resources-cloud', schemaVersion: 1,
        publisherId: 'master-soutien-pedagogique', version,
        publishedAt: new Date().toISOString(), resources: existing,
      },
    };
    const access = {
      id: 'oral-team-token-850-test', token_hash: '', display_name: 'Responsable Ressources', role: 'team',
      is_active: true, expires_at: new Date(Date.now() + 86_400_000).toISOString(), daily_limit: 25,
    };
    globalThis.fetch = async (input, init = {}) => {
      const url = String(input);
      if (url.includes('/rest/v1/msp_ai_access_tokens?') && init.method === 'PATCH') return new Response(null, { status: 204 });
      if (url.includes('/rest/v1/msp_ai_access_tokens?')) return Response.json([access]);
      if (url.includes('/rest/v1/msp_oral_resources_catalog?')) {
        if (init.method === 'PATCH') {
          catalogRow = { ...catalogRow, ...JSON.parse(init.body) };
          return Response.json([catalogRow]);
        }
        return Response.json([catalogRow]);
      }
      throw new Error(`Unexpected request: ${url}`);
    };

    const cookie = await openSession('team', access);
    const accepted = responseMock();
    await handleOralResourceCloud(request(cookie, { action: 'publish', resource: makeResource(20, 1) }), accepted);
    assert.equal(accepted.statusCode, 200);
    assert.equal(catalogRow.manifest.resources.reduce((sum, item) => sum + item.file.size, 0), limit);

    const rejected = responseMock();
    await handleOralResourceCloud(request(cookie, { action: 'publish', resource: makeResource(21, 1) }), rejected);
    assert.equal(rejected.statusCode, 413);
    assert.equal(rejected.json().error, 'ORAL_CATALOG_TOO_LARGE');
    assert.equal(catalogRow.manifest.resources.length, 21, 'le dépassement ne doit pas remplacer le catalogue valide');
  } finally {
    globalThis.fetch = originalFetch;
    restoreEnv();
  }
});
