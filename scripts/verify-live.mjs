import { relative, join } from 'node:path';
import { readFile, readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { strict as assert } from 'node:assert';

const base = new URL(process.argv[2] ?? 'https://freshexport.escvt.com/');
assert.equal(base.protocol, 'https:');
assert.equal(base.href, base.origin + '/');
process.chdir(fileURLToPath(new URL('../dist/', import.meta.url)));
async function check(path, expected, status = 200) {
  const response = await fetch(new URL(path, base), {
    method: 'GET',
    credentials: 'omit',
    redirect: 'error',
    signal: AbortSignal.timeout(20000),
    headers: { 'cache-control': 'no-cache' },
  });
  assert.equal(response.status, status, path);
  const csp = response.headers.get('content-security-policy') || '';
  assert.match(csp, /connect-src https:\/\/api\.freshbooks\.com;/, path);
  assert.match(csp, /script-src 'self';/, path);
  assert.match(csp, /frame-ancestors 'none'/, path);
  assert.equal(response.headers.get('referrer-policy'), 'no-referrer');
  assert.match(response.headers.get('cache-control') || '', /no-store/, path);
  assert(!response.headers.has('set-cookie'), 'Unexpected cookie on ' + path);
  if (path === '/callback/') assert.match(response.headers.get('x-robots-tag') || '', /noindex/);
  const bytes = Buffer.from(await response.arrayBuffer());
  assert(bytes.equals(await readFile(expected)), 'Content differs from this checkout for ' + path);
  console.log(status, path);
}
for (const item of await readdir('.', { recursive: true, withFileTypes: true })) {
  if (!item.isFile() || item.name === '_headers') continue;
  const path = relative(process.cwd(), join(item.parentPath, item.name)).replaceAll('\\', '/');
  if (path === '404.html') await check('/unknown-freshexport-path', path, 404);
  else await check('/' + path.replace(/index\.html$/, ''), path);
}
console.log('Published assets match the local build, including the callback and privacy headers.');
