import { chromium, devices } from 'playwright';
const b = await chromium.launch();
const ctx = await b.newContext({ ...devices['Pixel 5'] });
const p = await ctx.newPage();
await p.addInitScript(() => localStorage.setItem('msp_install_dismissed','true'));
await p.goto('http://127.0.0.1:8000/#/videos-pedagogiques', { waitUntil: 'networkidle' });
await p.waitForTimeout(2500);
await p.evaluate(() => window.scrollTo(0,0));
await p.waitForTimeout(400);
const codes = await p.locator('[data-testid^="pedago-carte-"]').evaluateAll(els => els.slice(0,6).map(e => e.getAttribute('data-testid')));
console.log('6 premières cartes:', codes);
await p.screenshot({ path: '/home/user/smoke-videos-haut.png' });
// carte "Bientôt"
await p.locator('[data-testid="pedago-carte-A-02"]').click();
await p.waitForTimeout(700);
const t = await p.locator('body').innerText();
console.log('modale bientôt:', /Bientôt disponible/.test(t), '| vague:', /Vague de production n°/.test(t));
await p.screenshot({ path: '/home/user/smoke-videos-bientot.png' });
await b.close();
