import type { SubscriptionPlan } from './simpleCode';
import { isSixDigitLegacyLicenseCode, normalizeLegacyLicenseCode } from './legacyLicense';

export interface LicenseRow {
  code: string;
  name: string;
  status: 'active' | 'revoked';
  created_at?: string;
  plan?: SubscriptionPlan | null;
  expires_at?: string | null;
  /** Ancien code sans signature, conservé pour repérage mais non réactivable. */
  legacy?: boolean;
}

export type OnlineLicenseStatus = 'active' | 'revoked' | 'not_found' | 'unavailable';

async function requestJson<T>(path: string, init: RequestInit = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, {
      ...init,
      credentials: 'same-origin',
      headers: {
        ...(init.body ? { 'Content-Type': 'application/json' } : {}),
        ...(init.headers || {}),
      },
    });
  } catch {
    throw new Error('Le service sécurisé est inaccessible. Vérifiez votre connexion Internet puis réessayez.');
  }

  let body: any = {};
  try { body = await response.json(); } catch { /* réponse vide ou non JSON */ }
  if (!response.ok) {
    throw new Error(typeof body?.message === 'string' ? body.message : 'Le service sécurisé a refusé la demande.');
  }
  return body as T;
}

/** Génération privée : le navigateur ne voit jamais la clé de signature. */
export async function generateLicenses(
  name: string,
  plan: SubscriptionPlan,
  count = 5,
): Promise<LicenseRow[]> {
  const result = await requestJson<{ licenses?: LicenseRow[] }>('/api/admin/licenses', {
    method: 'POST',
    body: JSON.stringify({ name, plan, count }),
  });
  if (!Array.isArray(result.licenses)) throw new Error('Le serveur n’a pas renvoyé les codes générés.');
  return result.licenses;
}

/**
 * Vérification de révocation, facultative pour préserver l’activation hors
 * connexion. Une panne réseau n’invalide pas une signature cryptographique.
 */
export async function verifyLicenseOnline(code: string): Promise<OnlineLicenseStatus> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return 'unavailable';
  try {
    const response = await fetch('/api/licenses/verify', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code }),
    });
    if (!response.ok) return 'unavailable';
    const body = await response.json() as { status?: string };
    if (body.status === 'active' || body.status === 'revoked' || body.status === 'not_found') return body.status;
    return 'unavailable';
  } catch {
    return 'unavailable';
  }
}

export type LegacyOnlineLicenseResult =
  | { status: 'active'; plan: SubscriptionPlan; expiresAt: number }
  | { status: 'not_found' | 'unavailable' };

const KNOWN_LICENSE_PLANS: readonly SubscriptionPlan[] = [
  'essentiel', 'complet', 'pro', 'ecole-primaire', 'ecole-complete',
];

/** Vérification en ligne des codes historiques, obligatoire à la première activation. */
export async function verifyLegacyLicenseOnline(
  name: string,
  rawCode: string,
): Promise<LegacyOnlineLicenseResult> {
  const code = normalizeLegacyLicenseCode(rawCode);
  if (!name.trim() || !isSixDigitLegacyLicenseCode(code)) return { status: 'not_found' };
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return { status: 'unavailable' };

  try {
    const response = await fetch('/api/licenses/legacy-verify', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: name.trim(), code }),
    });
    if (!response.ok) return { status: 'unavailable' };
    const body = await response.json() as { status?: string; plan?: string; expiresAt?: number };
    if (body.status !== 'active') return { status: 'not_found' };
    if (!KNOWN_LICENSE_PLANS.includes(body.plan as SubscriptionPlan)
      || !Number.isSafeInteger(body.expiresAt)
      || (body.expiresAt as number) <= Date.now()) {
      return { status: 'not_found' };
    }
    return {
      status: 'active',
      plan: body.plan as SubscriptionPlan,
      expiresAt: body.expiresAt as number,
    };
  } catch {
    return { status: 'unavailable' };
  }
}

export interface LegacyLicenseImportItem {
  code: string;
  name: string;
  plan: SubscriptionPlan;
  expiresAt: number;
  status?: 'active' | 'revoked';
}

/** Import administrateur idempotent; le serveur conserve seulement une empreinte HMAC du code. */
export async function importLegacyLicenses(licenses: LegacyLicenseImportItem[]): Promise<number> {
  const result = await requestJson<{ accepted?: number }>('/api/admin/legacy-licenses', {
    method: 'POST',
    body: JSON.stringify({ licenses }),
  });
  if (result.accepted !== licenses.length) {
    throw new Error('Le serveur n’a pas confirmé la réception de tous les anciens codes.');
  }
  return result.accepted;
}

/** Liste privée des codes, accessible uniquement avec la session administrateur HttpOnly. */
export async function listLicenses(): Promise<LicenseRow[]> {
  const result = await requestJson<{ licenses?: LicenseRow[] }>('/api/admin/licenses', { method: 'GET' });
  return Array.isArray(result.licenses) ? result.licenses : [];
}

/** Révocation/réactivation privée via le serveur; aucune clé Supabase n’est exposée au client. */
export async function setLicenseStatus(code: string, status: 'active' | 'revoked'): Promise<void> {
  await requestJson('/api/admin/licenses', {
    method: 'PATCH',
    body: JSON.stringify({ code, status }),
  });
}
