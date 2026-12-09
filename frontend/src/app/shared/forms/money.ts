import { AbstractControl, ValidationErrors } from '@angular/forms';

/** Removes the £, thousands separators and spaces people type into money fields. */
export function cleanNumber(value: string): string {
  return value.replace(/[£,\s]/g, '');
}

/**
 * Validates a positive money amount of at most 12 digits and 2 decimal places.
 * More than 2 decimals is an error, never silently rounded. Empty is valid, so
 * pair with `Validators.required` where the field is mandatory.
 */
export function moneyAmountValidator(control: AbstractControl): ValidationErrors | null {
  const raw = String(control.value ?? '').trim();
  if (!raw) {
    return null;
  }
  const value = cleanNumber(raw);
  if (!/^\d+(\.\d+)?$/.test(value)) {
    return { message: 'Enter the amount as a positive number, for example 250 or 250.50.' };
  }
  const [whole, decimals = ''] = value.split('.');
  if (decimals.length > 2) {
    return {
      message: `Amount can have at most 2 decimal places (it was ${decimals.length}). Amounts are not rounded for you, so enter the exact pence.`,
    };
  }
  if (whole.replace(/^0+(?=\d)/, '').length > 12) {
    return { message: 'Amount is too large.' };
  }
  if (Number(value) <= 0) {
    return { message: 'Amount must be greater than zero.' };
  }
  return null;
}

/** `'1,250.5'` -> `'1250.50'`, using string maths so no float error creeps in. */
export function normaliseMoney(value: string): string {
  const [whole, decimals = ''] = cleanNumber(value).split('.');
  return `${whole.replace(/^0+(?=\d)/, '')}.${decimals.padEnd(2, '0')}`;
}
