import { mkdir, copyFile, readdir, rm } from 'node:fs/promises';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

// Publish an explicit list. A stray export, dotfile or source map in public/
// must stop the build instead of reaching the site.
const PUBLIC = [
  '404.html',
  '_headers',
  'callback/index.html',
  'files.svg',
  'index.html',
  'mark.svg',
  'return.js',
  'style.css',
];

process.chdir(fileURLToPath(new URL('..', import.meta.url)));
const found = (await readdir('public', { recursive: true, withFileTypes: true }))
  .filter((item) => !item.isDirectory())
  .map((item) => (item.parentPath + '/' + item.name).replaceAll('\\', '/').slice('public/'.length));
const unexpected = found.filter((path) => !PUBLIC.includes(path));
const missing = PUBLIC.filter((path) => !found.includes(path));
if (unexpected.length || missing.length) {
  console.error(
    'public/ does not match the publish list in scripts/build.mjs.' +
      (unexpected.length ? ' Unexpected: ' + unexpected.join(', ') + '.' : '') +
      (missing.length ? ' Missing: ' + missing.join(', ') + '.' : ''),
  );
  process.exit(1);
}
await rm('dist', { recursive: true, force: true });
for (const path of PUBLIC) {
  await mkdir(dirname('dist/' + path), { recursive: true });
  await copyFile('public/' + path, 'dist/' + path);
}
await mkdir('dist/src', { recursive: true });
for (const mod of ['app', 'icons', 'freshbooks', 'oauth', 'formats', 'archive', 'sample']) {
  await copyFile('src/' + mod + '.js', 'dist/src/' + mod + '.js');
}
await mkdir('dist/fonts', { recursive: true });
for (const font of ['dm-sans', 'manrope']) {
  const base = 'node_modules/@fontsource-variable/' + font;
  await copyFile(
    base + '/files/' + font + '-latin-wght-normal.woff2',
    'dist/fonts/' + font + '.woff2',
  );
  await copyFile(base + '/LICENSE', 'dist/fonts/' + font + '-license.txt');
}
console.log('Created dist/ with local assets and no server code.');
