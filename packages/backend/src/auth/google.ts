import { HttpError } from '../errors.js';
import { base64UrlToBytes } from './crypto.js';

/**
 * Verifies the ID token that Google Identity Services' sign-in button hands to the browser:
 * RS256 signature against Google's published keys, audience = our client id, issuer, expiry.
 * https://developers.google.com/identity/gsi/web/guides/verify-google-id-token
 */

const GOOGLE_CERTS_URL = 'https://www.googleapis.com/oauth2/v3/certs';
const GOOGLE_ISSUERS = new Set(['accounts.google.com', 'https://accounts.google.com']);
const DEFAULT_KEY_CACHE_MS = 60 * 60 * 1000;
const CLOCK_SKEW_SECONDS = 60;

/** An RSA public key from Google's JWKS (spelled out: JsonWebKey is not global in every runtime). */
interface GoogleJwk {
  kid: string;
  kty: string;
  n: string;
  e: string;
  alg?: string;
  use?: string;
}

export interface GoogleProfile {
  sub: string;
  email: string;
  emailVerified: boolean;
  name: string;
}

let cachedKeys: { keys: GoogleJwk[]; expiresAt: number } | null = null;

async function loadGoogleKeys(fetchImpl: typeof fetch, forceRefresh: boolean): Promise<GoogleJwk[]> {
  if (!forceRefresh && cachedKeys && cachedKeys.expiresAt > Date.now()) {
    return cachedKeys.keys;
  }
  const response = await fetchImpl(GOOGLE_CERTS_URL);
  if (!response.ok) {
    throw new HttpError(503, 'Could not reach Google to check the sign-in. Try again.');
  }
  const body = (await response.json()) as { keys?: GoogleJwk[] };
  const maxAge = /max-age=(\d+)/.exec(response.headers.get('cache-control') ?? '');
  cachedKeys = {
    keys: body.keys ?? [],
    expiresAt: Date.now() + (maxAge ? Number(maxAge[1]) * 1000 : DEFAULT_KEY_CACHE_MS),
  };
  return cachedKeys.keys;
}

function decodeJson<T>(segment: string): T {
  return JSON.parse(new TextDecoder().decode(base64UrlToBytes(segment))) as T;
}

const invalid = (): HttpError => new HttpError(401, 'Google sign-in could not be verified.');

export async function verifyGoogleIdToken(
  credential: string,
  clientId: string,
  fetchImpl: typeof fetch = fetch,
): Promise<GoogleProfile> {
  const parts = credential.split('.');
  if (parts.length !== 3) {
    throw invalid();
  }
  const [rawHeader, rawPayload, rawSignature] = parts;
  let header: { alg?: string; kid?: string };
  let payload: {
    iss?: string;
    aud?: string;
    exp?: number;
    sub?: string;
    email?: string;
    email_verified?: boolean | string;
    name?: string;
  };
  try {
    header = decodeJson(rawHeader);
    payload = decodeJson(rawPayload);
  } catch {
    throw invalid();
  }
  if (header.alg !== 'RS256' || !header.kid) {
    throw invalid();
  }

  let jwk = (await loadGoogleKeys(fetchImpl, false)).find((key) => key.kid === header.kid);
  if (!jwk) {
    // Google rotates keys; a new kid means our cached set is stale.
    jwk = (await loadGoogleKeys(fetchImpl, true)).find((key) => key.kid === header.kid);
  }
  if (!jwk) {
    throw invalid();
  }
  const key = await crypto.subtle.importKey(
    'jwk',
    jwk,
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['verify'],
  );
  const signed = new TextEncoder().encode(`${rawHeader}.${rawPayload}`);
  const valid = await crypto.subtle.verify(
    'RSASSA-PKCS1-v1_5',
    key,
    base64UrlToBytes(rawSignature),
    signed,
  );
  if (!valid) {
    throw invalid();
  }

  const nowSeconds = Math.floor(Date.now() / 1000);
  if (
    !payload.iss ||
    !GOOGLE_ISSUERS.has(payload.iss) ||
    payload.aud !== clientId ||
    typeof payload.exp !== 'number' ||
    payload.exp + CLOCK_SKEW_SECONDS < nowSeconds ||
    !payload.sub ||
    !payload.email
  ) {
    throw invalid();
  }
  const emailVerified = payload.email_verified === true || payload.email_verified === 'true';
  if (!emailVerified) {
    throw new HttpError(401, 'Your Google account email is not verified.');
  }
  return {
    sub: payload.sub,
    email: payload.email.trim().toLowerCase(),
    emailVerified,
    name: payload.name?.trim() || payload.email.split('@')[0],
  };
}
