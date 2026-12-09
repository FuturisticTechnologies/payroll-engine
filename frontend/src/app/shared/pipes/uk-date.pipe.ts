import { Pipe, PipeTransform } from '@angular/core';

import { EMPTY_VALUE } from './uk-currency.pipe';

const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;

const DATE_FORMAT = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});

const DATETIME_FORMAT = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  timeZone: 'Europe/London',
});

/**
 * UK date display: `1 Jun 2026`, or `1 Jun 2026, 14:30` with `'datetime'`.
 * Date-only values (`2026-06-01`, e.g. pay dates) are shown as written, never
 * shifted by the viewer's timezone; timestamps are shown in UK time.
 */
@Pipe({ name: 'ukDate', standalone: true })
export class UkDatePipe implements PipeTransform {
  transform(value: string | Date | null | undefined, style: 'date' | 'datetime' = 'date'): string {
    if (!value) {
      return EMPTY_VALUE;
    }
    if (typeof value === 'string') {
      const match = DATE_ONLY.exec(value);
      if (match) {
        const date = new Date(Date.UTC(+match[1], +match[2] - 1, +match[3]));
        return Number.isNaN(date.getTime()) ? EMPTY_VALUE : DATE_FORMAT.format(date);
      }
    }
    const date = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(date.getTime())) {
      return EMPTY_VALUE;
    }
    return style === 'datetime' ? DATETIME_FORMAT.format(date).replace(/,?\s(\d{2}:\d{2})$/, ', $1') : DATE_FORMAT.format(date);
  }
}
