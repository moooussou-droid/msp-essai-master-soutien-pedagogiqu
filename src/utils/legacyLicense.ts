/**
 * Normalisation des anciens codes clients à six chiffres.
 * Les codes restent distincts des codes d'équipe (`simpleCode.ts`) et des
 * jetons MSP1 signés : ils ne sont acceptés qu'après vérification en ligne.
 */
export function normalizeLegacyLicenseCode(value: string): string {
  return String(value || '').trim().replace(/[\s-]/g, '');
}

export function isSixDigitLegacyLicenseCode(value: string): boolean {
  return /^\d{6}$/.test(normalizeLegacyLicenseCode(value));
}
