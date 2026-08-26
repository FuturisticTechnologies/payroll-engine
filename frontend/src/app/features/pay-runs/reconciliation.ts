import { HttpErrorResponse } from '@angular/common/http';
import { AbstractControl, ValidationErrors } from '@angular/forms';

import { toErrorMessage } from '../../core/errors/api-error';

/** The API's default variance threshold, as a percentage. */
export const DEFAULT_THRESHOLD = '5.00';

export const EXPORT_REFUSED_MESSAGE =
  'The CSV export is refused because this run does not tie back: at least one stored total differs from the sum of its employee lines. Finance should not receive a file that disagrees with itself. Resolve the disagreement shown above, then export again.';

const METRIC_LABELS: Record<string, string> = {
  gross_pay: 'Gross pay',
  total_deductions: 'Total deductions',
  net_pay: 'Net pay',
  employer_cost: 'Employer cost',
};

export function metricLabel(metric: string): string {
  return METRIC_LABELS[metric] ?? metric.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());
}

/** `'12.5'` -> `12.50%`; null (no earlier period) -> an em dash. */
export function formatPercent(value: string | null | undefined): string {
  if (value === null || value === undefined || value === '' || !Number.isFinite(Number(value))) {
    return '—';
  }
  return `${Number(value).toFixed(2)}%`;
}

/** Signed movement, e.g. `+£50.00` / `-£50.00`; null -> an em dash. */
export function movementSign(value: string | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) {
    return '';
  }
  return Number(value) > 0 ? '+' : '';
}

/** The threshold is a percentage from 0 to 100 with at most two decimal places. */
export function thresholdValidator(control: AbstractControl): ValidationErrors | null {
  const raw = String(control.value ?? '').trim();
  if (!raw) {
    return { message: 'Enter a threshold between 0 and 100.' };
  }
  if (!/^\d+(\.\d+)?$/.test(raw)) {
    return { message: 'Enter the threshold as a percentage, for example 5 or 2.5.' };
  }
  if (Number(raw) > 100) {
    return { message: 'The threshold cannot be more than 100%.' };
  }
  if (!/^\d+(\.\d{1,2})?$/.test(raw)) {
    return { message: 'The threshold can have at most 2 decimal places.' };
  }
  return null;
}

/** Normalised for the query string, e.g. `'5'` -> `'5.00'`. */
export function normaliseThreshold(raw: string): string {
  return Number(raw.trim()).toFixed(2);
}

/** Why an export or report request failed, with the "does not tie back" case spelled out. */
export function exportErrorMessage(err: unknown): string {
  if (err instanceof HttpErrorResponse && err.status === 409) {
    const detail = String((err.error as { detail?: unknown } | null)?.detail ?? '').trim();
    return detail ? `${EXPORT_REFUSED_MESSAGE} (The API said: ${detail})` : EXPORT_REFUSED_MESSAGE;
  }
  return toErrorMessage(err, 'Could not download the CSV');
}
