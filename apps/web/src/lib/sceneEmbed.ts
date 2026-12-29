/**
 * Editable FlowForge data inside exported images (like Excalidraw's "embed scene"): a PNG gets a
 * `tEXt` chunk, an SVG a `<metadata data-flowforge-scene="…">` element. Image viewers ignore both;
 * dropping the image back onto FlowForge finds the data and offers to import it.
 */

export const SCENE_KEYWORD = 'flowforge-scene';

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

let crcTable: Uint32Array | null = null;

function crc32(bytes: Uint8Array): number {
  if (!crcTable) {
    crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n += 1) {
      let c = n;
      for (let k = 0; k < 8; k += 1) {
        c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      }
      crcTable[n] = c >>> 0;
    }
  }
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc = crcTable[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let index = 0; index < bytes.length; index += chunk) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunk));
  }
  return btoa(binary);
}

function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

function isPng(bytes: Uint8Array): boolean {
  return PNG_SIGNATURE.every((value, index) => bytes[index] === value);
}

function readUint32(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset] << 24) | (bytes[offset + 1] << 16) | (bytes[offset + 2] << 8) | bytes[offset + 3]) >>>
    0
  );
}

function writeUint32(bytes: Uint8Array, offset: number, value: number): void {
  bytes[offset] = (value >>> 24) & 0xff;
  bytes[offset + 1] = (value >>> 16) & 0xff;
  bytes[offset + 2] = (value >>> 8) & 0xff;
  bytes[offset + 3] = value & 0xff;
}

/** Inserts a Latin-1 `tEXt` chunk (`keyword` NUL `text`) before the PNG's IEND chunk. */
export function embedPngText(png: Uint8Array, keyword: string, text: string): Uint8Array {
  if (!isPng(png)) {
    throw new Error('Not a PNG image.');
  }
  const encoder = new TextEncoder();
  const data = new Uint8Array([...encoder.encode(keyword), 0, ...encoder.encode(text)]);
  const chunk = new Uint8Array(12 + data.length);
  writeUint32(chunk, 0, data.length);
  chunk.set(encoder.encode('tEXt'), 4);
  chunk.set(data, 8);
  writeUint32(chunk, 8 + data.length, crc32(chunk.subarray(4, 8 + data.length)));

  // IEND is always the last 12 bytes of a well-formed PNG.
  const iendOffset = png.length - 12;
  const result = new Uint8Array(png.length + chunk.length);
  result.set(png.subarray(0, iendOffset), 0);
  result.set(chunk, iendOffset);
  result.set(png.subarray(iendOffset), iendOffset + chunk.length);
  return result;
}

/** Reads the text of the first `tEXt` chunk with `keyword`, or null. */
export function extractPngText(png: Uint8Array, keyword: string): string | null {
  if (!isPng(png)) {
    return null;
  }
  const decoder = new TextDecoder('latin1');
  let offset = PNG_SIGNATURE.length;
  while (offset + 12 <= png.length) {
    const length = readUint32(png, offset);
    const type = decoder.decode(png.subarray(offset + 4, offset + 8));
    if (type === 'tEXt') {
      const data = png.subarray(offset + 8, offset + 8 + length);
      const separator = data.indexOf(0);
      if (separator > 0 && decoder.decode(data.subarray(0, separator)) === keyword) {
        return decoder.decode(data.subarray(separator + 1));
      }
    }
    if (type === 'IEND') {
      break;
    }
    offset += 12 + length;
  }
  return null;
}

async function streamBytes(bytes: Uint8Array, stream: GenericTransformStream): Promise<Uint8Array> {
  const output = new Blob([bytes]).stream().pipeThrough(stream as TransformStream);
  return new Uint8Array(await new Response(output).arrayBuffer());
}

/** Packs scene JSON as ASCII: gzip + base64 where the browser supports it, plain base64 otherwise. */
export async function encodeScene(json: string): Promise<string> {
  const bytes = new TextEncoder().encode(json);
  if (typeof CompressionStream !== 'undefined') {
    return `gz:${bytesToBase64(await streamBytes(bytes, new CompressionStream('gzip')))}`;
  }
  return `b64:${bytesToBase64(bytes)}`;
}

export async function decodeScene(payload: string): Promise<string> {
  if (payload.startsWith('gz:')) {
    if (typeof DecompressionStream === 'undefined') {
      throw new Error('This browser cannot read the compressed diagram data.');
    }
    const bytes = await streamBytes(base64ToBytes(payload.slice(3)), new DecompressionStream('gzip'));
    return new TextDecoder().decode(bytes);
  }
  if (payload.startsWith('b64:')) {
    return new TextDecoder().decode(base64ToBytes(payload.slice(4)));
  }
  return payload;
}

/** PNG data URL with `text` stored in a tEXt chunk (keep `text` ASCII: see toPngText in altText). */
export function embedPngTextInDataUrl(dataUrl: string, keyword: string, text: string): string {
  const base64 = dataUrl.slice(dataUrl.indexOf(',') + 1);
  const png = embedPngText(base64ToBytes(base64), keyword, text);
  return `data:image/png;base64,${bytesToBase64(png)}`;
}

/** PNG data URL with the scene payload stored in a tEXt chunk. */
export function embedSceneInPngDataUrl(dataUrl: string, payload: string): string {
  return embedPngTextInDataUrl(dataUrl, SCENE_KEYWORD, payload);
}

function escapeXmlAttribute(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/** Adds `<metadata data-flowforge-scene="…">` right after the opening `<svg …>` tag. */
export function embedSceneInSvgText(svg: string, payload: string): string {
  const openEnd = svg.indexOf('>', svg.indexOf('<svg'));
  if (openEnd < 0) {
    return svg;
  }
  const metadata = `<metadata data-${SCENE_KEYWORD}="${escapeXmlAttribute(payload)}"></metadata>`;
  return `${svg.slice(0, openEnd + 1)}${metadata}${svg.slice(openEnd + 1)}`;
}

export function extractSceneFromSvgText(svg: string): string | null {
  const match = new RegExp(`data-${SCENE_KEYWORD}="([^"]*)"`).exec(svg);
  if (!match) {
    return null;
  }
  return match[1]
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

/** SVG data URL (as html-to-image returns it) with the scene embedded. */
export function embedSceneInSvgDataUrl(dataUrl: string, payload: string): string {
  const comma = dataUrl.indexOf(',');
  const header = dataUrl.slice(0, comma);
  const body = dataUrl.slice(comma + 1);
  const svg = header.includes(';base64')
    ? new TextDecoder().decode(base64ToBytes(body))
    : decodeURIComponent(body);
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(embedSceneInSvgText(svg, payload))}`;
}

/** The FlowForge JSON embedded in a dropped PNG / SVG file, or null when there is none. */
export async function extractSceneFromFile(file: File): Promise<string | null> {
  const lower = file.name.toLowerCase();
  if (file.type === 'image/png' || lower.endsWith('.png')) {
    const payload = extractPngText(new Uint8Array(await file.arrayBuffer()), SCENE_KEYWORD);
    return payload ? decodeScene(payload) : null;
  }
  if (file.type === 'image/svg+xml' || lower.endsWith('.svg')) {
    const payload = extractSceneFromSvgText(await file.text());
    return payload ? decodeScene(payload) : null;
  }
  return null;
}
