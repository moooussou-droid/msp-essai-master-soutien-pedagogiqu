import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { mkdtemp, rm } from 'node:fs/promises';

const tempDir = await mkdtemp(resolve(tmpdir(), 'msp-user-profile-'));
const bundlePath = resolve(tempDir, 'userProfile.mjs');
await build({
  entryPoints: ['src/utils/userProfile.ts'],
  bundle: true,
  platform: 'node',
  format: 'esm',
  outfile: bundlePath,
  target: 'node20',
});
const profile = await import(pathToFileURL(bundlePath).href);

function memoryStorage() {
  const values = new Map();
  return {
    getItem(key) { return values.has(key) ? values.get(key) : null; },
    setItem(key, value) { values.set(key, String(value)); },
    removeItem(key) { values.delete(key); },
  };
}

const previousStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');

test('un abonnement est fermé à l’échéance exacte, même si le compteur affiche encore zéro jour', () => {
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: memoryStorage() });
  const now = Date.now();
  globalThis.localStorage.setItem('msp_activation', JSON.stringify({
    activated: true,
    name: 'Enseignant test',
    code: '123456',
    activatedAt: now - 365 * 86_400_000,
    expiresAt: now - 1,
    plan: 'complet',
  }));

  const chrono = profile.getActivationChrono();
  assert.equal(chrono.expired, true);
  assert.ok(chrono.daysLeft === 0);
  assert.equal(profile.isActivated(), false);
});

test('une activation encore valable garde l’accès', () => {
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: memoryStorage() });
  const now = Date.now();
  globalThis.localStorage.setItem('msp_activation', JSON.stringify({
    activated: true,
    name: 'Enseignant test',
    code: '123456',
    activatedAt: now,
    expiresAt: now + 86_400_000,
    plan: 'complet',
  }));
  assert.equal(profile.getActivationChrono().expired, false);
  assert.equal(profile.isActivated(), true);
});

test.after(async () => {
  if (previousStorage) Object.defineProperty(globalThis, 'localStorage', previousStorage);
  else delete globalThis.localStorage;
  await rm(tempDir, { recursive: true, force: true });
});
