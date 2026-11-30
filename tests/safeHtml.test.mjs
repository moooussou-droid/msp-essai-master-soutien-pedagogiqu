import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { JSDOM } from 'jsdom';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { mkdtemp, rm } from 'node:fs/promises';

const tempDir = await mkdtemp(resolve(tmpdir(), 'msp-safe-html-'));
const bundlePath = resolve(tempDir, 'safeHtml.mjs');
await build({
  entryPoints: ['src/utils/safeHtml.ts'],
  bundle: true,
  platform: 'node',
  format: 'esm',
  outfile: bundlePath,
  target: 'node20',
});
const { escapeHtmlText, sanitizeHtmlFragment, sanitizePrintDocument } = await import(pathToFileURL(bundlePath).href);
const dom = new JSDOM('', { url: 'https://msp.example.test/' });
const previousParser = Object.getOwnPropertyDescriptor(globalThis, 'DOMParser');
Object.defineProperty(globalThis, 'DOMParser', { configurable: true, value: dom.window.DOMParser });

test('les fragments HTML de l’éditeur gardent la mise en forme et suppriment les vecteurs actifs', () => {
  const clean = sanitizeHtmlFragment(
    '<h2 onclick="alert(1)">Compte rendu</h2>' +
    '<p><strong style="color: red; background-image: url(https://evil.test/x)">Texte</strong>' +
    '<img src="x" onerror="alert(2)"></p>' +
    '<a href="java&#x73;cript:alert(3)" onclick="alert(4)">lien hostile</a>' +
    '<a href="https://example.test/" target="_blank">lien sûr</a>' +
    '<script>localStorage.clear()</script><iframe srcdoc="<script>alert(5)</script>"></iframe>',
  );

  assert.match(clean, /<h2>Compte rendu<\/h2>/);
  assert.match(clean, /<strong style="color: red">Texte<\/strong>/);
  assert.match(clean, /rel="noopener noreferrer"/);
  assert.doesNotMatch(clean, /onclick|onerror|javascript:|<script|<iframe|background-image|localStorage/);
});

test('les fenêtres imprimables retirent scripts, iframes et gestionnaires sans perdre le style sûr', () => {
  const html = `<!doctype html><html><head><meta charset="utf-8">
    <title>Rapport</title><style>body{font-family:Arial;color:#111}@media print{body{padding:0}}</style>
    <script>window.opener.localStorage.clear()</script></head>
    <body><h1 onmouseover="alert(1)">Rapport</h1>
      <table><tr><td>Valeur</td></tr></table>
      <a href="javascript:alert(2)">danger</a><iframe src="https://evil.test"></iframe>
      <img src="data:image/svg+xml;charset=utf-8,%3Csvg%3E" onload="alert(3)" alt="illustration">
    </body></html>`;
  const clean = sanitizePrintDocument(html);

  assert.match(clean, /<style>body\{font-family:Arial;color:#111\}@media print/);
  assert.match(clean, /<table>/);
  assert.match(clean, /illustration/);
  assert.doesNotMatch(clean, /<script|<iframe|onmouseover|onload|javascript:|localStorage\.clear|data:image\/svg\+xml/i);
});

test('les images SVG de données non fiables sont refusées, les images raster restent permises', () => {
  const svg = sanitizeHtmlFragment('<img src="data:image/svg+xml;charset=utf-8,%3Csvg%20onload%3Dalert(1)%3E" alt="diagramme">');
  assert.equal(svg, 'diagramme');

  const raster = sanitizeHtmlFragment('<img src="data:image/png;base64,AAAA" alt="logo">');
  assert.match(raster, /<img src="data:image\/png;base64,AAAA" alt="logo">/);
});

test('les styles imprimables rejettent aussi les fonctions réseau obfusquées', () => {
  const attacks = [
    '@import url("https://evil.test/a.css");',
    'body{background-image:u/**/rl("https://evil.test/pixel")}',
    String.raw`@\69mport url("https://evil.test/a.css");`,
    'body{background-image:image-set("https://evil.test/a.png" 1x)}',
  ];
  for (const css of attacks) {
    const clean = sanitizePrintDocument(`<!doctype html><html><head><style>${css}</style></head><body>Texte</body></html>`);
    assert.doesNotMatch(clean, /<style>/i, css);
  }
  const safe = sanitizePrintDocument('<!doctype html><html><head><style>body{color:#111}@media print{body{padding:0}}</style></head><body>Texte</body></html>');
  assert.match(safe, /<style>body\{color:#111\}@media print/);
});

test('les chaînes de texte échappent les délimiteurs HTML', () => {
  assert.equal(escapeHtmlText('<tag attr="x"> &'), '&lt;tag attr=&quot;x&quot;&gt; &amp;');
});

test.after(async () => {
  if (previousParser) Object.defineProperty(globalThis, 'DOMParser', previousParser);
  else delete globalThis.DOMParser;
  dom.window.close();
  await rm(tempDir, { recursive: true, force: true });
});
