import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { mkdtemp, rm } from 'node:fs/promises';

const tempDir = await mkdtemp(resolve(tmpdir(), 'msp-legacy-activation-'));
const bundlePath = resolve(tempDir, 'legacyActivation.mjs');
await build({
  entryPoints: ['src/utils/legacyActivation.ts'],
  bundle: true,
  platform: 'node',
  format: 'esm',
  outfile: bundlePath,
  target: 'node20',
});
const { activateLegacyCode } = await import(pathToFileURL(bundlePath).href);
const profilePath = resolve(tempDir, 'userProfile.mjs');
await build({
  entryPoints: ['src/utils/userProfile.ts'],
  bundle: true,
  platform: 'node',
  format: 'esm',
  outfile: profilePath,
  target: 'node20',
});
const profile = await import(pathToFileURL(profilePath).href);

function memoryStorage(initial = {}) {
  const values = new Map(Object.entries(initial));
  return {
    getItem(key) { return values.has(key) ? values.get(key) : null; },
    setItem(key, value) { values.set(key, String(value)); },
    removeItem(key) { values.delete(key); },
    snapshot() { return Object.fromEntries(values); },
  };
}

const previousStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
const previousNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
const previousFetch = globalThis.fetch;

test('un ancien code est validé une fois, garde son échéance exacte et fonctionne ensuite hors ligne sans toucher aux données', async () => {
  const userData = JSON.stringify({ teacherName: 'Awa Test', schoolName: 'École Test', commune: 'Cotonou' });
  const storage = memoryStorage({
    msp_profile: userData,
    msp_student_records: JSON.stringify([{ id: 'student-1', name: 'Élève conservé' }]),
  });
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: storage });
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { onLine: true } });

  const expiresAt = Date.now() + 45 * 86400000;
  let calls = 0;
  globalThis.fetch = async (url, init) => {
    calls++;
    assert.equal(String(url), '/api/licenses/legacy-verify');
    assert.equal(init.method, 'POST');
    assert.equal(init.credentials, 'same-origin');
    assert.deepEqual(JSON.parse(init.body), { name: 'Élodie Adjovi', code: '123456' });
    return new Response(JSON.stringify({ status: 'active', plan: 'pro', expiresAt }), { status: 200 });
  };

  const outcome = await activateLegacyCode('  Élodie Adjovi ', '123 456');
  assert.equal(outcome.status, 'activated');
  assert.equal(outcome.plan, 'pro');
  assert.equal(outcome.expiresAt, expiresAt);
  assert.equal(calls, 1);

  const activation = profile.getActivation();
  assert.equal(activation.code, '123456');
  assert.equal(activation.plan, 'pro');
  assert.equal(activation.expiresAt, expiresAt, 'l’échéance de l’inventaire n’est pas remplacée par +365 jours');
  assert.equal(activation.activationMethod, 'legacy-online');
  assert.equal(typeof activation.onlineValidatedAt, 'number');
  assert.equal(profile.isActivated(), true);
  assert.equal(profile.getActivationChrono().plan, 'pro');
  assert.equal(calls, 1, 'les lectures locales au démarrage ne revalident pas le code en ligne');

  const saved = storage.snapshot();
  assert.equal(saved.msp_profile, userData);
  assert.equal(saved.msp_student_records, JSON.stringify([{ id: 'student-1', name: 'Élève conservé' }]));
  assert.equal(Object.keys(saved).length, 3, 'seule la nouvelle clé msp_activation a été ajoutée');
});

test('hors ligne ou code inconnu, l’activation est refusée sans écraser l’activation existante', async () => {
  const existing = JSON.stringify({ activated: true, name: 'Ancien titulaire', code: '111111', activatedAt: Date.now(), expiresAt: Date.now() + 86400000, plan: 'complet' });
  const storage = memoryStorage({ msp_activation: existing, msp_profile: '{"teacherName":"Préservé","schoolName":"École"}' });
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: storage });
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { onLine: false } });
  let calls = 0;
  globalThis.fetch = async () => { calls++; throw new Error('should not fetch while offline'); };

  const offline = await activateLegacyCode('Élodie Adjovi', '123456');
  assert.equal(offline.status, 'service_unavailable');
  assert.equal(calls, 0);
  assert.equal(storage.getItem('msp_activation'), existing);

  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { onLine: true } });
  globalThis.fetch = async () => {
    calls++;
    return new Response(JSON.stringify({ status: 'not_found' }), { status: 200 });
  };
  const unknown = await activateLegacyCode('Élodie Adjovi', '654321');
  assert.equal(unknown.status, 'invalid_or_expired');
  assert.equal(calls, 1);
  assert.equal(storage.getItem('msp_activation'), existing);
});

test('les entrées locales révoquées et les codes incompatibles avec un espace École ne sont pas enregistrés', async () => {
  const storage = memoryStorage({
    msp_vault_revocations: JSON.stringify([{ code: '222222', reason: 'retire', by: 'admin', at: Date.now() }]),
  });
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: storage });
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { onLine: true } });
  let calls = 0;
  globalThis.fetch = async () => {
    calls++;
    return new Response(JSON.stringify({ status: 'active', plan: 'complet', expiresAt: Date.now() + 60 * 86400000 }), { status: 200 });
  };

  const revoked = await activateLegacyCode('Élodie Adjovi', '222222');
  assert.equal(revoked.status, 'locally_revoked');
  assert.equal(calls, 0);

  const mismatch = await activateLegacyCode('Élodie Adjovi', '333333', ['ecole-primaire', 'ecole-complete']);
  assert.deepEqual(mismatch, { status: 'plan_mismatch', plan: 'complet' });
  assert.equal(calls, 1);
  assert.equal(storage.getItem('msp_activation'), null, 'un code de formule incorrecte n’active pas l’espace École');
});

test.after(async () => {
  if (previousStorage) Object.defineProperty(globalThis, 'localStorage', previousStorage);
  else delete globalThis.localStorage;
  if (previousNavigator) Object.defineProperty(globalThis, 'navigator', previousNavigator);
  else delete globalThis.navigator;
  globalThis.fetch = previousFetch;
  await rm(tempDir, { recursive: true, force: true });
});
