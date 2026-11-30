import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const componentPaths = [
  '../src/components/AccessGate.tsx',
  '../src/components/SubscriptionActivationScreen.tsx',
  '../src/components/SchoolSpaceScreen.tsx',
];
const components = await Promise.all(componentPaths.map((path) =>
  readFile(new URL(path, import.meta.url), 'utf8')));

 test('les trois parcours d’activation reconnaissent le format six chiffres avant le chemin MSP1', () => {
  for (const source of components) {
    assert.match(source, /isSixDigitLegacyLicenseCode\(/);
    assert.match(source, /activateLegacyCode\(/);
    assert.match(source, /legacyActivationErrorMessage\(/);
  }
  assert.match(components[2], /activateLegacyCode\(actName\.trim\(\), actCode, SCHOOL_OFFERS\)/,
    'l’espace École n’accepte un ancien code que pour une formule École');
});

test('l’accès hors ligne utilise l’échéance enregistrée et stocke la validation unique sur l’appareil', async () => {
  const [activation, profile] = await Promise.all([
    readFile(new URL('../src/utils/legacyActivation.ts', import.meta.url), 'utf8'),
    readFile(new URL('../src/utils/userProfile.ts', import.meta.url), 'utf8'),
  ]);
  assert.match(activation, /verifyLegacyLicenseOnline\(normalizedName, code\)/);
  assert.match(activation, /expiresAt: result\.expiresAt/);
  assert.match(activation, /activationMethod: 'legacy-online'/);
  assert.match(activation, /onlineValidatedAt: verifiedAt/);
  assert.match(profile, /expiresAt: Number\.isFinite\(suppliedExpiry\)/);
  assert.match(profile, /localStorage\.setItem\(ACTIVATION_KEY, JSON\.stringify\(data\)\)/);
  assert.doesNotMatch(activation, /clearAllExcept|indexedDB\.deleteDatabase/);
});

test('l’import distant des 6 chiffres est désactivé par défaut dans la préparation locale', async () => {
  const [admin, env] = await Promise.all([
    readFile(new URL('../src/components/AdminDashboardScreen.tsx', import.meta.url), 'utf8'),
    readFile(new URL('../.env.example', import.meta.url), 'utf8'),
  ]);
  assert.match(admin, /VITE_ENABLE_LEGACY_LICENSE_IMPORT === 'true'/);
  assert.match(admin, /disabled=\{!LEGACY_IMPORT_ENABLED/);
  assert.match(admin, /Aucun code n’est transmis dans cette version/);
  assert.match(env, /VITE_ENABLE_LEGACY_LICENSE_IMPORT=false/);
  assert.match(env, /MSP_LEGACY_LICENSE_IMPORT_ENABLED=false/);
});
