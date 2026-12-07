import { chromium, devices } from 'playwright';
const b = await chromium.launch();
const ctx = await b.newContext({ ...devices['Pixel 5'] });
const p = await ctx.newPage();
await p.addInitScript(() => localStorage.setItem('msp_install_dismissed','true'));
await p.goto('http://127.0.0.1:8000/', { waitUntil: 'networkidle' });
await p.waitForTimeout(2500);
const cands = await p.locator('button, a').evaluateAll(els => els.map(e => (e.textContent||'').trim()).filter(Boolean).slice(0,40));
console.log('boutons:', JSON.stringify(cands, null, 0).slice(0, 900));
const essai = p.locator('button, a').filter({ hasText: /essai|Essayer|Sans code|Découvrir|Continuer/i }).first();
if (await essai.count()) { await essai.click().catch(()=>{}); await p.waitForTimeout(2000); }
console.log('après essai, url:', p.url());
await p.goto('http://127.0.0.1:8000/videos-pedagogiques', { waitUntil: 'networkidle' });
await p.waitForTimeout(2500);
await p.evaluate(() => window.scrollTo(0,0));
await p.waitForTimeout(400);
console.log('h1:', await p.locator('h1').first().innerText().catch(()=>'—'));
const codes = await p.locator('[data-testid^="pedago-carte-"]').evaluateAll(els => els.slice(0,6).map(e => e.getAttribute('data-testid')));
console.log('6 premières cartes:', codes);
await p.screenshot({ path: '/home/user/smoke-videos-haut.png' });
if (codes.length) {
  await p.locator('[data-testid="pedago-carte-A-02"]').click().catch(()=>{});
  await p.waitForTimeout(700);
  const t = await p.locator('body').innerText();
  console.log('modale bientôt:', /Bientôt disponible/.test(t), '| vague:', /Vague de production n°/.test(t));
  await p.screenshot({ path: '/home/user/smoke-videos-bientot.png' });
}
await b.close();
