import { randomUUID } from 'node:crypto';
import {
  getSupabaseConfig, httpError, readJsonBody, requireSameOrigin,
  sendJson, sessionForRequest, supabaseKeyHeaders, supabaseRequest,
} from './aiGateway.js';

const TABLE = 'msp_oral_resources_catalog';
const BUCKET = 'msp-arts-oraux';
const FORMAT = 'msp-oral-resources-cloud';
const PUBLISHER_ID = 'master-soutien-pedagogique';
const MAX_FILE_BYTES = 45_000_000;
const MAX_TOTAL_BYTES = 850 * 1024 * 1024;
const MAX_RESOURCES = 2000;
const RESOURCE_ID_RE = /^oral-[A-Za-z0-9_-]{1,120}$/;
const SNAPSHOT_ID_RE = /^[A-Za-z0-9_-]{8,80}$/;

const FILE_TYPES = Object.freeze({
  mp3: 'audio/mpeg',
  mp4: 'video/mp4',
  txt: 'text/plain',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  pdf: 'application/pdf',
});

function validSnapshotId(value) {
  return typeof value === 'string' && SNAPSHOT_ID_RE.test(value);
}

function validFileName(value) {
  return typeof value === 'string' && value.length > 0 && value.length <= 240
    && !/[\\/\u0000-\u001f]/.test(value) && value !== '.' && value !== '..';
}

function mimeForFileName(fileName) {
  if (!validFileName(fileName)) return '';
  const extension = fileName.split('.').pop()?.toLowerCase() || '';
  return FILE_TYPES[extension] || '';
}

function safeStoragePath(path) {
  return path.split('/').map((part) => encodeURIComponent(part)).join('/');
}

function validResourcePath(path, snapshotId, resourceId, fileName) {
  const extension = validFileName(fileName) ? fileName.split('.').pop()?.toLowerCase() : '';
  return typeof path === 'string'
    && path.length <= 300
    && path === `${snapshotId}/${resourceId}/resource.${extension}`
    && validSnapshotId(snapshotId)
    && RESOURCE_ID_RE.test(resourceId)
    && Boolean(FILE_TYPES[extension]);
}

function validateResource(value) {
  const resource = value && typeof value === 'object' ? value : null;
  const file = resource?.file && typeof resource.file === 'object' ? resource.file : null;
  if (!resource || !RESOURCE_ID_RE.test(String(resource.id || ''))
    || typeof resource.title !== 'string' || !resource.title.trim() || resource.title.length > 180
    || !['poesie', 'chant', 'comptine', 'conte'].includes(resource.kind)
    || typeof resource.level !== 'string' || resource.level.length > 80
    || typeof resource.language !== 'string' || !resource.language.trim() || resource.language.length > 50
    || typeof resource.theme !== 'string' || resource.theme.length > 100
    || typeof resource.duration !== 'string' || resource.duration.length > 30
    || typeof resource.objective !== 'string' || resource.objective.length > 300
    || typeof resource.author !== 'string' || !resource.author.trim() || resource.author.length > 120
    || !file || !validFileName(file.fileName)
    || !Number.isSafeInteger(file.size) || file.size < 1 || file.size > MAX_FILE_BYTES) {
    throw httpError(400, 'ORAL_RESOURCE_INVALID', 'Les informations de cette ressource orale sont incomplètes ou invalides.');
  }
  const expectedMime = mimeForFileName(file.fileName);
  if (!expectedMime || file.mimeType !== expectedMime
    || !validResourcePath(file.path, String(resource.snapshotId || ''), resource.id, file.fileName)) {
    throw httpError(400, 'ORAL_RESOURCE_FILE_INVALID', 'Le fichier doit être un MP3, MP4, TXT, DOC, DOCX ou PDF valide.');
  }
  if (resource.snapshotId !== file.path.split('/')[0]) {
    throw httpError(400, 'ORAL_RESOURCE_FILE_INVALID', 'Le chemin du fichier n’appartient pas à cette publication.');
  }
  return {
    id: resource.id,
    snapshotId: resource.snapshotId,
    title: resource.title.trim(),
    kind: resource.kind,
    level: resource.level.trim(),
    language: resource.language.trim(),
    theme: resource.theme.trim(),
    duration: resource.duration.trim(),
    objective: resource.objective.trim(),
    author: resource.author.trim(),
    file: {
      path: file.path,
      fileName: file.fileName,
      mimeType: file.mimeType,
      size: file.size,
    },
    createdAt: Number.isSafeInteger(resource.createdAt) && resource.createdAt > 0 ? resource.createdAt : Date.now(),
    publishedAt: new Date().toISOString(),
  };
}

function validateManifest(value) {
  const manifest = value && typeof value === 'object' ? value : null;
  if (!manifest || manifest.format !== FORMAT || manifest.schemaVersion !== 1
    || manifest.publisherId !== PUBLISHER_ID || typeof manifest.version !== 'string'
    || !/^[A-Za-z0-9_-]{8,80}$/.test(manifest.version)
    || typeof manifest.publishedAt !== 'string' || !Number.isFinite(Date.parse(manifest.publishedAt))
    || !Array.isArray(manifest.resources) || manifest.resources.length > MAX_RESOURCES) {
    throw httpError(400, 'ORAL_CATALOG_INVALID', 'Le catalogue des ressources orales est invalide.');
  }
  const ids = new Set();
  let totalBytes = 0;
  for (const item of manifest.resources) {
    const normalized = validateResource(item);
    if (ids.has(normalized.id)) throw httpError(400, 'ORAL_CATALOG_INVALID', 'Le catalogue contient un doublon.');
    ids.add(normalized.id);
    totalBytes += normalized.file.size;
  }
  if (totalBytes > MAX_TOTAL_BYTES) {
    throw httpError(413, 'ORAL_CATALOG_TOO_LARGE', 'Le catalogue dépasse la limite logicielle de 850 MiB. Retirez des fichiers avant de publier.');
  }
  return manifest;
}

async function readCurrentCatalog() {
  const query = new URLSearchParams({ select: 'version,manifest', catalog_id: 'eq.current', limit: '1' });
  const rows = await supabaseRequest(`${TABLE}?${query.toString()}`);
  if (!Array.isArray(rows) || rows.length === 0) return null;
  const row = rows[0];
  const manifest = validateManifest(row.manifest);
  if (row.version !== manifest.version) {
    throw httpError(503, 'ORAL_CATALOG_VERSION_MISMATCH', 'La version du catalogue cloud est incohérente.');
  }
  return manifest;
}

async function storeCatalog(resources, expectedVersion) {
  const version = randomUUID().replace(/-/g, '');
  const manifest = validateManifest({
    format: FORMAT,
    schemaVersion: 1,
    publisherId: PUBLISHER_ID,
    version,
    publishedAt: new Date().toISOString(),
    resources,
  });
  // Optimistic compare-and-swap: simultaneous administrators merge against
  // the latest version instead of silently overwriting one another.
  const query = new URLSearchParams({ catalog_id: 'eq.current', version: `eq.${expectedVersion}` });
  const updated = await supabaseRequest(`${TABLE}?${query.toString()}`, {
    method: 'PATCH',
    headers: { Prefer: 'return=representation' },
    body: JSON.stringify({ version, manifest }),
  });
  return Array.isArray(updated) && updated.length === 1 ? manifest : null;
}

async function oralStorageRequest(path, init = {}) {
  const { url, key } = getSupabaseConfig();
  let response;
  try {
    response = await fetch(`${url}/storage/v1/${path}`, {
      ...init,
      headers: {
        ...supabaseKeyHeaders(key),
        'Content-Type': 'application/json',
        ...(init.headers || {}),
      },
      signal: AbortSignal.timeout(20_000),
    });
  } catch {
    throw httpError(503, 'ORAL_STORAGE_UNAVAILABLE', 'Le stockage cloud des ressources orales est momentanément injoignable.');
  }
  if (!response.ok) {
    await response.body?.cancel().catch(() => {});
    throw httpError(503, 'ORAL_STORAGE_ERROR', 'Le stockage cloud a refusé cette demande. Vérifiez la migration et le bucket Supabase.');
  }
  if (response.status === 204) return null;
  try { return await response.json(); }
  catch { return {}; }
}

async function deleteObjects(paths) {
  const safePaths = [...new Set(paths)].filter((path) => typeof path === 'string' && path.length <= 300);
  if (!safePaths.length) return;
  await oralStorageRequest(`object/${BUCKET}`, {
    method: 'DELETE',
    body: JSON.stringify({ prefixes: safePaths }),
  });
}

async function signUpload(body) {
  const snapshotId = String(body.snapshotId || '');
  const resourceId = String(body.resourceId || '');
  const fileName = String(body.fileName || '');
  const path = String(body.path || '');
  const mimeType = String(body.mimeType || '').toLowerCase();
  const size = Number(body.size);
  if (!validSnapshotId(snapshotId) || !RESOURCE_ID_RE.test(resourceId)
    || !validFileName(fileName) || !validResourcePath(path, snapshotId, resourceId, fileName)
    || mimeForFileName(fileName) !== mimeType || !Number.isSafeInteger(size)
    || size < 1 || size > MAX_FILE_BYTES) {
    throw httpError(400, 'ORAL_UPLOAD_INVALID', 'Le fichier à publier doit être un MP3, MP4, TXT, DOC, DOCX ou PDF de 45 Mo maximum.');
  }
  const encodedPath = safeStoragePath(path);
  const signed = await oralStorageRequest(`object/upload/sign/${BUCKET}/${encodedPath}`, {
    method: 'POST',
    headers: { 'x-upsert': 'false' },
  });
  let token = typeof signed?.token === 'string' ? signed.token : '';
  if (!token && typeof signed?.url === 'string') {
    try { token = new URL(signed.url, 'https://storage.invalid').searchParams.get('token') || ''; }
    catch { /* token absent */ }
  }
  if (!token) throw httpError(503, 'ORAL_SIGN_FAILED', 'Supabase n’a pas créé de lien de dépôt temporaire.');
  const { url } = getSupabaseConfig();
  const uploadUrl = `${url}/storage/v1/object/upload/sign/${BUCKET}/${encodedPath}?token=${encodeURIComponent(token)}`;
  return { uploadUrl, token, expiresInSeconds: 7200 };
}

async function publishResource(value) {
  const resource = validateResource(value);
  let oldPath = '';
  let committed = null;
  for (let attempt = 0; attempt < 5 && !committed; attempt++) {
    const current = await readCurrentCatalog();
    if (!current) throw httpError(503, 'ORAL_CATALOG_NOT_INITIALIZED', 'Le catalogue oral Supabase n’est pas initialisé; appliquez sa migration.');
    const previous = current.resources;
    const existing = previous.find((item) => item.id === resource.id);
    if (existing) {
      resource.createdAt = existing.createdAt;
      oldPath = existing.file.path;
    }
    const merged = [...previous.filter((item) => item.id !== resource.id), resource]
      .sort((a, b) => a.title.localeCompare(b.title, 'fr'));
    if (merged.length > MAX_RESOURCES) throw httpError(413, 'ORAL_CATALOG_FULL', 'Le catalogue est limité à 2 000 ressources.');
    committed = await storeCatalog(merged, current.version);
  }
  if (!committed) throw httpError(409, 'ORAL_CATALOG_CONFLICT', 'Un autre administrateur vient de modifier le catalogue. Réessayez la publication.');
  if (oldPath && oldPath !== resource.file.path) {
    try { await deleteObjects([oldPath]); }
    catch { /* la nouvelle publication est déjà visible; l’ancien objet pourra être nettoyé plus tard */ }
  }
  return { published: true, version: committed.version, resources: committed.resources.length };
}

async function removeResource(resourceId) {
  if (!RESOURCE_ID_RE.test(resourceId)) throw httpError(400, 'ORAL_RESOURCE_ID_INVALID', 'Identifiant de ressource invalide.');
  let removedPath = '';
  let committed = null;
  let current = null;
  for (let attempt = 0; attempt < 5 && !committed; attempt++) {
    current = await readCurrentCatalog();
    if (!current) throw httpError(503, 'ORAL_CATALOG_NOT_INITIALIZED', 'Le catalogue oral Supabase n’est pas initialisé; appliquez sa migration.');
    const existing = current.resources.find((item) => item.id === resourceId);
    if (!existing) return { removed: false, version: current.version, resources: current.resources.length };
    removedPath = existing.file.path;
    committed = await storeCatalog(current.resources.filter((item) => item.id !== resourceId), current.version);
  }
  if (!committed) throw httpError(409, 'ORAL_CATALOG_CONFLICT', 'Un autre administrateur vient de modifier le catalogue. Réessayez le retrait.');
  try { await deleteObjects([removedPath]); }
  catch { /* la ressource a été retirée du catalogue public; nettoyage de stockage facultatif */ }
  return { removed: true, version: committed.version, resources: committed.resources.length };
}

async function discardUpload(body) {
  const snapshotId = String(body.snapshotId || '');
  const resourceId = String(body.resourceId || '');
  const fileName = String(body.fileName || '');
  const path = String(body.path || '');
  if (!validSnapshotId(snapshotId) || !RESOURCE_ID_RE.test(resourceId)
    || !validFileName(fileName) || !validResourcePath(path, snapshotId, resourceId, fileName)) {
    throw httpError(400, 'ORAL_DISCARD_INVALID', 'Le nettoyage du fichier temporaire est invalide.');
  }
  const current = await readCurrentCatalog();
  if (current?.resources.some((item) => item.file.path === path)) {
    return { discarded: false, published: true };
  }
  await deleteObjects([path]);
  return { discarded: true };
}

/** API privée d’administration pour la publication de poésie, chants, contes et comptines. */
export async function handleOralResourceCloud(req, res) {
  try {
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'POST');
      return sendJson(res, 405, { error: 'METHOD_NOT_ALLOWED', message: 'Méthode non autorisée.' });
    }
    requireSameOrigin(req);
    const session = await sessionForRequest(req);
    if (!session) throw httpError(401, 'AI_LOGIN_REQUIRED', 'Connectez-vous avec un code administrateur IA pour publier les ressources orales.');
    if (!['principal', 'team'].includes(session.role)) {
      throw httpError(403, 'ORAL_ADMIN_REQUIRED', 'La publication est réservée à l’administrateur principal ou à l’équipe habilitée.');
    }
    const body = await readJsonBody(req, 64_000);
    const action = String(body?.action || '');
    if (action === 'sign-upload') return sendJson(res, 200, await signUpload(body));
    if (action === 'publish') return sendJson(res, 200, await publishResource(body.resource));
    if (action === 'delete') return sendJson(res, 200, await removeResource(String(body.id || '')));
    if (action === 'discard') return sendJson(res, 200, await discardUpload(body));
    throw httpError(400, 'ORAL_ACTION_INVALID', 'Action de publication inconnue.');
  } catch (error) {
    const status = Number(error?.status) || 500;
    return sendJson(res, status, {
      error: error?.code || 'ORAL_CLOUD_ERROR',
      message: error?.message || 'Impossible de publier la ressource orale.',
    });
  }
}

export const ORAL_RESOURCE_CLOUD_LIMITS = Object.freeze({ fileBytes: MAX_FILE_BYTES, totalBytes: MAX_TOTAL_BYTES, resources: MAX_RESOURCES });
