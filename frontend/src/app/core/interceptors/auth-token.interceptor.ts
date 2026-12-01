import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { Router } from '@angular/router';
import { catchError, throwError } from 'rxjs';

import { apiPathOf, isPublicApiPath } from '../api/api-url';
import { AuthService } from '../services/auth.service';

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
    auth.logout();
    void router.navigateByUrl('/login');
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
        auth.logout();
        void router.navigateByUrl('/login');
      }
      return throwError(() => error);
    }),
  );
};
