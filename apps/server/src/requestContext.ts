import type { Request } from 'express';

const MAX_ACTOR_LENGTH = 80;

/** Name of the person making the change (sent by the web app as an URI-encoded header). */
export function getActor(req: Request): string {
  const raw = req.header('x-user-name');
  if (!raw) {
    return '';
  }
  try {
    return decodeURIComponent(raw).trim().slice(0, MAX_ACTOR_LENGTH);
  } catch {
    return '';
  }
}

/** Browser tab id so a client can ignore the live-update events it caused itself. */
export function getClientId(req: Request): string | null {
  return req.header('x-client-id') ?? null;
}
