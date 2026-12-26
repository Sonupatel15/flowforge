export class HttpError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export function notFound(entity: string, id: string): HttpError {
  return new HttpError(404, `${entity} "${id}" was not found.`);
}
