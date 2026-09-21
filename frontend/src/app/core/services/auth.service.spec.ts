import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';

import { apiUrl } from '../api/api-url';
import { fakeJwt } from '../testing/fake-jwt';
import { AuthService, TokenResponse } from './auth.service';

const tokenResponse = (overrides: Partial<TokenResponse> = {}): TokenResponse => ({
  access_token: fakeJwt(3600),
  refresh_token: 'refresh',
  token_type: 'bearer',
  tenant_id: 'tenant-1',
  permissions: ['employees:read', 'payroll:read'],
  ...overrides,
});

describe('AuthService', () => {
  let http: HttpTestingController;

  function createService(): AuthService {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
    return TestBed.inject(AuthService);
  }

  function signIn(auth: AuthService): void {
    auth.login({ email: 'a@b.co', password: 'password1' }).subscribe();
    http.expectOne(apiUrl('auth/csrf')).flush({ csrf_token: 'c' });
    http.expectOne(apiUrl('auth/login')).flush(tokenResponse());
  }

  beforeEach(() => localStorage.clear());
  afterEach(() => {
    http?.verify();
    localStorage.clear();
  });

  it('fetches a CSRF token, then logs in with it, and stores the session', () => {
    const auth = createService();
    let result: TokenResponse | undefined;
    auth.login({ email: 'a@b.co', password: 'password1' }).subscribe((r) => (result = r));

    http.expectOne(apiUrl('auth/csrf')).flush({ csrf_token: 'csrf-123' });
    const login = http.expectOne(apiUrl('auth/login'));
    expect(login.request.method).toBe('POST');
    expect(login.request.headers.get('X-CSRF-Token')).toBe('csrf-123');
    login.flush(tokenResponse());

    expect(result?.tenant_id).toBe('tenant-1');
    expect(auth.isAuthenticated()).toBeTrue();
    expect(auth.authenticated()).toBeTrue();
    expect(auth.tenantId()).toBe('tenant-1');
    expect(auth.can('employees:read')).toBeTrue();
    expect(auth.can('payroll:run')).toBeFalse();
    expect(auth.canAny(['payroll:run', 'payroll:read'])).toBeTrue();
  });

  it('restores the session and permissions from storage after a reload', () => {
    signIn(createService());
    http.verify();

    TestBed.resetTestingModule();
    const reloaded = createService();
    expect(reloaded.authenticated()).toBeTrue();
    expect(reloaded.can('payroll:read')).toBeTrue();
  });

  it('clears the session and permissions on logout without flagging expiry', () => {
    const auth = createService();
    signIn(auth);

    auth.logout();

    expect(auth.token()).toBeNull();
    expect(auth.tenantId()).toBeNull();
    expect(auth.authenticated()).toBeFalse();
    expect(auth.can('employees:read')).toBeFalse();
    expect(auth.sessionExpired()).toBeFalse();
  });

  it('treats an expired stored token as signed out and flags the expiry', () => {
    localStorage.setItem('pf.accessToken', fakeJwt(-60));
    localStorage.setItem('pf.tenantId', 'tenant-1');
    const auth = createService();

    expect(auth.authenticated()).toBeFalse();
    expect(auth.token()).toBeNull();
    expect(auth.sessionExpired()).toBeTrue();
    expect(localStorage.getItem('pf.accessToken')).toBeNull();
  });

  it('rejects a token with no readable expiry', () => {
    localStorage.setItem('pf.accessToken', 'not-a-jwt');
    const auth = createService();
    expect(auth.token()).toBeNull();
  });

  it('expireSession signs out and sets the flag; a new login clears it', () => {
    const auth = createService();
    auth.expireSession();
    expect(auth.sessionExpired()).toBeTrue();

    signIn(auth);
    expect(auth.sessionExpired()).toBeFalse();
  });
});
