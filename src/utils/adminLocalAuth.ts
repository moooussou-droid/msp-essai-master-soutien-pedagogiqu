/**
 * ACCÈS ADMINISTRATEUR PRINCIPAL — MODE LOCAL (hors serveur)
 *
 * L'administration principale est normalement ouverte par le service
 * `/api/admin/session` (cookie signé côté serveur). Or l'application est aussi
 * diffusée sous forme de paquet statique (ZIP déployé sur un hébergement
 * statique, ou utilisée hors connexion) : dans ce cas le service n'existe pas
 * et l'administrateur ne pouvait plus du tout entrer dans son espace, ni
 * générer les codes de déverrouillage après paiement.
 *
 * Ce module fournit un mot de passe PROPRE À L'APPAREIL, enregistré salé et
 * haché dans le stockage local. Il ne remplace pas la vérification serveur :
 * il ne sert que de repli lorsque le service est injoignable, et il est
 * explicitement annoncé comme « mode local » dans l'interface.
 */

export const LOCAL_ADMIN_KEY = 'msp_admin_local_password';

export interface LocalAdminRecord {
  salt: string;
  hash: string;
  createdAt: number;
  /** Algorithme utilisé (pbkdf2 quand Web Crypto est disponible). */
  algo: 'pbkdf2' | 'fallback';
}

function toHex(buffer: ArrayBuffer): string {
  return Array.from(new Uint8Array(buffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function randomSalt(): string {
  const bytes = new Uint8Array(16);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) bytes[i] = Math.floor(Math.random() * 256);
  }
  return Array.from(bytes).map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Repli déterministe si Web Crypto n'est pas disponible (contexte non sécurisé). */
function fallbackHash(salt: string, password: string): string {
  const input = `${salt}::${password}`;
  let h1 = 0x811c9dc5;
  let h2 = 0x1000193;
  for (let round = 0; round < 20000; round += 1) {
    for (let i = 0; i < input.length; i += 1) {
      const c = input.charCodeAt(i) + round;
      h1 = (h1 ^ c) >>> 0;
      h1 = Math.imul(h1, 16777619) >>> 0;
      h2 = (h2 + Math.imul(c, 2654435761)) >>> 0;
    }
  }
  return `${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}`;
}

async function hashPassword(salt: string, password: string): Promise<{ hash: string; algo: LocalAdminRecord['algo'] }> {
  const subtle = typeof crypto !== 'undefined' ? crypto.subtle : undefined;
  if (subtle && typeof TextEncoder !== 'undefined') {
    try {
      const key = await subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
      const bits = await subtle.deriveBits(
        { name: 'PBKDF2', salt: new TextEncoder().encode(salt), iterations: 120000, hash: 'SHA-256' },
        key,
        256,
      );
      return { hash: toHex(bits), algo: 'pbkdf2' };
    } catch {
      /* repli ci-dessous */
    }
  }
  return { hash: fallbackHash(salt, password), algo: 'fallback' };
}

export function readLocalAdminRecord(): LocalAdminRecord | null {
  try {
    const raw = localStorage.getItem(LOCAL_ADMIN_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as LocalAdminRecord;
    if (!parsed || typeof parsed.salt !== 'string' || typeof parsed.hash !== 'string') return null;
    return parsed;
  } catch {
    return null;
  }
}

export function hasLocalAdminPassword(): boolean {
  return readLocalAdminRecord() !== null;
}

/** Définit (ou remplace) le mot de passe administrateur de cet appareil. */
export async function setLocalAdminPassword(password: string): Promise<void> {
  const salt = randomSalt();
  const { hash, algo } = await hashPassword(salt, password);
  const record: LocalAdminRecord = { salt, hash, algo, createdAt: Date.now() };
  localStorage.setItem(LOCAL_ADMIN_KEY, JSON.stringify(record));
}

export async function verifyLocalAdminPassword(password: string): Promise<boolean> {
  const record = readLocalAdminRecord();
  if (!record) return false;
  const { hash } = await hashPassword(record.salt, password);
  return hash === record.hash;
}

/** Retire le mot de passe local (réinitialisation de l'appareil). */
export function clearLocalAdminPassword(): void {
  try {
    localStorage.removeItem(LOCAL_ADMIN_KEY);
  } catch {
    /* stockage indisponible */
  }
}
