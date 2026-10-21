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
import { ApiService, CatalogItem, Tenant, TenantCreate } from '../../core/services/api.service';
import { FieldErrorComponent, fieldHasError, focusFirstInvalid } from '../../shared/forms';

const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** "Acme Ltd." -> "acme-ltd" */
export function slugify(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
}

@Component({
  selector: 'pf-tenant-form',
  standalone: true,
  imports: [ReactiveFormsModule, FieldErrorComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <form class="pf-panel" [formGroup]="form" (ngSubmit)="submit()" novalidate>
      <h2>Add employer tenant</h2>
      <p class="pf-muted">Fields marked <span class="pf-required" aria-hidden="true">*</span> are required.</p>

      <div class="pf-grid">
        <div class="pf-field">
          <label for="tn-name">Trading name <span class="pf-required" aria-hidden="true">*</span></label>
          <input
            id="tn-name"
            type="text"
            formControlName="name"
            autocomplete="organization"
            aria-required="true"
            [attr.aria-invalid]="invalid(form.controls.name) ? 'true' : null"
            [attr.aria-describedby]="invalid(form.controls.name) ? 'tn-name-error' : null"
          />
          <pf-field-error errorId="tn-name-error" label="Trading name" [control]="form.controls.name" />
        </div>

        <div class="pf-field">
          <label for="tn-legal_name">Legal name <span class="pf-required" aria-hidden="true">*</span></label>
          <input
            id="tn-legal_name"
            type="text"
            formControlName="legal_name"
            aria-required="true"
            [attr.aria-invalid]="invalid(form.controls.legal_name) ? 'true' : null"
            [attr.aria-describedby]="invalid(form.controls.legal_name) ? 'tn-legal_name-error' : null"
          />
          <pf-field-error errorId="tn-legal_name-error" label="Legal name" [control]="form.controls.legal_name" />
        </div>

        <div class="pf-field">
          <label for="tn-slug">Slug <span class="pf-required" aria-hidden="true">*</span></label>
          <input
            id="tn-slug"
            type="text"
            formControlName="slug"
            autocapitalize="none"
            spellcheck="false"
            aria-required="true"
            [attr.aria-invalid]="invalid(form.controls.slug) ? 'true' : null"
            [attr.aria-describedby]="'tn-slug-hint' + (invalid(form.controls.slug) ? ' tn-slug-error' : '')"
          />
          <small id="tn-slug-hint" class="pf-muted">
            Lowercase letters, numbers and hyphens, 3 to 80 characters, e.g. acme-ltd.
          </small>
          <pf-field-error errorId="tn-slug-error" label="Slug" [control]="form.controls.slug" />
        </div>

        <div class="pf-field">
          <label for="tn-default_pay_frequency">Default pay frequency <span class="pf-required" aria-hidden="true">*</span></label>
          <select
            id="tn-default_pay_frequency"
            formControlName="default_pay_frequency"
            aria-required="true"
            [attr.aria-invalid]="invalid(form.controls.default_pay_frequency) ? 'true' : null"
            [attr.aria-describedby]="invalid(form.controls.default_pay_frequency) ? 'tn-default_pay_frequency-error' : null"
          >
            @for (frequency of payFrequencies(); track frequency.code) {
              <option [value]="frequency.code">{{ frequency.label }}</option>
            }
          </select>
          <pf-field-error
            errorId="tn-default_pay_frequency-error"
            label="Default pay frequency"
            [control]="form.controls.default_pay_frequency"
          />
        </div>

        <div class="pf-field">
          <label for="tn-company_registration_number">Company registration number</label>
          <input
            id="tn-company_registration_number"
            type="text"
            formControlName="company_registration_number"
            [attr.aria-invalid]="invalid(form.controls.company_registration_number) ? 'true' : null"
            [attr.aria-describedby]="invalid(form.controls.company_registration_number) ? 'tn-company_registration_number-error' : null"
          />
          <pf-field-error
            errorId="tn-company_registration_number-error"
            label="Company registration number"
            [control]="form.controls.company_registration_number"
          />
        </div>

        <div class="pf-field">
          <label for="tn-paye_reference">PAYE reference</label>
          <input
            id="tn-paye_reference"
            type="text"
            formControlName="paye_reference"
            [attr.aria-invalid]="invalid(form.controls.paye_reference) ? 'true' : null"
            [attr.aria-describedby]="invalid(form.controls.paye_reference) ? 'tn-paye_reference-error' : null"
          />
          <pf-field-error errorId="tn-paye_reference-error" label="PAYE reference" [control]="form.controls.paye_reference" />
        </div>

        <div class="pf-field">
          <label for="tn-accounts_office_reference">Accounts office reference</label>
          <input
            id="tn-accounts_office_reference"
            type="text"
            formControlName="accounts_office_reference"
            [attr.aria-invalid]="invalid(form.controls.accounts_office_reference) ? 'true' : null"
            [attr.aria-describedby]="invalid(form.controls.accounts_office_reference) ? 'tn-accounts_office_reference-error' : null"
          />
          <pf-field-error
            errorId="tn-accounts_office_reference-error"
            label="Accounts office reference"
            [control]="form.controls.accounts_office_reference"
          />
        </div>
      </div>

      @if (error()) {
        <p class="pf-error" role="alert">{{ error() }}</p>
      }

      <div class="pf-sr-only" role="status" aria-live="polite">{{ announcement() }}</div>

      <button type="submit" [disabled]="saving()">
        {{ saving() ? 'Creating…' : 'Create tenant' }}
      </button>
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

      button {
        width: fit-content;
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
    `,
  ],
})
export class TenantFormComponent {
  private readonly api = inject(ApiService);
  private readonly host = inject(ElementRef<HTMLElement>);

  readonly payFrequencies = input.required<CatalogItem[]>();
  readonly created = output<Tenant>();

  protected readonly invalid = fieldHasError;
  readonly saving = signal(false);
  readonly error = signal<string | null>(null);
  readonly announcement = signal('');

  readonly form = new FormGroup({
    name: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.maxLength(200)],
    }),
    legal_name: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.maxLength(255)],
    }),
    slug: new FormControl('', {
      nonNullable: true,
      validators: [
        Validators.required,
        Validators.minLength(3),
        Validators.maxLength(80),
        Validators.pattern(SLUG_PATTERN),
      ],
    }),
    default_pay_frequency: new FormControl('monthly', {
      nonNullable: true,
      validators: [Validators.required],
    }),
    company_registration_number: new FormControl('', {
      nonNullable: true,
      validators: [Validators.maxLength(32)],
    }),
    paye_reference: new FormControl('', {
      nonNullable: true,
      validators: [Validators.maxLength(32)],
    }),
    accounts_office_reference: new FormControl('', {
      nonNullable: true,
      validators: [Validators.maxLength(32)],
    }),
  });

  // Reused when the same payload is retried after a failure, so a request that
  // actually succeeded server-side is not created twice.
  private attempt: { key: string; fingerprint: string } | null = null;

  constructor() {
    // Suggest a slug from the trading name until the user edits the slug themselves.
    this.form.controls.name.valueChanges.subscribe((name) => {
      if (!this.form.controls.slug.dirty) {
        this.form.controls.slug.setValue(slugify(name), { emitEvent: false });
      }
    });
  }

  submit(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      this.error.set(null);
      this.announcement.set('Tenant not created. Please correct the highlighted fields.');
      setTimeout(() => focusFirstInvalid(this.host.nativeElement));
      return;
    }

    const payload = this.payload();
    const fingerprint = JSON.stringify(payload);
    if (this.attempt?.fingerprint !== fingerprint) {
      this.attempt = { key: `ui-tenant-${crypto.randomUUID()}`, fingerprint };
    }

    this.saving.set(true);
    this.error.set(null);
    this.announcement.set('Creating tenant…');
    this.api.createTenant(payload, this.attempt.key).subscribe({
      next: (tenant) => {
        this.saving.set(false);
        this.attempt = null;
        this.announcement.set(`Tenant ${tenant.name} created.`);
        this.form.reset({ default_pay_frequency: 'monthly' });
        this.created.emit(tenant);
      },
      error: (err: unknown) => this.handleError(err),
    });
  }

  private handleError(err: unknown): void {
    this.saving.set(false);
    if (err instanceof HttpErrorResponse && err.status === 409) {
      // Duplicate slug: a different slug is a different request, so drop the key too.
      this.attempt = null;
      this.form.controls.slug.setErrors({
        server: 'A tenant with this slug already exists. Choose a different slug.',
      });
      this.form.controls.slug.markAsTouched();
      this.announcement.set('Tenant not created. That slug is already in use.');
      setTimeout(() => focusFirstInvalid(this.host.nativeElement));
      return;
    }
    const message = toErrorMessage(err, 'Could not create the tenant');
    this.error.set(message);
    this.announcement.set(`Tenant not created. ${message}`);
  }

  private payload(): TenantCreate {
    const raw = this.form.getRawValue();
    const optional = (value: string) => value.trim() || null;
    return {
      name: raw.name.trim(),
      legal_name: raw.legal_name.trim(),
      slug: raw.slug.trim(),
      default_pay_frequency: raw.default_pay_frequency,
      company_registration_number: optional(raw.company_registration_number),
      paye_reference: optional(raw.paye_reference),
      accounts_office_reference: optional(raw.accounts_office_reference),
    };
  }
}
