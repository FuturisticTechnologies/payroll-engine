import { HttpErrorResponse } from '@angular/common/http';

/**
 * Single place that turns any thrown value from an HTTP call into a short,
 * human-readable message. Components must show this, never raw
 * `HttpErrorResponse.message` text.
 */

const MAX_VALIDATION_MESSAGES = 5;

interface ValidationIssue {
  loc?: unknown;
  msg?: unknown;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

/** "body.adjustments.0.amount" -> "adjustments 1 amount". Drops the transport prefix. */
function describeLocation(loc: unknown): string {
  if (!Array.isArray(loc)) {
    return '';
  }
  return loc
    .filter((part) => part !== 'body' && part !== 'query' && part !== 'path')
    .map((part) => (typeof part === 'number' ? String(part + 1) : String(part).replace(/_/g, ' ')))
    .join(' ');
}

function capitalise(text: string): string {
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : text;
}

function formatIssue(issue: unknown): string | null {
  if (typeof issue === 'string') {
    return issue.trim() || null;
  }
  if (!isRecord(issue)) {
    return null;
  }
  const { loc, msg } = issue as ValidationIssue;
  if (typeof msg !== 'string' || !msg.trim()) {
    return null;
  }
  // Pydantic prefixes custom validator messages with "Value error, ".
  const message = msg.replace(/^Value error,\s*/i, '').trim();
  const field = describeLocation(loc);
  return field ? `${capitalise(field)}: ${message}` : capitalise(message);
}

/** Extracts the server-supplied `detail`, whether string, array (422) or object. */
export function extractDetail(body: unknown): string | null {
  if (typeof body === 'string') {
    return body.trim() || null;
  }
  if (!isRecord(body)) {
    return null;
  }
  const detail = body['detail'] ?? body['message'];
  if (typeof detail === 'string') {
    return detail.trim() || null;
  }
  if (Array.isArray(detail)) {
    const messages = detail
      .map(formatIssue)
      .filter((message): message is string => message !== null);
    if (messages.length === 0) {
      return null;
    }
    const shown = messages.slice(0, MAX_VALIDATION_MESSAGES);
    const extra = messages.length - shown.length;
    return extra > 0 ? `${shown.join('; ')}; and ${extra} more` : shown.join('; ');
  }
  if (isRecord(detail)) {
    return formatIssue(detail) ?? extractDetail(detail);
  }
  return null;
}

/** Maps an error to a message. `fallback` describes the action, e.g. "Could not load employees". */
export function toErrorMessage(error: unknown, fallback = 'Something went wrong'): string {
  if (!(error instanceof HttpErrorResponse)) {
    return fallback;
  }
  const detail = extractDetail(error.error);

  switch (true) {
    case error.status === 0:
      return 'Cannot reach the server. Check your connection and try again.';
    case error.status === 401:
      return 'Your session has expired. Please sign in again.';
    case error.status === 403:
      return detail
        ? `You do not have permission to do this: ${detail}`
        : 'You do not have permission to do this.';
    case error.status === 404:
      return detail ?? 'The requested item could not be found.';
    case error.status === 409:
      return detail ?? 'This conflicts with existing data. Refresh and try again.';
    case error.status === 400 || error.status === 422:
      return detail
        ? `Please correct the following: ${detail}`
        : 'Some of the information provided is not valid.';
    case error.status === 429:
      return 'Too many requests. Please wait a moment and try again.';
    case error.status >= 500:
      return 'The server hit a problem. Please try again shortly.';
    default:
      return detail ?? fallback;
  }
}
