import type { SubscriptionPlan } from './simpleCode';

const LICENSE_VERSION = 'MSP1';
const LICENSE_TERM_SECONDS = 365 * 24 * 60 * 60;
const LICENSE_PUBLIC_KEY = import.meta.env.VITE_MSP_LICENSE_PUBLIC_KEY || '';
const KNOWN_PLANS: readonly SubscriptionPlan[] = [
  'essentiel', 'complet', 'pro', 'ecole-primaire', 'ecole-complete',
];
const textEncoder = new TextEncoder();
let publicKeyPromise: Promise<CryptoKey> | null = null;

export interface VerifiedLicense {
  code: string;
  name: string;
  plan: SubscriptionPlan;
  issuedAt: number;
  codeExpiresAt: number;
}

interface LicensePayload {
  v: 1;
  n: string;
  p: SubscriptionPlan;
  i: number;
  e: number;
  j: string;
}

/** Même normalisation sur le serveur et sur l’app (casse, accents, espaces). */
export function normalizeName(name: string): string {
  return String(name || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ');
}

/** Les espaces de présentation peuvent être retirés, mais la casse du jeton est significative. */
export function cleanLicenseCode(code: string): string {
  return String(code || '').trim().replace(/\s+/g, '');
}

export function isLicensePublicKeyConfigured(): boolean {
  return LICENSE_PUBLIC_KEY.trim().length > 0;
}

function binaryStringToBuffer(binary: string): ArrayBuffer {
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index);
  return bytes.buffer;
}

function decodeBase64Url(value: string): ArrayBuffer {
  if (!/^[A-Za-z0-9_-]+$/.test(value)) throw new Error('BASE64URL_INVALID');
  const base64 = value.replace(/-/g, '+').replace(/_/g, '/');
  const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
  return binaryStringToBuffer(atob(padded));
}

function decodeBase64(value: string): ArrayBuffer {
  const normalized = value.trim().replace(/-/g, '+').replace(/_/g, '/');
  if (!normalized || !/^[A-Za-z0-9+/]+={0,2}$/.test(normalized)) throw new Error('BASE64_INVALID');
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
  return binaryStringToBuffer(atob(padded));
}

function getPublicKey(): Promise<CryptoKey> {
  if (!isLicensePublicKeyConfigured()) throw new Error('LICENSE_PUBLIC_KEY_NOT_CONFIGURED');
  if (!globalThis.crypto?.subtle) throw new Error('WEBCRYPTO_UNAVAILABLE');
  if (!publicKeyPromise) {
    publicKeyPromise = globalThis.crypto.subtle.importKey(
      'spki',
      decodeBase64(LICENSE_PUBLIC_KEY),
      { name: 'Ed25519' },
      false,
      ['verify'],
    ).catch((error) => {
      publicKeyPromise = null;
      throw error;
    });
  }
  return publicKeyPromise;
}

function isLicensePayload(value: unknown): value is LicensePayload {
  if (!value || typeof value !== 'object') return false;
  const payload = value as Partial<LicensePayload>;
  if (payload.v !== 1 || typeof payload.n !== 'string' || payload.n.length < 2 || payload.n.length > 160) return false;
  if (!KNOWN_PLANS.includes(payload.p as SubscriptionPlan)) return false;
  if (!Number.isSafeInteger(payload.i) || !Number.isSafeInteger(payload.e) || (payload.e as number) <= (payload.i as number)) return false;
  if ((payload.e as number) - (payload.i as number) > LICENSE_TERM_SECONDS + 5) return false;
  if (typeof payload.j !== 'string' || !/^[A-Za-z0-9_-]{20,32}$/.test(payload.j)) return false;
  return true;
}

/**
 * Vérifie localement un jeton MSP1 signé Ed25519. Aucune requête réseau n’est
 * nécessaire pour authentifier le code ou lire son forfait et sa date limite.
 */
export async function verifySignedLicense(name: string, code: string): Promise<VerifiedLicense | null> {
  const normalizedCode = cleanLicenseCode(code);
  if (!name.trim() || normalizedCode.length < 32 || normalizedCode.length > 1024) return null;

  const parts = normalizedCode.split('.');
  if (parts.length !== 3 || parts[0] !== LICENSE_VERSION) return null;
  const [version, encodedPayload, encodedSignature] = parts;

  let payload: unknown;
  let signature: ArrayBuffer;
  try {
    payload = JSON.parse(new TextDecoder().decode(decodeBase64Url(encodedPayload)));
    signature = decodeBase64Url(encodedSignature);
  } catch {
    return null;
  }
  if (signature.byteLength !== 64 || !isLicensePayload(payload)) return null;
  if (payload.n !== normalizeName(name)) return null;

  const nowSeconds = Math.floor(Date.now() / 1000);
  if (payload.i > nowSeconds + 60 || payload.e <= nowSeconds) return null;

  const key = await getPublicKey();
  const valid = await globalThis.crypto.subtle.verify(
    { name: 'Ed25519' },
    key,
    signature,
    textEncoder.encode(`${version}.${encodedPayload}`),
  );
  if (!valid) return null;

  return {
    code: normalizedCode,
    name: payload.n,
    plan: payload.p,
    issuedAt: payload.i * 1000,
    codeExpiresAt: payload.e * 1000,
  };
}

/** Reconnaît seulement pour expliquer qu’un ancien code doit être réémis. */
export function isLegacyActivationCode(code: string): boolean {
  const normalized = String(code || '').trim().replace(/[\s-]/g, '');
  return /^\d{6}$/.test(normalized) || /^[A-F0-9]{16}$/i.test(normalized);
}
