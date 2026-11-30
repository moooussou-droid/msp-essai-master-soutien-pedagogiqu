import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, randomBytes, sign } from 'node:crypto';
import { build } from 'esbuild';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { mkdtemp, rm } from 'node:fs/promises';

const { privateKey, publicKey } = generateKeyPairSync('ed25519', {
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  publicKeyEncoding: { type: 'spki', format: 'der' },
});
const publicKeyBase64 = publicKey.toString('base64');
const tempDir = await mkdtemp(resolve(tmpdir(), 'msp-license-offline-'));
const bundlePath = resolve(tempDir, 'license.mjs');
await build({
  entryPoints: ['src/utils/license.ts'],
  bundle: true,
  platform: 'node',
  format: 'esm',
  outfile: bundlePath,
  target: 'node20',
  define: { 'import.meta.env.VITE_MSP_LICENSE_PUBLIC_KEY': JSON.stringify(publicKeyBase64) },
});
const { normalizeName, verifySignedLicense, isLegacyActivationCode } = await import(pathToFileURL(bundlePath).href);

function issueLicense({ name = 'Élodie  ADJOVI', plan = 'ecole-primaire', issuedAt, expiresAt } = {}) {
  const now = Math.floor(Date.now() / 1000);
  const i = issuedAt ?? now;
  const e = expiresAt ?? now + 365 * 24 * 60 * 60;
  const payload = { v: 1, n: normalizeName(name), p: plan, i, e, j: randomBytes(16).toString('base64url') };
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const unsigned = `MSP1.${encoded}`;
  const signature = sign(null, Buffer.from(unsigned), privateKey).toString('base64url');
  return `${unsigned}.${signature}`;
}

test('une licence Ed25519 valide se vérifie localement et lie le nom ainsi que le forfait', async () => {
  const code = issueLicense();
  const result = await verifySignedLicense('  ELODIE Adjovi ', code);
  assert.equal(result?.plan, 'ecole-primaire');
  assert.equal(result?.name, 'elodie adjovi');
  assert.equal(result?.code, code);
  assert.equal(typeof result?.issuedAt, 'number');
  assert.equal(typeof result?.codeExpiresAt, 'number');
});

test('la signature, le nom, la date et la formule ne peuvent pas être altérés', async () => {
  const code = issueLicense();
  const [version, encodedPayload, encodedSignature] = code.split('.');
  const payload = JSON.parse(Buffer.from(encodedPayload, 'base64url').toString('utf8'));
  payload.p = 'complet';
  const tamperedPayload = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const invalidSignature = `${version}.${tamperedPayload}.${encodedSignature}`;
  const changedFirstSignatureChar = encodedSignature[0] === 'A' ? 'B' : 'A';
  const badSignature = `${version}.${encodedPayload}.${changedFirstSignatureChar}${encodedSignature.slice(1)}`;

  assert.equal(await verifySignedLicense('Élodie ADJOVI', invalidSignature), null);
  assert.equal(await verifySignedLicense('Autre personne', code), null);
  assert.equal(await verifySignedLicense('Élodie ADJOVI', badSignature), null);
  assert.equal(await verifySignedLicense('Élodie ADJOVI', issueLicense({ plan: 'unknown-plan' })), null);

  const now = Math.floor(Date.now() / 1000);
  assert.equal(await verifySignedLicense('Élodie ADJOVI', issueLicense({ issuedAt: now - 366 * 86400, expiresAt: now - 1 })), null);
  assert.equal(await verifySignedLicense('Élodie ADJOVI', issueLicense({ issuedAt: now + 3600, expiresAt: now + 86400 })), null);
});

test('les anciens codes courts sont détectés pour migration mais ne valident pas une licence MSP1', async () => {
  assert.equal(isLegacyActivationCode('783 423'), true);
  assert.equal(isLegacyActivationCode('A1B2-C3D4-E5F6-7890'), true);
  assert.equal(isLegacyActivationCode('MSP1.invalid'), false);
  assert.equal(await verifySignedLicense('Enseignant', '783423'), null);
});

test.after(async () => {
  await rm(tempDir, { recursive: true, force: true });
});
