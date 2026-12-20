// Local HTTPS for the FreshBooks callback. No third-party packages, proxy or request logging.
import { execFileSync } from 'node:child_process';
import { X509Certificate } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:https';
import { extname } from 'node:path';
import { assets } from './assets.mjs';

const port = Number(process.env.FRESH_PORT ?? 8788);
if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('Invalid FRESH_PORT.');
const address = '127.0.0.1:' + port;
const read = (file) => readFileSync(new URL('../' + file, import.meta.url));

function certificate() {
  const { FRESH_CERT, FRESH_KEY } = process.env;
  if (FRESH_CERT || FRESH_KEY) {
    if (!FRESH_CERT || !FRESH_KEY) throw new Error('Supply both FRESH_CERT and FRESH_KEY.');
    return { cert: readFileSync(FRESH_CERT), key: readFileSync(FRESH_KEY) };
  }
  try {
    // Send both parts to memory. No key file, persistent CA or system trust changes.
    const pem = execFileSync(
      'openssl',
      [
        'req',
        '-newkey',
        'rsa:2048',
        '-x509',
        '-nodes',
        '-days',
        '1',
        '-subj',
        '/CN=127.0.0.1',
        '-addext',
        'subjectAltName=IP:127.0.0.1',
        '-addext',
        'basicConstraints=critical,CA:FALSE',
        '-keyout',
        '-',
        '-out',
        '-',
      ],
      { stdio: ['ignore', 'pipe', 'ignore'] },
    );
    return { key: pem, cert: new X509Certificate(pem).toString() };
  } catch {
    throw new Error('Install OpenSSL 3 or use Docker Compose. See the local setup guide.');
  }
}

const types = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.txt': 'text/plain; charset=utf-8',
  '.woff2': 'font/woff2',
};
const files = new Map();
for (const [name, file] of assets) {
  const path = '/' + name.replace(/index\.html$/, '');
  files.set(path, { body: read(file), type: types[extname(name)] });
}
// Share the deployed headers. The local address is a literal loopback IP.
const headers = {};
for (const line of read('public/_headers').toString().split('/callback/*')[0].split('\n')) {
  const sep = line.indexOf(':');
  if (sep > 0) headers[line.slice(0, sep).trim()] = line.slice(sep + 1).trim();
}
const tls = certificate();
const cert = new X509Certificate(tls.cert);
if (!cert.checkIP('127.0.0.1')) throw new Error('The certificate must cover 127.0.0.1.');
const server = createServer(tls, (req, res) => {
  if (req.headers.host !== address) return res.writeHead(421).end();
  if (req.method !== 'GET' && req.method !== 'HEAD')
    return res.writeHead(405, { Allow: 'GET, HEAD' }).end();
  // Ignore the OAuth query. Only the browser reads it. Never interpret a URL as a filesystem path.
  const path = req.url.split('?', 1)[0];
  const file = files.get(path);
  const { body, type } = file ?? files.get('/404.html');
  res.writeHead(file ? 200 : 404, {
    ...headers,
    'Content-Type': type,
    'Content-Length': body.length,
    'X-Robots-Tag': 'noindex, nofollow',
  });
  res.end(req.method === 'HEAD' ? undefined : body);
});
server.on('error', (err) => {
  console.error('FreshExport could not start on port ' + port + ' (' + err.code + ').');
  process.exitCode = 1;
});
// Only the image uses --container. Compose publishes the port on host loopback only.
server.listen(port, process.argv.includes('--container') ? '0.0.0.0' : '127.0.0.1', () => {
  console.log('FreshExport is running at https://' + address + '/');
  console.log('Local certificate SHA-256 fingerprint\n' + cert.fingerprint256);
  console.log('Check the fingerprint if prompted. Use Ctrl+C to stop.');
});
