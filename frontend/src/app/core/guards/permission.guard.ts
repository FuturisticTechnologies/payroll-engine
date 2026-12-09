import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';

import { AuthService } from '../services/auth.service';

/**
 * Route guard driven by `data: { permission: 'code' }` (or `permissions: [...]`,
 * any of which is enough). Signed-out users go to login; signed-in users
 * without the permission see the Access denied view.
 */
export const permissionGuard: CanActivateFn = (route, state) => {
  const auth = inject(AuthService);
  const router = inject(Router);

  if (!auth.isAuthenticated()) {
    return router.createUrlTree(['/login'], { queryParams: { returnUrl: state.url } });
  }
  const required: string[] = route.data['permissions'] ?? [route.data['permission']].filter(Boolean);
  if (required.length === 0 || auth.canAny(required)) {
    return true;
  }
  return router.createUrlTree(['/access-denied'], { queryParams: { from: state.url } });
};
