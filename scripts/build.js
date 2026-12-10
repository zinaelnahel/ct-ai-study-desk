// Copies the static site into dist/ for Vercel. No bundling: the browser loads ES modules directly.
import {createHash} from 'node:crypto';
import {cp, mkdir, readdir, readFile, rm, writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist');

await rm(dist, {recursive: true, force: true});
await mkdir(path.join(dist, 'vendor'), {recursive: true});
await cp(path.join(root, 'web'), dist, {recursive: true});
await cp(path.join(root, 'src'), path.join(dist, 'src'), {recursive: true});
await cp(path.join(root, 'content'), path.join(dist, 'content'), {recursive: true});
for (const file of ['pdf.min.mjs', 'pdf.worker.min.mjs']) {
  await cp(path.join(root, 'node_modules', 'pdfjs-dist', 'build', file), path.join(dist, 'vendor', file));
}
await mkdir(path.join(dist, 'fonts'), {recursive: true});
for (const [pkg, file] of [['fredoka', 'fredoka-latin-wght-normal.woff2'], ['nunito', 'nunito-latin-wght-normal.woff2']]) {
  await cp(path.join(root, 'node_modules', '@fontsource-variable', pkg, 'files', file), path.join(dist, 'fonts', file));
}
await writeFile(path.join(dist, 'robots.txt'), 'User-agent: *\nAllow: /\n');

// Offline support: list every file and stamp the service worker with a hash of their contents.
const files = (await readdir(dist, {recursive: true, withFileTypes: true}))
  .filter(entry => entry.isFile() && !['sw.js', 'robots.txt', 'social-preview.jpg'].includes(entry.name))
  .map(entry => path.join(entry.parentPath ?? entry.path, entry.name)).sort();
const hash = createHash('sha256');
for (const file of files) hash.update(await readFile(file));
const urls = ['/', ...files.map(file => `/${path.relative(dist, file).split(path.sep).join('/')}`).filter(url => url !== '/index.html')];
const worker = await readFile(path.join(dist, 'sw.js'), 'utf8');
await writeFile(path.join(dist, 'sw.js'), worker.replace('__VERSION__', hash.digest('hex').slice(0, 12)).replace('__FILES__', () => JSON.stringify(urls)));
console.log('Built dist/');
