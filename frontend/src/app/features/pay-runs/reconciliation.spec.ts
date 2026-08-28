import { HttpErrorResponse } from '@angular/common/http';
import { FormControl } from '@angular/forms';

import {
  EXPORT_REFUSED_MESSAGE,
  exportErrorMessage,
  formatPercent,
  metricLabel,
  normaliseThreshold,
  thresholdValidator,
} from './reconciliation';

describe('reconciliation helpers', () => {
  it('labels metrics and formats percentages', () => {
    expect(metricLabel('total_deductions')).toBe('Total deductions');
    expect(metricLabel('employer_cost')).toBe('Employer cost');
    expect(metricLabel('something_new')).toBe('Something new');
    expect(formatPercent('12.5')).toBe('12.50%');
    expect(formatPercent(null)).toBe('—');
  });

  it('validates the threshold as 0 to 100 with at most two decimals', () => {
    const check = (value: string) => thresholdValidator(new FormControl(value));
    expect(check('5')).toBeNull();
    expect(check('0')).toBeNull();
    expect(check('100')).toBeNull();
    expect(check('2.55')).toBeNull();
    expect(check('')?.['message']).toContain('between 0 and 100');
    expect(check('101')?.['message']).toContain('more than 100');
    expect(check('-1')).not.toBeNull();
    expect(check('abc')).not.toBeNull();
    expect(check('1.234')?.['message']).toContain('2 decimal places');
    expect(normaliseThreshold(' 7.5 ')).toBe('7.50');
  });

  it('explains a refused export and quotes what the API said', () => {
    const refused = new HttpErrorResponse({ status: 409, error: { detail: 'gross_pay does not tie back' } });
    const message = exportErrorMessage(refused);
    expect(message).toContain(EXPORT_REFUSED_MESSAGE);
    expect(message).toContain('gross_pay does not tie back');
    expect(exportErrorMessage(new HttpErrorResponse({ status: 0 }))).not.toContain('refused');
  });
});
