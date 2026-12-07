import { useEffect, useMemo, useState } from 'react';
import { trialStatus, resetTrial, TRIAL_HOURS } from '../utils/trial';
import { Link, useNavigate } from 'react-router-dom';
import { useSmartBack } from '../utils/useSmartBack';
import {
  ChevronLeft, KeyRound, LogOut, MessageCircle, Plus, ShieldCheck,
  Trash2, Users, Settings, FileText, Activity, Copy, RefreshCw, Wrench, Lock, Wallet, Database, Building2,
} from 'lucide-react';
import { backupCredentials, isRevoked, purgeTechnical, restoreCode, revokeCode } from '../utils/credentialsVault';
import { formatSimpleCode, cleanSimpleCode, type SubscriptionPlan, daysRemaining, formatDateFr, expiresAtFrom } from '../utils/simpleCode';
import { generateLicenses, importLegacyLicenses, listLicenses, setLicenseStatus, type LegacyLicenseImportItem, type LicenseRow } from '../utils/licenseServer';
import { isSixDigitLegacyLicenseCode, normalizeLegacyLicenseCode } from '../utils/legacyLicense';
import { PLANS } from '../utils/subscription';
import { openWhatsApp } from '../utils/contact';
import { copyText } from '../utils/clipboard';
import ResourceFiles from './ResourceFiles';
import { ResourceCategory } from '../utils/resourcesDB';
import { loadOrientationExtras, saveOrientationExtras, OrientationDomain, OrientationExtraInfo } from '../utils/orientation';
import { CourseOffer, loadCourses, saveCourses } from '../utils/courseMarketplace';
import AdminCultivonsCourses from './AdminCultivonsCourses';
import MoocModerationPanel from './MoocModerationPanel';
import { clearAdminSession, getAdminSession, isPrincipalAdminSession, isTeamAdminSession, saveAdminSession } from '../utils/adminSession';
import { hasLocalAdminPassword, setLocalAdminPassword, verifyLocalAdminPassword } from '../utils/adminLocalAuth';
import { fetchNewRequestsCount } from '../utils/paymentRequestSync';
import PaymentsAdminPanel from './PaymentsAdminPanel';
import SuperAdminDataPanel from './SuperAdminDataPanel';
import SchoolTransferPanel from './SchoolTransferPanel';

type AdminTab = 'resources' | 'team' | 'access' | 'paiements' | 'donnees' | 'etablissement' | 'orientation' | 'courses' | 'technique' | 'governance' | 'support';
type AdminRole =
  | 'Super Administrateur'
  | 'Gestionnaire Technique'
  | 'Responsable Ressources'
  | 'Responsable Annonces'
  | 'Modérateur'
  | 'Support';

/**
 * GOUVERNANCE (v35) — Fonctions RÉSERVÉES aux Super Administrateurs :
 *  - nomination / suspension / retrait des membres de l'équipe ;
 *  - génération et envoi des codes d'accès (clients et administrateurs).
 * Tout autre membre n'accède QU'AUX onglets liés à sa responsabilité.
 */
export const SUPER_ADMIN_ONLY: AdminTab[] = ['team', 'access', 'paiements', 'donnees'];

export function isSuperAdmin(role: AdminRole): boolean {
  return role === 'Super Administrateur';
}

interface AdminMember {
  id: string;
  name: string;
  role: AdminRole;
  phone: string;
  email: string;
  permissions: string[];
  active: boolean;
  createdAt: number;
  /** Code personnel (6 chiffres) donné par l'administrateur principal : permet
   *  d'entrer dans l'espace administrateur SANS le code général. */
  accessCode?: string;
  accessCodeCreatedAt?: number;
  accessCodeExpiresAt?: number;
}

interface GeneratedCredential {
  id: string;
  owner: string;
  type: 'admin' | 'user';
  value: string;
  createdAt: number;
  /** Date limite de saisie du code signé (création + 1 an). */
  expiresAt?: number;
  plan?: SubscriptionPlan;
  status?: 'active' | 'revoked';
  /** Ancien code non signé, gardé pour le parcours de transition contrôlé. */
  legacy?: boolean;
  /** L'ancien code a été importé au registre privé (empreinte HMAC côté serveur). */
  legacyRegistered?: boolean;
  /** Métadonnées d'un code 6 chiffres incomplètes dans la sauvegarde source. */
  legacyMetadataIncomplete?: boolean;
}

const TEAM_KEY = 'msp_admin_team';
const ADMIN_PASSWORDS_KEY = 'msp_generated_admin_passwords';
// Désactivé par défaut pendant la préparation locale; un build doit l'activer explicitement.
const LEGACY_IMPORT_ENABLED = import.meta.env.VITE_ENABLE_LEGACY_LICENSE_IMPORT === 'true';

const RESOURCE_CATEGORIES: { key: ResourceCategory; label: string; accent: 'emerald' | 'red' | 'amber' | 'blue' }[] = [
  { key: 'programmes', label: 'Programmes d’études', accent: 'emerald' },
  { key: 'videos', label: 'Vidéos des cours', accent: 'red' },
  { key: 'annonces', label: 'Annonces & Recrutement', accent: 'amber' },
  { key: 'publicites', label: 'Publicités', accent: 'blue' },
];

/** Onglets accessibles selon le rôle (un administrateur ne voit que SES fonctions). */
const TAB_ACCESS: Record<AdminTab, AdminRole[]> = {
  // Chaque membre n'accède QU'AUX fonctions de sa responsabilité (v35).
  resources: ['Super Administrateur', 'Responsable Ressources', 'Responsable Annonces'],
  team: ['Super Administrateur'],                 // RÉSERVÉ : nomination des membres
  access: ['Super Administrateur'],               // RÉSERVÉ : génération des codes d'accès
  paiements: ['Super Administrateur'],            // RÉSERVÉ v38 : paiements et déverrouillages
  donnees: ['Super Administrateur'],              // RÉSERVÉ v39 : modification de toute information
  etablissement: ['Super Administrateur'],        // RÉSERVÉ v43 : transfert d'établissement
  orientation: ['Super Administrateur', 'Responsable Ressources'],
  courses: ['Super Administrateur', 'Responsable Ressources', 'Modérateur'],
  technique: ['Super Administrateur', 'Gestionnaire Technique'],
  governance: ['Super Administrateur'],
  support: ['Support'],
};

const TEAM_ROLES: AdminRole[] = [
  'Gestionnaire Technique', 'Responsable Ressources', 'Responsable Annonces', 'Modérateur', 'Support',
];

const ROLE_PERMISSIONS: Record<AdminRole, string[]> = {
  'Super Administrateur': [
    'Nomination des membres de l’équipe', 'Génération des codes d’accès',
    'Ressources', 'Annonces', 'Publicités', 'Cours', 'Orientation', 'Maintenance technique',
  ],
  'Gestionnaire Technique': [
    'Maintenance technique', 'Sauvegardes et restauration', 'Diagnostic de l’application',
    'Suivi du stockage', 'Purge du cache / mises à jour', 'Assistance technique',
  ],
  'Responsable Ressources': ['Programmes d’études', 'Vidéos', 'Fiches pédagogiques', 'Cours en ligne', 'Orientation'],
  'Responsable Annonces': ['Annonces', 'Recrutement', 'Validation des opportunités', 'Publicités'],
  'Modérateur': ['Vérification contenus', 'Signalements', 'Qualité pédagogique', 'Modération des cours'],
  'Support': ['Assistance utilisateurs', 'WhatsApp', 'Formation'],
};

/** Description du poste, affichée dans l'équipe de gouvernance. */
const ROLE_MISSION: Record<AdminRole, string> = {
  'Super Administrateur': 'Pilote l’application : nomme les membres de l’équipe et génère les codes d’accès.',
  'Gestionnaire Technique': 'Veille au bon fonctionnement technique : sauvegardes, diagnostic, stockage, mises à jour et cache.',
  'Responsable Ressources': 'Publie et met à jour les programmes, vidéos, fiches, cours en ligne et ressources orales.',
  'Responsable Annonces': 'Gère les annonces, le recrutement et les publicités partenaires.',
  'Modérateur': 'Contrôle la qualité et la conformité des contenus publiés.',
  'Support': 'Accompagne les enseignants utilisateurs au quotidien.',
};

function defaultOwnerMember(): AdminMember {
  return {
    id: 'owner',
    name: 'Administrateur principal',
    role: 'Super Administrateur',
    phone: '+22963261382',
    email: '',
    permissions: ROLE_PERMISSIONS['Super Administrateur'],
    active: true,
    createdAt: Date.now(),
  };
}

function loadTeam(): AdminMember[] {
  try {
    const raw = localStorage.getItem(TEAM_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        const members: AdminMember[] = parsed
          .filter((candidate: any) => candidate && typeof candidate === 'object')
          .map((candidate: any, index: number) => {
            const id = typeof candidate.id === 'string' ? candidate.id : `admin-legacy-${index}`;
            let role: AdminRole = Object.prototype.hasOwnProperty.call(ROLE_PERMISSIONS, candidate.role)
              ? candidate.role as AdminRole
              : 'Support';
            // Le rôle propriétaire n'est jamais attribuable à un code de membre.
            if (id !== 'owner' && role === 'Super Administrateur') role = 'Support';
            if (id === 'owner') role = 'Super Administrateur';
            return {
              ...candidate,
              id,
              name: typeof candidate.name === 'string' ? candidate.name : 'Membre de l’équipe',
              role,
              phone: typeof candidate.phone === 'string' ? candidate.phone : '',
              email: typeof candidate.email === 'string' ? candidate.email : '',
              permissions: ROLE_PERMISSIONS[role],
              active: candidate.active !== false,
              createdAt: typeof candidate.createdAt === 'number' ? candidate.createdAt : Date.now(),
            } as AdminMember;
          });
        const owner = members.find((member) => member.id === 'owner') || defaultOwnerMember();
        return [owner, ...members.filter((member) => member.id !== 'owner')];
      }
    }
  } catch {
    // Données locales invalides : repartir avec le compte principal par défaut.
  }
  return [defaultOwnerMember()];
}

function saveTeam(team: AdminMember[]) {
  localStorage.setItem(TEAM_KEY, JSON.stringify(team));
  // v36 : copie de sécurité immédiate — l'équipe et ses codes survivent aux
  // mises à jour de l'application.
  backupCredentials();
}

function loadCredentials(): GeneratedCredential[] {
  try {
    const raw = localStorage.getItem(ADMIN_PASSWORDS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      const items = parsed as GeneratedCredential[];
      // Reprise : les codes créés avant le chrono / la tarification gardent le
      // comportement historique, mais une importation 6 chiffres est bloquée
      // si la sauvegarde ne contenait pas explicitement formule et échéance.
      return items.map((it) => {
        const isLegacySixDigit = typeof it?.value === 'string' && isSixDigitLegacyLicenseCode(it.value);
        const hasExpiry = typeof it?.expiresAt === 'number' && Number.isFinite(it.expiresAt) && it.expiresAt > 0;
        const hasPlan = typeof it?.plan === 'string' && Object.prototype.hasOwnProperty.call(PLANS, it.plan);
        const hasOwner = typeof it?.owner === 'string' && it.owner.trim().length >= 2;
        return {
          ...it,
          expiresAt: hasExpiry ? it.expiresAt : expiresAtFrom(it.createdAt || Date.now()),
          plan: hasPlan ? it.plan : 'complet',
          legacyRegistered: isLegacySixDigit && it.legacyRegistered === true,
          legacyMetadataIncomplete: isLegacySixDigit && (!hasExpiry || !hasPlan || !hasOwner),
        };
      });
    }
  } catch {
    // ignore invalid data
  }
  return [];
}

function saveCredentials(items: GeneratedCredential[]) {
  localStorage.setItem(ADMIN_PASSWORDS_KEY, JSON.stringify(items));
}


/** Informations techniques de l'application (poste Gestionnaire Technique, v35). */
function readTechInfo() {
  let storage = 'indisponible';
  try {
    let total = 0;
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i) || '';
      total += k.length + (localStorage.getItem(k) || '').length;
    }
    storage = total > 1048576 ? `${(total / 1048576).toFixed(2)} Mo` : `${Math.round(total / 1024)} Ko`;
  } catch { /* stockage inaccessible */ }
  const standalone = window.matchMedia?.('(display-mode: standalone)')?.matches === true
    || (navigator as Navigator & { standalone?: boolean }).standalone === true;
  return {
    cache: 'master-soutien-v36',
    sw: 'serviceWorker' in navigator ? 'actif (mode hors-ligne disponible)' : 'non pris en charge',
    display: standalone ? 'Application installée (plein écran)' : 'Navigateur',
    online: navigator.onLine,
    storage,
  };
}

export default function AdminDashboardScreen({ loginMode = 'team' }: { loginMode?: 'owner' | 'team' }) {
  const navigate = useNavigate();
  const goBack = useSmartBack('/');
  const getSessionForMode = () => {
    const raw = getAdminSession();
    // Une ancienne marque locale ne vaut pas une session principale sécurisée.
    // L’accès principal est rétabli uniquement après validation du cookie serveur.
    if (loginMode === 'owner') {
      // v94 : si le service serveur est absent (paquet statique, hors ligne),
      // la session principale locale de cet appareil reste valable (TTL 8 h).
      return isPrincipalAdminSession() && hasLocalAdminPassword() ? 'owner' : '';
    }
    if (raw?.startsWith('member:') && isTeamAdminSession()) return raw.slice('member:'.length);
    return '';
  };
  const [sessionId, setSessionId] = useState<string>(getSessionForMode);
  const [unlocked, setUnlocked] = useState<boolean>(() => getSessionForMode() !== '');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loginBusy, setLoginBusy] = useState(false);
  /* v94 : accès de secours hors serveur (paquet statique / hors connexion). */
  const [offlineMode, setOfflineMode] = useState(false);
  const [localConfigured, setLocalConfigured] = useState<boolean>(() => hasLocalAdminPassword());
  const [confirmPassword, setConfirmPassword] = useState('');
  const [localNotice, setLocalNotice] = useState('');
  /* v95 : nombre de demandes de déverrouillage non encore consultées. */
  const [newPaymentRequests, setNewPaymentRequests] = useState(0);
  const [serverLicenses, setServerLicenses] = useState<LicenseRow[]>([]);
  const [licenseApiError, setLicenseApiError] = useState('');
  const [generatingLicenses, setGeneratingLicenses] = useState(false);
  const [importingLegacyLicenses, setImportingLegacyLicenses] = useState(false);
  const [tab, setTab] = useState<AdminTab>('resources');
  const [resourceCategory, setResourceCategory] = useState<ResourceCategory>('programmes');
  const [team, setTeam] = useState<AdminMember[]>([]);
  const [memberName, setMemberName] = useState('');
  const [memberRole, setMemberRole] = useState<AdminRole>('Responsable Ressources');
  const [memberPhone, setMemberPhone] = useState('');
  const [memberEmail, setMemberEmail] = useState('');
  const [credentials, setCredentials] = useState<GeneratedCredential[]>([]);
  const [revokedTick, setRevokedTick] = useState(0);
  const [credentialOwner, setCredentialOwner] = useState('');
  const [codePlan, setCodePlan] = useState<SubscriptionPlan>('complet');
  /* v55 : etat de l'essai gratuit, rafraichi apres reinitialisation. */
  const [essaiTick, setEssaiTick] = useState(0);
  const essaiInfo = useMemo(() => {
    const st = trialStatus();
    if (!st.exists) return 'Aucun essai lancé sur cet appareil.';
    if (st.active) return `Essai en cours — il reste ${st.hours} h ${String(st.minutes).padStart(2, '0')}.`;
    return 'Essai terminé sur cet appareil.';
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [essaiTick]);
  const [orientationExtras, setOrientationExtras] = useState<OrientationExtraInfo[]>([]);
  const [orientationTitle, setOrientationTitle] = useState('');
  const [orientationSeries, setOrientationSeries] = useState('');
  const [orientationDomain, setOrientationDomain] = useState<OrientationDomain>('scientifique');
  const [orientationSubjects, setOrientationSubjects] = useState('');
  const [orientationStudies, setOrientationStudies] = useState('');
  const [orientationCareers, setOrientationCareers] = useState('');
  const [orientationAdvice, setOrientationAdvice] = useState('');
  const [courses, setCourses] = useState<CourseOffer[]>([]);

  const [teamLoaded, setTeamLoaded] = useState(false);

  useEffect(() => {
    setTeam(loadTeam());
    setTeamLoaded(true);
    setCredentials(loadCredentials());
    setOrientationExtras(loadOrientationExtras());
    setCourses(loadCourses());
  }, []);

  async function refreshServerLicenses() {
    try {
      const rows = await listLicenses();
      setServerLicenses(rows);
      setLicenseApiError('');
    } catch (error) {
      setLicenseApiError(error instanceof Error ? error.message : 'Impossible de charger le registre sécurisé.');
    }
  }

  useEffect(() => {
    if (loginMode !== 'owner') return;
    let live = true;
    setLoginBusy(true);
    fetch('/api/admin/session', { credentials: 'same-origin', headers: { Accept: 'application/json' } })
      .then(async (response) => {
        if (!response.ok) {
          const err = new Error('SESSION_CHECK_FAILED') as Error & { status?: number };
          err.status = response.status;
          throw err;
        }
        return response.json();
      })
      .then((result: { authenticated?: boolean }) => {
        if (!live) return;
        setOfflineMode(false);
        if (result.authenticated === true) {
          saveAdminSession('owner');
          setSessionId('owner');
          setUnlocked(true);
          setError('');
          void refreshServerLicenses();
        } else {
          clearAdminSession();
          setSessionId('');
          setUnlocked(false);
        }
      })
      .catch((err: Error & { status?: number }) => {
        if (!live) return;
        const status = err?.status;
        // Service réellement absent (hébergement statique) : on bascule sur
        // l'accès local au lieu de bloquer l'administrateur principal.
        if (status === undefined || status === 404 || status === 405 || status === 501) {
          setOfflineMode(true);
          setLocalConfigured(hasLocalAdminPassword());
          if (hasLocalAdminPassword() && isPrincipalAdminSession()) {
            setSessionId('owner');
            setUnlocked(true);
            setError('');
          } else {
            setSessionId('');
            setUnlocked(false);
            setError(hasLocalAdminPassword()
              ? ''
              : 'Service sécurisé absent sur cet hébergement. Créez le mot de passe administrateur de cet appareil (mode local).');
          }
        } else {
          clearAdminSession();
          setSessionId('');
          setUnlocked(false);
          setError('Connexion sécurisée indisponible. Vérifiez votre connexion Internet et la configuration du service, puis réessayez.');
        }
      })
      .finally(() => { if (live) setLoginBusy(false); });
    return () => { live = false; };
  }, [loginMode]);

  /* v95 : pastille « Paiements » — les demandes arrivent du serveur. */
  useEffect(() => {
    if (loginMode !== 'owner' || !unlocked) return;
    let live = true;
    const refreshCount = () => {
      void fetchNewRequestsCount().then((count) => { if (live) setNewPaymentRequests(count); });
    };
    refreshCount();
    const timer = window.setInterval(refreshCount, 60_000);
    const onFocus = () => refreshCount();
    window.addEventListener('focus', onFocus);
    return () => {
      live = false;
      window.clearInterval(timer);
      window.removeEventListener('focus', onFocus);
    };
  }, [loginMode, unlocked]);

  async function login() {
    const input = password;
    if (loginMode === 'owner') {
      setLoginBusy(true);
      setError('');
      setLocalNotice('');
      if (offlineMode) {
        try {
          if (!localConfigured) {
            if (input.trim().length < 8) {
              setError('Choisissez un mot de passe d’au moins 8 caractères.');
              return;
            }
            if (input !== confirmPassword) {
              setError('Les deux mots de passe ne correspondent pas.');
              return;
            }
            await setLocalAdminPassword(input);
            setLocalConfigured(true);
            setConfirmPassword('');
          } else if (!(await verifyLocalAdminPassword(input))) {
            setError('Mot de passe local incorrect.');
            return;
          }
          saveAdminSession('owner');
          setSessionId('owner');
          setUnlocked(true);
          setPassword('');
          setTab('paiements');
          setError('');
          setLocalNotice('Mode local : les accès et codes gérés ici restent sur cet appareil.');
        } catch {
          setError('Impossible d’enregistrer le mot de passe local sur cet appareil.');
        } finally {
          setLoginBusy(false);
        }
        return;
      }
      try {
        const response = await fetch('/api/admin/session', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({ password: input }),
        });
        let result: { authenticated?: boolean; message?: string } = {};
        try { result = await response.json(); } catch { /* réponse invalide */ }
        if (!response.ok || result.authenticated !== true) {
          setError(result.message || 'Mot de passe incorrect ou service sécurisé indisponible.');
          return;
        }
        saveAdminSession('owner');
        setSessionId('owner');
        setUnlocked(true);
        setPassword('');
        setTab('paiements');
        setError('');
        void refreshServerLicenses();
      } catch {
        setOfflineMode(true);
        setLocalConfigured(hasLocalAdminPassword());
        setError(hasLocalAdminPassword()
          ? 'Service sécurisé injoignable : utilisez le mot de passe local de cet appareil.'
          : 'Service sécurisé injoignable. Créez le mot de passe administrateur de cet appareil pour continuer hors connexion.');
      } finally {
        setLoginBusy(false);
      }
      return;
    }

    if (!teamLoaded) return;
    const code = cleanSimpleCode(input);
    if (code.length !== 6) {
      setError('Saisissez votre code personnel à 6 chiffres.');
      return;
    }
    const member = team.find((candidate) => {
      if (candidate.id === 'owner' || !candidate.active || !candidate.accessCode) return false;
      if (cleanSimpleCode(candidate.accessCode) !== code) return false;
      return !candidate.accessCodeExpiresAt || Date.now() <= candidate.accessCodeExpiresAt;
    });
    if (!member) {
      setError("Code d'équipe invalide ou expiré. Vérifiez les 6 chiffres reçus de l'administrateur principal.");
      return;
    }

    setSessionId(member.id);
    saveAdminSession(`member:${member.id}`);
    setUnlocked(true);
    setError('');
    const memberRole: AdminRole = member.role === 'Super Administrateur' ? 'Support' : member.role;
    const first = (Object.keys(TAB_ACCESS) as AdminTab[])
      .filter((tabId) => !SUPER_ADMIN_ONLY.includes(tabId))
      .find((tabId) => (TAB_ACCESS[tabId] || []).includes(memberRole));
    setTab(first ?? 'support');
  }

  /** Administrateur actuellement connecté (principal ou membre de l'équipe). */
  const currentAdmin = sessionId === 'owner'
    ? team.find((member) => member.id === 'owner')
    : team.find((member) => member.id === sessionId);
  const currentRole: AdminRole = sessionId === 'owner' && isPrincipalAdminSession()
    ? 'Super Administrateur'
    : (currentAdmin?.role === 'Super Administrateur' ? 'Support' : currentAdmin?.role ?? 'Support');
  const superAdmin = loginMode === 'owner' && sessionId === 'owner' && isPrincipalAdminSession();

  function canAccess(tabId: AdminTab): boolean {
    if (SUPER_ADMIN_ONLY.includes(tabId) && !superAdmin) return false;
    return (TAB_ACCESS[tabId] || []).includes(currentRole);
  }
  const allowedTabs = useMemo(
    () => (Object.keys(TAB_ACCESS) as AdminTab[]).filter((tabId) => canAccess(tabId)),
    [currentRole, superAdmin],
  );
  const visibleResourceCategories = useMemo(
    () => RESOURCE_CATEGORIES.filter((category) => {
      if (superAdmin) return true;
      if (category.key === 'annonces' || category.key === 'publicites') return currentRole === 'Responsable Annonces';
      return currentRole === 'Responsable Ressources';
    }),
    [currentRole, superAdmin],
  );

  useEffect(() => {
    if (teamLoaded && unlocked && allowedTabs.length > 0 && !allowedTabs.includes(tab)) {
      setTab(allowedTabs[0]);
    }
  }, [teamLoaded, unlocked, allowedTabs, tab]);

  useEffect(() => {
    if (!teamLoaded || loginMode === 'owner') return;
    const nextSession = getSessionForMode();
    setSessionId(nextSession);
    setUnlocked(nextSession !== '');
  }, [loginMode, teamLoaded]);

  /* ---- Poste Gestionnaire Technique (v35) : diagnostic et maintenance ---- */
  const [techInfo, setTechInfo] = useState(() => readTechInfo());

  function techRefreshDiagnostic() { setTechInfo(readTechInfo()); }

  async function techPurgeCache() {
    if (!confirm('Purger le cache et recharger la dernière version ?\n\nAucune donnée des enseignants ne sera supprimée, et TOUS LES CODES D\'ACCÈS (utilisateurs et équipe) SONT CONSERVÉS. Le modèle IA local téléchargé sera aussi effacé et devra être retéléchargé pour un usage hors ligne.')) return;
    try {
      // v36 : on sauvegarde les codes, puis on ne purge que le temporaire.
      backupCredentials();
      purgeTechnical();
      if ('caches' in window) {
        const names = await caches.keys();
        await Promise.all(names.map((n) => caches.delete(n)));
      }
      const regs = await navigator.serviceWorker?.getRegistrations?.();
      await Promise.all((regs || []).map((r) => r.update()));
    } catch { /* cache indisponible : le rechargement suffit */ }
    window.location.reload();
  }

  function techExportDiagnostic() {
    const info = readTechInfo();
    const lines = [
      'RAPPORT DE DIAGNOSTIC — Master Soutien Pédagogique',
      `Date : ${new Date().toLocaleString('fr-FR')}`,
      `Version du cache : ${info.cache}`,
      `Service Worker : ${info.sw}`,
      `Mode d'affichage : ${info.display}`,
      `Connexion : ${info.online ? 'en ligne' : 'hors-ligne'}`,
      `Stockage local utilisé : ${info.storage}`,
      `Navigateur : ${navigator.userAgent}`,
      `Membres actifs de l'équipe : ${team.filter((m) => m.active).length}`,
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `diagnostic-msp-${new Date().toISOString().split('T')[0]}.txt`;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { document.body.removeChild(a); URL.revokeObjectURL(url); }, 3000);
  }

  /**
   * Garde-fou (v35) : toute action réservée est bloquée côté LOGIQUE, même si
   * l'interface était contournée. Nomination des membres et génération des
   * codes d'accès = Super Administrateurs uniquement.
   */
  function requireSuperAdmin(action: string): boolean {
    if (superAdmin) return true;
    alert(`Action réservée aux Super Administrateurs : ${action}.\n\nVotre rôle (${currentRole}) ne permet pas cette opération.`);
    return false;
  }

  /** Génère un code personnel d'équipe (6 chiffres, valable 1 an). */
  function generateAdminCode(id: string) {
    if (!requireSuperAdmin('générer le code d’accès d’un administrateur')) return;
    const used = new Set([
      ...team.map((member) => cleanSimpleCode(member.accessCode || '')),
      ...credentials.map((credential) => cleanSimpleCode(credential.value)),
      ...serverLicenses.map((credential) => cleanSimpleCode(credential.code)),
    ]);
    let code = '';
    for (let attempt = 0; attempt < 500; attempt++) {
      const bytes = new Uint32Array(1);
      if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
        crypto.getRandomValues(bytes);
      } else {
        bytes[0] = Math.floor(Math.random() * 0xffffffff);
      }
      const candidate = String(100000 + (bytes[0] % 900000));
      if (!used.has(candidate)) {
        code = candidate;
        break;
      }
    }
    if (!code) {
      alert('Impossible de générer un code unique. Réessayez.');
      return;
    }
    const now = Date.now();
    persistTeam(team.map((member) =>
      member.id === id
        ? { ...member, accessCode: code, accessCodeCreatedAt: now, accessCodeExpiresAt: expiresAtFrom(now) }
        : member
    ));
  }

  /** Envoie à un administrateur son code personnel (avec son rôle et l'expiration). */
  function sendAdminCodeByWhatsApp(member: AdminMember) {
    if (!requireSuperAdmin('envoyer un code d’accès administrateur')) return;
    if (!member.accessCode) return;
    const expiry = member.accessCodeExpiresAt ? formatDateFr(member.accessCodeExpiresAt) : '1 an';
    const msg = `Bonjour ${member.name},\nVoici votre code personnel à 6 chiffres pour l'accès équipe de Master Soutien Pédagogique :\n\n${formatSimpleCode(member.accessCode)}\n\nSaisissez-le dans « Accès équipe » (/equipe). Il ouvre uniquement les fonctions associées à votre rôle (${member.permissions.join(', ')}).\n\n⏳ Validité : 1 an — expire le ${expiry}. Demandez au principal un renouvellement à l'échéance.`;
    openWhatsApp(msg);
  }

  function logout() {
    if (loginMode === 'owner') {
      void fetch('/api/admin/session', {
        method: 'DELETE',
        credentials: 'same-origin',
        headers: { Accept: 'application/json' },
      }).catch(() => { /* la session locale est tout de même fermée */ });
      setServerLicenses([]);
    }
    clearAdminSession();
    setUnlocked(false);
    setPassword('');
    setSessionId('');
  }

  // Une session est fermée si le membre est retiré, suspendu, expiré ou si le mode d'accès ne correspond plus.
  useEffect(() => {
    if (!teamLoaded || !unlocked || !sessionId) return;
    if (loginMode === 'owner') {
      if (sessionId !== 'owner' || !isPrincipalAdminSession()) logout();
      return;
    }
    const member = team.find((candidate) => candidate.id === sessionId);
    if (!member || member.id === 'owner' || !member.active || !member.accessCode
      || (member.accessCodeExpiresAt && Date.now() > member.accessCodeExpiresAt)) logout();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [team, sessionId, unlocked, teamLoaded, loginMode]);

  useEffect(() => {
    if (!unlocked) return;
    const checkSession = () => {
      const current = getAdminSession();
      const valid = loginMode === 'owner'
        ? current === 'owner' && isPrincipalAdminSession()
        : !!current?.startsWith('member:') && isTeamAdminSession();
      if (!valid) logout();
    };
    const timer = window.setInterval(checkSession, 30_000);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [unlocked, loginMode]);

  function persistTeam(next: AdminMember[]) {
    setTeam(next);
    saveTeam(next);
  }

  function addMember() {
    if (!requireSuperAdmin('nommer un membre de l’équipe')) return;
    if (!memberName.trim()) {
      alert('Saisissez le nom du membre.');
      return;
    }
    const member: AdminMember = {
      id: `admin-${Date.now()}`,
      name: memberName.trim(),
      role: memberRole,
      phone: memberPhone.trim(),
      email: memberEmail.trim(),
      permissions: ROLE_PERMISSIONS[memberRole],
      active: true,
      createdAt: Date.now(),
    };
    persistTeam([member, ...team]);
    setMemberName('');
    setMemberPhone('');
    setMemberEmail('');
  }

  function toggleMember(id: string) {
    if (!requireSuperAdmin('activer ou suspendre un membre')) return;
    persistTeam(team.map(m => m.id === id ? { ...m, active: !m.active } : m));
  }

  function deleteMember(id: string) {
    if (!requireSuperAdmin('retirer un membre de l’équipe')) return;
    if (id === 'owner') return alert('Le compte administrateur principal ne peut pas être supprimé.');
    if (!confirm('Retirer ce membre de l’équipe d’administration ?')) return;
    persistTeam(team.filter(m => m.id !== id));
  }

  function inviteMember(member: AdminMember) {
    if (!requireSuperAdmin('inviter un membre de l’équipe')) return;
    const msg = `Bonjour ${member.name},\nVous êtes ajouté(e) à l'équipe d'administration de Master Soutien Pédagogique.\nRôle : ${member.role}\nPermissions : ${member.permissions.join(', ')}\nMerci de contacter l'administrateur principal pour les consignes d'accès.`;
    openWhatsApp(msg);
  }

  function persistCredentials(next: GeneratedCredential[]) {
    setCredentials(next);
    saveCredentials(next);
    backupCredentials(); // v36 : les codes survivent aux mises à jour
  }

  async function toggleRevokeCredential(item: GeneratedCredential) {
    if (!requireSuperAdmin('retirer ou réactiver un code d’accès')) return;
    const legacy = item.legacy === true || !item.value.startsWith('MSP1.');
    const currentlyRevoked = item.status === 'revoked' || isRevoked(item.value);
    if (legacy && !item.legacyRegistered) {
      alert('Cet ancien code doit d’abord être enregistré dans le registre sécurisé.');
      return;
    }
    const next = currentlyRevoked ? 'active' : 'revoked';
    const action = next === 'revoked' ? 'révoquer' : 'réactiver';
    const effect = legacy
      ? 'Les nouvelles validations en ligne seront bloquées ou rétablies. Un appareil déjà activé hors ligne garde son accès jusqu’à son échéance locale.'
      : 'La révocation serveur est appliquée lorsque l’appareil peut joindre le service; hors ligne, une licence signée reste vérifiable.';
    if (!confirm(`Voulez-vous ${action} le code de ${item.owner} ?\n\n${effect}`)) return;
    try {
      const codeToUpdate = isSixDigitLegacyLicenseCode(item.value)
        ? normalizeLegacyLicenseCode(item.value)
        : item.value;
      await setLicenseStatus(codeToUpdate, next);
      if (next === 'revoked') revokeCode(codeToUpdate, currentAdmin?.name || 'Super Administrateur');
      else restoreCode(codeToUpdate);
      setRevokedTick((n) => n + 1);
      await refreshServerLicenses();
    } catch (error) {
      alert(error instanceof Error ? error.message : 'Impossible de modifier le statut du code.');
    }
  }

  async function generateCredential() {
    if (!requireSuperAdmin('générer des codes d’accès clients')) return;
    if (!credentialOwner.trim()) {
      alert('Indiquez le nom complet du client qui sera associé au code.');
      return;
    }
    setGeneratingLicenses(true);
    setLicenseApiError('');
    try {
      const rows = await generateLicenses(credentialOwner.trim(), codePlan, 5);
      const items: GeneratedCredential[] = rows.map((row, index) => ({
        id: `license-${row.code || Date.now() + index}`,
        owner: row.name,
        type: 'user',
        value: row.code,
        createdAt: row.created_at ? Date.parse(row.created_at) : Date.now(),
        expiresAt: row.expires_at ? Date.parse(row.expires_at) : undefined,
        plan: row.plan || codePlan,
        status: row.status,
        legacy: row.legacy === true,
      }));
      persistCredentials([...items, ...credentials]);
      setServerLicenses((current) => [...items.map((item) => ({
        code: item.value,
        name: item.owner,
        status: item.status || 'active',
        created_at: new Date(item.createdAt).toISOString(),
        plan: item.plan,
        expires_at: item.expiresAt ? new Date(item.expiresAt).toISOString() : null,
        legacy: false,
      })), ...current.filter((row) => !items.some((item) => item.value === row.code))]);
    } catch (error) {
      setLicenseApiError(error instanceof Error ? error.message : 'La génération sécurisée a échoué. Vérifiez la connexion et réessayez.');
    } finally {
      setGeneratingLicenses(false);
    }
  }

  function localLegacyUserCredentials(): GeneratedCredential[] {
    return credentials.filter((item) => item.type === 'user'
      && isSixDigitLegacyLicenseCode(item.value));
  }

  async function importLocalLegacyCodes() {
    if (!requireSuperAdmin('importer les anciens codes clients')) return;
    if (!LEGACY_IMPORT_ENABLED) {
      alert('L’import distant est désactivé dans cette préparation locale.');
      return;
    }

    const legacyItems = localLegacyUserCredentials();
    const pending = legacyItems.filter((item) => !item.legacyRegistered);
    if (pending.length === 0) {
      alert('Aucun ancien code client en attente sur cet appareil.');
      return;
    }
    const incomplete = pending.filter((item) => item.legacyMetadataIncomplete
      || !item.owner?.trim()
      || !item.plan
      || !Number.isFinite(item.expiresAt));
    if (incomplete.length > 0) {
      alert(`${incomplete.length} code(s) n’ont pas de bénéficiaire, formule ou échéance explicite dans la sauvegarde. Aucun code n’a été transmis.`);
      return;
    }
    if (!confirm(`Transmettre ${pending.length} ancien(s) code(s) au registre sécurisé ?\n\nLe serveur vérifiera le bénéficiaire, la formule et l’échéance. Les codes bruts seront transformés en empreintes HMAC et ne seront pas conservés en base. Cette opération nécessite Internet.`)) return;

    const payload: LegacyLicenseImportItem[] = pending.map((item) => ({
      code: normalizeLegacyLicenseCode(item.value),
      name: item.owner.trim(),
      plan: item.plan as SubscriptionPlan,
      expiresAt: item.expiresAt as number,
      status: item.status === 'revoked' ? 'revoked' : 'active',
    }));
    setImportingLegacyLicenses(true);
    setLicenseApiError('');
    try {
      const accepted = await importLegacyLicenses(payload);
      const importedCodes = new Set(payload.map((item) => item.code));
      persistCredentials(credentials.map((item) =>
        item.type === 'user' && importedCodes.has(normalizeLegacyLicenseCode(item.value))
          ? { ...item, legacyRegistered: true }
          : item,
      ));
      alert(`${accepted} ancien(s) code(s) transmis. Les codes et leurs métadonnées restent aussi sauvegardés sur cet appareil.`);
    } catch (error) {
      setLicenseApiError(error instanceof Error ? error.message : 'L’import des anciens codes a échoué. Aucun code local n’a été supprimé.');
    } finally {
      setImportingLegacyLicenses(false);
    }
  }

  /** Envoie un code client après enregistrement au registre privé. */
  function sendCodeByWhatsApp(item: GeneratedCredential) {
    const isSixDigit = isSixDigitLegacyLicenseCode(item.value);
    if (isSixDigit && !item.legacyRegistered) {
      alert('Enregistrez d’abord cet ancien code dans le registre sécurisé.');
      return;
    }
    if (!isSixDigit && (item.legacy || !item.value.startsWith('MSP1.'))) {
      alert('Cet ancien code ne peut pas être envoyé avec le nouveau parcours.');
      return;
    }
    const expiry = item.expiresAt ? formatDateFr(item.expiresAt) : '—';
    if (isSixDigit) {
      const message = `Bonjour ${item.owner},\nVoici votre code d'accès à six chiffres pour Master Soutien Pédagogique :\n\n${normalizeLegacyLicenseCode(item.value)}\n\nSaisissez ce code et le nom du bénéficiaire exactement comme transmis. Une connexion Internet est nécessaire pour la première validation; l’accès fonctionne ensuite hors ligne jusqu’au ${expiry}.\n\n📋 Formule : ${item.plan ? PLANS[item.plan].label : PLANS.complet.label}`;
      openWhatsApp(message);
      return;
    }
    const info = item.plan ? PLANS[item.plan] : PLANS.complet;
    const planLabel = `${info.label} — ${info.includes.join(' · ')}`;
    const msg = `Bonjour ${item.owner},\nVoici votre code signé d'accès à Master Soutien Pédagogique.\n\n${item.value}\n\nCopiez-collez le code complet dans l’application, avec ce nom : ${item.owner}. La vérification fonctionne hors connexion.\n\n📋 Formule : ${planLabel}\n\n⏳ Code à utiliser avant le ${expiry}. Après activation, votre abonnement dure un an sur cet appareil.`;
    openWhatsApp(msg);
  }

  async function copyCredential(value: string) {
    const okCopy = await copyText(value);
    alert(okCopy ? 'Identifiant copié.' : 'Impossible de copier automatiquement : sélectionnez-le manuellement.');
  }

  function persistOrientation(items: OrientationExtraInfo[]) {
    setOrientationExtras(items);
    saveOrientationExtras(items);
  }

  function addOrientationInfo() {
    if (!orientationTitle.trim()) return alert('Ajoutez un titre.');
    const item: OrientationExtraInfo = {
      id: `ori-extra-${Date.now()}`,
      title: orientationTitle.trim(),
      series: orientationSeries.trim(),
      domains: [orientationDomain],
      subjects: orientationSubjects.trim(),
      studies: orientationStudies.trim(),
      careers: orientationCareers.trim(),
      advice: orientationAdvice.trim(),
      createdAt: Date.now(),
    };
    persistOrientation([item, ...orientationExtras]);
    setOrientationTitle('');
    setOrientationSeries('');
    setOrientationSubjects('');
    setOrientationStudies('');
    setOrientationCareers('');
    setOrientationAdvice('');
  }

  function persistCourses(next: CourseOffer[]) {
    setCourses(next);
    saveCourses(next);
  }

  function setCourseStatus(id: string, status: CourseOffer['status']) {
    persistCourses(courses.map(course => course.id === id ? { ...course, status } : course));
  }

  if (!unlocked) {
    const ownerMode = loginMode === 'owner';
    return (
      <div className="msp-admin-login flex min-h-screen items-center justify-center p-4">
        <div className="msp-admin-login-card w-full max-w-sm rounded-3xl p-6">
          <div className="text-center mb-5">
            <div className="msp-admin-login-icon mx-auto mb-3 flex h-16 w-16 items-center justify-center rounded-2xl text-white">
              <ShieldCheck className="h-8 w-8" />
            </div>
            <p className="msp-eyebrow">MASTER SOUTIEN PÉDAGOGIQUE</p>
            <h1 className="mt-2 text-xl font-black text-slate-900">{ownerMode ? 'Administration principale' : 'Accès équipe'}</h1>
            <p className="mt-1 text-sm text-slate-600">
              {ownerMode ? 'Entrée réservée au principal.' : 'Saisissez votre code personnel à 6 chiffres.'}
            </p>
          </div>
          {ownerMode && offlineMode && (
            <div data-testid="admin-mode-local" className="mb-4 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs leading-relaxed text-amber-900">
              <span className="font-bold">Mode local (hors serveur).</span>{' '}
              {localConfigured
                ? 'Saisissez le mot de passe administrateur de cet appareil.'
                : 'Première ouverture hors serveur : choisissez le mot de passe administrateur de cet appareil (8 caractères minimum).'}
            </div>
          )}
          <label className="mb-1 block text-sm font-bold text-slate-700">
            {ownerMode ? (offlineMode && !localConfigured ? 'Créer le mot de passe administrateur' : 'Mot de passe principal') : 'Code personnel de l’équipe'}
          </label>
          <div className="relative mb-3">
            <KeyRound className="absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-400" />
            <input
              type={ownerMode ? 'password' : 'tel'}
              inputMode={ownerMode ? 'text' : 'numeric'}
              autoComplete={ownerMode ? 'current-password' : 'one-time-code'}
              value={password}
              onChange={(event) => setPassword(ownerMode ? event.target.value : cleanSimpleCode(event.target.value).slice(0, 6))}
              onKeyDown={(event) => event.key === 'Enter' && login()}
              className="w-full rounded-xl border border-slate-300 py-3 pl-10 pr-4 text-center font-mono text-lg tracking-widest"
              placeholder={ownerMode ? 'Mot de passe' : '000000'}
              data-testid="admin-mot-de-passe"
            />
          </div>
          {ownerMode && offlineMode && !localConfigured && (
            <div className="relative mb-3">
              <KeyRound className="absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-400" />
              <input
                type="password"
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(event) => setConfirmPassword(event.target.value)}
                onKeyDown={(event) => event.key === 'Enter' && login()}
                className="w-full rounded-xl border border-slate-300 py-3 pl-10 pr-4 text-center font-mono text-lg tracking-widest"
                placeholder="Confirmer le mot de passe"
                data-testid="admin-mot-de-passe-confirmation"
              />
            </div>
          )}
          {!ownerMode && <p className="mb-3 text-xs leading-relaxed text-slate-500">Chaque code est individuel et n’ouvre que les fonctions de votre rôle. Si votre code a expiré, contactez le principal.</p>}
          {ownerMode && !offlineMode && <p className="mb-3 text-xs leading-relaxed text-slate-500">Connexion vérifiée par le serveur. L’onglet <span className="font-semibold">Paiements</span> permet de générer le code de déverrouillage d’un contenu payant et de l’envoyer à l’utilisateur.</p>}
          {ownerMode && offlineMode && <p className="mb-3 text-xs leading-relaxed text-slate-500">Les codes émis en mode local ne fonctionnent que sur cet appareil. Pour déverrouiller les contenus de vos utilisateurs, publiez l’administration avec le service sécurisé (déploiement Vercel).</p>}
          {localNotice && <p className="mb-3 rounded-lg border border-emerald-200 bg-emerald-50 p-2 text-sm text-emerald-800">{localNotice}</p>}
          {error && <p role="alert" className="mb-3 rounded-lg border border-red-200 bg-red-50 p-2 text-sm text-red-700">{error}</p>}
          <button onClick={login} disabled={loginBusy || (!ownerMode && !teamLoaded)} data-testid="admin-connexion" className="w-full rounded-xl bg-emerald-800 py-3 font-bold text-white disabled:opacity-50">
            {loginBusy ? 'Vérification…' : ownerMode
              ? (offlineMode && !localConfigured ? 'Créer l’accès et ouvrir l’administration' : 'Ouvrir l’administration principale')
              : 'Ouvrir mon espace équipe'}
          </button>
          <button
            type="button"
            data-testid="btn-retour-activation"
            onClick={() => navigate('/activation')}
            className="mt-3 w-full py-2 text-sm font-semibold text-slate-500"
          >
            Retour à l’écran d’activation
          </button>
          {ownerMode && offlineMode && localConfigured && (
            <button
              type="button"
              onClick={() => {
                try { localStorage.removeItem('msp_admin_local_password'); } catch { /* ignore */ }
                clearAdminSession();
                setLocalConfigured(false);
                setSessionId('');
                setUnlocked(false);
                setPassword('');
                setConfirmPassword('');
                setError('');
                setLocalNotice('Accès local réinitialisé : choisissez un nouveau mot de passe administrateur.');
              }}
              className="mt-3 w-full py-2 text-xs font-semibold text-slate-500 underline underline-offset-4"
            >
              Mot de passe local oublié ? Réinitialiser cet appareil
            </button>
          )}
          <div className="mt-3 flex justify-center gap-4 text-xs">
            <button onClick={() => navigate(ownerMode ? '/equipe' : '/admin-dashboard')} className="text-emerald-800 underline underline-offset-4">
              {ownerMode ? 'Accès équipe' : 'Accès principal'}
            </button>
          </div>
        </div>
      </div>
    );
  }

  const activeMembers = team.filter(m => m.active).length;
  const selectedCategory = visibleResourceCategories.find((category) => category.key === resourceCategory)
    || visibleResourceCategories[0] || RESOURCE_CATEGORIES[0];
  const displayedUserCredentialsByCode = new Map<string, GeneratedCredential>();
  for (const row of serverLicenses) {
    displayedUserCredentialsByCode.set(row.code, {
      id: `license-${row.code}`,
      owner: row.name,
      type: 'user',
      value: row.code,
      createdAt: row.created_at ? Date.parse(row.created_at) : Date.now(),
      expiresAt: row.expires_at ? Date.parse(row.expires_at) : undefined,
      plan: row.plan || undefined,
      status: row.status,
      legacy: row.legacy === true || !row.plan,
    });
  }
  for (const item of credentials.filter((credential) => credential.type === 'user')) {
    if (!displayedUserCredentialsByCode.has(item.value)) {
      displayedUserCredentialsByCode.set(item.value, {
        ...item,
        legacy: item.legacy ?? !item.value.startsWith('MSP1.'),
      });
    }
  }
  const displayedUserCredentials = [...displayedUserCredentialsByCode.values()]
    .sort((a, b) => b.createdAt - a.createdAt);
  const localLegacyCredentials = localLegacyUserCredentials();
  const pendingLegacyImportCount = localLegacyCredentials.filter((item) => !item.legacyRegistered).length;
  const incompleteLegacyMetadataCount = localLegacyCredentials.filter((item) => !item.legacyRegistered
    && (item.legacyMetadataIncomplete || !item.owner?.trim() || !item.plan || !Number.isFinite(item.expiresAt))).length;

  return (
    <div className="min-h-screen bg-gray-50">
      <header className="bg-slate-900 text-white p-4 sticky top-0 z-10 shadow">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button onClick={() => goBack()} className="p-2 bg-white/10 rounded-lg"><ChevronLeft className="w-6 h-6" /></button>
            <div>
              <h1 className="font-bold text-lg">{superAdmin ? 'Administration principale' : 'Espace équipe'}</h1>
              <p className="text-slate-300 text-sm">
                {currentAdmin && currentAdmin.id !== 'owner'
                  ? <>Connecté : <strong className="text-white">{currentAdmin.name}</strong> — rôle : {currentRole}</>
                  : <>Gestion locale de l’application</>}
              </p>
            </div>
          </div>
          <button onClick={logout} className="bg-red-500/20 text-red-100 px-3 py-2 rounded-lg inline-flex items-center gap-2 text-sm font-semibold">
            <LogOut className="w-4 h-4" /> Quitter
          </button>
        </div>
      </header>

      <main className="p-4 pb-24 max-w-5xl mx-auto">
        <div className="grid grid-cols-2 gap-2 mb-4 sm:grid-cols-3">
          {superAdmin ? (
            <>
              <Stat icon={FileText} value={RESOURCE_CATEGORIES.length} label="Sections ressources" />
              <Stat icon={Users} value={team.length} label="Membres équipe" />
              <Stat icon={Activity} value={activeMembers} label="Actifs" />
            </>
          ) : (
            <div className="col-span-2 rounded-xl border border-emerald-100 bg-white p-3 text-center sm:col-span-3">
              <p className="text-xs text-slate-500">Votre espace attribué</p>
              <p className="font-bold text-emerald-900">{currentRole}</p>
            </div>
          )}
        </div>

        <div className={`grid gap-2 mb-4 ${superAdmin ? 'grid-cols-3 sm:grid-cols-6' : 'grid-cols-2 sm:grid-cols-3'}`}>
          {allowedTabs.map((t) => {
            const cfg: Record<AdminTab, { icon: typeof FileText; label: string }> = {
              resources: { icon: FileText, label: 'Ressources' },
              team: { icon: Users, label: 'Équipe' },
              access: { icon: KeyRound, label: 'Accès' },
              paiements: { icon: Wallet, label: 'Paiements' },
              donnees: { icon: Database, label: 'Données & annonces' },
              etablissement: { icon: Building2, label: 'Établissement' },
              orientation: { icon: ShieldCheck, label: 'Orientation' },
              courses: { icon: Activity, label: 'Cours' },
              technique: { icon: Wrench, label: 'Technique' },
              governance: { icon: Settings, label: 'Gouvernance' },
              support: { icon: MessageCircle, label: 'Assistance' },
            };
            return (
              <TabButton
                key={t}
                active={tab === t}
                onClick={() => { setTab(t); if (t === 'paiements') setNewPaymentRequests(0); }}
                icon={cfg[t].icon}
                label={cfg[t].label}
                badge={t === 'paiements' ? newPaymentRequests : 0}
              />
            );
          })}
        </div>

        {tab === 'resources' && canAccess('resources') && (
          <section className="bg-white rounded-2xl shadow p-4">
            <h2 className="font-bold text-gray-900 text-lg mb-1">{superAdmin ? 'Gestion des ressources de l’application' : 'Mes contenus attribués'}</h2>
            <p className="text-gray-500 text-sm mb-4">{superAdmin ? 'Gérez les contenus visibles par les enseignants.' : `Votre espace est limité à : ${ROLE_MISSION[currentRole]}`}</p>
            {(superAdmin || currentRole === 'Responsable Ressources') && (
              <button
                onClick={() => navigate('/admin-fiches-preparation')}
                className="w-full mb-4 text-left rounded-xl p-4 bg-gradient-to-r from-emerald-800 to-emerald-600 text-white shadow flex items-center gap-3"
              >
                <div className="w-10 h-10 rounded-lg bg-white/20 flex items-center justify-center shrink-0"><FileText className="w-5 h-5" /></div>
                <div className="flex-1"><p className="font-bold leading-tight">Fiches de préparation par classe</p><p className="text-emerald-50 text-xs mt-0.5">Gérer les fiches pédagogiques officielles</p></div>
                <span className="text-xl">→</span>
              </button>
            )}
            <div className="flex gap-2 overflow-x-auto pb-2 mb-4">
              {visibleResourceCategories.map(cat => (
                <button
                  key={cat.key}
                  onClick={() => setResourceCategory(cat.key)}
                  className={`whitespace-nowrap px-4 py-2 rounded-lg text-sm font-semibold ${resourceCategory === cat.key ? 'bg-emerald-600 text-white' : 'bg-gray-100 text-gray-600'}`}
                >
                  {cat.label}
                </button>
              ))}
            </div>
            <ResourceFiles category={selectedCategory.key} accent={selectedCategory.accent} />
          </section>
        )}

        {tab === 'team' && canAccess('team') && (
          <section className="space-y-4">
            <div className="rounded-xl border border-indigo-200 bg-indigo-50 p-4 text-xs text-indigo-800">
              👥 <strong>Code d'accès du personnel :</strong> pour chaque membre de l'équipe ci-dessous, cliquez sur
              <strong> « Générer le code d'accès personnel »</strong> (6 chiffres, valable 1 an). Ce code lui permet
              d'entrer dans l'espace administrateur <strong>sans le code général</strong>, avec accès à
              <strong> ses fonctions</strong> (celles de son rôle). Envoyez-lui le code par WhatsApp.
            </div>
            <div className="bg-white rounded-2xl shadow p-4">
              <h2 className="font-bold text-gray-900 text-lg mb-3">Ajouter un membre de l’équipe</h2>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <Input label="Nom" value={memberName} onChange={setMemberName} placeholder="Nom du membre" />
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Rôle</label>
                  <select value={memberRole} onChange={e => setMemberRole(e.target.value as AdminRole)} className="w-full p-3 border rounded-lg">
                    {TEAM_ROLES.map(role => <option key={role} value={role}>{role}</option>)}
                  </select>
                  <p className="text-xs text-gray-500 mt-1">{ROLE_MISSION[memberRole]}</p>
                  <div className="mt-1 flex flex-wrap gap-1">
                    {ROLE_PERMISSIONS[memberRole].map(pm => (
                      <span key={pm} className="bg-emerald-50 text-emerald-700 text-[11px] px-2 py-0.5 rounded">{pm}</span>
                    ))}
                  </div>
                  {memberRole === 'Super Administrateur' && (
                    <p className="mt-2 text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg p-2">
                      <Lock className="w-3 h-3 inline mr-1" />
                      Attention : ce rôle donne accès à la <strong>nomination des membres</strong> et à la
                      <strong> génération des codes d’accès</strong>. À réserver aux personnes de confiance.
                    </p>
                  )}
                </div>
                <Input label="WhatsApp / Téléphone" value={memberPhone} onChange={setMemberPhone} placeholder="+229..." />
                <Input label="Email" value={memberEmail} onChange={setMemberEmail} placeholder="email@exemple.com" />
              </div>
              <button onClick={addMember} className="w-full mt-3 bg-emerald-600 text-white py-3 rounded-xl font-semibold inline-flex items-center justify-center gap-2">
                <Plus className="w-5 h-5" /> Ajouter à l’équipe
              </button>
            </div>

            <div className="space-y-2">
              {team.map(member => (
                <div key={member.id} className="bg-white rounded-xl shadow p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="font-bold text-gray-900">{member.name}</p>
                      <p className="text-sm text-emerald-700 font-semibold">
                        {member.role}
                        {isSuperAdmin(member.role) && (
                          <span className="ml-2 bg-amber-100 text-amber-800 text-[10px] px-1.5 py-0.5 rounded font-bold">
                            <Lock className="w-3 h-3 inline" /> Équipe + Codes
                          </span>
                        )}
                      </p>
                      <p className="text-xs text-gray-500 italic">{ROLE_MISSION[member.role] || ''}</p>
                      <p className="text-xs text-gray-500">{member.phone || 'Téléphone non renseigné'} {member.email ? `• ${member.email}` : ''}</p>
                    </div>
                    <span className={`text-xs px-2 py-1 rounded ${member.active ? 'bg-emerald-100 text-emerald-700' : 'bg-red-100 text-red-700'}`}>{member.active ? 'Actif' : 'Suspendu'}</span>
                  </div>
                  <div className="flex flex-wrap gap-1 mt-3">
                    {member.permissions.map(permission => <span key={permission} className="bg-gray-100 text-gray-600 text-xs px-2 py-1 rounded">{permission}</span>)}
                  </div>

                  {member.id === 'owner' ? (
                    <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600">
                      🔑 <strong>Administrateur principal</strong> : il entre avec le <strong>code général</strong> de
                      l'application (mot de passe administrateur), inchangé. Lui seul peut générer les codes ci-dessous.
                    </div>
                  ) : member.accessCode ? (
                    <div className="mt-3 rounded-xl border border-indigo-200 bg-indigo-50/70 p-3">
                      <p className="text-xs text-indigo-800">
                        ⏳ Code personnel — expire le <strong>{member.accessCodeExpiresAt ? formatDateFr(member.accessCodeExpiresAt) : '—'}</strong>
                        {' '}({member.accessCodeExpiresAt ? daysRemaining(member.accessCodeExpiresAt) : 365} jour{member.accessCodeExpiresAt && daysRemaining(member.accessCodeExpiresAt) > 1 ? 's' : ''} restant{member.accessCodeExpiresAt && daysRemaining(member.accessCodeExpiresAt) > 1 ? 's' : ''})
                      </p>
                      <p className="font-mono text-xl font-extrabold text-indigo-900 tracking-[0.25em] mt-1">{formatSimpleCode(member.accessCode)}</p>
                      <p className="text-[11px] text-indigo-500 mt-1">Ce code remplace le code général pour {member.name} (accès à ses fonctions : {member.permissions.join(', ')}).</p>
                      <div className="grid grid-cols-3 gap-2 mt-2">
                        <button onClick={() => sendAdminCodeByWhatsApp(member)} className="bg-green-600 text-white py-2 rounded-lg text-sm font-semibold inline-flex items-center justify-center gap-1"><MessageCircle className="w-4 h-4" /> Envoyer</button>
                        <button onClick={() => generateAdminCode(member.id)} className="bg-amber-50 text-amber-700 py-2 rounded-lg text-sm font-semibold">↻ Régénérer</button>
                        <button onClick={() => copyText(member.accessCode || '')} className="bg-blue-50 text-blue-700 py-2 rounded-lg text-sm font-semibold inline-flex items-center justify-center gap-1"><Copy className="w-4 h-4" /> Copier</button>
                      </div>
                    </div>
                  ) : (
                    <button onClick={() => generateAdminCode(member.id)} className="mt-3 w-full bg-indigo-600 text-white py-2.5 rounded-xl text-sm font-bold">
                      🔑 Générer le code d'accès personnel de {member.name} (6 chiffres, sans le code général)
                    </button>
                  )}

                  <div className="grid grid-cols-3 gap-2 mt-3">
                    <button onClick={() => inviteMember(member)} className="bg-green-50 text-green-700 py-2 rounded-lg text-sm font-semibold inline-flex items-center justify-center gap-1"><MessageCircle className="w-4 h-4" /> Inviter</button>
                    <button onClick={() => toggleMember(member.id)} className="bg-amber-50 text-amber-700 py-2 rounded-lg text-sm font-semibold">{member.active ? 'Suspendre' : 'Activer'}</button>
                    <button onClick={() => deleteMember(member.id)} className="bg-red-50 text-red-600 py-2 rounded-lg text-sm font-semibold inline-flex items-center justify-center gap-1"><Trash2 className="w-4 h-4" /> Retirer</button>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {tab === 'access' && canAccess('access') && (
          <section className="space-y-4">
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-800">
              ✅ <strong>Nouveaux codes MSP1 :</strong> générés et signés côté serveur, vérifiables hors connexion et associés au nom et à la formule. Après activation, l’abonnement local conserve le fonctionnement existant.
              <br /><br />
              🔄 <strong>Codes historiques à six chiffres :</strong> après inscription sécurisée au registre, le bénéficiaire et la formule sont vérifiés en ligne une seule fois; l’autorisation et l’échéance sont ensuite conservées sur son appareil pour l’accès hors ligne. Les anciennes activations et toutes les données utilisateur restent intactes.
              <br /><br />
              🔑 La connexion principale est vérifiée par le serveur. Les codes personnels de l’équipe (onglet <strong>Équipe</strong>) restent distincts et conservent leurs rôles locaux.
            </div>

            {localLegacyCredentials.length > 0 && (
              <div className="rounded-xl border border-sky-200 bg-sky-50 p-4">
                <h3 className="font-bold text-sky-950">Anciens codes clients sauvegardés sur cet appareil ({localLegacyCredentials.length})</h3>
                <p className="mt-1 text-xs leading-relaxed text-sky-900">
                  L’import transmet uniquement les codes clients à six chiffres, leur bénéficiaire, leur formule et leur échéance. Le serveur conserve une empreinte HMAC, pas le code brut. Les codes locaux ne sont jamais supprimés.
                </p>
                {incompleteLegacyMetadataCount > 0 && (
                  <p className="mt-2 text-xs font-semibold text-amber-800" role="status">
                    {incompleteLegacyMetadataCount} entrée(s) nécessitent une vérification de formule ou d’échéance; elles ne seront pas importées.
                  </p>
                )}
                <button
                  type="button"
                  onClick={() => void importLocalLegacyCodes()}
                  disabled={!LEGACY_IMPORT_ENABLED || importingLegacyLicenses || pendingLegacyImportCount === 0 || incompleteLegacyMetadataCount > 0}
                  className="mt-3 w-full rounded-xl bg-sky-800 px-4 py-3 text-sm font-bold text-white disabled:cursor-not-allowed disabled:opacity-50"
                  data-testid="btn-import-legacy-licenses"
                >
                  {!LEGACY_IMPORT_ENABLED
                    ? 'Import distant désactivé — préparation locale uniquement'
                    : importingLegacyLicenses
                      ? 'Enregistrement sécurisé…'
                      : `Préparer l’inscription de ${pendingLegacyImportCount} code(s)`}
                </button>
                {!LEGACY_IMPORT_ENABLED && <p className="mt-2 text-[11px] text-sky-800">Aucun code n’est transmis dans cette version. L’import ne sera activé qu’après validation et autorisation explicite.</p>}
              </div>
            )}

            <div className="bg-white rounded-2xl shadow p-4">
              <h2 className="font-bold text-gray-900 text-lg mb-1">Codes d’accès clients signés — formules de 999 à 10000 FCFA/an</h2>
              <p className="text-gray-500 text-sm mb-4">
                Choisissez la formule et le nom complet; le serveur génère des codes cryptographiquement signés et les inscrit au registre privé. L’utilisateur colle le code complet à l’écran d’accès. Sa signature et son forfait se vérifient hors connexion; l’administration doit être en ligne pour émettre ou révoquer des codes.
              </p>
              {/* Choix de la formule */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mb-4">
                {(Object.keys(PLANS) as SubscriptionPlan[]).map((pid) => (
                  <button
                    key={pid}
                    onClick={() => setCodePlan(pid)}
                    className={`rounded-xl border-2 p-3 text-left ${codePlan === pid ? 'border-emerald-600 bg-emerald-50' : 'border-gray-200 bg-white'}`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-black text-gray-900">{PLANS[pid].label}</span>
                      {codePlan === pid && <span className="bg-emerald-600 text-white text-[10px] px-2 py-0.5 rounded-full font-bold">SÉLECTIONNÉ</span>}
                    </div>
                    <p className="text-xs text-gray-500 mt-1">{PLANS[pid].includes.slice(0, 2).join(' • ')}</p>
                    <p className="text-[11px] text-emerald-700 font-bold mt-1">Code MSP1 signé — vérifiable hors connexion</p>
                  </button>
                ))}
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 items-end">
                <Input label="Nom complet du client *" value={credentialOwner} onChange={setCredentialOwner} placeholder="Ex : KOFFI Jean" />
                <button onClick={generateCredential} disabled={!credentialOwner.trim() || generatingLicenses} className="bg-emerald-600 text-white py-3 rounded-xl font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-50">
                  <RefreshCw className={`w-5 h-5 ${generatingLicenses ? 'animate-spin' : ''}`} />
                  {generatingLicenses ? 'Signature et enregistrement…' : `Générer 5 codes signés (${PLANS[codePlan].price} FCFA/an)`}
                </button>
              </div>

              {/*
                v55 — ESSAI GRATUIT : remise a zero reservee au SA.
                Utile pour une demonstration commerciale ou un appareil de
                presentation. Le prospect, lui, ne peut pas relancer l'essai.
              */}
              <div className="mt-4 rounded-xl border border-dashed border-slate-300 bg-slate-50 p-3">
                <p className="text-sm font-bold text-slate-800">Version d’essai ({TRIAL_HOURS} h)</p>
                <p className="mt-0.5 text-xs text-slate-600" data-testid="etat-essai-admin">
                  {essaiInfo}
                </p>
                <button
                  data-testid="btn-reinitialiser-essai"
                  onClick={() => {
                    if (!window.confirm('Réinitialiser la période d’essai sur CET appareil ?\n\nÀ n’utiliser que pour une démonstration.')) return;
                    resetTrial();
                    setEssaiTick((n) => n + 1);
                  }}
                  className="mt-2 rounded-lg bg-slate-800 px-3 py-2 text-xs font-bold text-white"
                >
                  Réinitialiser l’essai sur cet appareil
                </button>
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between gap-3 rounded-xl bg-white p-3 shadow-sm">
                <h3 className="text-sm font-bold text-gray-800">Registre privé des codes ({displayedUserCredentials.length})</h3>
                <button onClick={() => void refreshServerLicenses()} className="inline-flex items-center gap-1 text-sm font-semibold text-emerald-700">
                  <RefreshCw className="h-4 w-4" /> Actualiser
                </button>
              </div>
              {licenseApiError && <p role="alert" className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">{licenseApiError}</p>}
              {displayedUserCredentials.length === 0 ? (
                <div className="bg-white rounded-xl border border-dashed border-gray-300 p-6 text-center text-gray-500 text-sm">Aucun code enregistré. La génération nécessite la connexion au serveur sécurisé.</div>
              ) : displayedUserCredentials.map((item) => {
                const shortCode = isSixDigitLegacyLicenseCode(item.value);
                const legacy = item.legacy === true || !item.value.startsWith('MSP1.');
                const left = item.expiresAt ? daysRemaining(item.expiresAt) : 0;
                const expired = !!item.expiresAt && Date.now() >= item.expiresAt;
                const revoked = item.status === 'revoked' || (revokedTick >= 0 && isRevoked(item.value));
                return (
                  <div key={item.id} className="bg-white rounded-xl shadow p-4">
                    <div className="flex items-start justify-between gap-3 flex-wrap">
                      <div className="min-w-0 flex-1">
                        <p className="font-bold text-gray-900">{item.owner}</p>
                        <p className={`mt-1 break-all font-mono text-xs select-all ${legacy ? 'text-slate-500' : 'text-emerald-800'}`}>
                          {shortCode ? formatSimpleCode(item.value) : item.value}
                        </p>
                        {legacy ? (
                          <span className={`mt-2 inline-block rounded-full px-2 py-0.5 text-[10px] font-black ${item.legacyRegistered ? 'bg-sky-100 text-sky-800' : 'bg-rose-100 text-rose-800'}`}>
                            {shortCode && item.legacyRegistered ? '6 CHIFFRES — VÉRIFICATION EN LIGNE' : 'ANCIEN FORMAT — IMPORT REQUIS'}
                          </span>
                        ) : (
                          <span className={`mt-2 inline-block rounded-full px-2 py-0.5 text-[10px] font-black ${item.plan === 'essentiel' ? 'bg-amber-100 text-amber-800' : item.plan === 'pro' ? 'bg-indigo-100 text-indigo-800' : 'bg-emerald-100 text-emerald-800'}`}>
                            {(item.plan ? PLANS[item.plan].label : PLANS.complet.label).toUpperCase()}
                          </span>
                        )}
                        <p className={`mt-1 text-xs font-semibold ${expired ? 'text-rose-600' : 'text-indigo-600'}`}>
                          {legacy
                            ? shortCode && item.legacyRegistered
                              ? `Validation en ligne au premier accès • échéance ${item.expiresAt ? formatDateFr(item.expiresAt) : '—'}${expired ? ' • expiré' : ''}`
                              : shortCode
                                ? `Inscription requise • échéance ${item.expiresAt ? formatDateFr(item.expiresAt) : '—'}${expired ? ' • expiré' : ''}`
                                : 'Ancien format non pris en charge.'
                            : `À utiliser avant le ${item.expiresAt ? formatDateFr(item.expiresAt) : '—'}${expired ? ' • expiré' : ` • ${Math.max(0, left)} jour(s) restant(s)`}`}
                        </p>
                      </div>
                      <div className="flex gap-1">
                        <button onClick={() => copyCredential(shortCode ? normalizeLegacyLicenseCode(item.value) : item.value)} disabled={legacy && !item.legacyRegistered} className="rounded-lg bg-blue-50 p-2 text-blue-700 disabled:opacity-40" title={legacy && !item.legacyRegistered ? 'Ancien code à inscrire' : shortCode ? 'Copier le code à six chiffres' : 'Copier le code signé'}><Copy className="h-5 w-5" /></button>
                        <button onClick={() => sendCodeByWhatsApp(item)} disabled={legacy && !item.legacyRegistered} className="rounded-lg bg-green-50 p-2 text-green-700 disabled:opacity-40" title={legacy && !item.legacyRegistered ? 'Ancien code à inscrire' : 'Envoyer par WhatsApp'}><MessageCircle className="h-5 w-5" /></button>
                        <button onClick={() => void toggleRevokeCredential(item)} disabled={legacy && !item.legacyRegistered} className={`rounded-lg p-2 disabled:opacity-40 ${revoked ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'}`} title={legacy && !item.legacyRegistered ? 'Inscription requise avant révocation' : revoked ? 'Réactiver ce code' : 'Révoquer ce code'}>
                          <Lock className="h-5 w-5" />
                        </button>
                      </div>
                    </div>
                    {revoked && (
                      <p className="mt-2 rounded-lg bg-amber-100 px-3 py-2 text-[11px] font-bold text-amber-800">
                        🔒 Code révoqué dans le registre. Les nouveaux accès sont bloqués; une activation déjà enregistrée hors ligne reste valable jusqu’à son échéance locale.
                      </p>
                    )}
                  </div>
                );
              })}
              <p className="rounded-xl bg-slate-50 p-3 text-xs text-slate-600">
                Pour renouveler un code signé, générez-en un nouveau : la signature ne peut pas être prolongée ou modifiée. Après activation, l’accès local reste valable un an.
              </p>
            </div>
          </section>
        )}

{tab === 'orientation' && canAccess('orientation') && (
          <section className="space-y-4">
            <div className="bg-white rounded-2xl shadow p-4">
              <h2 className="font-bold text-gray-900 text-lg mb-1">Ajouter une information d’orientation</h2>
              <p className="text-gray-500 text-sm mb-4">Ces informations enrichissent la fonction Orientation scolaire visible par les enseignants.</p>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <Input label="Titre" value={orientationTitle} onChange={setOrientationTitle} placeholder="Ex: Nouveaux débouchés IA et cybersécurité" />
                <Input label="Séries concernées" value={orientationSeries} onChange={setOrientationSeries} placeholder="Ex: C, D, E, DT/IMI" />
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Domaine</label>
                  <select value={orientationDomain} onChange={e => setOrientationDomain(e.target.value as OrientationDomain)} className="w-full p-3 border rounded-lg text-sm">
                    <option value="scientifique">Scientifique</option>
                    <option value="litteraire">Littéraire</option>
                    <option value="economique">Économique</option>
                    <option value="technique">Technique</option>
                    <option value="social">Social</option>
                    <option value="culturel">Culturel</option>
                    <option value="general">Général</option>
                  </select>
                </div>
                <Input label="Matières à renforcer" value={orientationSubjects} onChange={setOrientationSubjects} placeholder="Mathématiques, PCT, Anglais..." />
                <Input label="Études possibles" value={orientationStudies} onChange={setOrientationStudies} placeholder="Génie logiciel, Data, IA..." />
                <Input label="Débouchés" value={orientationCareers} onChange={setOrientationCareers} placeholder="Développeur, analyste, ingénieur..." />
              </div>
              <div className="mt-3">
                <label className="block text-sm font-medium text-gray-700 mb-1">Conseil / commentaire</label>
                <textarea value={orientationAdvice} onChange={e => setOrientationAdvice(e.target.value)} rows={3} className="w-full p-3 border rounded-lg text-sm resize-none" />
              </div>
              <button onClick={addOrientationInfo} className="w-full mt-3 bg-emerald-600 text-white py-3 rounded-xl font-semibold">Ajouter l’information</button>
            </div>
            <div className="space-y-2">
              {orientationExtras.length === 0 ? <div className="bg-white rounded-xl border border-dashed border-gray-300 p-6 text-center text-gray-500 text-sm">Aucune information ajoutée.</div> : orientationExtras.map(item => (
                <div key={item.id} className="bg-white rounded-xl shadow p-4 flex items-start justify-between gap-3">
                  <div>
                    <p className="font-bold text-gray-900">{item.title}</p>
                    <p className="text-xs text-gray-500">Séries : {item.series} • Domaine : {item.domains.join(', ')}</p>
                    <p className="text-sm text-gray-700 mt-1">{item.advice}</p>
                  </div>
                  <button onClick={() => persistOrientation(orientationExtras.filter(x => x.id !== item.id))} className="p-2 bg-red-50 text-red-600 rounded-lg"><Trash2 className="w-5 h-5" /></button>
                </div>
              ))}
            </div>
          </section>
        )}

        {tab === 'courses' && canAccess('courses') && (
          <section className="space-y-4">
            <div className="bg-white rounded-2xl shadow p-4">
              <h2 className="font-bold text-gray-900 text-lg mb-1">Approbation des cours en ligne</h2>
              <p className="text-gray-500 text-sm">Seuls les cours approuvés par l’administration sont visibles par les utilisateurs.</p>
              <Link to="/admin-cours" className="mt-3 inline-flex w-full items-center justify-center rounded-xl bg-emerald-600 py-3 font-semibold text-white">
                Modifier les contenus, images et vidéos des cours
              </Link>
            </div>
            {courses.length === 0 ? (
              <div className="bg-white rounded-xl border border-dashed border-gray-300 p-6 text-center text-gray-500 text-sm">Aucun cours proposé.</div>
            ) : courses.map(course => (
              <div key={course.id} className="bg-white rounded-xl shadow p-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="font-bold text-gray-900">{course.title}</p>
                    <p className="text-xs text-gray-500">{course.author || 'Auteur non précisé'} • {course.level} • {course.type === 'gratuit' ? 'Gratuit' : `${course.price} FCFA`}</p>
                    <p className="text-sm text-gray-600 mt-2">{course.description}</p>
                  </div>
                  <span className={`text-xs px-2 py-1 rounded font-bold ${course.status === 'approved' ? 'bg-emerald-100 text-emerald-700' : course.status === 'rejected' ? 'bg-red-100 text-red-700' : 'bg-amber-100 text-amber-700'}`}>{course.status === 'approved' ? 'Approuvé' : course.status === 'rejected' ? 'Rejeté' : 'En attente'}</span>
                </div>
                <div className="grid grid-cols-3 gap-2 mt-3">
                  <button onClick={() => setCourseStatus(course.id, 'approved')} className="bg-emerald-600 text-white py-2 rounded-lg font-semibold">Approuver</button>
                  <button onClick={() => setCourseStatus(course.id, 'rejected')} className="bg-red-50 text-red-600 py-2 rounded-lg font-semibold">Rejeter</button>
                  <button onClick={() => persistCourses(courses.filter(c => c.id !== course.id))} className="bg-gray-100 text-gray-700 py-2 rounded-lg font-semibold">Supprimer</button>
                </div>
              </div>
            ))}
          </section>
        )}

        {tab === 'paiements' && canAccess('paiements') && <PaymentsAdminPanel />}
        {tab === 'donnees' && canAccess('donnees') && <SuperAdminDataPanel />}
        {tab === 'etablissement' && canAccess('etablissement') && <SchoolTransferPanel />}

        {tab === 'courses' && canAccess('courses') && (
          <div className="space-y-6">
            <AdminCultivonsCourses />
            <div className="border-t pt-6"><MoocModerationPanel /></div>
          </div>
        )}

        {tab === 'technique' && canAccess('technique') && (
          <section className="space-y-4">
            <div className="bg-white rounded-2xl shadow p-4">
              <h2 className="font-bold text-gray-900 text-lg mb-1 flex items-center gap-2">
                <Wrench className="w-5 h-5 text-indigo-600" /> Poste : Gestionnaire Technique
              </h2>
              <p className="text-gray-500 text-sm">
                Maintenance de l’application : diagnostic, stockage, sauvegardes, cache et mises à jour.
                Ce poste n’a accès ni à la nomination des membres, ni à la génération des codes d’accès.
              </p>
            </div>

            <div className="bg-white rounded-2xl shadow p-4">
              <h3 className="font-bold text-gray-900 mb-3">Diagnostic de l’application</h3>
              <div className="grid grid-cols-2 gap-2 text-sm">
                <div className="rounded-xl bg-gray-50 p-3">
                  <p className="text-gray-500 text-xs">Version du cache</p>
                  <p className="font-bold text-gray-900">{techInfo.cache}</p>
                </div>
                <div className="rounded-xl bg-gray-50 p-3">
                  <p className="text-gray-500 text-xs">Mode d’affichage</p>
                  <p className="font-bold text-gray-900">{techInfo.display}</p>
                </div>
                <div className="rounded-xl bg-gray-50 p-3">
                  <p className="text-gray-500 text-xs">Connexion</p>
                  <p className="font-bold text-gray-900">{techInfo.online ? 'En ligne' : 'Hors-ligne'}</p>
                </div>
                <div className="rounded-xl bg-gray-50 p-3">
                  <p className="text-gray-500 text-xs">Stockage local utilisé</p>
                  <p className="font-bold text-gray-900">{techInfo.storage}</p>
                </div>
                <div className="rounded-xl bg-gray-50 p-3 col-span-2">
                  <p className="text-gray-500 text-xs">Service Worker (mode hors-ligne)</p>
                  <p className="font-bold text-gray-900">{techInfo.sw}</p>
                </div>
              </div>
            </div>

            <div className="bg-white rounded-2xl shadow p-4">
              <h3 className="font-bold text-gray-900 mb-3">Opérations de maintenance</h3>
              <div className="grid grid-cols-1 gap-2">
                <button onClick={techRefreshDiagnostic} className="bg-indigo-600 text-white py-3 rounded-xl font-semibold inline-flex items-center justify-center gap-2">
                  <RefreshCw className="w-5 h-5" /> Actualiser le diagnostic
                </button>
                <button onClick={techPurgeCache} className="bg-amber-500 text-white py-3 rounded-xl font-semibold">
                  Purger le cache et recharger la dernière version
                </button>
                <button onClick={techExportDiagnostic} className="bg-gray-100 text-gray-700 py-3 rounded-xl font-semibold">
                  Exporter le rapport de diagnostic (.txt)
                </button>
              </div>
              <p className="text-[11px] text-gray-400 mt-3">
                La purge du cache ne supprime AUCUNE donnée des enseignants : elle force seulement
                le rechargement de la dernière version publiée de l’application.
              </p>
            </div>
          </section>
        )}

        {tab === 'support' && canAccess('support') && (
          <section className="msp-admin-support rounded-2xl p-5 sm:p-6">
            <p className="msp-eyebrow">ESPACE PERSONNEL</p>
            <h2 className="mt-2 text-xl font-black text-slate-950">Assistance utilisateurs</h2>
            <p className="mt-2 text-sm leading-relaxed text-slate-600">Votre code ouvre uniquement le poste Support. Accompagnez les enseignants et orientez-les vers les ressources de formation.</p>
            <button onClick={() => openWhatsApp(`Bonjour, je suis ${currentAdmin?.name || 'membre de l’équipe Support'} et je souhaite contacter l’équipe Master Soutien Pédagogique au sujet d’une demande d’assistance.`)} className="msp-primary-button mt-4 flex w-full items-center justify-center gap-2 rounded-xl py-3 font-bold text-white"><MessageCircle className="h-5 w-5" /> Contacter le support MSP</button>
          </section>
        )}

        {tab === 'governance' && canAccess('governance') && (
          <section className="bg-white rounded-2xl shadow p-4 space-y-4">
            <h2 className="font-bold text-gray-900 text-lg">Règles de gouvernance</h2>

            <div className="bg-slate-900 text-white rounded-xl p-4">
              <p className="font-semibold flex items-center gap-2"><Lock className="w-4 h-4" /> Fonctions réservées aux Super Administrateurs</p>
              <ul className="text-slate-200 text-sm mt-2 list-disc list-inside space-y-1">
                <li><strong>Nomination des membres</strong> de l’équipe (ajout, suspension, retrait).</li>
                <li><strong>Génération et envoi des codes d’accès</strong> (clients et administrateurs).</li>
              </ul>
              <p className="text-slate-300 text-xs mt-2">
                Les autres membres n’accèdent qu’aux fonctions de leur poste : ces onglets ne
                leur sont ni affichés ni exécutables.
              </p>
            </div>

            <div className="bg-white border rounded-xl p-4">
              <p className="font-semibold text-gray-900 mb-2">Postes de l’équipe et responsabilités</p>
              <div className="space-y-2">
                {(Object.keys(ROLE_PERMISSIONS) as AdminRole[]).map(role => (
                  <div key={role} className={`rounded-lg p-3 ${role === currentRole ? 'bg-emerald-50 border border-emerald-200' : 'bg-gray-50'}`}>
                    <p className="font-semibold text-gray-900 text-sm">
                      {role}
                      {role === currentRole && <span className="ml-2 text-[10px] bg-emerald-600 text-white px-1.5 py-0.5 rounded">VOTRE POSTE</span>}
                      {isSuperAdmin(role) && <Lock className="w-3 h-3 inline ml-1 text-amber-600" />}
                    </p>
                    <p className="text-xs text-gray-600">{ROLE_MISSION[role]}</p>
                  </div>
                ))}
              </div>
            </div>

            <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-4">
              <p className="font-semibold text-emerald-800">Ce que l’équipe d’administration dirige</p>
              <ul className="text-emerald-700 text-sm mt-2 list-disc list-inside space-y-1">
                <li>Validation et ajout des programmes d’études.</li>
                <li>Publication des vidéos pédagogiques utiles.</li>
                <li>Contrôle des annonces et opportunités de recrutement.</li>
                <li>Gestion des publicités et partenaires.</li>
                <li>Assistance aux utilisateurs et formation via WhatsApp.</li>
                <li>Maintenance technique : diagnostic, stockage, cache et mises à jour (Gestionnaire Technique).</li>
              </ul>
            </div>
            <div className="bg-amber-50 border border-amber-200 rounded-xl p-4">
              <p className="font-semibold text-amber-800">Recommandation</p>
              <p className="text-amber-700 text-sm mt-1">Nommez au moins un responsable ressources, un responsable annonces/recrutement, un support utilisateur et un gestionnaire technique. Limitez le nombre de Super Administrateurs : eux seuls peuvent nommer des membres et générer des codes d’accès.</p>
            </div>
          </section>
        )}
      </main>
    </div>
  );
}

function Stat({ icon: Icon, value, label }: { icon: typeof Users; value: number; label: string }) {
  return (
    <div className="bg-white rounded-xl shadow p-3 text-center">
      <Icon className="w-5 h-5 mx-auto text-emerald-600 mb-1" />
      <p className="text-xl font-bold text-gray-900">{value}</p>
      <p className="text-xs text-gray-500">{label}</p>
    </div>
  );
}

function TabButton({ active, onClick, icon: Icon, label, badge = 0 }: { active: boolean; onClick: () => void; icon: typeof Users; label: string; badge?: number }) {
  return (
    <button onClick={onClick} data-testid={`admin-onglet-${label.toLowerCase()}`} className={`relative rounded-xl p-3 text-sm font-semibold flex flex-col items-center gap-1 ${active ? 'bg-emerald-600 text-white' : 'bg-white text-gray-600 border'}`}>
      <Icon className="w-5 h-5" />
      {label}
      {badge > 0 && (
        <span className="absolute -right-1 -top-1 min-w-[20px] rounded-full bg-red-600 px-1.5 py-0.5 text-[10px] font-black leading-none text-white ring-2 ring-white">
          {badge > 9 ? '9+' : badge}
        </span>
      )}
    </button>
  );
}

function Input({ label, value, onChange, placeholder }: { label: string; value: string; onChange: (v: string) => void; placeholder?: string }) {
  return (
    <div>
      <label className="block text-sm font-medium text-gray-700 mb-1">{label}</label>
      <input value={value} onChange={e => onChange(e.target.value)} placeholder={placeholder} className="w-full p-3 border rounded-lg text-sm" />
    </div>
  );
}