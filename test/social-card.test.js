import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { assets } from '../scripts/assets.mjs';

test('social crawlers get matching Open Graph and X metadata plus a public PNG without JavaScript', async () => {
  const head = (await readFile(new URL('../public/index.html', import.meta.url), 'utf8')).split(
    '</head>',
  )[0];
  const fields = new Map(
    [
      ...head.matchAll(/<meta\s+(?:property|name)="((?:og|twitter):[^"]+)"\s+content="([^"]+)"/g),
    ].map(([, key, value]) => [key, value]),
  );
  const root = 'https://freshexport.escvt.com/';
  assert.equal(fields.get('og:url'), root);
  assert.equal(fields.get('og:type'), 'website');
  assert.equal(fields.get('twitter:card'), 'summary_large_image');
  for (const field of ['title', 'description', 'image', 'image:alt']) {
    assert.ok(fields.get('og:' + field), field);
    assert.equal(fields.get('og:' + field), fields.get('twitter:' + field));
  }
  const image = new URL(fields.get('og:image'));
  assert.equal(image.origin, new URL(root).origin);
  assert.equal(fields.get('og:image:type'), 'image/png');
  const path = assets.get(image.pathname.slice(1));
  assert.ok(path);
  const png = await readFile(new URL('../' + path, import.meta.url));
  assert.deepEqual([...png.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
  for (const [label, offset, value] of [
    ['width', 16, 1200],
    ['height', 20, 630],
  ]) {
    assert.equal(png.readUInt32BE(offset), value);
    assert.equal(Number(fields.get('og:image:' + label)), value);
  }
  assert(png.length < 1_000_000);
});
