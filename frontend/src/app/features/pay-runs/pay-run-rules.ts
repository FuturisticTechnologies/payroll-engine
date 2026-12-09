import { HttpErrorResponse } from '@angular/common/http';
import { AbstractControl, ValidationErrors } from '@angular/forms';

import { toErrorMessage } from '../../core/errors/api-error';

import { PayFrequency } from '../../core/services/api.service';
import {
  addDays,
  daysBetween,
  formatLongDate,
  isIsoDate,
  parseIso,
  weekday,
} from '../../shared/dates/iso-date';

/** The pay period the form is prefilled with. */
export interface PayRunSuggestion {
  tax_year: number;
  period_number: number;
  period_start: string;
  period_end: string;
  payment_date: string;
}

/** The UK tax year (starting 6 April) that contains a date. */
export function taxYearOf(iso: string): number {
  const date = parseIso(iso);
  const year = date.getUTCFullYear();
  const beforeStart = date.getUTCMonth() < 3 || (date.getUTCMonth() === 3 && date.getUTCDate() < 6);
  return beforeStart ? year - 1 : year;
}

export function taxYearBounds(taxYear: number): { start: string; end: string } {
  return { start: `${taxYear}-04-06`, end: `${taxYear + 1}-04-05` };
}

/** `2026` -> `2026–27`. */
export function taxYearLabel(taxYear: number): string {
  return `${taxYear}–${String((taxYear + 1) % 100).padStart(2, '0')}`;
}

/** The highest period number allowed for a frequency, or null when the frequency is unknown. */
export function maxPeriodFor(frequencies: readonly PayFrequency[], code: string): number | null {
  return frequencies.find((f) => f.code === code)?.periods_per_tax_year ?? null;
}

function lastDayOfMonth(iso: string): string {
  const date = parseIso(iso);
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).toISOString().slice(0, 10);
}

/** Pay lands on the last weekday on or before the period end. */
export function lastWorkingDayOnOrBefore(iso: string): string {
  const day = weekday(iso);
  if (day === 6) {
    return addDays(iso, -1);
  }
  if (day === 0) {
    return addDays(iso, -2);
  }
  return iso;
}

/**
 * The period number a payment date falls in. Monthly periods follow HMRC tax
 * months (starting on the 6th); weekly-based ones count whole periods from 6 April.
 * Never exceeds the frequency's limit (tax week 53 is folded into 52).
 */
export function periodNumberFor(paymentDate: string, periodsPerYear: number): number {
  const taxYear = taxYearOf(paymentDate);
  let number: number;
  if (periodsPerYear === 12) {
    const date = parseIso(paymentDate);
    let index = date.getUTCFullYear() * 12 + date.getUTCMonth() - (taxYear * 12 + 3);
    if (date.getUTCDate() < 6) {
      index -= 1;
    }
    number = index + 1;
  } else {
    const weeksPerPeriod = Math.max(1, Math.round(52 / periodsPerYear));
    number = Math.floor(daysBetween(taxYearBounds(taxYear).start, paymentDate) / (7 * weeksPerPeriod)) + 1;
  }
  return Math.min(Math.max(number, 1), periodsPerYear);
}

/**
 * A sensible starting point for the pay run that is current today: the
 * calendar month for monthly pay, otherwise the week-based period ending this
 * Sunday. Payment falls on the last working day of the period.
 */
export function suggestPayRun(periodsPerYear: number, today: string): PayRunSuggestion {
  let start: string;
  let end: string;
  if (periodsPerYear === 12) {
    start = `${today.slice(0, 7)}-01`;
    end = lastDayOfMonth(today);
  } else {
    const weeks = Math.max(1, Math.round(52 / periodsPerYear));
    const sinceMonday = (weekday(today) + 6) % 7;
    const monday = addDays(today, -sinceMonday);
    start = addDays(monday, -7 * (weeks - 1));
    end = addDays(monday, 6);
  }
  const payment = lastWorkingDayOnOrBefore(end);
  return {
    tax_year: taxYearOf(payment),
    period_number: periodNumberFor(payment, periodsPerYear),
    period_start: start,
    period_end: end,
    payment_date: payment,
  };
}

/** Period number must be a whole number from 1 to the frequency's limit. */
export function periodNumberValidator(limit: (frequency: string) => { max: number | null; label: string }) {
  return (control: AbstractControl): ValidationErrors | null => {
    const value = control.value as number | string | null;
    if (value === null || value === '') {
      return null;
    }
    const number = Number(value);
    if (!Number.isInteger(number) || number < 1) {
      return { message: 'Period must be a whole number, starting at 1.' };
    }
    const frequency = control.parent?.get('pay_frequency')?.value as string | undefined;
    if (frequency === undefined) {
      return null;
    }
    const { max, label } = limit(frequency);
    if (max !== null && number > max) {
      return { message: `Period cannot be higher than ${max} for ${label} pay runs.` };
    }
    return null;
  };
}

/** Period end must not be before period start. */
export function periodEndValidator(control: AbstractControl): ValidationErrors | null {
  const end = control.value as string;
  const start = control.parent?.get('period_start')?.value as string | undefined;
  if (isIsoDate(end) && isIsoDate(start) && end < start) {
    return { message: 'Period end cannot be before the period start.' };
  }
  return null;
}

/** Payment date must fall inside the chosen tax year (HMRC assigns it by payment date). */
export function paymentDateValidator(control: AbstractControl): ValidationErrors | null {
  const date = control.value as string;
  const taxYear = Number(control.parent?.get('tax_year')?.value);
  if (!isIsoDate(date) || !Number.isInteger(taxYear)) {
    return null;
  }
  const { start, end } = taxYearBounds(taxYear);
  if (date < start || date > end) {
    return {
      message: `Payment date must fall within tax year ${taxYearLabel(taxYear)} (${formatLongDate(start)} to ${formatLongDate(end)}).`,
    };
  }
  return null;
}

export interface AdjustmentKey {
  employee_id: string;
  item_type: string;
  code: string;
}

/**
 * For adjustments that repeat an earlier one (same employee, type and code,
 * ignoring case), the 0-based index of that earlier adjustment. The API accepts
 * duplicates, so this is a warning, not an error.
 */
export function findDuplicateAdjustments(list: readonly AdjustmentKey[]): Map<number, number> {
  const seen = new Map<string, number>();
  const duplicates = new Map<number, number>();
  list.forEach((adjustment, index) => {
    const code = adjustment.code.trim().toUpperCase();
    if (!adjustment.employee_id || !code) {
      return;
    }
    const key = `${adjustment.employee_id}|${adjustment.item_type}|${code}`;
    const first = seen.get(key);
    if (first === undefined) {
      seen.set(key, index);
    } else {
      duplicates.set(index, first);
    }
  });
  return duplicates;
}

/**
 * Message for a failed pay run request. A 409 saying the earlier attempt is
 * still being finalised is not a real conflict: waiting and retrying is safe
 * because the same idempotency key is reused.
 */
export function payRunErrorMessage(err: unknown): string {
  if (err instanceof HttpErrorResponse && err.status === 409) {
    const detail = String((err.error as { detail?: unknown } | null)?.detail ?? '');
    if (/retry shortly|still (being finalised|in progress)/i.test(detail)) {
      return 'The previous attempt is still being processed. Wait a moment, then retry. It will not create a second run.';
    }
  }
  return toErrorMessage(err, 'Could not calculate pay run');
}
