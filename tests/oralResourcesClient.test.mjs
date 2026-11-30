import test from 'node:test';
import assert from 'node:assert/strict';
import 'fake-indexeddb/auto';
import { build } from 'esbuild';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const tempDir = mkdtempSync(join(process.cwd(), '.tmp-oral-resource-client-'));
const bundlePath = join(tempDir, 'oralResourcesCloud.cjs');
await build({
  entryPoints: ['src/utils/oralResourcesCloud.ts'],
  bundle: true,
  platform: 'node',
  format: 'cjs',
  outfile: bundlePath,
  target: 'node20',
});
writeFileSync(join(tempDir, 'package.json'), '{"type":"commonjs"}');
const requireFromBundle = createRequire(bundlePath);
const cloud = requireFromBundle(bundlePath);

function resource(overrides = {}) {
  return {
    id: 'oral-poesie-123456',
    snapshotId: 'upload_12345678',
    title: 'Le baobab',
    kind: 'poesie',
    level: 'CE1',
    language: 'Français',
    theme: 'Nature',
    duration: '1 min',
    objective: 'Lire et mémoriser.',
    author: 'Équipe MSP',
    file: {
      path: 'upload_12345678/oral-poesie-123456/resource.mp3',
      fileName: 'le-baobab.mp3',
      mimeType: 'audio/mpeg',
      size: 4,
    },
    createdAt: Date.now(),
    publishedAt: new Date().toISOString(),
    ...overrides,
  };
}

function catalog(items = [resource()]) {
  return {
    format: 'msp-oral-resources-cloud',
    schemaVersion: 1,
    publisherId: 'master-soutien-pedagogique',
    version: '0123456789abcdef',
    publishedAt: new Date().toISOString(),
    resources: items,
  };
}

function memoryStorage() {
  const map = new Map();
  return {
    getItem(key) { return map.has(key) ? map.get(key) : null; },
    setItem(key, value) { map.set(key, String(value)); },
    removeItem(key) { map.delete(key); },
    clear() { map.clear(); },
  };
}

const originalStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
const originalFetch = globalThis.fetch;

test('le navigateur n’accepte que MP3, MP4, TXT, DOC/DOCX et PDF dans les limites prévues', () => {
  assert.equal(cloud.validatePublishedOralFile({ name: 'chant.MP3', size: 20 }), null);
  assert.equal(cloud.validatePublishedOralFile({ name: 'lecture.docx', size: 20 }), null);
  assert.equal(cloud.validatePublishedOralFile({ name: 'partition.exe', size: 20 }), 'Formats acceptés : MP3, MP4, TXT, DOC, DOCX et PDF.');
  assert.match(cloud.validatePublishedOralFile({ name: 'video.mp4', size: 50_000_000 }), /45 Mo/);
});

test('le catalogue est validé et les chemins de stockage sont produits à partir de chemins encodés sûrs', () => {
  const valid = cloud.validatePublishedOralCatalog(catalog());
  assert.equal(valid.resources[0].title, 'Le baobab');
  assert.match(cloud.publicOralResourceUrl(valid.resources[0]), /\/storage\/v1\/object\/public\/msp-arts-oraux\/upload_12345678\/oral-poesie-123456\/resource\.mp3$/);
  assert.throws(() => cloud.validatePublishedOralCatalog(catalog([resource(), resource()])), /identifiant en double/);
  assert.throws(() => cloud.validatePublishedOralCatalog(catalog([resource({ file: { ...resource().file, path: 'upload_12345678/../../x.mp3' } })])), /incomplète|invalide/);
});

test('le navigateur accepte exactement 850 MiB de catalogue, mais refuse le byte supplémentaire', () => {
  const limit = 850 * 1024 * 1024;
  assert.equal(cloud.ORAL_CLOUD_LIMITS.totalBytes, limit);
  const resourceAtSize = (index, size) => {
    const id = `oral-limit-${index}`;
    const snapshotId = `upload_${String(index).padStart(8, '0')}`;
    return resource({
      id,
      snapshotId,
      file: {
        path: `${snapshotId}/${id}/resource.mp3`,
        fileName: `fichier-${index}.mp3`,
        mimeType: 'audio/mpeg',
        size,
      },
    });
  };
  const sizes = Array.from({ length: 20 }, (_, index) => index < 19 ? 45_000_000 : limit - 19 * 45_000_000);
  const atLimit = sizes.map((size, index) => resourceAtSize(index, size));
  assert.equal(cloud.validatePublishedOralCatalog(catalog(atLimit)).resources.length, 20);
  const overLimit = [...atLimit.slice(0, -1), resourceAtSize(19, sizes[19] + 1)];
  assert.throws(() => cloud.validatePublishedOralCatalog(catalog(overLimit)), /dépasse/);
});

test('les métadonnées du catalogue sont mises en cache après synchronisation cloud', async () => {
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: memoryStorage() });
  const current = catalog();
  globalThis.fetch = async (url) => {
    assert.match(String(url), /msp_oral_resources_catalog/);
    return Response.json([{ version: current.version, manifest: current }]);
  };
  try {
    const synced = await cloud.syncPublishedOralCatalog();
    assert.equal(synced.version, current.version);
    assert.equal(cloud.loadCachedPublishedOralCatalog().resources[0].id, current.resources[0].id);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('l’administration envoie le fichier au dépôt signé puis publie ses seules métadonnées', async () => {
  const actions = [];
  let uploadedFileSize = 0;
  globalThis.fetch = async (input, init = {}) => {
    const url = String(input);
    if (url === '/api/ai/oral-resources') {
      const body = JSON.parse(init.body);
      actions.push(body.action);
      if (body.action === 'sign-upload') {
        assert.equal(body.fileName, 'comptine.txt');
        assert.equal(body.mimeType, 'text/plain');
        return Response.json({ uploadUrl: 'https://storage.example/signed', token: 'short-lived' });
      }
      assert.equal(body.action, 'publish');
      assert.equal(body.resource.file.fileName, 'comptine.txt');
      assert.equal(body.resource.file.size, 7);
      return Response.json({ published: true });
    }
    assert.equal(url, 'https://storage.example/signed');
    assert.equal(init.method, 'PUT');
    uploadedFileSize = init.body.size;
    return new Response(null, { status: 200 });
  };
  try {
    const published = await cloud.publishOralResourceToCloud({
      title: 'La comptine', kind: 'comptine', level: 'CI', language: 'Français',
      theme: 'École', duration: '1 min', objective: 'Écouter.', author: 'Équipe MSP',
    }, new File(['Bonjour'], 'comptine.txt', { type: 'text/plain' }));
    assert.deepEqual(actions, ['sign-upload', 'publish']);
    assert.equal(uploadedFileSize, 7);
    assert.equal(published.file.mimeType, 'text/plain');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('un MP3 publié peut être enregistré en IndexedDB et réutilisé hors connexion', async () => {
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: memoryStorage() });
  const item = resource();
  const manifest = catalog([item]);
  globalThis.localStorage.setItem('msp_oral_resources_cloud_catalog_v1', JSON.stringify(manifest));
  globalThis.fetch = async (url) => {
    assert.equal(String(url), cloud.publicOralResourceUrl(item));
    return new Response(new Blob([new Uint8Array([73, 68, 51, 4])], { type: 'audio/mpeg' }), { status: 200 });
  };
  try {
    const saved = await cloud.downloadPublishedOralFile(item);
    assert.equal(saved.size, 4);
    const cached = await cloud.getCachedPublishedOralFile(item);
    assert.equal(cached.fileName, 'le-baobab.mp3');
    assert.equal(cached.description, item.file.path);
    assert.deepEqual([...new Uint8Array(await cached.blob.arrayBuffer())], [73, 68, 51, 4]);
    await cloud.deleteCachedPublishedOralFile(item);
    assert.equal(await cloud.getCachedPublishedOralFile(item), null);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test.after(() => {
  globalThis.fetch = originalFetch;
  if (originalStorage) Object.defineProperty(globalThis, 'localStorage', originalStorage);
  else delete globalThis.localStorage;
  rmSync(tempDir, { recursive: true, force: true });
});
