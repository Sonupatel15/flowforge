/**
 * Minimal ZIP writer (STORE method, no compression) for building OOXML packages
 * such as .pptx without a dependency. `readZip` exists for tests and only reads
 * STORE entries.
 */

export interface ZipEntry {
  path: string;
  data: Uint8Array | string;
}

const LOCAL_FILE_HEADER_SIGNATURE = 0x04034b50;
const CENTRAL_DIRECTORY_SIGNATURE = 0x02014b50;
const END_OF_CENTRAL_DIRECTORY_SIGNATURE = 0x06054b50;
const LOCAL_FILE_HEADER_SIZE = 30;
const CENTRAL_DIRECTORY_HEADER_SIZE = 46;
const END_OF_CENTRAL_DIRECTORY_SIZE = 22;
const ZIP_VERSION = 20;
const UTF8_FLAG = 0x0800;
const METHOD_STORE = 0;
// A fixed timestamp (1980-01-01 00:00, the DOS epoch) keeps output deterministic.
const DOS_TIME = 0;
const DOS_DATE = (1 << 5) | 1;
const MAX_UINT16 = 0xffff;
const MAX_UINT32 = 0xffffffff;

let crcTable: Uint32Array | null = null;

function getCrcTable(): Uint32Array {
  if (crcTable) return crcTable;
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  crcTable = table;
  return table;
}

export function crc32(bytes: Uint8Array): number {
  const table = getCrcTable();
  let crc = MAX_UINT32;
  for (let i = 0; i < bytes.length; i += 1) {
    crc = table[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ MAX_UINT32) >>> 0;
}

interface PreparedEntry {
  name: Uint8Array;
  data: Uint8Array;
  crc: number;
  offset: number;
}

export function createZip(entries: ZipEntry[]): Uint8Array {
  if (entries.length > MAX_UINT16) {
    throw new Error(`ZIP archives are limited to ${MAX_UINT16} entries`);
  }
  const encoder = new TextEncoder();
  const seen = new Set<string>();
  const prepared: PreparedEntry[] = [];
  let offset = 0;

  for (const entry of entries) {
    if (!entry.path || entry.path.startsWith('/')) {
      throw new Error(`Invalid ZIP entry path: "${entry.path}"`);
    }
    if (seen.has(entry.path)) {
      throw new Error(`Duplicate ZIP entry path: "${entry.path}"`);
    }
    seen.add(entry.path);
    const name = encoder.encode(entry.path);
    const data = typeof entry.data === 'string' ? encoder.encode(entry.data) : entry.data;
    prepared.push({ name, data, crc: crc32(data), offset });
    offset += LOCAL_FILE_HEADER_SIZE + name.length + data.length;
  }

  const centralDirectoryOffset = offset;
  const centralDirectorySize = prepared.reduce(
    (total, entry) => total + CENTRAL_DIRECTORY_HEADER_SIZE + entry.name.length,
    0,
  );
  const totalSize = centralDirectoryOffset + centralDirectorySize + END_OF_CENTRAL_DIRECTORY_SIZE;
  if (totalSize > MAX_UINT32) {
    throw new Error('ZIP archive is too large (ZIP64 is not supported)');
  }

  const output = new Uint8Array(totalSize);
  const view = new DataView(output.buffer);
  let cursor = 0;

  for (const entry of prepared) {
    view.setUint32(cursor, LOCAL_FILE_HEADER_SIGNATURE, true);
    view.setUint16(cursor + 4, ZIP_VERSION, true);
    view.setUint16(cursor + 6, UTF8_FLAG, true);
    view.setUint16(cursor + 8, METHOD_STORE, true);
    view.setUint16(cursor + 10, DOS_TIME, true);
    view.setUint16(cursor + 12, DOS_DATE, true);
    view.setUint32(cursor + 14, entry.crc, true);
    view.setUint32(cursor + 18, entry.data.length, true);
    view.setUint32(cursor + 22, entry.data.length, true);
    view.setUint16(cursor + 26, entry.name.length, true);
    view.setUint16(cursor + 28, 0, true);
    cursor += LOCAL_FILE_HEADER_SIZE;
    output.set(entry.name, cursor);
    cursor += entry.name.length;
    output.set(entry.data, cursor);
    cursor += entry.data.length;
  }

  for (const entry of prepared) {
    view.setUint32(cursor, CENTRAL_DIRECTORY_SIGNATURE, true);
    view.setUint16(cursor + 4, ZIP_VERSION, true);
    view.setUint16(cursor + 6, ZIP_VERSION, true);
    view.setUint16(cursor + 8, UTF8_FLAG, true);
    view.setUint16(cursor + 10, METHOD_STORE, true);
    view.setUint16(cursor + 12, DOS_TIME, true);
    view.setUint16(cursor + 14, DOS_DATE, true);
    view.setUint32(cursor + 16, entry.crc, true);
    view.setUint32(cursor + 20, entry.data.length, true);
    view.setUint32(cursor + 24, entry.data.length, true);
    view.setUint16(cursor + 28, entry.name.length, true);
    view.setUint16(cursor + 30, 0, true); // extra field length
    view.setUint16(cursor + 32, 0, true); // comment length
    view.setUint16(cursor + 34, 0, true); // disk number start
    view.setUint16(cursor + 36, 0, true); // internal attributes
    view.setUint32(cursor + 38, 0, true); // external attributes
    view.setUint32(cursor + 42, entry.offset, true);
    cursor += CENTRAL_DIRECTORY_HEADER_SIZE;
    output.set(entry.name, cursor);
    cursor += entry.name.length;
  }

  view.setUint32(cursor, END_OF_CENTRAL_DIRECTORY_SIGNATURE, true);
  view.setUint16(cursor + 4, 0, true); // this disk
  view.setUint16(cursor + 6, 0, true); // disk with central directory
  view.setUint16(cursor + 8, prepared.length, true);
  view.setUint16(cursor + 10, prepared.length, true);
  view.setUint32(cursor + 12, centralDirectorySize, true);
  view.setUint32(cursor + 16, centralDirectoryOffset, true);
  view.setUint16(cursor + 20, 0, true); // comment length

  return output;
}

function findEndOfCentralDirectory(view: DataView): number {
  // The record sits at the very end, followed only by an optional comment (max 65535 bytes).
  const lowest = Math.max(0, view.byteLength - END_OF_CENTRAL_DIRECTORY_SIZE - MAX_UINT16);
  for (let i = view.byteLength - END_OF_CENTRAL_DIRECTORY_SIZE; i >= lowest; i -= 1) {
    if (view.getUint32(i, true) === END_OF_CENTRAL_DIRECTORY_SIGNATURE) return i;
  }
  throw new Error('Not a ZIP archive: end of central directory not found');
}

export function readZip(bytes: Uint8Array): Map<string, Uint8Array> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const decoder = new TextDecoder();
  const eocd = findEndOfCentralDirectory(view);
  const entryCount = view.getUint16(eocd + 10, true);
  let cursor = view.getUint32(eocd + 16, true);
  const files = new Map<string, Uint8Array>();

  for (let i = 0; i < entryCount; i += 1) {
    if (view.getUint32(cursor, true) !== CENTRAL_DIRECTORY_SIGNATURE) {
      throw new Error('Corrupt ZIP archive: bad central directory entry');
    }
    const method = view.getUint16(cursor + 10, true);
    const expectedCrc = view.getUint32(cursor + 16, true);
    const size = view.getUint32(cursor + 20, true);
    const nameLength = view.getUint16(cursor + 28, true);
    const extraLength = view.getUint16(cursor + 30, true);
    const commentLength = view.getUint16(cursor + 32, true);
    const localOffset = view.getUint32(cursor + 42, true);
    const nameStart = cursor + CENTRAL_DIRECTORY_HEADER_SIZE;
    const name = decoder.decode(bytes.subarray(nameStart, nameStart + nameLength));
    if (method !== METHOD_STORE) {
      throw new Error(`Unsupported ZIP compression method ${method} for "${name}"`);
    }
    if (view.getUint32(localOffset, true) !== LOCAL_FILE_HEADER_SIGNATURE) {
      throw new Error(`Corrupt ZIP archive: bad local header for "${name}"`);
    }
    const localNameLength = view.getUint16(localOffset + 26, true);
    const localExtraLength = view.getUint16(localOffset + 28, true);
    const dataStart = localOffset + LOCAL_FILE_HEADER_SIZE + localNameLength + localExtraLength;
    const data = bytes.slice(dataStart, dataStart + size);
    if (crc32(data) !== expectedCrc) {
      throw new Error(`Corrupt ZIP archive: CRC mismatch for "${name}"`);
    }
    files.set(name, data);
    cursor = nameStart + nameLength + extraLength + commentLength;
  }

  return files;
}
