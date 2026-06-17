import { HttpInterceptorFn } from '@angular/common/http';

import { resolveApiUrl } from '../api/api-url';

/**
 * Rewrites relative API paths (`api/...`) to the configured backend base URL.
 * Feature code stays environment-agnostic. Must run before the auth interceptor.
 */
export const apiBaseUrlInterceptor: HttpInterceptorFn = (req, next) => {
  const url = resolveApiUrl(req.url);
  return next(url === req.url ? req : req.clone({ url }));
};
