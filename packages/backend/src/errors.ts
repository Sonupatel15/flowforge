import type { ApiErrorCode } from '@flowforge/shared';

export class HttpError extends Error {
  readonly status: number;
  readonly code: ApiErrorCode | undefined;
  /** Sent as the Retry-After header (429 responses). */
  readonly retryAfterSeconds: number | undefined;

  constructor(
    status: number,
    message: string,
    options: { code?: ApiErrorCode; retryAfterSeconds?: number } = {},
  ) {
    super(message);
    this.status = status;
    this.code = options.code;
    this.retryAfterSeconds = options.retryAfterSeconds;
  }
}

export function notFound(entity: string, id: string): HttpError {
  return new HttpError(404, `${entity} "${id}" was not found.`);
}
