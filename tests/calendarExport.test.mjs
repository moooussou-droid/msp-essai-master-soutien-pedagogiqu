import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { JSDOM } from 'jsdom';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { createRequire } from 'node:module';

const tempDir = await mkdtemp(resolve(tmpdir(), 'msp-calendar-export-'));
const bundlePath = resolve(tempDir, 'calendarExport.cjs');
await build({
  entryPoints: ['src/utils/calendarExport.ts'],
  bundle: true,
  platform: 'node',
  format: 'cjs',
  outfile: bundlePath,
  target: 'node20',
});
const requireFromBundle = createRequire(bundlePath);
const { buildCalendarCsv, escapeCalendarCsvCell, renderCalendarPrintDocument } = requireFromBundle(bundlePath);

const labels = { examen: 'Examen / Évaluation', ferie: 'Jour férié' };

test('l’export imprimable conserve les champs hostiles comme texte, sans créer de balise active', () => {
  const dom = new JSDOM('<!doctype html><html><head></head><body></body></html>');
  const payload = '</td><script>window.pwned=1</script><img src=x onerror=alert(1)>';
  renderCalendarPrintDocument(dom.window.document, [{
    date: payload,
    type: 'examen',
    title: payload,
    note: `${payload} & "note"`,
  }], labels);

  const doc = dom.window.document;
  assert.equal(doc.title, 'Calendrier académique');
  assert.equal(doc.documentElement.lang, 'fr');
  assert.equal(doc.querySelectorAll('tbody tr').length, 1);
  assert.deepEqual([...doc.querySelectorAll('tbody tr td')].map((cell) => cell.textContent), [
    payload,
    'Examen / Évaluation',
    payload,
    `${payload} & "note"`,
  ]);
  assert.equal(doc.querySelector('script'), null);
  assert.equal(doc.querySelector('img'), null);
  assert.equal(doc.querySelector('iframe'), null);
});

test('les types inconnus importés reçoivent un libellé inerte', () => {
  const dom = new JSDOM('<!doctype html><html><head></head><body></body></html>');
  renderCalendarPrintDocument(dom.window.document, [{
    date: '2026-01-01', type: '<script>alert(1)</script>', title: 'Événement',
  }], labels);
  assert.equal(dom.window.document.querySelector('tbody tr td:nth-child(2)').textContent, 'Autre');
  assert.equal(dom.window.document.querySelector('script'), null);
});

test('les exports CSV neutralisent les formules Excel/Calc et gardent le quoting', () => {
  const formula = '=HYPERLINK("https://evil.example","ouvrir")';
  const whitespaceFormula = '\t@SUM(1,1)';
  const csv = buildCalendarCsv([{
    date: '2026-01-01', type: 'examen', title: formula, note: whitespaceFormula,
  }], labels);

  assert.match(csv, /;"'=HYPERLINK\(""https:\/\/evil\.example"",""ouvrir""\)";/);
  assert.ok(csv.includes(`"'${whitespaceFormula}"`));
  assert.equal(escapeCalendarCsvCell('texte; séparateur'), '"texte; séparateur"');
  assert.equal(escapeCalendarCsvCell('une "citation"'), '"une ""citation"""');
});

test.after(async () => {
  await rm(tempDir, { recursive: true, force: true });
});
