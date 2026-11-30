import { codeStatus } from './credentialsVault';
import { isSixDigitLegacyLicenseCode, normalizeLegacyLicenseCode } from './legacyLicense';
import { verifyLegacyLicenseOnline } from './licenseServer';
import { PLANS, type SubscriptionPlan } from './subscription';
import { saveActivation } from './userProfile';

export type LegacyActivationOutcome =
  | { status: 'activated'; code: string; plan: SubscriptionPlan; expiresAt: number }
  | { status: 'invalid_or_expired' }
  | { status: 'service_unavailable' }
  | { status: 'locally_revoked'; reason: 'retire' | 'supprime' | 'expire' }
  | { status: 'plan_mismatch'; plan: SubscriptionPlan };

/**
 * Valide un ancien code client auprès du serveur UNE fois au moment de
 * l'activation, puis conserve localement l'autorisation et son échéance.
 * Une activation déjà enregistrée n'appelle pas cette fonction au démarrage;
 * l'accès hors ligne repose alors sur `msp_activation`.
 */
export async function activateLegacyCode(
  name: string,
  rawCode: string,
  allowedPlans?: readonly SubscriptionPlan[],
): Promise<LegacyActivationOutcome> {
  const normalizedName = String(name || '').trim();
  const code = normalizeLegacyLicenseCode(rawCode);
  if (!normalizedName || !isSixDigitLegacyLicenseCode(code)) {
    return { status: 'invalid_or_expired' };
  }

  const localStatus = codeStatus(code);
  if (!localStatus.valid) {
    const reason = localStatus.reason === 'valide' ? 'retire' : localStatus.reason;
    return { status: 'locally_revoked', reason };
  }

  const result = await verifyLegacyLicenseOnline(normalizedName, code);
  if (result.status === 'unavailable') return { status: 'service_unavailable' };
  if (result.status !== 'active' || result.expiresAt <= Date.now()) {
    return { status: 'invalid_or_expired' };
  }

  if (allowedPlans && !allowedPlans.includes(result.plan)) {
    return { status: 'plan_mismatch', plan: result.plan };
  }

  const verifiedAt = Date.now();
  saveActivation(normalizedName, code, result.plan, {
    expiresAt: result.expiresAt,
    activationMethod: 'legacy-online',
    onlineValidatedAt: verifiedAt,
  });

  return {
    status: 'activated',
    code,
    plan: result.plan,
    expiresAt: result.expiresAt,
  };
}

export function legacyActivationErrorMessage(outcome: Exclude<LegacyActivationOutcome, { status: 'activated' }>): string {
  switch (outcome.status) {
    case 'service_unavailable':
      return 'Une connexion Internet est requise pour valider ce code à six chiffres la première fois. Réessayez lorsque le service sera accessible.';
    case 'locally_revoked':
      return outcome.reason === 'supprime'
        ? 'Ce code a été supprimé. Contactez l’équipe d’activation.'
        : 'Ce code a été retiré. Contactez l’équipe d’activation pour obtenir de l’aide.';
    case 'plan_mismatch':
      return `Ce code correspond à la formule « ${PLANS[outcome.plan].name} », qui ne convient pas à cet espace École.`;
    case 'invalid_or_expired':
    default:
      return 'Code à six chiffres invalide, expiré ou associé à un autre nom. Vérifiez le code et le nom, puis réessayez.';
  }
}
