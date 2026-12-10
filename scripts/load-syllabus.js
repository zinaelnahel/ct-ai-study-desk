// Loads the official syllabus PDF in Node for tests and tooling.
// The PDF is never committed: set SYLLABUS_PDF or place it at .syllabus/ISTQB_CTAI_Syllabus_v2.0.pdf.
import {readFile} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import {extractPages} from '../src/pdf-text.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export function syllabusPath() {
  const candidates = [process.env.SYLLABUS_PDF, path.join(root, '.syllabus', 'ISTQB_CTAI_Syllabus_v2.0.pdf')].filter(Boolean);
  return candidates.find(candidate => existsSync(candidate)) ?? null;
}

let cached;
export async function loadSyllabusPages() {
  if (cached) return cached;
  const file = syllabusPath();
  if (!file) {
    throw new Error('Official syllabus PDF not found. Run `npm run fetch-syllabus` or set SYLLABUS_PDF.');
  }
  const data = new Uint8Array(await readFile(file));
  const document = await pdfjs.getDocument({data, useSystemFonts: true, isEvalSupported: false}).promise;
  cached = await extractPages(document);
  return cached;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const pages = await loadSyllabusPages();
  const wanted = process.argv.slice(2).map(Number);
  for (const page of pages.filter(item => !wanted.length || wanted.includes(item.page))) {
    console.log(`=== page ${page.page} ===\n${page.text}`);
  }
}
