import { TestBed } from '@angular/core/testing';
import {
  ActivatedRouteSnapshot,
  CanActivateFn,
  Router,
  RouterStateSnapshot,
  UrlTree,
  provideRouter,
} from '@angular/router';

import { AuthService } from '../services/auth.service';
import { authGuard } from './auth.guard';
import { permissionGuard } from './permission.guard';

function setup(session: { authenticated: boolean; permissions?: string[] }): Router {
  const authStub = {
    isAuthenticated: () => session.authenticated,
    canAny: (codes: string[]) => codes.some((code) => session.permissions?.includes(code)),
  };
  TestBed.configureTestingModule({
    providers: [provideRouter([]), { provide: AuthService, useValue: authStub }],
  });
  return TestBed.inject(Router);
}

const state = (url: string) => ({ url }) as RouterStateSnapshot;
const route = (data: Record<string, unknown> = {}) => ({ data }) as unknown as ActivatedRouteSnapshot;
const run = (guard: CanActivateFn, r: ActivatedRouteSnapshot, s: RouterStateSnapshot) =>
  TestBed.runInInjectionContext(() => guard(r, s));

describe('authGuard', () => {
  it('allows signed-in users', () => {
    setup({ authenticated: true });
    expect(run(authGuard, route(), state('/employees'))).toBeTrue();
  });

  it('redirects signed-out users to login, remembering the requested page', () => {
    const router = setup({ authenticated: false });
    const result = run(authGuard, route(), state('/pay-runs?x=1')) as UrlTree;
    expect(router.serializeUrl(result)).toBe('/login?returnUrl=%2Fpay-runs%3Fx%3D1');
  });
});

describe('permissionGuard', () => {
  it('sends signed-out users to login with the return url', () => {
    const router = setup({ authenticated: false });
    const result = run(permissionGuard, route({ permission: 'employees:read' }), state('/employees')) as UrlTree;
    expect(router.serializeUrl(result)).toContain('/login?returnUrl=');
  });

  it('allows users holding the required permission', () => {
    setup({ authenticated: true, permissions: ['employees:read'] });
    expect(run(permissionGuard, route({ permission: 'employees:read' }), state('/employees'))).toBeTrue();
  });

  it('allows when any of several permissions is held', () => {
    setup({ authenticated: true, permissions: ['payroll:read'] });
    expect(
      run(permissionGuard, route({ permissions: ['payroll:run', 'payroll:read'] }), state('/x')),
    ).toBeTrue();
  });

  it('shows Access denied to signed-in users without the permission', () => {
    const router = setup({ authenticated: true, permissions: ['payroll:read'] });
    const result = run(permissionGuard, route({ permission: 'employees:read' }), state('/employees')) as UrlTree;
    expect(router.serializeUrl(result)).toBe('/access-denied?from=%2Femployees');
  });
});
