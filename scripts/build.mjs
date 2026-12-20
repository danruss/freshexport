import { mkdir, cp, copyFile, rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

process.chdir(fileURLToPath(new URL('..', import.meta.url)));
await rm('dist', { recursive: true, force: true });
await cp('public', 'dist', { recursive: true });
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
