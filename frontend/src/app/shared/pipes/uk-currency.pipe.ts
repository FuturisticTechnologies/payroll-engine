import { Pipe, PipeTransform } from '@angular/core';

export const EMPTY_VALUE = '—';

/**
 * Formats a money amount (API decimal string or number) for UK display,
 * e.g. `1234.5` -> `£1,234.50`. Defaults to GBP; pass the row's currency
 * code for anything else.
 */
@Pipe({ name: 'ukCurrency', standalone: true })
export class UkCurrencyPipe implements PipeTransform {
  transform(value: string | number | null | undefined, currency = 'GBP'): string {
    if (value === null || value === undefined || value === '') {
      return EMPTY_VALUE;
    }
    const amount = Number(value);
    if (!Number.isFinite(amount)) {
      return EMPTY_VALUE;
    }
    return new Intl.NumberFormat('en-GB', { style: 'currency', currency }).format(amount);
  }
}
