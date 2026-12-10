// Local server for end-to-end tests: serves dist/ with the production security headers from vercel.json
// and the real /api/explain handler, wired to a fake model that quotes the first passage it receives.
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createExplainHandler} from '../../lib/explain-service.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const dist = path.join(root, 'dist');
const vercel = JSON.parse(await readFile(path.join(root, 'vercel.json'), 'utf8'));
const securityHeaders = Object.fromEntries(vercel.headers[0].headers.map(({key, value}) => [key, value]));
const TYPES = {'.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.txt': 'text/plain', '.json': 'application/json'};

const fakeModel = async messages => {
  const source = /\[S1\][^\n]*\n([^\n]+)/.exec(messages[1].content)?.[1] ?? '';
  const quote = source.split(/\s+/).slice(0, 8).join(' ');
  return JSON.stringify({answer: 'Test explanation in plain words.', citations: [{source: 'S1', quote}]});
};
const explain = createExplainHandler({model: process.env.E2E_NO_MODEL ? undefined : fakeModel});

const server = createServer(async (request, response) => {
  const url = new URL(request.url, 'http://localhost');
  for (const [key, value] of Object.entries(securityHeaders)) response.setHeader(key, value);
  if (url.pathname === '/api/explain') {
    const body = request.method === 'POST' ? await new Promise(resolve => { const parts = []; request.on('data', part => parts.push(part)); request.on('end', () => resolve(Buffer.concat(parts))); }) : undefined;
    const result = await explain(new Request(url, {method: request.method, headers: request.headers, body}));
    response.writeHead(result.status, Object.fromEntries(result.headers));
    response.end(Buffer.from(await result.arrayBuffer()));
    return;
  }
  const file = path.join(dist, url.pathname === '/' ? 'index.html' : path.normalize(url.pathname));
  if (!file.startsWith(dist)) { response.writeHead(403).end(); return; }
  try {
    const data = await readFile(file);
    response.writeHead(200, {'Content-Type': TYPES[path.extname(file)] ?? 'application/octet-stream'});
    response.end(data);
  } catch {
    response.writeHead(404).end('Not found');
  }
});
server.listen(Number(process.env.PORT ?? 4173), () => console.log('e2e server ready'));
