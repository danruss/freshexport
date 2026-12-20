// Shared allowlist for the hosted build and the loopback server.
export const assets = new Map([
  ...[
    'index.html',
    'callback/index.html',
    '404.html',
    'style.css',
    'return.js',
    'files.svg',
    'mark.svg',
    'share-v1.png',
    'fonts/dm-sans.woff2',
    'fonts/manrope.woff2',
    'fonts/dm-sans-license.txt',
    'fonts/manrope-license.txt',
  ].map((name) => [name, 'public/' + name]),
  ...['app', 'icons', 'freshbooks', 'oauth', 'formats', 'archive', 'sample'].map((name) => {
    const file = 'src/' + name + '.js';
    return [file, file];
  }),
]);
