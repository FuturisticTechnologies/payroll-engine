import { HttpErrorResponse } from '@angular/common/http';

import { toErrorMessage } from './api-error';

const http = (status: number, error?: unknown) => new HttpErrorResponse({ status, error });

describe('toErrorMessage', () => {
  it('reports network failures', () => {
    expect(toErrorMessage(http(0))).toContain('Cannot reach the server');
  });

  it('turns a 422 detail array into readable field messages', () => {
    const message = toErrorMessage(
      http(422, {
        detail: [
          { loc: ['body', 'period_number'], msg: 'Input should be less than or equal to 12' },
          { loc: ['body', 'adjustments', 0, 'amount'], msg: 'Value error, too many decimals' },
        ],
      }),
    );
    expect(message).toContain('Period number: Input should be less than or equal to 12');
    expect(message).toContain('Adjustments 1 amount: too many decimals');
    expect(message).not.toContain('[object Object]');
  });

  it('uses string detail for a 422 from custom validation', () => {
    expect(toErrorMessage(http(422, { detail: 'Tax year mismatch' }))).toContain('Tax year mismatch');
  });

  it('caps long validation lists', () => {
    const detail = Array.from({ length: 8 }, (_, i) => ({ loc: ['body', `f${i}`], msg: 'bad' }));
    expect(toErrorMessage(http(422, { detail }))).toContain('and 3 more');
  });

  it('maps permission, conflict and server errors', () => {
    expect(toErrorMessage(http(403, { detail: 'Permission denied for requested tenant' }))).toContain(
      'do not have permission',
    );
    expect(toErrorMessage(http(409, { detail: 'Employee already exists for this tenant' }))).toBe(
      'Employee already exists for this tenant',
    );
    expect(toErrorMessage(http(500, { detail: 'Traceback...' }))).not.toContain('Traceback');
  });

  it('falls back for non-HTTP errors', () => {
    expect(toErrorMessage(new Error('boom'), 'Could not load employees')).toBe(
      'Could not load employees',
    );
  });
});
