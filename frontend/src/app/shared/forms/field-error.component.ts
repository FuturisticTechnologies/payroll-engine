import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { AbstractControl } from '@angular/forms';

/** True once the user has interacted with (or tried to submit) an invalid control. */
export function fieldHasError(control: AbstractControl | null | undefined): boolean {
  return !!control && control.invalid && (control.touched || control.dirty);
}

/** Human-readable message for the control's first validation error, or null when valid. */
export function validationMessage(control: AbstractControl | null | undefined, label: string): string | null {
  const errors = control?.errors;
  if (!errors) {
    return null;
  }
  // A message set by the server (e.g. duplicate value) via control.setErrors({ server: '...' }).
  if (typeof errors['server'] === 'string') {
    return errors['server'];
  }
  // A ready-made message from a custom validator (e.g. salary or date order).
  if (typeof errors['message'] === 'string') {
    return errors['message'];
  }
  if (errors['niNumber']) {
    return 'Enter a valid National Insurance number, for example AB 12 34 56 C.';
  }
  if (errors['taxCode']) {
    return 'Enter a valid tax code, for example 1257L, BR, D0 or NT.';
  }
  if (errors['required']) {
    return `${label} is required.`;
  }
  if (errors['email']) {
    return 'Enter a valid email address.';
  }
  if (errors['minlength']) {
    return `${label} must be at least ${errors['minlength'].requiredLength} characters.`;
  }
  if (errors['maxlength']) {
    return `${label} must be at most ${errors['maxlength'].requiredLength} characters.`;
  }
  if (errors['pattern']) {
    return `${label} is not in the expected format.`;
  }
  if (errors['min']) {
    return `${label} must be at least ${errors['min'].min}.`;
  }
  if (errors['max']) {
    return `${label} must be at most ${errors['max'].max}.`;
  }
  return `${label} is not valid.`;
}

/**
 * Inline error shown under a field. Give the input `aria-describedby` pointing at
 * `errorId` while the error is visible so screen readers read it with the field.
 *
 * Uses default change detection on purpose: touched/dirty changes on the control
 * are not signals, so the view must re-check whenever the parent does.
 */
@Component({
  selector: 'pf-field-error',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.Default,
  template: `
    @if (message(); as text) {
      <p class="pf-field-error" [id]="errorId()">{{ text }}</p>
    }
  `,
  styles: [
    `
      .pf-field-error {
        margin: 0;
        color: var(--pf-color-danger);
        font-size: 12px;
      }
    `,
  ],
})
export class FieldErrorComponent {
  readonly control = input.required<AbstractControl | null | undefined>();
  readonly label = input.required<string>();
  readonly errorId = input.required<string>();

  message(): string | null {
    return fieldHasError(this.control()) ? validationMessage(this.control(), this.label()) : null;
  }
}
