/**
 * Vérifie la lecture de l'en-tête d'un PDF de liste d'élèves (école, classe,
 * année, période, enseignant, effectif) et le fait que les lignes d'en-tête ne
 * soient plus prises pour des élèves.
 *
 * Exécution : node tests/pdfHeader.test.mjs
 */
import { build } from 'esbuild';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const outdir = mkdtempSync(join(tmpdir(), 'msp-pdf-'));
const outfile = join(outdir, 'bundle.mjs');

const entry = `
import { parsePdfHeader, parsePdfRosterTokens } from './src/utils/studentListPdf';

const rows = [
  ['RÉPUBLIQUE DU BÉNIN'],
  ['MINISTÈRE DES ENSEIGNEMENTS MATERNELS ET PRIMAIRES'],
  ['École Primaire Publique AKPAKPA'],
  ['Classe : CM2 A'],
  ['Année scolaire : 2026-2027'],
  ['2ème Trimestre'],
  ['Effectif : 32 élèves'],
  ['Enseignant : M. DOSSOU'],
  ['N°', 'Nom', 'Prénoms', 'Sexe'],
  ['1', 'ADJOVI', 'Marie', 'F'],
  ['2', 'KOFFI', 'Jean', 'M'],
];
const tokens = rows.flatMap((cells, rowIndex) => cells.map((text, i) => ({ text, x: i * 90, y: rowIndex * 20 })));

// Deuxième cas : pas d'en-tête de colonnes, mais un bloc administratif.
const freeRows = [
  ['COMPLEXE SCOLAIRE LES PALMIERS'],
  ['Classe de CE1 B'],
  ['Année scolaire 2025/2026'],
  ['1er Trimestre'],
  ['DOSSIER', 'HOUNKPATIN', 'Alice', 'F'],
  ['DOSSOU', 'Bertin', 'M'],
];
const freeTokens = freeRows.flatMap((cells, rowIndex) => cells.map((text, i) => ({ text, x: i * 90, y: rowIndex * 20 })));

export const result = {
  header: parsePdfHeader(tokens),
  students: parsePdfRosterTokens(tokens),
  freeHeader: parsePdfHeader(freeTokens),
  freeStudents: parsePdfRosterTokens(freeTokens),
};
`;

await build({
  stdin: { contents: entry, resolveDir: process.cwd(), loader: 'ts', sourcefile: 'entry.ts' },
  bundle: true,
  platform: 'node',
  format: 'esm',
  outfile,
  external: ['pdfjs-dist', 'tesseract.js', 'exceljs'],
  logLevel: 'error',
});

const { result } = await import(`file://${outfile}`);
const checks = [];
const check = (name, condition, detail = '') => checks.push({ name, ok: Boolean(condition), detail });

check('école lue', result.header.school === 'École Primaire Publique AKPAKPA', result.header.school);
check('classe lue', result.header.className === 'CM2 A', result.header.className);
check('année lue', result.header.schoolYear === '2026-2027', result.header.schoolYear);
check('période normalisée', result.header.sequence === '2e Trimestre', result.header.sequence);
check('enseignant lu', result.header.teacher === 'M. DOSSOU', result.header.teacher);
check('effectif lu', result.header.effectif === '32', result.header.effectif);
check('lignes brutes conservées', result.header.rawLines.length === 8, String(result.header.rawLines.length));
check('aucune ligne d’en-tête prise pour un élève', result.students.length === 2, JSON.stringify(result.students.map(s => s.nom)));
check('noms corrects', result.students.map(s => `${s.nom} ${s.prenoms}`).join('|') === 'ADJOVI Marie|KOFFI Jean');
check('sexe déduit', result.students.map(s => s.sexe).join('') === 'FM');
check('école (sans en-tête de colonnes)', result.freeHeader.school === 'COMPLEXE SCOLAIRE LES PALMIERS', result.freeHeader.school);
check('année avec barre oblique', result.freeHeader.schoolYear === '2025-2026', result.freeHeader.schoolYear);
check('classe « Classe de CE1 B »', result.freeHeader.className === 'CE1 B', result.freeHeader.className);
check('période « 1er Trimestre »', result.freeHeader.sequence === '1er Trimestre', result.freeHeader.sequence);
// « DOSSIER HOUNKPATIN Alice F » : DOSSIER est une colonne de référence, pas un nom.
check('élèves sans en-tête de colonnes', result.freeStudents.length === 1
  && result.freeStudents[0].nom === 'DOSSOU', JSON.stringify(result.freeStudents.map(s => s.nom)));

let failed = 0;
for (const item of checks) {
  console.log(`${item.ok ? '✅' : '❌'} ${item.name}${item.detail ? ` — ${item.detail}` : ''}`);
  if (!item.ok) failed++;
}
console.log(`\n${checks.length - failed}/${checks.length} vérifications réussies`);
if (failed) process.exit(1);
