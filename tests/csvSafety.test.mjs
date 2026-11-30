import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { mkdtemp, rm, readFile } from 'node:fs/promises';

const tempDir = await mkdtemp(resolve(tmpdir(), 'msp-csv-safety-'));
const bundlePath = resolve(tempDir, 'csvSafety.mjs');
await build({
  entryPoints: ['src/utils/csvSafety.ts'],
  bundle: true,
  platform: 'node',
  format: 'esm',
  outfile: bundlePath,
  target: 'node20',
});
const { escapeSpreadsheetCsvCell } = await import(pathToFileURL(bundlePath).href);

test('les chaînes CSV qui peuvent être prises pour des formules sont forcées en texte', () => {
  for (const value of ['=1+1', '+SUM(A1:A2)', '-1+2', '@SUM(A1:A2)', '  \t=cmd']) {
    const escaped = escapeSpreadsheetCsvCell(value);
    assert.equal(escaped.startsWith('"\''), true, `${JSON.stringify(value)} doit commencer par apostrophe`);
    assert.equal(escaped.endsWith('"'), true, 'la cellule est entourée de guillemets CSV');
  }
});

test('l’échappement CSV conserve les guillemets et protège le bordereau de photos EducMaster', async () => {
  assert.equal(escapeSpreadsheetCsvCell('Nom "test", élève'), '"Nom ""test"", élève"');
  const source = await readFile(new URL('../src/utils/educMasterPhotos.ts', import.meta.url), 'utf8');
  assert.match(source, /escapeSpreadsheetCsvCell\(value\)/);
});

test.after(async () => {
  await rm(tempDir, { recursive: true, force: true });
});
