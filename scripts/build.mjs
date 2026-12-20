import { mkdir, copyFile, readdir, rm } from 'node:fs/promises';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assets } from './assets.mjs';

// Publish an explicit list. A stray export, dotfile or source map in public/
// must stop the build instead of reaching the site.
const PUBLIC = [
  '_headers',
  ...[...assets.values()]
    .filter((path) => path.startsWith('public/'))
    .map((path) => path.slice('public/'.length)),
];

process.chdir(fileURLToPath(new URL('..', import.meta.url)));
const found = (await readdir('public', { recursive: true, withFileTypes: true }))
  .filter((item) => !item.isDirectory())
  .map((item) => (item.parentPath + '/' + item.name).replaceAll('\\', '/').slice('public/'.length));
const unexpected = found.filter((path) => !PUBLIC.includes(path));
const missing = PUBLIC.filter((path) => !found.includes(path));
if (unexpected.length || missing.length) {
  console.error(
    'public/ does not match the publish list in scripts/assets.mjs plus _headers.' +
      (unexpected.length ? ' Unexpected: ' + unexpected.join(', ') + '.' : '') +
      (missing.length ? ' Missing: ' + missing.join(', ') + '.' : ''),
  );
  process.exit(1);
}
await rm('dist', { recursive: true, force: true });
for (const [name, file] of [...assets, ['_headers', 'public/_headers']]) {
  const output = 'dist/' + name;
  await mkdir(dirname(output), { recursive: true });
  await copyFile(file, output);
}
console.log('Created dist/ with local assets and no server code.');
