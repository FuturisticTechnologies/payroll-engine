import { HttpErrorResponse } from '@angular/common/http';
import { AbstractControl, ValidationErrors } from '@angular/forms';

import { EmploymentContract } from '../../core/services/api.service';
import { todayIso } from '../../shared/dates/iso-date';
import { cleanNumber } from '../../shared/forms';

export { todayIso };

export type ContractStatus = 'current' | 'upcoming' | 'ended';

/** The form field a server conflict belongs to. */
export type ContractConflictField = 'effective_from' | 'is_primary';

export interface ContractConflict {
  field: ContractConflictField;
  message: string;
}

export const OVERLAP_MESSAGE =
  'These dates overlap another contract for this employee. Contracts cannot overlap, so end the existing contract first or choose dates after it.';
export const PRIMARY_MESSAGE =
  'This employee already has a primary contract. Only one primary contract is allowed per employee, even after it has ended, so untick "Primary contract".';
export const DUPLICATE_MESSAGE =
  'A contract already exists for this employee starting on this date. Choose a different start date.';

/** ISO dates compare correctly as strings. */
export function contractStatus(
  contract: Pick<EmploymentContract, 'effective_from' | 'effective_to'>,
  today: string,
): ContractStatus {
  if (contract.effective_from > today) {
    return 'upcoming';
  }
  if (contract.effective_to !== null && contract.effective_to < today) {
    return 'ended';
  }
  return 'current';
}

/**
 * First existing contract whose dates overlap `[from, to]` (inclusive, `to`
 * null = open-ended). Mirrors the server rule so the user is told before submit.
 */
export function findOverlap(
  existing: readonly EmploymentContract[],
  from: string,
  to: string | null,
): EmploymentContract | null {
  return (
    existing.find(
      (c) => c.effective_from <= (to ?? '9999-12-31') && (c.effective_to === null || c.effective_to >= from),
    ) ?? null
  );
}

/** The server allows one primary contract per employee, ended or not. */
export function hasPrimary(existing: readonly EmploymentContract[]): boolean {
  return existing.some((c) => c.is_primary);
}

/** Maps the contract endpoint's 409 messages onto the field to highlight. */
export function contractConflict(err: unknown): ContractConflict | null {
  if (!(err instanceof HttpErrorResponse) || err.status !== 409) {
    return null;
  }
  const detail = String((err.error as { detail?: unknown } | null)?.detail ?? '').toLowerCase();
  if (detail.includes('primary')) {
    return { field: 'is_primary', message: PRIMARY_MESSAGE };
  }
  if (detail.includes('overlap')) {
    return { field: 'effective_from', message: OVERLAP_MESSAGE };
  }
  return { field: 'effective_from', message: DUPLICATE_MESSAGE };
}

/** Annual salary: optional-looking but required by the form; up to 12 digits and 2 decimals. */
export function salaryValidator(control: AbstractControl): ValidationErrors | null {
  const raw = String(control.value ?? '').trim();
  if (!raw) {
    return null;
  }
  const value = cleanNumber(raw);
  if (!/^\d+(\.\d+)?$/.test(value)) {
    return { message: 'Enter the salary as a positive amount, for example 45000 or 45000.50.' };
  }
  if (!/^\d{1,12}(\.\d{1,2})?$/.test(value)) {
    return { message: 'Salary can have at most 12 digits and 2 decimal places.' };
  }
  return null;
}

/** Weekly hours: optional, 0 to 168, up to 2 decimal places. */
export function hoursValidator(control: AbstractControl): ValidationErrors | null {
  const raw = String(control.value ?? '').trim();
  if (!raw) {
    return null;
  }
  if (!/^\d+(\.\d+)?$/.test(raw)) {
    return { message: 'Enter weekly hours as a number, for example 37.5.' };
  }
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(raw) || Number(raw) > 168) {
    return { message: 'Weekly hours must be between 0 and 168, with at most 2 decimal places.' };
  }
  return null;
}

/** Set on the end date: it cannot be before the start date. */
export function endNotBeforeStart(control: AbstractControl): ValidationErrors | null {
  const to = control.value as string | null;
  const from = control.parent?.get('effective_from')?.value as string | null | undefined;
  if (to && from && to < from) {
    return { message: 'End date cannot be before the start date.' };
  }
  return null;
}
