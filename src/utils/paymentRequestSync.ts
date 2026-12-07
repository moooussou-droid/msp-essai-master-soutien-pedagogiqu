/**
 * TRANSMISSION DES DEMANDES DE DÉVERROUILLEMENT (v95)
 *
 * Les demandes sont déposées sur le serveur (`/api/payments/requests`) afin
 * que l'administrateur les reçoive sur SON appareil — et non plus seulement
 * dans le stockage local de l'utilisateur, où elles restaient invisibles.
 *
 * Si le service est injoignable (hébergement statique, coupure réseau), la
 * demande est mise en file locale puis renvoyée automatiquement à la prochaine
 * occasion ; l'utilisateur est invité à passer aussi par WhatsApp.
 */

export interface RemotePaymentRequest {
  id: string;
  contentId: string;
  kind: string;
  title: string;
  price: string;
  deviceId: string;
  userName?: string;
  userPhone?: string;
  status: string;
  /** Horodatage en millisecondes. */
  createdAt: number;
}

export const PAYMENT_QUEUE_KEY = 'msp_payment_requests_queue';
export const PAYMENT_SEEN_KEY = 'msp_admin_payment_requests_seen';

function readQueue(): RemotePaymentRequest[] {
  try {
    const raw = localStorage.getItem(PAYMENT_QUEUE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeQueue(items: RemotePaymentRequest[]): void {
  try {
    localStorage.setItem(PAYMENT_QUEUE_KEY, JSON.stringify(items.slice(0, 100)));
  } catch { /* quota */ }
}

/** Identifiants de demandes déjà vues par l'administrateur. */
export function readSeenRequests(): Set<string> {
  try {
    const raw = localStorage.getItem(PAYMENT_SEEN_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(parsed) ? parsed.map(String) : []);
  } catch {
    return new Set();
  }
}

export function markRequestsSeen(ids: string[]): void {
  const seen = readSeenRequests();
  for (const id of ids) seen.add(id);
  try {
    localStorage.setItem(PAYMENT_SEEN_KEY, JSON.stringify([...seen].slice(-500)));
  } catch { /* quota */ }
}

/** Nombre de demandes en attente jamais consultées. */
export function countNewRequests(requests: RemotePaymentRequest[]): number {
  const seen = readSeenRequests();
  return requests.filter((item) => item.status === 'en_attente' && !seen.has(item.id)).length;
}

async function postRequest(payload: RemotePaymentRequest): Promise<boolean> {
  try {
    const response = await fetch('/api/payments/requests', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        contentId: payload.contentId,
        kind: payload.kind,
        title: payload.title,
        price: payload.price,
        deviceId: payload.deviceId,
        userName: payload.userName || '',
        userPhone: payload.userPhone || '',
      }),
      keepalive: true,
    });
    return response.ok;
  } catch {
    return false;
  }
}

/** Envois en cours, par contenu + appareil (pour attendre le résultat). */
const inFlight = new Map<string, Promise<boolean>>();

function deliveryKey(contentId: string, deviceId: string): string {
  return `${contentId}::${deviceId}`;
}

/**
 * Dépose la demande sur le serveur. En cas d'échec, elle reste dans la file
 * locale et sera renvoyée plus tard.
 * @returns `true` si le serveur a bien reçu la demande.
 */
export function submitPaymentRequest(request: Omit<RemotePaymentRequest, 'id' | 'status' | 'createdAt'> & {
  id?: string;
  status?: string;
  createdAt?: number;
}): Promise<boolean> {
  const payload: RemotePaymentRequest = {
    id: request.id || `local-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    contentId: request.contentId,
    kind: request.kind,
    title: request.title,
    price: request.price,
    deviceId: request.deviceId,
    userName: request.userName || '',
    userPhone: request.userPhone || '',
    status: request.status || 'en_attente',
    createdAt: request.createdAt || Date.now(),
  };

  const key = deliveryKey(payload.contentId, payload.deviceId);
  const task = (async () => {
    const sent = await postRequest(payload);
    const queue = readQueue().filter((item) => !(item.contentId === payload.contentId && item.deviceId === payload.deviceId));
    if (!sent) queue.unshift(payload);
    writeQueue(queue);
    inFlight.delete(key);
    return sent;
  })();
  inFlight.set(key, task);
  return task;
}

/**
 * Attend la fin de l'envoi d'une demande précise (utilisé par l'écran de
 * paiement pour afficher un message exact). Renvoie `false` si aucun envoi
 * n'est en cours.
 */
export async function waitForServerDelivery(contentId: string, deviceId: string): Promise<boolean> {
  const key = deliveryKey(contentId, deviceId);
  const task = inFlight.get(key);
  if (!task) return false;
  try {
    return await task;
  } catch {
    return false;
  }
}

/** Renvoie les demandes restées en file locale. */
export async function flushPaymentRequestQueue(): Promise<number> {
  const queue = readQueue();
  if (!queue.length) return 0;
  const remaining: RemotePaymentRequest[] = [];
  let sentCount = 0;
  for (const item of queue) {
    if (await postRequest(item)) sentCount += 1;
    else remaining.push(item);
  }
  writeQueue(remaining);
  return sentCount;
}

/**
 * Pourquoi le registre est-il indisponible ? L'administrateur doit savoir
 * s'il est hors connexion, s'il n'a pas ouvert de session serveur, ou si la
 * version publiée n'a tout simplement pas de fonctions serveur.
 */
export type PaymentRegistryStatus = 'ok' | 'static' | 'unauthorized' | 'not_configured' | 'offline' | 'error';

export interface PaymentRegistryResult {
  ok: boolean;
  status: PaymentRegistryStatus;
  requests: RemotePaymentRequest[];
  pending: number;
  message: string;
  /** Code HTTP observé (0 si la requête n'a pas abouti). */
  httpStatus: number;
}

const REGISTRY_MESSAGES: Record<Exclude<PaymentRegistryStatus, 'ok'>, string> = {
  static:
    'Cette version est hébergée sans fonctions serveur (paquet statique) : les demandes envoyées depuis les autres appareils ne peuvent pas arriver ici. Publiez la version avec les fonctions /api (Vercel) pour les recevoir.',
  unauthorized:
    'Connectez-vous avec le mot de passe principal pour ouvrir la session serveur : c’est elle qui autorise la lecture du registre des demandes.',
  not_configured:
    'Le registre en ligne n’est pas configuré sur le serveur (clé Supabase absente). Ajoutez la configuration Supabase (adresse du projet + clé secrète) dans les variables d’environnement du projet.',
  offline:
    'Vous êtes hors connexion : les nouvelles demandes ne peuvent pas être récupérées. Elles seront disponibles dès le retour du réseau.',
  error:
    'Le registre en ligne a répondu par une erreur. Réessayez dans un instant.',
};

function registryFailure(status: Exclude<PaymentRegistryStatus, 'ok'>, httpStatus: number): PaymentRegistryResult {
  return { ok: false, status, requests: [], pending: 0, message: REGISTRY_MESSAGES[status], httpStatus };
}

/** Liste des demandes reçues par le serveur (session administrateur requise). */
export async function fetchPaymentRequests(): Promise<PaymentRegistryResult> {
  let response: Response;
  try {
    response = await fetch('/api/payments/requests', {
      headers: { Accept: 'application/json' },
      credentials: 'same-origin',
      cache: 'no-store',
    });
  } catch {
    return registryFailure('offline', 0);
  }

  if (!response.ok) {
    if (response.status === 404 || response.status === 405) return registryFailure('static', response.status);
    if (response.status === 401 || response.status === 403) return registryFailure('unauthorized', response.status);
    if (response.status === 503) return registryFailure('not_configured', response.status);
    return registryFailure('error', response.status);
  }

  // Certains hébergeurs renvoient la page HTML de l'application (200) au lieu
  // d'un 404 quand la fonction n'existe pas : ce n'est pas un registre.
  const contentType = response.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) return registryFailure('static', response.status);

  try {
    const body = await response.json() as { requests?: RemotePaymentRequest[]; pending?: number };
    const requests = Array.isArray(body.requests) ? body.requests : [];
    return {
      ok: true,
      status: 'ok',
      requests,
      pending: typeof body.pending === 'number'
        ? body.pending
        : requests.filter((item) => item.status === 'en_attente').length,
      message: '',
      httpStatus: response.status,
    };
  } catch {
    return registryFailure('error', response.status);
  }
}

/** Marque une demande comme payée (ou de nouveau en attente) côté serveur. */
export async function updatePaymentRequestStatus(id: string, status: 'en_attente' | 'paye' | 'traite'): Promise<boolean> {
  try {
    const response = await fetch('/api/payments/requests', {
      method: 'PATCH',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ id, status }),
    });
    return response.ok;
  } catch {
    return false;
  }
}

/** Nombre de demandes non encore consultées, pour la pastille d'alerte. */
export async function fetchNewRequestsCount(): Promise<number> {
  const result = await fetchPaymentRequests();
  return result.ok ? countNewRequests(result.requests) : 0;
}
