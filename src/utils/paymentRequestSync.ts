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

/** Liste des demandes reçues par le serveur (session administrateur requise). */
export async function fetchPaymentRequests(): Promise<{ requests: RemotePaymentRequest[]; pending: number } | null> {
  try {
    const response = await fetch('/api/payments/requests', {
      headers: { Accept: 'application/json' },
      credentials: 'same-origin',
      cache: 'no-store',
    });
    if (!response.ok) return null;
    const body = await response.json() as { requests?: RemotePaymentRequest[]; pending?: number };
    const requests = Array.isArray(body.requests) ? body.requests : [];
    return {
      requests,
      pending: typeof body.pending === 'number'
        ? body.pending
        : requests.filter((item) => item.status === 'en_attente').length,
    };
  } catch {
    return null;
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
  if (!result) return 0;
  return countNewRequests(result.requests);
}
