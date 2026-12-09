import { environment } from '../../../environments/environment';

/**
 * The only place that knows the API base URL. Services build request URLs with
 * `apiUrl()`; the auth interceptor decides what to authenticate with
 * `apiPathOf()`. Both resolve against the same base, so they cannot disagree.
 */

/** Endpoints (relative to the API base) that never carry a bearer token. */
const PUBLIC_API_PATHS = ['auth/csrf', 'auth/login', 'health', 'meta'];

function origin(): string {
  return typeof location !== 'undefined' ? location.origin : 'http://localhost';
}

function resolveBase(base: string = environment.apiBaseUrl): URL {
  const url = new URL(base, origin());
  url.pathname = url.pathname.replace(/\/+$/, '');
  return url;
}

/** Full URL for an API path such as `employees` or `/pay-runs/123`. */
export function apiUrl(path: string, base: string = environment.apiBaseUrl): string {
  return `${base.replace(/\/+$/, '')}/${path.replace(/^\/+/, '')}`;
}

/**
 * Returns the path of `requestUrl` relative to the API base (no leading
 * slash, no query), or null when the URL is not an API request: a different
 * origin, or a path that merely starts with the same characters.
 */
export function apiPathOf(requestUrl: string, base: string = environment.apiBaseUrl): string | null {
  let target: URL;
  try {
    target = new URL(requestUrl, origin());
  } catch {
    return null;
  }
  const apiBase = resolveBase(base);
  if (target.origin !== apiBase.origin) {
    return null;
  }
  const prefix = `${apiBase.pathname}/`;
  if (!`${target.pathname}/`.startsWith(prefix)) {
    return null;
  }
  return target.pathname.slice(prefix.length).replace(/\/+$/, '');
}

/** True when the path is an API endpoint that must not be sent a token. */
export function isPublicApiPath(path: string): boolean {
  return PUBLIC_API_PATHS.some((open) => path === open || path.startsWith(`${open}/`));
}
