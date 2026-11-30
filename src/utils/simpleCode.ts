/**
 * Petits utilitaires historiques pour les codes locaux de l’équipe admin.
 *
 * Les nouveaux codes clients sont des jetons MSP1 Ed25519 (`license.ts`).
 * Les anciens codes client à six chiffres ne sont acceptés qu’après une
 * vérification en ligne du registre historique (`legacyActivation.ts`).
 * Ces fonctions restent réservées aux codes locaux de l’équipe, qui sont
 * distincts du parcours d’abonnement.
 */

export type SubscriptionPlan =
  | 'essentiel' | 'complet' | 'pro'
  | 'ecole-primaire' | 'ecole-complete';

/** Durée du chrono d’abonnement après activation : un an calendaire de 365 jours. */
export const CODE_VALIDITY_DAYS = 365;
const MS_DAY = 86400000;

/** Enlève tout ce qui n'est pas un chiffre (pour les codes d'équipe uniquement). */
export function cleanSimpleCode(code: string): string {
  return (code || '').replace(/[^0-9]/g, '');
}

/** Formate un code d'équipe (« 783420 » → « 783 420 »). */
export function formatSimpleCode(code: string): string {
  const digits = cleanSimpleCode(code);
  return digits.replace(/(\d{3})(\d{3})/, '$1 $2');
}

/** Date d'expiration (timestamp ms) = début + 365 jours. */
export function expiresAtFrom(start: number): number {
  return start + CODE_VALIDITY_DAYS * MS_DAY;
}

/** Jours restants avant expiration (négatif si expiré). */
export function daysRemaining(expiresAt: number): number {
  return Math.ceil((expiresAt - Date.now()) / MS_DAY);
}

/** Formate un timestamp en « JJ/MM/AAAA ». */
export function formatDateFr(ts: number): string {
  const date = new Date(ts);
  const part = (value: number) => String(value).padStart(2, '0');
  return `${part(date.getDate())}/${part(date.getMonth() + 1)}/${date.getFullYear()}`;
}
