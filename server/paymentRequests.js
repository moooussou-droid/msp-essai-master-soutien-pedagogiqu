/**
 * DEMANDES DE DÉVERROUILLEMENT — SERVICE SERVEUR (v95)
 *
 * Problème résolu : les demandes de paiement étaient enregistrées dans le
 * stockage local de l'appareil de l'utilisateur. Elles n'atteignaient donc
 * jamais le tableau de bord de l'administrateur, qui lit SON propre stockage.
 * Un utilisateur pouvait payer un bulletin sans que la demande n'apparaisse.
 *
 * Ce service conserve les demandes dans Supabase (table
 * `msp_payment_requests`) : l'utilisateur les dépose, le principal les lit.
 *
 *   POST  /api/payments/requests   (public, même origine)  → déposer une demande
 *   GET   /api/payments/requests   (session administrateur) → lister
 *   PATCH /api/payments/requests   (session administrateur) → changer le statut
 *
 * Aucune policy RLS n'est ouverte : la table n'est accessible qu'avec la clé
 * secrète, c'est-à-dire uniquement par ce service.
 */

import {
  httpError,
  readJsonBody,
  requireSameOrigin,
  sendJson,
  supabaseRequest,
} from './aiGateway.js';
import { requireAdminSession } from './licenseManagement.js';

const TABLE = 'msp_payment_requests';
const MAX_BODY_BYTES = 4096;
const MAX_REQUESTS_PER_HOUR = 30;
const WINDOW_MSG = 60 * 60 * 1000;
const ALLOWED_KINDS = new Set(['cours', 'livre', 'image', 'signature', 'fiche', 'bulletin', 'formation']);
const ALLOWED_STATUS = new Set(['en_attente', 'paye', 'traite']);
const recentRequests = new Map();
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DEVICE_RE = /^(MSP-[A-Z0-9]{5}-[A-Z0-9]{5}|MSP-LOCAL)$/;

function requestIp(req) {
  return String(req.headers['x-forwarded-for'] || req.headers['x-real-ip'] || 'unknown')
    .split(',')[0].trim().slice(0, 120);
}

function checkRateLimit(req) {
  const now = Date.now();
  const ip = requestIp(req);
  const current = recentRequests.get(ip);
  if (!current || now - current.startedAt >= WINDOW_MSG) {
    recentRequests.set(ip, { startedAt: now, count: 1 });
    return;
  }
  current.count += 1;
  if (current.count > MAX_REQUESTS_PER_HOUR) {
    throw httpError(429, 'TOO_MANY_REQUESTS', 'Trop de demandes envoyées depuis cette connexion. Réessayez plus tard.');
  }
}

function cleanText(value, max) {
  return String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);
}

function toClient(row) {
  return {
    id: row.id,
    contentId: row.content_id,
    kind: row.kind,
    title: row.title,
    price: row.price,
    deviceId: row.device_id,
    userName: row.user_name || '',
    userPhone: row.user_phone || '',
    status: row.status,
    createdAt: row.created_at ? Date.parse(row.created_at) : Date.now(),
  };
}

async function findPending(contentId, deviceId) {
  const params = new URLSearchParams({
    select: 'id,content_id,kind,title,price,device_id,user_name,user_phone,status,created_at',
    content_id: `eq.${contentId}`,
    device_id: `eq.${deviceId}`,
    status: 'eq.en_attente',
    limit: '1',
  });
  const rows = await supabaseRequest(`${TABLE}?${params.toString()}`);
  return Array.isArray(rows) && rows.length ? rows[0] : null;
}

async function createRequest(req, res) {
  requireSameOrigin(req);
  checkRateLimit(req);

  const body = await readJsonBody(req, MAX_BODY_BYTES);
  const contentId = cleanText(body?.contentId, 140);
  const kind = cleanText(body?.kind, 20);
  const title = cleanText(body?.title, 180);
  const price = cleanText(body?.price, 40);
  const deviceId = cleanText(body?.deviceId, 40).toUpperCase();
  const userName = cleanText(body?.userName, 80);
  const userPhone = cleanText(body?.userPhone, 30);

  if (!contentId) throw httpError(400, 'CONTENT_REQUIRED', 'Le contenu concerné est manquant.');
  if (!ALLOWED_KINDS.has(kind)) throw httpError(400, 'KIND_INVALID', 'Type de contenu non reconnu.');
  if (!title) throw httpError(400, 'TITLE_REQUIRED', 'Le titre du contenu est manquant.');
  if (!DEVICE_RE.test(deviceId)) throw httpError(400, 'DEVICE_INVALID', 'Identifiant d’appareil invalide.');

  const existing = await findPending(contentId, deviceId);
  if (existing) {
    // Une nouvelle demande pour le même contenu rafraîchit la précédente.
    const params = new URLSearchParams({ id: `eq.${existing.id}` });
    const rows = await supabaseRequest(`${TABLE}?${params.toString()}`, {
      method: 'PATCH',
      headers: { Prefer: 'return=representation' },
      body: JSON.stringify({
        title,
        price,
        kind,
        // Ne jamais effacer un nom déjà transmis par une demande antérieure.
        ...(userName ? { user_name: userName } : {}),
        ...(userPhone ? { user_phone: userPhone } : {}),
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      }),
    });
    const row = Array.isArray(rows) ? rows[0] : null;
    return sendJson(res, 200, { ok: true, request: row ? toClient(row) : toClient(existing) });
  }

  const rows = await supabaseRequest(TABLE, {
    method: 'POST',
    headers: { Prefer: 'return=representation' },
    body: JSON.stringify({
      content_id: contentId,
      kind,
      title,
      price,
      device_id: deviceId,
      user_name: userName || null,
      user_phone: userPhone || null,
      status: 'en_attente',
      source: 'app',
    }),
  });
  const row = Array.isArray(rows) ? rows[0] : null;
  if (!row) throw httpError(503, 'REQUEST_NOT_STORED', 'La demande n’a pas pu être enregistrée. Réessayez.');
  return sendJson(res, 201, { ok: true, request: toClient(row) });
}

async function listRequests(res) {
  const params = new URLSearchParams({
    select: 'id,content_id,kind,title,price,device_id,user_name,user_phone,status,created_at',
    order: 'created_at.desc',
    limit: '300',
  });
  const rows = await supabaseRequest(`${TABLE}?${params.toString()}`);
  const requests = (Array.isArray(rows) ? rows : []).map(toClient);
  return sendJson(res, 200, {
    ok: true,
    requests,
    pending: requests.filter((item) => item.status === 'en_attente').length,
  });
}

async function updateStatus(req, res) {
  const body = await readJsonBody(req, 1024);
  const id = cleanText(body?.id, 40);
  const status = cleanText(body?.status, 20);
  if (!UUID_RE.test(id)) throw httpError(400, 'ID_INVALID', 'Demande introuvable.');
  if (!ALLOWED_STATUS.has(status)) throw httpError(400, 'STATUS_INVALID', 'Statut non reconnu.');

  const params = new URLSearchParams({ id: `eq.${id}` });
  const rows = await supabaseRequest(`${TABLE}?${params.toString()}`, {
    method: 'PATCH',
    headers: { Prefer: 'return=representation' },
    body: JSON.stringify({ status, updated_at: new Date().toISOString() }),
  });
  const row = Array.isArray(rows) ? rows[0] : null;
  if (!row) throw httpError(404, 'REQUEST_NOT_FOUND', 'Cette demande n’existe plus.');
  return sendJson(res, 200, { ok: true, request: toClient(row) });
}

export async function handlePaymentRequests(req, res) {
  try {
    if (req.method === 'POST') return await createRequest(req, res);

    requireAdminSession(req);

    if (req.method === 'GET') return await listRequests(res);
    if (req.method === 'PATCH') return await updateStatus(req, res);

    res.setHeader('Allow', 'GET, POST, PATCH');
    return sendJson(res, 405, { error: 'METHOD_NOT_ALLOWED', message: 'Méthode non autorisée.' });
  } catch (error) {
    const status = Number(error?.status) || 500;
    const code = error?.code || 'PAYMENT_REQUESTS_FAILED';
    const message = status >= 500 && !error?.message
      ? 'Le registre des demandes est momentanément indisponible.'
      : (error?.message || 'Le registre des demandes est momentanément indisponible.');
    return sendJson(res, status, { error: code, message });
  }
}
