import { HttpErrorResponse } from '@angular/common/http';

import { safeReturnUrl } from '../../core/auth/return-url';
import { signInErrorMessage } from './login.component';

describe('signInErrorMessage', () => {
  const msg = (status: number) => signInErrorMessage(new HttpErrorResponse({ status }));

  it('distinguishes bad credentials, disabled accounts and unreachable server', () => {
    expect(msg(401)).toContain('Incorrect email or password');
    expect(msg(403)).toContain('disabled');
    expect(msg(0)).toContain('Cannot reach the server');
  });
});

describe('safeReturnUrl', () => {
  it('keeps same-app paths and rejects external or login targets', () => {
    expect(safeReturnUrl('/pay-runs?x=1')).toBe('/pay-runs?x=1');
    expect(safeReturnUrl('//evil.com')).toBe('/');
    expect(safeReturnUrl('https://evil.com')).toBe('/');
    expect(safeReturnUrl('/login')).toBe('/');
    expect(safeReturnUrl(null)).toBe('/');
  });
});
