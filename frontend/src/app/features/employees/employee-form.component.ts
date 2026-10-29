import { HttpErrorResponse } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';

import { toErrorMessage } from '../../core/errors/api-error';
import { ApiService, CatalogItem, Employee, EmployeeCreate } from '../../core/services/api.service';
import {
  FieldErrorComponent,
  fieldHasError,
  focusFirstInvalid,
  niNumberValidator,
  normaliseNiNumber,
  normaliseTaxCode,
  taxCodeValidator,
} from '../../shared/forms';

@Component({
  selector: 'pf-employee-form',
  standalone: true,
  imports: [ReactiveFormsModule, FieldErrorComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <form class="pf-panel" [formGroup]="form" (ngSubmit)="submit()" novalidate>
      <h2>Add employee</h2>
      <p class="pf-muted">Fields marked <span class="pf-required" aria-hidden="true">*</span> are required.</p>

      <div class="pf-grid">
        <div class="pf-field">
          <label for="emp-first_name">First name <span class="pf-required" aria-hidden="true">*</span></label>
          <input
            id="emp-first_name"
            type="text"
            formControlName="first_name"
            autocomplete="given-name"
            aria-required="true"
            [attr.aria-invalid]="invalid(form.controls.first_name) ? 'true' : null"
            [attr.aria-describedby]="invalid(form.controls.first_name) ? 'emp-first_name-error' : null"
          />
          <pf-field-error errorId="emp-first_name-error" label="First name" [control]="form.controls.first_name" />
        </div>

        <div class="pf-field">
          <label for="emp-last_name">Last name <span class="pf-required" aria-hidden="true">*</span></label>
          <input
            id="emp-last_name"
            type="text"
            formControlName="last_name"
            autocomplete="family-name"
            aria-required="true"
            [attr.aria-invalid]="invalid(form.controls.last_name) ? 'true' : null"
            [attr.aria-describedby]="invalid(form.controls.last_name) ? 'emp-last_name-error' : null"
          />
          <pf-field-error errorId="emp-last_name-error" label="Last name" [control]="form.controls.last_name" />
        </div>

        <div class="pf-field">
          <label for="emp-email">Email <span class="pf-required" aria-hidden="true">*</span></label>
          <input
            id="emp-email"
            type="email"
            formControlName="email"
            autocomplete="off"
            aria-required="true"
            [attr.aria-invalid]="invalid(form.controls.email) ? 'true' : null"
            [attr.aria-describedby]="invalid(form.controls.email) ? 'emp-email-error' : null"
          />
          <pf-field-error errorId="emp-email-error" label="Email" [control]="form.controls.email" />
        </div>

        <div class="pf-field">
          <label for="emp-national_insurance_number">National Insurance number <span class="pf-required" aria-hidden="true">*</span></label>
          <input
            id="emp-national_insurance_number"
            type="text"
            formControlName="national_insurance_number"
            autocomplete="off"
            spellcheck="false"
            aria-required="true"
            [attr.aria-invalid]="invalid(form.controls.national_insurance_number) ? 'true' : null"
            [attr.aria-describedby]="'emp-ni-hint' + (invalid(form.controls.national_insurance_number) ? ' emp-national_insurance_number-error' : '')"
          />
          <small id="emp-ni-hint" class="pf-muted">For example AB 12 34 56 C. Spaces are ignored.</small>
          <pf-field-error
            errorId="emp-national_insurance_number-error"
            label="National Insurance number"
            [control]="form.controls.national_insurance_number"
          />
        </div>

        <div class="pf-field">
          <label for="emp-tax_code">Tax code <span class="pf-required" aria-hidden="true">*</span></label>
          <input
            id="emp-tax_code"
            type="text"
            formControlName="tax_code"
            autocomplete="off"
            spellcheck="false"
            aria-required="true"
            [attr.aria-invalid]="invalid(form.controls.tax_code) ? 'true' : null"
            [attr.aria-describedby]="invalid(form.controls.tax_code) ? 'emp-tax_code-error' : null"
          />
          <pf-field-error errorId="emp-tax_code-error" label="Tax code" [control]="form.controls.tax_code" />
        </div>

        <div class="pf-field">
          <label for="emp-ni_category">NI category <span class="pf-required" aria-hidden="true">*</span></label>
          <select
            id="emp-ni_category"
            formControlName="ni_category"
            aria-required="true"
            [attr.aria-invalid]="invalid(form.controls.ni_category) ? 'true' : null"
            [attr.aria-describedby]="invalid(form.controls.ni_category) ? 'emp-ni_category-error' : null"
          >
            @for (category of niCategories(); track category.code) {
              <option [value]="category.code">{{ category.code }} - {{ category.label }}</option>
            }
          </select>
          <pf-field-error errorId="emp-ni_category-error" label="NI category" [control]="form.controls.ni_category" />
        </div>

        <div class="pf-field">
          <label for="emp-employment_start_date">Start date <span class="pf-required" aria-hidden="true">*</span></label>
          <input
            id="emp-employment_start_date"
            type="date"
            formControlName="employment_start_date"
            aria-required="true"
            [attr.aria-invalid]="invalid(form.controls.employment_start_date) ? 'true' : null"
            [attr.aria-describedby]="invalid(form.controls.employment_start_date) ? 'emp-employment_start_date-error' : null"
          />
          <pf-field-error
            errorId="emp-employment_start_date-error"
            label="Start date"
            [control]="form.controls.employment_start_date"
          />
        </div>

        <div class="pf-field">
          <label for="emp-job_title">Job title</label>
          <input
            id="emp-job_title"
            type="text"
            formControlName="job_title"
            autocomplete="organization-title"
            [attr.aria-invalid]="invalid(form.controls.job_title) ? 'true' : null"
            [attr.aria-describedby]="invalid(form.controls.job_title) ? 'emp-job_title-error' : null"
          />
          <pf-field-error errorId="emp-job_title-error" label="Job title" [control]="form.controls.job_title" />
        </div>

        <div class="pf-field">
          <label for="emp-employee_number">Employee number</label>
          <input
            id="emp-employee_number"
            type="text"
            formControlName="employee_number"
            autocomplete="off"
            [attr.aria-invalid]="invalid(form.controls.employee_number) ? 'true' : null"
            [attr.aria-describedby]="'emp-number-hint' + (invalid(form.controls.employee_number) ? ' emp-employee_number-error' : '')"
          />
          <small id="emp-number-hint" class="pf-muted">Leave blank to generate one automatically.</small>
          <pf-field-error errorId="emp-employee_number-error" label="Employee number" [control]="form.controls.employee_number" />
        </div>
      </div>

      @if (error()) {
        <p class="pf-error" role="alert">{{ error() }}</p>
      }

      <div class="pf-sr-only" role="status" aria-live="polite">{{ announcement() }}</div>

      <div class="pf-actions">
        <button type="submit" [disabled]="saving()">
          {{ saving() ? 'Adding…' : 'Add employee' }}
        </button>
        <button type="button" class="pf-secondary" [disabled]="saving()" (click)="cancelled.emit()">
          Cancel
        </button>
      </div>
    </form>
  `,
  styles: [
    `
      .pf-panel {
        margin-top: 22px;
        display: grid;
        gap: 14px;
        background: var(--pf-color-surface);
        border: 1px solid var(--pf-color-border);
        border-radius: var(--pf-radius);
        padding: 18px 20px;
        box-shadow: var(--pf-shadow);
      }

      h2 {
        margin: 0;
        font-size: 15px;
      }

      .pf-muted {
        color: var(--pf-color-ink-muted);
        margin: 0;
      }

      .pf-grid {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
        gap: 14px;
      }

      .pf-field {
        display: grid;
        gap: 6px;
        align-content: start;
        font-size: 12px;
        color: var(--pf-color-ink-muted);
      }

      input,
      select {
        border: 1px solid var(--pf-color-border);
        border-radius: var(--pf-radius);
        padding: 9px 10px;
        font: inherit;
        color: var(--pf-color-ink);
        background: #fff;
      }

      .pf-error {
        color: var(--pf-color-danger);
        margin: 0;
      }

      .pf-actions {
        display: flex;
        gap: 10px;
      }

      button {
        border: 0;
        border-radius: var(--pf-radius);
        background: var(--pf-color-primary);
        color: #fff;
        padding: 10px 14px;
        font-weight: 600;
        cursor: pointer;

        &:disabled {
          opacity: 0.6;
          cursor: default;
        }
      }

      .pf-secondary {
        border: 1px solid var(--pf-color-border);
        background: #fff;
        color: var(--pf-color-ink);
      }
    `,
  ],
})
export class EmployeeFormComponent {
  private readonly api = inject(ApiService);
  private readonly host = inject(ElementRef<HTMLElement>);

  /** NI categories from the framework catalogue. */
  readonly niCategories = input.required<CatalogItem[]>();
  readonly created = output<Employee>();
  readonly cancelled = output<void>();

  protected readonly invalid = fieldHasError;
  readonly saving = signal(false);
  readonly error = signal<string | null>(null);
  readonly announcement = signal('');

  readonly form = new FormGroup({
    first_name: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.maxLength(100)],
    }),
    last_name: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.maxLength(100)],
    }),
    email: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.email],
    }),
    national_insurance_number: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, niNumberValidator],
    }),
    tax_code: new FormControl('1257L', {
      nonNullable: true,
      validators: [Validators.required, taxCodeValidator],
    }),
    ni_category: new FormControl('A', {
      nonNullable: true,
      validators: [Validators.required],
    }),
    employment_start_date: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required],
    }),
    job_title: new FormControl('', {
      nonNullable: true,
      validators: [Validators.maxLength(150)],
    }),
    employee_number: new FormControl('', {
      nonNullable: true,
      validators: [Validators.maxLength(40)],
    }),
  });

  // Reused when the same data is retried after a failure, so a request that
  // actually succeeded server-side is not created twice.
  private attempt: { key: string; fingerprint: string } | null = null;

  submit(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      this.error.set(null);
      this.announcement.set('Employee not added. Please correct the highlighted fields.');
      setTimeout(() => focusFirstInvalid(this.host.nativeElement));
      return;
    }

    const payload = this.payload();
    const fingerprint = JSON.stringify(payload);
    if (this.attempt?.fingerprint !== fingerprint) {
      this.attempt = { key: `ui-employee-${crypto.randomUUID()}`, fingerprint };
    }

    this.saving.set(true);
    this.error.set(null);
    this.announcement.set('Adding employee…');
    this.api.createEmployee(payload, this.attempt.key).subscribe({
      next: (employee) => {
        this.saving.set(false);
        this.attempt = null;
        this.announcement.set(`Employee ${employee.first_name} ${employee.last_name} added.`);
        this.created.emit(employee);
      },
      error: (err: unknown) => this.handleError(err),
    });
  }

  private handleError(err: unknown): void {
    this.saving.set(false);
    let message: string;
    if (err instanceof HttpErrorResponse && err.status === 409) {
      // The API does not say which value clashed, so name the candidates.
      this.attempt = null;
      message =
        'An employee with the same employee number, email address or National Insurance number already exists for this tenant. Check the details, or leave the employee number blank.';
    } else {
      message = toErrorMessage(err, 'Could not add the employee');
    }
    this.error.set(message);
    this.announcement.set(`Employee not added. ${message}`);
  }

  private payload(): EmployeeCreate {
    const raw = this.form.getRawValue();
    const optional = (value: string) => value.trim() || null;
    return {
      first_name: raw.first_name.trim(),
      last_name: raw.last_name.trim(),
      email: raw.email.trim(),
      national_insurance_number: normaliseNiNumber(raw.national_insurance_number),
      tax_code: normaliseTaxCode(raw.tax_code),
      ni_category: raw.ni_category,
      employment_start_date: raw.employment_start_date,
      job_title: optional(raw.job_title),
      employee_number: optional(raw.employee_number),
    };
  }
}
