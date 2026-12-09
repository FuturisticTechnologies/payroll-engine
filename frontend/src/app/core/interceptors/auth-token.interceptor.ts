import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { Router } from '@angular/router';
import { catchError, throwError } from 'rxjs';

import { apiPathOf, isPublicApiPath } from '../api/api-url';
import { AuthService } from '../services/auth.service';

function redirectToLogin(auth: AuthService, router: Router): void {
  auth.expireSession();
  const returnUrl = router.url.startsWith('/login') ? undefined : router.url;
  void router.navigate(['/login'], { queryParams: returnUrl ? { returnUrl } : {} });
}

/** Authenticates every request to the API base except the public endpoints. */
export const authTokenInterceptor: HttpInterceptorFn = (req, next) => {
  const apiPath = apiPathOf(req.url);
  if (apiPath === null || isPublicApiPath(apiPath)) {
    return next(req);
  }

  const auth = inject(AuthService);
  const router = inject(Router);
  const token = auth.token();

  if (!token) {
    redirectToLogin(auth, router);
    return throwError(
      () =>
        new HttpErrorResponse({
          status: 401,
          statusText: 'Authentication expired',
          url: req.url,
        }),
    );
  }

  const tenantId = auth.tenantId();
  const headers: Record<string, string> = {
    Authorization: `Bearer ${token}`,
  };
  if (tenantId) {
    headers['X-Tenant-ID'] = tenantId;
  }

  return next(req.clone({ setHeaders: headers })).pipe(
    catchError((error: unknown) => {
      if (error instanceof HttpErrorResponse && error.status === 401) {
        redirectToLogin(auth, router);
      }
      return throwError(() => error);
    }),
  );
};
