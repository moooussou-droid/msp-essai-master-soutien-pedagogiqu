import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { transform } from 'esbuild';

const source = await readFile(new URL('../src/utils/studentListPdf.ts', import.meta.url), 'utf8');
const { code } = await transform(source, { loader: 'ts', format: 'esm', target: 'node20' });
const pdfUrl = `data:text/javascript;base64,${Buffer.from(code).toString('base64')}`;
const pdfRoster = await import(pdfUrl);

test('le numéro d’ordre d’un tableau avec en-têtes reste hors du matricule', () => {
  const students = pdfRoster.parsePdfRosterTokens([
    { text: 'N°', x: 5, y: 10 },
    { text: 'Matricule', x: 40, y: 10 },
    { text: 'Nom', x: 130, y: 10 },
    { text: 'Prénoms', x: 230, y: 10 },
    { text: '1', x: 8, y: 25 },
    { text: '001234', x: 42, y: 25 },
    { text: 'AHOUANSOU', x: 130, y: 25 },
    { text: 'Mariam Aïcha', x: 230, y: 25 },
    { text: '2', x: 8, y: 40 },
    { text: '000560', x: 42, y: 40 },
    { text: 'KOFFI', x: 130, y: 40 },
    { text: 'Jean Paul', x: 230, y: 40 },
  ]);

  assert.deepEqual(students.map(({ matricule, nom, prenoms }) => ({ matricule, nom, prenoms })), [
    { matricule: '001234', nom: 'AHOUANSOU', prenoms: 'Mariam Aïcha' },
    { matricule: '000560', nom: 'KOFFI', prenoms: 'Jean Paul' },
  ]);
});

test('une ligne sans en-tête retire le rang avant de lire le matricule', () => {
  const students = pdfRoster.parsePdfRosterTokens([
    { text: '1.', x: 5, y: 10 },
    { text: '001234', x: 30, y: 10 },
    { text: 'AHOUANSOU', x: 120, y: 10 },
    { text: 'Mariam Aïcha', x: 230, y: 10 },
    { text: '(2)', x: 5, y: 25 },
    { text: '000560', x: 30, y: 25 },
    { text: 'KOFFI', x: 120, y: 25 },
    { text: 'Jean Paul', x: 230, y: 25 },
  ]);

  assert.deepEqual(students.map(({ matricule, nom, prenoms }) => ({ matricule, nom, prenoms })), [
    { matricule: '001234', nom: 'AHOUANSOU', prenoms: 'Mariam Aïcha' },
    { matricule: '000560', nom: 'KOFFI', prenoms: 'Jean Paul' },
  ]);
});
