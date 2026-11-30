import { isCloudConfigured, SUPABASE_ANON_KEY, SUPABASE_URL } from './cloudConfig';
import { addResource, deleteResource, getResource, type ResourceItem } from './resourcesDB';

const STORAGE_BUCKET = 'msp-arts-oraux';
const CATALOG_TABLE = 'msp_oral_resources_catalog';
const CATALOG_CACHE_KEY = 'msp_oral_resources_cloud_catalog_v1';
const FORMAT = 'msp-oral-resources-cloud' as const;
const PUBLISHER_ID = 'master-soutien-pedagogique' as const;
const MAX_FILE_BYTES = 45_000_000;
const MAX_TOTAL_BYTES = 850 * 1024 * 1024;
const MAX_RESOURCES = 2000;
const CACHE_CATEGORY = 'arts-oraux' as const;
const CACHE_PREFIX = 'oral-cloud-';

export type PublishedOralKind = 'poesie' | 'chant' | 'comptine' | 'conte';
export type PublishedOralExtension = 'mp3' | 'mp4' | 'txt' | 'doc' | 'docx' | 'pdf';

export interface PublishedOralFile {
  path: string;
  fileName: string;
  mimeType: string;
  size: number;
}

export interface PublishedOralResource {
  id: string;
  snapshotId: string;
  title: string;
  kind: PublishedOralKind;
  level: string;
  language: string;
  theme: string;
  duration: string;
  objective: string;
  author: string;
  file: PublishedOralFile;
  createdAt: number;
  publishedAt: string;
}

export interface PublishedOralCatalog {
  format: typeof FORMAT;
  schemaVersion: 1;
  publisherId: typeof PUBLISHER_ID;
  version: string;
  publishedAt: string;
  resources: PublishedOralResource[];
}

export interface OralPublishDraft {
  title: string;
  kind: PublishedOralKind;
  level: string;
  language: string;
  theme: string;
  duration: string;
  objective: string;
  author: string;
}

interface CatalogRow {
  version: string;
  manifest: PublishedOralCatalog;
}

const MIME_BY_EXTENSION: Record<PublishedOralExtension, string> = {
  mp3: 'audio/mpeg',
  mp4: 'video/mp4',
  txt: 'text/plain',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  pdf: 'application/pdf',
};

export const ORAL_CLOUD_LIMITS = Object.freeze({
  fileBytes: MAX_FILE_BYTES,
  totalBytes: MAX_TOTAL_BYTES,
  resources: MAX_RESOURCES,
});

function safeMessage(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}

function extensionFromName(fileName: string): PublishedOralExtension | null {
  const ext = fileName.split('.').pop()?.toLowerCase() || '';
  return Object.prototype.hasOwnProperty.call(MIME_BY_EXTENSION, ext) ? ext as PublishedOralExtension : null;
}

export function validatePublishedOralFile(file: Pick<File, 'name' | 'size'>): string | null {
  const extension = extensionFromName(file.name);
  if (!extension) return 'Formats acceptés : MP3, MP4, TXT, DOC, DOCX et PDF.';
  if (!Number.isSafeInteger(file.size) || file.size <= 0) return 'Le fichier est vide ou illisible.';
  if (file.size > MAX_FILE_BYTES) return 'Le fichier dépasse la limite de 45 Mo.';
  return null;
}

function validPath(path: unknown, snapshotId: string, resourceId: string, fileName: string): path is string {
  const extension = extensionFromName(fileName);
  return typeof path === 'string' && path.length <= 300
    && Boolean(extension)
    && path === `${snapshotId}/${resourceId}/resource.${extension}`;
}

function validResource(value: unknown): value is PublishedOralResource {
  if (!value || typeof value !== 'object') return false;
  const resource = value as Partial<PublishedOralResource>;
  const file = resource.file as Partial<PublishedOralFile> | undefined;
  const extension = typeof file?.fileName === 'string' ? extensionFromName(file.fileName) : null;
  return typeof resource.id === 'string' && /^oral-[A-Za-z0-9_-]{1,120}$/.test(resource.id)
    && typeof resource.snapshotId === 'string' && /^[A-Za-z0-9_-]{8,80}$/.test(resource.snapshotId)
    && typeof resource.title === 'string' && resource.title.trim().length > 0 && resource.title.length <= 180
    && ['poesie', 'chant', 'comptine', 'conte'].includes(resource.kind || '')
    && typeof resource.level === 'string' && resource.level.length <= 80
    && typeof resource.language === 'string' && resource.language.trim().length > 0 && resource.language.length <= 50
    && typeof resource.theme === 'string' && resource.theme.length <= 100
    && typeof resource.duration === 'string' && resource.duration.length <= 30
    && typeof resource.objective === 'string' && resource.objective.length <= 300
    && typeof resource.author === 'string' && resource.author.trim().length > 0 && resource.author.length <= 120
    && Boolean(file && extension && validPath(file!.path!, resource.snapshotId!, resource.id!, file!.fileName!))
    && file!.mimeType === MIME_BY_EXTENSION[extension!]
    && Number.isSafeInteger(file!.size) && file!.size! > 0 && file!.size! <= MAX_FILE_BYTES
    && Number.isSafeInteger(resource.createdAt) && resource.createdAt! > 0
    && typeof resource.publishedAt === 'string' && Number.isFinite(Date.parse(resource.publishedAt));
}

export function validatePublishedOralCatalog(value: unknown): PublishedOralCatalog {
  const catalog = value as Partial<PublishedOralCatalog> | null;
  if (!catalog || catalog.format !== FORMAT || catalog.schemaVersion !== 1
    || catalog.publisherId !== PUBLISHER_ID
    || typeof catalog.version !== 'string' || !/^[A-Za-z0-9_-]{8,80}$/.test(catalog.version)
    || typeof catalog.publishedAt !== 'string' || !Number.isFinite(Date.parse(catalog.publishedAt))
    || !Array.isArray(catalog.resources) || catalog.resources.length > MAX_RESOURCES) {
    throw new Error('Le catalogue des poésies, chants, contes et comptines n’est pas valide.');
  }
  const ids = new Set<string>();
  let totalBytes = 0;
  for (const resource of catalog.resources) {
    if (!validResource(resource) || ids.has(resource.id)) {
      throw new Error('Une ressource publiée est incomplète ou contient un identifiant en double.');
    }
    ids.add(resource.id);
    totalBytes += resource.file.size;
  }
  if (totalBytes > MAX_TOTAL_BYTES) throw new Error('Le catalogue des ressources orales dépasse sa taille autorisée.');
  return catalog as PublishedOralCatalog;
}

function emptyCatalog(): PublishedOralCatalog {
  return {
    format: FORMAT,
    schemaVersion: 1,
    publisherId: PUBLISHER_ID,
    version: 'empty000',
    publishedAt: new Date(0).toISOString(),
    resources: [],
  };
}

export function loadCachedPublishedOralCatalog(): PublishedOralCatalog {
  try {
    const raw = globalThis.localStorage?.getItem(CATALOG_CACHE_KEY);
    if (!raw) return emptyCatalog();
    return validatePublishedOralCatalog(JSON.parse(raw));
  } catch {
    return emptyCatalog();
  }
}

function localCacheId(id: string): string {
  return `${CACHE_PREFIX}${id}`;
}

async function removeObsoleteLocalFiles(previous: PublishedOralCatalog, next: PublishedOralCatalog): Promise<void> {
  const currentById = new Map(next.resources.map((resource) => [resource.id, resource.file.path]));
  await Promise.all(previous.resources.map(async (resource) => {
    if (currentById.get(resource.id) === resource.file.path) return;
    try { await deleteResource(localCacheId(resource.id)); }
    catch { /* une ancienne copie locale ne bloque jamais le catalogue public */ }
  }));
}

function publicCatalogUrl(): string {
  const base = SUPABASE_URL.replace(/\/+$/, '');
  const query = new URLSearchParams({ select: 'version,manifest,updated_at', catalog_id: 'eq.current', limit: '1' });
  return `${base}/rest/v1/${CATALOG_TABLE}?${query.toString()}`;
}

/** Télécharge et met en cache uniquement le catalogue public de cette rubrique. */
export async function syncPublishedOralCatalog(): Promise<PublishedOralCatalog> {
  if (!isCloudConfigured()) throw new Error('Le catalogue public n’est pas configuré dans cette version de l’application.');
  let response: Response;
  try {
    response = await fetch(publicCatalogUrl(), {
      method: 'GET',
      headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${SUPABASE_ANON_KEY}`, Accept: 'application/json' },
      cache: 'no-store',
      credentials: 'omit',
    });
  } catch {
    throw new Error('Catalogue inaccessible. Vérifiez la connexion Internet; les ressources déjà synchronisées restent disponibles.');
  }
  if (!response.ok) {
    await response.body?.cancel().catch(() => {});
    throw new Error(response.status === 404
      ? 'Le catalogue cloud des ressources orales n’est pas encore configuré. L’administrateur doit appliquer la migration Supabase.'
      : 'Impossible de lire le catalogue public. Vérifiez les règles de lecture Supabase.');
  }
  let rows: unknown;
  try { rows = await response.json(); }
  catch { throw new Error('Le catalogue public a renvoyé une réponse illisible.'); }
  if (!Array.isArray(rows) || rows.length === 0) {
    const empty = emptyCatalog();
    try { globalThis.localStorage?.setItem(CATALOG_CACHE_KEY, JSON.stringify(empty)); } catch { /* cache facultatif */ }
    return empty;
  }
  const row = rows[0] as Partial<CatalogRow> | null;
  const catalog = validatePublishedOralCatalog(row?.manifest);
  if (row?.version !== catalog.version) throw new Error('La version du catalogue public ne correspond pas à son manifeste.');

  const previous = loadCachedPublishedOralCatalog();
  try { globalThis.localStorage?.setItem(CATALOG_CACHE_KEY, JSON.stringify(catalog)); }
  catch { /* les ressources restent consultables tant que l’appareil est en ligne */ }
  await removeObsoleteLocalFiles(previous, catalog);
  return catalog;
}

export function publicOralResourceUrl(resource: PublishedOralResource): string {
  const encodedPath = resource.file.path.split('/').map((part) => encodeURIComponent(part)).join('/');
  return `${SUPABASE_URL.replace(/\/+$/, '')}/storage/v1/object/public/${STORAGE_BUCKET}/${encodedPath}`;
}

export async function getCachedPublishedOralFile(resource: PublishedOralResource): Promise<ResourceItem | null> {
  try {
    const cached = await getResource(localCacheId(resource.id));
    return cached?.blob && cached.description === resource.file.path ? cached : null;
  } catch {
    return null;
  }
}

/** Télécharge un fichier publié et le conserve dans IndexedDB pour le consulter hors ligne. */
export async function downloadPublishedOralFile(resource: PublishedOralResource): Promise<ResourceItem> {
  let response: Response;
  try {
    response = await fetch(publicOralResourceUrl(resource), { cache: 'force-cache', credentials: 'omit' });
  } catch {
    throw new Error('Téléchargement impossible hors connexion. Connectez-vous puis réessayez.');
  }
  if (!response.ok) {
    await response.body?.cancel().catch(() => {});
    throw new Error(`Le fichier publié est inaccessible (${response.status}).`);
  }
  const blob = await response.blob();
  if (blob.size !== resource.file.size || blob.size <= 0 || blob.size > MAX_FILE_BYTES) {
    throw new Error('Le fichier reçu ne correspond pas à la taille annoncée par le catalogue.');
  }
  const item: ResourceItem = {
    id: localCacheId(resource.id),
    category: CACHE_CATEGORY,
    kind: 'file',
    title: resource.title,
    description: resource.file.path,
    fileName: resource.file.fileName,
    mimeType: resource.file.mimeType,
    size: blob.size,
    blob,
    createdAt: Date.now(),
  };
  try { await addResource(item); }
  catch {
    throw new Error('Le téléchargement a réussi, mais le navigateur manque d’espace pour la copie hors ligne.');
  }
  return item;
}

export async function deleteCachedPublishedOralFile(resource: PublishedOralResource): Promise<void> {
  try { await deleteResource(localCacheId(resource.id)); }
  catch { throw new Error('Impossible de retirer la copie hors ligne de cet appareil.'); }
}

async function publisherRequest<T>(body: Record<string, unknown>): Promise<T> {
  let response: Response;
  try {
    response = await fetch('/api/ai/oral-resources', {
      method: 'POST',
      credentials: 'same-origin',
      cache: 'no-store',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  } catch {
    throw new Error('Publication indisponible. Utilisez le déploiement Vercel avec son API; un site ZIP statique ne peut pas publier.');
  }
  let result: any = {};
  try { result = await response.json(); } catch { /* réponse non JSON */ }
  if (!response.ok) {
    const message = response.status === 404 || response.status === 405
      ? 'La publication exige le déploiement Vercel avec l’API serveur; le ZIP statique ne peut pas publier.'
      : result?.message || `La publication cloud a répondu ${response.status}.`;
    const error = new Error(message) as Error & { status?: number; code?: string };
    error.status = response.status;
    error.code = result?.error || 'ORAL_PUBLISH_ERROR';
    throw error;
  }
  return result as T;
}

function createId(prefix: string): string {
  let id = '';
  try { id = globalThis.crypto?.randomUUID?.().replace(/-/g, '') || ''; } catch { /* fallback */ }
  if (!id) id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 14)}`;
  return `${prefix}${id}`;
}

/** Publie un seul fichier dans le catalogue oral, sans synchroniser les autres données de l’app. */
export async function publishOralResourceToCloud(
  draft: OralPublishDraft,
  file: File,
  onProgress?: (message: string) => void,
): Promise<PublishedOralResource> {
  const validation = validatePublishedOralFile(file);
  if (validation) throw new Error(validation);
  if (!isCloudConfigured()) throw new Error('Le stockage Supabase n’est pas configuré dans cette version.');
  const extension = extensionFromName(file.name)!;
  const id = createId('oral-');
  const snapshotId = createId('upload_');
  const path = `${snapshotId}/${id}/resource.${extension}`;
  const fileName = file.name.split(/[\\/]/).pop()!.replace(/[\u0000-\u001f]/g, '_').slice(0, 240);
  const mimeType = MIME_BY_EXTENSION[extension];
  const timestamp = Date.now();
  const resource: PublishedOralResource = {
    id,
    snapshotId,
    title: draft.title.trim(),
    kind: draft.kind,
    level: draft.level.trim(),
    language: draft.language.trim() || 'Français',
    theme: draft.theme.trim(),
    duration: draft.duration.trim(),
    objective: draft.objective.trim(),
    author: draft.author.trim(),
    file: { path, fileName, mimeType, size: file.size },
    createdAt: timestamp,
    publishedAt: new Date(timestamp).toISOString(),
  };
  if (!resource.title || !resource.author) throw new Error('Le titre et le nom de l’auteur sont obligatoires.');
  if (resource.title.length > 180 || resource.level.length > 80 || resource.language.length > 50
    || resource.theme.length > 100 || resource.duration.length > 30 || resource.objective.length > 300
    || resource.author.length > 120) throw new Error('Un champ du formulaire dépasse la longueur autorisée.');

  let uploaded = false;
  let catalogueCommitted = false;
  try {
    onProgress?.('Préparation du dépôt sécurisé…');
    const signed = await publisherRequest<{ uploadUrl: string; token: string }>({
      action: 'sign-upload', snapshotId, resourceId: id, path, fileName, mimeType, size: file.size,
    });
    onProgress?.(`Envoi du fichier (${Math.ceil(file.size / (1024 * 1024))} Mo)…`);
    let uploadResponse: Response;
    try {
      uploadResponse = await fetch(signed.uploadUrl, {
        method: 'PUT',
        headers: { 'Content-Type': mimeType },
        body: file,
      });
    } catch {
      throw new Error('L’envoi du fichier a été interrompu. Vérifiez votre connexion puis réessayez.');
    }
    if (!uploadResponse.ok) {
      await uploadResponse.body?.cancel().catch(() => {});
      throw new Error(`Supabase a refusé le fichier (${uploadResponse.status}). Vérifiez la migration et réessayez.`);
    }
    await uploadResponse.body?.cancel().catch(() => {});
    uploaded = true;
    onProgress?.('Publication dans le catalogue…');
    await publisherRequest({ action: 'publish', resource });
    catalogueCommitted = true;
    onProgress?.('Ressource publiée pour les utilisateurs.');
    return resource;
  } catch (error) {
    if (uploaded && !catalogueCommitted) {
      try { await publisherRequest({ action: 'discard', snapshotId, resourceId: id, fileName, path }); }
      catch { /* l’objet non référencé pourra être nettoyé plus tard */ }
    }
    throw new Error(safeMessage(error, 'Impossible de publier cette ressource.'));
  }
}

export async function removeOralResourceFromCloud(resource: PublishedOralResource): Promise<void> {
  await publisherRequest({ action: 'delete', id: resource.id });
  const current = loadCachedPublishedOralCatalog();
  const resources = current.resources.filter((item) => item.id !== resource.id);
  const next = validatePublishedOralCatalog({
    ...current,
    version: createId('v'),
    publishedAt: new Date().toISOString(),
    resources,
  });
  try { globalThis.localStorage?.setItem(CATALOG_CACHE_KEY, JSON.stringify(next)); }
  catch { /* le catalogue sera relu au prochain accès */ }
  await removeObsoleteLocalFiles(current, next);
}
