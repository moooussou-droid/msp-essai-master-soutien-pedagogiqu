/**
 * L'en-tête d'un PDF de liste (école, classe, année, période, enseignant,
 * consignes) doit être TOTALEMENT ignoré : seuls les élèves du tableau sont lus.
 *
 * Exécution : node tests/pdfEnteteIgnoree.test.mjs
 */
import { build } from 'esbuild';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const outfile = join(mkdtempSync(join(tmpdir(), 'msp-pdf-')), 'bundle.mjs');

const entry = `
import { parsePdfRosterTokens } from './src/utils/studentListPdf';

const withColumns = [
  ['RÉPUBLIQUE DU BÉNIN'],
  ['MINISTÈRE DES ENSEIGNEMENTS MATERNELS ET PRIMAIRES'],
  ['École Primaire Publique AKPAKPA'],
  ['Classe : CM2 A'],
  ['Année scolaire : 2026-2027'],
  ['2ème Trimestre'],
  ['Effectif : 32 élèves'],
  ['Enseignant : M. DOSSOU'],
  ['N°', 'Matricule', 'Nom', 'Prénoms', 'Sexe'],
  ['1', '001', 'ADJOVI', 'Marie', 'F'],
  ['2', '002', 'KOFFI', 'Jean', 'M'],
];
const noColumns = [
  ['COMPLEXE SCOLAIRE LES PALMIERS'],
  ['Classe de CE1 B'],
  ['Année scolaire 2025/2026'],
  ['1er Trimestre'],
  ['Directeur : M. SOSSOU'],
  ['HOUNKPATIN', 'Alice', 'F'],
  ['DOSSOU', 'Bertin', 'M'],
];
const toTokens = rows => rows.flatMap((cells, rowIndex) => cells.map((text, i) => ({ text, x: i * 90, y: rowIndex * 20 })));

export const result = {
  withColumns: parsePdfRosterTokens(toTokens(withColumns)),
  noColumns: parsePdfRosterTokens(toTokens(noColumns)),
};
`;

await build({
  stdin: { contents: entry, resolveDir: process.cwd(), loader: 'ts', sourcefile: 'entry.ts' },
  bundle: true, platform: 'node', format: 'esm', outfile,
  external: ['pdfjs-dist', 'tesseract.js', 'exceljs'], logLevel: 'error',
});

const { result } = await import(`file://${outfile}`);
const checks = [];
const check = (name, ok, detail = '') => checks.push({ name, ok: Boolean(ok), detail });
const names = list => list.map(s => s.nom).join(',');

check('tableau avec colonnes : 2 élèves', result.withColumns.length === 2, names(result.withColumns));
check('aucune ligne d’en-tête retenue', !result.withColumns.some(s => /REPUBLIQUE|MINISTERE|ECOLE|CLASSE|ANNEE|TRIMESTRE|EFFECTIF|ENSEIGNANT/i.test(s.rawLine)), names(result.withColumns));
check('noms et prénoms corrects', result.withColumns.map(s => `${s.nom} ${s.prenoms}`).join('|') === 'ADJOVI Marie|KOFFI Jean');
check('matricules lus', result.withColumns.map(s => s.matricule).join(',') === '001,002', result.withColumns.map(s => s.matricule).join(','));
check('sexe déduit', result.withColumns.map(s => s.sexe).join('') === 'FM');
check('sans en-tête de colonnes : 2 élèves', result.noColumns.length === 2, names(result.noColumns));
check('bloc administratif ignoré', !result.noColumns.some(s => /COMPLEXE|CLASSE|ANNEE|TRIMESTRE|DIRECTEUR/i.test(s.rawLine)), names(result.noColumns));
check('noms sans colonnes corrects', result.noColumns.map(s => `${s.nom} ${s.prenoms}`).join('|') === 'HOUNKPATIN Alice|DOSSOU Bertin', names(result.noColumns));

let failed = 0;
for (const item of checks) {
  console.log(`${item.ok ? '✅' : '❌'} ${item.name}${item.detail ? ` — ${item.detail}` : ''}`);
  if (!item.ok) failed++;
}
console.log(`\n${checks.length - failed}/${checks.length} vérifications réussies`);
if (failed) process.exit(1);
