import { AbstractControl, ValidationErrors } from '@angular/forms';

// Mirrors the backend rules in app/schemas/employee.py so users are told about
// problems before submitting. The backend stays the authority.
const NI_NUMBER = /^[A-CEGHJ-PR-TW-Z]{2}\d{6}[A-D]$/;
const TAX_CODE = /^(BR|D0|D1|NT|0T|K[0-9]{1,4}|[0-9]{1,4}([LMNT]|X)?)$/;

/** Removes spaces and upper-cases, as the API does: "ab 12 34 56 c" -> "AB123456C". */
export function normaliseNiNumber(value: string): string {
  return value.replace(/\s+/g, '').toUpperCase();
}

export function normaliseTaxCode(value: string): string {
  return value.trim().toUpperCase();
}

/** Valid UK National Insurance number such as AB 12 34 56 C (spaces and case ignored). */
export function niNumberValidator(control: AbstractControl): ValidationErrors | null {
  const value = String(control.value ?? '');
  if (!value) {
    return null; // pair with Validators.required
  }
  return NI_NUMBER.test(normaliseNiNumber(value)) ? null : { niNumber: true };
}

/** Common PAYE tax code such as 1257L, BR, D0, NT or K475 (case ignored). */
export function taxCodeValidator(control: AbstractControl): ValidationErrors | null {
  const value = String(control.value ?? '');
  if (!value) {
    return null;
  }
  return TAX_CODE.test(normaliseTaxCode(value)) ? null : { taxCode: true };
}
