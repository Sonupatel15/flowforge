import { HttpError } from '../errors.js';
import type { AppContext } from '../requestContext.js';

/** Request body as JSON; a malformed body is a 400, as with the previous Express server. */
export async function readJson(c: AppContext): Promise<unknown> {
  const text = await c.req.text();
  if (!text.trim()) {
    return {};
  }
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new HttpError(400, 'Request body is not valid JSON.');
  }
}
