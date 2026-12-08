/**
 * REGISTRE DES DEMANDES DE DÉVERROUILLEMENT — v96
 *
 * Route unique et autonome (aucun import interne) :
 *   POST  /api/payments/requests   (public, même origine)   → déposer une demande
 *   GET   /api/payments/requests   (session administrateur)  → lister
 *   PATCH /api/payments/requests   (session administrateur)  → changer le statut
 *
 * Pourquoi les demandes n'arrivaient pas : elles étaient écrites dans le
 * stockage local de l'appareil de l'utilisateur, alors que le tableau de bord
 * de l'administrateur lit SON propre stockage. Ce service les fait transiter
 * par Supabase (table `msp_payment_requests`, RLS activée sans policy).
 *
 * Variables d'environnement attendues (déjà présentes sur le projet Vercel) :
 *   SUPABASE_URL, SUPABASE_SECRET_KEY (ou SUPABASE_SERVICE_ROLE_KEY),
 *   MSP_ADMIN_SESSION_SECRET
 */

import { createHmac, timingSafeEqual } from 'node:crypto';

const TABLE = 'msp_payment_requests';
const ADMIN_COOKIE = 'msp_admin_owner_session';
const MAX_BODY_BYTES = 4096;
const MAX_REQUESTS_PER_HOUR = 30;
const RATE_WINDOW_MS = 60 * 60 * 1000;
const ALLOWED_KINDS = new Set(['cours', 'livre', 'image', 'signature', 'fiche', 'bulletin', 'formation']);
const ALLOWED_STATUS = new Set(['en_attente', 'paye', 'traite']);
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DEVICE_RE = /^(MSP-[A-Z0-9]{5}-[A-Z0-9]{5}|MSP-LOCAL)$/;

const recentRequests = new Map();

/* ------------------------------------------------------------------ */
/* Utilitaires HTTP                                                    */
/* ------------------------------------------------------------------ */

function sendJson(res, status, data, extraHeaders = {}) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  for (const [key, value] of Object.entries(extraHeaders)) res.setHeader(key, value);
  res.end(JSON.stringify(data));
}

function httpError(status, code, message) {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  return error;
}

async function readJsonBody(req, maxBytes = MAX_BODY_BYTES) {
  if (req.body !== undefined && req.body !== null) {
    const raw = typeof req.body === 'string' ? req.body : JSON.stringify(req.body);
    if (Buffer.byteLength(raw, 'utf8') > maxBytes) throw httpError(413, 'BODY_TOO_LARGE', 'La demande est trop volumineuse.');
    try { return typeof req.body === 'string' ? JSON.parse(req.body) : req.body; }
    catch { throw httpError(400, 'INVALID_JSON', 'La demande n’est pas un JSON valide.'); }
  }
  let text = '';
  for await (const chunk of req) {
    text += chunk.toString('utf8');
    if (Buffer.byteLength(text, 'utf8') > maxBytes) throw httpError(413, 'BODY_TOO_LARGE', 'La demande est trop volumineuse.');
  }
  try { return JSON.parse(text || '{}'); }
  catch { throw httpError(400, 'INVALID_JSON', 'La demande n’est pas un JSON valide.'); }
}

function originIsAllowed(req) {
  const origin = String(req.headers.origin || '').trim();
  if (!origin) return false;
  let parsed;
  try { parsed = new URL(origin); } catch { return false; }
  const configured = String(process.env.MSP_AI_ALLOWED_ORIGINS || '')
    .split(',').map((item) => item.trim()).filter(Boolean);
  if (configured.includes(parsed.origin)) return true;
  const forwardedHost = String(req.headers['x-forwarded-host'] || req.headers.host || '')
    .split(',')[0].trim().toLowerCase();
  return parsed.host.toLowerCase() === forwardedHost && ['https:', 'http:'].includes(parsed.protocol);
}

/* ------------------------------------------------------------------ */
/* Session administrateur (cookie signé, même format que /api/admin)   */
/* ------------------------------------------------------------------ */

function parseCookie(req, name) {
  for (const part of String(req.headers.cookie || '').split(';')) {
    const index = part.indexOf('=');
    if (index < 0) continue;
    if (part.slice(0, index).trim() !== name) continue;
    try { return decodeURIComponent(part.slice(index + 1).trim()); }
    catch { return ''; }
  }
  return '';
}

function verifyAdminSession(req) {
  const secret = String(process.env.MSP_ADMIN_SESSION_SECRET || '');
  if (Buffer.byteLength(secret, 'utf8') < 32) {
    throw httpError(503, 'ADMIN_AUTH_NOT_CONFIGURED', 'La session sécurisée de l’administration n’est pas configurée sur le serveur.');
  }
  const token = parseCookie(req, ADMIN_COOKIE);
  if (!token || token.length > 2048) return false;
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const [payload, signature] = parts;
  const expected = createHmac('sha256', secret).update(payload).digest('base64url');
  const given = Buffer.from(signature, 'utf8');
  const wanted = Buffer.from(expected, 'utf8');
  if (given.length !== wanted.length || !timingSafeEqual(given, wanted)) return false;
  try {
    const claims = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    return typeof claims?.exp === 'number' && claims.exp > Math.floor(Date.now() / 1000);
  } catch {
    return false;
  }
}

/* ------------------------------------------------------------------ */
/* Supabase (clé secrète, côté serveur uniquement)                     */
/* ------------------------------------------------------------------ */

function supabaseConfig() {
  const url = String(process.env.SUPABASE_URL || '').replace(/\/+$/, '');
  const key = String(process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || '');
  if (!url || !key) {
    throw httpError(503, 'REGISTRY_NOT_CONFIGURED', 'Le registre en ligne n’est pas configuré sur le serveur (SUPABASE_URL / SUPABASE_SECRET_KEY).');
  }
  return { url, key };
}

function keyHeaders(key) {
  return key.startsWith('sb_secret_') ? { apikey: key } : { apikey: key, Authorization: `Bearer ${key}` };
}

async function supabaseRequest(path, init = {}) {
  const { url, key } = supabaseConfig();
  let response;
  try {
    response = await fetch(`${url}/rest/v1/${path}`, {
      ...init,
      headers: { ...keyHeaders(key), 'Content-Type': 'application/json', ...(init.headers || {}) },
      signal: AbortSignal.timeout(12_000),
    });
  } catch {
    throw httpError(503, 'REGISTRY_UNAVAILABLE', 'Le registre des demandes est momentanément injoignable.');
  }
  if (!response.ok) {
    throw httpError(503, 'REGISTRY_ERROR', 'Le registre des demandes ne répond pas correctement.');
  }
  if (response.status === 204 || response.status === 205) return null;
  const text = await response.text();
  if (!text.trim()) return null;
  try { return JSON.parse(text); }
  catch { throw httpError(503, 'REGISTRY_INVALID_RESPONSE', 'Le registre des demandes a renvoyé une réponse illisible.'); }
}

/* ------------------------------------------------------------------ */
/* Traitement                                                          */
/* ------------------------------------------------------------------ */

function requestIp(req) {
  return String(req.headers['x-forwarded-for'] || req.headers['x-real-ip'] || 'unknown')
    .split(',')[0].trim().slice(0, 120);
}

function checkRateLimit(req) {
  const now = Date.now();
  const ip = requestIp(req);
  const current = recentRequests.get(ip);
  if (!current || now - current.startedAt >= RATE_WINDOW_MS) {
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
  if (!originIsAllowed(req)) throw httpError(403, 'ORIGIN_NOT_ALLOWED', 'Origine de la demande refusée.');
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
    const params = new URLSearchParams({ id: `eq.${existing.id}` });
    const rows = await supabaseRequest(`${TABLE}?${params.toString()}`, {
      method: 'PATCH',
      headers: { Prefer: 'return=representation' },
      body: JSON.stringify({
        title,
        price,
        kind,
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

export default async function handler(req, res) {
  try {
    if (req.method === 'POST') return await createRequest(req, res);

    if (!verifyAdminSession(req)) {
      throw httpError(401, 'ADMIN_AUTH_REQUIRED', 'Connectez-vous à l’administration principale puis réessayez.');
    }

    if (req.method === 'GET') return await listRequests(res);
    if (req.method === 'PATCH') return await updateStatus(req, res);

    res.setHeader('Allow', 'GET, POST, PATCH');
    return sendJson(res, 405, { error: 'METHOD_NOT_ALLOWED', message: 'Méthode non autorisée.' });
  } catch (error) {
    const status = Number(error?.status) || 500;
    return sendJson(res, status, {
      error: error?.code || 'PAYMENT_REQUESTS_FAILED',
      message: error?.message || 'Le registre des demandes est momentanément indisponible.',
    });
  }
}
