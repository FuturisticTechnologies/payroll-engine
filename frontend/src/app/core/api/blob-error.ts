import { HttpErrorResponse } from '@angular/common/http';

/**
 * A failed download comes back with its body as a Blob, so the API's JSON error
 * (`{ "detail": "..." }`) is unreadable to the usual error handling. This reads
 * the Blob and returns an error with the parsed body; any other error is
 * returned unchanged.
 */
export async function readBlobError(err: unknown): Promise<unknown> {
  if (!(err instanceof HttpErrorResponse) || !(err.error instanceof Blob)) {
    return err;
  }
  let body: unknown = null;
  try {
    const text = await err.error.text();
    try {
      body = JSON.parse(text);
    } catch {
      body = text || null;
    }
  } catch {
    body = null;
  }
  return new HttpErrorResponse({
    error: body,
    headers: err.headers,
    status: err.status,
    statusText: err.statusText,
    url: err.url ?? undefined,
  });
}

/** The file name from a `Content-Disposition: attachment; filename="..."` header, if present. */
export function filenameFromDisposition(header: string | null | undefined): string | null {
  const match = header?.match(/filename\*?=(?:UTF-8'')?"?([^";]+)"?/i);
  if (!match) {
    return null;
  }
  try {
    return decodeURIComponent(match[1]).replace(/[\\/]/g, '_');
  } catch {
    return match[1].replace(/[\\/]/g, '_');
  }
}
