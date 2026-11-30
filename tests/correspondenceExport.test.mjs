import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import JSZip from 'jszip';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { mkdtemp, rm } from 'node:fs/promises';

const tempDir = await mkdtemp(resolve(tmpdir(), 'msp-correspondence-'));
const bundlePath = resolve(tempDir, 'correspondenceExport.mjs');
await build({
  entryPoints: ['src/utils/correspondenceExport.ts'],
  bundle: true,
  platform: 'node',
  format: 'esm',
  outfile: bundlePath,
  target: 'node20',
});
const { exportCorrespondanceDocx } = await import(pathToFileURL(bundlePath).href);

const baseDoc = {
  templateLabel: 'Information', parentName: 'Parent', studentName: 'Élève',
  className: 'CE1', date: '2026-10-11', school: 'École', body: 'Message',
};

async function makeDocx(logoDataUrl) {
  let blob = null;
  const oldUrl = globalThis.URL;
  const oldDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
  const oldSetTimeout = globalThis.setTimeout;
  globalThis.URL = Object.assign(Object.create(oldUrl), {
    createObjectURL: (value) => { blob = value; return 'blob:test'; },
    revokeObjectURL: () => {},
  });
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: {
      createElement: () => ({ href: '', download: '', rel: '', style: {}, click() {} }),
      body: { appendChild() {}, removeChild() {} },
    },
  });
  globalThis.setTimeout = (callback) => { callback(); return 0; };
  try {
    await exportCorrespondanceDocx({ ...baseDoc, logoDataUrl });
  } finally {
    globalThis.URL = oldUrl;
    globalThis.setTimeout = oldSetTimeout;
    if (oldDocument) Object.defineProperty(globalThis, 'document', oldDocument);
    else delete globalThis.document;
  }
  assert.ok(blob instanceof Blob);
  return JSZip.loadAsync(await blob.arrayBuffer());
}

test('le DOCX intègre un logo PNG valide', async () => {
  const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  const zip = await makeDocx(`data:image/png;base64,${png}`);
  assert.ok(zip.file('word/media/image1.png'));
  assert.match(await zip.file('[Content_Types].xml').async('string'), /image\/png/);
});

test('le DOCX ignore le SVG actif et les données PNG qui ne correspondent pas à une signature PNG', async () => {
  const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>').toString('base64');
  const svgZip = await makeDocx(`data:image/svg+xml;base64,${svg}`);
  assert.equal(svgZip.file('word/media/image1.svg'), null);
  assert.doesNotMatch(await svgZip.file('[Content_Types].xml').async('string'), /image\/svg\+xml/);

  const spoofedPngZip = await makeDocx(`data:image/png;base64,${Buffer.from('<script>alert(1)</script>').toString('base64')}`);
  assert.equal(spoofedPngZip.file('word/media/image1.png'), null);
});

test.after(async () => {
  await rm(tempDir, { recursive: true, force: true });
});
