import { chromium, devices } from 'playwright';
const b = await chromium.launch();
const ctx = await b.newContext({ ...devices['Pixel 5'] });
const p = await ctx.newPage();
await p.addInitScript(() => {
  const now = Date.now();
  localStorage.setItem('msp_install_dismissed', 'true');
  localStorage.setItem('msp_trial', JSON.stringify({ startedAt: now, expiresAt: now + 3600000, name: 'TEST', lastSeenAt: now }));
});
await p.goto('http://127.0.0.1:8000/#/videos-pedagogiques', { waitUntil: 'networkidle' });
await p.waitForTimeout(4500);
await p.evaluate(() => window.scrollTo(0,0));
await p.waitForTimeout(800);
const imgs = await p.locator('article img').evaluateAll(els => els.slice(0,4).map(e => ({w: e.naturalWidth, h: e.naturalHeight, vis: getComputedStyle(e).display})));
console.log('vignettes:', JSON.stringify(imgs));
await p.screenshot({ path: '/home/user/smoke-videos-vignettes.png' });
await b.close();
