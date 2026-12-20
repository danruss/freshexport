import assert from 'node:assert/strict';
import { crc32, inflateRawSync } from 'node:zlib';

// Read the central directory independently, check every local header and recover
// the exact bytes using Node's zlib implementation, including the UTF-8 BOM.
export async function verifyArchive(blob, files) {
  assert.equal(blob.type, 'application/zip');
  const bytes = Buffer.from(await blob.arrayBuffer());
  const end = bytes.length - 22;
  assert.equal(bytes.readUInt32LE(end), 0x06054b50);
  assert.equal(bytes.readUInt16LE(end + 8), files.length);
  assert.equal(bytes.readUInt16LE(end + 10), files.length);
  const directory = bytes.readUInt32LE(end + 16);
  assert.equal(directory + bytes.readUInt32LE(end + 12), end);
  const methods = [];
  let entry = directory;
  let offset = 0;
  for (const file of files) {
    assert.equal(bytes.readUInt32LE(entry), 0x02014b50);
    assert.equal(bytes.readUInt32LE(entry + 42), offset);
    assert.equal(bytes.readUInt32LE(offset), 0x04034b50);
    assert.equal(bytes.readUInt16LE(entry + 8), 0x0800);
    assert.deepEqual(
      bytes.subarray(entry + 6, entry + 32),
      bytes.subarray(offset + 4, offset + 30),
    );
    const method = bytes.readUInt16LE(entry + 10);
    assert.ok(method === 8 || method === 0);
    methods.push(method);
    const length = bytes.readUInt32LE(entry + 20);
    const name = Buffer.from(file.name.normalize('NFC'));
    assert.equal(bytes.readUInt16LE(entry + 28), name.length);
    assert.deepEqual(bytes.subarray(entry + 46, entry + 46 + name.length), name);
    assert.deepEqual(bytes.subarray(offset + 30, offset + 30 + name.length), name);
    const start = offset + 30 + name.length;
    const packed = bytes.subarray(start, start + length);
    const raw = method === 8 ? inflateRawSync(packed) : packed;
    assert.equal(raw.length, bytes.readUInt32LE(entry + 24));
    assert.equal(crc32(raw), bytes.readUInt32LE(entry + 16));
    assert.deepEqual(raw, Buffer.from(file.content));
    offset = start + length;
    entry += 46 + name.length;
  }
  assert.equal(offset, directory);
  assert.equal(entry, end);
  return methods;
}
