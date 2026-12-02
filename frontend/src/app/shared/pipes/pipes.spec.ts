import { CatalogLabelPipe } from './catalog-label.pipe';
import { UkCurrencyPipe } from './uk-currency.pipe';
import { UkDatePipe } from './uk-date.pipe';

describe('UkCurrencyPipe', () => {
  const pipe = new UkCurrencyPipe();

  it('formats API decimal strings as pounds', () => {
    expect(pipe.transform('1234.5')).toBe('£1,234.50');
    expect(pipe.transform('0')).toBe('£0.00');
    expect(pipe.transform('-12.3', 'GBP')).toContain('12.30');
  });

  it('shows a dash for missing or invalid values', () => {
    expect(pipe.transform(null)).toBe('—');
    expect(pipe.transform('abc')).toBe('—');
  });
});

describe('UkDatePipe', () => {
  const pipe = new UkDatePipe();

  it('shows date-only values as written, without timezone shift', () => {
    expect(pipe.transform('2026-06-01')).toBe('1 Jun 2026');
    expect(pipe.transform('2026-12-31')).toBe('31 Dec 2026');
  });

  it('shows timestamps in UK time', () => {
    expect(pipe.transform('2026-06-01T13:30:00Z', 'datetime')).toBe('1 Jun 2026, 14:30');
    expect(pipe.transform('2026-01-15T13:30:00Z', 'datetime')).toBe('15 Jan 2026, 13:30');
  });

  it('shows a dash for missing or invalid values', () => {
    expect(pipe.transform(null)).toBe('—');
    expect(pipe.transform('not a date')).toBe('—');
  });
});

describe('CatalogLabelPipe', () => {
  const pipe = new CatalogLabelPipe();
  const items = [{ code: 'monthly', label: 'Monthly (12 per year)' }];

  it('uses the catalogue label when listed', () => {
    expect(pipe.transform('monthly', items)).toBe('Monthly (12 per year)');
  });

  it('humanises codes that are unlisted or while the catalogue loads', () => {
    expect(pipe.transform('in_progress', items)).toBe('In progress');
    expect(pipe.transform('active')).toBe('Active');
    expect(pipe.transform(null, items)).toBe('—');
  });
});
