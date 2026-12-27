import type { CreateBoardInput } from '@flowforge/shared';

import { type SharedLink, type ShareGrant, unwrapSharePayload, wrapSharePayload } from './shareAccess';

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBytes(b64: string): Uint8Array {
  const padded = b64.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((b64.length + 3) % 4);
  const binary = atob(padded);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

async function compressText(text: string): Promise<string> {
  const raw = new TextEncoder().encode(text);
  if (typeof CompressionStream === 'undefined') {
    return `raw.${bytesToBase64Url(raw)}`;
  }
  const stream = new Blob([raw]).stream().pipeThrough(new CompressionStream('deflate-raw'));
  const buf = await new Response(stream).arrayBuffer();
  return `z.${bytesToBase64Url(new Uint8Array(buf))}`;
}

async function decompressText(encoded: string): Promise<string> {
  if (encoded.startsWith('raw.')) {
    return new TextDecoder().decode(base64UrlToBytes(encoded.slice(4)));
  }
  const payload = encoded.startsWith('z.') ? encoded.slice(2) : encoded;
  const bytes = base64UrlToBytes(payload);
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const stream = new Blob([copy]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  const buf = await new Response(stream).arrayBuffer();
  return new TextDecoder().decode(buf);
}

/** Encodes a sheet into a zero-backend shareable URL hash (`#state=...`) for static Cloudflare Pages hosting. */
export async function buildCompressedShareUrl(
  board: CreateBoardInput,
  grant?: ShareGrant,
): Promise<string> {
  // Everything the sheet holds travels in the link (tab colour, folder, comments, pen strokes,
  // custom types, health rules…); only very large embedded images are dropped.
  const compact: CreateBoardInput = {
    ...board,
    nodes: board.nodes?.map((n) => ({
      ...n,
      // Omit huge embedded images from URL hash to keep links shareable
      imageUrl: n.imageUrl && n.imageUrl.length > 8000 ? null : n.imageUrl,
    })),
  };
  // Without a grant the payload is the bare sheet, exactly like links made before permissions.
  const payload = grant ? wrapSharePayload(compact, grant, new Date()) : compact;
  const encoded = await compressText(JSON.stringify(payload));
  return `${window.location.origin}/#state=${encoded}`;
}

/** Decodes a `#state=` link: the sheet plus its permission/expiry grant (null for older links). */
export async function parseSharedLinkFromHash(hash: string): Promise<SharedLink | null> {
  if (!hash.startsWith('#state=')) {
    return null;
  }
  const encoded = hash.slice('#state='.length).trim();
  if (!encoded) return null;
  const json = await decompressText(encoded);
  return unwrapSharePayload(JSON.parse(json));
}

/** Decodes just the sheet of a `#state=` link (any version). */
export async function parseSharedStateFromHash(hash: string): Promise<CreateBoardInput | null> {
  const link = await parseSharedLinkFromHash(hash);
  return link ? link.board : null;
}
