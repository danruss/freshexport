import assert from 'node:assert/strict';
import test from 'node:test';
import { verifyArchive } from './verify-archive.js';
import { makeZip } from '../src/archive.js';
import { buildExport } from '../src/formats.js';

test('ZIP round-trips empty, UTF-8 and multi-chunk files with valid CRC and offsets', async () => {
  const files = [
    { name: 'empty.txt', content: '' },
    { name: 'résumé.csv', content: '\uFEFFname,currency\r\nÅngström,€\r\n' },
    { name: '帳簿.json', content: JSON.stringify(['🪴'.repeat(300_000)]) },
    { name: 'Invoices (2).csv', content: 'id\r\n1\r\n' },
  ];
  const zip = await makeZip(files);
  const methods = await verifyArchive(zip, files);
  assert.equal(methods[0], 0);
  if (typeof CompressionStream !== 'undefined') {
    let rawSupported = false;
    try {
      rawSupported = !!new CompressionStream('deflate-raw');
    } catch {}
    if (rawSupported) assert.equal(methods[2], 8);
  }
});

test('ZIPs work when browsers have no raw DEFLATE support', async (t) => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'CompressionStream');
  t.after(() => {
    if (descriptor) Object.defineProperty(globalThis, 'CompressionStream', descriptor);
    else delete globalThis.CompressionStream;
  });
  const files = [{ name: 'test.csv', content: '1,2,3\r\n'.repeat(200) }];
  for (const value of [
    undefined,
    class {
      constructor() {
        throw new TypeError('Unsupported');
      }
    },
  ]) {
    Object.defineProperty(globalThis, 'CompressionStream', { value, configurable: true });
    assert.deepEqual(await verifyArchive(await makeZip(files), files), [0]);
  }
});

test('real export files for every format survive packing unchanged', async () => {
  const data = { clients: [{ id: 1, organization: 'Example, Inc.' }], invoices: [], payments: [] };
  for (const format of ['csv', 'json', 'xero', 'qbo']) {
    const { files } = buildExport(data, format);
    await verifyArchive(await makeZip(files), files);
  }
});

test('unsafe or colliding filenames are rejected before content is packed', async () => {
  const item = (name) => ({ name, content: 'x' });
  for (const name of [
    '',
    '../example.csv',
    '..',
    '.',
    'one/two',
    'one\\two',
    '/tmp/test.csv',
    'C:drive',
    '.hidden',
    'Nul.csv',
    'CoM1',
    'file\u0000.csv',
    'note\u202Etxt',
    'file. ',
    'x.',
    '名'.repeat(86),
  ])
    await assert.rejects(makeZip([item(name)]), /Unsafe/);
  for (const pair of [
    ['report.csv', 'REPORT.CSV'],
    ['e\u0301.csv', 'é.csv'],
    ['file.txt', 'ｆｉｌｅ.txt'],
  ])
    await assert.rejects(makeZip(pair.map(item)), /Duplicate/);
  await assert.rejects(makeZip([{ name: 'missing.csv' }]), TypeError);
});

test('ZIP32 limits reject unrepresentable archives before a large allocation', async () => {
  await assert.rejects(makeZip([]), /ZIP/);
  await assert.rejects(makeZip(Array(65535)), /ZIP/);
  const shared = 'x'.repeat(1024 * 1024);
  const entries = Array.from({ length: 4096 }, (_, index) => ({
    name: index + '.txt',
    content: shared,
  }));
  await assert.rejects(makeZip(entries), /too large/);
});

test('cancellation before or during an export never returns a partial download', async () => {
  const controller = new AbortController();
  const files = [{ name: 'example.csv', content: 'example\r\n'.repeat(5000) }];
  const pending = makeZip(files, { signal: controller.signal });
  controller.abort('private reason');
  await assert.rejects(pending, { name: 'AbortError', message: 'Export cancelled.' });
  await assert.rejects(makeZip(files, { signal: controller.signal }), { name: 'AbortError' });
});
