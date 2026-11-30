import test from 'node:test';
import assert from 'node:assert/strict';
import 'fake-indexeddb/auto';
import JSZip from 'jszip';
import { build } from 'esbuild';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const tempDir = mkdtempSync(join(process.cwd(), '.tmp-prep-fiche-transfer-'));
writeFileSync(join(tempDir, 'package.json'), '{"type":"commonjs"}');
await build({
  entryPoints: [
    'src/utils/prepFicheTransfer.ts',
    'src/utils/prepFiches.ts',
    'src/utils/rasterImageSafety.ts',
  ],
  outbase: 'src/utils',
  outdir: tempDir,
  bundle: false,
  platform: 'node',
  format: 'cjs',
  target: 'node20',
});
const requireFromBundle = createRequire(join(tempDir, 'prepFicheTransfer.js'));
const transfer = requireFromBundle('./prepFicheTransfer.js');
const prepFiches = requireFromBundle('./prepFiches.js');

const pngBytes = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const baseFiche = {
  classe: 'CE1', matiere: 'Mathématiques', titre: 'Fiche de test',
  pages: [{ dataUrl: `data:image/png;base64,${pngBytes.toString('base64')}`, w: 1, h: 1 }],
  pageCount: 1, published: true, createdAt: 1,
};

function makeManifest({ id = 'received-1', mimeType = 'image/png', path = 'pages/received-1/page-0001.png', bytes = pngBytes } = {}) {
  return {
    format: 'msp-prep-fiches-transfer',
    version: 1,
    publisherId: 'master-soutien-pedagogique',
    exportedAt: new Date(0).toISOString(),
    fiches: [{
      id, classe: 'CE1', matiere: 'Mathématiques', titre: 'Fiche reçue',
      pages: [{ path, w: 1, h: 1, mimeType, size: bytes.length }],
      pageCount: 1, published: true, createdAt: 1,
    }],
  };
}

async function makeArchive(manifest, pagePath, bytes) {
  const zip = new JSZip();
  zip.file('manifest.json', JSON.stringify(manifest));
  if (pagePath && bytes) zip.file(pagePath, bytes);
  return zip.generateAsync({ type: 'nodebuffer', compression: 'STORE' });
}

function fileLike(bytes) {
  return {
    size: bytes.length,
    arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
  };
}

const deletedIds = new Set();

test('l’export ZIP conserve une page raster dont la signature correspond au MIME', async () => {
  const fiche = { ...baseFiche, id: 'export-valid' };
  deletedIds.add(fiche.id);
  await prepFiches.savePrepFiche(fiche);

  const result = await transfer.exportPublishedPrepFichesArchive();
  const zip = await JSZip.loadAsync(await result.blob.arrayBuffer());
  const manifest = JSON.parse(await zip.file('manifest.json').async('text'));
  const page = manifest.fiches.find((item) => item.id === fiche.id).pages[0];
  assert.equal(page.mimeType, 'image/png');
  assert.equal(page.path, 'pages/export-valid/page-0001.png');
  assert.deepEqual(await zip.file(page.path).async('nodebuffer'), pngBytes);
});

test('l’export ZIP refuse les pages SVG historiques et les fichiers qui usurpent le MIME PNG', async () => {
  const svgFiche = {
    ...baseFiche,
    id: 'export-svg',
    pages: [{ dataUrl: `data:image/svg+xml;base64,${Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>').toString('base64')}`, w: 1, h: 1 }],
  };
  const spoofedFiche = {
    ...baseFiche,
    id: 'export-spoofed-png',
    pages: [{ dataUrl: `data:image/png;base64,${Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>').toString('base64')}`, w: 1, h: 1 }],
  };
  deletedIds.add(svgFiche.id);
  deletedIds.add(spoofedFiche.id);
  await prepFiches.savePrepFiche(svgFiche);
  await prepFiches.savePrepFiche(spoofedFiche);

  await assert.rejects(transfer.exportPublishedPrepFichesArchive(), /format raster autorisé|ne correspond pas à son type annoncé/i);
});

test('l’import ZIP refuse les SVG, les MIME inconnus et les fichiers PNG à fausse signature sans toucher aux fiches locales', async () => {
  const local = { ...baseFiche, id: 'local-keep', published: false };
  deletedIds.add(local.id);
  await prepFiches.savePrepFiche(local);
  const beforeIds = (await prepFiches.getAllPrepFiches()).map((fiche) => fiche.id).sort();
  let confirmCalls = 0;

  const svgBytes = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
  const svgManifest = makeManifest({
    mimeType: 'image/svg+xml',
    path: 'pages/received-1/page-0001.svg',
    bytes: svgBytes,
  });
  const svgArchive = await makeArchive(svgManifest, 'pages/received-1/page-0001.svg', svgBytes);
  await assert.rejects(
    transfer.importPrepFichesArchive(fileLike(svgArchive), () => { confirmCalls++; return true; }),
    /fiche invalide|format de transfert/i,
  );

  const unknownManifest = makeManifest({ mimeType: 'image/x-unknown' });
  const unknownArchive = await makeArchive(unknownManifest, 'pages/received-1/page-0001.png', pngBytes);
  await assert.rejects(
    transfer.importPrepFichesArchive(fileLike(unknownArchive)),
    /fiche invalide|format de transfert/i,
  );

  const spoofedManifest = makeManifest({ bytes: svgBytes });
  const spoofedArchive = await makeArchive(spoofedManifest, 'pages/received-1/page-0001.png', svgBytes);
  await assert.rejects(
    transfer.importPrepFichesArchive(fileLike(spoofedArchive), () => { confirmCalls++; return true; }),
    /ne correspond pas|format raster/i,
  );

  assert.equal(confirmCalls, 0, 'aucun écran de confirmation pour un paquet rejeté');
  assert.deepEqual((await prepFiches.getAllPrepFiches()).map((fiche) => fiche.id).sort(), beforeIds);
});

test('l’import ZIP accepte un PNG valide et le conserve sous un type canonique', async () => {
  const archive = await makeArchive(makeManifest(), 'pages/received-1/page-0001.png', pngBytes);
  const oldFileReader = globalThis.FileReader;
  globalThis.FileReader = class {
    result = null;
    error = null;
    onload = null;
    onerror = null;
    readAsDataURL(blob) {
      blob.arrayBuffer().then((buffer) => {
        this.result = `data:${blob.type || 'application/octet-stream'};base64,${Buffer.from(buffer).toString('base64')}`;
        this.onload?.();
      }).catch((error) => { this.error = error; this.onerror?.(); });
    }
  };
  try {
    const result = await transfer.importPrepFichesArchive(fileLike(archive), () => true);
    assert.equal(result.cancelled, false);
    assert.equal(result.added, 1);
    const imported = await prepFiches.getAllPrepFiches();
    const received = imported.find((fiche) => fiche.id === 'received-1');
    assert.ok(received);
    assert.match(received.pages[0].dataUrl, /^data:image\/png;base64,/);
    assert.deepEqual(Buffer.from(received.pages[0].dataUrl.split(',')[1], 'base64'), pngBytes);
    deletedIds.add('received-1');
  } finally {
    if (oldFileReader === undefined) delete globalThis.FileReader;
    else globalThis.FileReader = oldFileReader;
  }
});

test('l’éditeur refuse les fichiers SVG et les contenus qui ne correspondent pas au MIME annoncé', async () => {
  const svgFile = {
    type: 'image/svg+xml', name: 'illustration.svg', size: 20,
    slice() { throw new Error('le SVG doit être refusé avant lecture'); },
  };
  await assert.rejects(prepFiches.extractPages([svgFile]), /Format d’image non pris en charge/i);

  const fakePng = {
    type: 'image/png', name: 'illustration.png', size: 32,
    slice() {
      const bytes = Buffer.from('<svg onload="alert(1)"></svg>');
      return { arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) };
    },
  };
  await assert.rejects(prepFiches.extractPages([fakePng]), /n’est pas une image raster/i);
});

test.after(async () => {
  for (const id of deletedIds) {
    try { await prepFiches.deletePrepFiche(id); } catch { /* base de test */ }
  }
  rmSync(tempDir, { recursive: true, force: true });
});
