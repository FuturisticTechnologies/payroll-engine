import { FormControl, Validators } from '@angular/forms';

import { fieldHasError, validationMessage } from './field-error.component';

describe('field validation feedback', () => {
  it('only reports errors after the user touched the field', () => {
    const control = new FormControl('', Validators.required);
    expect(fieldHasError(control)).toBeFalse();
    control.markAsTouched();
    expect(fieldHasError(control)).toBeTrue();
  });

  it('words the first error clearly', () => {
    expect(validationMessage(new FormControl('', Validators.required), 'Email')).toBe('Email is required.');
    expect(validationMessage(new FormControl('x', Validators.email), 'Email')).toBe(
      'Enter a valid email address.',
    );
    expect(validationMessage(new FormControl('abc', Validators.minLength(8)), 'Password')).toBe(
      'Password must be at least 8 characters.',
    );
    expect(validationMessage(new FormControl(60, Validators.max(53)), 'Period')).toBe(
      'Period must be at most 53.',
    );
    expect(validationMessage(new FormControl('ok', Validators.required), 'Email')).toBeNull();
  });
});
