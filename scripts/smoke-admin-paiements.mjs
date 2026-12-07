import { chromium } from 'playwright';

const BASE = 'http://127.0.0.1:8000';
const errors = [];
const log = (...a) => console.log(...a);

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 420, height: 900 } });
await ctx.addInitScript(() => {
  localStorage.setItem('msp_install_dismissed', '1');
  localStorage.setItem('msp_onboarding_done', '1');
  const now = Date.now();
  localStorage.setItem('msp_trial', JSON.stringify({ startedAt: now - 600000, expiresAt: now - 600000 + 3600000, lastSeenAt: now }));
  localStorage.setItem('msp_payment_requests', JSON.stringify([
    {
      contentId: 'cours-test-1',
      kind: 'cours',
      title: 'Fiche de préparation CE1 — lecture',
      price: '500',
      deviceId: 'MSP-A1B2C-D3E4F',
      requestedAt: Date.now() - 600000,
      status: 'paye',
    },
  ]));
});
const page = await ctx.newPage();
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });

await page.goto(BASE + '/#/admin-dashboard', { waitUntil: 'networkidle' });
await page.waitForTimeout(1500);

// 1. Mode local détecté ?
const banner = await page.getByTestId('admin-mode-local').count();
log('bannière mode local :', banner);

// 2. Création du mot de passe administrateur local
await page.getByTestId('admin-mot-de-passe').fill('MotDePasseLocal94');
if (await page.getByTestId('admin-mot-de-passe-confirmation').count()) {
  await page.getByTestId('admin-mot-de-passe-confirmation').fill('MotDePasseLocal94');
}
await page.getByTestId('admin-connexion').click();
await page.waitForTimeout(2500);

const tabs = await page.locator('nav button, [role="tab"]').allInnerTexts().catch(() => []);
log('onglets :', tabs.join(' | ').replace(/\n/g, ' '));

const payTabCount = await page.getByRole('button', { name: /Paiements/ }).count();
log('onglet Paiements visible :', payTabCount);

// 3. Code de déverrouillage présent dans le panneau ?
const codeEl = page.getByTestId('admin-code-cours-test-1');
log('ligne de code affichée :', await codeEl.count());
if (await codeEl.count()) log('code =', (await codeEl.innerText()).trim());

const wa = page.getByTestId('admin-whatsapp-cours-test-1');
log('bouton WhatsApp :', await wa.count(), wa.count() ? '— libellé : ' + (await wa.innerText()).trim() : '');

// 4. Le bouton « Déverrouiller » est-il présent ?
log('bouton Déverrouiller :', await page.getByRole('button', { name: /Déverrouiller/ }).count());

await page.screenshot({ path: '/home/user/smoke-v94-admin-paiements.png', fullPage: false });

// 5. Rechargement : la session locale doit rester ouverte
await page.reload({ waitUntil: 'networkidle' });
await page.waitForTimeout(2000);
log('session locale conservée après rechargement :', await page.getByRole('button', { name: /Paiements/ }).count() > 0);

log('erreurs JS :', errors.length ? errors.slice(0, 5) : 'aucune');
await browser.close();
