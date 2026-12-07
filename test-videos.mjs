import { chromium, devices } from 'playwright';
const b = await chromium.launch();
const ctx = await b.newContext({ ...devices['Pixel 5'] });
const p = await ctx.newPage();
const errs = []; p.on('pageerror', e => errs.push(e.message));
await p.goto('http://127.0.0.1:8000/', { waitUntil: 'networkidle' });
await p.waitForTimeout(2500);
// sortir de l'écran d'accès si présent : essai gratuit
const essai = p.locator('button, a').filter({ hasText: /essai|Sans code|Continuer|Découvrir/i }).first();
if (await essai.count()) { await essai.click().catch(()=>{}); await p.waitForTimeout(1500); }
await p.goto('http://127.0.0.1:8000/#/videos-pedagogiques', { waitUntil: 'networkidle' }).catch(()=>{});
await p.waitForTimeout(1500);
let url = p.url();
if (!/videos-pedagogiques/.test(url)) {
  await p.goto('http://127.0.0.1:8000/videos-pedagogiques', { waitUntil: 'networkidle' });
  await p.waitForTimeout(2000);
  if (!/videos-pedagogiques/.test(p.url())) {
    // navigation interne via le menu
    await p.evaluate(() => { history.pushState({}, '', '/videos-pedagogiques'); window.dispatchEvent(new PopStateEvent('popstate')); });
    await p.waitForTimeout(1500);
  }
}
console.log('url:', p.url());
const titre = await p.locator('h1').first().innerText().catch(()=>'(aucun h1)');
console.log('h1:', titre);
const txt = await p.locator('body').innerText();
console.log('compteur:', (txt.match(/\d+ vidéos? affichée[s]?/)||['—'])[0]);
console.log('dispo:', (txt.match(/\n8\ndisponibles/)||[]).length>0);
await p.screenshot({ path: '/home/user/smoke-videos.png', fullPage: false });
// recherche
await p.locator('[data-testid="pedago-recherche"]').fill('dyslexie').catch(()=>{});
await p.waitForTimeout(600);
console.log('après recherche dyslexie:', (await p.locator('[data-testid^="pedago-carte-"]').count()));
// ouvrir le lecteur
await p.locator('[data-testid="pedago-carte-V-07"]').click().catch(()=>{});
await p.waitForTimeout(1200);
const iframe = await p.locator('[data-testid="pedago-lecteur"] iframe').getAttribute('src').catch(()=>null);
console.log('iframe:', iframe);
await p.screenshot({ path: '/home/user/smoke-videos-lecteur.png' });
await p.locator('[data-testid="pedago-lecteur"] button[aria-label="Fermer"]').click().catch(()=>{});
await p.waitForTimeout(500);
// favori
await p.locator('[data-testid="pedago-recherche"]').fill('');
await p.waitForTimeout(400);
await p.locator('[data-testid="pedago-favori-B-01"]').click().catch(()=>{});
await p.locator('[data-testid="pedago-filtre-favoris"]').click().catch(()=>{});
await p.waitForTimeout(600);
console.log('favoris affichés:', await p.locator('[data-testid^="pedago-carte-"]').count());
console.log('erreurs JS:', errs.slice(0,3));
await b.close();
