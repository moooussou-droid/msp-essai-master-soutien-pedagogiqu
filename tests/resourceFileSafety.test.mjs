import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { mkdtemp, rm } from 'node:fs/promises';

const tempDir = await mkdtemp(resolve(tmpdir(), 'msp-resource-safety-'));
const bundlePath = resolve(tempDir, 'resourceFileSafety.mjs');
const resourcesDbBundlePath = resolve(tempDir, 'resourcesDB.mjs');
await Promise.all([
  build({
    entryPoints: ['src/utils/resourceFileSafety.ts'],
    bundle: true,
    platform: 'node',
    format: 'esm',
    outfile: bundlePath,
    target: 'node20',
  }),
  build({
    entryPoints: ['src/utils/resourcesDB.ts'],
    bundle: true,
    platform: 'node',
    format: 'esm',
    outfile: resourcesDbBundlePath,
    target: 'node20',
  }),
]);
const { canOpenResourceInline, canPreviewResourceAsImage, safeExternalHttpUrl } = await import(pathToFileURL(bundlePath).href);
const { getYouTubeId } = await import(pathToFileURL(resourcesDbBundlePath).href);

test('formats inertes et explicitement permis restent prévisualisables', () => {
  for (const type of ['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'application/pdf', 'text/plain', 'text/csv', 'video/mp4', 'audio/mpeg']) {
    assert.equal(canOpenResourceInline(type), true, type);
  }
  assert.equal(canPreviewResourceAsImage('image/png'), true);
  assert.equal(canPreviewResourceAsImage('image/png; charset=binary'), true);
});

test('HTML, SVG, XML, scripts et types MIME inconnus sont download-only', () => {
  for (const type of ['text/html', 'application/xhtml+xml', 'image/svg+xml', 'image/svg+xml;charset=utf-8', 'application/xml', 'text/xml', 'application/javascript', 'text/javascript', 'application/octet-stream', '']) {
    assert.equal(canOpenResourceInline(type), false, type || '(vide)');
    assert.equal(canPreviewResourceAsImage(type), false, type || '(vide)');
  }
});

test('les liens de ressources n’acceptent que des URL HTTP(S) sans credentials ni caractères de contrôle', () => {
  assert.equal(safeExternalHttpUrl('https://example.org/ressource'), 'https://example.org/ressource');
  assert.equal(safeExternalHttpUrl('http://example.org/a%20b'), 'http://example.org/a%20b');
  for (const value of ['javascript:alert(1)', 'data:text/html,hello', 'file:///etc/passwd', '/relative/path', 'https://user:pass@example.org/', 'https://example.org/\n@evil']) {
    assert.equal(safeExternalHttpUrl(value), null, value);
  }
});

test('les liens YouTube sont reconnus uniquement sur les domaines officiels', () => {
  assert.equal(getYouTubeId('https://www.youtube.com/watch?v=abcdefghijk'), 'abcdefghijk');
  assert.equal(getYouTubeId('https://youtu.be/abcdefghijk'), 'abcdefghijk');
  assert.equal(getYouTubeId('https://m.youtube.com/shorts/abcdefghijk'), 'abcdefghijk');
  assert.equal(getYouTubeId('https://evil.example/redirect?to=https://youtube.com/watch?v=abcdefghijk'), null);
  assert.equal(getYouTubeId('javascript:alert(1)'), null);
  assert.equal(getYouTubeId('https://youtube.com/watch?v=too-short'), null);
});

test.after(async () => {
  await rm(tempDir, { recursive: true, force: true });
});
