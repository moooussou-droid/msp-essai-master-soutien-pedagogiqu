/**
 * Test de bout en bout v95 : dépôt d'une demande (utilisateur) → notification
 * dans le tableau de bord (administrateur) → génération du code → déverrouillage.
 *
 * Un serveur local simule les fonctions /api (session administrateur + registre
 * des demandes) et sert le paquet `deploy/`.
 */
import http from 'node:http';
import { createReadStream, existsSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'deploy');
const PORT = 8123;
const ADMIN_PASSWORD = 'MotDePassePrincipal95';
const COOKIE = 'msp_admin_owner_session=test-session';

let idSeq = 0;
const requests = [];

function json(res, status, body, headers = {}) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', ...headers });
  res.end(JSON.stringify(body));
}

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json',
  '.png': 'image/png', '.svg': 'image/svg+xml', '.wasm': 'application/wasm',
  '.gz': 'application/gzip', '.woff2': 'font/woff2',
};

const server = http.createServer((req, res) => {
  const url = new URL(req.url, `http://127.0.0.1:${PORT}`);
  const authed = String(req.headers.cookie || '').includes(COOKIE);

  if (url.pathname === '/api/admin/session') {
    if (req.method === 'GET') return json(res, 200, { authenticated: authed, role: authed ? 'principal' : null });
    if (req.method === 'POST') {
      let body = '';
      req.on('data', (c) => { body += c; });
      req.on('end', () => {
        let password = '';
        try { password = JSON.parse(body || '{}').password || ''; } catch { /* ignore */ }
        if (password !== ADMIN_PASSWORD) {
          return json(res, 401, { authenticated: false, message: 'Mot de passe principal incorrect.' });
        }
        return json(res, 200, { authenticated: true }, { 'Set-Cookie': `${COOKIE}; Path=/api; HttpOnly; SameSite=Strict` });
      });
      return undefined;
    }
    if (req.method === 'DELETE') return json(res, 200, { authenticated: false }, { 'Set-Cookie': 'msp_admin_owner_session=; Path=/; Max-Age=0' });
    return json(res, 405, { error: 'METHOD_NOT_ALLOWED' });
  }

  if (url.pathname === '/api/admin/licenses' && req.method === 'GET') {
    if (!authed) return json(res, 401, { error: 'ADMIN_AUTH_REQUIRED' });
    return json(res, 200, { licenses: [] });
  }

  if (url.pathname === '/api/payments/requests') {
    if (req.method === 'POST') {
      let body = '';
      req.on('data', (c) => { body += c; });
      req.on('end', () => {
        let payload = {};
        try { payload = JSON.parse(body || '{}'); } catch { /* ignore */ }
        const existing = requests.find((r) => r.contentId === payload.contentId && r.deviceId === payload.deviceId && r.status === 'en_attente');
        if (existing) return json(res, 200, { ok: true, request: existing });
        const row = {
          id: `00000000-0000-4000-8000-${String(++idSeq).padStart(12, '0')}`,
          contentId: payload.contentId, kind: payload.kind, title: payload.title, price: payload.price,
          deviceId: payload.deviceId, userName: payload.userName || '', userPhone: '',
          status: 'en_attente', createdAt: Date.now(),
        };
        requests.unshift(row);
        return json(res, 201, { ok: true, request: row });
      });
      return undefined;
    }
    if (!authed) return json(res, 401, { error: 'ADMIN_AUTH_REQUIRED', message: 'Connectez-vous.' });
    if (req.method === 'GET') {
      return json(res, 200, {
        ok: true,
        requests,
        pending: requests.filter((r) => r.status === 'en_attente').length,
      });
    }
    if (req.method === 'PATCH') {
      let body = '';
      req.on('data', (c) => { body += c; });
      req.on('end', () => {
        let payload = {};
        try { payload = JSON.parse(body || '{}'); } catch { /* ignore */ }
        const row = requests.find((r) => r.id === payload.id);
        if (!row) return json(res, 404, { error: 'REQUEST_NOT_FOUND' });
        row.status = payload.status;
        return json(res, 200, { ok: true, request: row });
      });
      return undefined;
    }
  }

  // Fichiers statiques + repli SPA
  let filePath = path.join(ROOT, decodeURIComponent(url.pathname));
  if (!existsSync(filePath) || statSync(filePath).isDirectory()) filePath = path.join(ROOT, 'index.html');
  res.writeHead(200, { 'Content-Type': MIME[path.extname(filePath)] || 'application/octet-stream' });
  createReadStream(filePath).pipe(res);
  return undefined;
});

await new Promise((resolve) => server.listen(PORT, '0.0.0.0', resolve));
const BASE = `http://127.0.0.1:${PORT}`;

const browser = await chromium.launch();
const results = [];

function check(label, ok, detail = '') {
  results.push({ label, ok, detail });
  console.log(`${ok ? '✅' : '❌'} ${label}${detail ? ' — ' + detail : ''}`);
}

// ---------- 1. L'utilisateur clique sur « J'ai déjà payé » (dépôt API) ----------
const userCtx = await browser.newContext({ viewport: { width: 420, height: 900 } });
await userCtx.addInitScript(() => {
  const n = Date.now();
  localStorage.setItem('msp_install_dismissed', '1');
  localStorage.setItem('msp_onboarding_done', '1');
  localStorage.setItem('msp_trial', JSON.stringify({ startedAt: n - 600000, expiresAt: n - 600000 + 3600000, lastSeenAt: n }));
});
const userPage = await userCtx.newPage();
await userPage.goto(BASE + '/#/', { waitUntil: 'networkidle' });
const post = await userPage.evaluate(async () => {
  const response = await fetch('/api/payments/requests', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contentId: 'bulletin:6e-a:eleve-12:trim1',
      kind: 'bulletin',
      title: 'Bulletin 6e A — 1er trimestre',
      price: '15',
      deviceId: 'MSP-ABCDE-12345',
      userName: 'M. AGOSSOU',
    }),
  });
  return { ok: response.ok, status: response.status };
});
check('dépôt de la demande par l’utilisateur', post.ok, `HTTP ${post.status}`);

// ---------- 2. L'administrateur ouvre son tableau de bord ----------
const adminCtx = await browser.newContext({ viewport: { width: 430, height: 950 } });
await adminCtx.addInitScript(() => {
  const n = Date.now();
  localStorage.setItem('msp_install_dismissed', '1');
  localStorage.setItem('msp_onboarding_done', '1');
  localStorage.setItem('msp_trial', JSON.stringify({ startedAt: n - 600000, expiresAt: n - 600000 + 3600000, lastSeenAt: n }));
});
const page = await adminCtx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
await page.goto(BASE + '/#/admin-dashboard', { waitUntil: 'networkidle' });
await page.getByTestId('admin-mot-de-passe').fill(ADMIN_PASSWORD);
await page.getByTestId('admin-connexion').click();
await page.waitForTimeout(2500);

const panel = page.getByTestId('admin-notifications-demandes');
check('panneau « Notifications de demande » affiché', (await panel.count()) > 0);

const counter = await page.getByTestId('admin-notifications-compteur').innerText().catch(() => '');
check('compteur de nouvelles demandes', /1 nouvelle/.test(counter), counter.trim());

check('titre du bulletin visible', (await page.getByText('Bulletin 6e A — 1er trimestre').count()) > 0);
check('identifiant de l’utilisateur visible', (await page.getByText('MSP-ABCDE-12345').count()) > 0);
check('nom du payeur visible', (await page.getByText('M. AGOSSOU').count()) > 0);

const codeText = await page.locator('section[data-testid="admin-notifications-demandes"] code').first().innerText();
check('code de déverrouillage généré', /^[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(codeText.trim()), codeText.trim());

const badge = await page.getByTestId('admin-onglet-paiements').innerText();
check('pastille sur l’onglet Paiements', /1/.test(badge), badge.replace(/\n/g, ' '));

await page.screenshot({ path: '/home/user/smoke-v95-notifications-paiement.png', fullPage: false });

// ---------- 3. Déverrouillage ----------
await page.getByRole('button', { name: 'Déverrouiller' }).first().click();
await page.waitForTimeout(1200);
const patched = requests.find((r) => r.contentId === 'bulletin:6e-a:eleve-12:trim1');
check('demande marquée traitée côté serveur', patched?.status === 'traite', patched?.status || 'absente');

// ---------- 4. Marquer comme lu ----------
await page.getByRole('button', { name: 'Tout marquer comme lu' }).click();
await page.waitForTimeout(400);
const counterAfter = await page.getByTestId('admin-notifications-compteur').count();
check('compteur effacé après lecture', counterAfter === 0);

// ---------- 5. Parcours utilisateur : bouton « J'ai déjà payé » ----------
const buyerCtx = await browser.newContext({ viewport: { width: 420, height: 900 } });
await buyerCtx.addInitScript(() => {
  const n = Date.now();
  localStorage.setItem('msp_install_dismissed', '1');
  localStorage.setItem('msp_onboarding_done', '1');
  localStorage.setItem('msp_trial', JSON.stringify({ startedAt: n - 600000, expiresAt: n - 600000 + 3600000, lastSeenAt: n }));
  localStorage.setItem('msp_payer_name', 'Mme HOUNKPATIN');
  localStorage.setItem('msp_library_books', JSON.stringify([{
    id: 'livre-payant-test',
    title: 'Guide du maître CE1',
    author: 'Direction pédagogique',
    level: 'CE1',
    category: 'pedagogie',
    description: 'Guide complet.',
    excerpt: 'Extrait…',
    content: 'Contenu intégral réservé.',
    type: 'payant',
    price: '500',
    createdAt: Date.now(),
  }]));
});
const buyerPage = await buyerCtx.newPage();
await buyerPage.goto(BASE + '/#/bibliotheque', { waitUntil: 'networkidle' });
await buyerPage.getByRole('button', { name: /Voir l’extrait|Voir l'extrait/ }).first().click();
await buyerPage.waitForTimeout(900);
const payButton = buyerPage.getByTestId('paywall-deja-paye');
check('bouton « J’ai déjà payé » présent', (await payButton.count()) > 0);
const before = requests.length;
await payButton.click();
await buyerPage.waitForTimeout(1200);
check('message de confirmation honnête', (await buyerPage.getByTestId('paywall-demande-envoyee').count()) > 0);
const deposited = requests.find((r) => r.contentId === 'livre-payant-test');
check('demande reçue par le serveur', requests.length === before + 1 && !!deposited, deposited?.title || 'absente');
check('nom du payeur transmis', deposited?.userName === 'Mme HOUNKPATIN', deposited?.userName || '');

check('aucune erreur JavaScript', errors.length === 0, errors.slice(0, 3).join(' | '));

await browser.close();
server.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} vérifications réussies`);
process.exit(failed.length ? 1 : 0);
