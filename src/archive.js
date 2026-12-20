// A single-volume ZIP32 archive of flat, UTF-8 export files. Keep file data
// in browser-managed Blobs so assembling the archive needs no giant buffer.
const encoder = new TextEncoder();
const crcTable = Uint32Array.from({ length: 256 }, (_, index) => {
  let value = index;
  for (let bit = 0; bit < 8; bit++) {
    value = (value >>> 1) ^ (value & 1 ? 0xedb88320 : 0);
  }
  return value;
});

function check(signal) {
  if (signal?.aborted) throw new DOMException('Export cancelled.', 'AbortError');
}

function sizeLimit(bytes) {
  // 0xffffffff is the ZIP64 sentinel, never an ordinary ZIP32 size.
  if (bytes >= 0xffffffff)
    throw new Error('This ZIP is too large. Export fewer record types at once.');
}

function entries(files) {
  if (!Array.isArray(files) || !files.length || files.length >= 0xffff) {
    throw new Error('A ZIP requires between 1 and 65,534 export files.');
  }
  const seen = new Set();
  let minimumBytes = 0;
  return Array.from(files, (file) => {
    if (typeof file?.name !== 'string' || typeof file.content !== 'string') {
      throw new TypeError('Expected a file name and text content.');
    }
    const name = file.name.normalize('NFC');
    const key = name.normalize('NFKC').toUpperCase();
    const encoded = encoder.encode(name);
    // No paths, devices, hidden files or collisions on case-insensitive volumes.
    if (
      encoded.length > 255 ||
      !/^[\p{L}\p{N}_][\p{L}\p{N}\p{M}._ ()-]*$/u.test(name) ||
      /[. ]$/.test(name) ||
      /^(CON|PRN|AUX|NUL|COM\d|LPT\d) *(\.|$)/.test(key)
    ) {
      throw new Error('Unsafe ZIP file name.');
    }
    if (seen.has(key)) throw new Error('Duplicate ZIP file name.');
    seen.add(key);
    minimumBytes += file.content.length;
    sizeLimit(minimumBytes);
    return { name: encoded, content: file.content };
  });
}

async function checksum(blob, signal) {
  let crc = 0xffffffff;
  const chunkSize = 1024 * 1024;
  for (let offset = 0; offset < blob.size; offset += chunkSize) {
    const chunk = new Uint8Array(await blob.slice(offset, offset + chunkSize).arrayBuffer());
    check(signal);
    for (const byte of chunk) crc = (crc >>> 8) ^ crcTable[(crc ^ byte) & 255];
  }
  return (crc ^ 0xffffffff) >>> 0;
}

async function compress(blob, signal) {
  if (blob.size < 256 || typeof CompressionStream === 'undefined') return blob;
  let compressor;
  try {
    // ZIP uses raw DEFLATE. Some browsers only support the zlib or gzip wrappers.
    compressor = new CompressionStream('deflate-raw');
  } catch {
    return blob;
  }
  try {
    const stream = blob.stream().pipeThrough(compressor, { signal });
    const packed = await new Response(stream).blob();
    return packed.size > 0 && packed.size < blob.size ? packed : blob;
  } finally {
    check(signal);
  }
}

function header(length, signature) {
  const view = new DataView(new ArrayBuffer(length));
  view.setUint32(0, signature, true);
  return view;
}

/** Make a conventional ZIP from buildExport().files without sending the files anywhere. */
export async function makeZip(files, { signal } = {}) {
  check(signal);
  const items = entries(files);
  const local = [];
  const directory = [];
  let offset = 0;
  let directorySize = 0;
  let rawSize = 0;
  const now = new Date();
  const date = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  const time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);

  for (const { name, content } of items) {
    check(signal);
    const data = new Blob([content]);
    if (data.size < content.length)
      throw new Error('The browser could not prepare the complete export.');
    rawSize += data.size;
    sizeLimit(rawSize);
    const crc = await checksum(data, signal);
    check(signal);
    const packed = await compress(data, signal);
    check(signal);
    const record = header(30, 0x04034b50);
    record.setUint16(4, 20, true); // Version needed to extract
    record.setUint16(6, 0x800, true); // UTF-8 names
    record.setUint16(8, packed === data ? 0 : 8, true);
    record.setUint16(10, time, true);
    record.setUint16(12, date, true);
    record.setUint32(14, crc, true);
    record.setUint32(18, packed.size, true);
    record.setUint32(22, data.size, true);
    record.setUint16(26, name.length, true);
    local.push(record, name, packed);

    const entry = header(46, 0x02014b50);
    entry.setUint16(4, 20, true);
    new Uint8Array(entry.buffer).set(new Uint8Array(record.buffer, 4), 6);
    entry.setUint32(42, offset, true);
    directory.push(entry, name);
    offset += record.byteLength + name.length + packed.size;
    directorySize += entry.byteLength + name.length;
    sizeLimit(offset + directorySize + 22);
  }
  const end = header(22, 0x06054b50);
  end.setUint16(8, items.length, true);
  end.setUint16(10, items.length, true);
  end.setUint32(12, directorySize, true);
  end.setUint32(16, offset, true);
  const archive = new Blob([...local, ...directory, end], { type: 'application/zip' });
  if (archive.size !== offset + directorySize + end.byteLength) {
    throw new Error('The browser could not assemble the complete ZIP. Try a smaller export.');
  }
  return archive;
}
