import {
  createHmac,
  createPrivateKey,
  createPublicKey,
  randomBytes,
  sign,
  timingSafeEqual,
  verify,
} from 'node:crypto';
import {
  httpError,
  readJsonBody,
  requireSameOrigin,
  sendJson,
  supabaseRequest,
} from './aiGateway.js';

const ADMIN_COOKIE = 'msp_admin_owner_session';
const ADMIN_SESSION_TTL_SECONDS = 8 * 60 * 60;
const SESSION_SECRET_MIN_BYTES = 32;
const MAX_BODY_BYTES = 16_000;
const LICENSE_VERSION = 'MSP1';
const LICENSE_TERM_SECONDS = 365 * 24 * 60 * 60;
const ALLOWED_PLANS = new Set(['essentiel', 'complet', 'pro', 'ecole-primaire', 'ecole-complete']);
const loginAttempts = new Map();
const MAX_LOGIN_FAILURES = 8;
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LEGACY_CODE_PEPPER_MIN_BYTES = 32;
const MAX_LEGACY_VERIFY_FAILURES = 8;
const LEGACY_VERIFY_WINDOW_MS = 15 * 60 * 1000;
const legacyVerificationAttempts = new Map();

function normalizeName(value) {
  return String(value || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ');
}

function normalizeLegacyLicenseCode(value) {
  return String(value || '').trim().replace(/[\s-]/g, '');
}

function isSixDigitLegacyLicenseCode(value) {
  return /^\d{6}$/.test(normalizeLegacyLicenseCode(value));
}

function getLegacyLicensePepper() {
  const pepper = String(process.env.MSP_LEGACY_LICENSE_PEPPER || '');
  if (Buffer.byteLength(pepper, 'utf8') < LEGACY_CODE_PEPPER_MIN_BYTES) {
    throw httpError(503, 'LEGACY_LICENSE_NOT_CONFIGURED', 'La validation des anciens codes n’est pas encore configurée sur le serveur.');
  }
  return pepper;
}

function hashLegacyLicenseCode(value) {
  const code = normalizeLegacyLicenseCode(value);
  if (!/^\d{6}$/.test(code)) {
    throw httpError(400, 'LEGACY_LICENSE_CODE_INVALID', 'Le code historique doit comporter six chiffres.');
  }
  return createHmac('sha256', getLegacyLicensePepper())
    .update('MSP-LEGACY-LICENSE-V1\0', 'utf8')
    .update(code, 'utf8')
    .digest('hex');
}

function safeEqual(left, right) {
  const a = Buffer.isBuffer(left) ? left : Buffer.from(String(left));
  const b = Buffer.isBuffer(right) ? right : Buffer.from(String(right));
  return a.length === b.length && timingSafeEqual(a, b);
}

function getSessionSecret() {
  const secret = String(process.env.MSP_ADMIN_SESSION_SECRET || '');
  if (Buffer.byteLength(secret, 'utf8') < SESSION_SECRET_MIN_BYTES) {
    throw httpError(503, 'ADMIN_AUTH_NOT_CONFIGURED', 'La session sécurisée de l’administration n’est pas configurée sur le serveur.');
  }
  return secret;
}

function getAdminPassword() {
  const password = String(process.env.MSP_ADMIN_PASSWORD || '');
  if (Buffer.byteLength(password, 'utf8') < 16) {
    throw httpError(503, 'ADMIN_AUTH_NOT_CONFIGURED', 'Le mot de passe principal sécurisé n’est pas configuré sur le serveur.');
  }
  return password;
}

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

function cookieHeader(value, maxAge) {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  return `${ADMIN_COOKIE}=${encodeURIComponent(value)}; Path=/api/admin; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${secure}`;
}

function encodeJson(value) {
  return Buffer.from(JSON.stringify(value), 'utf8').toString('base64url');
}

function signAdminSession() {
  const now = Math.floor(Date.now() / 1000);
  const payload = encodeJson({ sub: 'owner', iat: now, exp: now + ADMIN_SESSION_TTL_SECONDS });
  const signature = createHmac('sha256', getSessionSecret()).update(payload).digest('base64url');
  return `${payload}.${signature}`;
}

function verifyAdminSession(token) {
  if (!token || token.length > 2048) return false;
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const [payloadPart, signature] = parts;
  const expected = createHmac('sha256', getSessionSecret()).update(payloadPart).digest('base64url');
  if (!safeEqual(signature, expected)) return false;
  let payload;
  try { payload = JSON.parse(Buffer.from(payloadPart, 'base64url').toString('utf8')); }
  catch { return false; }
  return payload?.sub === 'owner'
    && Number.isFinite(payload.iat)
    && Number.isFinite(payload.exp)
    && payload.exp > Math.floor(Date.now() / 1000)
    && payload.exp - payload.iat <= ADMIN_SESSION_TTL_SECONDS;
}

export function requireAdminSession(req) {
  if (!verifyAdminSession(parseCookie(req, ADMIN_COOKIE))) {
    throw httpError(401, 'ADMIN_AUTH_REQUIRED', 'Connectez-vous à l’administration principale puis réessayez.');
  }
}

function requestIp(req) {
  return String(req.headers['x-forwarded-for'] || req.headers['x-real-ip'] || 'unknown')
    .split(',')[0].trim().slice(0, 120);
}

function checkLoginRateLimit(req) {
  const now = Date.now();
  const ip = requestIp(req);
  const current = loginAttempts.get(ip);
  if (!current || now - current.startedAt >= LOGIN_WINDOW_MS) {
    loginAttempts.set(ip, { startedAt: now, failures: 0 });
    return;
  }
  if (current.failures >= MAX_LOGIN_FAILURES) {
    throw httpError(429, 'ADMIN_LOGIN_RATE_LIMIT', 'Trop de tentatives. Attendez quelques minutes avant de réessayer.');
  }
}

function recordLoginFailure(req) {
  const now = Date.now();
  const ip = requestIp(req);
  const current = loginAttempts.get(ip);
  if (!current || now - current.startedAt >= LOGIN_WINDOW_MS) {
    loginAttempts.set(ip, { startedAt: now, failures: 1 });
  } else {
    current.failures += 1;
  }
  // Keep this best-effort in-memory guard bounded in a warm serverless instance.
  if (loginAttempts.size > 2000) {
    for (const [key, value] of loginAttempts) {
      if (now - value.startedAt >= LOGIN_WINDOW_MS) loginAttempts.delete(key);
    }
  }
}

function checkLegacyVerificationRateLimit(req) {
  const now = Date.now();
  const ip = requestIp(req);
  const current = legacyVerificationAttempts.get(ip);
  if (!current || now - current.startedAt >= LEGACY_VERIFY_WINDOW_MS) {
    legacyVerificationAttempts.set(ip, { startedAt: now, failures: 0 });
    return;
  }
  if (current.failures >= MAX_LEGACY_VERIFY_FAILURES) {
    throw httpError(429, 'LEGACY_LICENSE_RATE_LIMIT', 'Trop d’essais de code. Attendez quelques minutes avant de réessayer.');
  }
}

function recordLegacyVerificationFailure(req) {
  const now = Date.now();
  const ip = requestIp(req);
  const current = legacyVerificationAttempts.get(ip);
  if (!current || now - current.startedAt >= LEGACY_VERIFY_WINDOW_MS) {
    legacyVerificationAttempts.set(ip, { startedAt: now, failures: 1 });
  } else {
    current.failures += 1;
  }
  // Best effort only in a warm serverless instance; deployment still needs
  // platform-level rate limiting because serverless instances are ephemeral.
  if (legacyVerificationAttempts.size > 2000) {
    for (const [key, value] of legacyVerificationAttempts) {
      if (now - value.startedAt >= LEGACY_VERIFY_WINDOW_MS) legacyVerificationAttempts.delete(key);
    }
  }
}

function normalizePem(value) {
  return String(value || '').replace(/\\n/g, '\n').trim();
}

function getLicensePrivateKey() {
  const pem = normalizePem(process.env.MSP_LICENSE_PRIVATE_KEY);
  if (!pem) throw httpError(503, 'LICENSE_SERVER_NOT_CONFIGURED', 'La signature sécurisée des codes n’est pas configurée sur le serveur.');
  let key;
  try { key = createPrivateKey(pem); }
  catch { throw httpError(503, 'LICENSE_SERVER_NOT_CONFIGURED', 'La clé privée de signature est invalide.'); }
  if (key.asymmetricKeyType !== 'ed25519') {
    throw httpError(503, 'LICENSE_SERVER_NOT_CONFIGURED', 'La clé de signature doit être une clé Ed25519.');
  }
  const derivedPublic = createPublicKey(key).export({ format: 'der', type: 'spki' });
  const configuredPublic = String(process.env.MSP_LICENSE_PUBLIC_KEY || '').trim();
  if (configuredPublic) {
    let supplied;
    try { supplied = Buffer.from(configuredPublic, 'base64'); }
    catch { throw httpError(503, 'LICENSE_SERVER_NOT_CONFIGURED', 'La clé publique de vérification est invalide.'); }
    if (!safeEqual(derivedPublic, supplied)) {
      throw httpError(503, 'LICENSE_KEY_MISMATCH', 'Les clés publique et privée de licences ne correspondent pas.');
    }
  }
  return key;
}

function getLicensePublicKey() {
  const encoded = String(process.env.MSP_LICENSE_PUBLIC_KEY || '').trim();
  if (encoded) {
    try {
      const key = createPublicKey({ key: Buffer.from(encoded, 'base64'), format: 'der', type: 'spki' });
      if (key.asymmetricKeyType !== 'ed25519') throw new Error('wrong key type');
      return key;
    } catch {
      throw httpError(503, 'LICENSE_SERVER_NOT_CONFIGURED', 'La clé publique de vérification est invalide.');
    }
  }
  if (process.env.MSP_LICENSE_PRIVATE_KEY) return createPublicKey(getLicensePrivateKey());
  throw httpError(503, 'LICENSE_SERVER_NOT_CONFIGURED', 'La vérification des codes signés n’est pas configurée sur le serveur.');
}

const CONFIG_STATUS_VALUES = new Set(['configured', 'missing', 'invalid', 'mismatch', 'incomplete', 'optional', 'enabled', 'disabled', 'default']);

function statusItem(key, label, status, note = '') {
  return {
    key,
    label,
    status: CONFIG_STATUS_VALUES.has(status) ? status : 'invalid',
    ...(note ? { note } : {}),
  };
}

function envValue(key) {
  return String(process.env[key] || '');
}

function secretStatus(key, minBytes = 1) {
  const value = envValue(key);
  if (!value) return 'missing';
  if (!value.trim()) return 'invalid';
  return Buffer.byteLength(value, 'utf8') >= minBytes ? 'configured' : 'invalid';
}

function variableStatus(key, missingStatus = 'missing') {
  const value = envValue(key);
  if (!value) return missingStatus;
  return value.trim() ? 'configured' : 'invalid';
}

function numericSettingStatus(key, min, max) {
  const value = envValue(key).trim();
  if (!value) return 'default';
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= min && parsed <= max ? 'configured' : 'invalid';
}

function booleanFlagStatus(key) {
  const value = envValue(key).trim().toLowerCase();
  if (!value || value === 'false') return 'disabled';
  if (value === 'true') return 'enabled';
  return 'invalid';
}

function allowedOriginsStatus() {
  const value = envValue('MSP_AI_ALLOWED_ORIGINS').trim();
  if (!value) return 'default';
  const origins = value.split(',').map((item) => item.trim());
  if (origins.some((item) => {
    try {
      const parsed = new URL(item);
      return !['http:', 'https:'].includes(parsed.protocol) || parsed.origin !== item || Boolean(parsed.username || parsed.password);
    } catch { return true; }
  })) return 'invalid';
  return 'configured';
}

function parseEd25519PublicKey(encoded) {
  const value = String(encoded || '').trim();
  if (!value || !/^[A-Za-z0-9+/]+={0,2}$/.test(value)) return null;
  try {
    const key = createPublicKey({ key: Buffer.from(value, 'base64'), format: 'der', type: 'spki' });
    return key.asymmetricKeyType === 'ed25519' ? key : null;
  } catch {
    return null;
  }
}

function adminConfigurationStatus(clientPublicKey, clientLegacyImportEnabled) {
  const adminPassword = secretStatus('MSP_ADMIN_PASSWORD', 16);
  const adminSession = secretStatus('MSP_ADMIN_SESSION_SECRET', SESSION_SECRET_MIN_BYTES);

  let licensePrivateKey = null;
  let licensePrivateStatus = secretStatus('MSP_LICENSE_PRIVATE_KEY');
  if (licensePrivateStatus === 'configured') {
    try {
      licensePrivateKey = createPrivateKey(normalizePem(process.env.MSP_LICENSE_PRIVATE_KEY));
      if (licensePrivateKey.asymmetricKeyType !== 'ed25519') {
        licensePrivateKey = null;
        licensePrivateStatus = 'invalid';
      }
    } catch {
      licensePrivateKey = null;
      licensePrivateStatus = 'invalid';
    }
  }
  const derivedLicensePublic = licensePrivateKey
    ? createPublicKey(licensePrivateKey).export({ format: 'der', type: 'spki' })
    : null;

  const serverLicensePublicEncoded = envValue('MSP_LICENSE_PUBLIC_KEY').trim();
  const serverLicensePublicKey = parseEd25519PublicKey(serverLicensePublicEncoded);
  let serverLicensePublicStatus = !serverLicensePublicEncoded
    ? (licensePrivateStatus === 'configured' ? 'optional' : 'missing')
    : serverLicensePublicKey ? 'configured' : 'invalid';
  if (serverLicensePublicKey && derivedLicensePublic
    && !safeEqual(serverLicensePublicKey.export({ format: 'der', type: 'spki' }), derivedLicensePublic)) {
    serverLicensePublicStatus = 'mismatch';
  }

  const clientLicensePublicKey = parseEd25519PublicKey(clientPublicKey);
  let clientLicensePublicStatus = !String(clientPublicKey || '').trim()
    ? 'missing'
    : clientLicensePublicKey ? 'configured' : 'invalid';
  const expectedLicensePublic = derivedLicensePublic
    || serverLicensePublicKey?.export({ format: 'der', type: 'spki' })
    || null;
  if (clientLicensePublicKey && expectedLicensePublic
    && !safeEqual(clientLicensePublicKey.export({ format: 'der', type: 'spki' }), expectedLicensePublic)) {
    clientLicensePublicStatus = 'mismatch';
  }
  const licenseStatuses = [licensePrivateStatus, serverLicensePublicStatus, clientLicensePublicStatus];
  const licenseSignatureStatus = licenseStatuses.includes('mismatch')
    ? 'mismatch'
    : licenseStatuses.includes('invalid')
      ? 'invalid'
      : licensePrivateStatus === 'configured'
        && ['configured', 'optional'].includes(serverLicensePublicStatus)
        && clientLicensePublicStatus === 'configured'
          ? 'configured'
          : 'incomplete';

  const legacyPepperStatus = secretStatus('MSP_LEGACY_LICENSE_PEPPER', LEGACY_CODE_PEPPER_MIN_BYTES);
  const serverLegacyImportStatus = booleanFlagStatus('MSP_LEGACY_LICENSE_IMPORT_ENABLED');
  const serverLegacyImportEnabled = serverLegacyImportStatus === 'enabled';
  const clientImportFlag = clientLegacyImportEnabled === true;
  const legacyImportStatus = serverLegacyImportEnabled && clientImportFlag
    ? 'enabled'
    : serverLegacyImportStatus === 'invalid' ? 'invalid' : 'disabled';

  const supabaseUrlRaw = envValue('SUPABASE_URL');
  const supabaseUrl = supabaseUrlRaw.trim();
  let supabaseUrlStatus = !supabaseUrlRaw ? 'missing' : 'invalid';
  if (supabaseUrl) {
    try {
      const parsed = new URL(supabaseUrl);
      supabaseUrlStatus = ['https:', 'http:'].includes(parsed.protocol) && !parsed.username && !parsed.password
        ? 'configured'
        : 'invalid';
    } catch { supabaseUrlStatus = 'invalid'; }
  }
  const hasSupabaseSecret = Boolean(envValue('SUPABASE_SECRET_KEY'));
  const hasSupabaseServiceRole = Boolean(envValue('SUPABASE_SERVICE_ROLE_KEY'));
  const supabaseSecretStatus = variableStatus(
    'SUPABASE_SECRET_KEY',
    hasSupabaseServiceRole ? 'optional' : 'missing',
  );
  const supabaseServiceRoleStatus = variableStatus(
    'SUPABASE_SERVICE_ROLE_KEY',
    hasSupabaseSecret ? 'optional' : 'missing',
  );
  // getSupabaseConfig privilégie SUPABASE_SECRET_KEY : une valeur présente mais
  // invalide ne doit pas être masquée par une clé service_role de secours.
  const selectedSupabaseKeyStatus = hasSupabaseSecret ? supabaseSecretStatus : supabaseServiceRoleStatus;
  const supabaseAccessStatus = supabaseUrlStatus === 'invalid' || selectedSupabaseKeyStatus === 'invalid'
    ? 'invalid'
    : supabaseUrlStatus === 'configured' && selectedSupabaseKeyStatus === 'configured'
      ? 'configured'
      : 'missing';

  const aiSessionStatus = secretStatus('MSP_AI_SESSION_SECRET', 32);
  const providerDefinitions = [
    { id: 'openai', label: 'OpenAI / ChatGPT', apiKey: 'OPENAI_API_KEY', model: 'OPENAI_MODEL', models: 'OPENAI_MODELS' },
    { id: 'anthropic', label: 'Anthropic / Claude', apiKey: 'ANTHROPIC_API_KEY', model: 'ANTHROPIC_MODEL', models: 'ANTHROPIC_MODELS' },
    { id: 'perplexity', label: 'Perplexity', apiKey: 'PERPLEXITY_API_KEY', model: 'PERPLEXITY_MODEL', models: 'PERPLEXITY_MODELS' },
    { id: 'gemini', label: 'Google Gemini', apiKey: 'GEMINI_API_KEY', model: 'GEMINI_MODEL', models: 'GEMINI_MODELS' },
    { id: 'deepseek', label: 'DeepSeek', apiKey: 'DEEPSEEK_API_KEY', model: 'DEEPSEEK_MODEL', models: 'DEEPSEEK_MODELS' },
    { id: 'azure', label: 'Azure OpenAI', apiKey: 'AZURE_OPENAI_API_KEY', model: 'AZURE_OPENAI_DEPLOYMENT', models: 'AZURE_OPENAI_DEPLOYMENTS', endpoint: 'AZURE_OPENAI_ENDPOINT' },
  ];
  const aiProviderItems = providerDefinitions.flatMap((provider) => {
    const apiKeyRaw = envValue(provider.apiKey);
    const modelRaw = envValue(provider.model);
    const modelsRaw = envValue(provider.models);
    const endpointRaw = provider.endpoint ? envValue(provider.endpoint) : '';
    const anyInput = Boolean(apiKeyRaw || modelRaw || modelsRaw || endpointRaw);
    const missingStatus = anyInput ? 'missing' : 'optional';
    const apiKeyStatus = variableStatus(provider.apiKey, missingStatus);
    const modelStatus = variableStatus(provider.model, modelsRaw ? 'optional' : missingStatus);
    const modelsStatus = variableStatus(provider.models, modelRaw ? 'optional' : missingStatus);
    const effectiveModelRaw = modelsRaw || modelRaw;
    const effectiveModelStatus = !effectiveModelRaw
      ? missingStatus
      : effectiveModelRaw.split(',').some((value) => value.trim()) ? 'configured' : 'invalid';
    const endpointStatus = provider.endpoint
      ? variableStatus(provider.endpoint, missingStatus)
      : 'configured';
    const ready = apiKeyStatus === 'configured'
      && effectiveModelStatus === 'configured'
      && endpointStatus === 'configured';
    const status = ready
      ? 'configured'
      : [apiKeyStatus, effectiveModelStatus, endpointStatus].includes('invalid')
        ? 'invalid'
        : anyInput ? 'incomplete' : 'optional';
    const note = status === 'configured'
      ? 'Clé, modèle et paramètres requis présents; les valeurs restent masquées.'
      : status === 'optional'
        ? 'Fournisseur facultatif, non configuré.'
        : status === 'invalid'
          ? 'Une ou plusieurs variables sont invalides; consultez les états individuels ci-dessous.'
          : `Configuration incomplète. À vérifier : ${[
            apiKeyStatus === 'missing' ? provider.apiKey : '',
            effectiveModelStatus === 'missing' ? `${provider.model} ou ${provider.models}` : '',
            provider.endpoint && endpointStatus === 'missing' ? provider.endpoint : '',
          ].filter(Boolean).join(', ')}.`;
    const details = [
      statusItem(provider.apiKey, `${provider.label} — ${provider.apiKey}`, apiKeyStatus, 'Clé secrète serveur; valeur jamais renvoyée.'),
      statusItem(provider.model, `${provider.label} — ${provider.model}`, modelStatus, `Alternative à ${provider.models}; aucune valeur de modèle n’est affichée.`),
      statusItem(provider.models, `${provider.label} — ${provider.models}`, modelsStatus, `Alternative à ${provider.model}; aucune valeur de modèle n’est affichée.`),
      ...(provider.endpoint
        ? [statusItem(provider.endpoint, `${provider.label} — ${provider.endpoint}`, endpointStatus, 'Adresse du service masquée.')]
        : []),
    ];
    return [statusItem(`provider:${provider.id}`, provider.label, status, note), ...details];
  });

  return {
    groups: [
      {
        id: 'administration',
        label: 'Administration principale',
        items: [
          statusItem('MSP_ADMIN_PASSWORD', 'Mot de passe principal', adminPassword, 'Au moins 16 caractères; valeur jamais renvoyée.'),
          statusItem('MSP_ADMIN_SESSION_SECRET', 'Secret de session admin', adminSession, 'Au moins 32 octets; valeur jamais renvoyée.'),
        ],
      },
      {
        id: 'licenses',
        label: 'Signature des codes MSP1',
        items: [
          statusItem('MSP_LICENSE_PRIVATE_KEY', 'Clé privée Ed25519 serveur', licensePrivateStatus, 'La clé privée n’est jamais renvoyée par cette vérification.'),
          statusItem('MSP_LICENSE_PUBLIC_KEY', 'Clé publique serveur', serverLicensePublicStatus, serverLicensePublicStatus === 'optional' ? 'Facultative si elle peut être dérivée de la clé privée Ed25519 valide.' : ''),
          statusItem('VITE_MSP_LICENSE_PUBLIC_KEY', 'Clé publique incluse dans cette version', clientLicensePublicStatus, 'Le code public intégré au build est vérifié sans afficher sa valeur.'),
          statusItem('MSP1_SIGNATURE_READY', 'Paire et clé du build concordantes', licenseSignatureStatus),
        ],
      },
      {
        id: 'legacy',
        label: 'Codes historiques',
        items: [
          statusItem('MSP_LEGACY_LICENSE_PEPPER', 'Empreinte HMAC serveur', legacyPepperStatus, 'Au moins 32 octets; valeur jamais renvoyée.'),
          statusItem('MSP_LEGACY_LICENSE_IMPORT_ENABLED', 'Import serveur des anciens codes', serverLegacyImportStatus),
          statusItem('VITE_ENABLE_LEGACY_LICENSE_IMPORT', 'Import affiché dans ce build', clientImportFlag ? 'enabled' : 'disabled'),
          statusItem('LEGACY_LICENSE_IMPORT_GUARD', 'Double garde-fou d’import', legacyImportStatus),
        ],
      },
      {
        id: 'supabase',
        label: 'Supabase',
        items: [
          statusItem('SUPABASE_URL', 'URL du projet', supabaseUrlStatus, 'Seul le statut est affiché, pas l’URL.'),
          statusItem('SUPABASE_SECRET_KEY', 'Clé secrète Supabase recommandée', supabaseSecretStatus, 'Valeur jamais renvoyée; prioritaire sur service_role dans le serveur.'),
          statusItem('SUPABASE_SERVICE_ROLE_KEY', 'Clé service_role de compatibilité', supabaseServiceRoleStatus, 'Solution de repli si SUPABASE_SECRET_KEY est absente; valeur jamais renvoyée.'),
          statusItem('SUPABASE_CONNECTION', 'Configuration d’accès Supabase', supabaseAccessStatus, 'Présence de l’URL et d’une clé sélectionnable; la connectivité réseau n’est pas testée.'),
        ],
      },
      {
        id: 'ai',
        label: 'Passerelle et fournisseurs IA',
        items: [
          statusItem('MSP_AI_SESSION_SECRET', 'Secret de session IA', aiSessionStatus, 'Au moins 32 octets; valeur jamais renvoyée.'),
          ...aiProviderItems,
          statusItem('MSP_AI_PER_MINUTE_LIMIT', 'Limite de requêtes par minute', numericSettingStatus('MSP_AI_PER_MINUTE_LIMIT', 1, 20)),
          statusItem('MSP_AI_GLOBAL_DAILY_LIMIT', 'Quota journalier global', numericSettingStatus('MSP_AI_GLOBAL_DAILY_LIMIT', 1, 100000)),
          statusItem('MSP_AI_MAX_OUTPUT_TOKENS', 'Limite de sortie IA', numericSettingStatus('MSP_AI_MAX_OUTPUT_TOKENS', 256, 8192)),
          statusItem('MSP_AI_ALLOWED_ORIGINS', 'Origines autorisées', allowedOriginsStatus(), 'Les adresses ne sont jamais affichées; par défaut, seules les requêtes de même origine sont acceptées.'),
          statusItem('AZURE_OPENAI_API_VERSION', 'Version API Azure OpenAI', variableStatus('AZURE_OPENAI_API_VERSION', 'default'), 'Version non affichée; valeur par défaut appliquée si absente.'),
          statusItem('ONNXRUNTIME_NODE_INSTALL', 'Paramètre d’installation du build', variableStatus('ONNXRUNTIME_NODE_INSTALL', 'optional'), 'Paramètre facultatif de build, sans valeur affichée; non requis au runtime.'),
        ],
      },
    ],
  };
}

function validatePayload(payload, { allowExpired = false } = {}) {
  if (!payload || payload.v !== 1 || typeof payload.n !== 'string' || payload.n.length < 2 || payload.n.length > 160) return null;
  if (!ALLOWED_PLANS.has(payload.p)) return null;
  if (!Number.isSafeInteger(payload.i) || !Number.isSafeInteger(payload.e) || payload.e <= payload.i) return null;
  if (payload.e - payload.i > LICENSE_TERM_SECONDS + 5) return null;
  if (typeof payload.j !== 'string' || !/^[A-Za-z0-9_-]{20,32}$/.test(payload.j)) return null;
  const now = Math.floor(Date.now() / 1000);
  if (payload.i > now + 60) return null;
  if (!allowExpired && payload.e <= now) return null;
  return payload;
}

function decodeLicenseToken(code, { allowExpired = false } = {}) {
  const normalized = String(code || '').trim().replace(/\s+/g, '');
  const parts = normalized.split('.');
  if (parts.length !== 3 || parts[0] !== LICENSE_VERSION) return null;
  const [version, encodedPayload, encodedSignature] = parts;
  if (!/^[A-Za-z0-9_-]+$/.test(encodedPayload) || !/^[A-Za-z0-9_-]+$/.test(encodedSignature)) return null;
  let payload;
  let signature;
  try {
    payload = JSON.parse(Buffer.from(encodedPayload, 'base64url').toString('utf8'));
    signature = Buffer.from(encodedSignature, 'base64url');
  } catch { return null; }
  if (signature.length !== 64) return null;
  const validPayload = validatePayload(payload, { allowExpired });
  if (!validPayload) return null;
  let signatureOk = false;
  try {
    signatureOk = verify(null, Buffer.from(`${version}.${encodedPayload}`, 'utf8'), getLicensePublicKey(), signature);
  } catch (error) {
    if (error?.status) throw error;
    return null;
  }
  if (!signatureOk) return null;
  return { code: normalized, payload: validPayload };
}

function createLicense(name, plan) {
  const privateKey = getLicensePrivateKey();
  const now = Math.floor(Date.now() / 1000);
  const payload = {
    v: 1,
    n: normalizeName(name),
    p: plan,
    i: now,
    e: now + LICENSE_TERM_SECONDS,
    j: randomBytes(16).toString('base64url'),
  };
  const encodedPayload = encodeJson(payload);
  const unsigned = `${LICENSE_VERSION}.${encodedPayload}`;
  const signature = sign(null, Buffer.from(unsigned, 'utf8'), privateKey).toString('base64url');
  return {
    code: `${unsigned}.${signature}`,
    plan,
    created_at: new Date(now * 1000).toISOString(),
    expires_at: new Date(payload.e * 1000).toISOString(),
  };
}

function supabaseFailure(error) {
  if (error?.code === 'AI_SERVER_NOT_CONFIGURED' || error?.code?.startsWith('AI_AUTH_DB')) {
    return httpError(503, 'LICENSE_DATABASE_UNAVAILABLE', 'Le registre sécurisé des codes est indisponible. Réessayez plus tard.');
  }
  return error;
}

async function licenseDatabase(path, init) {
  try { return await supabaseRequest(path, init); }
  catch (error) { throw supabaseFailure(error); }
}

function licenseQueryByCode(code, fields = 'code,name,status,created_at') {
  const params = new URLSearchParams({ select: fields, code: `eq.${code}`, limit: '1' });
  return `licenses?${params.toString()}`;
}

function errorResponse(res, error, fallbackCode, fallbackMessage) {
  const status = Number(error?.status) || 500;
  const code = error?.code || fallbackCode;
  const message = status >= 500 && status !== 503
    ? fallbackMessage
    : error?.message || fallbackMessage;
  return sendJson(res, status, { error: code, message });
}

export async function handleAdminSession(req, res) {
  try {
    if (req.method === 'GET') {
      const authenticated = verifyAdminSession(parseCookie(req, ADMIN_COOKIE));
      return sendJson(res, 200, { authenticated, role: authenticated ? 'principal' : null });
    }

    if (req.method === 'DELETE') {
      requireSameOrigin(req);
      return sendJson(res, 200, { authenticated: false }, { 'Set-Cookie': cookieHeader('', 0) });
    }

    if (req.method !== 'POST') {
      res.setHeader('Allow', 'GET, POST, DELETE');
      return sendJson(res, 405, { error: 'METHOD_NOT_ALLOWED', message: 'Méthode non autorisée.' });
    }

    requireSameOrigin(req);
    checkLoginRateLimit(req);
    const body = await readJsonBody(req, 2048);
    const supplied = typeof body?.password === 'string' ? body.password : '';
    const expected = getAdminPassword();
    if (!safeEqual(supplied, expected)) {
      recordLoginFailure(req);
      return sendJson(res, 401, { error: 'ADMIN_LOGIN_INVALID', message: 'Mot de passe principal incorrect.' });
    }
    loginAttempts.delete(requestIp(req));
    const token = signAdminSession();
    return sendJson(res, 200, { authenticated: true, role: 'principal' }, {
      'Set-Cookie': cookieHeader(token, ADMIN_SESSION_TTL_SECONDS),
    });
  } catch (error) {
    return errorResponse(res, error, 'ADMIN_SESSION_ERROR', 'Impossible de vérifier la session administrateur.');
  }
}

export async function handleAdminConfigStatus(req, res) {
  try {
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'POST');
      return sendJson(res, 405, { error: 'METHOD_NOT_ALLOWED', message: 'Méthode non autorisée.' });
    }
    requireSameOrigin(req);
    requireAdminSession(req);
    const body = await readJsonBody(req, 2048);
    const clientPublicKey = typeof body?.clientLicensePublicKey === 'string'
      ? body.clientLicensePublicKey.slice(0, 1024)
      : '';
    const clientLegacyImportEnabled = body?.clientLegacyImportEnabled === true;
    return sendJson(res, 200, adminConfigurationStatus(clientPublicKey, clientLegacyImportEnabled));
  } catch (error) {
    return errorResponse(res, error, 'ADMIN_CONFIG_STATUS_ERROR', 'Impossible de vérifier la configuration serveur.');
  }
}

export async function handleAdminLicenses(req, res) {
  try {
    requireSameOrigin(req);
    requireAdminSession(req);

    if (req.method === 'GET') {
      const params = new URLSearchParams({ select: 'code,name,status,created_at', order: 'created_at.desc', limit: '500' });
      const rows = await licenseDatabase(`licenses?${params.toString()}`);
      const licenses = (Array.isArray(rows) ? rows : []).map((row) => {
        let payload = null;
        try { payload = decodeLicenseToken(row.code, { allowExpired: true })?.payload || null; }
        catch { /* keep legacy rows visible for orderly replacement */ }
        return {
          code: row.code,
          name: row.name,
          status: row.status === 'revoked' ? 'revoked' : 'active',
          created_at: row.created_at,
          plan: payload?.p || null,
          expires_at: payload ? new Date(payload.e * 1000).toISOString() : null,
          legacy: !payload,
        };
      });
      return sendJson(res, 200, { licenses });
    }

    if (req.method === 'POST') {
      const body = await readJsonBody(req, MAX_BODY_BYTES);
      const name = typeof body?.name === 'string' ? body.name.trim() : '';
      const plan = typeof body?.plan === 'string' ? body.plan : '';
      const count = Number(body?.count ?? 5);
      if (name.length < 2 || name.length > 120 || !normalizeName(name)) {
        throw httpError(400, 'LICENSE_NAME_INVALID', 'Saisissez un nom complet de 2 à 120 caractères.');
      }
      if (!ALLOWED_PLANS.has(plan)) throw httpError(400, 'LICENSE_PLAN_INVALID', 'La formule sélectionnée n’est pas reconnue.');
      if (!Number.isInteger(count) || count < 1 || count > 5) {
        throw httpError(400, 'LICENSE_COUNT_INVALID', 'Vous pouvez générer de 1 à 5 codes à la fois.');
      }
      const generated = Array.from({ length: count }, () => createLicense(name, plan));
      const records = generated.map((item) => ({
        code: item.code,
        name,
        status: 'active',
        created_at: item.created_at,
      }));
      await licenseDatabase('licenses', {
        method: 'POST',
        headers: { Prefer: 'return=minimal' },
        body: JSON.stringify(records),
      });
      return sendJson(res, 201, {
        licenses: generated.map((item) => ({ ...item, name, status: 'active', legacy: false })),
      });
    }

    if (req.method === 'PATCH') {
      const body = await readJsonBody(req, 4096);
      const submittedCode = typeof body?.code === 'string' ? body.code.trim() : '';
      const legacyCodeCandidate = normalizeLegacyLicenseCode(submittedCode);
      const legacySixDigit = /^\d{6}$/.test(legacyCodeCandidate);
      // Ne jamais retirer les tirets d’un jeton MSP1 : ils sont significatifs dans son encodage base64url.
      const code = legacySixDigit ? legacyCodeCandidate : submittedCode.replace(/\s+/g, '');
      const status = body?.status;
      const token = decodeLicenseToken(code, { allowExpired: true });
      const knownLegacyFormat = legacySixDigit || /^[A-F0-9]{16}$/i.test(code);
      if (!token && !knownLegacyFormat) throw httpError(400, 'LICENSE_CODE_INVALID', 'Ce code ne peut pas être mis à jour.');
      if (status !== 'active' && status !== 'revoked') {
        throw httpError(400, 'LICENSE_STATUS_INVALID', 'Statut de code non reconnu.');
      }
      const params = legacySixDigit
        ? new URLSearchParams({ code_hash: `eq.${hashLegacyLicenseCode(code)}` })
        : new URLSearchParams({ code: `eq.${code}` });
      const table = legacySixDigit ? 'legacy_licenses' : 'licenses';
      const rows = await licenseDatabase(`${table}?${params.toString()}`, {
        method: 'PATCH',
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify({ status }),
      });
      if (!Array.isArray(rows) || rows.length === 0) {
        throw httpError(404, 'LICENSE_NOT_FOUND', 'Ce code n’existe pas dans le registre sécurisé.');
      }
      return sendJson(res, 200, { updated: true, status });
    }

    res.setHeader('Allow', 'GET, POST, PATCH');
    return sendJson(res, 405, { error: 'METHOD_NOT_ALLOWED', message: 'Méthode non autorisée.' });
  } catch (error) {
    return errorResponse(res, error, 'LICENSE_ADMIN_ERROR', 'Impossible de traiter la demande de licence.');
  }
}

export async function handleAdminLegacyLicenses(req, res) {
  try {
    requireSameOrigin(req);
    requireAdminSession(req);
    if (process.env.MSP_LEGACY_LICENSE_IMPORT_ENABLED !== 'true') {
      throw httpError(403, 'LEGACY_LICENSE_IMPORT_DISABLED', 'L’importation distante des anciens codes est désactivée.');
    }
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'POST');
      return sendJson(res, 405, { error: 'METHOD_NOT_ALLOWED', message: 'Méthode non autorisée.' });
    }

    const body = await readJsonBody(req, MAX_BODY_BYTES);
    const items = body?.licenses;
    if (!Array.isArray(items) || items.length < 1 || items.length > 100) {
      throw httpError(400, 'LEGACY_LICENSE_IMPORT_INVALID', 'Importez entre 1 et 100 anciens codes à la fois.');
    }

    const seen = new Set();
    const records = items.map((item) => {
      const code = normalizeLegacyLicenseCode(item?.code);
      const name = typeof item?.name === 'string' ? item.name.trim() : '';
      const plan = typeof item?.plan === 'string' ? item.plan : '';
      const expiresAt = Number(item?.expiresAt);
      const status = item?.status === undefined ? 'active' : item.status;
      if (!/^\d{6}$/.test(code)) {
        throw httpError(400, 'LEGACY_LICENSE_CODE_INVALID', 'Chaque ancien code doit comporter six chiffres.');
      }
      if (name.length < 2 || name.length > 120 || !normalizeName(name)) {
        throw httpError(400, 'LEGACY_LICENSE_NAME_INVALID', 'Chaque code doit avoir un bénéficiaire valide.');
      }
      if (!ALLOWED_PLANS.has(plan)) {
        throw httpError(400, 'LEGACY_LICENSE_PLAN_INVALID', 'Chaque code doit avoir une formule reconnue.');
      }
      if (!Number.isSafeInteger(expiresAt) || expiresAt <= 0 || !Number.isFinite(new Date(expiresAt).getTime())) {
        throw httpError(400, 'LEGACY_LICENSE_EXPIRY_INVALID', 'Chaque code doit avoir une date d’échéance valide.');
      }
      if (status !== 'active' && status !== 'revoked') {
        throw httpError(400, 'LEGACY_LICENSE_STATUS_INVALID', 'Le statut d’un code importé n’est pas reconnu.');
      }
      const code_hash = hashLegacyLicenseCode(code);
      if (seen.has(code_hash)) {
        throw httpError(400, 'LEGACY_LICENSE_DUPLICATE', 'La liste contient un code en double.');
      }
      seen.add(code_hash);
      // Le code brut n’est jamais écrit en base : seule son empreinte HMAC est conservée.
      return {
        code_hash,
        name,
        plan,
        status,
        expires_at: new Date(expiresAt).toISOString(),
      };
    });

    const hashes = records.map((record) => record.code_hash);
    const lookup = new URLSearchParams({
      select: 'code_hash,name,plan,status,expires_at',
      code_hash: `in.(${hashes.join(',')})`,
    });
    const existingRows = await licenseDatabase(`legacy_licenses?${lookup.toString()}`);
    const existingByHash = new Map((Array.isArray(existingRows) ? existingRows : [])
      .map((row) => [row.code_hash, row]));
    for (const record of records) {
      const existing = existingByHash.get(record.code_hash);
      if (!existing) continue;
      const sameExpiry = Date.parse(existing.expires_at) === Date.parse(record.expires_at);
      if (normalizeName(existing.name) !== normalizeName(record.name)
        || existing.plan !== record.plan || existing.status !== record.status || !sameExpiry) {
        throw httpError(409, 'LEGACY_LICENSE_CONFLICT', 'Un ancien code existe déjà avec des métadonnées différentes; aucune donnée n’a été remplacée.');
      }
    }

    const missingRecords = records.filter((record) => !existingByHash.has(record.code_hash));
    if (missingRecords.length > 0) {
      const params = new URLSearchParams({ on_conflict: 'code_hash' });
      await licenseDatabase(`legacy_licenses?${params.toString()}`, {
        method: 'POST',
        headers: { Prefer: 'resolution=ignore-duplicates,return=minimal' },
        body: JSON.stringify(missingRecords),
      });
    }
    return sendJson(res, 201, { accepted: records.length });
  } catch (error) {
    return errorResponse(res, error, 'LEGACY_LICENSE_IMPORT_ERROR', 'Impossible de préparer l’importation des anciens codes.');
  }
}

export async function handlePublicLegacyLicenseVerify(req, res) {
  try {
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'POST');
      return sendJson(res, 405, { error: 'METHOD_NOT_ALLOWED', message: 'Méthode non autorisée.' });
    }
    requireSameOrigin(req);
    checkLegacyVerificationRateLimit(req);

    const body = await readJsonBody(req, 4096);
    const code = normalizeLegacyLicenseCode(body?.code);
    const name = typeof body?.name === 'string' ? body.name.trim() : '';
    if (!/^\d{6}$/.test(code) || name.length < 2 || name.length > 120 || !normalizeName(name)) {
      recordLegacyVerificationFailure(req);
      return sendJson(res, 200, { status: 'not_found' });
    }

    const code_hash = hashLegacyLicenseCode(code);
    const params = new URLSearchParams({
      select: 'name,plan,status,expires_at',
      code_hash: `eq.${code_hash}`,
      limit: '1',
    });
    const rows = await licenseDatabase(`legacy_licenses?${params.toString()}`);
    const row = Array.isArray(rows) ? rows[0] : null;
    const expiresAt = row?.expires_at ? Date.parse(row.expires_at) : NaN;
    if (!row || row.status !== 'active' || normalizeName(row.name) !== normalizeName(name)
      || !ALLOWED_PLANS.has(row.plan) || !Number.isFinite(expiresAt) || expiresAt <= Date.now()) {
      recordLegacyVerificationFailure(req);
      return sendJson(res, 200, { status: 'not_found' });
    }

    legacyVerificationAttempts.delete(requestIp(req));
    return sendJson(res, 200, {
      status: 'active',
      plan: row.plan,
      expiresAt,
    });
  } catch (error) {
    return errorResponse(res, error, 'LEGACY_LICENSE_VERIFY_UNAVAILABLE', 'La validation du code est momentanément indisponible.');
  }
}

export async function handlePublicLicenseVerify(req, res) {
  try {
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'POST');
      return sendJson(res, 405, { error: 'METHOD_NOT_ALLOWED', message: 'Méthode non autorisée.' });
    }
    requireSameOrigin(req);
    const body = await readJsonBody(req, 4096);
    const code = typeof body?.code === 'string' ? body.code.trim().replace(/\s+/g, '') : '';
    const token = decodeLicenseToken(code);
    if (!token) return sendJson(res, 200, { status: 'not_found' });
    const rows = await licenseDatabase(licenseQueryByCode(code, 'code,status'));
    const row = Array.isArray(rows) ? rows[0] : null;
    if (!row) return sendJson(res, 200, { status: 'not_found' });
    return sendJson(res, 200, { status: row.status === 'revoked' ? 'revoked' : 'active' });
  } catch (error) {
    return errorResponse(res, error, 'LICENSE_VERIFY_UNAVAILABLE', 'La vérification en ligne est momentanément indisponible.');
  }
}

export function __licenseManagementTestHelpers() {
  return {
    decodeLicenseToken,
    normalizeName,
    hashLegacyLicenseCode,
    getLicensePrivateKey,
    getLicensePublicKey,
  };
}
