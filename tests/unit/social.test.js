// The picture and text shown when someone shares the site.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile, stat} from 'node:fs/promises';

test('sharing the site shows a title, a description and an existing picture', async () => {
  const html = await readFile(new URL('../../web/index.html', import.meta.url), 'utf8');
  const meta = name => new RegExp(`property="og:${name}" content="([^"]+)"`).exec(html)?.[1];
  for (const name of ['title', 'description', 'url', 'image']) assert.ok(meta(name), `og:${name} is missing`);
  assert.match(meta('image'), /^https:\/\//, 'the picture needs a full address');
  const {size} = await stat(new URL(`../../web${new URL(meta('image')).pathname}`, import.meta.url));
  assert.ok(size > 10_000 && size < 5_000_000);
});
