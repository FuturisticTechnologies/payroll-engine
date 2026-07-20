import { apiPathOf, apiUrl, isPublicApiPath } from './api-url';

describe('api-url', () => {
  const base = 'https://api.example.com/api/v1';

  it('builds urls from the base', () => {
    expect(apiUrl('/employees', base + '/')).toBe(`${base}/employees`);
  });

  it('matches only requests under the API base', () => {
    expect(apiPathOf(`${base}/employees?x=1`, base)).toBe('employees');
    expect(apiPathOf(`${base}/pay-runs/1/`, base)).toBe('pay-runs/1');
    expect(apiPathOf('https://evil.example.com/api/v1/employees', base)).toBeNull();
    expect(apiPathOf('https://api.example.com/api/v10/employees', base)).toBeNull();
    expect(apiPathOf('https://api.example.com/other?next=/api/v1/employees', base)).toBeNull();
  });

  it('supports a relative base', () => {
    expect(apiPathOf('/api/v1/tenants', '/api/v1')).toBe('tenants');
  });

  it('flags public paths exactly', () => {
    expect(isPublicApiPath('auth/login')).toBeTrue();
    expect(isPublicApiPath('health/ready')).toBeTrue();
    expect(isPublicApiPath('auth/login-history')).toBeFalse();
    expect(isPublicApiPath('employees')).toBeFalse();
  });
});
