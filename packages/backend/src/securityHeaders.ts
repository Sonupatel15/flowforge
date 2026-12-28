/**
 * Security headers for the web app and the API.
 *
 * The web app's policy is also written to apps/web/public/_headers, which Cloudflare's static
 * assets serve; a server test keeps the two identical. If you change the inline theme script in
 * apps/web/index.html, update its sha256 hash here and in _headers (the test prints the new one).
 */

/** Hash of the inline theme script in apps/web/index.html. */
export const THEME_SCRIPT_HASH = "'sha256-gVluH+Pq2nRQaw8tzxP4IpbCNrq9FhVw4RYkR5pzERs='";

export const WEB_CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  // 'unsafe-eval': the 3D view's force-layout engine (ngraph) compiles its physics code at runtime.
  // Inline scripts stay blocked except the hashed theme script.
  `script-src 'self' ${THEME_SCRIPT_HASH} 'unsafe-eval' https://accounts.google.com/gsi/client`,
  // React Flow and Radix position elements with inline style attributes.
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://accounts.google.com/gsi/style",
  "font-src 'self' data: https://fonts.gstatic.com",
  // Image nodes may point at any https image, or hold a pasted data: image.
  "img-src 'self' data: blob: https:",
  "connect-src 'self' https://accounts.google.com/gsi/",
  'frame-src https://accounts.google.com/gsi/',
  "worker-src 'self' blob:",
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

/** Headers for every page and asset of the web app. */
export const WEB_SECURITY_HEADERS: Record<string, string> = {
  'Content-Security-Policy': WEB_CONTENT_SECURITY_POLICY,
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  // Google sign-in opens a pop-up that must be able to report back to this window.
  'Cross-Origin-Opener-Policy': 'same-origin-allow-popups',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=()',
};

/** Headers for JSON API responses: nothing in them is ever rendered as a page. */
export const API_SECURITY_HEADERS: Record<string, string> = {
  'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
};
