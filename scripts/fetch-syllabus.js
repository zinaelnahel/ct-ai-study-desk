// Downloads the official CT-AI v2.0 syllabus for the test suite and checks it by content.
// The file is saved to .syllabus/ (git-ignored) and is never committed or deployed.
import {mkdir, writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import {extractPages} from '../src/pdf-text.js';
import {checkEdition} from '../src/syllabus.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const url = process.env.SYLLABUS_URL;
if (!url) {
  console.error('Set SYLLABUS_URL to the official download link of the CT-AI v2.0 syllabus PDF (istqb.org).');
  process.exit(1);
}
const response = await fetch(url);
if (!response.ok) throw new Error(`Download failed: ${response.status}`);
const data = new Uint8Array(await response.arrayBuffer());
const document = await pdfjs.getDocument({data: data.slice(), useSystemFonts: true, isEvalSupported: false}).promise;
const problems = checkEdition(await extractPages(document));
if (problems.length) throw new Error(`Downloaded file is not the expected syllabus: ${problems.join('; ')}`);
await mkdir(path.join(root, '.syllabus'), {recursive: true});
await writeFile(path.join(root, '.syllabus', 'ISTQB_CTAI_Syllabus_v2.0.pdf'), data);
console.log('Official syllabus downloaded and verified.');
