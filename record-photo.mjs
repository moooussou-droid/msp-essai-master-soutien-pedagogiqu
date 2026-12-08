import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';

const URL = 'http://127.0.0.1:8000/';
const IMG = '/home/user/videos/photo/candidat-a.jpg';
mkdirSync('/home/user/videos/photo/raw', { recursive: true });

const pause = (p, ms) => p.waitForTimeout(ms);

const browser = await chromium.launch();
const ctx = await browser.newContext({
  viewport: { width: 390, height: 844 },
  recordVideo: { dir: '/home/user/videos/photo/raw', size: { width: 390, height: 844 } },
});

/* ---------- préparation (page non filmée) ---------- */
const s = await ctx.newPage();
await s.goto(URL, { waitUntil: 'load' });
await s.evaluate(() => { localStorage.setItem('msp_guide_hidden_educmaster-photos-v67', 'true'); localStorage.setItem('msp_install_dismissed', 'true'); });
await pause(s, 500);
await s.getByRole('button', { name: /Commencer l.essai gratuit/i }).click();
await pause(s, 1200);
let d = s.getByRole('button', { name: /Ne plus afficher/ }).first();
if (await d.count()) await d.click();
await pause(s, 400);
await s.locator('button, a').filter({ hasText: /^\s*\+\s*Classe\s*$/ }).first().click();
await pause(s, 600);
const ins = s.locator('input'); const n = await ins.count(); let i = 0;
for (let k = 0; k < n; k++) {
  const el = ins.nth(k); const t = await el.getAttribute('type');
  if (t && !['text', ''].includes(t)) continue;
  const v = await el.inputValue().catch(() => ''); if (v) continue;
  await el.fill(i === 0 ? 'CM2 B' : 'EPP Cotonou Centre').catch(() => {}); i++;
}
for (const label of ['Primaire', 'CM2']) {
  const el = s.locator('button, label, div').filter({ hasText: new RegExp(`^\\s*${label}\\s*$`) }).first();
  if (await el.count()) await el.click({ force: true }).catch(() => {});
}
await s.locator('form').last().evaluate(f => f.requestSubmit()).catch(() => {});
await pause(s, 1200);
await s.locator('button, a').filter({ hasText: /Élèves/ }).first().click({ force: true });
await pause(s, 900);
d = s.getByRole('button', { name: /J.ai compris|Ne plus afficher/ }).first();
if (await d.count()) { await d.click({ force: true }); await pause(s, 300); }
const eleves = [
  ['104120183578', 'DOSSOU', 'Aline'],
  ['104120183579', 'MENSAH', 'Éric'],
  ['104120183580', 'KOFFI', 'Jean Paul'],
];
for (const [mat, nom, prenoms] of eleves) {
  await s.locator('header button').last().click({ force: true });
  await pause(s, 450);
  const f = s.locator('input[type="text"], input:not([type])');
  await f.nth(0).fill(mat); await f.nth(1).fill(nom); await f.nth(2).fill(prenoms);
  await s.getByRole('button', { name: /Ajouter l.élève/i }).click({ force: true });
  await pause(s, 600);
}
await s.close();

/* ---------- page filmée ---------- */
const p = await ctx.newPage();
p.on('dialog', async (d) => { await d.accept(); });
await p.goto(URL, { waitUntil: 'load' });
await p.waitForTimeout(1500);

await p.addStyleTag({ content: `
  #__cursor{position:fixed;z-index:99999;width:22px;height:22px;margin:-11px 0 0 -11px;border-radius:50%;
  background:rgba(220,38,38,.85);border:2px solid #fff;box-shadow:0 0 0 6px rgba(220,38,38,.18);
  pointer-events:none;left:-100px;top:-100px}
  #__cursor.__down{transform:scale(.72)}` });
await p.evaluate(() => {
  const c = document.createElement('div'); c.id = '__cursor'; document.body.appendChild(c);
  window.addEventListener('mousemove', (e) => { c.style.left = e.clientX + 'px'; c.style.top = e.clientY + 'px'; }, true);
  window.addEventListener('mousedown', () => c.classList.add('__down'), true);
  window.addEventListener('mouseup', () => c.classList.remove('__down'), true);
});

const att = (ms) => p.waitForTimeout(ms);
const move = async (x, y, steps = 20) => { await p.mouse.move(x, y, { steps }); await att(220); };
const centre = async (loc) => { const b = await loc.boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2]; };
const tap = async (loc, wait = 900) => {
  await loc.scrollIntoViewIfNeeded().catch(() => {});
  const [x, y] = await centre(loc);
  await move(x, y);
  await p.mouse.down(); await att(90); await p.mouse.up();
  await att(wait);
};
const wheel = async (dy, wait = 900) => { await p.mouse.wheel(0, dy); await att(wait); };

await att(2600);                                        // accueil
const carte = p.locator('button, a').filter({ hasText: /CM2 B/ }).first();
const [cx, cy] = await centre(carte);
await move(cx, cy);
await att(600);
await tap(carte, 1600);                                   // tableau de bord de la classe
await wheel(560, 1100);
await wheel(420, 1200);
const tuile = p.locator('a, button').filter({ hasText: /Photos EducMaster/ }).first();
await move(...await centre(tuile));
await att(700);
await tap(tuile, 2600);                                   // écran Photos EducMaster
await wheel(300, 1200);
await wheel(-260, 900);
await att(1200);

const eleve = p.locator('[data-testid^="educmaster-student"]').first().locator('button').first();
await tap(eleve, 1800);                                   // sélection de l'élève
await att(1000);
const champMat = p.locator('[data-testid="educmaster-matricule"]');
await champMat.scrollIntoViewIfNeeded().catch(() => {});
await move(...await centre(champMat));
await att(2200);                                        // lecture matricule + nom de fichier

const importer = p.getByRole('button', { name: /Importer une image/i });
await move(...await centre(importer));
await att(800);
const [chooser] = await Promise.all([p.waitForEvent('filechooser'), tap(importer, 600)]);
await chooser.setFiles(IMG);
await p.waitForSelector('[data-testid="identity-processed-preview"]', { timeout: 20000 });
await att(2200);
await wheel(260, 1200);                                   // aperçu + indicateurs
await att(1500);

const zoom = p.locator('[data-testid="identity-tolerance"]');
await zoom.scrollIntoViewIfNeeded().catch(() => {});
await att(1600);
const curseur = p.locator('input[type="range"]').nth(2);   // zoom
await move(...await centre(curseur));
await att(600);
await att(1200);

const enregistrer = p.locator('[data-testid="identity-save-photo"]');
await enregistrer.scrollIntoViewIfNeeded().catch(() => {});
await move(...await centre(enregistrer));
await att(900);
await tap(enregistrer, 2600);                             // enregistrement
await wheel(-900, 1200);
await wheel(-700, 1000);
await att(1800);                                        // fiche passée « prête »

const exportZip = p.locator('[data-testid="educmaster-export-zip"]');
await exportZip.scrollIntoViewIfNeeded().catch(() => {});
await move(...await centre(exportZip));
await att(900);
const [download] = await Promise.all([
  p.waitForEvent('download', { timeout: 20000 }).catch(() => null),
  tap(exportZip, 2600),
]);
await att(2400);
await move(195, 420, 24);
await att(2000);

await p.screenshot({ path: '/home/user/videos/photo/last-frame.png' });
const vid = p.video();
await ctx.close();
await vid.saveAs('/home/user/videos/photo/demo.webm');
const chemin = await vid.path().catch(() => 'demo.webm');
console.log('VIDEO:', chemin, 'téléchargement ZIP:', download ? 'ok' : 'aucun');
await browser.close();
