import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';

import { apiUrl } from '../api/api-url';
import { AuthService } from '../services/auth.service';
import { authTokenInterceptor } from './auth-token.interceptor';

describe('authTokenInterceptor', () => {
  let http: HttpClient;
  let controller: HttpTestingController;
  let router: Router;
  let navigate: jasmine.Spy;
  let session: { token: string | null; tenant: string | null };
  let expireSession: jasmine.Spy;

  beforeEach(() => {
    session = { token: 'jwt-token', tenant: 'tenant-1' };
    expireSession = jasmine.createSpy('expireSession');
    const auth = {
      token: () => session.token,
      tenantId: () => session.tenant,
      expireSession,
    };
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(withInterceptors([authTokenInterceptor])),
        provideHttpClientTesting(),
        { provide: AuthService, useValue: auth },
      ],
    });
    http = TestBed.inject(HttpClient);
    controller = TestBed.inject(HttpTestingController);
    router = TestBed.inject(Router);
    navigate = spyOn(router, 'navigate').and.resolveTo(true);
  });

  afterEach(() => controller.verify());

  it('adds the bearer token and tenant header to API requests', () => {
    http.get(apiUrl('employees')).subscribe();
    const req = controller.expectOne(apiUrl('employees'));
    expect(req.request.headers.get('Authorization')).toBe('Bearer jwt-token');
    expect(req.request.headers.get('X-Tenant-ID')).toBe('tenant-1');
    req.flush([]);
  });

  it('omits the tenant header when none is stored', () => {
    session.tenant = null;
    http.get(apiUrl('tenants')).subscribe();
    const req = controller.expectOne(apiUrl('tenants'));
    expect(req.request.headers.has('X-Tenant-ID')).toBeFalse();
    req.flush([]);
  });

  it('leaves public endpoints alone, even with no token', () => {
    session.token = null;
    http.get(apiUrl('health')).subscribe();
    http.post(apiUrl('auth/login'), {}).subscribe();
    for (const url of [apiUrl('health'), apiUrl('auth/login')]) {
      const req = controller.expectOne(url);
      expect(req.request.headers.has('Authorization')).toBeFalse();
      req.flush({});
    }
    expect(expireSession).not.toHaveBeenCalled();
  });

  it('never sends the token to other origins or look-alike paths', () => {
    const urls = ['https://evil.example.com/api/v1/employees', '/not-the-api/employees'];
    urls.forEach((url) => http.get(url).subscribe());
    for (const url of urls) {
      const req = controller.expectOne(url);
      expect(req.request.headers.has('Authorization')).toBeFalse();
      req.flush({});
    }
  });

  it('expires the session and redirects to login when there is no token', () => {
    session.token = null;
    let status: number | undefined;
    http.get(apiUrl('employees')).subscribe({ error: (e) => (status = e.status) });

    controller.expectNone(apiUrl('employees'));
    expect(status).toBe(401);
    expect(expireSession).toHaveBeenCalled();
    expect(navigate.calls.mostRecent().args[0]).toEqual(['/login']);
  });

  it('expires the session when the API answers 401', () => {
    http.get(apiUrl('pay-runs')).subscribe({ error: () => undefined });
    controller
      .expectOne(apiUrl('pay-runs'))
      .flush({ detail: 'expired' }, { status: 401, statusText: 'Unauthorized' });
    expect(expireSession).toHaveBeenCalled();
  });

  it('does not expire the session for other errors', () => {
    http.get(apiUrl('pay-runs')).subscribe({ error: () => undefined });
    controller.expectOne(apiUrl('pay-runs')).flush({}, { status: 403, statusText: 'Forbidden' });
    expect(expireSession).not.toHaveBeenCalled();
  });
});
